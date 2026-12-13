-- =============================================================================
-- Sucesso do Cliente — fase 1: dados e sincronização com o CV CRM
-- -----------------------------------------------------------------------------
-- Plano e decisões: docs/sucesso-do-cliente.md.
--
-- 1. Perfis "Sucesso do cliente" e "Diretoria" (somente leitura, travado como o
--    de consultoria) e módulos sucesso_cliente (operação e dados pessoais) e
--    sucesso_cliente_indicadores (números agregados, usados a partir da fase 5).
-- 2. Tabelas sc_*: clientes (pessoas), reservas/unidades, compradores de cada
--    reserva, empreendimentos (data prevista de entrega), pendências, sync,
--    configuração e auditoria.
-- 3. A sincronização (edge function sc-cvcrm-sync, service role) só escreve as
--    colunas do CV. Contato manual, canal preferido, bloqueio, "recebe
--    pesquisa" e as datas de vistoria e chaves só mudam pelas RPCs abaixo, que
--    exigem o módulo sucesso_cliente com edição.
-- 4. Pendências de vistoria e chaves: abrem a partir de 30 dias antes da data
--    prevista de entrega do empreendimento; lembrete diário no Orbit para quem
--    estiver em sc_config.pendencias_avisar.
--
-- Dados pessoais: leitura só para quem tem o módulo sucesso_cliente. O CPF/CNPJ
-- não é guardado: fica um HMAC (para o link geral da fase 3) e os 3 últimos
-- dígitos para exibição.
--
-- Reverter:
--   select cron.unschedule('sc-cvcrm-sync'); select cron.unschedule('sc-pendencias');
--   drop table sc_auditoria, sc_pendencias, sc_reserva_pessoas, sc_reservas,
--     sc_pessoas, sc_empreendimentos, sc_sync, sc_config, sc_segredos cascade;
--   drop das funções sc_*; delete from perfis_permissoes where modulo like 'sucesso_cliente%'
--     or perfil in ('sucesso_cliente','diretoria'); constraints e pode_algum /
--   nao_e_consultoria como em 20261128120000 / 20261119120000 (só depois de tirar
--   os usuários desses perfis).
-- =============================================================================

-- ── 1. Perfis e módulos ──────────────────────────────────────────────────────

alter table public.users_profile drop constraint if exists users_profile_perfil_check;
alter table public.users_profile
  add constraint users_profile_perfil_check
  check (perfil in ('administrador', 'master', 'analista', 'assistente', 'financeiro', 'consultoria',
                    'sucesso_cliente', 'diretoria', 'sem_acesso'));

alter table public.perfis_permissoes drop constraint if exists perfis_permissoes_perfil_check;
alter table public.perfis_permissoes
  add constraint perfis_permissoes_perfil_check
  check (perfil in ('master', 'analista', 'assistente', 'financeiro', 'consultoria', 'sucesso_cliente', 'diretoria'));

alter table public.perfis_permissoes drop constraint if exists perfis_permissoes_diretoria_so_ver;
alter table public.perfis_permissoes
  add constraint perfis_permissoes_diretoria_so_ver
  check (perfil <> 'diretoria' or nivel in ('nenhum', 'ver'));

-- Master edita tudo; o perfil novo edita a seção; diretoria só vê indicadores.
-- Os demais começam sem acesso (o administrador libera na matriz).
insert into public.perfis_permissoes (perfil, modulo, nivel)
values
  ('master',          'sucesso_cliente',             'editar'),
  ('master',          'sucesso_cliente_indicadores', 'editar'),
  ('analista',        'sucesso_cliente',             'nenhum'),
  ('analista',        'sucesso_cliente_indicadores', 'nenhum'),
  ('assistente',      'sucesso_cliente',             'nenhum'),
  ('assistente',      'sucesso_cliente_indicadores', 'nenhum'),
  ('financeiro',      'sucesso_cliente',             'nenhum'),
  ('financeiro',      'sucesso_cliente_indicadores', 'nenhum'),
  ('consultoria',     'sucesso_cliente',             'nenhum'),
  ('consultoria',     'sucesso_cliente_indicadores', 'nenhum'),
  ('sucesso_cliente', 'sucesso_cliente',             'editar'),
  ('sucesso_cliente', 'sucesso_cliente_indicadores', 'editar'),
  ('diretoria',       'sucesso_cliente',             'nenhum'),
  ('diretoria',       'sucesso_cliente_indicadores', 'ver')
