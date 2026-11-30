-- =============================================================================
-- Gamificação — etapa 1: estrutura de dados e permissões
-- -----------------------------------------------------------------------------
-- Especificação: docs/gamificacao.md e docs/gamificacao-etapa1.md.
-- Depende de 20261128120000_perfil_sem_acesso (perfil 'sem_acesso').
--
-- 1. Equipe x corretor. Corretores e equipe dividem o Supabase Auth; até aqui
--    várias políticas tratavam "usuário logado" como equipe. eh_equipe() é
--    verdadeira só para quem tem users_profile com perfil diferente de
--    'sem_acesso', e entra como política RESTRICTIVE (soma com AND) em toda
--    tabela do schema public, nos arquivos de avatars/attachments e no
--    realtime. Para a equipe nada muda. O corretor não ganha users_profile:
--    handle_new_user ignora contas com app_metadata.tipo = 'corretor', que só
--    a service role consegue gravar.
--
-- 2. Tabelas gam_*: imobiliárias, participantes, vínculos, configuração,
--    etapas que pontuam, períodos (= temporadas), extrato e auditoria.
--
-- 3. Extrato (gam_lancamentos): ninguém altera nem apaga; uma proposta pontua
--    uma vez por etapa; os saldos de ranking e de troca, por período, saem dele
--    (view gam_saldos) e nunca ficam negativos — a retirada manual deduz no
--    máximo até zerar.
--
-- 4. Módulo 'gamificacao' na matriz de Perfis e acessos (master = editar).
--
-- Fora desta etapa: cálculo automático pelo kanban (etapa 3), campanhas,
-- prêmios e resgates (etapa 4), LP (etapa 5), avisos (etapa 6).
-- =============================================================================

-- ── 1. Equipe x corretor ─────────────────────────────────────────────────────

create or replace function public.eh_equipe()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select perfil <> 'sem_acesso' from public.users_profile where id = auth.uid()), false);
$$;

revoke execute on function public.eh_equipe() from public, anon;
grant execute on function public.eh_equipe() to authenticated;

-- Conta de corretor (app_metadata.tipo = 'corretor') não vira usuário do Orbit.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'tipo', '') = 'corretor' then
    return new;
  end if;
  insert into public.users_profile (id, name, email, role, perfil)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.email,
    'user',
    'sem_acesso'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Toda tabela do public (exceto as gam_*, que têm regras próprias abaixo)
-- passa a exigir equipe. RESTRICTIVE: soma com as políticas que já existem.
do $$
declare r record;
begin
  for r in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and c.relrowsecurity
       and c.relname not like 'gam\_%'
  loop
    execute format('drop policy if exists so_equipe on public.%I', r.relname);
    execute format(
      'create policy so_equipe on public.%I as restrictive for all to authenticated
         using ((select public.eh_equipe())) with check ((select public.eh_equipe()))',
      r.relname);
  end loop;
end $$;

-- Arquivos internos: só a equipe envia, troca, apaga ou lista.
drop policy if exists so_equipe_arquivos on storage.objects;
create policy so_equipe_arquivos on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('avatars', 'attachments') or (select public.eh_equipe()))
  with check (bucket_id not in ('avatars', 'attachments') or (select public.eh_equipe()));

-- Realtime: a política atual libera a qualquer logado os tópicos que não são
-- de tarefas (ELSE true).
drop policy if exists so_equipe on realtime.messages;
create policy so_equipe on realtime.messages
  as restrictive for all to authenticated
  using ((select public.eh_equipe()))
  with check ((select public.eh_equipe()));

-- ── 2. Módulo na matriz de permissões ────────────────────────────────────────

insert into public.perfis_permissoes (perfil, modulo, nivel)
select p, 'gamificacao', case when p = 'master' then 'editar' else 'nenhum' end
  from unnest(array['master', 'analista', 'assistente', 'financeiro', 'consultoria']) as p
