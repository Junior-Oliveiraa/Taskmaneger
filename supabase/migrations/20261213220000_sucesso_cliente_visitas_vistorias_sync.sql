-- =============================================================================
-- Sucesso do Cliente — visitas, vistoria/entrega, tarefas e sincronização
-- (fase 4 do plano de melhorias, itens 19, 20, 21 e 23)
-- -----------------------------------------------------------------------------
--   19. Visitas: status (agendada, confirmada, realizada, cancelada, faltou),
--       horário, responsável, presença por cliente, fotos e lembrete.
--       As visitas que já existem viram "realizada" com todos os clientes
--       "presentes" (é o que os dados já diziam). Convites da pesquisa de obra
--       só saem para visita "realizada" + cliente "presente".
--   20. Vistoria e entrega: agendamento, checklist e itens reprovados com prazo.
--       NÃO grava data_vistoria / data_chaves sozinha (botão manual na tela).
--   21. Tarefas do Orbit ligadas a cliente / unidade / tratativa (só o vínculo;
--       a tarefa em si é criada pela tela, sem nome de cliente no título).
--   23. Sincronização: histórico das execuções (gravado por gatilho em sc_sync,
--       sem mexer na edge function), duplicados (só listados, nunca unidos) e
--       reprocessamento das pendências (não chama o CV).
--
-- Automações novas NASCEM DESLIGADAS: o lembrete de visitas (sc_config.lembrete_visitas)
-- começa falso e a rotina diária sc-visitas não faz nada enquanto estiver assim.
-- Nenhum dado existente é apagado. Nenhum e-mail ou WhatsApp é enviado aqui.
--
-- Reverter: supabase/reversoes/20261213220000_sucesso_cliente_visitas_vistorias_sync_reverter.sql
-- =============================================================================

-- ── 1. Visitas: status, horário, responsável e presença ──────────────────────

alter table public.sc_visitas_obra
  add column if not exists status text not null default 'realizada',
  add column if not exists horario time,
  add column if not exists responsavel uuid,
  add column if not exists lembrete_em timestamptz;
-- As visitas já gravadas ficam "realizada" (default acima); as novas nascem "agendada".
alter table public.sc_visitas_obra alter column status set default 'agendada';
alter table public.sc_visitas_obra drop constraint if exists sc_visitas_obra_status_check;
alter table public.sc_visitas_obra add constraint sc_visitas_obra_status_check
  check (status in ('agendada', 'confirmada', 'realizada', 'cancelada', 'faltou'));

alter table public.sc_visita_pessoas add column if not exists presenca text not null default 'presente';
alter table public.sc_visita_pessoas alter column presenca set default 'pendente';
alter table public.sc_visita_pessoas drop constraint if exists sc_visita_pessoas_presenca_check;
alter table public.sc_visita_pessoas add constraint sc_visita_pessoas_presenca_check
  check (presenca in ('pendente', 'presente', 'ausente'));

alter table public.sc_config add column if not exists lembrete_visitas boolean not null default false;

create table if not exists public.sc_visita_fotos (
  id uuid primary key default gen_random_uuid(),
  visita_id uuid not null references public.sc_visitas_obra(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 200),
  caminho text not null unique,
  tamanho int not null check (tamanho between 1 and 10485760),
  tipo text not null,
  autor uuid,
  criado_em timestamptz not null default now()
);
create index if not exists sc_visita_fotos_visita on public.sc_visita_fotos (visita_id);

-- ── 2. Vistoria e entrega ────────────────────────────────────────────────────

