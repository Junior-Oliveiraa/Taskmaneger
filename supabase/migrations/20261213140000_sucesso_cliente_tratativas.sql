-- =============================================================================
-- Sucesso do Cliente — fase 4: tratativas (nota baixa vira caso a resolver)
-- -----------------------------------------------------------------------------
-- Plano: docs/sucesso-do-cliente.md.
--
-- Tudo nasce desligado (pedido do usuário):
--   • sc_config.tratativas_automaticas = false: nenhuma resposta abre tratativa
--     sozinha. Quem tem o módulo pode abrir à mão, a partir de uma resposta.
--   • a regra padrão nasce sem responsável e sem ninguém para avisar.
--
-- Regras (docs): nota negativa (NPS 0–6, CSAT 1–2, CES 1–3) abre tratativa com
-- responsável e prazo (padrão de 48 h); status aberta / em andamento /
-- resolvida; anotações. Responsável, quem é avisado e prazo saem da regra mais
-- específica: empreendimento + fase > empreendimento > fase > padrão. A fase é
-- a da jornada da unidade no momento em que a tratativa abre.
--
-- Aviso: só dentro do Orbit (sino e Caixa de entrada, tipo sc_tratativa). O
-- texto do aviso não leva nome nem contato do cliente (LGPD: dado pessoal só nas
-- tabelas sc_). WhatsApp e e-mail para a equipe ficam para depois.
-- Prazo vencido: um aviso por tratativa (cron sc-tratativas, de hora em hora);
-- mudar o prazo libera um novo aviso.
--
-- Reverter: drop das tabelas sc_tratativa_notas, sc_tratativas,
--   sc_tratativa_regras; drop das colunas novas de sc_config; drop do trigger
--   sc_tratativa_automatica em sc_respostas e das funções novas;
--   cron.unschedule('sc-tratativas').
-- =============================================================================

-- ── 1. Configuração e tabelas ────────────────────────────────────────────────

alter table public.sc_config
  add column if not exists tratativas_automaticas boolean not null default false,
  add column if not exists tratativas_neutras boolean not null default false;