on conflict (perfil, modulo) do nothing;

-- ── 3. Tabelas ───────────────────────────────────────────────────────────────

create table if not exists public.gam_imobiliarias (
  id             uuid primary key default gen_random_uuid(),
  cv_id          text unique,
  nome           text not null check (btrim(nome) <> ''),
  cnpj           text check (cnpj is null or cnpj ~ '^\d{14}$'),
  ativa          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

create table if not exists public.gam_participantes (
  id                     uuid primary key default gen_random_uuid(),
  auth_user_id           uuid unique references auth.users(id) on delete set null,
  cv_corretor_id         text unique,
  cpf                    text not null unique check (cpf ~ '^\d{11}$'),
  nome                   text not null check (btrim(nome) <> ''),
  email                  text,
  telefone               text,
  creci                  text,
  situacao               text not null default 'pendente' check (situacao in ('pendente', 'ativo', 'bloqueado')),
  bloqueio_motivo        text,
  -- LGPD: nome e foto só aparecem no ranking com autorização.
  autoriza_nome_ranking  boolean not null default false,
  autoriza_foto_ranking  boolean not null default false,
  foto_path              text,
  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now(),
  check (situacao <> 'bloqueado' or coalesce(btrim(bloqueio_motivo), '') <> '')
);
create unique index if not exists gam_participantes_email_unico
  on public.gam_participantes (lower(email)) where email is not null;

-- Histórico de imobiliária. imobiliaria_id nulo = autônomo. Um vínculo aberto
-- por vez; os pontos guardam a imobiliária da data (troca não leva os antigos).
create table if not exists public.gam_vinculos (
  id               uuid primary key default gen_random_uuid(),
  participante_id  uuid not null references public.gam_participantes(id) on delete restrict,
  imobiliaria_id   uuid references public.gam_imobiliarias(id) on delete restrict,
  papel            text not null default 'corretor' check (papel in ('corretor', 'gerente', 'dono')),
  inicio           date not null default (now() at time zone 'America/Sao_Paulo')::date,
  fim              date,
  criado_em        timestamptz not null default now(),
  check (fim is null or fim >= inicio),
  check (imobiliaria_id is not null or papel = 'corretor')
);
create unique index if not exists gam_vinculos_um_aberto
  on public.gam_vinculos (participante_id) where fim is null;

create table if not exists public.gam_config (
  id                     text primary key default 'default' check (id = 'default'),
  -- Nulo = programa não lançado: nada pontua. Etapas alcançadas antes desta
  -- data não pontuam.
  lancamento_em          date,
  janela_visita_dias     integer not null default 30 check (janela_visita_dias > 0),
  dias_resgate_apos_fim  integer not null default 15 check (dias_resgate_apos_fim >= 0),
  atualizado_em          timestamptz not null default now(),
  atualizado_por         uuid
);
insert into public.gam_config (id) values ('default') on conflict (id) do nothing;

-- Etapas do kanban de Propostas que pontuam, pelo identificador da etapa
-- (comercial_propostas.etapa), nunca pelo nome exibido. Valores começam
-- zerados e desligados: o administrador configura.
create table if not exists public.gam_etapas_pontuacao (
  etapa           text primary key check (etapa in ('visita', 'em_analise', 'venda')),
  pontos          integer not null default 0 check (pontos >= 0),
  ativa           boolean not null default false,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid
);
insert into public.gam_etapas_pontuacao (etapa) values ('visita'), ('em_analise'), ('venda')
on conflict (etapa) do nothing;

-- Período de resgate = temporada do ranking. Os saldos são por período e não
-- passam para o seguinte.
create table if not exists public.gam_periodos (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (btrim(nome) <> ''),
  inicio          date not null,
  fim_acumulo     date not null,
  limite_resgate  date not null,
  criado_em       timestamptz not null default now(),
  check (inicio <= fim_acumulo),
  check (limite_resgate >= fim_acumulo),
  constraint gam_periodos_sem_sobreposicao
    exclude using gist (daterange(inicio, fim_acumulo, '[]') with &&)
);

-- Extrato. Fonte única dos saldos.
create table if not exists public.gam_lancamentos (
  id               bigint generated always as identity primary key,
  participante_id  uuid not null references public.gam_participantes(id) on delete restrict,
  -- Imobiliária do participante na data do evento (nulo = autônomo).
  imobiliaria_id   uuid references public.gam_imobiliarias(id) on delete restrict,
  periodo_id       uuid not null references public.gam_periodos(id) on delete restrict,
  origem           text not null check (origem in ('etapa', 'bonus', 'ajuste', 'resgate', 'devolucao_resgate')),
  -- Sem FK de propósito: excluir a proposta não pode apagar nem travar o extrato.
  proposta_id      uuid,
  etapa            text,
  pontos_ranking   integer not null default 0,
  pontos_troca     integer not null default 0,
  motivo           text,
  ocorrido_em      timestamptz not null default now(),
  criado_por       uuid default auth.uid(),
  criado_em        timestamptz not null default now(),
  check (pontos_ranking <> 0 or pontos_troca <> 0),
  check (origem <> 'etapa' or (proposta_id is not null and etapa in ('visita', 'em_analise', 'venda'))),
  check (origem not in ('etapa', 'bonus', 'devolucao_resgate') or (pontos_ranking >= 0 and pontos_troca >= 0)),
  check (origem <> 'ajuste' or (pontos_ranking <= 0 and pontos_troca <= 0 and coalesce(btrim(motivo), '') <> '')),
  check (origem not in ('resgate', 'devolucao_resgate') or pontos_ranking = 0)
);
create unique index if not exists gam_lancamentos_uma_vez_por_etapa
  on public.gam_lancamentos (proposta_id, etapa) where origem = 'etapa';
create index if not exists gam_lancamentos_participante_periodo
  on public.gam_lancamentos (participante_id, periodo_id);

create table if not exists public.gam_auditoria (
  id          bigint generated always as identity primary key,
  tabela      text not null,
  registro    text,
  acao        text not null,
  antes       jsonb,
  depois      jsonb,
  usuario_id  uuid default auth.uid(),
  em          timestamptz not null default now()
);
create index if not exists gam_auditoria_em on public.gam_auditoria (em desc);

-- ── 4. Regras do extrato ─────────────────────────────────────────────────────

-- Extrato e auditoria não aceitam alteração nem exclusão, de ninguém.
create or replace function public.gam_bloquear_alteracao()
returns trigger
language plpgsql
as $$
begin
  raise exception '% não pode ser alterado nem apagado: registre um novo lançamento.', tg_table_name
    using errcode = '42501';
end;
$$;

drop trigger if exists gam_lancamentos_imutavel on public.gam_lancamentos;
create trigger gam_lancamentos_imutavel
  before update or delete on public.gam_lancamentos
  for each row execute function public.gam_bloquear_alteracao();
drop trigger if exists gam_lancamentos_sem_truncate on public.gam_lancamentos;
create trigger gam_lancamentos_sem_truncate
  before truncate on public.gam_lancamentos
  for each statement execute function public.gam_bloquear_alteracao();

drop trigger if exists gam_auditoria_imutavel on public.gam_auditoria;
create trigger gam_auditoria_imutavel
  before update or delete on public.gam_auditoria
  for each row execute function public.gam_bloquear_alteracao();
drop trigger if exists gam_auditoria_sem_truncate on public.gam_auditoria;
create trigger gam_auditoria_sem_truncate
  before truncate on public.gam_auditoria
  for each statement execute function public.gam_bloquear_alteracao();

-- Lançamentos do mesmo participante e período entram em fila (impede gasto
-- duplicado em chamadas simultâneas) e nenhum saldo pode ficar negativo.
create or replace function public.gam_lancamentos_saldo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ranking bigint;
  v_troca   bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.participante_id::text || ':' || new.periodo_id::text, 0));
  select coalesce(sum(pontos_ranking), 0), coalesce(sum(pontos_troca), 0)
    into v_ranking, v_troca
    from public.gam_lancamentos
   where participante_id = new.participante_id and periodo_id = new.periodo_id;
  if v_ranking + new.pontos_ranking < 0 or v_troca + new.pontos_troca < 0 then
    raise exception 'O saldo não pode ficar negativo (ranking %, troca %).', v_ranking, v_troca
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function public.gam_lancamentos_saldo() from public, anon, authenticated;

