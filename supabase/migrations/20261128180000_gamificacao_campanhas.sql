-- Gamificação, etapa 4b — campanhas, regras de bônus, classificação,
-- contestação e ganhadores. Desenho e decisões em docs/gamificacao-etapa4.md.
--
-- • Campanha: datas, público (classificações e imobiliárias), empreendimentos,
--   regras (peso por empreendimento, metas de frequência, teto), prêmios por
--   posição e regulamento.
-- • As regras travam ao ativar. Ativar processa os pontos já lançados no
--   período; depois, cada ponto novo de etapa passa pelas campanhas ativas
--   (gatilho no extrato). Bônus entram como lançamentos 'bonus' com chave
--   única: nunca em dobro.
-- • Fases (calculadas pelas datas): rascunho → agendada → ativa → apuração →
--   contestação (após o resultado prévio) → aguardando publicação → encerrada
--   (ganhadores publicados; prêmios entram em Resgates com 0 ponto).
--
-- Reverter: drop das funções e gatilhos criados aqui; drop das colunas
-- campanha_id, chave e project_id de gam_lancamentos e campanha_id de
-- gam_resgates (recriar gam_resgates_pontos_check > 0); drop das tabelas
-- gam_contestacoes, gam_campanha_ganhadores, gam_campanha_aceites,
-- gam_campanha_premios, gam_campanha_metas, gam_campanha_pesos e
-- gam_campanhas; recriar gam_processar_evento e gam_resgate_atualizar como nas
-- migrações 20261128160000 e 20261128170000.

-- ── 1. Tabelas ───────────────────────────────────────────────────────────────

create table if not exists public.gam_campanhas (
  id                   uuid primary key default gen_random_uuid(),
  nome                 text not null check (btrim(nome) <> ''),
  descricao            text,
  capa_url             text,
  inicio               date not null,
  fim                  date not null,
  -- Classificações premiadas. Autônomos participam se 'autonomos' estiver
  -- aqui; corretores de imobiliárias, se 'corretores' ou 'imobiliarias'.
  classificacoes       text[] not null default array['corretores']::text[],
  -- Nulo = todas as imobiliárias.
  imobiliarias         uuid[],
  -- Nulo = todos os empreendimentos (projects.id).
  empreendimentos      text[],
  -- Para onde vai o extra dos pesos por empreendimento.
  pesos_saldo          text not null default 'ambos' check (pesos_saldo in ('ambos', 'ranking', 'troca')),
  -- Teto de bônus por corretor na campanha (nulo = sem teto).
  bonus_teto           integer check (bonus_teto is null or bonus_teto > 0),
  contestacao_dias     integer not null default 5 check (contestacao_dias between 0 and 60),
  regulamento          text,
  ativada_em           timestamptz,
  ativada_por          uuid,
  resultado_previo_em  timestamptz,
  contestacao_ate      date,
  ganhadores_em        timestamptz,
  ganhadores_por       uuid,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  atualizado_por       uuid,
  check (fim >= inicio),
  check (cardinality(classificacoes) > 0
         and classificacoes <@ array['autonomos', 'corretores', 'imobiliarias']::text[])
);

create table if not exists public.gam_campanha_pesos (
  campanha_id  uuid not null references public.gam_campanhas(id) on delete cascade,
  project_id   text not null,
  peso         numeric(5, 2) not null check (peso > 1 and peso <= 10),
  primary key (campanha_id, project_id)
);

create table if not exists public.gam_campanha_metas (
  id           uuid primary key default gen_random_uuid(),
  campanha_id  uuid not null references public.gam_campanhas(id) on delete cascade,
  etapa        text not null check (etapa in ('visita', 'em_analise', 'venda')),
  quantidade   integer not null check (quantidade > 0),
  janela       text not null check (janela in ('semana', 'mes', 'campanha')),
  bonus        integer not null check (bonus > 0),
  saldo        text not null default 'ambos' check (saldo in ('ambos', 'ranking', 'troca'))
);
create index if not exists gam_campanha_metas_campanha on public.gam_campanha_metas (campanha_id);