create table if not exists public.sc_tratativa_regras (
  id uuid primary key default gen_random_uuid(),
  -- Nulo = todos os empreendimentos / todas as fases. As duas nulas = regra padrão.
  idempreendimento_cv bigint references public.sc_empreendimentos(idempreendimento_cv) on delete cascade,
  fase text check (fase in ('compra', 'obra', 'vistoria', 'entregue')),
  responsavel uuid,
  avisar uuid[] not null default '{}',
  prazo_horas int not null default 48 check (prazo_horas between 1 and 720),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create unique index if not exists sc_tratativa_regras_unica
  on public.sc_tratativa_regras (coalesce(idempreendimento_cv, 0), coalesce(fase, ''));
insert into public.sc_tratativa_regras (idempreendimento_cv, fase)
select null, null
 where not exists (select 1 from public.sc_tratativa_regras where idempreendimento_cv is null and fase is null);

create table if not exists public.sc_tratativas (
  id uuid primary key default gen_random_uuid(),
  resposta_id uuid not null unique references public.sc_respostas(id) on delete cascade,
  pesquisa_id uuid not null references public.sc_pesquisas(id) on delete cascade,
  idpessoa_cv bigint,
  idreserva_cv bigint,
  idempreendimento_cv bigint,
  fase text,
  -- Foto da nota que abriu a tratativa.
  indicador text not null,
  nota int not null,
  sentimento text not null,
  origem text not null check (origem in ('automatica', 'manual')),
  status text not null default 'aberta' check (status in ('aberta', 'em_andamento', 'resolvida')),
  responsavel uuid,
  -- Quem a regra mandava avisar quando abriu (avisos de prazo vencido).
  avisar uuid[] not null default '{}',
  prazo timestamptz not null,
  desfecho text,
  aberta_em timestamptz not null default now(),
  aberta_por uuid,
  resolvida_em timestamptz,
  resolvida_por uuid,
  atraso_avisado_em timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint sc_tratativas_resolvida check (status <> 'resolvida' or (desfecho is not null and resolvida_em is not null))
);
create index if not exists sc_tratativas_status on public.sc_tratativas (status, prazo);
create index if not exists sc_tratativas_pessoa on public.sc_tratativas (idpessoa_cv);

-- Histórico: anotações e cada mudança (status, responsável, prazo). Só cresce.
create table if not exists public.sc_tratativa_notas (
  id uuid primary key default gen_random_uuid(),
  tratativa_id uuid not null references public.sc_tratativas(id) on delete cascade,
  tipo text not null check (tipo in ('abertura', 'nota', 'status', 'responsavel', 'prazo')),
  texto text not null,
  autor uuid,
  criada_em timestamptz not null default now()
);
create index if not exists sc_tratativa_notas_tratativa on public.sc_tratativa_notas (tratativa_id, criada_em);

-- ── 2. RLS (leitura para o módulo; escrita só por RPC) e auditoria ───────────

do $$
declare t text;
begin
  foreach t in array array['sc_tratativa_regras', 'sc_tratativas', 'sc_tratativa_notas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))',
                   t || '_ler', t);
  end loop;
  foreach t in array array['sc_tratativa_regras', 'sc_tratativas'] loop
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- ── 3. Auxiliares ────────────────────────────────────────────────────────────

/** Fase da jornada (igual a faseDaReserva em src/lib/sucessoCliente.ts). */
create or replace function public.sc_fase_reserva(r public.sc_reservas, p_hoje date)
returns text
language sql stable
as $$
  select case
    when r.distrato or r.data_cancelamento is not null or not r.ativo_cv then 'encerrada'
    when r.data_chaves is not null then 'entregue'
    when r.data_vistoria is not null then 'vistoria'
    when coalesce(r.data_contrato, r.data_venda) is null or p_hoje - coalesce(r.data_contrato, r.data_venda) <= 30 then 'compra'
    else 'obra'
  end;
$$;

/** O usuário (outro, não quem chama) tem o módulo sucesso_cliente no nível pedido? */
create or replace function public.sc_usuario_pode(p_usuario uuid, p_nivel text default 'ver')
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
         where pp.perfil = u.perfil and pp.modulo = 'sucesso_cliente'
           and (pp.nivel = 'editar' or (p_nivel = 'ver' and pp.nivel = 'ver'))
      )
    end
    from public.users_profile u
   where u.id = p_usuario
  ), false);
$$;

/** Regra que vale: empreendimento + fase > empreendimento > fase > padrão. */
create or replace function public.sc_regra_tratativa(p_emp bigint, p_fase text)
returns public.sc_tratativa_regras
language sql stable security definer
set search_path = public
as $$
  select r.* from public.sc_tratativa_regras r
   where (r.idempreendimento_cv is null or r.idempreendimento_cv = p_emp)
     and (r.fase is null or r.fase = p_fase)
   order by (r.idempreendimento_cv is not null) desc, (r.fase is not null) desc
   limit 1;
$$;

