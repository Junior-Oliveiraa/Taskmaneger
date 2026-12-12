-- =============================================================================
-- Reajuste INCC-DI automático — agenda dos avisos e busca do índice no dia 8
-- -----------------------------------------------------------------------------
-- 1. Avisos por 7 dias: a sugestão (dia 1º) e um lembrete por dia enquanto
--    houver tabela pendente, até o 7º dia. O último aviso pergunta se o
--    aprovador quer ser lembrado de novo e em que dia (até o último dia do
--    mês); sem resposta, não há mais avisos e o que ficou pendente expira na
--    virada do mês.
-- 2. Adiar: em qualquer aviso o aprovador pode escolher, na página, o dia do
--    próximo aviso (de amanhã até o último dia do mês). Os lembretes param até
--    lá. reajuste_adiar(id, data).
-- 3. Índice: a busca no Banco Central começa no dia 8 de cada mês (o INCC-DI do
--    mês anterior) e se repete de hora em hora só até conseguir. Nos dias 1 a 7
--    ela só roda se ainda faltar o índice da sugestão do mês.
-- 4. Virada do mês: a sugestão do mês anterior que ainda estiver aberta é
--    encerrada e as tabelas pendentes expiram, mesmo se o índice novo atrasar.
--
-- A rotina das 08h continua diária, mas só age quando há aviso marcado para o
-- dia (ou sugestão a criar); nos outros dias termina sem fazer nada.
--
-- Reverter: drop de reajuste_adiar, reajuste_agenda_proximo; colunas avisar_em,
-- avisar_motivo, janela_fim, adiada_por e adiada_em; recriar
-- reajuste_rotina_diaria, reajuste_avisar e reajuste_detalhe como em
-- 20261212190000/20261212180000 e incc_rotina_consulta como em 20261212160000.
-- =============================================================================

alter table public.reajuste_solicitacoes
  add column if not exists avisar_em     date,
  add column if not exists avisar_motivo text check (avisar_motivo in ('lembrete', 'agendado')),
  add column if not exists janela_fim    date,
  add column if not exists adiada_por    uuid,
  add column if not exists adiada_em     timestamptz;

alter table public.reajuste_avisos drop constraint if exists reajuste_avisos_tipo_check;
alter table public.reajuste_avisos add constraint reajuste_avisos_tipo_check
  check (tipo in ('sugestao', 'lembrete', 'agendado', 'indice_ausente'));

/** Hoje em Brasília. */
create or replace function public.reajuste_hoje()
returns date
language sql
stable
as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

/** Último dia do mês da sugestão: limite para adiar e reagendar. */
create or replace function public.reajuste_ultimo_dia(p_mes date)
returns date
language sql
immutable
as $$ select (date_trunc('month', p_mes) + interval '1 month - 1 day')::date $$;

-- ── 1. Índice: a partir do dia 8, até conseguir ─────────────────────────────

create or replace function public.incc_rotina_consulta()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje  date := public.reajuste_hoje();
  v_mes   date := date_trunc('month', v_hoje)::date;
  v_alvo  date;
begin
  delete from public.incc_consultas where pedido_em < now() - interval '90 days';

  -- Do dia 8 em diante: o INCC-DI do mês anterior (usado na sugestão do mês
  -- seguinte). Do dia 1 ao 7: só se ainda faltar o da sugestão deste mês.
  v_alvo := case when extract(day from v_hoje) >= 8
                 then (v_mes - interval '1 month')::date
                 else (v_mes - interval '2 months')::date end;
  if exists (select 1 from public.incc_indices where competencia = v_alvo) then
    return;
  end if;

  -- Uma consulta ainda sem resposta: espera por ela.
  if exists (select 1 from public.incc_consultas
              where processado_em is null and pedido_em > now() - interval '30 minutes') then
    return;
  end if;
  perform public.incc_pedir_consulta();
end;
$$;
revoke all on function public.incc_rotina_consulta() from public, anon, authenticated;

-- ── 2. Próximo aviso depois de um envio ─────────────────────────────────────

/** Amanhã, se ainda estiver dentro dos 7 dias; senão nenhum (null). */
create or replace function public.reajuste_agenda_proximo(s public.reajuste_solicitacoes)
returns date
language sql
stable
as $$
  select case when public.reajuste_hoje() + 1 <= least(s.janela_fim, public.reajuste_ultimo_dia(s.mes))
              then public.reajuste_hoje() + 1 end;
$$;

-- ── 3. Aviso (sugestão, lembrete ou agendado) ───────────────────────────────

