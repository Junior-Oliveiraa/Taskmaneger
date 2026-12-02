-- =============================================================================
-- Gamificação — resgate na sede, responsável, conversa e avisos
-- -----------------------------------------------------------------------------
-- O prêmio é sempre retirado na sede da construtora (fotos e eventos com o
-- corretor). Não há envio nem outros pontos de entrega.
--
-- 1. gam_config: responsável pelos resgates (usuário do Orbit), endereço e
--    horário da sede e prazo padrão para o prêmio ficar pronto.
-- 2. gam_premios: variação opcional (ex.: Tamanho: P, M, G).
-- 3. gam_resgates: variação, responsável, código de retirada (4 dígitos),
--    previsão, data combinada da retirada, novas situações 'pronto' e
--    'cancelado'. A leitura da conversa fica em gam_resgate_vistos.
--      pedido → aprovado (em separação) → pronto (aguardando retirada)
--             → confirmado (retirado na sede, com o código)
--      pedido → cancelado (pelo corretor, pontos voltam)
--      pedido | aprovado | pronto → recusado (pela equipe, pontos voltam)
--    'entregue' fica só para resgates antigos; a rotina diária confirma os que
--    passarem de 7 dias.
-- 4. gam_resgate_mensagens: conversa do resgate entre o corretor e a equipe,
--    com os eventos do andamento. O corretor só acessa por funções.
-- 5. Avisos: notificação no Orbit para o responsável (novo resgate, mensagem,
--    cancelamento) e WhatsApp para o corretor (andamento, mensagens da equipe,
--    pontos perto de expirar: 15, 7 e 1 dia). Fila whatsapp_outbox com os tipos
--    gam_corretor e gam_equipe (texto puro, enviado pela send-whatsapp).
--
-- Reverter: drop das funções novas, das tabelas gam_resgate_mensagens e
-- gam_resgate_vistos, dos gatilhos gam_resgate_* e das colunas novas; recriar gam_resgatar(uuid),
-- gam_resgate_atualizar(uuid, text, text) e gam_meus_resgates() anteriores;
-- recriar os checks de situação e de kind; cron.unschedule('gam-resgates-rotina').
-- =============================================================================

-- ── 1. Configuração ─────────────────────────────────────────────────────────

alter table public.gam_config
  add column if not exists resgate_responsavel_id uuid references auth.users(id) on delete set null,
  add column if not exists resgate_local text not null default 'Sede da Uchôa Empreendimentos',
  add column if not exists resgate_horario text,
  add column if not exists resgate_prazo_dias integer not null default 10;

alter table public.gam_config drop constraint if exists gam_config_resgate_prazo_check;
alter table public.gam_config add constraint gam_config_resgate_prazo_check
  check (resgate_prazo_dias between 1 and 90);

-- ── 2. Variação do prêmio ───────────────────────────────────────────────────

alter table public.gam_premios
  add column if not exists variacao_rotulo text,
  add column if not exists variacoes text[];

-- ── 3. Resgate ──────────────────────────────────────────────────────────────

alter table public.gam_resgates
  add column if not exists variacao          text,
  add column if not exists responsavel_id    uuid references auth.users(id) on delete set null,
  add column if not exists codigo_retirada   text,
  add column if not exists prazo_previsto    date,
  add column if not exists retirada_em       timestamptz,
  add column if not exists pronto_em         timestamptz,
  add column if not exists pronto_por        uuid,
  add column if not exists cancelado_em      timestamptz;

alter table public.gam_resgates drop constraint if exists gam_resgates_situacao_check;
alter table public.gam_resgates add constraint gam_resgates_situacao_check
  check (situacao in ('pedido', 'aprovado', 'pronto', 'entregue', 'confirmado', 'recusado', 'cancelado'));

create index if not exists gam_resgates_responsavel_idx on public.gam_resgates (responsavel_id);

-- Resgates abertos já existentes ganham código e previsão.
update public.gam_resgates
   set codigo_retirada = lpad((floor(random() * 10000))::int::text, 4, '0')
 where codigo_retirada is null;