create or replace function public.sc_prazo_legivel(p timestamptz)
returns text
language sql stable
as $$ select to_char(p at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"h"MI'); $$;

/** Aviso no Orbit (sino e Caixa de entrada). Nunca derruba quem chamou. */
create or replace function public.sc_notificar_tratativa(p_usuario uuid, p_tratativa uuid, p_msg text, p_detalhe text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_usuario is null or not public.sc_usuario_pode(p_usuario, 'ver') then return false; end if;
  insert into public.notifications (id, user_id, actor_id, type, status, message, details, target_id)
  values (gen_random_uuid()::text, p_usuario::text, auth.uid()::text, 'sc_tratativa', 'unread', p_msg, p_detalhe, p_tratativa::text);
  return true;
exception when others then
  return false;
end;
$$;

-- Nome do usuário (para o histórico).
create or replace function public.sc_nome_usuario(p_usuario uuid)
returns text
language sql stable security definer
set search_path = public
as $$
  select coalesce((select coalesce(nullif(btrim(u.name), ''), u.email) from public.users_profile u where u.id = p_usuario), 'usuário removido');
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sc_usuario_pode(uuid, text)', 'sc_regra_tratativa(bigint, text)',
    'sc_notificar_tratativa(uuid, uuid, text, text)', 'sc_nome_usuario(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- ── 4. Abrir tratativa ───────────────────────────────────────────────────────

create or replace function public.sc_abrir_tratativa_interno(p_resposta uuid, p_origem text, p_por uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.sc_respostas;
  res public.sc_reservas;
  regra public.sc_tratativa_regras;
  v_fase text;
  v_id uuid;
  v_prazo timestamptz;
  v_pesquisa text;
  v_emp text;
  v_msg text;
  v_det text;
  v_usuario uuid;
begin
  select * into r from public.sc_respostas where id = p_resposta;
  if not found then raise exception 'Resposta não encontrada.' using errcode = 'P0002'; end if;
  if r.teste then raise exception 'Resposta de teste não abre tratativa.' using errcode = '22023'; end if;
  select id into v_id from public.sc_tratativas where resposta_id = p_resposta;
  if found then raise exception 'Esta resposta já tem tratativa.' using errcode = '23505'; end if;

  select * into res from public.sc_reservas where idreserva_cv = r.idreserva_cv;
  if found then
    v_fase := nullif(public.sc_fase_reserva(res, public.sc_hoje()), 'encerrada');
  end if;
  regra := public.sc_regra_tratativa(r.idempreendimento_cv, v_fase);
  v_prazo := now() + make_interval(hours => coalesce(regra.prazo_horas, 48));

  insert into public.sc_tratativas (resposta_id, pesquisa_id, idpessoa_cv, idreserva_cv, idempreendimento_cv, fase,
                                    indicador, nota, sentimento, origem, responsavel, avisar, prazo, aberta_por, updated_by)
  values (r.id, r.pesquisa_id, r.idpessoa_cv, r.idreserva_cv, r.idempreendimento_cv, v_fase,
          r.indicador, r.nota, r.sentimento, p_origem, regra.responsavel, coalesce(regra.avisar, '{}'), v_prazo, p_por, p_por)
  returning id into v_id;

  insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
  values (v_id, 'abertura',
          case when p_origem = 'automatica' then 'Aberta automaticamente pela nota ' || r.nota || '.'
               else 'Aberta à mão a partir da nota ' || r.nota || '.' end
          || case when regra.responsavel is null then ' Sem responsável definido na regra.' else '' end,
          p_por);

  -- Aviso sem dado pessoal: pesquisa, nota, empreendimento e prazo.
  select nome into v_pesquisa from public.sc_pesquisas where id = r.pesquisa_id;
  select nome into v_emp from public.sc_empreendimentos where idempreendimento_cv = r.idempreendimento_cv;
  v_msg := 'Sucesso do Cliente: nova tratativa (nota ' || r.nota || ' em ' || coalesce(v_pesquisa, 'pesquisa')
           || coalesce(', ' || v_emp, '') || ')';
  v_det := 'Prazo: ' || public.sc_prazo_legivel(v_prazo) || '. Abra Sucesso do Cliente › Tratativas.';
  for v_usuario in
    select distinct u from unnest(array[regra.responsavel] || coalesce(regra.avisar, '{}')) u
     where u is not null and u is distinct from p_por
  loop
    perform public.sc_notificar_tratativa(v_usuario, v_id,
      case when v_usuario = regra.responsavel then v_msg || ' — você é o responsável' else v_msg end, v_det);
  end loop;
  return v_id;
end;
$$;
revoke all on function public.sc_abrir_tratativa_interno(uuid, text, uuid) from public, anon, authenticated;

-- Resposta nova com nota negativa (ou neutra, se escolhido): abre sozinha, só
-- com tratativas_automaticas ligado. Falha aqui nunca perde a resposta.
create or replace function public.sc_tratativa_automatica()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
begin
  if new.teste then return new; end if;
  select * into cfg from public.sc_config where id = 'default';
  if not coalesce(cfg.tratativas_automaticas, false) then return new; end if;
  if new.sentimento = 'negativo' or (new.sentimento = 'neutro' and cfg.tratativas_neutras) then
    begin
      perform public.sc_abrir_tratativa_interno(new.id, 'automatica', null);
    exception when others then
      raise warning 'sc_tratativa_automatica: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.sc_tratativa_automatica() from public, anon, authenticated;

drop trigger if exists sc_tratativa_automatica on public.sc_respostas;
create trigger sc_tratativa_automatica after insert on public.sc_respostas
  for each row execute function public.sc_tratativa_automatica();

-- ── 5. RPCs do Orbit ─────────────────────────────────────────────────────────

/** Quem pode ser responsável (edita o módulo) ou ser avisado (vê o módulo). */
create or replace function public.sc_responsaveis_candidatos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.id, 'nome', coalesce(nullif(btrim(u.name), ''), u.email),
                                        'pode_editar', public.sc_usuario_pode(u.id, 'editar'))
                     order by coalesce(nullif(btrim(u.name), ''), u.email))
      from public.users_profile u
     where public.sc_usuario_pode(u.id, 'ver')), '[]'::jsonb);
