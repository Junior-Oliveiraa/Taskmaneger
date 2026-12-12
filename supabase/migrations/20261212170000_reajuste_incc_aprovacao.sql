-- =============================================================================
-- Reajuste INCC-DI automático — etapa 2: sugestão e decisão
-- -----------------------------------------------------------------------------
-- Funções usadas pela página /reajuste/<id> (login do Orbit):
--
-- 1. reajuste_criar_solicitacao(mes, teste): monta a sugestão do mês com o
--    INCC-DI de dois meses antes e uma linha por versão de tabela. A sugestão
--    real encerra como 'expirada' o que ficou pendente na anterior (a tabela
--    não acumula o índice perdido). Chamada pela rotina do dia 1º (etapa 3) ou
--    por um administrador, para teste.
-- 2. reajuste_detalhe(id): o que a página mostra — índice, tabelas, simulação
--    de uma unidade (a disponível de menor valor) antes e depois, e quem
--    decidiu cada tabela.
-- 3. reajuste_decidir(id, itens, acao): 'aprovar' aplica o reajuste pela
--    mesma função do painel (apply_sienge_tabela_vendas_reajuste: revisão,
--    motivo, margem, reversão); 'dispensar' recusa só aquelas tabelas.
--    Em sugestão de teste, aprovar só registra — nenhum preço muda.
-- 4. reajuste_rejeitar(id): recusa a sugestão inteira e encerra os avisos.
--
-- Quem decide: aprovador ativo em reajuste_aprovadores, com teste igual ao da
-- sugestão. Cada tabela só pode ser decidida uma vez (o primeiro vale).
--
-- Reverter: drop das funções reajuste_criar_solicitacao, reajuste_detalhe,
-- reajuste_decidir, reajuste_rejeitar, reajuste_eh_aprovador e reajuste_mes_br.
-- =============================================================================

-- ── Apoio ───────────────────────────────────────────────────────────────────

/** "novembro/2026" */
create or replace function public.reajuste_mes_br(p_mes date)
returns text
language sql
immutable
set search_path = public
as $$
  select (array['janeiro','fevereiro','março','abril','maio','junho','julho',
                'agosto','setembro','outubro','novembro','dezembro'])[extract(month from p_mes)::int]
         || '/' || extract(year from p_mes)::int;
$$;

/** O usuário logado pode decidir esta sugestão? */
create or replace function public.reajuste_eh_aprovador(p_teste boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.reajuste_aprovadores a
     where a.user_id = auth.uid() and a.ativo and a.teste = p_teste
  );
$$;
revoke all on function public.reajuste_eh_aprovador(boolean) from public, anon;
grant execute on function public.reajuste_eh_aprovador(boolean) to authenticated;

-- ── 1. Criar a sugestão do mês ──────────────────────────────────────────────