drop function if exists public.reajuste_avisar(uuid, text);
create function public.reajuste_avisar(p_id uuid, p_tipo text default 'sugestao')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.reajuste_solicitacoes;
  a        record;
  v_pend   integer;
  v_proximo date;
  v_limite date;
  v_mes    text;
  v_ind    text;
  v_pct    text;
  v_teste  text;
  v_tab    text;
  v_verbo  text;
  v_corpo  text;
  v_final  text;
  v_wa     text;
  v_tit    text;
  v_det    text;
  v_n      integer := 0;
begin
  if p_tipo not in ('sugestao', 'lembrete', 'agendado') then
    raise exception 'Tipo de aviso inválido: %', p_tipo;
  end if;
  select * into s from public.reajuste_solicitacoes where id = p_id for update;
  if not found or s.status <> 'aberta' then
    return 0;
  end if;

  select count(*) filter (where status = 'pendente') into v_pend
    from public.reajuste_itens where solicitacao_id = s.id;
  if v_pend = 0 then
    return 0;
  end if;

  -- Os 7 dias contam da criação da sugestão (normalmente o dia 1º).
  if s.janela_fim is null then
    s.janela_fim := least(public.reajuste_hoje() + 6, public.reajuste_ultimo_dia(s.mes));
  end if;
  v_proximo := public.reajuste_agenda_proximo(s);
  v_limite  := public.reajuste_ultimo_dia(s.mes);

  v_mes   := public.reajuste_mes_br(s.mes);
  v_ind   := public.reajuste_mes_br(s.indice_competencia);
  v_pct   := public.reajuste_pct_br(s.percentual);
  v_teste := case when s.teste then '🧪 *TESTE* — nenhum preço será alterado.' || E'\n\n' else '' end;
  v_tab   := v_pend || case when v_pend = 1 then ' tabela de vendas' else ' tabelas de vendas' end;
  v_verbo := case when v_pend = 1 then 'aguarda' else 'aguardam' end;

  v_corpo := case p_tipo
    when 'sugestao' then
      format('📈 *Reajuste INCC-DI — %s*%sO INCC-DI de %s foi de *%s*. %s %s sua decisão.',
             v_mes, E'\n\n', v_ind, v_pct, v_tab, v_verbo)
    when 'agendado' then
      format('🔔 *Aviso agendado: reajuste INCC-DI — %s*%s%s ainda %s sua decisão (INCC-DI de %s: *%s*).',
             v_mes, E'\n\n', v_tab, v_verbo, v_ind, v_pct)
    else
      format('⏰ *Lembrete: reajuste INCC-DI — %s*%s%s ainda %s sua decisão (INCC-DI de %s: *%s*).',
             v_mes, E'\n\n', v_tab, v_verbo, v_ind, v_pct)
  end;

  -- Com próximo aviso marcado: lembra que dá para adiar. Sem próximo (último
  -- aviso): pergunta se quer ser lembrado de novo.
  v_final := case
    when v_proximo is not null then
      format('Para receber o próximo aviso em outro dia, use *Adiar aviso* na página (até %s).',
             to_char(v_limite, 'DD/MM'))
    else
      format('Este é o último aviso. Quer ser lembrado de novo? Escolha o dia em *Adiar aviso* na página (até %s). '
             || 'Sem nova data, o que não for decidido fica sem reajuste neste mês e não acumula.',
             to_char(v_limite, 'DD/MM'))
  end;

  v_wa := v_teste || v_corpo || E'\n\n' || v_final || E'\n\n' || 'Confira a simulação e decida:';
  v_tit := case p_tipo
    when 'sugestao' then format('Reajuste INCC-DI: %s aguardando decisão', v_tab)
    when 'agendado' then format('Aviso agendado do reajuste INCC-DI: %s aguardando decisão', v_tab)
    else format('Lembrete do reajuste INCC-DI: %s aguardando decisão', v_tab)
  end;
  v_det := format('%s · INCC-DI de %s: %s%s%s', v_mes, v_ind, v_pct,
                  case when v_proximo is null then ' · último aviso' else '' end,
                  case when s.teste then ' · teste' else '' end);

  for a in
    select user_id from public.reajuste_aprovadores where ativo and teste = s.teste
  loop
    perform public.reajuste_aviso_enviar(a.user_id, s.id, s.mes, p_tipo, v_tit, v_det, v_wa);
    v_n := v_n + 1;
  end loop;

  update public.reajuste_solicitacoes
     set ultimo_aviso_em = now(),
         janela_fim      = s.janela_fim,
         avisar_em       = v_proximo,
         avisar_motivo   = case when v_proximo is not null then 'lembrete' end
   where id = s.id;
  return v_n;
