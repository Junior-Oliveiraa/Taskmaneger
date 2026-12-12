-- Colunas digitadas cujo valor é sempre uma fração do valor da unidade passam
-- a ser regras de cálculo (conferido contra todas as unidades; diferença
-- máxima de R$ 0,005). Alicante, Martin Sehner, Green Park, Santé Nord e
-- Vivenda do Bosque (sinal).
do $$
declare
  r record;
  v_proj text;
  v_regra uuid;
begin
  for r in
    select * from (values
      ('6f74977a-241d-4d59-8c03-fb86959b40e4'::uuid, 'sinal',        'Sinal',       1,  30::numeric),
      ('6f74977a-241d-4d59-8c03-fb86959b40e4'::uuid, '12_meses',     '12 meses',    12, 70),
      ('6f74977a-241d-4d59-8c03-fb86959b40e4'::uuid, '24_meses',     '24 meses',    24, 70),
      ('6f74977a-241d-4d59-8c03-fb86959b40e4'::uuid, '36_meses',     '36 meses',    36, 70),
      ('dfccfbba-3fe8-4072-a688-cefa23e6c7ac'::uuid, 'sinal',        'Sinal',       1,  30),
      ('dfccfbba-3fe8-4072-a688-cefa23e6c7ac'::uuid, '12_meses',     '12 meses',    12, 70),
      ('dfccfbba-3fe8-4072-a688-cefa23e6c7ac'::uuid, '24_meses',     '24 meses',    24, 70),
      ('dfccfbba-3fe8-4072-a688-cefa23e6c7ac'::uuid, '36_meses',     '36 meses',    36, 70),
      ('17ff4db1-0198-43e7-a7b8-3612bbc38475'::uuid, 'sinal',        'Sinal',       1,  20),
      ('17ff4db1-0198-43e7-a7b8-3612bbc38475'::uuid, 'financiamento','Financiamento',1, 80),
      ('7b5f6d39-af9c-42d9-ae2f-90863811ed62'::uuid, 'sinal',        'Sinal',       1,  20),
      ('7b5f6d39-af9c-42d9-ae2f-90863811ed62'::uuid, 'financiamento','Financiamento',1, 80),
      ('ae51cbe9-664b-4fce-9400-11d110988e2e'::uuid, 'sinal',        'Sinal',       1,  5)
    ) as t(versao_id, key, titulo, qtd, pct)
  loop
    select project_id into v_proj from sienge_tabela_vendas_versoes where id = r.versao_id;
    if v_proj is null then
      continue;
    end if;

    insert into sienge_calculo_regras
      (project_id, versao_id, titulo, quantidade, operacao, percentual, coluna_base_key, sort_order)
    values
      (v_proj, r.versao_id, r.titulo, r.qtd, 'dividir', r.pct, 'valor_tabela',
       (select coalesce(max(sort_order), 0) + 1 from sienge_calculo_regras where versao_id = r.versao_id))
    returning id into v_regra;

    update sienge_lp_corretor
       set colunas_visiveis = (
             select coalesce(jsonb_agg(case when e = r.key then 'regra:' || v_regra else e end), '[]'::jsonb)
               from jsonb_array_elements_text(colunas_visiveis) e),
           colunas_linha = (
             select coalesce(jsonb_agg(case when e = r.key then 'regra:' || v_regra else e end), '[]'::jsonb)
               from jsonb_array_elements_text(colunas_linha) e)
     where project_id = v_proj;

    update sienge_tabela_vendas
       set campos_extra = campos_extra - r.key
     where versao_id = r.versao_id;

    delete from sienge_tabela_vendas_colunas where versao_id = r.versao_id and key = r.key;

    update sienge_tabela_vendas_versoes
       set colunas_publicadas = (
             select coalesce(jsonb_agg(c), '[]'::jsonb)
               from jsonb_array_elements(colunas_publicadas) c
              where c ->> 'key' <> r.key)
     where id = r.versao_id and colunas_publicadas is not null;
  end loop;
end $$;