drop trigger if exists gam_lancamentos_saldo on public.gam_lancamentos;
create trigger gam_lancamentos_saldo
  before insert on public.gam_lancamentos
  for each row execute function public.gam_lancamentos_saldo();

-- Saldos por participante e período. security_invoker: quem consulta só vê o
-- que o RLS do extrato deixa (corretor, o próprio; equipe, conforme o módulo).
create or replace view public.gam_saldos
with (security_invoker = true) as
select participante_id,
       periodo_id,
       coalesce(sum(pontos_ranking), 0)::bigint as ranking,
       coalesce(sum(pontos_troca), 0)::bigint   as troca,
       count(*) filter (where origem = 'etapa' and etapa = 'venda')      as vendas,
       count(*) filter (where origem = 'etapa' and etapa = 'em_analise') as propostas,
       max(ocorrido_em) filter (where pontos_ranking > 0)               as ultimo_ponto_em
  from public.gam_lancamentos
 group by participante_id, periodo_id;

-- ── 5. Funções ───────────────────────────────────────────────────────────────

create or replace function public.gam_meu_participante()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.gam_participantes where auth_user_id = auth.uid() and situacao = 'ativo';
$$;

revoke execute on function public.gam_meu_participante() from public, anon;
grant execute on function public.gam_meu_participante() to authenticated;