create table if not exists public.sc_inspecoes (
  id uuid primary key default gen_random_uuid(),
  idreserva_cv bigint not null references public.sc_reservas(idreserva_cv) on delete cascade,
  tipo text not null check (tipo in ('vistoria', 'entrega')),
  status text not null default 'agendada' check (status in ('agendada', 'realizada', 'cancelada')),
  data date not null,
  horario time,
  responsavel uuid,
  observacao text check (observacao is null or length(observacao) <= 1000),
  criado_em timestamptz not null default now(),
  criado_por uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists sc_inspecoes_reserva on public.sc_inspecoes (idreserva_cv, tipo, data);

create table if not exists public.sc_inspecao_itens (
  id uuid primary key default gen_random_uuid(),
  inspecao_id uuid not null references public.sc_inspecoes(id) on delete cascade,
  ordem int not null default 0,
  descricao text not null check (length(btrim(descricao)) between 1 and 200),
  situacao text not null default 'pendente' check (situacao in ('pendente', 'aprovado', 'reprovado')),
  observacao text check (observacao is null or length(observacao) <= 1000),
  prazo_correcao date,
  corrigido_em date
);
create index if not exists sc_inspecao_itens_inspecao on public.sc_inspecao_itens (inspecao_id, ordem);

-- ── 3. Tarefas ligadas ao cliente, à unidade ou à tratativa ──────────────────

create table if not exists public.sc_tarefa_vinculos (
  task_id text primary key,
  idpessoa_cv bigint,
  idreserva_cv bigint,
  tratativa_id uuid references public.sc_tratativas(id) on delete set null,
  inspecao_id uuid references public.sc_inspecoes(id) on delete set null,
  criado_em timestamptz not null default now(),
  criado_por uuid
);
create index if not exists sc_tarefa_vinculos_pessoa on public.sc_tarefa_vinculos (idpessoa_cv);
create index if not exists sc_tarefa_vinculos_tratativa on public.sc_tarefa_vinculos (tratativa_id);

-- ── 4. Histórico da sincronização ────────────────────────────────────────────

create table if not exists public.sc_sync_execucoes (
  id uuid primary key default gen_random_uuid(),
  iniciado_em timestamptz not null unique,
  concluido_em timestamptz,
  status text,
  erro text,
  origem text,
  solicitado_por uuid,
  estatisticas jsonb
);
create index if not exists sc_sync_execucoes_inicio on public.sc_sync_execucoes (iniciado_em desc);

-- A edge function só atualiza a linha única de sc_sync; este gatilho copia cada
-- execução para o histórico (uma linha por início), sem alterar a função.
create or replace function public.sc_sync_historico()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.iniciado_em is null then return new; end if;
  insert into public.sc_sync_execucoes (iniciado_em, concluido_em, status, erro, origem, solicitado_por, estatisticas)
  values (new.iniciado_em, new.concluido_em, new.status, new.erro, new.origem, new.solicitado_por, new.estatisticas)
  on conflict (iniciado_em) do update
     set concluido_em = excluded.concluido_em, status = excluded.status, erro = excluded.erro,
         origem = excluded.origem, solicitado_por = excluded.solicitado_por,
         estatisticas = coalesce(excluded.estatisticas, public.sc_sync_execucoes.estatisticas);
  return new;
exception when others then
  return new; -- o histórico nunca impede a sincronização
end;
$$;
revoke all on function public.sc_sync_historico() from public, anon, authenticated;

drop trigger if exists sc_sync_historico on public.sc_sync;
create trigger sc_sync_historico after insert or update on public.sc_sync
  for each row execute function public.sc_sync_historico();

-- A última execução conhecida entra no histórico.
insert into public.sc_sync_execucoes (iniciado_em, concluido_em, status, erro, origem, solicitado_por, estatisticas)
select iniciado_em, concluido_em, status, erro, origem, solicitado_por, estatisticas
  from public.sc_sync where iniciado_em is not null
on conflict (iniciado_em) do nothing;

-- ── 5. RLS, auditoria e bucket das fotos ─────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['sc_visita_fotos', 'sc_inspecoes', 'sc_inspecao_itens', 'sc_tarefa_vinculos', 'sc_sync_execucoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))', t || '_ler', t);
  end loop;
  foreach t in array array['sc_visita_fotos', 'sc_inspecoes', 'sc_inspecao_itens'] loop
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- Fotos de visita: bucket PRIVADO (link temporário), só imagens, até 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sc-visitas', 'sc-visitas', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists sc_visitas_ler on storage.objects;
create policy sc_visitas_ler on storage.objects for select to authenticated
  using (bucket_id = 'sc-visitas' and (select public.pode('sucesso_cliente', 'ver')));
drop policy if exists sc_visitas_inserir on storage.objects;
create policy sc_visitas_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'sc-visitas' and (select public.pode('sucesso_cliente', 'editar')));
drop policy if exists sc_visitas_apagar on storage.objects;
create policy sc_visitas_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'sc-visitas' and (select public.pode('sucesso_cliente', 'editar')));

