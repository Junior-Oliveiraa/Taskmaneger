-- Reajuste INCC-DI: a simulação da página do aprovador passa a mostrar também
-- as colunas calculadas que compõem o preço (sinal, mensais, semestrais,
-- financiamento, chaves…; sem o valor do m²), recalculadas sobre o valor reajustado, além das colunas que
-- recebem o índice. Só muda reajuste_detalhe; nada é gravado.

-- Valor numérico de uma coluna da unidade (valor_tabela ou campos_extra).
create or replace function public.reajuste_valor_coluna(p_unidade public.sienge_tabela_vendas, p_key text)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case
    when p_key = 'valor_tabela' then p_unidade.valor_tabela
    when jsonb_typeof(p_unidade.campos_extra -> p_key) = 'number' then (p_unidade.campos_extra ->> p_key)::numeric
    when (p_unidade.campos_extra ->> p_key) ~ '^-?[0-9]+(\.[0-9]+)?$' then (p_unidade.campos_extra ->> p_key)::numeric
  end;
$$;
revoke all on function public.reajuste_valor_coluna(public.sienge_tabela_vendas, text) from public, anon;

-- Mesma conta de calcRegraValor (src/lib/siengeVendasTabela.ts).
create or replace function public.reajuste_calc_regra(p_base numeric, p_percentual numeric, p_quantidade numeric, p_operacao text)
returns numeric
language sql
immutable
as $$
  select case
    when coalesce(p_quantidade, 0) = 0 then 0
    when p_operacao = 'multiplicar' then coalesce(p_base, 0) * p_percentual / 100 * p_quantidade
    else coalesce(p_base, 0) * p_percentual / 100 / p_quantidade
  end;
$$;
revoke all on function public.reajuste_calc_regra(numeric, numeric, numeric, text) from public, anon;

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
        -- a de menor valor da tabela).
        left join lateral (
          select jsonb_build_object(
            'unidade', u.unidade,
            'situacao', u.situacao,
            -- Colunas que recebem o índice.
            'colunas', (
              select jsonb_agg(jsonb_build_object(
                       'key', k.key,
                       'label', case when k.key = 'valor_tabela' then 'Valor da unidade'
                                     else coalesce(col.label, k.key) end,
                       'antes', round(k.antes, 2),
                       'depois', round(public.sienge_reajusta_com_margem(
                                   k.antes, public.sienge_margem_de(u.margens, k.key), s.percentual), 2)
                     ) order by k.ord)
                from (
                  select c.key, c.ord, public.reajuste_valor_coluna(u, c.key) as antes
                    from unnest(i.colunas) with ordinality as c(key, ord)
                ) k
                left join public.sienge_tabela_vendas_colunas col
                       on col.versao_id = i.versao_id and col.key = k.key
            ),
            -- Colunas calculadas (regras de cálculo), refeitas sobre a base
            -- reajustada quando a base é uma das colunas que recebem o índice.
            'calculadas', (
              select jsonb_agg(jsonb_build_object(
                       'key', 'regra:' || r.id,
                       'label', r.titulo,
                       'antes', round(public.reajuste_calc_regra(r.base_antes, r.percentual, r.qtd, r.operacao), 2),
                       'depois', round(public.reajuste_calc_regra(r.base_depois, r.percentual, r.qtd, r.operacao), 2)
                     ) order by r.sort_order, r.titulo)
                from (
                  select rg.id, rg.titulo, rg.sort_order, rg.percentual, rg.operacao,
                         b.base_antes,
                         case when rg.coluna_base_key = any(i.colunas)
                              then public.sienge_reajusta_com_margem(
                                     b.base_antes, public.sienge_margem_de(u.margens, rg.coluna_base_key), s.percentual)
                              else b.base_antes end as base_depois,
                         case when rg.quantidade_coluna_key is not null
                              then public.reajuste_valor_coluna(u, rg.quantidade_coluna_key)
                              else rg.quantidade end as qtd
                    from public.sienge_calculo_regras rg
                    cross join lateral (select public.reajuste_valor_coluna(u, rg.coluna_base_key) as base_antes) b
                   where rg.versao_id = i.versao_id
                     -- Só o que compõe o preço: regra dividida por outra coluna
                     -- (valor do m², pela área) é indicador, não parcela.
                     and rg.quantidade_coluna_key is null
                ) r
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
