-- Vivenda do Bosque: "12 a 100 meses" deixam de ser colunas digitadas e viram
-- regras de cálculo (95% do valor da unidade ÷ nº de parcelas; os 5% restantes
-- são o sinal). Conferido nas 14 unidades: diferença máxima de R$ 0,005 contra
-- os valores digitados.
do $$
declare
  v_proj constant text := 'p-1785019996699';
  v_versao uuid;
  v_n int;
  v_regra uuid;
  v_keys text[] := array['12_meses','24_meses','36_meses','48_meses','60_meses','100_meses'];
  v_key text;
begin
  select id into v_versao from sienge_tabela_vendas_versoes
   where project_id = v_proj and principal;
  if v_versao is null then
    return;
  end if;

  foreach v_key in array v_keys loop
    v_n := split_part(v_key, '_', 1)::int;

    insert into sienge_calculo_regras
      (project_id, versao_id, titulo, quantidade, operacao, percentual, coluna_base_key, sort_order)
    values
      (v_proj, v_versao, v_n || ' meses', v_n, 'dividir', 95, 'valor_tabela',
       (select coalesce(max(sort_order), 0) + 1 from sienge_calculo_regras where versao_id = v_versao))
    returning id into v_regra;

    update sienge_lp_corretor
       set colunas_visiveis = (
             select coalesce(jsonb_agg(case when e = v_key then 'regra:' || v_regra else e end), '[]'::jsonb)
               from jsonb_array_elements_text(colunas_visiveis) e),
           colunas_linha = (
             select coalesce(jsonb_agg(case when e = v_key then 'regra:' || v_regra else e end), '[]'::jsonb)
               from jsonb_array_elements_text(colunas_linha) e)
     where project_id = v_proj;

    update sienge_tabela_vendas
       set campos_extra = campos_extra - v_key
     where versao_id = v_versao;

    delete from sienge_tabela_vendas_colunas where versao_id = v_versao and key = v_key;

    update sienge_tabela_vendas_versoes
       set colunas_publicadas = (
             select coalesce(jsonb_agg(c), '[]'::jsonb)
               from jsonb_array_elements(colunas_publicadas) c
              where c ->> 'key' <> v_key)
     where id = v_versao and colunas_publicadas is not null;
  end loop;
end $$;
