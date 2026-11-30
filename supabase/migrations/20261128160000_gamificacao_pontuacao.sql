-- Gamificação, etapa 3 — pontuação automática pelo kanban de Propostas.
-- Desenho e decisões em docs/gamificacao-etapa3.md.
--
-- • A primeira vez que um card alcança Visitas, Propostas em análise ou Venda,
--   grava-se um evento (gam_eventos) e tenta-se pontuar. Tudo no banco, pelo
--   identificador da etapa.
-- • O corretor do card é texto. Ele é ligado ao participante pelo nome (a lista
--   dos formulários vem do CV; não há nomes repetidos na base). Só pontua quem
--   já tinha ativado a conta no Programa de Parceiros quando a etapa foi
--   alcançada; quem não ativou não pontua, nem depois.
-- • Pendências corrigíveis (corretor não identificado, card sem cliente ou sem
--   empreendimento, data sem período) pontuam depois, com a data original.
-- • Erro na pontuação nunca impede o kanban: o evento fica pendente com o erro.
-- • Sem regra de visita repetida: o mesmo cliente pontua para qualquer corretor
--   (decisão de 28/11/2026). gam_config.janela_visita_dias fica sem uso.
--
-- • Retirada manual de pontos: administrador ou master (antes, só administrador).
--   É a única coisa que diminui o ranking; resgate mexe só no saldo de troca.
--
-- Reverter: drop trigger gam_kanban_pontuar em comercial_propostas e
-- gam_periodos_reprocessar em gam_periodos; drop das funções criadas aqui e da
-- tabela gam_eventos; recriar get_form_visita sem a união com gam_participantes
-- e gam_retirar_pontos com exigir_admin() (20261128130000).

-- ── 1. Nome normalizado e identificação do corretor ──────────────────────────

create or replace function public.gam_normalizar_nome(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(lower(translate(
    btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
  )), '');
$$;

create index if not exists gam_participantes_nome_norm
  on public.gam_participantes (public.gam_normalizar_nome(nome));

-- Participante com aquele nome. Nulo se não há nenhum ou se há mais de um.
create or replace function public.gam_identificar_corretor(p_nome text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when count(*) = 1 then (array_agg(id))[1] end
    from public.gam_participantes
   where public.gam_normalizar_nome(nome) = public.gam_normalizar_nome(p_nome)
     and public.gam_normalizar_nome(p_nome) is not null;
$$;

revoke execute on function public.gam_identificar_corretor(text) from public, anon, authenticated;

-- Lista para os formulários do Comercial (a equipe do Comercial não tem acesso
-- ao módulo Gamificação, então lê por aqui: só nome e imobiliária).
create or replace function public.gam_corretores_cv()
returns table (nome text, imobiliaria text)
language sql
stable
security definer
set search_path = public
as $$
  select p.nome, coalesce(i.nome, 'Autônomo')
    from public.gam_participantes p
    left join public.gam_vinculos v on v.participante_id = p.id and v.fim is null
    left join public.gam_imobiliarias i on i.id = v.imobiliaria_id
   where p.no_cv and public.eh_equipe()
   order by p.nome;
$$;

revoke execute on function public.gam_corretores_cv() from public, anon;
grant execute on function public.gam_corretores_cv() to authenticated;

-- ── 2. Eventos do card ───────────────────────────────────────────────────────

create table if not exists public.gam_eventos (
  id               bigint generated always as identity primary key,
  -- Sem FK de propósito (como no extrato): excluir o card não apaga o evento.
  proposta_id      uuid not null,
  etapa            text not null check (etapa in ('visita', 'em_analise', 'venda')),
  alcancada_em     timestamptz not null default now(),
  -- Corretor do card quando a etapa foi alcançada (texto e participante).
  corretor_texto   text,
  participante_id  uuid references public.gam_participantes(id) on delete restrict,
  situacao         text not null default 'pendente' check (situacao in ('pendente', 'pontuado', 'nao_pontua')),
  motivo           text,
  lancamento_id    bigint references public.gam_lancamentos(id) on delete restrict,
  atualizado_em    timestamptz not null default now(),
  unique (proposta_id, etapa),
  check (situacao <> 'pontuado' or lancamento_id is not null)
);
create index if not exists gam_eventos_pendentes on public.gam_eventos (situacao) where situacao = 'pendente';
create index if not exists gam_eventos_participante on public.gam_eventos (participante_id);

alter table public.gam_eventos enable row level security;
revoke all on public.gam_eventos from anon, authenticated;
grant select on public.gam_eventos to authenticated;

drop policy if exists equipe_ler on public.gam_eventos;
create policy equipe_ler on public.gam_eventos for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));