update public.gam_resgates r
   set prazo_previsto = (r.pedido_em at time zone 'America/Sao_Paulo')::date + c.resgate_prazo_dias,
       responsavel_id = coalesce(r.responsavel_id, c.resgate_responsavel_id)
  from public.gam_config c
 where c.id = 'default' and r.prazo_previsto is null;

-- ── 4. Conversa ─────────────────────────────────────────────────────────────

create table if not exists public.gam_resgate_mensagens (
  id         uuid primary key default gen_random_uuid(),
  resgate_id uuid not null references public.gam_resgates(id) on delete cascade,
  autor      text not null check (autor in ('corretor', 'equipe', 'sistema')),
  autor_id   uuid,
  autor_nome text,
  texto      text not null check (length(btrim(texto)) between 1 and 2000),
  criado_em  timestamptz not null default now()
);

create index if not exists gam_resgate_mensagens_resgate_idx
  on public.gam_resgate_mensagens (resgate_id, criado_em);

alter table public.gam_resgate_mensagens enable row level security;
revoke all on public.gam_resgate_mensagens from anon;
grant select on public.gam_resgate_mensagens to authenticated;

-- Só a equipe lê direto; gravar é sempre pelas funções.
drop policy if exists equipe_ler on public.gam_resgate_mensagens;
create policy equipe_ler on public.gam_resgate_mensagens for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));

-- Até quando cada lado leu a conversa (fora de gam_resgates, para a leitura não
-- entrar na auditoria).
create table if not exists public.gam_resgate_vistos (
  resgate_id uuid not null references public.gam_resgates(id) on delete cascade,
  lado       text not null check (lado in ('corretor', 'equipe')),
  visto_em   timestamptz not null default now(),
  primary key (resgate_id, lado)
);
alter table public.gam_resgate_vistos enable row level security;
revoke all on public.gam_resgate_vistos from anon;
grant select on public.gam_resgate_vistos to authenticated;
drop policy if exists equipe_ler on public.gam_resgate_vistos;
create policy equipe_ler on public.gam_resgate_vistos for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));

