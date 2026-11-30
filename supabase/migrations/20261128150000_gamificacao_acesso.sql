-- Gamificação, etapa 2 — login e ativação dos corretores.
-- Desenho e decisões em docs/gamificacao-etapa2.md.
--
-- • A base de corretores e imobiliárias vem do CV (edge function gam-cvcrm-sync,
--   uma vez por dia). Só corretor com CPF entra na base.
-- • A conta de login só é criada quando o corretor informa o CPF na página
--   /programadeparceiros (edge function gam-corretor). Não há e-mail por ora.
-- • Esqueceu a senha: fala com o suporte; master ou administrador redefine o
--   acesso em Participantes e o corretor ativa de novo.
--
-- Reverter: cron.unschedule('gam-cvcrm-sync'); drop das tabelas gam_tentativas
-- e gam_sync, das funções gam_definir_papel, gam_redefinir_acesso e
-- gam_login_orfao, das colunas
-- novas de gam_participantes e gam_imobiliarias e da política corretor_vinculo;
-- recriar gam_meu_participante e a política corretor_proprio de
-- gam_participantes como na 20261128130000.

-- ── 1. Colunas novas ─────────────────────────────────────────────────────────

alter table public.gam_participantes
  -- Está na carga mais recente do CV. Quem sai do CV perde o acesso à área.
  add column if not exists no_cv         boolean not null default true,
  -- Papel ajustado por master/administrador: a sincronização não sobrescreve.
  add column if not exists papel_manual  boolean not null default false,
  add column if not exists ativado_em    timestamptz,
  add column if not exists atualizado_por uuid references auth.users(id) on delete set null;

-- Rótulo de exibição; a regra (imobiliaria_id nulo = autônomo) não muda.
alter table public.gam_imobiliarias
  add column if not exists no_cv boolean not null default true;

-- ── 2. Participante "logável": ativo e ainda no CV ───────────────────────────

create or replace function public.gam_meu_participante()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.gam_participantes
   where auth_user_id = auth.uid() and situacao = 'ativo' and no_cv;
$$;

drop policy if exists corretor_proprio on public.gam_participantes;
create policy corretor_proprio on public.gam_participantes for select to authenticated
  using (id = (select public.gam_meu_participante()));

-- O corretor lê o nome da própria imobiliária (atual e anteriores).
drop policy if exists corretor_vinculo on public.gam_imobiliarias;
create policy corretor_vinculo on public.gam_imobiliarias for select to authenticated
  using (exists (
    select 1 from public.gam_vinculos v
     where v.imobiliaria_id = gam_imobiliarias.id
       and v.participante_id = (select public.gam_meu_participante())
  ));

-- ── 3. Papel: só master ou administrador ─────────────────────────────────────

create or replace function public.gam_definir_papel(p_participante uuid, p_papel text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_vinculo public.gam_vinculos;
begin
  if not public.is_permission_level_1() then
    raise exception 'Só master ou administrador altera o papel do participante.' using errcode = '42501';
  end if;
  if p_papel not in ('corretor', 'gerente', 'dono') then
    raise exception 'Papel inválido.' using errcode = '22023';
  end if;

  select * into v_vinculo from public.gam_vinculos
   where participante_id = p_participante and fim is null
   for update;
  if not found then
    raise exception 'Participante sem vínculo aberto.' using errcode = 'P0002';
  end if;
  if v_vinculo.imobiliaria_id is null and p_papel <> 'corretor' then
    raise exception 'Autônomo só pode ter o papel de corretor.' using errcode = '22023';
  end if;

  update public.gam_vinculos set papel = p_papel where id = v_vinculo.id;
  update public.gam_participantes set papel_manual = true where id = p_participante;
end;
$$;

revoke execute on function public.gam_definir_papel(uuid, text) from public, anon;
grant execute on function public.gam_definir_papel(uuid, text) to authenticated;

-- ── 3b. Redefinir acesso (esqueceu a senha) ──────────────────────────────────
-- Desliga a conta do participante e devolve o id dela para a edge function
-- gam-corretor apagar o login (auth.admin exige a service role). Roda com o JWT
-- de quem pediu, então a auditoria registra quem redefiniu.

create or replace function public.gam_redefinir_acesso(p_participante uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_auth uuid;
begin
  if not public.is_permission_level_1() then
    raise exception 'Só master ou administrador redefine o acesso do corretor.' using errcode = '42501';
  end if;

  select auth_user_id into v_auth from public.gam_participantes where id = p_participante for update;
  if not found then
    raise exception 'Participante não encontrado.' using errcode = 'P0002';
  end if;

  update public.gam_participantes
     set auth_user_id = null,
         ativado_em = null,
         situacao = case when situacao = 'bloqueado' then 'bloqueado' else 'pendente' end
   where id = p_participante;
  return v_auth;
end;
$$;

revoke execute on function public.gam_redefinir_acesso(uuid) from public, anon;
grant execute on function public.gam_redefinir_acesso(uuid) to authenticated;

-- Login de corretor que ficou sem participante (redefinição em que apagar o
-- login falhou). A ativação apaga e recria. Só a service role chama.
create or replace function public.gam_login_orfao(p_email text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id from auth.users u
   where lower(u.email) = lower(p_email)
     and u.raw_app_meta_data ->> 'tipo' = 'corretor'
     and not exists (select 1 from public.gam_participantes p where p.auth_user_id = u.id);
$$;

revoke execute on function public.gam_login_orfao(text) from public, anon, authenticated;
grant execute on function public.gam_login_orfao(text) to service_role;

-- ── 4. Tentativas da página pública (limite por IP) ──────────────────────────
-- Guarda só o hash do IP (LGPD). Lida e gravada apenas pela service role.

create table if not exists public.gam_tentativas (
  id         bigint generated always as identity primary key,
  ip_hash    text not null,
  acao       text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists gam_tentativas_ip on public.gam_tentativas (ip_hash, criado_em desc);

alter table public.gam_tentativas enable row level security;
revoke all on public.gam_tentativas from anon, authenticated;

-- ── 5. Situação da sincronização com o CV ────────────────────────────────────

create table if not exists public.gam_sync (
  id                 text primary key default 'default' check (id = 'default'),
  iniciado_em        timestamptz,
  concluido_em       timestamptz,
  status             text check (status in ('ok', 'erro')),
  erro               text,
  corretores_cv      integer,
  sem_cpf            integer,
  participantes      integer,
  imobiliarias       integer
);

alter table public.gam_sync enable row level security;
revoke all on public.gam_sync from anon, authenticated;
grant select on public.gam_sync to authenticated;

drop policy if exists equipe_ler on public.gam_sync;
create policy equipe_ler on public.gam_sync for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));

-- ── 6. Agendamento: uma vez por dia, às 5h10 (Brasília = 8h10 UTC) ───────────

select cron.unschedule('gam-cvcrm-sync') where exists (select 1 from cron.job where jobname = 'gam-cvcrm-sync');
select cron.schedule('gam-cvcrm-sync', '10 8 * * *', $cron$
    select net.http_post(
      url := 'https://quyoeoftqackmrjxpreb.supabase.co/functions/v1/gam-cvcrm-sync',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb,
      timeout_milliseconds := 150000
    );
$cron$);