on conflict (perfil, modulo) do nothing;

-- Diretoria, como consultoria, nunca edita (camada 2 da trava de 20261119120000).
create or replace function public.pode_algum(p_modulos text[], p_nivel text default 'ver')
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select case
      when u.perfil = 'administrador' then true
      when u.perfil in ('consultoria', 'diretoria') and p_nivel <> 'ver' then false
      else exists (
        select 1 from public.perfis_permissoes pp
         where pp.perfil = u.perfil
           and pp.modulo = any (p_modulos)
           and (pp.nivel = 'editar' or (p_nivel = 'ver' and pp.nivel = 'ver'))
      )
    end
    from public.users_profile u
   where u.id = auth.uid()
  ), false);
$$;

-- Camada 3: as políticas RESTRICTIVE de consultoria usam esta função; com
-- diretoria aqui, o perfil também não escreve em tabela nenhuma.
create or replace function public.nao_e_consultoria()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((select perfil not in ('consultoria', 'diretoria') from public.users_profile where id = auth.uid()), true);
$$;
revoke execute on function public.nao_e_consultoria() from public, anon;

-- ── 2. Tabelas ───────────────────────────────────────────────────────────────

-- Chave do HMAC do documento. RLS sem política: só service role e funções
-- SECURITY DEFINER leem.
create table if not exists public.sc_segredos (
  id text primary key default 'default' check (id = 'default'),
  chave_documento text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into public.sc_segredos (id) values ('default') on conflict (id) do nothing;
alter table public.sc_segredos enable row level security;

create table if not exists public.sc_config (
  id text primary key default 'default' check (id = 'default'),
  -- Quem recebe o lembrete diário das pendências de vistoria e chaves.
  pendencias_avisar uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.sc_config (id) values ('default') on conflict (id) do nothing;

create table if not exists public.sc_sync (
  id text primary key default 'default' check (id = 'default'),
  iniciado_em timestamptz,
  concluido_em timestamptz,
  status text,
  erro text,
  origem text,
  solicitado_por uuid,
  -- Contagens da última execução (reservas, compradores, sem contato...).
  estatisticas jsonb
);
insert into public.sc_sync (id) values ('default') on conflict (id) do nothing;

create table if not exists public.sc_empreendimentos (
  idempreendimento_cv bigint primary key,
  nome text not null,
  -- Empreendimento do Orbit, pelo vínculo de cv_orbit_empreendimentos.
  project_id text references public.projects(id) on delete set null,
  -- Manual: base das pendências de vistoria e chaves.
  data_prevista_entrega date,
  atualizado_cv_em timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.sc_pessoas (
  idpessoa_cv bigint primary key,
  nome text not null,
  tipo_pessoa text check (tipo_pessoa in ('PF', 'PJ')),
  documento_hash text,
  documento_final text,
  -- Do CV (a sincronização sobrescreve).
  email_cv text,
  celular_cv text,
  telefone_cv text,
  -- Do Orbit (a sincronização nunca toca).
  email_manual text,
  celular_manual text,
  canal_preferido text check (canal_preferido in ('whatsapp', 'email')),
  bloqueado boolean not null default false,
  bloqueio_motivo text,
  descadastrado_em timestamptz,
  descadastro_origem text,
  atualizado_cv_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists sc_pessoas_documento_hash on public.sc_pessoas (documento_hash);

-- Uma linha por reserva vendida (a unidade do cliente).
create table if not exists public.sc_reservas (
  idreserva_cv bigint primary key,
  idempreendimento_cv bigint not null,
  empreendimento text not null,
  etapa text,
  bloco text,
  idunidade_cv bigint,
  unidade text,
  idcliente_cv bigint,
  situacao text,
  data_venda date,
  data_contrato date,
  data_cancelamento date,
  distrato boolean not null default false,
  data_distrato date,
  ativo_cv boolean not null default true,
  -- Manuais (decisão de 2026-12-12: vistoria e chaves não vêm do CV).
  data_vistoria date,
  data_chaves date,
  atualizado_cv_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists sc_reservas_cliente on public.sc_reservas (idcliente_cv);
create index if not exists sc_reservas_empreendimento on public.sc_reservas (idempreendimento_cv);

-- Compradores de cada reserva. recebe_pesquisa nulo = padrão (titular recebe,
-- associado não); preenchido = escolha feita no Orbit.
create table if not exists public.sc_reserva_pessoas (
  idreserva_cv bigint not null references public.sc_reservas(idreserva_cv) on delete cascade,
  idpessoa_cv bigint not null references public.sc_pessoas(idpessoa_cv) on delete cascade,
  papel text not null check (papel in ('titular', 'associado', 'ex_titular')),
  tipo_associacao text,
  ativo_cv boolean not null default true,
  recebe_pesquisa boolean,
  visto_em timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (idreserva_cv, idpessoa_cv)
);
create index if not exists sc_reserva_pessoas_pessoa on public.sc_reserva_pessoas (idpessoa_cv);

create table if not exists public.sc_pendencias (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('data_vistoria', 'data_chaves')),
  idreserva_cv bigint not null references public.sc_reservas(idreserva_cv) on delete cascade,
  status text not null default 'aberta' check (status in ('aberta', 'resolvida', 'cancelada')),
  aberta_em timestamptz not null default now(),
  resolvida_em timestamptz,
  resolvida_por uuid,
  unique (tipo, idreserva_cv)
);

create table if not exists public.sc_auditoria (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  usuario_id uuid,
  tabela text not null,
  registro text not null,
  acao text not null,
  antes jsonb,
  depois jsonb
);
create index if not exists sc_auditoria_registro on public.sc_auditoria (tabela, registro, em desc);

-- ── 3. RLS: leitura para o módulo; escrita só por RPC / service role ─────────

do $$
declare t text;
begin
  foreach t in array array['sc_config', 'sc_sync', 'sc_empreendimentos', 'sc_pessoas', 'sc_reservas',
                           'sc_reserva_pessoas', 'sc_pendencias', 'sc_auditoria'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))',
                   t || '_ler', t);
  end loop;
end $$;

-- ── 4. Auditoria: quem alterou o quê (só alterações feitas por usuário) ──────

create or replace function public.sc_auditar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_registro text;
  v_a jsonb := '{}';
  v_d jsonb := '{}';
  k text;
begin
  -- A sincronização roda como service role (sem usuário): não audita.
  if auth.uid() is null then return coalesce(new, old); end if;

  v_registro := case tg_table_name
    when 'sc_pessoas' then coalesce(v_depois, v_antes) ->> 'idpessoa_cv'
    when 'sc_reservas' then coalesce(v_depois, v_antes) ->> 'idreserva_cv'
    when 'sc_reserva_pessoas' then (coalesce(v_depois, v_antes) ->> 'idreserva_cv') || '/' || (coalesce(v_depois, v_antes) ->> 'idpessoa_cv')
    when 'sc_empreendimentos' then coalesce(v_depois, v_antes) ->> 'idempreendimento_cv'
    else coalesce(v_depois, v_antes) ->> 'id'
  end;

  if tg_op = 'UPDATE' then
    -- Só as colunas que mudaram, sem os carimbos.
    for k in select jsonb_object_keys(v_depois) loop
      if k in ('updated_at', 'updated_by', 'atualizado_cv_em', 'visto_em') then continue; end if;
      if (v_antes -> k) is distinct from (v_depois -> k) then
        v_a := v_a || jsonb_build_object(k, v_antes -> k);
        v_d := v_d || jsonb_build_object(k, v_depois -> k);
      end if;
    end loop;
    if v_d = '{}'::jsonb then return new; end if;
  else
    v_a := v_antes;
    v_d := v_depois;
  end if;

  insert into public.sc_auditoria (usuario_id, tabela, registro, acao, antes, depois)
  values (auth.uid(), tg_table_name, coalesce(v_registro, '?'), lower(tg_op), v_a, v_d);
  return coalesce(new, old);
end;
$$;
revoke all on function public.sc_auditar() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['sc_config', 'sc_empreendimentos', 'sc_pessoas', 'sc_reservas', 'sc_reserva_pessoas'] loop
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- ── 5. Funções auxiliares ────────────────────────────────────────────────────

create or replace function public.sc_hoje()
returns date
language sql stable
as $$ select (now() at time zone 'America/Sao_Paulo')::date; $$;

/** HMAC do documento (só dígitos). Mesmo cálculo da edge function sc-cvcrm-sync. */
create or replace function public.sc_hash_documento(p_documento text)
returns text
language sql stable security definer
set search_path = public, extensions
as $$
  select case
    when length(regexp_replace(coalesce(p_documento, ''), '\D', '', 'g')) in (11, 14)
    then encode(extensions.hmac(regexp_replace(p_documento, '\D', '', 'g'),
                                (select chave_documento from public.sc_segredos where id = 'default'), 'sha256'), 'hex')
  end;
$$;
revoke all on function public.sc_hash_documento(text) from public, anon, authenticated;

create or replace function public.sc_texto(p text)
returns text
language sql immutable
as $$ select nullif(btrim(coalesce(p, '')), ''); $$;

-- ── 6. RPCs da tela (exigem sucesso_cliente com edição) ──────────────────────

create or replace function public.sc_salvar_contato(
  p_idpessoa bigint,
  p_email text,
  p_celular text,
  p_canal text,
  p_bloqueado boolean,
  p_motivo text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(public.sc_texto(p_email));
  v_celular text := nullif(regexp_replace(coalesce(p_celular, ''), '\D', '', 'g'), '');
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido.' using errcode = '22023';
  end if;
  -- Mesmo formato do CV: DDI 55 + DDD + número.
  if v_celular is not null and length(v_celular) in (10, 11) then
    v_celular := '55' || v_celular;
  end if;
  if v_celular is not null and length(v_celular) not in (12, 13) then
    raise exception 'Celular inválido: informe DDD e número.' using errcode = '22023';
  end if;
  if p_canal is not null and p_canal not in ('whatsapp', 'email') then
    raise exception 'Canal inválido.' using errcode = '22023';
  end if;
  if coalesce(p_bloqueado, false) and public.sc_texto(p_motivo) is null then
    raise exception 'Informe o motivo do bloqueio.' using errcode = '22023';
  end if;

  update public.sc_pessoas
     set email_manual = v_email,
         celular_manual = v_celular,
         canal_preferido = p_canal,
         bloqueado = coalesce(p_bloqueado, false),
         bloqueio_motivo = case when coalesce(p_bloqueado, false) then public.sc_texto(p_motivo) end,
         updated_at = now(),
         updated_by = auth.uid()
   where idpessoa_cv = p_idpessoa;
  if not found then raise exception 'Cliente não encontrado.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.sc_definir_recebe(p_idreserva bigint, p_idpessoa bigint, p_recebe boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_reserva_pessoas
     set recebe_pesquisa = p_recebe, updated_at = now(), updated_by = auth.uid()
   where idreserva_cv = p_idreserva and idpessoa_cv = p_idpessoa;
  if not found then raise exception 'Comprador não encontrado nesta unidade.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.sc_salvar_datas(p_idreserva bigint, p_vistoria date, p_chaves date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_vistoria is not null and p_vistoria > public.sc_hoje() then
    raise exception 'A data da vistoria não pode ser futura.' using errcode = '22023';
  end if;
  if p_chaves is not null and p_chaves > public.sc_hoje() then
    raise exception 'A data da entrega das chaves não pode ser futura.' using errcode = '22023';
  end if;

  update public.sc_reservas
     set data_vistoria = p_vistoria, data_chaves = p_chaves, updated_at = now(), updated_by = auth.uid()
   where idreserva_cv = p_idreserva;
  if not found then raise exception 'Unidade não encontrada.' using errcode = 'P0002'; end if;

  perform public.sc_atualizar_pendencias();
end;
$$;

create or replace function public.sc_salvar_previsao(p_idempreendimento bigint, p_data date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_empreendimentos
     set data_prevista_entrega = p_data, updated_at = now(), updated_by = auth.uid()
   where idempreendimento_cv = p_idempreendimento;
  if not found then raise exception 'Empreendimento não encontrado.' using errcode = 'P0002'; end if;

  perform public.sc_atualizar_pendencias();
end;
$$;

create or replace function public.sc_salvar_avisos(p_usuarios uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_config
     set pendencias_avisar = coalesce(p_usuarios, '{}'), updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

/** Usuários que podem receber o lembrete (todos com perfil, menos sem_acesso). */
create or replace function public.sc_usuarios_candidatos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.id, 'nome', coalesce(nullif(btrim(u.name), ''), u.email))
                     order by coalesce(nullif(btrim(u.name), ''), u.email))
      from public.users_profile u
     where coalesce(u.perfil, '') <> 'sem_acesso'), '[]'::jsonb);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sc_salvar_contato(bigint, text, text, text, boolean, text)',
    'sc_definir_recebe(bigint, bigint, boolean)',
    'sc_salvar_datas(bigint, date, date)',
    'sc_salvar_previsao(bigint, date)',
    'sc_salvar_avisos(uuid[])',
    'sc_usuarios_candidatos()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ── 7. Pendências de vistoria e chaves ───────────────────────────────────────

-- Abre, reabre, resolve e cancela. Sem avisos (esses saem 1x por dia).
create or replace function public.sc_atualizar_pendencias()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := public.sc_hoje();
begin
  -- Reservas que devem ter pendência: vendida, sem distrato nem cancelamento,
  -- empreendimento com previsão de entrega a 30 dias ou menos.
  with alvo as (
    select r.idreserva_cv, t.tipo
      from public.sc_reservas r
      join public.sc_empreendimentos e on e.idempreendimento_cv = r.idempreendimento_cv
     cross join (values ('data_vistoria'), ('data_chaves')) as t(tipo)
     where r.ativo_cv and not r.distrato and r.data_cancelamento is null
       and e.data_prevista_entrega is not null
       and v_hoje >= e.data_prevista_entrega - 30
       and ((t.tipo = 'data_vistoria' and r.data_vistoria is null)
         or (t.tipo = 'data_chaves' and r.data_chaves is null))
  )
  insert into public.sc_pendencias (tipo, idreserva_cv)
  select tipo, idreserva_cv from alvo
  on conflict (tipo, idreserva_cv) do update
    set status = 'aberta', aberta_em = now(), resolvida_em = null, resolvida_por = null
    where public.sc_pendencias.status <> 'aberta';

  -- Data preenchida: resolvida.
  update public.sc_pendencias p
     set status = 'resolvida', resolvida_em = now(), resolvida_por = r.updated_by
    from public.sc_reservas r
   where r.idreserva_cv = p.idreserva_cv and p.status = 'aberta'
     and ((p.tipo = 'data_vistoria' and r.data_vistoria is not null)
       or (p.tipo = 'data_chaves' and r.data_chaves is not null));

  -- Deixou de valer (distrato, previsão adiada ou apagada): cancelada.
  update public.sc_pendencias p
     set status = 'cancelada', resolvida_em = now()
    from public.sc_reservas r
    left join public.sc_empreendimentos e on e.idempreendimento_cv = r.idempreendimento_cv
   where r.idreserva_cv = p.idreserva_cv and p.status = 'aberta'
     and (not r.ativo_cv or r.distrato or r.data_cancelamento is not null
          or e.data_prevista_entrega is null or v_hoje < e.data_prevista_entrega - 30);
end;
$$;
revoke all on function public.sc_atualizar_pendencias() from public, anon, authenticated;

-- Lembrete diário (cron): uma notificação por pessoa por dia, enquanto houver
-- pendência aberta.
create or replace function public.sc_avisar_pendencias()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vistoria int;
  v_chaves int;
  v_usuario uuid;
  v_avisados int := 0;
  v_msg text;
begin
  perform public.sc_atualizar_pendencias();

  select count(*) filter (where tipo = 'data_vistoria'), count(*) filter (where tipo = 'data_chaves')
    into v_vistoria, v_chaves
    from public.sc_pendencias where status = 'aberta';
  if v_vistoria + v_chaves = 0 then return 0; end if;

  v_msg := 'Sucesso do Cliente: ' || concat_ws(' e ',
    case when v_vistoria > 0 then v_vistoria || case when v_vistoria = 1 then ' data de vistoria' else ' datas de vistoria' end end,
    case when v_chaves > 0 then v_chaves || case when v_chaves = 1 then ' data de entrega das chaves' else ' datas de entrega das chaves' end end)
    || ' para preencher';

  foreach v_usuario in array (select pendencias_avisar from public.sc_config where id = 'default') loop
    if exists (select 1 from public.notifications n
                where n.user_id = v_usuario::text and n.type = 'sc_pendencia'
                  and (n.created_at at time zone 'America/Sao_Paulo')::date = public.sc_hoje()) then
      continue;
    end if;
    begin
      insert into public.notifications (id, user_id, actor_id, type, status, message, details, target_id)
      values (gen_random_uuid()::text, v_usuario::text, null, 'sc_pendencia', 'unread', v_msg,
              'Abra Sucesso do Cliente › Pendências para preencher.', null);
      v_avisados := v_avisados + 1;
    exception when others then
      null;
    end;
  end loop;
  return v_avisados;
end;
$$;
revoke all on function public.sc_avisar_pendencias() from public, anon, authenticated;

-- ── 8. Depois de cada sincronização (chamada pela edge function) ─────────────

create or replace function public.sc_pos_sincronizacao(p_inicio timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Associados que não vieram nesta carga completa saíram da reserva no CV.
  update public.sc_reserva_pessoas
     set ativo_cv = false
   where papel = 'associado' and ativo_cv and (visto_em is null or visto_em < p_inicio);

  -- Titular trocado no CV: o anterior fica registrado como ex-titular.
  update public.sc_reserva_pessoas rp
     set papel = 'ex_titular', ativo_cv = false
    from public.sc_reservas r
   where r.idreserva_cv = rp.idreserva_cv and rp.papel = 'titular'
     and r.idcliente_cv is distinct from rp.idpessoa_cv;

  -- Vínculo com o empreendimento do Orbit, quando houver.
  update public.sc_empreendimentos e
     set project_id = m.project_id
    from public.cv_orbit_empreendimentos m
   where m.idempreendimento_cv = e.idempreendimento_cv and e.project_id is null;

  perform public.sc_atualizar_pendencias();
end;
$$;
revoke all on function public.sc_pos_sincronizacao(timestamptz) from public, anon, authenticated;

-- ── 9. Agenda ────────────────────────────────────────────────────────────────

-- Sincronização diária às 06h40 (Brasília); o botão "Sincronizar agora" chama
-- a mesma função. Lembrete das pendências às 08h30.
select cron.unschedule('sc-cvcrm-sync') where exists (select 1 from cron.job where jobname = 'sc-cvcrm-sync');
select cron.schedule('sc-cvcrm-sync', '40 9 * * *', $cron$
    select net.http_post(
      url := 'https://quyoeoftqackmrjxpreb.supabase.co/functions/v1/sc-cvcrm-sync',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb,
      timeout_milliseconds := 150000
    );
$cron$);

select cron.unschedule('sc-pendencias') where exists (select 1 from cron.job where jobname = 'sc-pendencias');
select cron.schedule('sc-pendencias', '30 11 * * *', $cron$ select public.sc_avisar_pendencias(); $cron$);

notify pgrst, 'reload schema';