-- Retirada manual (erro ou fraude), só pelo administrador, com motivo. Deduz no
-- máximo até zerar cada saldo e devolve o id do lançamento.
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
  perform public.exigir_admin();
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

-- ── 6. Auditoria e carimbo de alteração ──────────────────────────────────────

create or replace function public.gam_auditar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes  jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  insert into public.gam_auditoria (tabela, registro, acao, antes, depois)
  values (
    tg_table_name,
    coalesce(v_depois, v_antes) ->> coalesce(nullif(tg_argv[0], ''), 'id'),
    lower(tg_op),
    v_antes,
    v_depois
  );
  return coalesce(new, old);
end;
$$;

revoke execute on function public.gam_auditar() from public, anon, authenticated;

create or replace function public.gam_carimbar()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  if to_jsonb(new) ? 'atualizado_por' then
    new := jsonb_populate_record(new, jsonb_build_object('atualizado_por', auth.uid()));
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['gam_imobiliarias', 'gam_participantes', 'gam_config', 'gam_etapas_pontuacao'] loop
    execute format('drop trigger if exists gam_carimbar on public.%I', t);
    execute format('create trigger gam_carimbar before update on public.%I for each row execute function public.gam_carimbar()', t);
  end loop;

  foreach t in array array['gam_imobiliarias', 'gam_participantes', 'gam_vinculos', 'gam_periodos'] loop
    execute format('drop trigger if exists gam_auditar on public.%I', t);
    execute format('create trigger gam_auditar after insert or update or delete on public.%I for each row execute function public.gam_auditar()', t);
  end loop;
end $$;

drop trigger if exists gam_auditar on public.gam_config;
create trigger gam_auditar after update on public.gam_config
  for each row execute function public.gam_auditar();

drop trigger if exists gam_auditar on public.gam_etapas_pontuacao;
create trigger gam_auditar after update on public.gam_etapas_pontuacao
  for each row execute function public.gam_auditar('etapa');

