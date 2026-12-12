-- =============================================================================
-- Reajuste INCC-DI automático — etapa 3: rotina das 08h, WhatsApp e lembretes
-- -----------------------------------------------------------------------------
-- 1. reajuste_avisos: histórico de cada aviso mandado (sugestão, lembrete,
--    índice ausente), por aprovador.
-- 2. reajuste_avisar(id, tipo): manda o aviso aos aprovadores ativos da
--    sugestão (teste vai só aos de teste): notificação no Orbit + WhatsApp
--    (fila whatsapp_outbox, tipo 'reajuste'; a send-whatsapp põe o link da
--    página /reajuste/<id> no fim).
-- 3. reajuste_avisar_indice_ausente(mes): aviso de que a sugestão foi adiada.
-- 4. reajuste_rotina_diaria(): todo dia às 08h (Brasília):
--      - sem sugestão no mês: com o índice publicado, cria a sugestão e avisa;
--        sem índice, avisa uma vez que adiou (tenta de novo no dia seguinte);
--      - sugestão aberta: lembrete diário enquanto houver tabela pendente.
--    Só sugestões reais e a partir de janeiro/2027; as de teste são avisadas
--    à mão (reajuste_avisar).
--
-- Reverter: cron.unschedule('reajuste-incc-rotina'); drop das funções
-- reajuste_rotina_diaria, reajuste_avisar, reajuste_avisar_indice_ausente,
-- reajuste_aviso_enviar, reajuste_whatsapp, reajuste_pct_br e da tabela reajuste_avisos; recriar o check de kind
-- da whatsapp_outbox sem 'reajuste'.
-- =============================================================================

-- ── 1. Histórico ────────────────────────────────────────────────────────────

create table if not exists public.reajuste_avisos (
  id              uuid primary key default gen_random_uuid(),
  solicitacao_id  uuid references public.reajuste_solicitacoes(id) on delete cascade,
  mes             date not null,
  tipo            text not null check (tipo in ('sugestao', 'lembrete', 'indice_ausente')),
  user_id         uuid not null,
  enviado_em      timestamptz not null default now()
);
create index if not exists reajuste_avisos_mes_idx on public.reajuste_avisos (mes, tipo);
alter table public.reajuste_avisos enable row level security;
revoke all on public.reajuste_avisos from anon, authenticated;

alter table public.whatsapp_outbox drop constraint if exists whatsapp_outbox_kind_check;
alter table public.whatsapp_outbox add constraint whatsapp_outbox_kind_check
  check (kind in ('text', 'proposta_aprovacao', 'proposta_contra', 'gam_corretor', 'gam_equipe', 'reajuste'));

-- ── 2. Envio para um aprovador ──────────────────────────────────────────────

/**
 * Põe o WhatsApp do reajuste na fila e chama a send-whatsapp. Mesma mecânica
 * da gam_whatsapp original (que hoje está desligada para o Programa de
 * Parceiros). Nunca derruba quem chamou.
 */
create or replace function public.reajuste_whatsapp(p_ref uuid, p_user uuid, p_phone text, p_texto text)
returns void
language plpgsql
security definer
set search_path = public, net, extensions
as $$
declare
  v_config  public.whatsapp_config%rowtype;
  v_secrets public.whatsapp_dispatch_secrets%rowtype;
  v_id      uuid;
begin
  if p_phone is null or length(regexp_replace(p_phone, '\D', '', 'g')) < 10 then
    return;
  end if;
  begin
    select * into v_config from public.whatsapp_config where id = 'default';
    if not found or not v_config.enabled then
      return;
    end if;
    insert into public.whatsapp_outbox (kind, ref_id, user_id, phone, message)
    values ('reajuste', p_ref, p_user::text, btrim(p_phone), p_texto)
    returning id into v_id;

    select * into v_secrets from public.whatsapp_dispatch_secrets where id = 'default';
    if v_secrets.function_url is not null then
      perform net.http_post(
        url     := v_secrets.function_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || coalesce(v_secrets.dispatch_token, '')
        ),
        body    := jsonb_build_object('outbox_id', v_id)
      );
    end if;
  exception when others then
    null;
  end;
