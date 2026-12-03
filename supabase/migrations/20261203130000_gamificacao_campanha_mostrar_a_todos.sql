-- =============================================================================
-- Gamificação — campanha visível para quem não participa (opcional)
-- -----------------------------------------------------------------------------
-- Até aqui, a área do corretor só listava as campanhas do público dele (ex.:
-- campanha só de autônomos não aparecia para corretor de imobiliária).
-- gam_campanhas.mostrar_a_todos: quando ligado, a campanha aparece para todos
-- os participantes. Quem não está no público vê regras, prêmios e
-- classificação, com 'participa' = false: sem posição, sem progresso de metas
-- e sem aceitar o regulamento (gam_aceitar_regulamento e gam_contestar já
-- recusam quem está fora do público).
-- Não é regra da campanha: não trava ao ativar (gam_campanhas_travar não olha
-- esta coluna) e não entra na conferência de sobreposição.
--
-- Reverter: recriar gam_minhas_campanhas como em 20261201150000 e
-- alter table gam_campanhas drop column mostrar_a_todos.
-- =============================================================================

alter table public.gam_campanhas
  add column if not exists mostrar_a_todos boolean not null default false;

comment on column public.gam_campanhas.mostrar_a_todos is
  'Mostra a campanha na área do corretor também para quem não está no público (só consulta, sem participar).';

create or replace function public.gam_minhas_campanhas()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_part   uuid := public.gam_meu_participante();
  v_perfil text;
  v_imob   uuid;
  v_hoje   date := public.gam_hoje();
  v_res    jsonb := '[]'::jsonb;
  c        public.gam_campanhas;
  v_fase   text;
  v_tipos  text[];
  v_meu    text;
  v_participa boolean;
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  v_perfil := public.gam_perfil_participante(v_part);
  select v.imobiliaria_id into v_imob from public.gam_vinculos v where v.participante_id = v_part and v.fim is null;
  v_meu := case when v_imob is null then 'autonomos' else 'corretores' end;

  for c in
    select * from public.gam_campanhas x
     where x.ativada_em is not null
       and (x.ganhadores_em is null or x.ganhadores_em > now() - interval '60 days')
     order by x.inicio desc
  loop
    v_participa := public.gam_campanha_no_publico(c, v_part);
    continue when not v_participa and not c.mostrar_a_todos;
    v_fase := public.fase_campanha(c);

    -- Classificações que este perfil pode ver.
    select coalesce(array_agg(t order by array_position(c.classificacoes, t)), '{}') into v_tipos
      from unnest(c.classificacoes) t
     where exists (select 1 from public.gam_visibilidade vis
                    where vis.tipo = t and vis.perfil = v_perfil and vis.nivel <> 'nenhum');

    v_res := v_res || jsonb_build_object(
      'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'capa_url', c.capa_url,
      'inicio', c.inicio, 'fim', c.fim, 'fase', v_fase, 'contestacao_ate', c.contestacao_ate,
      'regulamento', c.regulamento,
      'participa', v_participa,
      'aceito', exists (select 1 from public.gam_campanha_aceites a where a.campanha_id = c.id and a.participante_id = v_part),
      'classificacoes', to_jsonb(v_tipos),
      'publico', to_jsonb(c.classificacoes),
      'empreendimentos', case when c.empreendimentos is null then null else
        (select coalesce(jsonb_agg(p.name order by p.name), '[]') from public.projects p where p.id = any(c.empreendimentos)) end,
      'pontos', (select coalesce(jsonb_agg(jsonb_build_object('nome', coalesce(p.name, 'Empreendimento'),
                    'visita', w.visita, 'proposta', w.proposta, 'venda', w.venda) order by p.name), '[]')
                  from public.gam_campanha_pontos w left join public.projects p on p.id = w.project_id
                 where w.campanha_id = c.id),
      'metas', (select coalesce(jsonb_agg(jsonb_build_object(
                   'etapa', m.etapa, 'quantidade', m.quantidade, 'janela', m.janela, 'bonus', m.bonus,
                   'feito', case when v_fase = 'ativa' and v_participa then (
                      select count(*) from public.gam_lancamentos x
                       where x.participante_id = v_part and x.origem = 'etapa' and x.etapa = m.etapa
                         and (x.ocorrido_em at time zone 'America/Sao_Paulo')::date between
                               greatest(c.inicio, case m.janela when 'semana' then v_hoje - (extract(isodow from v_hoje)::integer - 1)
                                                               when 'mes' then date_trunc('month', v_hoje)::date else c.inicio end)
                           and least(c.fim, case m.janela when 'semana' then v_hoje - (extract(isodow from v_hoje)::integer - 1) + 6
                                                         when 'mes' then (date_trunc('month', v_hoje) + interval '1 month - 1 day')::date else c.fim end)
                         and public.gam_campanha_elegivel(c, x.imobiliaria_id, public.gam_lanc_projeto(x), 'etapa')) end
                 ) order by m.etapa, m.quantidade), '[]')
                  from public.gam_campanha_metas m where m.campanha_id = c.id),
      'bonus_teto', c.bonus_teto,
      'premios', (select coalesce(jsonb_agg(jsonb_build_object('tipo', cp.tipo, 'posicao', cp.posicao, 'nome', coalesce(g.nome, cp.pontos || ' pontos'), 'foto_url', g.foto_url, 'pontos', cp.pontos)
                    order by cp.tipo, cp.posicao), '[]')
                    from public.gam_campanha_premios cp left join public.gam_premios g on g.id = cp.premio_id
                   where cp.campanha_id = c.id),
      'minha_posicao', case when not v_participa or v_fase in ('agendada') then null else
        (select jsonb_build_object('tipo', v_meu, 'posicao', k.posicao, 'pontos', k.pontos)
           from public.gam_campanha_classificar(c.id, v_meu) k where k.participante_id = v_part) end,
      'posicao_imobiliaria', case when not v_participa or v_imob is null or v_fase = 'agendada' then null else
        (select jsonb_build_object('posicao', k.posicao, 'pontos', k.pontos)
           from public.gam_campanha_classificar(c.id, 'imobiliarias') k where k.imobiliaria_id = v_imob) end,
      'ganhadores', case when c.ganhadores_em is null then null else
        (select coalesce(jsonb_agg(jsonb_build_object(
                   'tipo', g.tipo, 'posicao', g.posicao,
                   'nome', case when g.tipo = 'imobiliarias' then i.nome
                                when p.autoriza_nome_ranking or p.id = v_part then p.nome
                                else public.gam_iniciais(p.nome) end,
                   'premio', coalesce(pr.nome, g.pontos_premio || ' pontos'), 'eu', coalesce(p.id = v_part, false)) order by g.tipo, g.posicao), '[]')
           from public.gam_campanha_ganhadores g
           left join public.gam_premios pr on pr.id = g.premio_id
           left join public.gam_participantes p on p.id = g.participante_id
           left join public.gam_imobiliarias i on i.id = g.imobiliaria_id
          where g.campanha_id = c.id and g.tipo = any(v_tipos)) end
    );
  end loop;
  return v_res;
end;
$$;

notify pgrst, 'reload schema';
