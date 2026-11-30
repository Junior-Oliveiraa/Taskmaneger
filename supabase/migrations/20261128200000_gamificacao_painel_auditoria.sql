-- Gamificação, etapa 6 — Painel e Auditoria. Desenho em docs/gamificacao-etapa6.md.
-- Avisos e e-mail ficaram fora por decisão do usuário (28/11/2026).
--
-- • gam_painel: números do programa calculados no banco (equipe com o módulo).
-- • Auditoria só para master e administrador: a leitura de gam_auditoria deixa
--   de seguir o módulo Gamificação; gam_auditoria_lista devolve o histórico
--   com o nome de quem alterou e de quem foi afetado.
--
-- Reverter: drop de gam_painel e gam_auditoria_lista; recriar a política
-- equipe_ler de gam_auditoria com pode('gamificacao', 'ver').

-- ── 1. Auditoria: só master e administrador ──────────────────────────────────

drop policy if exists equipe_ler on public.gam_auditoria;
create policy equipe_ler on public.gam_auditoria for select to authenticated
  using ((select public.is_permission_level_1()));

create or replace function public.gam_auditoria_lista(
  p_de      date default null,
  p_ate     date default null,
  p_usuario uuid default null,
  p_tabela  text default null,
  p_limite  integer default 300
)
returns table (id bigint, em timestamptz, tabela text, registro text, acao text,
               antes jsonb, depois jsonb, usuario_id uuid, usuario text, alvo text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_permission_level_1() then
    raise exception 'A auditoria é restrita ao master e ao administrador.' using errcode = '42501';
  end if;
  return query
    select a.id, a.em, a.tabela, a.registro, a.acao, a.antes, a.depois, a.usuario_id,
           coalesce(u.name, case when a.usuario_id is null then 'Sistema' else 'Corretor ou conta removida' end),
           coalesce(
             -- Quem foi afetado (participante), quando o registro aponta para um.
             (select p.nome from public.gam_participantes p
               where p.id::text = case
                 when a.tabela = 'gam_participantes' then a.registro
                 else coalesce(a.depois, a.antes) ->> 'participante_id' end),
             (select i.nome from public.gam_imobiliarias i
               where a.tabela = 'gam_imobiliarias' and i.id::text = a.registro),
             coalesce(a.depois, a.antes) ->> 'nome',
             coalesce(a.depois, a.antes) ->> 'premio_nome')
      from public.gam_auditoria a
      left join public.users_profile u on u.id = a.usuario_id
     where (p_de is null or a.em >= (p_de::timestamp at time zone 'America/Sao_Paulo'))
       and (p_ate is null or a.em < ((p_ate + 1)::timestamp at time zone 'America/Sao_Paulo'))
       and (p_usuario is null or a.usuario_id = p_usuario)
       and (p_tabela is null or a.tabela = p_tabela)
     order by a.em desc, a.id desc
     limit greatest(1, least(coalesce(p_limite, 300), 1000));
end;
$$;

revoke execute on function public.gam_auditoria_lista(date, date, uuid, text, integer) from public, anon;
grant execute on function public.gam_auditoria_lista(date, date, uuid, text, integer) to authenticated;

-- ── 2. Painel ────────────────────────────────────────────────────────────────

create or replace function public.gam_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hoje    date := public.gam_hoje();
  v_mes     date := date_trunc('month', public.gam_hoje())::date;
  v_seg     date := public.gam_hoje() - (extract(isodow from public.gam_hoje())::integer - 1);
  v_ini12   date;
  v_premios record;
begin
  if not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  v_ini12 := v_seg - 7 * 11;
  select * into v_premios from public.gam_painel_premios();

  return jsonb_build_object(
    'hoje', v_hoje,
    'base', (select jsonb_build_object(
               'participantes', count(*) filter (where no_cv),
               'ativos', count(*) filter (where no_cv and situacao = 'ativo'),
               'ativaram_30d', count(*) filter (where no_cv and ativado_em >= now() - interval '30 days'),
               'bloqueados', count(*) filter (where situacao = 'bloqueado'))
               from public.gam_participantes),
    'mes', (select jsonb_build_object(
              'visitas', count(*) filter (where etapa = 'visita'),
              'propostas', count(*) filter (where etapa = 'em_analise'),
              'vendas', count(*) filter (where etapa = 'venda'),
              'pontos', coalesce(sum(pontos_ranking), 0))
              from public.gam_lancamentos
             where origem = 'etapa' and (ocorrido_em at time zone 'America/Sao_Paulo')::date >= v_mes),
    'bonus_mes', (select coalesce(sum(pontos_ranking), 0) from public.gam_lancamentos
                   where origem = 'bonus' and (ocorrido_em at time zone 'America/Sao_Paulo')::date >= v_mes),
    'pendencias', (select count(*) from public.gam_eventos where situacao = 'pendente'),
    'pontos_em_aberto', v_premios.pontos_em_aberto,
    'valor_ponto', v_premios.valor_ponto,
    'resgates', (select jsonb_build_object(
                   'andamento', count(*) filter (where situacao in ('pedido', 'aprovado')),
                   'pedidos', count(*) filter (where situacao = 'pedido'),
                   'entregues_mes', count(*) filter (where situacao in ('entregue', 'confirmado')
                                                     and (entregue_em at time zone 'America/Sao_Paulo')::date >= v_mes))
                   from public.gam_resgates),
    'campanhas_ativas', (select count(*) from public.gam_campanhas c where public.fase_campanha(c) = 'ativa'),
    'campanhas_acao', (select count(*) from public.gam_campanhas c
                        where public.fase_campanha(c) in ('apuracao', 'aguardando_publicacao')),
    'contestacoes', (select count(*) from public.gam_contestacoes where situacao = 'aberta'),
    'semanas', (select jsonb_agg(jsonb_build_object(
                  'inicio', s.ini,
                  'ativacoes', (select count(*) from public.gam_participantes p
                                 where (p.ativado_em at time zone 'America/Sao_Paulo')::date between s.ini and s.ini + 6),
                  'pontos', (select coalesce(sum(l.pontos_ranking), 0) from public.gam_lancamentos l
                              where l.origem in ('etapa', 'bonus')
                                and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date between s.ini and s.ini + 6))
                  order by s.ini)
                  from (select (v_ini12 + 7 * g)::date as ini from generate_series(0, 11) g) s),
    'top_imobiliarias', (select coalesce(jsonb_agg(jsonb_build_object('nome', x.nome, 'pontos', x.pts) order by x.pts desc), '[]')
                           from (select i.nome, sum(l.pontos_ranking) as pts
                                   from public.gam_lancamentos l join public.gam_imobiliarias i on i.id = l.imobiliaria_id
                                  where l.pontos_ranking <> 0 and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date >= v_mes
                                  group by i.nome having sum(l.pontos_ranking) > 0
                                  order by 2 desc limit 10) x),
    'top_corretores', (select coalesce(jsonb_agg(jsonb_build_object('nome', x.nome, 'imobiliaria', x.imob, 'pontos', x.pts) order by x.pts desc), '[]')
                         from (select p.nome,
                                      (select i.nome from public.gam_vinculos v join public.gam_imobiliarias i on i.id = v.imobiliaria_id
                                        where v.participante_id = p.id and v.fim is null) as imob,
                                      sum(l.pontos_ranking) as pts
                                 from public.gam_lancamentos l join public.gam_participantes p on p.id = l.participante_id
                                where l.pontos_ranking <> 0 and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date >= v_mes
                                group by p.id, p.nome having sum(l.pontos_ranking) > 0
                                order by 3 desc limit 10) x)
  );
end;
$$;

revoke execute on function public.gam_painel() from public, anon;
grant execute on function public.gam_painel() to authenticated;