create or replace function public.gam_resgate_marcar_visto(p_resgate uuid, p_lado text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.gam_resgate_vistos (resgate_id, lado, visto_em) values (p_resgate, p_lado, now())
  on conflict (resgate_id, lado) do update set visto_em = excluded.visto_em;
$$;
revoke all on function public.gam_resgate_marcar_visto(uuid, text) from public, anon, authenticated;

-- ── 5. Auxiliares ───────────────────────────────────────────────────────────

alter table public.whatsapp_outbox drop constraint if exists whatsapp_outbox_kind_check;
alter table public.whatsapp_outbox add constraint whatsapp_outbox_kind_check
  check (kind in ('text', 'proposta_aprovacao', 'proposta_contra', 'gam_corretor', 'gam_equipe'));

/** Põe uma mensagem na fila do WhatsApp e chama o envio. Nunca derruba quem chamou. */
create or replace function public.gam_whatsapp(p_kind text, p_ref uuid, p_user text, p_phone text, p_texto text)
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
    values (p_kind, p_ref, p_user, btrim(p_phone), p_texto)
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
revoke all on function public.gam_whatsapp(text, uuid, text, text, text) from public, anon, authenticated;

/** Notificação no Orbit (caixa de entrada) para um usuário da equipe. */
create or replace function public.gam_notificar_usuario(p_user uuid, p_resgate uuid, p_msg text, p_detalhe text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null then
    return;
  end if;
  insert into public.notifications (id, user_id, actor_id, type, status, message, details, target_id)
  values (gen_random_uuid()::text, p_user::text, null, 'gam_resgate', 'unread', p_msg, p_detalhe, p_resgate::text);
exception when others then
  null;
end;
$$;
revoke all on function public.gam_notificar_usuario(uuid, uuid, text, text) from public, anon, authenticated;

create or replace function public.gam_resgate_evento(p_resgate uuid, p_texto text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.gam_resgate_mensagens (resgate_id, autor, texto) values (p_resgate, 'sistema', p_texto);
$$;
revoke all on function public.gam_resgate_evento(uuid, text) from public, anon, authenticated;

create or replace function public.gam_data_br(p date)
returns text language sql immutable as $$ select to_char(p, 'DD/MM/YYYY') $$;

create or replace function public.gam_data_hora_br(p timestamptz)
returns text language sql stable as $$
  select to_char(p at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24"h"MI')
$$;

/** Devolve os pontos de um resgate (recusa ou cancelamento) e repõe o estoque. */
create or replace function public.gam_resgate_devolver(r public.gam_resgates, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
begin
  for l in
    select periodo_id, imobiliaria_id, -pontos_troca as pontos
      from public.gam_lancamentos
     where resgate_id = r.id and origem = 'resgate'
  loop
    insert into public.gam_lancamentos
      (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id)
    values
      (r.participante_id, l.imobiliaria_id, l.periodo_id, 'devolucao_resgate', l.pontos, p_motivo, r.id);
  end loop;
  if r.pontos > 0 then
    update public.gam_premios set estoque = estoque + 1 where id = r.premio_id and estoque is not null;
  end if;
end;
$$;
revoke all on function public.gam_resgate_devolver(public.gam_resgates, text) from public, anon, authenticated;

-- ── 6. Gatilhos do resgate ──────────────────────────────────────────────────

/** Antes de gravar: responsável, código de retirada e previsão. */
create or replace function public.gam_resgate_preparar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.gam_config;
begin
  select * into c from public.gam_config where id = 'default';
  new.responsavel_id  := coalesce(new.responsavel_id, c.resgate_responsavel_id);
  new.codigo_retirada := lpad((floor(random() * 10000))::int::text, 4, '0');
  new.prazo_previsto  := coalesce(new.prazo_previsto, public.gam_hoje() + coalesce(c.resgate_prazo_dias, 10));
  return new;
end;
$$;

drop trigger if exists gam_resgate_preparar on public.gam_resgates;
create trigger gam_resgate_preparar
  before insert on public.gam_resgates
  for each row execute function public.gam_resgate_preparar();

/** Depois de gravar ou mudar de situação: evento na conversa e avisos. */
create or replace function public.gam_resgate_avisar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c        public.gam_config;
  v_nome   text;
  v_fone   text;
  v_premio text := new.premio_nome || coalesce(' (' || new.variacao || ')', '');
  v_local  text;
  v_resp_fone text;
begin
  select * into c from public.gam_config where id = 'default';
  select nome, telefone into v_nome, v_fone from public.gam_participantes where id = new.participante_id;
  v_local := c.resgate_local || coalesce(' · ' || nullif(btrim(c.resgate_horario), ''), '');

  if tg_op = 'INSERT' then
    perform public.gam_resgate_evento(new.id, format(
      'Pedido recebido. Previsão para o prêmio ficar pronto: %s. A retirada é feita na %s.',
      public.gam_data_br(new.prazo_previsto), v_local));
    perform public.gam_notificar_usuario(new.responsavel_id, new.id,
      format('Novo resgate: %s', v_premio),
      format('%s · %s', coalesce(v_nome, 'Corretor'),
             case when new.pontos > 0 then replace(to_char(new.pontos, 'FM999,999,999'), ',', '.') || ' pontos' else 'prêmio de campanha' end));
    select phone into v_resp_fone from public.users_profile where id = new.responsavel_id;
    perform public.gam_whatsapp('gam_equipe', new.id, new.responsavel_id::text, v_resp_fone, format(
      '🎁 *Programa de Parceiros — novo resgate*%s%s pediu *%s*. Previsão combinada: %s.',
      E'\n\n', coalesce(v_nome, 'Um corretor'), v_premio, public.gam_data_br(new.prazo_previsto)));
    return new;
  end if;

  -- Mudou a data prevista ou a retirada combinada, sem mudar a situação.
  if new.situacao = old.situacao then
    if new.prazo_previsto is distinct from old.prazo_previsto and new.situacao in ('pedido', 'aprovado') then
      perform public.gam_resgate_evento(new.id, format('Nova previsão para o prêmio ficar pronto: %s.', public.gam_data_br(new.prazo_previsto)));
      perform public.gam_whatsapp('gam_corretor', new.id, null, v_fone, format(
        'Programa de Parceiros Uchôa: a previsão do seu prêmio *%s* mudou para %s.', v_premio, public.gam_data_br(new.prazo_previsto)));
    end if;
    if new.retirada_em is distinct from old.retirada_em and new.retirada_em is not null and new.situacao = 'pronto' then
      perform public.gam_resgate_evento(new.id, format('Retirada combinada para %s, na %s.', public.gam_data_hora_br(new.retirada_em), v_local));
      perform public.gam_whatsapp('gam_corretor', new.id, null, v_fone, format(
        'Programa de Parceiros Uchôa: retirada do prêmio *%s* combinada para %s, na %s. Leve o código %s.',
        v_premio, public.gam_data_hora_br(new.retirada_em), v_local, new.codigo_retirada));
    end if;
    return new;
  end if;

  if new.situacao = 'aprovado' then
    perform public.gam_resgate_evento(new.id, format('Pedido aprovado. Estamos separando o prêmio; previsão: %s.', public.gam_data_br(new.prazo_previsto)));
    perform public.gam_whatsapp('gam_corretor', new.id, null, v_fone, format(
      'Programa de Parceiros Uchôa: seu resgate de *%s* foi aprovado! Estamos separando o prêmio. Previsão: %s.',
      v_premio, public.gam_data_br(new.prazo_previsto)));

  elsif new.situacao = 'pronto' then
    perform public.gam_resgate_evento(new.id, format('Prêmio pronto para retirada na %s%s. Código de retirada: %s.',
      v_local,
      coalesce(', em ' || public.gam_data_hora_br(new.retirada_em), ''),
      new.codigo_retirada));
    perform public.gam_whatsapp('gam_corretor', new.id, null, v_fone, format(
      'Programa de Parceiros Uchôa: seu prêmio *%s* está pronto! Retire na %s%s. Mostre o código *%s* na retirada.',
      v_premio, v_local, coalesce(', em ' || public.gam_data_hora_br(new.retirada_em), ''), new.codigo_retirada));

  elsif new.situacao = 'confirmado' then
    perform public.gam_resgate_evento(new.id,
      case when old.situacao = 'entregue' then 'Recebimento confirmado.' else 'Prêmio retirado na sede. Parabéns!' end);

  elsif new.situacao = 'recusado' then
    perform public.gam_resgate_evento(new.id, format('Resgate recusado: %s. %s', new.motivo_recusa,
      case when new.pontos > 0 then 'Os pontos voltaram para o seu saldo.' else '' end));
    perform public.gam_whatsapp('gam_corretor', new.id, null, v_fone, format(
      'Programa de Parceiros Uchôa: o resgate de *%s* foi recusado. Motivo: %s.%s',
      v_premio, new.motivo_recusa, case when new.pontos > 0 then ' Os pontos voltaram para o seu saldo.' else '' end));

  elsif new.situacao = 'cancelado' then
    perform public.gam_resgate_evento(new.id, 'Pedido cancelado pelo corretor. Os pontos voltaram para o saldo.');
    perform public.gam_notificar_usuario(new.responsavel_id, new.id,
      format('Resgate cancelado: %s', v_premio), coalesce(v_nome, 'Corretor') || ' cancelou o pedido.');
  end if;

  return new;
end;
$$;

drop trigger if exists gam_resgate_avisar on public.gam_resgates;
create trigger gam_resgate_avisar
  after insert or update of situacao, prazo_previsto, retirada_em on public.gam_resgates
  for each row execute function public.gam_resgate_avisar();

-- ── 7. Corretor: loja, resgatar, cancelar, acompanhar ───────────────────────

drop function if exists public.gam_loja();
create function public.gam_loja()
returns table(id uuid, nome text, descricao text, foto_url text, pontos integer, estoque integer, variacao_rotulo text, variacoes text[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.gam_meu_participante() is null and not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    select p.id, p.nome, p.descricao, p.foto_url, p.pontos, p.estoque, p.variacao_rotulo,
           case when coalesce(array_length(p.variacoes, 1), 0) > 0 then p.variacoes end
      from public.gam_premios p
     where p.ativo and p.forma in ('troca', 'ambos') and p.pontos is not null
     order by p.ordem, p.pontos, p.nome;
end;
$$;
grant execute on function public.gam_loja() to authenticated;

/** Onde e quando retirar, para a loja e o acompanhamento do corretor. */
create or replace function public.gam_resgate_info()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.gam_config;
begin
  if public.gam_meu_participante() is null and not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  select * into c from public.gam_config where id = 'default';
  return jsonb_build_object(
    'local', c.resgate_local,
    'horario', c.resgate_horario,
    'prazo_dias', c.resgate_prazo_dias,
    'responsavel', (select coalesce(nullif(btrim(name), ''), email) from public.users_profile where id = c.resgate_responsavel_id)
  );
end;
$$;
grant execute on function public.gam_resgate_info() to authenticated;

drop function if exists public.gam_resgatar(uuid);
create function public.gam_resgatar(p_premio uuid, p_variacao text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_part     uuid := public.gam_meu_participante();
  pr         public.gam_premios;
  v_hoje     date := public.gam_hoje();
  v_total    bigint;
  v_resgate  uuid;
  v_falta    integer;
  v_tira     integer;
  v_imob     uuid;
  v_var      text := nullif(btrim(p_variacao), '');
  s          record;
begin
  if v_part is null then
    raise exception 'Seu acesso ao Programa de Parceiros não está ativo.' using errcode = '42501';
  end if;

  -- Um resgate por vez para o mesmo corretor.
  perform pg_advisory_xact_lock(hashtextextended('gam_resgate:' || v_part::text, 0));

  select * into pr from public.gam_premios where id = p_premio for update;
  if not found or not pr.ativo or pr.forma = 'campanha' or pr.pontos is null then
    raise exception 'Este prêmio não está disponível para troca.' using errcode = '22023';
  end if;
  if pr.estoque is not null and pr.estoque <= 0 then
    raise exception 'Este prêmio está sem estoque.' using errcode = '22023';
  end if;
  if coalesce(array_length(pr.variacoes, 1), 0) > 0 then
    if v_var is null or not (v_var = any (pr.variacoes)) then
      raise exception 'Escolha %.', lower(coalesce(nullif(btrim(pr.variacao_rotulo), ''), 'a opção do prêmio')) using errcode = '22023';
    end if;
  else
    v_var := null;
  end if;

  select coalesce(sum(t.troca), 0) into v_total
    from public.gam_saldos_troca(v_part) t
   where t.troca > 0 and t.inicio <= v_hoje and t.prazo >= v_hoje;
  if v_total < pr.pontos then
    raise exception 'Saldo de troca insuficiente: você tem % pontos e o prêmio custa %.', v_total, pr.pontos
      using errcode = '22023';
  end if;

  insert into public.gam_resgates (participante_id, premio_id, premio_nome, pontos, variacao)
  values (v_part, pr.id, pr.nome, pr.pontos, v_var)
  returning id into v_resgate;

  select imobiliaria_id into v_imob from public.gam_vinculos where participante_id = v_part and fim is null;

  -- Debita dos períodos abertos, do prazo mais próximo para o mais distante.
  v_falta := pr.pontos;
  for s in
    select t.periodo_id, t.troca
      from public.gam_saldos_troca(v_part) t
     where t.troca > 0 and t.inicio <= v_hoje and t.prazo >= v_hoje
     order by t.prazo, t.inicio
  loop
    exit when v_falta = 0;
    v_tira := least(v_falta, s.troca)::integer;
    insert into public.gam_lancamentos
      (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id)
    values
      (v_part, v_imob, s.periodo_id, 'resgate', -v_tira, pr.nome, v_resgate);
    v_falta := v_falta - v_tira;
  end loop;

  if pr.estoque is not null then
    update public.gam_premios set estoque = estoque - 1 where id = pr.id;
  end if;
  return v_resgate;
end;
$$;
grant execute on function public.gam_resgatar(uuid, text) to authenticated;

/** O corretor desiste de um pedido que a equipe ainda não aprovou. */
create or replace function public.gam_cancelar_resgate(p_resgate uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.gam_resgates;
begin
  select * into r from public.gam_resgates
   where id = p_resgate and participante_id = public.gam_meu_participante()
   for update;
  if not found then
    raise exception 'Resgate não encontrado.' using errcode = 'P0002';
  end if;
  if r.situacao <> 'pedido' or r.pontos = 0 then
    raise exception 'Só dá para cancelar um pedido de troca que ainda não foi aprovado. Fale com a Uchôa pela conversa do resgate.' using errcode = '22023';
  end if;
  update public.gam_resgates set situacao = 'cancelado', cancelado_em = now() where id = r.id;
  perform public.gam_resgate_devolver(r, 'Resgate cancelado pelo corretor');
end;
$$;
grant execute on function public.gam_cancelar_resgate(uuid) to authenticated;

drop function if exists public.gam_meus_resgates();
create function public.gam_meus_resgates()
returns table(
  id uuid, premio_nome text, foto_url text, pontos integer, situacao text, motivo_recusa text, variacao text,
  pedido_em timestamptz, aprovado_em timestamptz, pronto_em timestamptz, entregue_em timestamptz,
  confirmado_em timestamptz, recusado_em timestamptz, cancelado_em timestamptz,
  prazo_previsto date, retirada_em timestamptz, codigo_retirada text, responsavel text, nao_lidas integer
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.premio_nome, p.foto_url, r.pontos, r.situacao, r.motivo_recusa, r.variacao,
         r.pedido_em, r.aprovado_em, r.pronto_em, r.entregue_em, r.confirmado_em, r.recusado_em, r.cancelado_em,
         r.prazo_previsto, r.retirada_em,
         -- O código só aparece enquanto o prêmio não foi retirado.
         case when r.situacao in ('pedido', 'aprovado', 'pronto') then r.codigo_retirada end,
         (select coalesce(nullif(btrim(u.name), ''), u.email) from public.users_profile u where u.id = r.responsavel_id),
         (select count(*)::int from public.gam_resgate_mensagens m
           where m.resgate_id = r.id and m.autor = 'equipe'
             and m.criado_em > coalesce((select v.visto_em from public.gam_resgate_vistos v
                                          where v.resgate_id = r.id and v.lado = 'corretor'), '-infinity'::timestamptz))
    from public.gam_resgates r
    join public.gam_premios p on p.id = r.premio_id
   where r.participante_id = public.gam_meu_participante()
   order by r.pedido_em desc;
$$;
grant execute on function public.gam_meus_resgates() to authenticated;

-- ── 8. Conversa (corretor e equipe) ─────────────────────────────────────────

/** Quem está chamando em relação ao resgate: 'corretor', 'equipe' ou erro. */
create or replace function public.gam_resgate_papel(p_resgate uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.gam_resgates where id = p_resgate and participante_id = public.gam_meu_participante()) then
    return 'corretor';
  end if;
  if public.pode('gamificacao', 'ver') and exists (select 1 from public.gam_resgates where id = p_resgate) then
    return 'equipe';
  end if;
  raise exception 'Resgate não encontrado.' using errcode = 'P0002';
end;
$$;
revoke all on function public.gam_resgate_papel(uuid) from public, anon;

create or replace function public.gam_resgate_conversa(p_resgate uuid)
returns table(id uuid, autor text, autor_nome text, texto text, criado_em timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_papel text := public.gam_resgate_papel(p_resgate);
begin
  perform public.gam_resgate_marcar_visto(p_resgate, v_papel);
  return query
    select m.id, m.autor,
           -- O corretor vê o primeiro nome de quem respondeu pela Uchôa.
           case when v_papel = 'corretor' and m.autor = 'equipe'
                then split_part(coalesce(m.autor_nome, 'Uchôa'), ' ', 1) || ' (Uchôa)'
                else m.autor_nome end,
           m.texto, m.criado_em
      from public.gam_resgate_mensagens m
     where m.resgate_id = p_resgate
     order by m.criado_em;
end;
$$;
grant execute on function public.gam_resgate_conversa(uuid) to authenticated;

create or replace function public.gam_resgate_enviar(p_resgate uuid, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_papel text := public.gam_resgate_papel(p_resgate);
  v_texto text := btrim(coalesce(p_texto, ''));
  r       public.gam_resgates;
  v_nome  text;
  v_fone  text;
begin
  if length(v_texto) = 0 or length(v_texto) > 2000 then
    raise exception 'Escreva uma mensagem de até 2.000 caracteres.' using errcode = '22023';
  end if;
  if v_papel = 'equipe' and not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão para responder resgates.' using errcode = '42501';
  end if;
  select * into r from public.gam_resgates where id = p_resgate;

  if v_papel = 'corretor' then
    select nome into v_nome from public.gam_participantes where id = r.participante_id;
    insert into public.gam_resgate_mensagens (resgate_id, autor, autor_nome, texto)
    values (p_resgate, 'corretor', v_nome, v_texto);
    perform public.gam_resgate_marcar_visto(p_resgate, 'corretor');
    perform public.gam_notificar_usuario(r.responsavel_id, r.id,
      format('Mensagem no resgate: %s', r.premio_nome),
      format('%s: %s', coalesce(v_nome, 'Corretor'), left(v_texto, 180)));
  else
    select coalesce(nullif(btrim(name), ''), email) into v_nome from public.users_profile where id = auth.uid();
    insert into public.gam_resgate_mensagens (resgate_id, autor, autor_id, autor_nome, texto)
    values (p_resgate, 'equipe', auth.uid(), v_nome, v_texto);
    perform public.gam_resgate_marcar_visto(p_resgate, 'equipe');
    select telefone into v_fone from public.gam_participantes where id = r.participante_id;
    perform public.gam_whatsapp('gam_corretor', r.id, null, v_fone, format(
      'Programa de Parceiros Uchôa: nova mensagem sobre o seu resgate de *%s*:%s"%s"',
      r.premio_nome, E'\n\n', left(v_texto, 500)));
  end if;
end;
$$;
grant execute on function public.gam_resgate_enviar(uuid, text) to authenticated;

-- ── 9. Equipe: andamento do resgate ─────────────────────────────────────────

drop function if exists public.gam_resgate_atualizar(uuid, text, text);
create function public.gam_resgate_atualizar(
  p_resgate uuid, p_acao text, p_motivo text default null,
  p_codigo text default null, p_prazo date default null, p_quando timestamptz default null,
  p_responsavel uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.gam_resgates;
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
    update public.gam_resgates
       set situacao = 'aprovado', aprovado_em = now(), aprovado_por = auth.uid(),
           prazo_previsto = coalesce(p_prazo, prazo_previsto)
     where id = r.id;

  elsif p_acao = 'pronto' then
    if r.situacao <> 'aprovado' then
      raise exception 'Aprove o resgate antes de marcar como pronto.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set situacao = 'pronto', pronto_em = now(), pronto_por = auth.uid(), retirada_em = p_quando
     where id = r.id;

  elsif p_acao = 'retirar' then
    if r.situacao not in ('aprovado', 'pronto') then
      raise exception 'Só um resgate aprovado ou pronto pode ser retirado.' using errcode = '22023';
    end if;
    if coalesce(btrim(p_codigo), '') <> r.codigo_retirada then
      raise exception 'Código de retirada não confere. Peça ao corretor o código que aparece na área dele.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set situacao = 'confirmado', entregue_em = now(), entregue_por = auth.uid(), confirmado_em = now(),
           pronto_em = coalesce(pronto_em, now())
     where id = r.id;

  elsif p_acao = 'prazo' then
    if r.situacao not in ('pedido', 'aprovado', 'pronto') then
      raise exception 'Este resgate já foi encerrado.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set prazo_previsto = coalesce(p_prazo, prazo_previsto),
           retirada_em = case when r.situacao = 'pronto' then coalesce(p_quando, retirada_em) else retirada_em end
     where id = r.id;

  elsif p_acao = 'recusar' then
    if r.situacao not in ('pedido', 'aprovado', 'pronto') then
      raise exception 'Resgate já retirado, cancelado ou recusado não pode ser recusado.' using errcode = '22023';
    end if;
    if coalesce(btrim(p_motivo), '') = '' then
      raise exception 'Informe o motivo da recusa.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set situacao = 'recusado', motivo_recusa = btrim(p_motivo), recusado_em = now(), recusado_por = auth.uid()
     where id = r.id;
    perform public.gam_resgate_devolver(r, btrim(p_motivo));

  elsif p_acao = 'responsavel' then
    update public.gam_resgates set responsavel_id = p_responsavel where id = r.id;
    if p_responsavel is distinct from auth.uid() then
      perform public.gam_notificar_usuario(p_responsavel, r.id,
        format('Resgate passado para você: %s', r.premio_nome), null);
    end if;

  else
    raise exception 'Ação desconhecida: %', p_acao using errcode = '22023';
  end if;
end;
$$;
grant execute on function public.gam_resgate_atualizar(uuid, text, text, text, date, timestamptz, uuid) to authenticated;

-- Painel: resgates prontos contam como em andamento.
do $$
declare
  v_def text := pg_get_functiondef('public.gam_painel()'::regprocedure);
begin
  if position($q$situacao in ('pedido', 'aprovado'))$q$ in v_def) > 0 then
    execute replace(v_def, $q$situacao in ('pedido', 'aprovado'))$q$, $q$situacao in ('pedido', 'aprovado', 'pronto'))$q$);
  end if;
end $$;

-- ── 10. Rotina diária: avisos de prazo e confirmação automática ─────────────

create or replace function public.gam_resgates_rotina()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := public.gam_hoje();
  s      record;
begin
  -- Resgates antigos marcados como entregues: confirmados depois de 7 dias.
  update public.gam_resgates
     set situacao = 'confirmado', confirmado_em = now()
   where situacao = 'entregue' and entregue_em < now() - interval '7 days';

  -- Pontos de troca perto de expirar: aviso com 15, 7 e 1 dia.
  for s in
    select p.id, p.telefone, t.prazo, sum(t.troca)::bigint as pontos
      from public.gam_participantes p
      cross join lateral public.gam_saldos_troca(p.id) t
     where p.situacao = 'ativo' and p.no_cv and p.auth_user_id is not null
       and t.troca > 0 and t.inicio <= v_hoje and (t.prazo - v_hoje) in (15, 7, 1)
     group by p.id, p.telefone, t.prazo
  loop
    perform public.gam_whatsapp('gam_corretor', null, null, s.telefone, format(
      'Programa de Parceiros Uchôa: você tem *%s pontos* para trocar até %s (%s). Depois disso eles expiram. Escolha seu prêmio na loja!',
      replace(to_char(s.pontos, 'FM999,999,999'), ',', '.'), public.gam_data_br(s.prazo),
      case s.prazo - v_hoje when 1 then 'amanhã' else 'faltam ' || (s.prazo - v_hoje) || ' dias' end));
  end loop;
end;
$$;
revoke all on function public.gam_resgates_rotina() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('gam-resgates-rotina');
exception when others then null;
end $$;
-- 09:00 em Brasília.
select cron.schedule('gam-resgates-rotina', '0 12 * * *', $$ select public.gam_resgates_rotina(); $$);
