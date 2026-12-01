-- Campanhas: pontuação por empreendimento.
--
-- Na seção Pontuação do editor, cada empreendimento da campanha recebe os
-- pontos de visita, proposta e venda (sugeridos pela Calculadora de
-- premiação) e o valor da meta (R$ da fatia de premiação, para premiar quem
-- alcança a meta). Durante a campanha, um ponto de etapa naquele
-- empreendimento passa a valer o que foi definido: a diferença para o ponto
-- padrão entra como bônus da campanha, no saldo escolhido em pesos_saldo
-- (o nome da coluna ficou do antigo peso). Trava ao ativar, como as outras regras.
--
-- O peso por empreendimento (gam_campanha_pesos) sai: a pontuação de cada
-- empreendimento, sugerida pela Calculadora a partir do VGV, já faz essa
-- diferença. Nenhuma campanha usava peso quando foi removido.

create table if not exists public.gam_campanha_pontos (
  campanha_id  uuid not null references public.gam_campanhas(id) on delete cascade,
  project_id   text not null,
  visita       integer not null default 0 check (visita >= 0),
  proposta     integer not null default 0 check (proposta >= 0),
  venda        integer not null default 0 check (venda >= 0),
  -- R$ reservados para premiar quem alcança a meta (informativo).
  valor_meta   numeric(12, 2) check (valor_meta is null or valor_meta >= 0),
  primary key (campanha_id, project_id)
);

drop trigger if exists gam_regras_travar on public.gam_campanha_pontos;
create trigger gam_regras_travar before insert or update or delete on public.gam_campanha_pontos
  for each row execute function public.gam_campanha_regras_travar();

drop trigger if exists gam_auditar on public.gam_campanha_pontos;
create trigger gam_auditar after insert or update or delete on public.gam_campanha_pontos
  for each row execute function public.gam_auditar('project_id');

alter table public.gam_campanha_pontos enable row level security;
revoke all on public.gam_campanha_pontos from anon, authenticated;
grant select, insert, update, delete on public.gam_campanha_pontos to authenticated;

drop policy if exists equipe_ler on public.gam_campanha_pontos;
create policy equipe_ler on public.gam_campanha_pontos for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));
drop policy if exists equipe_inserir on public.gam_campanha_pontos;
create policy equipe_inserir on public.gam_campanha_pontos for insert to authenticated
  with check ((select public.pode('gamificacao', 'editar')));
drop policy if exists equipe_alterar on public.gam_campanha_pontos;
create policy equipe_alterar on public.gam_campanha_pontos for update to authenticated
  using ((select public.pode('gamificacao', 'editar')))
  with check ((select public.pode('gamificacao', 'editar')));
drop policy if exists equipe_apagar on public.gam_campanha_pontos;
create policy equipe_apagar on public.gam_campanha_pontos for delete to authenticated
  using ((select public.pode('gamificacao', 'editar')));

