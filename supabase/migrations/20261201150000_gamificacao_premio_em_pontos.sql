-- Campanhas: prêmio por posição em pontos.
--
-- Pedido de 01/12/2026: no prêmio por posição dá para escolher um prêmio do
-- catálogo (ou cadastrar um novo ali mesmo, no Orbit) ou estipular uma
-- quantidade de pontos para o ganhador receber. Os dois descontam do valor da
-- meta da campanha (pontos × valor do ponto).
--
-- • gam_campanha_premios: premio_id OU pontos (um dos dois).
-- • Ao publicar os ganhadores, o prêmio em pontos vira lançamento de bônus no
--   saldo de troca do ganhador (na imobiliária, do dono), no período de resgate
--   que cobre a data da publicação. Não entra no ranking nem na classificação
--   da campanha (sem campanha_id no lançamento).

alter table public.gam_campanha_premios alter column premio_id drop not null;
alter table public.gam_campanha_premios add column if not exists pontos integer check (pontos is null or pontos > 0);
alter table public.gam_campanha_premios drop constraint if exists gam_campanha_premios_um_premio;
alter table public.gam_campanha_premios add constraint gam_campanha_premios_um_premio
  check ((premio_id is null) <> (pontos is null));

alter table public.gam_campanha_ganhadores alter column premio_id drop not null;
alter table public.gam_campanha_ganhadores add column if not exists pontos_premio integer check (pontos_premio is null or pontos_premio > 0);
alter table public.gam_campanha_ganhadores add column if not exists lancamento_id bigint references public.gam_lancamentos(id) on delete restrict;

comment on column public.gam_campanha_premios.pontos is 'Prêmio em pontos (troca) no lugar de um prêmio do catálogo.';
comment on column public.gam_campanha_ganhadores.pontos_premio is 'Pontos de troca recebidos como prêmio (quando o prêmio da posição é em pontos).';

create or replace function public.gam_campanha_publicar_ganhadores(p_campanha uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c        public.gam_campanhas;
  pr       record;
  k        record;
  v_dest   uuid;
  v_imob   uuid;
  v_res    uuid;
  v_lanc   bigint;
  v_per    uuid;
  v_n      integer := 0;
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.gam_campanhas where id = p_campanha for update;
  if not found or public.fase_campanha(c) <> 'aguardando_publicacao' then
    raise exception 'Os ganhadores são publicados depois do prazo de contestação.' using errcode = '22023';
  end if;
  if exists (select 1 from public.gam_contestacoes where campanha_id = c.id and situacao = 'aberta') then
    raise exception 'Responda as contestações da campanha antes de publicar os ganhadores.' using errcode = '22023';
  end if;
  if exists (select 1 from public.gam_campanha_premios where campanha_id = c.id and pontos is not null) then
    select id into v_per from public.gam_periodos where public.gam_hoje() between inicio and fim_acumulo order by inicio desc limit 1;
    if v_per is null then
      raise exception 'Nenhum período de resgate cobre hoje. Cadastre um em Kanban e períodos para creditar os prêmios em pontos.' using errcode = '22023';
    end if;
  end if;

  for pr in
    select cp.tipo, cp.posicao, cp.premio_id, cp.pontos, g.nome as premio_nome
      from public.gam_campanha_premios cp
      left join public.gam_premios g on g.id = cp.premio_id
     where cp.campanha_id = c.id
     order by cp.tipo, cp.posicao
  loop
    select * into k from public.gam_campanha_classificar(c.id, pr.tipo) x where x.posicao = pr.posicao;
    if not found then continue; end if;  -- ninguém nesta posição

    if pr.tipo = 'imobiliarias' then
      select v.participante_id into v_dest
        from public.gam_vinculos v
        join public.gam_participantes p on p.id = v.participante_id
       where v.imobiliaria_id = k.imobiliaria_id and v.fim is null and v.papel = 'dono' and p.no_cv
       order by v.inicio limit 1;
    else
      v_dest := k.participante_id;
    end if;

    v_res := null;
    v_lanc := null;
    if v_dest is not null and pr.premio_id is not null then
      insert into public.gam_resgates (participante_id, premio_id, premio_nome, pontos, campanha_id)
      values (v_dest, pr.premio_id, pr.premio_nome, 0, c.id)
      returning id into v_res;
    elsif v_dest is not null and pr.pontos is not null then
      select v.imobiliaria_id into v_imob from public.gam_vinculos v where v.participante_id = v_dest and v.fim is null;
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo, ocorrido_em)
      values
        (v_dest, v_imob, v_per, 'bonus', 0, pr.pontos,
         'Campanha ' || c.nome || ': prêmio do ' || pr.posicao || 'º lugar', now())
      returning id into v_lanc;
    end if;

    insert into public.gam_campanha_ganhadores
      (campanha_id, tipo, posicao, participante_id, imobiliaria_id, premio_id, pontos, resgate_id, pontos_premio, lancamento_id)
    values
      (c.id, pr.tipo, pr.posicao, v_dest, k.imobiliaria_id, pr.premio_id, k.pontos, v_res, pr.pontos, v_lanc);
    v_n := v_n + 1;
  end loop;

  update public.gam_campanhas set ganhadores_em = now(), ganhadores_por = auth.uid() where id = c.id;
  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_publicar_ganhadores(uuid) from public, anon;
grant execute on function public.gam_campanha_publicar_ganhadores(uuid) to authenticated;

-- Campanhas do corretor: prêmios e ganhadores com prêmio em pontos.
-- Igual à versão de 20261130230000, com left join nos prêmios.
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
      'premios', (select coalesce(jsonb_agg(jsonb_build_object('tipo', cp.tipo, 'posicao', cp.posicao, 'nome', coalesce(g.nome, cp.pontos || ' pontos'), 'foto_url', g.foto_url, 'pontos', cp.pontos)
                    order by cp.tipo, cp.posicao), '[]')
                    from public.gam_campanha_premios cp left join public.gam_premios g on g.id = cp.premio_id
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

revoke execute on function public.gam_minhas_campanhas() from public, anon;
grant execute on function public.gam_minhas_campanhas() to authenticated;

notify pgrst, 'reload schema';