end;
$$;
revoke all on function public.reajuste_avisar(uuid, text) from public, anon, authenticated;

-- ── 4. Adiar (escolher o dia do próximo aviso) ──────────────────────────────

create or replace function public.reajuste_adiar(p_id uuid, p_data date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.reajuste_solicitacoes;
  v_limite date;
begin
  select * into s from public.reajuste_solicitacoes where id = p_id for update;
  if not found then
    raise exception 'Sugestão de reajuste não encontrada.' using errcode = 'P0002';
  end if;
  if not public.reajuste_eh_aprovador(s.teste) then
    raise exception 'Você não é aprovador desta sugestão de reajuste.' using errcode = '42501';
  end if;
  if s.status <> 'aberta' then
    raise exception 'Esta sugestão já foi encerrada.';
  end if;

  v_limite := public.reajuste_ultimo_dia(s.mes);
  if p_data is null or p_data <= public.reajuste_hoje() or p_data > v_limite then
    raise exception 'Escolha um dia entre amanhã e %.', to_char(v_limite, 'DD/MM/YYYY') using errcode = '22023';
  end if;

  update public.reajuste_solicitacoes
     set avisar_em = p_data, avisar_motivo = 'agendado', adiada_por = auth.uid(), adiada_em = now()
   where id = s.id;
  return jsonb_build_object('avisar_em', p_data);
end;
$$;
revoke all on function public.reajuste_adiar(uuid, date) from public, anon;
grant execute on function public.reajuste_adiar(uuid, date) to authenticated;

-- ── 5. Rotina das 08h ───────────────────────────────────────────────────────

create or replace function public.reajuste_rotina_diaria()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje  date := public.reajuste_hoje();
  v_mes   date := date_trunc('month', v_hoje)::date;
  s       public.reajuste_solicitacoes;
  v_id    uuid;
begin
  -- A automação começa em janeiro/2027; dezembro/2026 segue o reajuste manual.
  if v_mes < date '2027-01-01' then
    return 'antes do início';
  end if;

  -- Virada do mês: o que ficou pendente expira (não acumula), mesmo que a
  -- sugestão nova ainda não possa ser criada.
  update public.reajuste_itens i
     set status = 'expirada', decidido_em = now()
    from public.reajuste_solicitacoes x
   where i.solicitacao_id = x.id and not x.teste and x.status = 'aberta' and x.mes < v_mes
     and i.status = 'pendente';
  update public.reajuste_solicitacoes
     set status = 'encerrada', encerrada_em = now(), avisar_em = null
   where not teste and status = 'aberta' and mes < v_mes;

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

  if s.status = 'aberta' and s.avisar_em is not null and s.avisar_em <= v_hoje then
    perform public.reajuste_avisar(s.id, coalesce(s.avisar_motivo, 'lembrete'));
    return coalesce(s.avisar_motivo, 'lembrete');
  end if;
  return 'nada a fazer';
end;
$$;
revoke all on function public.reajuste_rotina_diaria() from public, anon, authenticated;

-- Decidir tudo ou rejeitar encerra a sugestão: sem próximo aviso.
create or replace function public.reajuste_limpar_agenda()
returns trigger
language plpgsql
as $$
begin
  if new.status <> 'aberta' then
    new.avisar_em := null;
    new.avisar_motivo := null;
  end if;
  return new;
end;
$$;
drop trigger if exists reajuste_limpar_agenda on public.reajuste_solicitacoes;
create trigger reajuste_limpar_agenda
  before update of status on public.reajuste_solicitacoes
  for each row execute function public.reajuste_limpar_agenda();

-- ── 6. Página: agenda dos avisos no detalhe ─────────────────────────────────

do $$
declare
  v_def text := pg_get_functiondef('public.reajuste_detalhe(uuid)'::regprocedure);
  v_de  text := $q$'itens', v_itens$q$;
  v_para text := $q$'agenda', jsonb_build_object(
      'hoje', public.reajuste_hoje(),
      'avisar_em', s.avisar_em,
      'avisar_motivo', s.avisar_motivo,
      'janela_fim', s.janela_fim,
      'limite', public.reajuste_ultimo_dia(s.mes),
      'adiada_por', (select name from public.users_profile where id = s.adiada_por),
      'adiada_em', s.adiada_em
    ),
    'itens', v_itens$q$;
begin
  if position(v_de in v_def) = 0 then
    raise exception 'reajuste_detalhe mudou: ajuste esta migração.';
  end if;
  if position($q$'agenda'$q$ in v_def) = 0 then
    execute replace(v_def, v_de, v_para);
  end if;
end $$;

notify pgrst, 'reload schema';
