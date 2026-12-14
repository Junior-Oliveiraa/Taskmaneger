-- =============================================================================
-- Sucesso do Cliente — jornadas por empreendimento
-- -----------------------------------------------------------------------------
-- Uma jornada é uma linha do tempo (Compra → Obra → Vistoria → Entrega das
-- chaves → Pós-entrega → 1 ano) com as pesquisas e o prazo de cada etapa, para
-- um ou mais empreendimentos. Cada empreendimento fica em uma jornada só.
--
-- Jornada ATIVA comanda os envios dos seus empreendimentos: valem as etapas
-- dela, e não o "Quando" e os "Empreendimentos" de cada pesquisa. Os demais
-- empreendimentos seguem como hoje.
--
-- NASCE DESLIGADA: jornada criada fica desativada e não muda nada. Ao ativar,
-- só entram fatos a partir da ativação (não dispara o passado). A pesquisa
-- da etapa também precisa estar ativa, e o envio real continua preso ao modo
-- da aba Envios (hoje: simulação).
-- Nenhum dado existente é alterado.
--
-- Reverter: supabase/reversoes/20261213260000_sucesso_cliente_jornadas_reverter.sql
-- =============================================================================

begin;

-- ── 1. Tabelas ───────────────────────────────────────────────────────────────

create table if not exists public.sc_jornadas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 80),
  ativa boolean not null default false,
  ativada_em timestamptz,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.sc_jornada_empreendimentos (
  id uuid primary key default gen_random_uuid(),
  jornada_id uuid not null references public.sc_jornadas(id) on delete cascade,
  -- Um empreendimento em uma jornada só.
  idempreendimento_cv bigint not null unique references public.sc_empreendimentos(idempreendimento_cv) on delete cascade,
  incluido_em timestamptz not null default now()
);
create index if not exists sc_jornada_empreendimentos_jornada on public.sc_jornada_empreendimentos (jornada_id);

create table if not exists public.sc_jornada_etapas (
  id uuid primary key default gen_random_uuid(),
  jornada_id uuid not null references public.sc_jornadas(id) on delete cascade,
  pesquisa_id uuid not null references public.sc_pesquisas(id) on delete cascade,
  gatilho text not null check (gatilho in ('contrato', 'obra', 'vistoria', 'chaves', 'pos_entrega', 'um_ano')),
  -- Dias depois do fato; na obra, o tamanho do ciclo (30 a 365).
  prazo_dias int not null check (prazo_dias between 0 and 730),
  criado_em timestamptz not null default now(),
  unique (jornada_id, pesquisa_id, gatilho)
);

do $$
declare t text;
begin
  foreach t in array array['sc_jornadas', 'sc_jornada_empreendimentos', 'sc_jornada_etapas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))', t || '_ler', t);
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- ── 2. Salvar, ativar e excluir ──────────────────────────────────────────────

/**
 * Cria (p_id nulo) ou atualiza a jornada inteira: nome, empreendimentos e etapas
 * ([{pesquisa_id, gatilho, prazo_dias}]). Etapas e empreendimentos que ficam
 * mantêm a data em que entraram (não disparam o passado de novo).
 */
