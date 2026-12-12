-- =============================================================================
-- Reajuste INCC-DI automático — etapa 1: índice e dados
-- -----------------------------------------------------------------------------
-- No dia 1º de cada mês as Tabelas de Vendas recebem o INCC-DI de dois meses
-- antes (em janeiro entra o de novembro). O sistema busca o índice sozinho,
-- sugere o reajuste aos aprovadores e só aplica o que for confirmado.
--
-- Esta etapa cria só a base:
-- 1. incc_indices: histórico do INCC-DI (série 192 do Banco Central, que é o
--    INCC-DI da FGV — conferido com o Sinduscon-PR).
-- 2. incc_consultas + rotina de hora em hora: pede a série ao BCB pelo pg_net
--    (assíncrono) e grava a resposta 10 minutos depois; após uma leitura boa,
--    descansa 20 horas. A API do BCB é instável (alterna 200 e 503). Como o
--    índice usado no dia 1º sai semanas antes, ele já está gravado quando a
--    sugestão é montada.
-- 3. reajuste_config: quais colunas de cada versão de tabela acompanham o
--    índice. Versão sem linha aqui entra só com valor_tabela; ativo = false
--    tira a versão da sugestão.
-- 4. reajuste_aprovadores: quem decide. teste = true recebe só as sugestões
--    de teste (que não alteram preço).
-- 5. reajuste_solicitacoes / reajuste_itens: a sugestão do mês e a decisão de
--    cada tabela. Usadas a partir da etapa 2 (página) e 3 (WhatsApp).
--
-- Nada aqui altera preço nem envia mensagem.
--
-- Reverter: cron.unschedule('reajuste-incc-consulta') e ('reajuste-incc-gravar'); drop das funções
-- incc_* e reajuste_*; drop das tabelas reajuste_itens, reajuste_solicitacoes,
-- reajuste_aprovadores, reajuste_config, incc_consultas e incc_indices.
-- =============================================================================

-- ── 1. Histórico do índice ──────────────────────────────────────────────────

create table if not exists public.incc_indices (
  competencia   date primary key check (extract(day from competencia) = 1),
  percentual    numeric(8,4) not null,
  fonte         text not null default 'BCB SGS 192 (INCC-DI/FGV)',
  obtido_em     timestamptz not null default now(),
  atualizado_em timestamptz
);
comment on table public.incc_indices is
  'INCC-DI mensal (variação % no mês). competencia = 1º dia do mês de referência do índice.';

alter table public.incc_indices enable row level security;
revoke all on public.incc_indices from anon;
grant select on public.incc_indices to authenticated;
drop policy if exists equipe_ler on public.incc_indices;
create policy equipe_ler on public.incc_indices for select to authenticated
  using ((select public.eh_equipe()));

-- ── 2. Consulta ao Banco Central ────────────────────────────────────────────

create table if not exists public.incc_consultas (
  request_id    bigint primary key,
  pedido_em     timestamptz not null default now(),
  processado_em timestamptz,
  resultado     text
);
alter table public.incc_consultas enable row level security;
revoke all on public.incc_consultas from anon, authenticated;

/**
 * Grava as respostas do BCB que já chegaram. Devolve quantos meses foram
 * gravados ou corrigidos. Respostas com erro ficam registradas em `resultado`.
 */
create or replace function public.incc_processar_consultas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c        record;
  r        record;
  v_item   jsonb;
  v_comp   date;
  v_pct    numeric;
  v_total  integer := 0;
  v_mudou  integer;
begin
  for c in
    select q.request_id
      from public.incc_consultas q
     where q.processado_em is null
     order by q.request_id
  loop
    select h.status_code, h.content, h.timed_out, h.error_msg
      into r
      from net._http_response h
     where h.id = c.request_id;

    if not found then
      -- Resposta ainda não chegou; o pg_net guarda por algumas horas. Pedido
      -- antigo sem resposta é dado como perdido.
      update public.incc_consultas
         set processado_em = now(), resultado = 'sem resposta'
       where request_id = c.request_id and pedido_em < now() - interval '6 hours';
      continue;
    end if;

    if r.status_code is distinct from 200 or r.content is null then
      update public.incc_consultas
         set processado_em = now(),
             resultado = left(format('erro: HTTP %s %s %s', r.status_code,
                                     coalesce(r.error_msg, ''), coalesce(left(r.content, 200), '')), 500)
       where request_id = c.request_id;
      continue;
    end if;

    begin
      v_mudou := 0;
      for v_item in select * from jsonb_array_elements(r.content::jsonb)
      loop
        -- {"data":"01/11/2026","valor":"0.19"}
        v_comp := to_date(v_item->>'data', 'DD/MM/YYYY');
        v_pct  := (v_item->>'valor')::numeric;
        if v_comp is null or v_pct is null then continue; end if;

        insert into public.incc_indices as i (competencia, percentual)
        values (v_comp, v_pct)
        on conflict (competencia) do update
          set percentual = excluded.percentual, atualizado_em = now()
          where i.percentual is distinct from excluded.percentual;
        if found then v_mudou := v_mudou + 1; end if;
      end loop;

      update public.incc_consultas
         set processado_em = now(), resultado = format('ok: %s mês(es) gravado(s) ou corrigido(s)', v_mudou)
       where request_id = c.request_id;
      v_total := v_total + v_mudou;
    exception when others then
      update public.incc_consultas
         set processado_em = now(), resultado = left('erro ao ler: ' || sqlerrm, 500)
       where request_id = c.request_id;
    end;
  end loop;

  return v_total;