end;
$$;

create or replace function public.sc_salvar_config_tratativas(p_automaticas boolean, p_neutras boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_config
     set tratativas_automaticas = coalesce(p_automaticas, false),
         tratativas_neutras = coalesce(p_neutras, false),
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

/**
 * Cria (p_id nulo) ou altera uma regra. p: {idempreendimento_cv, fase,
 * responsavel, avisar[], prazo_horas}. Na padrão, empreendimento e fase não mudam.
 */
create or replace function public.sc_salvar_regra_tratativa(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  atual public.sc_tratativa_regras;
  v_emp bigint := nullif(p ->> 'idempreendimento_cv', '')::bigint;
  v_fase text := nullif(p ->> 'fase', '');
  v_resp uuid := nullif(p ->> 'responsavel', '')::uuid;
  v_avisar uuid[];
  v_prazo int := coalesce(nullif(p ->> 'prazo_horas', '')::int, 48);
  v_u uuid;
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;

  select coalesce(array_agg(distinct x::uuid), '{}') into v_avisar
    from jsonb_array_elements_text(coalesce(p -> 'avisar', '[]')) x where x <> '';
  if cardinality(v_avisar) > 20 then raise exception 'Escolha no máximo 20 pessoas para avisar.' using errcode = '22023'; end if;
  if v_prazo not between 1 and 720 then raise exception 'Prazo entre 1 hora e 30 dias.' using errcode = '22023'; end if;
  if v_fase is not null and v_fase not in ('compra', 'obra', 'vistoria', 'entregue') then
    raise exception 'Fase inválida.' using errcode = '22023';
  end if;
  if v_resp is not null and not public.sc_usuario_pode(v_resp, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  foreach v_u in array v_avisar loop
    if not public.sc_usuario_pode(v_u, 'ver') then
      raise exception 'Só quem tem acesso ao Sucesso do Cliente pode ser avisado.' using errcode = '22023';
    end if;
  end loop;

  if p_id is not null then
    select * into atual from public.sc_tratativa_regras where id = p_id for update;
    if not found then raise exception 'Regra não encontrada.' using errcode = 'P0002'; end if;
    if atual.idempreendimento_cv is null and atual.fase is null then
      v_emp := null; v_fase := null;
    elsif v_emp is null and v_fase is null then
      raise exception 'Escolha o empreendimento, a fase ou os dois.' using errcode = '22023';
    end if;
  elsif v_emp is null and v_fase is null then
    raise exception 'Escolha o empreendimento, a fase ou os dois.' using errcode = '22023';
  end if;
  if (v_emp is not null or v_fase is not null) and v_resp is null then
    raise exception 'Escolha o responsável desta regra.' using errcode = '22023';
  end if;
  if v_emp is not null and not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = v_emp) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;

  begin
    if p_id is null then
      insert into public.sc_tratativa_regras (idempreendimento_cv, fase, responsavel, avisar, prazo_horas, updated_by)
      values (v_emp, v_fase, v_resp, v_avisar, v_prazo, auth.uid())
      returning id into v_id;
    else
      update public.sc_tratativa_regras
         set idempreendimento_cv = v_emp, fase = v_fase, responsavel = v_resp, avisar = v_avisar,
             prazo_horas = v_prazo, updated_at = now(), updated_by = auth.uid()
       where id = p_id
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe uma regra para este empreendimento e fase.' using errcode = '23505';
  end;
  return v_id;
end;
$$;

create or replace function public.sc_excluir_regra_tratativa(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_tratativa_regras where id = p_id and (idempreendimento_cv is not null or fase is not null);
  if not found then raise exception 'A regra padrão não pode ser excluída.' using errcode = '22023'; end if;
end;
$$;

/** Abrir à mão, a partir de qualquer resposta de cliente (vale com o automático desligado). */
create or replace function public.sc_abrir_tratativa(p_resposta uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  return public.sc_abrir_tratativa_interno(p_resposta, 'manual', auth.uid());
end;
$$;

/**
 * Muda status, responsável e/ou prazo (chaves presentes em p). Resolver pede
 * desfecho. Cada mudança entra no histórico; o novo responsável é avisado.
 */
create or replace function public.sc_atualizar_tratativa(p_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.sc_tratativas;
  v_status text;
  v_resp uuid;
  v_prazo timestamptz;
  v_desfecho text;
  v_rotulo jsonb := '{"aberta":"Aberta","em_andamento":"Em andamento","resolvida":"Resolvida"}';
  v_pesquisa text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
  select * into t from public.sc_tratativas where id = p_id for update;
  if not found then raise exception 'Tratativa não encontrada.' using errcode = 'P0002'; end if;

  v_status := coalesce(nullif(p ->> 'status', ''), t.status);
  if v_status not in ('aberta', 'em_andamento', 'resolvida') then raise exception 'Status inválido.' using errcode = '22023'; end if;
  v_resp := case when p ? 'responsavel' then nullif(p ->> 'responsavel', '')::uuid else t.responsavel end;
  v_prazo := case when p ? 'prazo' then (p ->> 'prazo')::timestamptz else t.prazo end;
  v_desfecho := public.sc_texto(p ->> 'desfecho');

  if v_resp is distinct from t.responsavel and v_resp is not null and not public.sc_usuario_pode(v_resp, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  if v_prazo is null then raise exception 'Informe o prazo.' using errcode = '22023'; end if;
  if v_prazo is distinct from t.prazo and v_prazo <= now() then
    raise exception 'O novo prazo precisa ser no futuro.' using errcode = '22023';
  end if;

  if v_status = 'resolvida' and t.status <> 'resolvida' then
    if v_desfecho is null then raise exception 'Conte como foi resolvida.' using errcode = '22023'; end if;
    if length(v_desfecho) > 4000 then raise exception 'Desfecho longo demais (máximo de 4.000 caracteres).' using errcode = '22023'; end if;
  end if;

  if v_status is distinct from t.status then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'status', 'Status: ' || (v_rotulo ->> t.status) || ' → ' || (v_rotulo ->> v_status)
            || case when v_status = 'resolvida' then '. ' || v_desfecho else '' end, auth.uid());
  end if;
  if v_resp is distinct from t.responsavel then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'responsavel', 'Responsável: ' || case when t.responsavel is null then 'ninguém' else public.sc_nome_usuario(t.responsavel) end
            || ' → ' || case when v_resp is null then 'ninguém' else public.sc_nome_usuario(v_resp) end, auth.uid());
  end if;
  if v_prazo is distinct from t.prazo then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'prazo', 'Prazo: ' || public.sc_prazo_legivel(t.prazo) || ' → ' || public.sc_prazo_legivel(v_prazo), auth.uid());
  end if;

  update public.sc_tratativas
     set status = v_status,
         responsavel = v_resp,
         prazo = v_prazo,
         atraso_avisado_em = case when v_prazo is distinct from t.prazo then null else atraso_avisado_em end,
         desfecho = case when v_status = 'resolvida' then coalesce(case when t.status <> 'resolvida' then v_desfecho end, desfecho) else null end,
         resolvida_em = case when v_status = 'resolvida' then coalesce(resolvida_em, now()) else null end,
         resolvida_por = case when v_status = 'resolvida' then coalesce(resolvida_por, auth.uid()) else null end,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;

  if v_resp is distinct from t.responsavel and v_resp is not null and v_resp is distinct from auth.uid() and v_status <> 'resolvida' then
    select nome into v_pesquisa from public.sc_pesquisas where id = t.pesquisa_id;
    perform public.sc_notificar_tratativa(v_resp, p_id,
      'Sucesso do Cliente: tratativa passada para você (nota ' || t.nota || ' em ' || coalesce(v_pesquisa, 'pesquisa') || ')',
      'Prazo: ' || public.sc_prazo_legivel(v_prazo) || '. Abra Sucesso do Cliente › Tratativas.');
  end if;
end;
$$;

create or replace function public.sc_anotar_tratativa(p_id uuid, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_texto text := public.sc_texto(p_texto);
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_texto is null then raise exception 'Escreva a anotação.' using errcode = '22023'; end if;
  if length(v_texto) > 4000 then raise exception 'Anotação longa demais (máximo de 4.000 caracteres).' using errcode = '22023'; end if;
  if not exists (select 1 from public.sc_tratativas where id = p_id) then
    raise exception 'Tratativa não encontrada.' using errcode = 'P0002';
  end if;
  insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor) values (p_id, 'nota', v_texto, auth.uid());
  update public.sc_tratativas set updated_at = now(), updated_by = auth.uid() where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sc_responsaveis_candidatos()',
    'sc_salvar_config_tratativas(boolean, boolean)',
    'sc_salvar_regra_tratativa(uuid, jsonb)',
    'sc_excluir_regra_tratativa(uuid)',
    'sc_abrir_tratativa(uuid)',
    'sc_atualizar_tratativa(uuid, jsonb)',
    'sc_anotar_tratativa(uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ── 6. Prazo vencido: um aviso por tratativa ─────────────────────────────────

create or replace function public.sc_avisar_tratativas_atrasadas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  v_usuario uuid;
  v_avisados int := 0;
begin
  for t in
    select tr.*, p.nome as pesquisa_nome
      from public.sc_tratativas tr
      left join public.sc_pesquisas p on p.id = tr.pesquisa_id
     where tr.status <> 'resolvida' and tr.prazo < now() and tr.atraso_avisado_em is null
     for update of tr skip locked
  loop
    for v_usuario in
      select distinct u from unnest(array[t.responsavel] || t.avisar) u where u is not null
    loop
      if public.sc_notificar_tratativa(v_usuario, t.id,
           'Sucesso do Cliente: tratativa com prazo vencido (nota ' || t.nota || ' em ' || coalesce(t.pesquisa_nome, 'pesquisa') || ')',
           'Venceu em ' || public.sc_prazo_legivel(t.prazo) || '. Abra Sucesso do Cliente › Tratativas.') then
        v_avisados := v_avisados + 1;
      end if;
    end loop;
    update public.sc_tratativas set atraso_avisado_em = now() where id = t.id;
  end loop;
  return v_avisados;
end;
$$;
revoke all on function public.sc_avisar_tratativas_atrasadas() from public, anon, authenticated;

select cron.schedule('sc-tratativas', '5 * * * *', $cron$ select public.sc_avisar_tratativas_atrasadas(); $cron$);