-- ── 6. Convites da pesquisa de obra: só visita realizada e cliente presente ──
-- Igual à versão anterior (20261213120000); muda apenas o trecho "Visita à obra".

create or replace function public.sc_candidatos_interno(p_hoje date)
returns table (
  pesquisa_id uuid, gatilho text, idpessoa_cv bigint, idreserva_cv bigint, idempreendimento_cv bigint,
  evento text, fato date, data_disparo date, email text, situacao text
)
language sql stable
set search_path = public
as $$
  with p as (
    select id, gatilho, prazo_dias, empreendimentos, (ativada_em at time zone 'America/Sao_Paulo')::date as ativada
      from public.sc_pesquisas
     where ativa and gatilho <> 'manual' and ativada_em is not null
  ),
  d as (
    select rp.idreserva_cv, rp.idpessoa_cv, r.idempreendimento_cv,
           least(r.data_venda, r.data_contrato) as compra, r.data_vistoria, r.data_chaves
      from public.sc_reserva_pessoas rp
      join public.sc_reservas r on r.idreserva_cv = rp.idreserva_cv
     where rp.ativo_cv and rp.papel <> 'ex_titular' and coalesce(rp.recebe_pesquisa, rp.papel = 'titular')
       and not r.distrato and r.data_cancelamento is null and r.ativo_cv
  ),
  ev as (
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'compra'::text as evento, d.compra as fato, d.compra + p.prazo_dias as disparo
      from p join d on p.gatilho = 'contrato' where d.compra is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'vistoria', d.data_vistoria, d.data_vistoria + p.prazo_dias
      from p join d on p.gatilho = 'vistoria' where d.data_vistoria is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           p.gatilho, d.data_chaves, d.data_chaves + p.prazo_dias
      from p join d on p.gatilho in ('chaves', 'pos_entrega', 'um_ano') where d.data_chaves is not null
    union all
    -- Obra: o ciclo mais recente já vencido, enquanto as chaves não foram entregues.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'obra:' || c.k, d.compra, d.compra + c.k * p.prazo_dias
      from p join d on p.gatilho = 'obra'
      cross join lateral (select (p_hoje - d.compra) / p.prazo_dias as k) c
     where d.compra is not null and p.prazo_dias > 0 and c.k >= 1
       and (d.data_chaves is null or d.compra + c.k * p.prazo_dias < d.data_chaves)
    union all
    -- Visita à obra: um dia depois da visita, só se ela foi realizada e o cliente esteve presente.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'visita:' || v.id, v.data, v.data + 1
      from p
      join public.sc_visitas_obra v on p.gatilho = 'obra' and v.status = 'realizada'
      join public.sc_visita_pessoas vp on vp.visita_id = v.id and vp.presenca = 'presente'
      join d on d.idreserva_cv = vp.idreserva_cv and d.idpessoa_cv = vp.idpessoa_cv
  )
  select ev.id, ev.gatilho, ev.idpessoa_cv, ev.idreserva_cv, ev.idempreendimento_cv, ev.evento, ev.fato, ev.disparo,
         coalesce(pe.email_manual, pe.email_cv),
         case
           when pe.descadastrado_em is not null then 'descadastrado'
           when pe.bloqueado then 'bloqueado'
           when coalesce(pe.email_manual, pe.email_cv) is null then 'sem_email'
           when ev.gatilho = 'obra' and exists (
             select 1 from public.sc_convites x
              where x.idpessoa_cv = ev.idpessoa_cv and not x.teste and x.criado_em > now() - interval '30 days') then 'adiado'
           else 'enviar'
         end
    from ev
    join public.sc_pessoas pe on pe.idpessoa_cv = ev.idpessoa_cv
   where (ev.empreendimentos is null or ev.idempreendimento_cv = any(ev.empreendimentos))
     and ev.disparo <= p_hoje
     and ev.disparo >= greatest(ev.ativada, p_hoje - 30)
     and not exists (
       select 1 from public.sc_convites x
        where x.pesquisa_id = ev.id and x.idpessoa_cv = ev.idpessoa_cv
          and coalesce(x.idreserva_cv, 0) = ev.idreserva_cv and x.evento = ev.evento and not x.teste);
