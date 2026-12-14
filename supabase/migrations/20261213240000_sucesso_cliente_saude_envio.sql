-- =============================================================================
-- Sucesso do Cliente — planos de ação e proteção do envio (fase 5, itens 25 e 26)
-- -----------------------------------------------------------------------------
--   25. Plano de ação (ação, responsável, prazo) para clientes Em risco/Críticos.
--       A nota de saúde é calculada na tela; aqui só o plano.
--   26. Limite geral de convites por cliente (sc_config.limite_cliente_dias):
--       NASCE DESLIGADO (vazio). E ligar o envio real passa a exigir a
--       confirmação "ENVIAR", conferida no banco.
-- Nada é ligado, nada é enviado e nenhum dado existente é alterado.
--
-- Reverter: supabase/reversoes/20261213240000_sucesso_cliente_saude_envio_reverter.sql
-- =============================================================================

begin;

-- ── 1. Planos de ação ────────────────────────────────────────────────────────

create table if not exists public.sc_planos_acao (
  id uuid primary key default gen_random_uuid(),
  idpessoa_cv bigint not null references public.sc_pessoas(idpessoa_cv) on delete cascade,
  acao text not null check (length(btrim(acao)) between 1 and 1000),
  responsavel uuid not null,
  prazo date not null,
  status text not null default 'aberta' check (status in ('aberta', 'concluida', 'cancelada')),
  concluida_em timestamptz,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists sc_planos_acao_pessoa on public.sc_planos_acao (idpessoa_cv, status);

alter table public.sc_planos_acao enable row level security;
drop policy if exists sc_planos_acao_ler on public.sc_planos_acao;
create policy sc_planos_acao_ler on public.sc_planos_acao for select to authenticated
  using (public.pode('sucesso_cliente', 'ver'));
drop trigger if exists sc_auditar on public.sc_planos_acao;
create trigger sc_auditar after insert or update or delete on public.sc_planos_acao
  for each row execute function public.sc_auditar();

create or replace function public.sc_salvar_plano(
  p_id uuid, p_idpessoa bigint, p_acao text, p_responsavel uuid, p_prazo date, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_status text := coalesce(p_status, 'aberta');
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_status not in ('aberta', 'concluida', 'cancelada') then raise exception 'Situação inválida.' using errcode = '22023'; end if;
  if nullif(btrim(p_acao), '') is null then raise exception 'Descreva a ação.' using errcode = '22023'; end if;
  if p_prazo is null then raise exception 'Informe o prazo.' using errcode = '22023'; end if;
  if p_responsavel is null or not public.sc_usuario_pode(p_responsavel, 'editar') then
    raise exception 'Escolha um responsável que possa editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  if v_id is null then
    if not exists (select 1 from public.sc_pessoas where idpessoa_cv = p_idpessoa) then
      raise exception 'Cliente não encontrado.' using errcode = 'P0002';
    end if;
    insert into public.sc_planos_acao (idpessoa_cv, acao, responsavel, prazo, status, concluida_em, criado_por)
    values (p_idpessoa, left(btrim(p_acao), 1000), p_responsavel, p_prazo, v_status,
            case when v_status = 'concluida' then now() end, auth.uid())
    returning id into v_id;
  else
    update public.sc_planos_acao
       set acao = left(btrim(p_acao), 1000), responsavel = p_responsavel, prazo = p_prazo, status = v_status,
           concluida_em = case when v_status = 'concluida' then coalesce(concluida_em, now()) end,
           updated_at = now(), updated_by = auth.uid()
     where id = v_id and idpessoa_cv = p_idpessoa;
    if not found then raise exception 'Plano não encontrado.' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.sc_salvar_plano(uuid, bigint, text, uuid, date, text) from public, anon;
grant execute on function public.sc_salvar_plano(uuid, bigint, text, uuid, date, text) to authenticated;

-- ── 2. Limite de convites por cliente (desligado por padrão) ─────────────────

alter table public.sc_config
  add column if not exists limite_cliente_dias int check (limite_cliente_dias is null or limite_cliente_dias between 1 and 365);

/** Verdadeiro se o limite está ligado e o cliente recebeu convite dentro da janela. */
create or replace function public.sc_no_limite_cliente(p_idpessoa bigint)
returns boolean
language sql stable
set search_path = public
as $$
  select exists (
    select 1 from public.sc_config c
      join public.sc_convites x on x.idpessoa_cv = p_idpessoa and not x.teste
                               and x.criado_em > now() - make_interval(days => c.limite_cliente_dias)
     where c.id = 'default' and c.limite_cliente_dias is not null);
$$;
revoke all on function public.sc_no_limite_cliente(bigint) from public, anon, authenticated;

-- Funções existentes, iguais às versões anteriores, só com a checagem do limite
-- (e, em sc_salvar_envio, a confirmação para ligar o envio real).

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
           when public.sc_no_limite_cliente(ev.idpessoa_cv) then 'adiado'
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

create or replace function public.sc_processar_envios()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
  c record;
  v_conv uuid;
  n int := 0;
begin
  select * into cfg from public.sc_config where id = 'default';
  if cfg.modo <> 'envio' or cfg.remetente_email is null or cfg.site_url is null then return 0; end if;

  -- Obra por último: o intervalo de 30 dias considera os convites criados antes no mesmo laço.
  for c in
    select * from public.sc_candidatos_interno(public.sc_hoje())
     where situacao = 'enviar'
     order by (gatilho = 'obra'), data_disparo
  loop
    if c.gatilho = 'obra' and exists (
         select 1 from public.sc_convites x
          where x.idpessoa_cv = c.idpessoa_cv and not x.teste and x.criado_em > now() - interval '30 days') then
      continue;
    end if;
    -- Limite geral por cliente (todas as pesquisas), inclusive os convites deste mesmo laço.
    if public.sc_no_limite_cliente(c.idpessoa_cv) then continue; end if;
    v_conv := null;
    insert into public.sc_convites (pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, evento, origem, data_disparo)
    select c.pesquisa_id, p.versao_atual, c.idpessoa_cv, c.idreserva_cv, c.evento, 'automatico', c.data_disparo
      from public.sc_pesquisas p where p.id = c.pesquisa_id
    on conflict do nothing
    returning id into v_conv;
    if v_conv is null then continue; end if;
    insert into public.sc_mensagens (convite_id, tipo, destino) values (v_conv, 'convite', c.email);
    n := n + 1;
  end loop;

  -- Um lembrete, 3 dias depois do convite, com o mesmo link (se ainda faltar mais de 1 dia para expirar).
  insert into public.sc_mensagens (convite_id, tipo, destino)
  select cv.id, 'lembrete', m.destino
    from public.sc_convites cv
    join public.sc_mensagens m on m.convite_id = cv.id and m.tipo = 'convite'
    join public.sc_pesquisas p on p.id = cv.pesquisa_id
   where not cv.teste and cv.respondido_em is null and cv.cancelado_em is null
     and cv.expira_em > now() + interval '1 day'
     and m.status in ('enviada', 'entregue', 'aberta', 'clicada') and m.enviada_em <= now() - interval '3 days'
     and p.ativa
     and not exists (select 1 from public.sc_mensagens l where l.convite_id = cv.id and l.tipo = 'lembrete')
  on conflict do nothing;

  if exists (select 1 from public.sc_mensagens where status = 'pendente') then
    perform public.sc_chamar_envio();
  end if;
  return n;
end;
$$;

create or replace function public.sc_convite_manual(
  p_pesquisa uuid, p_idreserva bigint, p_idpessoa bigint, p_referencia text, p_enviar boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.sc_pesquisas;
  cfg public.sc_config;
  pe public.sc_pessoas;
  r public.sc_reservas;
  v_email text;
  v_ref text := left(public.sc_texto(p_referencia), 60);
  v_evento text;
  v_conv public.sc_convites;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into p from public.sc_pesquisas where id = p_pesquisa;
  if not found then raise exception 'Pesquisa não encontrada.' using errcode = 'P0002'; end if;
  if not p.ativa then raise exception 'Ative a pesquisa antes de gerar convites.' using errcode = '22023'; end if;
  if not exists (select 1 from public.sc_reserva_pessoas
                  where idreserva_cv = p_idreserva and idpessoa_cv = p_idpessoa and ativo_cv and papel <> 'ex_titular') then
    raise exception 'Este cliente não é comprador ativo desta unidade.' using errcode = '22023';
  end if;
  select * into r from public.sc_reservas where idreserva_cv = p_idreserva;
  if r.distrato or r.data_cancelamento is not null or not r.ativo_cv then
    raise exception 'Unidade com distrato ou cancelada não recebe pesquisa.' using errcode = '22023';
  end if;
  select * into pe from public.sc_pessoas where idpessoa_cv = p_idpessoa;
  if pe.descadastrado_em is not null then raise exception 'O cliente pediu para não receber pesquisas.' using errcode = '22023'; end if;
  if pe.bloqueado then raise exception 'O contato deste cliente está bloqueado.' using errcode = '22023'; end if;
  v_email := coalesce(pe.email_manual, pe.email_cv);

  if coalesce(p_enviar, false) then
    select * into cfg from public.sc_config where id = 'default';
    if cfg.modo <> 'envio' or cfg.remetente_email is null or cfg.site_url is null then
      raise exception 'O envio por e-mail está desligado (modo simulação). Copie o link.' using errcode = '22023';
    end if;
    if v_email is null then raise exception 'Cliente sem e-mail. Copie o link.' using errcode = '22023'; end if;
    if public.sc_no_limite_cliente(p_idpessoa) then
      raise exception 'Este cliente já recebeu um convite há menos de % dias. Copie o link ou ajuste o limite em Envios.', cfg.limite_cliente_dias
        using errcode = '22023';
    end if;
  end if;

  v_evento := 'manual:' || coalesce(v_ref, to_char(now() at time zone 'America/Sao_Paulo', 'YYYYMMDD-HH24MISS'));
  begin
    insert into public.sc_convites (pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, evento, origem, data_disparo, criado_por)
    values (p.id, p.versao_atual, p_idpessoa, p_idreserva, v_evento, 'manual', public.sc_hoje(), auth.uid())
    returning * into v_conv;
  exception when unique_violation then
    raise exception 'Já existe convite desta pesquisa para este cliente com a referência "%".', v_ref using errcode = '23505';
  end;
  if coalesce(p_enviar, false) then
    insert into public.sc_mensagens (convite_id, tipo, destino, manual) values (v_conv.id, 'convite', v_email, true);
  end if;
  return jsonb_build_object('token', v_conv.token, 'enviar', coalesce(p_enviar, false));
end;
$$;

create or replace function public.sc_salvar_envio(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
  v_modo text := coalesce(public.sc_texto(p ->> 'modo'), 'simulacao');
  v_rem text := lower(public.sc_texto(p ->> 'remetente_email'));
  v_resp text := lower(public.sc_texto(p ->> 'responder_para'));
  v_site text := rtrim(public.sc_texto(p ->> 'site_url'), '/');
  v_ini int;
  v_fim int;
  v_lim int;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into cfg from public.sc_config where id = 'default' for update;
  if v_modo not in ('simulacao', 'envio') then raise exception 'Modo inválido.' using errcode = '22023'; end if;
  if v_rem is not null and v_rem !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail do remetente inválido.' using errcode = '22023';
  end if;
  if v_resp is not null and v_resp !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail de resposta inválido.' using errcode = '22023';
  end if;
  if v_site is not null and v_site !~ '^https://[^\s/]+$' then
    raise exception 'Endereço do site inválido: use https:// e só o domínio.' using errcode = '22023';
  end if;
  if coalesce(p ->> 'envio_inicio', '') !~ '^\d{1,2}$' or coalesce(p ->> 'envio_fim', '') !~ '^\d{1,2}$'
     or coalesce(p ->> 'limite_diario', '') !~ '^\d{1,4}$' then
    raise exception 'Informe horário e limite diário.' using errcode = '22023';
  end if;
  v_ini := (p ->> 'envio_inicio')::int; v_fim := (p ->> 'envio_fim')::int; v_lim := (p ->> 'limite_diario')::int;
  if v_ini > 23 or v_fim > 24 or v_ini >= v_fim then raise exception 'Horário inválido.' using errcode = '22023'; end if;
  if v_lim < 1 or v_lim > 5000 then raise exception 'Limite diário entre 1 e 5.000.' using errcode = '22023'; end if;
  if v_modo = 'envio' and (v_rem is null or v_site is null) then
    raise exception 'Para enviar de verdade, configure o remetente e o endereço do site.' using errcode = '22023';
  end if;

  -- Ligar o envio real pede uma segunda confirmação, conferida também aqui.
  if v_modo = 'envio' and cfg.modo <> 'envio' and coalesce(p ->> 'confirmacao', '') <> 'ENVIAR' then
    raise exception 'Para ligar o envio real, confirme digitando ENVIAR.' using errcode = '22023';
  end if;
  if p ? 'limite_cliente_dias' then
    if coalesce(p ->> 'limite_cliente_dias', '') <> '' and (p ->> 'limite_cliente_dias' !~ '^\d{1,3}$' or (p ->> 'limite_cliente_dias')::int not between 1 and 365) then
      raise exception 'O limite por cliente vai de 1 a 365 dias (vazio = sem limite).' using errcode = '22023';
    end if;
    update public.sc_config set limite_cliente_dias = nullif(p ->> 'limite_cliente_dias', '')::int where id = 'default';
  end if;

  update public.sc_config
     set modo = v_modo,
         remetente_email = v_rem,
         remetente_nome = coalesce(left(public.sc_texto(p ->> 'remetente_nome'), 80), 'Uchôa Empreendimentos'),
         responder_para = v_resp,
         site_url = v_site,
         envio_inicio = v_ini, envio_fim = v_fim, limite_diario = v_lim,
         modo_alterado_em = case when cfg.modo <> v_modo then now() else modo_alterado_em end,
         modo_alterado_por = case when cfg.modo <> v_modo then auth.uid() else modo_alterado_por end,
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

commit;

notify pgrst, 'reload schema';