end;
$$;
revoke all on function public.reajuste_whatsapp(uuid, uuid, text, text) from public, anon, authenticated;

/** Notificação no Orbit + WhatsApp para um aprovador. Nunca derruba quem chamou. */
create or replace function public.reajuste_aviso_enviar(
  p_user uuid, p_solicitacao uuid, p_mes date, p_tipo text,
  p_titulo text, p_detalhe text, p_whatsapp text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fone text;
begin
  begin
    insert into public.notifications (id, user_id, actor_id, type, status, message, details, target_id)
    values (gen_random_uuid()::text, p_user::text, null, 'reajuste_incc', 'unread', p_titulo, p_detalhe, p_solicitacao::text);
  exception when others then
    null;
  end;

  select phone into v_fone from public.users_profile where id = p_user;
  perform public.reajuste_whatsapp(p_solicitacao, p_user, v_fone, p_whatsapp);

  insert into public.reajuste_avisos (solicitacao_id, mes, tipo, user_id)
  values (p_solicitacao, p_mes, p_tipo, p_user);
end;
$$;
revoke all on function public.reajuste_aviso_enviar(uuid, uuid, date, text, text, text, text) from public, anon, authenticated;

/** "0,19%" */
create or replace function public.reajuste_pct_br(p numeric)
returns text
language sql
immutable
as $$
  select replace(case when p = round(p, 2) then to_char(p, 'FM9990.00')
                      else trim_scale(p)::text end, '.', ',') || '%';
$$;

-- ── 3. Aviso da sugestão (nova ou lembrete) ─────────────────────────────────

create or replace function public.reajuste_avisar(p_id uuid, p_tipo text default 'sugestao')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.reajuste_solicitacoes;
  a        record;
  v_pend   integer;
  v_total  integer;
  v_mes    text;
  v_ind    text;
  v_teste  text;
  v_tab    text;
  v_wa     text;
  v_tit    text;
  v_det    text;
  v_n      integer := 0;
begin
  if p_tipo not in ('sugestao', 'lembrete') then
    raise exception 'Tipo de aviso inválido: %', p_tipo;
  end if;
  select * into s from public.reajuste_solicitacoes where id = p_id;
  if not found or s.status <> 'aberta' then
    return 0;
  end if;

  select count(*) filter (where status = 'pendente'), count(*)
    into v_pend, v_total
    from public.reajuste_itens where solicitacao_id = s.id;
  if v_pend = 0 then
    return 0;
  end if;

  v_mes   := public.reajuste_mes_br(s.mes);
  v_ind   := public.reajuste_mes_br(s.indice_competencia);
  v_teste := case when s.teste then '🧪 *TESTE* — nenhum preço será alterado.' || E'\n\n' else '' end;
  v_tab   := v_pend || case when v_pend = 1 then ' tabela de vendas' else ' tabelas de vendas' end;

  if p_tipo = 'sugestao' then
    v_wa := format(
      '%s📈 *Reajuste INCC-DI — %s*%sO INCC-DI de %s foi de *%s*. %s %s sua decisão.%sConfira a simulação e confirme as tabelas que devem ser reajustadas:',
      v_teste, v_mes, E'\n\n', v_ind, public.reajuste_pct_br(s.percentual), v_tab,
      case when v_pend = 1 then 'aguarda' else 'aguardam' end, E'\n\n');
    v_tit := format('Reajuste INCC-DI: %s aguardando decisão', v_tab);
  else
    v_wa := format(
      '%s⏰ *Lembrete: reajuste INCC-DI — %s*%s%s ainda %s sua decisão (INCC-DI de %s: *%s*).%sO que não for decidido até o fim do mês fica sem reajuste e não acumula para o mês seguinte.%sConfira:',
      v_teste, v_mes, E'\n\n', v_tab, case when v_pend = 1 then 'aguarda' else 'aguardam' end,
      v_ind, public.reajuste_pct_br(s.percentual), E'\n\n', E'\n\n');
    v_tit := format('Lembrete do reajuste INCC-DI: %s aguardando decisão', v_tab);
  end if;
  v_det := format('%s · INCC-DI de %s: %s%s', v_mes, v_ind, public.reajuste_pct_br(s.percentual),
                  case when s.teste then ' · teste' else '' end);

  for a in
    select user_id from public.reajuste_aprovadores where ativo and teste = s.teste
  loop
    perform public.reajuste_aviso_enviar(a.user_id, s.id, s.mes, p_tipo, v_tit, v_det, v_wa);
    v_n := v_n + 1;
  end loop;

  update public.reajuste_solicitacoes set ultimo_aviso_em = now() where id = s.id;
  return v_n;
end;
$$;
revoke all on function public.reajuste_avisar(uuid, text) from public, anon, authenticated;

-- ── 4. Índice ainda não publicado ───────────────────────────────────────────

create or replace function public.reajuste_avisar_indice_ausente(p_mes date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  a      record;
  v_mes  text := public.reajuste_mes_br(p_mes);
  v_ind  text := public.reajuste_mes_br((p_mes - interval '2 months')::date);
  v_n    integer := 0;
begin
  for a in
    select user_id from public.reajuste_aprovadores where ativo and not teste
  loop
    perform public.reajuste_aviso_enviar(a.user_id, null, p_mes, 'indice_ausente',
      format('Reajuste INCC-DI: sugestão de %s adiada', v_mes),
      format('O INCC-DI de %s ainda não foi publicado.', v_ind),
      format('⚠️ *Reajuste INCC-DI — %s*%sO INCC-DI de %s ainda não foi publicado pelo Banco Central. A sugestão de reajuste foi adiada e chega assim que o índice sair.',
             v_mes, E'\n\n', v_ind));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.reajuste_avisar_indice_ausente(date) from public, anon, authenticated;

-- ── 5. Rotina diária ────────────────────────────────────────────────────────

create or replace function public.reajuste_rotina_diaria()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_mes   date := date_trunc('month', v_hoje)::date;
  s       public.reajuste_solicitacoes;
  v_id    uuid;
begin
  -- A automação começa em janeiro/2027; dezembro/2026 segue o reajuste manual.
  if v_mes < date '2027-01-01' then
    return 'antes do início';
  end if;

  select * into s from public.reajuste_solicitacoes where mes = v_mes and not teste;

  if not found then
    if exists (select 1 from public.reajuste_indice_do_mes(v_mes)) then
      v_id := public.reajuste_criar_solicitacao(v_mes, false);
      perform public.reajuste_avisar(v_id, 'sugestao');
      return 'sugestão criada';
    end if;
    -- Sem índice: avisa uma vez no mês e tenta de novo amanhã.
    if not exists (select 1 from public.reajuste_avisos where mes = v_mes and tipo = 'indice_ausente') then
      perform public.reajuste_avisar_indice_ausente(v_mes);
    end if;
    return 'índice ausente';
  end if;

  if s.status = 'aberta'
     and coalesce((s.ultimo_aviso_em at time zone 'America/Sao_Paulo')::date, '-infinity'::date) < v_hoje then
    perform public.reajuste_avisar(s.id, 'lembrete');
    return 'lembrete';
  end if;
  return 'nada a fazer';
end;
$$;
revoke all on function public.reajuste_rotina_diaria() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('reajuste-incc-rotina');
exception when others then null;
end $$;
-- 08:00 em Brasília (11:00 UTC; o Brasil não tem horário de verão).
select cron.schedule('reajuste-incc-rotina', '0 11 * * *', $$ select public.reajuste_rotina_diaria(); $$);