create table if not exists public.gam_campanha_premios (
  campanha_id  uuid not null references public.gam_campanhas(id) on delete cascade,
  tipo         text not null check (tipo in ('autonomos', 'corretores', 'imobiliarias')),
  posicao      integer not null check (posicao between 1 and 100),
  premio_id    uuid not null references public.gam_premios(id) on delete restrict,
  primary key (campanha_id, tipo, posicao)
);

create table if not exists public.gam_campanha_aceites (
  campanha_id      uuid not null references public.gam_campanhas(id) on delete cascade,
  participante_id  uuid not null references public.gam_participantes(id) on delete restrict,
  aceito_em        timestamptz not null default now(),
  primary key (campanha_id, participante_id)
);

create table if not exists public.gam_campanha_ganhadores (
  id               uuid primary key default gen_random_uuid(),
  campanha_id      uuid not null references public.gam_campanhas(id) on delete restrict,
  tipo             text not null check (tipo in ('autonomos', 'corretores', 'imobiliarias')),
  posicao          integer not null,
  -- Quem recebe (na imobiliária, o dono). Nulo = imobiliária sem dono no CV.
  participante_id  uuid references public.gam_participantes(id) on delete restrict,
  imobiliaria_id   uuid references public.gam_imobiliarias(id) on delete restrict,
  premio_id        uuid not null references public.gam_premios(id) on delete restrict,
  pontos           bigint not null,
  resgate_id       uuid references public.gam_resgates(id) on delete restrict,
  criado_em        timestamptz not null default now(),
  unique (campanha_id, tipo, posicao)
);

create table if not exists public.gam_contestacoes (
  id               uuid primary key default gen_random_uuid(),
  participante_id  uuid not null references public.gam_participantes(id) on delete restrict,
  campanha_id      uuid references public.gam_campanhas(id) on delete restrict,
  lancamento_id    bigint references public.gam_lancamentos(id) on delete restrict,
  mensagem         text not null check (char_length(btrim(mensagem)) between 1 and 2000),
  resposta         text,
  situacao         text not null default 'aberta' check (situacao in ('aberta', 'respondida')),
  criado_em        timestamptz not null default now(),
  respondido_em    timestamptz,
  respondido_por   uuid,
  check (situacao <> 'respondida' or coalesce(btrim(resposta), '') <> '')
);
create index if not exists gam_contestacoes_situacao on public.gam_contestacoes (situacao, criado_em desc);

-- Extrato: bônus ligados à campanha, com chave única; empreendimento do ponto.
alter table public.gam_lancamentos
  add column if not exists campanha_id uuid references public.gam_campanhas(id) on delete restrict,
  add column if not exists chave       text,
  add column if not exists project_id  text;
create unique index if not exists gam_lancamentos_bonus_uma_vez
  on public.gam_lancamentos (campanha_id, chave) where origem = 'bonus';
create index if not exists gam_lancamentos_campanha on public.gam_lancamentos (campanha_id) where campanha_id is not null;

-- Resgates: prêmio de campanha entra com 0 ponto.
alter table public.gam_resgates
  add column if not exists campanha_id uuid references public.gam_campanhas(id) on delete restrict;
alter table public.gam_resgates drop constraint if exists gam_resgates_pontos_check;
alter table public.gam_resgates add constraint gam_resgates_pontos_check
  check (pontos > 0 or (pontos = 0 and campanha_id is not null));

-- ── 2. Travas ────────────────────────────────────────────────────────────────

create or replace function public.gam_campanhas_travar()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.ativada_em is not null then
      raise exception 'Campanha já ativada não pode ser excluída.' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.ativada_em is not null then
    if new.ativada_em is null then
      raise exception 'Campanha ativada não volta a rascunho.' using errcode = '42501';
    end if;
    if new.inicio is distinct from old.inicio
       or new.classificacoes is distinct from old.classificacoes
       or new.imobiliarias is distinct from old.imobiliarias
       or new.empreendimentos is distinct from old.empreendimentos
       or new.pesos_saldo is distinct from old.pesos_saldo
       or new.bonus_teto is distinct from old.bonus_teto then
      raise exception 'As regras travam ao ativar: só textos, imagem, prêmios e prorrogação do fim podem mudar.' using errcode = '42501';
    end if;
    if new.fim < old.fim then
      raise exception 'Com a campanha ativada, o fim só pode ser prorrogado.' using errcode = '42501';
    end if;
    if old.resultado_previo_em is not null and (new.fim <> old.fim or new.contestacao_dias <> old.contestacao_dias) then
      raise exception 'Resultado prévio já publicado: datas e prazo de contestação não mudam.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists gam_campanhas_travar on public.gam_campanhas;