-- No extrato, só as retiradas manuais vão para a auditoria (o resto já é o
-- próprio extrato).
drop trigger if exists gam_auditar on public.gam_lancamentos;
create trigger gam_auditar after insert on public.gam_lancamentos
  for each row when (new.origem = 'ajuste') execute function public.gam_auditar();

-- ── 7. Acesso (RLS) ──────────────────────────────────────────────────────────

alter table public.gam_imobiliarias     enable row level security;
alter table public.gam_participantes    enable row level security;
alter table public.gam_vinculos         enable row level security;
alter table public.gam_config           enable row level security;
alter table public.gam_etapas_pontuacao enable row level security;
alter table public.gam_periodos         enable row level security;
alter table public.gam_lancamentos      enable row level security;
alter table public.gam_auditoria        enable row level security;

revoke all on public.gam_imobiliarias, public.gam_participantes, public.gam_vinculos, public.gam_config,
  public.gam_etapas_pontuacao, public.gam_periodos, public.gam_lancamentos, public.gam_auditoria,
  public.gam_saldos
  from anon, authenticated;

grant select, insert, update, delete on public.gam_imobiliarias, public.gam_participantes,
  public.gam_vinculos, public.gam_periodos to authenticated;
grant select, update on public.gam_config, public.gam_etapas_pontuacao to authenticated;
-- Extrato e auditoria: só leitura. Quem grava são as funções do banco.
grant select on public.gam_lancamentos, public.gam_auditoria, public.gam_saldos to authenticated;

-- Equipe: conforme o módulo 'gamificacao' (ver / editar).
do $$
declare t text;
begin
  foreach t in array array['gam_imobiliarias', 'gam_participantes', 'gam_vinculos', 'gam_periodos',
                           'gam_config', 'gam_etapas_pontuacao', 'gam_lancamentos', 'gam_auditoria'] loop
    execute format('drop policy if exists equipe_ler on public.%I', t);
    execute format('create policy equipe_ler on public.%I for select to authenticated
                      using ((select public.pode(''gamificacao'', ''ver'')))', t);
  end loop;

  foreach t in array array['gam_imobiliarias', 'gam_participantes', 'gam_vinculos', 'gam_periodos'] loop
    execute format('drop policy if exists equipe_inserir on public.%I', t);
    execute format('create policy equipe_inserir on public.%I for insert to authenticated
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
    execute format('drop policy if exists equipe_apagar on public.%I', t);
    execute format('create policy equipe_apagar on public.%I for delete to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))', t);
  end loop;

  foreach t in array array['gam_imobiliarias', 'gam_participantes', 'gam_vinculos', 'gam_periodos',
                           'gam_config', 'gam_etapas_pontuacao'] loop
    execute format('drop policy if exists equipe_alterar on public.%I', t);
    execute format('create policy equipe_alterar on public.%I for update to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
  end loop;
end $$;

-- Corretor: só o que é dele. Nada de outros participantes nem de tabela interna.
drop policy if exists corretor_proprio on public.gam_participantes;
create policy corretor_proprio on public.gam_participantes for select to authenticated
  using (auth_user_id = (select auth.uid()) and situacao = 'ativo');

drop policy if exists corretor_proprio on public.gam_vinculos;
create policy corretor_proprio on public.gam_vinculos for select to authenticated
  using (participante_id = (select public.gam_meu_participante()));

drop policy if exists corretor_proprio on public.gam_lancamentos;
create policy corretor_proprio on public.gam_lancamentos for select to authenticated
  using (participante_id = (select public.gam_meu_participante()));

-- Prazos do período (contagem regressiva do resgate) para participante ativo.
drop policy if exists participante_ler on public.gam_periodos;
create policy participante_ler on public.gam_periodos for select to authenticated
  using ((select public.gam_meu_participante()) is not null);