-- ── 3. Pontuar um evento ─────────────────────────────────────────────────────

create or replace function public.gam_processar_evento(p_evento bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e        public.gam_eventos;
  c        public.comercial_propostas;
  cfg      public.gam_config;
  et       public.gam_etapas_pontuacao;
  p        public.gam_participantes;
  v_dia    date;
  v_per    uuid;
  v_imob   uuid;
  v_lanc   bigint;
  v_sit    text;
  v_motivo text;
begin
  select * into e from public.gam_eventos where id = p_evento for update;
  if not found or e.situacao <> 'pendente' then return; end if;

  select * into c   from public.comercial_propostas where id = e.proposta_id;
  select * into cfg from public.gam_config where id = 'default';
  select * into et  from public.gam_etapas_pontuacao where etapa = e.etapa;
  if e.participante_id is not null then
    select * into p from public.gam_participantes where id = e.participante_id;
  end if;
  v_dia := (e.alcancada_em at time zone 'America/Sao_Paulo')::date;

  -- Regras definitivas primeiro; depois as pendências corrigíveis.
  if c.id is null then
    v_sit := 'nao_pontua'; v_motivo := 'Card excluído antes de pontuar.';
  elsif cfg.lancamento_em is null or v_dia < cfg.lancamento_em then
    v_sit := 'nao_pontua'; v_motivo := 'Etapa alcançada antes do lançamento do programa.';
  elsif et.etapa is null or not et.ativa or et.pontos <= 0 then
    v_sit := 'nao_pontua'; v_motivo := 'Etapa sem pontuação ligada nesta data.';
  elsif e.participante_id is null then
    v_sit := 'pendente'; v_motivo := 'Corretor não encontrado na base do CV. Escolha o corretor da lista no card.';
  elsif p.situacao = 'bloqueado' then
    v_sit := 'nao_pontua'; v_motivo := 'Corretor bloqueado no Programa de Parceiros.';
  elsif p.ativado_em is null or p.ativado_em > e.alcancada_em then
    v_sit := 'nao_pontua'; v_motivo := 'Corretor ainda não tinha ativado a conta no Programa de Parceiros.';
  elsif coalesce(btrim(c.cliente), '') = '' then
    v_sit := 'pendente'; v_motivo := 'Card sem cliente.';
  elsif c.project_id is null then
    v_sit := 'pendente'; v_motivo := 'Card sem empreendimento.';
  else
    select id into v_per from public.gam_periodos
     where v_dia between inicio and fim_acumulo;
    if v_per is null then
      v_sit := 'pendente'; v_motivo := 'Nenhum período cadastrado para esta data.';
    end if;
  end if;

  if v_sit is null then
    -- Imobiliária do corretor na data (nulo = autônomo).
    select imobiliaria_id into v_imob
      from public.gam_vinculos
     where participante_id = e.participante_id
       and inicio <= v_dia and (fim is null or fim >= v_dia)
     order by inicio desc limit 1;
    if not found then
      select imobiliaria_id into v_imob from public.gam_vinculos
       where participante_id = e.participante_id and fim is null;
    end if;

    insert into public.gam_lancamentos
      (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em)
    values
      (e.participante_id, v_imob, v_per, 'etapa', e.proposta_id, e.etapa, et.pontos, et.pontos, e.alcancada_em)
    on conflict do nothing
    returning id into v_lanc;

    if v_lanc is null then
      v_sit := 'nao_pontua'; v_motivo := 'Esta etapa do card já tinha pontuado.';
    else
      v_sit := 'pontuado'; v_motivo := null;
    end if;
  end if;

  update public.gam_eventos
     set situacao = v_sit, motivo = v_motivo, lancamento_id = v_lanc, atualizado_em = now()
   where id = e.id;
end;
$$;

revoke execute on function public.gam_processar_evento(bigint) from public, anon, authenticated;

-- Tenta pontuar sem nunca derrubar quem chamou (o kanban).
create or replace function public.gam_processar_evento_seguro(p_evento bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.gam_processar_evento(p_evento);
exception when others then
  update public.gam_eventos
     set motivo = left('Erro ao pontuar: ' || sqlerrm, 500), atualizado_em = now()
   where id = p_evento and situacao = 'pendente';
end;
$$;

revoke execute on function public.gam_processar_evento_seguro(bigint) from public, anon, authenticated;

-- ── 4. Gatilho do kanban ─────────────────────────────────────────────────────

create or replace function public.gam_kanban_pontuar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_part uuid;
  r      record;
begin
  -- Etapa que pontua alcançada (no cadastro ou numa mudança de etapa).
  if new.etapa in ('visita', 'em_analise', 'venda')
     and (tg_op = 'INSERT' or new.etapa is distinct from old.etapa) then
    v_part := public.gam_identificar_corretor(new.corretor);
    insert into public.gam_eventos (proposta_id, etapa, corretor_texto, participante_id)
    values (new.id, new.etapa, nullif(btrim(new.corretor), ''), v_part)
    on conflict (proposta_id, etapa) do nothing;
  end if;

  -- Corretor corrigido no card: liga os eventos que ainda não tinham corretor.
  -- Os que já tinham ficam com o corretor da época (troca não move pontos).
  if tg_op = 'UPDATE' and new.corretor is distinct from old.corretor then
    v_part := public.gam_identificar_corretor(new.corretor);
    if v_part is not null then
      update public.gam_eventos
         set participante_id = v_part, corretor_texto = nullif(btrim(new.corretor), ''), atualizado_em = now()
       where proposta_id = new.id and situacao = 'pendente' and participante_id is null;
    end if;
  end if;

  for r in select id from public.gam_eventos where proposta_id = new.id and situacao = 'pendente' loop
    perform public.gam_processar_evento_seguro(r.id);
  end loop;
  return null;
exception when others then
  -- Nada da gamificação pode impedir a gravação do card.
  raise warning 'gam_kanban_pontuar: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.gam_kanban_pontuar() from public, anon, authenticated;

drop trigger if exists gam_kanban_pontuar on public.comercial_propostas;
create trigger gam_kanban_pontuar
  after insert or update on public.comercial_propostas
  for each row execute function public.gam_kanban_pontuar();

-- ── 5. Reprocessar pendências ────────────────────────────────────────────────
-- Quando um período é cadastrado ou alterado, e pelo botão na aba Kanban e
-- períodos (módulo gamificação = editar).

create or replace function public.gam_reprocessar_pendentes()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r       record;
  v_antes integer;
begin
  if auth.uid() is not null and not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão para reprocessar a pontuação.' using errcode = '42501';
  end if;
  select count(*) into v_antes from public.gam_eventos where situacao = 'pendente';
  for r in select id from public.gam_eventos where situacao = 'pendente' order by alcancada_em loop
    perform public.gam_processar_evento_seguro(r.id);
  end loop;
  return v_antes - (select count(*) from public.gam_eventos where situacao = 'pendente');
end;
$$;

revoke execute on function public.gam_reprocessar_pendentes() from public, anon;
grant execute on function public.gam_reprocessar_pendentes() to authenticated;

create or replace function public.gam_periodos_reprocessar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.gam_reprocessar_pendentes();
  return null;
end;
$$;

revoke execute on function public.gam_periodos_reprocessar() from public, anon, authenticated;

drop trigger if exists gam_periodos_reprocessar on public.gam_periodos;
create trigger gam_periodos_reprocessar
  after insert or update on public.gam_periodos
  for each statement execute function public.gam_periodos_reprocessar();

-- ── 6. Formulário público de visitas: corretores do CV nas sugestões ─────────

create or replace function public.get_form_visita(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_link public.comercial_visita_links%rowtype;
begin
  select * into v_link from public.comercial_visita_links where token = p_token and ativo;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'nome',  v_link.nome,
    'local', v_link.local,
    'locais', jsonb_build_array('Casa Uchôa', 'Stand Gênova', 'Escritório Central'),
    'hoje', (now() at time zone 'America/Sao_Paulo')::date,
    -- Mesmo recorte do formulário interno: versão principal com unidades, sem os ocultos.
    'empreendimentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.name) order by coalesce(d.sort_order, 999), p.name)
        from public.projects p
        left join public.sienge_project_display d on d.project_id = p.id
       where coalesce(d.hidden, false) = false
         and exists (
           select 1
             from public.sienge_tabela_vendas_versoes v
             join public.sienge_tabela_vendas u on u.versao_id = v.id
            where v.project_id = p.id and v.principal
         )
    ), '[]'::jsonb),
    -- Corretores do CV (base do Programa de Parceiros) e os já usados no kanban.
    'corretores', coalesce((
      select jsonb_agg(c order by c)
        from (
          select distinct btrim(nome) as c from public.gam_participantes where no_cv
          union
          select distinct btrim(corretor) from public.comercial_propostas where btrim(corretor) <> ''
          union
          select distinct btrim(corretor) from public.comercial_movimentos where btrim(coalesce(corretor, '')) <> ''
        ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- ── 7. Retirada manual: administrador ou master ──────────────────────────────
-- Mesmo corpo da 20261128130000; muda só quem pode. Deduz no máximo até zerar
-- cada saldo do período, com motivo, e vai para a auditoria (gatilho gam_auditar).

create or replace function public.gam_retirar_pontos(
  p_participante uuid,
  p_periodo      uuid,
  p_ranking      integer,
  p_troca        integer,
  p_motivo       text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ranking bigint;
  v_troca   bigint;
  v_tira_r  integer;
  v_tira_t  integer;
  v_imob    uuid;
  v_id      bigint;
begin
  if not public.is_permission_level_1() then
    raise exception 'Só o administrador ou o master retira pontos.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_motivo), '') = '' then
    raise exception 'Informe o motivo da retirada.' using errcode = '22023';
  end if;
  if coalesce(p_ranking, 0) < 0 or coalesce(p_troca, 0) < 0 or coalesce(p_ranking, 0) + coalesce(p_troca, 0) = 0 then
    raise exception 'Informe quantos pontos retirar (valores positivos).' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_participante::text || ':' || p_periodo::text, 0));
  select coalesce(sum(pontos_ranking), 0), coalesce(sum(pontos_troca), 0)
    into v_ranking, v_troca
    from public.gam_lancamentos
   where participante_id = p_participante and periodo_id = p_periodo;

  v_tira_r := least(coalesce(p_ranking, 0), greatest(v_ranking, 0));
  v_tira_t := least(coalesce(p_troca, 0), greatest(v_troca, 0));
  if v_tira_r = 0 and v_tira_t = 0 then
    raise exception 'O saldo já está zerado.' using errcode = '22023';
  end if;

  -- Imobiliária do vínculo aberto (ajuste é registrado na data de hoje).
  select imobiliaria_id into v_imob
    from public.gam_vinculos
   where participante_id = p_participante and fim is null;

  insert into public.gam_lancamentos
    (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo)
  values
    (p_participante, v_imob, p_periodo, 'ajuste', -v_tira_r, -v_tira_t, btrim(p_motivo))
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.gam_retirar_pontos(uuid, uuid, integer, integer, text) from public, anon;
grant execute on function public.gam_retirar_pontos(uuid, uuid, integer, integer, text) to authenticated;