$$;
revoke all on function public.sc_candidatos_interno(date) from public, anon, authenticated;

-- ── 7. Visitas: salvar (nova assinatura), fotos e lembrete ───────────────────
-- p_pessoas: [{idreserva_cv, idpessoa_cv, presenca}]

drop function if exists public.sc_salvar_visita(uuid, bigint, date, text, jsonb);
create or replace function public.sc_salvar_visita(
  p_id uuid, p_idempreendimento bigint, p_data date, p_observacao text, p_pessoas jsonb,
  p_horario time default null, p_responsavel uuid default null, p_status text default 'agendada'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_status text := coalesce(p_status, 'agendada');
  i jsonb;
  v_pres text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_status not in ('agendada', 'confirmada', 'realizada', 'cancelada', 'faltou') then
    raise exception 'Situação da visita inválida.' using errcode = '22023';
  end if;
  if p_data is null then raise exception 'Informe a data da visita.' using errcode = '22023'; end if;
  if v_status in ('realizada', 'faltou') and p_data > public.sc_hoje() then
    raise exception 'Uma visita futura não pode estar como realizada ou faltou.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = p_idempreendimento) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;
  if p_pessoas is null or jsonb_typeof(p_pessoas) <> 'array' or jsonb_array_length(p_pessoas) = 0 then
    raise exception 'Escolha pelo menos um cliente.' using errcode = '22023';
  end if;
  if p_responsavel is not null and not public.sc_usuario_pode(p_responsavel, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.sc_visitas_obra (idempreendimento_cv, data, observacao, criado_por, status, horario, responsavel)
    values (p_idempreendimento, p_data, left(public.sc_texto(p_observacao), 500), auth.uid(), v_status, p_horario, p_responsavel)
    returning id into v_id;
  else
    if exists (select 1 from public.sc_convites where evento = 'visita:' || v_id and not teste) then
      raise exception 'Esta visita já gerou convites e não pode mais ser alterada.' using errcode = '22023';
    end if;
    update public.sc_visitas_obra
       set idempreendimento_cv = p_idempreendimento, data = p_data, observacao = left(public.sc_texto(p_observacao), 500),
           status = v_status, horario = p_horario, responsavel = p_responsavel,
           lembrete_em = case when data is distinct from p_data or horario is distinct from p_horario then null else lembrete_em end,
           updated_at = now(), updated_by = auth.uid()
     where id = v_id;
    if not found then raise exception 'Visita não encontrada.' using errcode = 'P0002'; end if;
    delete from public.sc_visita_pessoas where visita_id = v_id;
  end if;

  for i in select value from jsonb_array_elements(p_pessoas) loop
    if not exists (
      select 1 from public.sc_reserva_pessoas rp join public.sc_reservas r on r.idreserva_cv = rp.idreserva_cv
       where rp.idreserva_cv = (i ->> 'idreserva_cv')::bigint and rp.idpessoa_cv = (i ->> 'idpessoa_cv')::bigint
         and r.idempreendimento_cv = p_idempreendimento) then
      raise exception 'Cliente fora deste empreendimento.' using errcode = '22023';
    end if;
    v_pres := coalesce(nullif(i ->> 'presenca', ''), case when v_status = 'realizada' then 'presente' else 'pendente' end);
    if v_pres not in ('pendente', 'presente', 'ausente') then
      raise exception 'Presença inválida.' using errcode = '22023';
    end if;
    insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv, presenca)
    values (v_id, (i ->> 'idreserva_cv')::bigint, (i ->> 'idpessoa_cv')::bigint, v_pres)
    on conflict do nothing;
  end loop;
  return v_id;
end;
$$;

-- Fotos da visita (o arquivo vai para o bucket sc-visitas; aqui fica o registro).
create or replace function public.sc_registrar_foto_visita(p_visita uuid, p_nome text, p_caminho text, p_tamanho int, p_tipo text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if not exists (select 1 from public.sc_visitas_obra where id = p_visita) then
    raise exception 'Visita não encontrada.' using errcode = 'P0002';
  end if;
  if p_caminho is null or left(p_caminho, length(p_visita::text) + 1) <> p_visita::text || '/' or p_caminho like '%..%' then
    raise exception 'Caminho da foto inválido.' using errcode = '22023';
  end if;
  if (select count(*) from public.sc_visita_fotos where visita_id = p_visita) >= 30 then
    raise exception 'No máximo 30 fotos por visita.' using errcode = '22023';
  end if;
  insert into public.sc_visita_fotos (visita_id, nome, caminho, tamanho, tipo, autor)
  values (p_visita, left(btrim(p_nome), 200), p_caminho, p_tamanho, p_tipo, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

/** Remove o registro e devolve o caminho, para a tela apagar o arquivo do bucket. */
create or replace function public.sc_excluir_foto_visita(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caminho text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_visita_fotos where id = p_id returning caminho into v_caminho;
  if not found then raise exception 'Foto não encontrada.' using errcode = 'P0002'; end if;
  return v_caminho;
end;
$$;

-- Lembrete (DESLIGADO por padrão): avisa o responsável da visita, no Orbit, no dia anterior e no dia.
create or replace function public.sc_avisar_visitas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v record;
  v_avisados int := 0;
  v_hoje date := public.sc_hoje();
begin
  if not coalesce((select lembrete_visitas from public.sc_config where id = 'default'), false) then return 0; end if;
  for v in
    select vo.id, vo.data, vo.horario, vo.responsavel, e.nome as emp
      from public.sc_visitas_obra vo
      join public.sc_empreendimentos e on e.idempreendimento_cv = vo.idempreendimento_cv
     where vo.status in ('agendada', 'confirmada') and vo.responsavel is not null
       and vo.data between v_hoje and v_hoje + 1 and vo.lembrete_em is null
       and vo.idempreendimento_cv >= 0
     for update of vo skip locked
  loop
    if public.sc_usuario_pode(v.responsavel, 'ver') then
      begin
        insert into public.notifications (id, user_id, actor_id, type, status, message, details, target_id)
        values (gen_random_uuid()::text, v.responsavel::text, null, 'sc_pendencia', 'unread',
                'Sucesso do Cliente: visita à obra ' || case when v.data = v_hoje then 'hoje' else 'amanhã' end
                  || coalesce(' às ' || to_char(v.horario, 'HH24"h"MI'), '') || ' (' || v.emp || ')',
                'Abra Sucesso do Cliente › Visitas.', null);
        v_avisados := v_avisados + 1;
      exception when others then null;
      end;
    end if;
    update public.sc_visitas_obra set lembrete_em = now() where id = v.id;
  end loop;
  return v_avisados;
end;
$$;
revoke all on function public.sc_avisar_visitas() from public, anon, authenticated;

select cron.unschedule('sc-visitas') where exists (select 1 from cron.job where jobname = 'sc-visitas');
select cron.schedule('sc-visitas', '0 11 * * *', $cron$ select public.sc_avisar_visitas(); $cron$);

create or replace function public.sc_salvar_lembrete_visitas(p_ligado boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_config set lembrete_visitas = coalesce(p_ligado, false), updated_at = now(), updated_by = auth.uid() where id = 'default';
end;
$$;

-- ── 8. Vistoria e entrega ────────────────────────────────────────────────────
-- p_itens: [{descricao, situacao, observacao, prazo_correcao, corrigido_em}] (substitui a lista).
-- Item reprovado exige prazo de correção. Marcar "realizada" não altera
-- data_vistoria / data_chaves da unidade.

create or replace function public.sc_salvar_inspecao(
  p_id uuid, p_idreserva bigint, p_tipo text, p_data date, p_horario time, p_responsavel uuid,
  p_status text, p_observacao text, p_itens jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  i jsonb;
  n int := 0;
  v_sit text;
  v_prazo date;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_tipo not in ('vistoria', 'entrega') then raise exception 'Tipo inválido.' using errcode = '22023'; end if;
  if coalesce(p_status, 'agendada') not in ('agendada', 'realizada', 'cancelada') then
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;
  if p_data is null then raise exception 'Informe a data.' using errcode = '22023'; end if;
  if p_status = 'realizada' and p_data > public.sc_hoje() then
    raise exception 'Uma data futura não pode estar como realizada.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sc_reservas where idreserva_cv = p_idreserva) then
    raise exception 'Unidade não encontrada.' using errcode = 'P0002';
  end if;
  if p_responsavel is not null and not public.sc_usuario_pode(p_responsavel, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  if p_itens is not null and (jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 100) then
    raise exception 'Checklist inválido (no máximo 100 itens).' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.sc_inspecoes (idreserva_cv, tipo, status, data, horario, responsavel, observacao, criado_por)
    values (p_idreserva, p_tipo, coalesce(p_status, 'agendada'), p_data, p_horario, p_responsavel, left(public.sc_texto(p_observacao), 1000), auth.uid())
    returning id into v_id;
  else
    update public.sc_inspecoes
       set status = coalesce(p_status, 'agendada'), data = p_data, horario = p_horario, responsavel = p_responsavel,
           observacao = left(public.sc_texto(p_observacao), 1000), updated_at = now(), updated_by = auth.uid()
     where id = v_id and idreserva_cv = p_idreserva and tipo = p_tipo;
    if not found then raise exception 'Agendamento não encontrado.' using errcode = 'P0002'; end if;
  end if;

  if p_itens is not null then
    delete from public.sc_inspecao_itens where inspecao_id = v_id;
    for i in select value from jsonb_array_elements(p_itens) loop
      v_sit := coalesce(nullif(i ->> 'situacao', ''), 'pendente');
      v_prazo := nullif(i ->> 'prazo_correcao', '')::date;
      if v_sit not in ('pendente', 'aprovado', 'reprovado') then raise exception 'Situação do item inválida.' using errcode = '22023'; end if;
      if v_sit = 'reprovado' and v_prazo is null then
        raise exception 'Item reprovado precisa de prazo de correção.' using errcode = '22023';
      end if;
      if nullif(btrim(i ->> 'descricao'), '') is null then raise exception 'Todo item precisa de descrição.' using errcode = '22023'; end if;
      insert into public.sc_inspecao_itens (inspecao_id, ordem, descricao, situacao, observacao, prazo_correcao, corrigido_em)
      values (v_id, n, left(btrim(i ->> 'descricao'), 200), v_sit, left(public.sc_texto(i ->> 'observacao'), 1000), v_prazo,
              nullif(i ->> 'corrigido_em', '')::date);
      n := n + 1;
    end loop;
  end if;
  return v_id;
end;
$$;

create or replace function public.sc_excluir_inspecao(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_inspecoes where id = p_id;
  if not found then raise exception 'Agendamento não encontrado.' using errcode = 'P0002'; end if;
end;
$$;

-- ── 9. Tarefas ligadas (só o vínculo; a tarefa é criada pela tela) ───────────

create or replace function public.sc_vincular_tarefa(p_task text, p_idpessoa bigint, p_idreserva bigint, p_tratativa uuid, p_inspecao uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_task is null or btrim(p_task) = '' then raise exception 'Tarefa inválida.' using errcode = '22023'; end if;
  if p_idpessoa is null and p_idreserva is null and p_tratativa is null and p_inspecao is null then
    raise exception 'Informe cliente, unidade, tratativa ou agendamento.' using errcode = '22023';
  end if;
  insert into public.sc_tarefa_vinculos (task_id, idpessoa_cv, idreserva_cv, tratativa_id, inspecao_id, criado_por)
  values (p_task, p_idpessoa, p_idreserva, p_tratativa, p_inspecao, auth.uid())
  on conflict (task_id) do update
     set idpessoa_cv = excluded.idpessoa_cv, idreserva_cv = excluded.idreserva_cv,
         tratativa_id = excluded.tratativa_id, inspecao_id = excluded.inspecao_id;
end;
$$;

-- ── 10. Sincronização: duplicados e reprocessamento ──────────────────────────

/** Cadastros que parecem repetidos (mesmo e-mail, celular ou nome). Só lista: nada é unido. */
create or replace function public.sc_duplicados(p_fic boolean default false)
returns table (motivo text, idpessoas bigint[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  return query
  with p as (
    select pe.idpessoa_cv as id,
           nullif(lower(btrim(coalesce(pe.email_manual, pe.email_cv))), '') as email,
           nullif(regexp_replace(coalesce(pe.celular_manual, pe.celular_cv, ''), '\D', '', 'g'), '') as celular,
           nullif(regexp_replace(lower(btrim(pe.nome)), '\s+', ' ', 'g'), '') as nome
      from public.sc_pessoas pe
     where p_fic or pe.idpessoa_cv >= 0
  ), g as (
    select 'e-mail'::text as m, p.email as k, array_agg(p.id order by p.id) as ids from p where p.email is not null group by p.email having count(*) > 1
    union all
    select 'celular', p.celular, array_agg(p.id order by p.id) from p where p.celular is not null and length(p.celular) >= 8 group by p.celular having count(*) > 1
    union all
    select 'nome', p.nome, array_agg(p.id order by p.id) from p where p.nome is not null group by p.nome having count(*) > 1
  )
  select g.m, g.ids from g order by g.m, g.ids;
end;
$$;

/** Refaz as pendências e o vínculo com o Orbit a partir do que já está no banco. Não chama o CV. */
create or replace function public.sc_reprocessar()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_empreendimentos e
     set project_id = m.project_id
    from public.cv_orbit_empreendimentos m
   where m.idempreendimento_cv = e.idempreendimento_cv and e.project_id is null;
  perform public.sc_atualizar_pendencias();
end;
$$;

-- ── 11. Permissões ───────────────────────────────────────────────────────────

do $$
declare f text;
begin
  foreach f in array array[
    'sc_salvar_visita(uuid, bigint, date, text, jsonb, time, uuid, text)',
    'sc_registrar_foto_visita(uuid, text, text, int, text)',
    'sc_excluir_foto_visita(uuid)',
    'sc_salvar_lembrete_visitas(boolean)',
    'sc_salvar_inspecao(uuid, bigint, text, date, time, uuid, text, text, jsonb)',
    'sc_excluir_inspecao(uuid)',
    'sc_vincular_tarefa(text, bigint, bigint, uuid, uuid)',
    'sc_duplicados(boolean)',
    'sc_reprocessar()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