end;
$$;
revoke all on function public.incc_processar_consultas() from public, anon, authenticated;

/** Pede ao BCB os últimos 20 meses (máximo que a API aceita) da série 192 (INCC-DI). */
create or replace function public.incc_pedir_consulta()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  select net.http_get(
    url := 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.192/dados/ultimos/20?formato=json',
    headers := jsonb_build_object('Accept', 'application/json', 'User-Agent', 'Mozilla/5.0 (compatible; Orbit/1.0)'),
    timeout_milliseconds := 60000
  ) into v_id;
  insert into public.incc_consultas (request_id) values (v_id);
  return v_id;
end;
$$;
revoke all on function public.incc_pedir_consulta() from public, anon, authenticated;

/**
 * Rotina de hora em hora: pede a série ao BCB, a não ser que uma consulta
 * tenha dado certo nas últimas 20 horas. A API do BCB alterna 200 e 503 sem
 * aviso; tentar toda hora até acertar garante uma leitura boa por dia.
 */
create or replace function public.incc_rotina_consulta()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.incc_consultas where pedido_em < now() - interval '90 days';
  if exists (select 1 from public.incc_consultas
              where resultado like 'ok:%' and pedido_em > now() - interval '20 hours') then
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

/** Índice que vale para o reajuste do mês: o de dois meses antes. */
create or replace function public.reajuste_indice_do_mes(p_mes date)
returns table (competencia date, percentual numeric)
language sql
stable
security definer
set search_path = public
as $$
  select i.competencia, i.percentual
    from public.incc_indices i
   where i.competencia = (date_trunc('month', p_mes) - interval '2 months')::date;
$$;
grant execute on function public.reajuste_indice_do_mes(date) to authenticated;

-- De hora em hora: pede aos :30 e grava aos :40 (o pg_net só guarda a resposta
-- por algumas horas, então a gravação não pode esperar a próxima rodada).
-- A primeira tentativa do dia é às 00:30 UTC (21:30 em Brasília); a sugestão
-- do dia 1º (etapa 3) roda às 08:00 e grava de novo antes de usar.
select cron.unschedule(jobid) from cron.job where jobname in ('reajuste-incc-consulta', 'reajuste-incc-gravar');
select cron.schedule('reajuste-incc-consulta', '30 * * * *', $$ select public.incc_rotina_consulta(); $$);
select cron.schedule('reajuste-incc-gravar',   '40 * * * *', $$ select public.incc_processar_consultas(); $$);

-- ── 3. Colunas que acompanham o índice ──────────────────────────────────────

create table if not exists public.reajuste_config (
  versao_id     uuid primary key references public.sienge_tabela_vendas_versoes(id) on delete cascade,
  ativo         boolean not null default true,
  colunas       text[] not null default array['valor_tabela'] check (cardinality(colunas) > 0),
  atualizado_em timestamptz not null default now()
);
comment on table public.reajuste_config is
  'Colunas reajustadas pelo INCC-DI por versão de tabela. Versão sem linha: só valor_tabela. ativo = false: fora da sugestão.';

alter table public.reajuste_config enable row level security;
revoke all on public.reajuste_config from anon;
grant select on public.reajuste_config to authenticated;
drop policy if exists equipe_ler on public.reajuste_config;
create policy equipe_ler on public.reajuste_config for select to authenticated
  using ((select public.pode('comercial_tabela', 'ver')));

-- Rivage, Sistema de Condomínio: valor, adesão e custo de construção têm
-- regras próprias e sobem juntos pelo índice. Preço Fechado segue o padrão.
insert into public.reajuste_config (versao_id, colunas)
select v.id, array['valor_tabela', 'adesao_total', 'custo_de_construcao']
  from public.sienge_tabela_vendas_versoes v
 where v.id = '44558da0-d902-4988-885b-5a0961a0a003'