create or replace function public.reajuste_criar_solicitacao(p_mes date, p_teste boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mes   date := date_trunc('month', p_mes)::date;
  v_ind   record;
  v_id    uuid;
begin
  -- Pela rotina (sem usuário) passa direto; pela interface, só administrador.
  if coalesce(auth.role(), '') = 'authenticated'
     and not exists (select 1 from public.users_profile where id = auth.uid() and perfil = 'administrador') then
    raise exception 'Só um administrador pode criar a sugestão de reajuste.' using errcode = '42501';
  end if;

  select * into v_ind from public.reajuste_indice_do_mes(v_mes);
  if not found then
    raise exception 'O INCC-DI de % ainda não foi publicado.',
      public.reajuste_mes_br((v_mes - interval '2 months')::date) using errcode = 'P0002';
  end if;

  if not p_teste then
    select id into v_id from public.reajuste_solicitacoes where mes = v_mes and not teste;
    if found then return v_id; end if;

    -- O que ficou pendente das sugestões anteriores não acumula: expira.
    update public.reajuste_itens i
       set status = 'expirada', decidido_em = now()
      from public.reajuste_solicitacoes s
     where i.solicitacao_id = s.id and not s.teste and s.status = 'aberta' and i.status = 'pendente';
    update public.reajuste_solicitacoes
       set status = 'encerrada', encerrada_em = now()
     where not teste and status = 'aberta';
  end if;

  insert into public.reajuste_solicitacoes (mes, indice_competencia, percentual, teste)
  values (v_mes, v_ind.competencia, v_ind.percentual, p_teste)
  returning id into v_id;

  insert into public.reajuste_itens (solicitacao_id, versao_id, project_id, colunas)
  select v_id, v.id, v.project_id, coalesce(c.colunas, array['valor_tabela'])
    from public.sienge_tabela_vendas_versoes v
    left join public.reajuste_config c on c.versao_id = v.id
   where coalesce(c.ativo, true)
     and exists (select 1 from public.sienge_tabela_vendas t where t.versao_id = v.id);

  return v_id;
end;
$$;
revoke all on function public.reajuste_criar_solicitacao(date, boolean) from public, anon;
grant execute on function public.reajuste_criar_solicitacao(date, boolean) to authenticated;

-- ── 2. O que a página mostra ────────────────────────────────────────────────

create or replace function public.reajuste_detalhe(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s        public.reajuste_solicitacoes;
  v_itens  jsonb;
begin
  select * into s from public.reajuste_solicitacoes where id = p_id;
  if not found then
    raise exception 'Sugestão de reajuste não encontrada.' using errcode = 'P0002';
  end if;
  if not (public.reajuste_eh_aprovador(s.teste) or public.pode('comercial_tabela', 'ver')) then
    raise exception 'Você não tem acesso a esta sugestão de reajuste.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(item order by item->>'projeto', (item->>'ordem')::int), '[]'::jsonb)
    into v_itens
    from (
      select jsonb_build_object(
        'id', i.id,
        'versao_id', i.versao_id,
        'versao', v.nome,
        'ordem', v.sort_order,
        'versoes_do_projeto', (select count(*) from public.sienge_tabela_vendas_versoes x where x.project_id = v.project_id),
        'projeto', p.name,
        'status', i.status,
        'decidido_por', d.name,
        'decidido_em', i.decidido_em,
        'revisao_id', i.revisao_id,
        'unidades', (select count(*) from public.sienge_tabela_vendas t where t.versao_id = i.versao_id),
        'exemplo', ex.exemplo
      ) as item
        from public.reajuste_itens i
        join public.sienge_tabela_vendas_versoes v on v.id = i.versao_id
        join public.projects p on p.id = v.project_id
        left join public.users_profile d on d.id = i.decidido_por
        -- Simulação: a unidade disponível de menor valor (ou, sem disponível,
        -- a de menor valor da tabela), com cada coluna antes e depois.
        left join lateral (
          select jsonb_build_object(
            'unidade', u.unidade,
            'situacao', u.situacao,
            'colunas', (
              select jsonb_agg(jsonb_build_object(
                       'key', k.key,
                       'label', case when k.key = 'valor_tabela' then 'Valor da unidade'
                                     else coalesce(col.label, k.key) end,
                       'antes', k.antes,
                       'depois', round(public.sienge_reajusta_com_margem(
                                   k.antes, public.sienge_margem_de(u.margens, k.key), s.percentual), 2)
                     ) order by k.ord)
                from (
                  select c.key, c.ord,
                         case when c.key = 'valor_tabela' then u.valor_tabela
                              when (u.campos_extra->>c.key) ~ '^-?[0-9]+(\.[0-9]+)?$'
                                then (u.campos_extra->>c.key)::numeric
                         end as antes
                    from unnest(i.colunas) with ordinality as c(key, ord)
                ) k
                left join public.sienge_tabela_vendas_colunas col
                       on col.versao_id = i.versao_id and col.key = k.key
            )
          ) as exemplo
            from public.sienge_tabela_vendas u
           where u.versao_id = i.versao_id and u.valor_tabela > 0
           order by (u.situacao = 'disponivel') desc, u.valor_tabela asc
           limit 1
        ) ex on true
       where i.solicitacao_id = s.id
    ) q;

  return jsonb_build_object(
    'id', s.id,
    'mes', s.mes,
    'mes_br', public.reajuste_mes_br(s.mes),
    'indice_competencia', s.indice_competencia,
    'indice_mes_br', public.reajuste_mes_br(s.indice_competencia),
    'percentual', s.percentual,
    'fonte', (select fonte from public.incc_indices where competencia = s.indice_competencia),
    'teste', s.teste,
    'status', s.status,
    'criada_em', s.criada_em,
    'encerrada_em', s.encerrada_em,
    'rejeitada_por', (select name from public.users_profile where id = s.rejeitada_por),
    'pode_decidir', s.status = 'aberta' and public.reajuste_eh_aprovador(s.teste),
    'itens', v_itens
  );
end;
$$;
revoke all on function public.reajuste_detalhe(uuid) from public, anon;
grant execute on function public.reajuste_detalhe(uuid) to authenticated;

-- ── 3. Aprovar ou dispensar tabelas ─────────────────────────────────────────

create or replace function public.reajuste_decidir(p_id uuid, p_itens uuid[], p_acao text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s          public.reajuste_solicitacoes;
  i          record;
  v_nome     text;
  v_motivo   text;
  v_rev      uuid;
  v_feitas   integer := 0;
  v_ja       integer := 0;
begin
  if p_acao not in ('aprovar', 'dispensar') then
    raise exception 'Ação inválida.';
  end if;
  if p_itens is null or cardinality(p_itens) = 0 then
    raise exception 'Escolha ao menos uma tabela.';
  end if;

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

  select name into v_nome from public.users_profile where id = auth.uid();
  -- Mesmo padrão dos reajustes manuais: "REAJUSTE INCC-DI 0,19 NOVEMBRO".
  -- Duas casas, ou mais se o índice tiver (0,19 · 1,00 · 0,1234).
  v_motivo := format('REAJUSTE INCC-DI %s %s',
                     replace(case when s.percentual = round(s.percentual, 2)
                                  then to_char(s.percentual, 'FM9990.00')
                                  else trim_scale(s.percentual)::text end, '.', ','),
                     upper(split_part(public.reajuste_mes_br(s.indice_competencia), '/', 1)));

  for i in
    select * from public.reajuste_itens
     where solicitacao_id = s.id and id = any(p_itens)
     order by id
       for update
  loop
    if i.status <> 'pendente' then
      v_ja := v_ja + 1;
      continue;
    end if;

    v_rev := null;
    if p_acao = 'aprovar' and not s.teste then
      v_rev := public.apply_sienge_tabela_vendas_reajuste(
        i.project_id, null, s.percentual,
        format('Sugestão automática de %s, aprovada por %s.', public.reajuste_mes_br(s.mes), coalesce(v_nome, 'aprovador')),
        v_motivo, i.colunas, i.versao_id);
    end if;

    update public.reajuste_itens
       set status = case p_acao when 'aprovar' then 'aprovada' else 'dispensada' end,
           decidido_por = auth.uid(), decidido_em = now(), revisao_id = v_rev
     where id = i.id;
    v_feitas := v_feitas + 1;
  end loop;

  if not exists (select 1 from public.reajuste_itens where solicitacao_id = s.id and status = 'pendente') then
    update public.reajuste_solicitacoes set status = 'encerrada', encerrada_em = now() where id = s.id;
  end if;

  return jsonb_build_object('decididas', v_feitas, 'ja_decididas', v_ja);
end;
$$;
revoke all on function public.reajuste_decidir(uuid, uuid[], text) from public, anon;
grant execute on function public.reajuste_decidir(uuid, uuid[], text) to authenticated;

-- ── 4. Rejeitar a sugestão inteira ──────────────────────────────────────────

create or replace function public.reajuste_rejeitar(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.reajuste_solicitacoes;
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

  update public.reajuste_itens
     set status = 'rejeitada', decidido_por = auth.uid(), decidido_em = now()
   where solicitacao_id = s.id and status = 'pendente';
  update public.reajuste_solicitacoes
     set status = 'rejeitada', rejeitada_por = auth.uid(), encerrada_em = now()
   where id = s.id;
end;
$$;
revoke all on function public.reajuste_rejeitar(uuid) from public, anon;
grant execute on function public.reajuste_rejeitar(uuid) to authenticated;

notify pgrst, 'reload schema';