create or replace function public.sc_salvar_jornada(p_id uuid, p_nome text, p_empreendimentos bigint[], p_etapas jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_nome text := btrim(coalesce(p_nome, ''));
  v_emps bigint[] := array(select distinct x from unnest(coalesce(p_empreendimentos, '{}')) x);
  v_outra text;
  e jsonb;
  v_gat text;
  v_prazo int;
  v_pesq uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if length(v_nome) not between 1 and 80 then raise exception 'Dê um nome à jornada (até 80 caracteres).' using errcode = '22023'; end if;
  if cardinality(v_emps) = 0 then raise exception 'Escolha pelo menos um empreendimento.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_emps) x where not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = x)) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_etapas, '[]')) <> 'array' or jsonb_array_length(coalesce(p_etapas, '[]')) > 40 then
    raise exception 'Etapas inválidas (no máximo 40).' using errcode = '22023';
  end if;

  -- Concorrência: duas jornadas salvas ao mesmo tempo não pegam o mesmo empreendimento.
  lock table public.sc_jornada_empreendimentos in share row exclusive mode;
  select j.nome || ' (' || coalesce(se.nome, je.idempreendimento_cv::text) || ')' into v_outra
    from public.sc_jornada_empreendimentos je
    join public.sc_jornadas j on j.id = je.jornada_id
    left join public.sc_empreendimentos se on se.idempreendimento_cv = je.idempreendimento_cv
   where je.idempreendimento_cv = any(v_emps) and je.jornada_id is distinct from v_id
   limit 1;
  if v_outra is not null then
    raise exception 'Empreendimento já está em outra jornada: %. Tire-o de lá antes.', v_outra using errcode = '23505';
  end if;

  if v_id is null then
    insert into public.sc_jornadas (nome, criado_por, updated_by) values (v_nome, auth.uid(), auth.uid()) returning id into v_id;
  else
    update public.sc_jornadas set nome = v_nome, updated_at = now(), updated_by = auth.uid() where id = v_id;
    if not found then raise exception 'Jornada não encontrada.' using errcode = 'P0002'; end if;
  end if;

  delete from public.sc_jornada_empreendimentos where jornada_id = v_id and idempreendimento_cv <> all(v_emps);
  insert into public.sc_jornada_empreendimentos (jornada_id, idempreendimento_cv)
  select v_id, x from unnest(v_emps) x
  on conflict (idempreendimento_cv) do nothing;

  create temp table if not exists sc_tmp_etapas (pesquisa_id uuid, gatilho text, prazo_dias int) on commit drop;
  truncate sc_tmp_etapas;
  for e in select * from jsonb_array_elements(coalesce(p_etapas, '[]')) loop
    v_gat := e ->> 'gatilho';
    v_pesq := nullif(e ->> 'pesquisa_id', '')::uuid;
    v_prazo := nullif(e ->> 'prazo_dias', '')::int;
    if v_gat is null or v_gat not in ('contrato', 'obra', 'vistoria', 'chaves', 'pos_entrega', 'um_ano') then
      raise exception 'Fase inválida na jornada.' using errcode = '22023';
    end if;
    if v_pesq is null or not exists (select 1 from public.sc_pesquisas where id = v_pesq) then
      raise exception 'Pesquisa não encontrada.' using errcode = 'P0002';
    end if;
    if v_gat = 'obra' and (v_prazo is null or v_prazo not between 30 and 365) then
      raise exception 'Na obra, o ciclo vai de 30 a 365 dias.' using errcode = '22023';
    end if;
    if v_prazo is null or v_prazo not between 0 and 730 then
      raise exception 'Prazo de 0 a 730 dias.' using errcode = '22023';
    end if;
    if exists (select 1 from sc_tmp_etapas where pesquisa_id = v_pesq and gatilho = v_gat) then
      raise exception 'A mesma pesquisa aparece duas vezes na mesma fase.' using errcode = '22023';
    end if;
    insert into sc_tmp_etapas values (v_pesq, v_gat, v_prazo);
  end loop;

  delete from public.sc_jornada_etapas je
   where je.jornada_id = v_id
     and not exists (select 1 from sc_tmp_etapas t where t.pesquisa_id = je.pesquisa_id and t.gatilho = je.gatilho);
  insert into public.sc_jornada_etapas (jornada_id, pesquisa_id, gatilho, prazo_dias)
  select v_id, pesquisa_id, gatilho, prazo_dias from sc_tmp_etapas
  on conflict (jornada_id, pesquisa_id, gatilho) do update set prazo_dias = excluded.prazo_dias
   where sc_jornada_etapas.prazo_dias is distinct from excluded.prazo_dias;

  return v_id;
end;
$$;

/** Liga ou desliga a jornada. Ao ligar, conta só o que acontecer daqui em diante. */
create or replace function public.sc_ativar_jornada(p_id uuid, p_ativa boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if not exists (select 1 from public.sc_jornadas where id = p_id) then
    raise exception 'Jornada não encontrada.' using errcode = 'P0002';
  end if;
  if p_ativa and not exists (select 1 from public.sc_jornada_etapas where jornada_id = p_id) then
    raise exception 'Coloque pelo menos uma pesquisa na jornada antes de ativar.' using errcode = '22023';
  end if;
  if p_ativa and not exists (select 1 from public.sc_jornada_empreendimentos where jornada_id = p_id) then
    raise exception 'Escolha pelo menos um empreendimento antes de ativar.' using errcode = '22023';
  end if;
  update public.sc_jornadas
     set ativa = coalesce(p_ativa, false),
         ativada_em = case when p_ativa and not ativa then now() when p_ativa then ativada_em end,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;
end;
$$;

/** Exclui a configuração da jornada; os empreendimentos voltam à configuração de cada pesquisa. */
create or replace function public.sc_excluir_jornada(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_jornadas where id = p_id;
  if not found then raise exception 'Jornada não encontrada.' using errcode = 'P0002'; end if;
end;
$$;

revoke all on function public.sc_salvar_jornada(uuid, text, bigint[], jsonb) from public, anon;
revoke all on function public.sc_ativar_jornada(uuid, boolean) from public, anon;
revoke all on function public.sc_excluir_jornada(uuid) from public, anon;
grant execute on function public.sc_salvar_jornada(uuid, text, bigint[], jsonb) to authenticated;
grant execute on function public.sc_ativar_jornada(uuid, boolean) to authenticated;
grant execute on function public.sc_excluir_jornada(uuid) to authenticated;

-- ── 3. Candidatos ao envio: a jornada ativa manda nos seus empreendimentos ───
-- Igual à versão de 20261213240000, com a fonte das regras trocada:
--   * pesquisas pela própria configuração, fora dos empreendimentos de jornada ativa;
--   * etapas das jornadas ativas, um por empreendimento, a partir da mais recente
--     entre a ativação da pesquisa, a da jornada, a entrada da etapa e a do empreendimento.

create or replace function public.sc_candidatos_interno(p_hoje date)
returns table (
  pesquisa_id uuid, gatilho text, idpessoa_cv bigint, idreserva_cv bigint, idempreendimento_cv bigint,
  evento text, fato date, data_disparo date, email text, situacao text
)
language sql stable
set search_path = public
as $$
  with em_jornada as (
    select je.idempreendimento_cv
      from public.sc_jornada_empreendimentos je
      join public.sc_jornadas j on j.id = je.jornada_id
     where j.ativa and j.ativada_em is not null
  ),
  p as (
    select s.id, s.gatilho, s.prazo_dias, s.empreendimentos, false as da_jornada,
           (s.ativada_em at time zone 'America/Sao_Paulo')::date as ativada
      from public.sc_pesquisas s
     where s.ativa and s.gatilho <> 'manual' and s.ativada_em is not null
    union all
    select s.id, et.gatilho, et.prazo_dias, array[je.idempreendimento_cv], true,
           (greatest(s.ativada_em, j.ativada_em, et.criado_em, je.incluido_em) at time zone 'America/Sao_Paulo')::date
      from public.sc_jornadas j
      join public.sc_jornada_etapas et on et.jornada_id = j.id
      join public.sc_jornada_empreendimentos je on je.jornada_id = j.id
      join public.sc_pesquisas s on s.id = et.pesquisa_id and s.ativa and s.ativada_em is not null
     where j.ativa and j.ativada_em is not null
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
    select p.id, p.gatilho, p.empreendimentos, p.da_jornada, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'compra'::text as evento, d.compra as fato, d.compra + p.prazo_dias as disparo
      from p join d on p.gatilho = 'contrato' where d.compra is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.da_jornada, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'vistoria', d.data_vistoria, d.data_vistoria + p.prazo_dias
      from p join d on p.gatilho = 'vistoria' where d.data_vistoria is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.da_jornada, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           p.gatilho, d.data_chaves, d.data_chaves + p.prazo_dias
      from p join d on p.gatilho in ('chaves', 'pos_entrega', 'um_ano') where d.data_chaves is not null
    union all
    -- Obra: o ciclo mais recente já vencido, enquanto as chaves não foram entregues.
    select p.id, p.gatilho, p.empreendimentos, p.da_jornada, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'obra:' || c.k, d.compra, d.compra + c.k * p.prazo_dias
      from p join d on p.gatilho = 'obra'
      cross join lateral (select (p_hoje - d.compra) / p.prazo_dias as k) c
     where d.compra is not null and p.prazo_dias > 0 and c.k >= 1
       and (d.data_chaves is null or d.compra + c.k * p.prazo_dias < d.data_chaves)
    union all
    -- Visita à obra: um dia depois da visita, só se ela foi realizada e o cliente esteve presente.
    select p.id, p.gatilho, p.empreendimentos, p.da_jornada, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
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
   where case when ev.da_jornada then ev.idempreendimento_cv = any(ev.empreendimentos)
              else (ev.empreendimentos is null or ev.idempreendimento_cv = any(ev.empreendimentos))
                   and ev.idempreendimento_cv not in (select idempreendimento_cv from em_jornada) end
     and ev.disparo <= p_hoje
     and ev.disparo >= greatest(ev.ativada, p_hoje - 30)
     and not exists (
       select 1 from public.sc_convites x
        where x.pesquisa_id = ev.id and x.idpessoa_cv = ev.idpessoa_cv
          and coalesce(x.idreserva_cv, 0) = ev.idreserva_cv and x.evento = ev.evento and not x.teste);
$$;
revoke all on function public.sc_candidatos_interno(date) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