create trigger gam_campanhas_travar before update or delete on public.gam_campanhas
  for each row execute function public.gam_campanhas_travar();

-- Pesos e metas: só em rascunho. Prêmios por posição: até publicar ganhadores.
create or replace function public.gam_campanha_regras_travar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := coalesce(new.campanha_id, old.campanha_id);
  c    public.gam_campanhas;
begin
  select * into c from public.gam_campanhas where id = v_id;
  if not found then return coalesce(new, old); end if;  -- exclusão da campanha (rascunho)
  if tg_table_name = 'gam_campanha_premios' then
    if c.ganhadores_em is not null then
      raise exception 'Ganhadores já publicados: os prêmios não mudam.' using errcode = '42501';
    end if;
  elsif c.ativada_em is not null then
    raise exception 'As regras travam ao ativar a campanha.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.gam_campanha_regras_travar() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['gam_campanha_pesos', 'gam_campanha_metas', 'gam_campanha_premios'] loop
    execute format('drop trigger if exists gam_regras_travar on public.%I', t);
    execute format('create trigger gam_regras_travar before insert or update or delete on public.%I
                      for each row execute function public.gam_campanha_regras_travar()', t);
  end loop;
end $$;

-- ── 3. Carimbo, auditoria e acesso ───────────────────────────────────────────

drop trigger if exists gam_carimbar on public.gam_campanhas;
create trigger gam_carimbar before update on public.gam_campanhas
  for each row execute function public.gam_carimbar();

do $$
declare t text;
begin
  foreach t in array array['gam_campanhas', 'gam_campanha_metas', 'gam_campanha_ganhadores', 'gam_contestacoes'] loop
    execute format('drop trigger if exists gam_auditar on public.%I', t);
    execute format('create trigger gam_auditar after insert or update or delete on public.%I for each row execute function public.gam_auditar()', t);
  end loop;
end $$;
drop trigger if exists gam_auditar on public.gam_campanha_pesos;
create trigger gam_auditar after insert or update or delete on public.gam_campanha_pesos
  for each row execute function public.gam_auditar('project_id');
drop trigger if exists gam_auditar on public.gam_campanha_premios;
create trigger gam_auditar after insert or update or delete on public.gam_campanha_premios
  for each row execute function public.gam_auditar('premio_id');

alter table public.gam_campanhas           enable row level security;
alter table public.gam_campanha_pesos      enable row level security;
alter table public.gam_campanha_metas      enable row level security;
alter table public.gam_campanha_premios    enable row level security;
alter table public.gam_campanha_aceites    enable row level security;
alter table public.gam_campanha_ganhadores enable row level security;
alter table public.gam_contestacoes        enable row level security;

revoke all on public.gam_campanhas, public.gam_campanha_pesos, public.gam_campanha_metas,
  public.gam_campanha_premios, public.gam_campanha_aceites, public.gam_campanha_ganhadores,
  public.gam_contestacoes
  from anon, authenticated;
grant select, insert, update, delete on public.gam_campanhas, public.gam_campanha_pesos,
  public.gam_campanha_metas, public.gam_campanha_premios to authenticated;
-- Aceites, ganhadores e contestações: só leitura; as funções gravam.
grant select on public.gam_campanha_aceites, public.gam_campanha_ganhadores, public.gam_contestacoes to authenticated;

do $$
declare t text;
begin
  foreach t in array array['gam_campanhas', 'gam_campanha_pesos', 'gam_campanha_metas', 'gam_campanha_premios',
                           'gam_campanha_aceites', 'gam_campanha_ganhadores', 'gam_contestacoes'] loop
    execute format('drop policy if exists equipe_ler on public.%I', t);
    execute format('create policy equipe_ler on public.%I for select to authenticated
                      using ((select public.pode(''gamificacao'', ''ver'')))', t);
  end loop;
  foreach t in array array['gam_campanhas', 'gam_campanha_pesos', 'gam_campanha_metas', 'gam_campanha_premios'] loop
    execute format('drop policy if exists equipe_inserir on public.%I', t);
    execute format('create policy equipe_inserir on public.%I for insert to authenticated
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
    execute format('drop policy if exists equipe_alterar on public.%I', t);
    execute format('create policy equipe_alterar on public.%I for update to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
    execute format('drop policy if exists equipe_apagar on public.%I', t);
    execute format('create policy equipe_apagar on public.%I for delete to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))', t);
  end loop;
end $$;

-- ── 4. Ponto de etapa grava o empreendimento ─────────────────────────────────
-- Igual à 20261128160000, mais project_id no lançamento.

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
      (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em, project_id)
    values
      (e.participante_id, v_imob, v_per, 'etapa', e.proposta_id, e.etapa, et.pontos, et.pontos, e.alcancada_em, c.project_id)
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

-- ── 5. Funções da campanha ───────────────────────────────────────────────────

-- Fase pelas datas. Também é coluna calculada no PostgREST (fase_campanha).
create or replace function public.fase_campanha(c public.gam_campanhas)
returns text
language sql
stable
as $$
  select case
           when c.ativada_em is null then 'rascunho'
           when c.ganhadores_em is not null then 'encerrada'
           when public.gam_hoje() < c.inicio then 'agendada'
           when public.gam_hoje() <= c.fim then 'ativa'
           when c.resultado_previo_em is null then 'apuracao'
           when public.gam_hoje() <= c.contestacao_ate then 'contestacao'
           else 'aguardando_publicacao'
         end;
$$;

-- Empreendimento de um lançamento (o card pode ter sido apagado depois).
create or replace function public.gam_lanc_projeto(l public.gam_lancamentos)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(l.project_id, (select cp.project_id from public.comercial_propostas cp where cp.id = l.proposta_id));
$$;

revoke execute on function public.gam_lanc_projeto(public.gam_lancamentos) from public, anon, authenticated;

-- Um ponto entra na campanha? (público e, para etapas, empreendimento)
create or replace function public.gam_campanha_elegivel(c public.gam_campanhas, p_imob uuid, p_projeto text, p_origem text)
returns boolean
language sql
immutable
as $$
  select (
           (p_imob is null and 'autonomos' = any(c.classificacoes))
           or (p_imob is not null
               and c.classificacoes && array['corretores', 'imobiliarias']::text[]
               and (c.imobiliarias is null or p_imob = any(c.imobiliarias)))
         )
     and (p_origem <> 'etapa' or c.empreendimentos is null or p_projeto = any(c.empreendimentos));
$$;

-- Aplica as regras de uma campanha a um ponto de etapa. Idempotente (chave).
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
  v_peso   numeric;
  v_extra  integer;
  v_ws     date;
  v_we     date;
  v_qtd    bigint;
  v_n      integer := 0;
  v_id     bigint;
  v_pnome  text;
  m        public.gam_campanha_metas;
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

  -- Peso por empreendimento.
  select peso into v_peso from public.gam_campanha_pesos where campanha_id = c.id and project_id = v_proj;
  if v_peso is not null then
    v_extra := round(v_base * (v_peso - 1))::integer;
    if c.bonus_teto is not null then v_extra := least(v_extra, (c.bonus_teto - v_ja)::integer); end if;
    if v_extra > 0 then
      select name into v_pnome from public.projects where id = v_proj;
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo, ocorrido_em, campanha_id, chave, project_id)
      values
        (l.participante_id, l.imobiliaria_id, l.periodo_id, 'bonus',
         case when c.pesos_saldo in ('ambos', 'ranking') then v_extra else 0 end,
         case when c.pesos_saldo in ('ambos', 'troca') then v_extra else 0 end,
         'Campanha ' || c.nome || ': ' || coalesce(v_pnome, 'empreendimento') || ' vale ' || trim(to_char(v_peso, 'FM990.99')) || 'x',
         l.ocorrido_em, c.id, 'peso:' || l.id, v_proj)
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

-- Nunca derruba quem chamou (o ponto da etapa fica, o bônus pode ser
-- reprocessado depois).
create or replace function public.gam_campanha_aplicar_seguro(p_campanha uuid, p_lanc bigint)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.gam_campanha_aplicar(p_campanha, p_lanc);
exception when others then
  raise warning 'gam_campanha_aplicar(%, %): %', p_campanha, p_lanc, sqlerrm;
  return 0;
end;
$$;

revoke execute on function public.gam_campanha_aplicar_seguro(uuid, bigint) from public, anon, authenticated;

-- Cada ponto novo de etapa passa pelas campanhas ativadas que cobrem a data.
create or replace function public.gam_lancamentos_campanhas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia date := (new.ocorrido_em at time zone 'America/Sao_Paulo')::date;
  c     record;
begin
  for c in
    select id from public.gam_campanhas
     where ativada_em is not null and v_dia between inicio and fim
  loop
    perform public.gam_campanha_aplicar_seguro(c.id, new.id);
  end loop;
  return null;
end;
$$;

revoke execute on function public.gam_lancamentos_campanhas() from public, anon, authenticated;

drop trigger if exists gam_lancamentos_campanhas on public.gam_lancamentos;
create trigger gam_lancamentos_campanhas after insert on public.gam_lancamentos
  for each row when (new.origem = 'etapa') execute function public.gam_lancamentos_campanhas();

-- Reprocessa os pontos do período da campanha (ao ativar e pelo botão).
create or replace function public.gam_campanha_reprocessar(p_campanha uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c    public.gam_campanhas;
  v_n  integer := 0;
  l    record;
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.gam_campanhas where id = p_campanha;
  if c.ativada_em is null then return 0; end if;
  for l in
    select id from public.gam_lancamentos
     where origem = 'etapa'
       and (ocorrido_em at time zone 'America/Sao_Paulo')::date between c.inicio and c.fim
     order by ocorrido_em, id
  loop
    v_n := v_n + public.gam_campanha_aplicar_seguro(c.id, l.id);
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_reprocessar(uuid) from public, anon;
grant execute on function public.gam_campanha_reprocessar(uuid) to authenticated;

create or replace function public.gam_campanha_ativar(p_campanha uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare c public.gam_campanhas;
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.gam_campanhas where id = p_campanha for update;
  if not found then raise exception 'Campanha não encontrada.' using errcode = 'P0002'; end if;
  if c.ativada_em is not null then raise exception 'A campanha já está ativada.' using errcode = '22023'; end if;
  if coalesce(btrim(c.regulamento), '') = '' then
    raise exception 'Cadastre o regulamento antes de ativar.' using errcode = '22023';
  end if;
  update public.gam_campanhas set ativada_em = now(), ativada_por = auth.uid() where id = c.id;
  return public.gam_campanha_reprocessar(c.id);
end;
$$;

revoke execute on function public.gam_campanha_ativar(uuid) from public, anon;
grant execute on function public.gam_campanha_ativar(uuid) to authenticated;

-- Classificação completa de uma campanha num tipo. Uso interno.
-- Soma, no período da campanha e no público dela: pontos de etapa (dos
-- empreendimentos da campanha), bônus desta campanha e retiradas manuais.
create or replace function public.gam_campanha_classificar(p_campanha uuid, p_tipo text)
returns table (posicao integer, participante_id uuid, imobiliaria_id uuid, pontos bigint, vendas bigint, propostas bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare c public.gam_campanhas;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  if not found or not (p_tipo = any(c.classificacoes)) then return; end if;

  return query
    with base as (
      select l.participante_id as pid, l.imobiliaria_id as imob, l.pontos_ranking as pts, l.origem, l.etapa, l.ocorrido_em
        from public.gam_lancamentos l
        join public.gam_participantes p on p.id = l.participante_id
       where l.pontos_ranking <> 0
         and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date between c.inicio and c.fim
         and (l.origem in ('etapa', 'ajuste') or (l.origem = 'bonus' and l.campanha_id = c.id))
         and (p_tipo = 'imobiliarias' or p.situacao <> 'bloqueado')
         and (case p_tipo when 'autonomos' then l.imobiliaria_id is null else l.imobiliaria_id is not null end)
         and public.gam_campanha_elegivel(c, l.imobiliaria_id, public.gam_lanc_projeto(l), l.origem)
    ),
    soma as (
      select case when p_tipo = 'imobiliarias' then null else b.pid end as pid,
             case when p_tipo = 'imobiliarias' then b.imob end as imob,
             sum(b.pts)::bigint as pts,
             count(*) filter (where b.origem = 'etapa' and b.etapa = 'venda')::bigint as vds,
             count(*) filter (where b.origem = 'etapa' and b.etapa = 'em_analise')::bigint as pps,
             max(b.ocorrido_em) filter (where b.pts > 0) as chegou
        from base b
       group by 1, 2
    )
    select (row_number() over (order by s.pts desc, s.vds desc, s.pps desc, s.chegou asc nulls last, s.pid, s.imob))::integer,
           s.pid, s.imob, s.pts, s.vds, s.pps
      from soma s
     where s.pts > 0;
end;
$$;

revoke execute on function public.gam_campanha_classificar(uuid, text) from public, anon, authenticated;

-- O participante está no público da campanha (pelo vínculo atual)?
create or replace function public.gam_campanha_no_publico(c public.gam_campanhas, p_participante uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.gam_campanha_elegivel(
           c,
           (select v.imobiliaria_id from public.gam_vinculos v where v.participante_id = p_participante and v.fim is null),
           null, 'publico');
$$;

revoke execute on function public.gam_campanha_no_publico(public.gam_campanhas, uuid) from public, anon, authenticated;

-- Classificação como cada um pode ver (mesma visibilidade dos rankings).
create or replace function public.gam_campanha_classificacao(p_campanha uuid, p_tipo text)
returns table (posicao integer, participante_id uuid, nome text, imobiliaria text,
               pontos bigint, vendas bigint, propostas bigint, eu boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c        public.gam_campanhas;
  v_part   uuid;
  v_equipe boolean := public.pode('gamificacao', 'ver');
  v_nivel  text := 'completo';
  v_imob   uuid;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  if not found then raise exception 'Campanha não encontrada.' using errcode = 'P0002'; end if;

  if not v_equipe then
    v_part := public.gam_meu_participante();
    if v_part is null or public.fase_campanha(c) in ('rascunho', 'agendada') then
      raise exception 'Classificação não disponível.' using errcode = '42501';
    end if;
    select v.nivel into v_nivel from public.gam_visibilidade v
     where v.tipo = p_tipo and v.perfil = public.gam_perfil_participante(v_part);
    if coalesce(v_nivel, 'nenhum') = 'nenhum' then
      raise exception 'Esta classificação não está disponível para o seu perfil.' using errcode = '42501';
    end if;
    select vv.imobiliaria_id into v_imob from public.gam_vinculos vv where vv.participante_id = v_part and vv.fim is null;
  end if;

  if p_tipo = 'imobiliarias' then
    return query
      select k.posicao, null::uuid, i.nome, null::text, k.pontos, k.vendas, k.propostas,
             (v_imob is not null and k.imobiliaria_id = v_imob)
        from public.gam_campanha_classificar(p_campanha, p_tipo) k
        join public.gam_imobiliarias i on i.id = k.imobiliaria_id
       where v_nivel = 'completo' or k.posicao <= 10 or k.imobiliaria_id = v_imob
       order by k.posicao;
  else
    return query
      select k.posicao,
             case when v_equipe then k.participante_id end,
             case when v_equipe or p.autoriza_nome_ranking or p.id = v_part then p.nome
                  else public.gam_iniciais(p.nome) end,
             (select i.nome from public.gam_vinculos v
                join public.gam_imobiliarias i on i.id = v.imobiliaria_id
               where v.participante_id = p.id and v.fim is null),
             k.pontos, k.vendas, k.propostas,
             coalesce(p.id = v_part, false)
        from public.gam_campanha_classificar(p_campanha, p_tipo) k
        join public.gam_participantes p on p.id = k.participante_id
       where v_nivel = 'completo' or k.posicao <= 10 or p.id = v_part
       order by k.posicao;
  end if;
end;
$$;

revoke execute on function public.gam_campanha_classificacao(uuid, text) from public, anon;
grant execute on function public.gam_campanha_classificacao(uuid, text) to authenticated;

create or replace function public.gam_campanha_resultado_previo(p_campanha uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c public.gam_campanhas;
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.gam_campanhas where id = p_campanha for update;
  if not found or public.fase_campanha(c) <> 'apuracao' then
    raise exception 'O resultado prévio é publicado depois do fim da campanha, uma vez.' using errcode = '22023';
  end if;
  update public.gam_campanhas
     set resultado_previo_em = now(),
         contestacao_ate = public.gam_hoje() + c.contestacao_dias - case when c.contestacao_dias = 0 then 1 else 0 end
   where id = c.id;
end;
$$;

revoke execute on function public.gam_campanha_resultado_previo(uuid) from public, anon;
grant execute on function public.gam_campanha_resultado_previo(uuid) to authenticated;

-- Grava os ganhadores (posição × prêmio) e manda os prêmios para Resgates.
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
  v_res    uuid;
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

  for pr in
    select cp.tipo, cp.posicao, cp.premio_id, g.nome as premio_nome
      from public.gam_campanha_premios cp
      join public.gam_premios g on g.id = cp.premio_id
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
    if v_dest is not null then
      insert into public.gam_resgates (participante_id, premio_id, premio_nome, pontos, campanha_id)
      values (v_dest, pr.premio_id, pr.premio_nome, 0, c.id)
      returning id into v_res;
    end if;

    insert into public.gam_campanha_ganhadores
      (campanha_id, tipo, posicao, participante_id, imobiliaria_id, premio_id, pontos, resgate_id)
    values
      (c.id, pr.tipo, pr.posicao, v_dest, k.imobiliaria_id, pr.premio_id, k.pontos, v_res);
    v_n := v_n + 1;
  end loop;

  update public.gam_campanhas set ganhadores_em = now(), ganhadores_por = auth.uid() where id = c.id;
  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_publicar_ganhadores(uuid) from public, anon;
grant execute on function public.gam_campanha_publicar_ganhadores(uuid) to authenticated;

-- Resgate: prêmio de campanha (0 ponto) não mexe em pontos nem estoque.
-- Igual à 20261128170000, exceto a reposição de estoque só para troca.
create or replace function public.gam_resgate_atualizar(p_resgate uuid, p_acao text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r  public.gam_resgates;
  l  record;
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão para alterar resgates.' using errcode = '42501';
  end if;

  select * into r from public.gam_resgates where id = p_resgate for update;
  if not found then
    raise exception 'Resgate não encontrado.' using errcode = 'P0002';
  end if;

  if p_acao = 'aprovar' then
    if r.situacao <> 'pedido' then
      raise exception 'Só um pedido novo pode ser aprovado.' using errcode = '22023';
    end if;
    update public.gam_resgates set situacao = 'aprovado', aprovado_em = now(), aprovado_por = auth.uid() where id = r.id;

  elsif p_acao = 'entregar' then
    if r.situacao <> 'aprovado' then
      raise exception 'Aprove o resgate antes de marcar a entrega.' using errcode = '22023';
    end if;
    update public.gam_resgates set situacao = 'entregue', entregue_em = now(), entregue_por = auth.uid() where id = r.id;

  elsif p_acao = 'recusar' then
    if r.situacao not in ('pedido', 'aprovado') then
      raise exception 'Resgate já entregue ou recusado não pode ser recusado.' using errcode = '22023';
    end if;
    if coalesce(btrim(p_motivo), '') = '' then
      raise exception 'Informe o motivo da recusa.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set situacao = 'recusado', motivo_recusa = btrim(p_motivo), recusado_em = now(), recusado_por = auth.uid()
     where id = r.id;
    for l in
      select periodo_id, imobiliaria_id, -pontos_troca as pontos
        from public.gam_lancamentos
       where resgate_id = r.id and origem = 'resgate'
    loop
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id)
      values
        (r.participante_id, l.imobiliaria_id, l.periodo_id, 'devolucao_resgate', l.pontos, btrim(p_motivo), r.id);
    end loop;
    if r.pontos > 0 then
      update public.gam_premios set estoque = estoque + 1 where id = r.premio_id and estoque is not null;
    end if;

  else
    raise exception 'Ação desconhecida: %', p_acao using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.gam_resgate_atualizar(uuid, text, text) from public, anon;
grant execute on function public.gam_resgate_atualizar(uuid, text, text) to authenticated;

-- Empreendimentos da Tabela de Vendas (para escolher na campanha).
create or replace function public.gam_empreendimentos()
returns table (id text, nome text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    select p.id, p.name
      from public.projects p
      left join public.sienge_project_display d on d.project_id = p.id
     where exists (select 1 from public.sienge_tabela_vendas t where t.project_id = p.id)
       and not coalesce(d.hidden, false)
     order by d.sort_order nulls last, p.name;
end;
$$;

revoke execute on function public.gam_empreendimentos() from public, anon;
grant execute on function public.gam_empreendimentos() to authenticated;

-- ── 6. Área do corretor ──────────────────────────────────────────────────────

-- Campanhas do público do corretor (ativadas; encerradas nos últimos 60 dias),
-- com regras, prêmios, progresso nas metas, posição e ganhadores.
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
      'pesos', (select coalesce(jsonb_agg(jsonb_build_object('nome', coalesce(p.name, 'Empreendimento'), 'peso', w.peso) order by w.peso desc), '[]')
                  from public.gam_campanha_pesos w left join public.projects p on p.id = w.project_id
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

create or replace function public.gam_aceitar_regulamento(p_campanha uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_part uuid := public.gam_meu_participante();
  c      public.gam_campanhas;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  if v_part is null or c.id is null or c.ativada_em is null or not public.gam_campanha_no_publico(c, v_part) then
    raise exception 'Campanha não disponível.' using errcode = '42501';
  end if;
  insert into public.gam_campanha_aceites (campanha_id, participante_id) values (c.id, v_part)
  on conflict do nothing;
end;
$$;

revoke execute on function public.gam_aceitar_regulamento(uuid) from public, anon;
grant execute on function public.gam_aceitar_regulamento(uuid) to authenticated;

-- Contestação: o corretor escreve; a equipe responde.
create or replace function public.gam_contestar(p_mensagem text, p_campanha uuid default null, p_lancamento bigint default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_part uuid := public.gam_meu_participante();
  c      public.gam_campanhas;
  v_id   uuid;
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_mensagem), '') = '' then
    raise exception 'Escreva o que precisa ser revisto.' using errcode = '22023';
  end if;
  if (select count(*) from public.gam_contestacoes where participante_id = v_part and situacao = 'aberta') >= 3 then
    raise exception 'Você já tem 3 contestações aguardando resposta. Aguarde a resposta da Uchôa.' using errcode = '22023';
  end if;
  if p_campanha is not null then
    select * into c from public.gam_campanhas where id = p_campanha;
    if c.id is null or c.ativada_em is null or not public.gam_campanha_no_publico(c, v_part) then
      raise exception 'Campanha não disponível.' using errcode = '42501';
    end if;
  end if;
  if p_lancamento is not null and not exists (
       select 1 from public.gam_lancamentos where id = p_lancamento and participante_id = v_part) then
    raise exception 'Lançamento não encontrado.' using errcode = '42501';
  end if;
  insert into public.gam_contestacoes (participante_id, campanha_id, lancamento_id, mensagem)
  values (v_part, p_campanha, p_lancamento, left(btrim(p_mensagem), 2000))
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.gam_contestar(text, uuid, bigint) from public, anon;
grant execute on function public.gam_contestar(text, uuid, bigint) to authenticated;

create or replace function public.gam_minhas_contestacoes()
returns table (id uuid, campanha text, mensagem text, resposta text, situacao text, criado_em timestamptz, respondido_em timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select k.id, c.nome, k.mensagem, k.resposta, k.situacao, k.criado_em, k.respondido_em
    from public.gam_contestacoes k
    left join public.gam_campanhas c on c.id = k.campanha_id
   where k.participante_id = public.gam_meu_participante()
   order by k.criado_em desc;
$$;

revoke execute on function public.gam_minhas_contestacoes() from public, anon;
grant execute on function public.gam_minhas_contestacoes() to authenticated;

create or replace function public.gam_contestacao_responder(p_contestacao uuid, p_resposta text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_resposta), '') = '' then
    raise exception 'Escreva a resposta.' using errcode = '22023';
  end if;
  update public.gam_contestacoes
     set situacao = 'respondida', resposta = btrim(p_resposta), respondido_em = now(), respondido_por = auth.uid()
   where id = p_contestacao and situacao = 'aberta';
  if not found then
    raise exception 'Contestação não encontrada ou já respondida.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.gam_contestacao_responder(uuid, text) from public, anon;
grant execute on function public.gam_contestacao_responder(uuid, text) to authenticated;