-- Aplica as regras de uma campanha a um ponto de etapa. Idempotente (chave).
-- Igual à versão de 20261128180000, com a pontuação por empreendimento no
-- lugar do peso.
create or replace function public.gam_campanha_aplicar(p_campanha uuid, p_lanc bigint)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c        public.gam_campanhas;
  l        public.gam_lancamentos;
  v_dia    date;
  v_proj   text;
  v_base   integer;
  v_ja     bigint;
  v_extra  integer;
  v_ws     date;
  v_we     date;
  v_qtd    bigint;
  v_n      integer := 0;
  v_id     bigint;
  v_pnome  text;
  v_alvo   integer;
  m        public.gam_campanha_metas;
  pt       public.gam_campanha_pontos;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  select * into l from public.gam_lancamentos where id = p_lanc;
  if c.id is null or l.id is null or l.origem <> 'etapa' or c.ativada_em is null then return 0; end if;

  v_dia := (l.ocorrido_em at time zone 'America/Sao_Paulo')::date;
  if v_dia < c.inicio or v_dia > c.fim then return 0; end if;
  v_proj := public.gam_lanc_projeto(l);
  if not public.gam_campanha_elegivel(c, l.imobiliaria_id, v_proj, 'etapa') then return 0; end if;

  -- Teto por corretor: uma campanha por vez para o mesmo corretor.
  perform pg_advisory_xact_lock(hashtextextended('gam_camp:' || c.id::text || ':' || l.participante_id::text, 0));
  select coalesce(sum(greatest(x.pontos_ranking, x.pontos_troca)), 0) into v_ja
    from public.gam_lancamentos x
   where x.campanha_id = c.id and x.participante_id = l.participante_id and x.origem = 'bonus';
  v_base := greatest(l.pontos_ranking, l.pontos_troca);

  select * into pt from public.gam_campanha_pontos where campanha_id = c.id and project_id = v_proj;
  if pt.campanha_id is not null then
    -- Pontuação do empreendimento na campanha: o bônus é o que falta para
    -- chegar ao valor definido (nunca negativo).
    v_alvo := case l.etapa when 'visita' then pt.visita when 'em_analise' then pt.proposta else pt.venda end;
    v_extra := greatest(v_alvo - v_base, 0);
    if c.bonus_teto is not null then v_extra := least(v_extra, (c.bonus_teto - v_ja)::integer); end if;
    if v_extra > 0 then
      select name into v_pnome from public.projects where id = v_proj;
      v_id := null;
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo, ocorrido_em, campanha_id, chave, project_id)
      values
        (l.participante_id, l.imobiliaria_id, l.periodo_id, 'bonus',
         case when c.pesos_saldo in ('ambos', 'ranking') then v_extra else 0 end,
         case when c.pesos_saldo in ('ambos', 'troca') then v_extra else 0 end,
         'Campanha ' || c.nome || ': ' ||
           case l.etapa when 'visita' then 'visita' when 'em_analise' then 'proposta' else 'venda' end ||
           ' em ' || coalesce(v_pnome, 'empreendimento') || ' vale ' || v_alvo || ' pts',
         l.ocorrido_em, c.id, 'pontos:' || l.id, v_proj)
      on conflict (campanha_id, chave) where origem = 'bonus' do nothing
      returning id into v_id;
      if v_id is not null then v_n := v_n + 1; v_ja := v_ja + v_extra; end if;
    end if;
  end if;

  -- Metas de frequência da mesma etapa: credita na janela quando a contagem
  -- (até este ponto, em ordem de data) atinge a meta.
  for m in select * from public.gam_campanha_metas where campanha_id = c.id and etapa = l.etapa loop
    if m.janela = 'semana' then
      v_ws := v_dia - (extract(isodow from v_dia)::integer - 1);
      v_we := v_ws + 6;
    elsif m.janela = 'mes' then
      v_ws := date_trunc('month', v_dia)::date;
      v_we := (date_trunc('month', v_dia) + interval '1 month - 1 day')::date;
    else
      v_ws := c.inicio;
      v_we := c.fim;
    end if;
    v_ws := greatest(v_ws, c.inicio);
    v_we := least(v_we, c.fim);

    select count(*) into v_qtd
      from public.gam_lancamentos x
     where x.participante_id = l.participante_id
       and x.origem = 'etapa' and x.etapa = m.etapa
       and (x.ocorrido_em at time zone 'America/Sao_Paulo')::date between v_ws and v_we
       and (x.ocorrido_em, x.id) <= (l.ocorrido_em, l.id)
       and public.gam_campanha_elegivel(c, x.imobiliaria_id, public.gam_lanc_projeto(x), 'etapa');

    if v_qtd >= m.quantidade then
      v_extra := m.bonus;
      if c.bonus_teto is not null then v_extra := least(v_extra, (c.bonus_teto - v_ja)::integer); end if;
      if v_extra > 0 then
        v_id := null;
        insert into public.gam_lancamentos
          (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo, ocorrido_em, campanha_id, chave)
        values
          (l.participante_id, l.imobiliaria_id, l.periodo_id, 'bonus',
           case when m.saldo in ('ambos', 'ranking') then v_extra else 0 end,
           case when m.saldo in ('ambos', 'troca') then v_extra else 0 end,
           'Campanha ' || c.nome || ': meta de ' || m.quantidade || ' ' ||
             case m.etapa when 'visita' then 'visita(s)' when 'em_analise' then 'proposta(s)' else 'venda(s)' end ||
             case m.janela when 'semana' then ' na semana' when 'mes' then ' no mês' else ' na campanha' end,
           l.ocorrido_em, c.id, 'meta:' || m.id || ':' || l.participante_id || ':' || v_ws)
        on conflict (campanha_id, chave) where origem = 'bonus' do nothing
        returning id into v_id;
        if v_id is not null then v_n := v_n + 1; v_ja := v_ja + v_extra; end if;
      end if;
    end if;
  end loop;

  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_aplicar(uuid, bigint) from public, anon, authenticated;