on conflict (versao_id) do update set colunas = excluded.colunas, atualizado_em = now();

-- ── 4. Aprovadores ──────────────────────────────────────────────────────────

create table if not exists public.reajuste_aprovadores (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  ativo     boolean not null default true,
  teste     boolean not null default false,
  criado_em timestamptz not null default now()
);
comment on column public.reajuste_aprovadores.teste is
  'true: recebe só as sugestões de teste (não alteram preço). false: recebe as sugestões reais.';

alter table public.reajuste_aprovadores enable row level security;
revoke all on public.reajuste_aprovadores from anon;
grant select on public.reajuste_aprovadores to authenticated;
drop policy if exists equipe_ler on public.reajuste_aprovadores;
create policy equipe_ler on public.reajuste_aprovadores for select to authenticated
  using ((select public.eh_equipe()));

-- Jailton entra desligado até a etapa 3 (WhatsApp); Cidnei valida em modo teste.
insert into public.reajuste_aprovadores (user_id, ativo, teste) values
  ('e2609953-83bc-490f-8e26-8c2e7d874c7d', false, false),
  ('f1ae073d-4e48-4fba-a7c2-460452252547', true,  true)
on conflict (user_id) do nothing;

-- ── 5. Sugestão do mês e decisões ───────────────────────────────────────────

create table if not exists public.reajuste_solicitacoes (
  id                 uuid primary key default gen_random_uuid(),
  mes                date not null check (extract(day from mes) = 1),
  indice_competencia date not null references public.incc_indices(competencia),
  percentual         numeric(8,4) not null,
  teste              boolean not null default false,
  status             text not null default 'aberta' check (status in ('aberta', 'encerrada', 'rejeitada')),
  criada_em          timestamptz not null default now(),
  encerrada_em       timestamptz,
  rejeitada_por      uuid references auth.users(id) on delete set null,
  ultimo_aviso_em    timestamptz
);
comment on column public.reajuste_solicitacoes.mes is 'Mês em que o reajuste vale (1º dia).';
comment on column public.reajuste_solicitacoes.indice_competencia is 'Mês de referência do INCC-DI usado (mes - 2 meses).';

-- Uma sugestão real por mês; as de teste podem se repetir.
create unique index if not exists reajuste_solicitacoes_mes_real_uidx
  on public.reajuste_solicitacoes (mes) where not teste;

alter table public.reajuste_solicitacoes enable row level security;
revoke all on public.reajuste_solicitacoes from anon;
grant select on public.reajuste_solicitacoes to authenticated;
drop policy if exists aprovador_ler on public.reajuste_solicitacoes;
create policy aprovador_ler on public.reajuste_solicitacoes for select to authenticated
  using ((select public.pode('comercial_tabela', 'ver'))
         or exists (select 1 from public.reajuste_aprovadores a where a.user_id = (select auth.uid())));

create table if not exists public.reajuste_itens (
  id             uuid primary key default gen_random_uuid(),
  solicitacao_id uuid not null references public.reajuste_solicitacoes(id) on delete cascade,
  versao_id      uuid not null references public.sienge_tabela_vendas_versoes(id) on delete cascade,
  project_id     text not null,
  colunas        text[] not null,
  status         text not null default 'pendente'
                 check (status in ('pendente', 'aprovada', 'dispensada', 'rejeitada', 'expirada')),
  decidido_por   uuid references auth.users(id) on delete set null,
  decidido_em    timestamptz,
  revisao_id     uuid references public.sienge_tabela_vendas_revisoes(id) on delete set null,
  unique (solicitacao_id, versao_id)
);
comment on column public.reajuste_itens.status is
  'pendente: aguardando; aprovada: reajuste aplicado (ou simulado, se teste); dispensada: recusada só esta tabela; '
  'rejeitada: a sugestão inteira foi rejeitada; expirada: o mês virou sem decisão.';

alter table public.reajuste_itens enable row level security;
revoke all on public.reajuste_itens from anon;
grant select on public.reajuste_itens to authenticated;
drop policy if exists aprovador_ler on public.reajuste_itens;
create policy aprovador_ler on public.reajuste_itens for select to authenticated
  using ((select public.pode('comercial_tabela', 'ver'))
         or exists (select 1 from public.reajuste_aprovadores a where a.user_id = (select auth.uid())));

-- Primeira consulta já na aplicação, para o histórico não esperar o cron.
select public.incc_pedir_consulta();

notify pgrst, 'reload schema';