-- Campanhas do público do corretor (ativadas; encerradas nos últimos 60 dias),
-- com regras, prêmios, progresso nas metas, posição e ganhadores. Igual à
-- versão de 20261128180000, com a pontuação por empreendimento no lugar dos pesos.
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
    continue when not public.gam_campanha_no_publico(c, v_part);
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
      'aceito', exists (select 1 from public.gam_campanha_aceites a where a.campanha_id = c.id and a.participante_id = v_part),
      'classificacoes', to_jsonb(v_tipos),
      'empreendimentos', case when c.empreendimentos is null then null else
        (select coalesce(jsonb_agg(p.name order by p.name), '[]') from public.projects p where p.id = any(c.empreendimentos)) end,
      'pontos', (select coalesce(jsonb_agg(jsonb_build_object('nome', coalesce(p.name, 'Empreendimento'),
                    'visita', w.visita, 'proposta', w.proposta, 'venda', w.venda) order by p.name), '[]')
                  from public.gam_campanha_pontos w left join public.projects p on p.id = w.project_id
                 where w.campanha_id = c.id),
      'metas', (select coalesce(jsonb_agg(jsonb_build_object(
                   'etapa', m.etapa, 'quantidade', m.quantidade, 'janela', m.janela, 'bonus', m.bonus,
                   'feito', case when v_fase = 'ativa' then (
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
      'premios', (select coalesce(jsonb_agg(jsonb_build_object('tipo', cp.tipo, 'posicao', cp.posicao, 'nome', g.nome, 'foto_url', g.foto_url)
                    order by cp.tipo, cp.posicao), '[]')
                    from public.gam_campanha_premios cp join public.gam_premios g on g.id = cp.premio_id
                   where cp.campanha_id = c.id),
      'minha_posicao', case when v_fase in ('agendada') then null else
        (select jsonb_build_object('tipo', v_meu, 'posicao', k.posicao, 'pontos', k.pontos)
           from public.gam_campanha_classificar(c.id, v_meu) k where k.participante_id = v_part) end,
      'posicao_imobiliaria', case when v_imob is null or v_fase = 'agendada' then null else
        (select jsonb_build_object('posicao', k.posicao, 'pontos', k.pontos)
           from public.gam_campanha_classificar(c.id, 'imobiliarias') k where k.imobiliaria_id = v_imob) end,
      'ganhadores', case when c.ganhadores_em is null then null else
        (select coalesce(jsonb_agg(jsonb_build_object(
                   'tipo', g.tipo, 'posicao', g.posicao,
                   'nome', case when g.tipo = 'imobiliarias' then i.nome
                                when p.autoriza_nome_ranking or p.id = v_part then p.nome
                                else public.gam_iniciais(p.nome) end,
                   'premio', pr.nome, 'eu', coalesce(p.id = v_part, false)) order by g.tipo, g.posicao), '[]')
           from public.gam_campanha_ganhadores g
           join public.gam_premios pr on pr.id = g.premio_id
           left join public.gam_participantes p on p.id = g.participante_id
           left join public.gam_imobiliarias i on i.id = g.imobiliaria_id
          where g.campanha_id = c.id and g.tipo = any(v_tipos)) end
    );
  end loop;
  return v_res;
end;
$$;

revoke execute on function public.gam_minhas_campanhas() from public, anon;
grant execute on function public.gam_minhas_campanhas() to authenticated;

-- Peso por empreendimento: removido (triggers e políticas saem com a tabela).
drop table if exists public.gam_campanha_pesos;

comment on column public.gam_campanhas.pesos_saldo is
  'Saldo (ranking, troca ou ambos) que recebe o extra da pontuação por empreendimento.';

notify pgrst, 'reload schema';
