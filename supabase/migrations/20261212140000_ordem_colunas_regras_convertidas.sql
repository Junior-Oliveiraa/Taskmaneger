-- Recoloca as regras criadas em 20261212120000/130000 na posição original das
-- colunas que substituíram (colunas e regras dividem a mesma numeração).
-- Vivenda do Bosque: Valor do m², Sinal, 12 ... 100 meses.
update sienge_calculo_regras r
   set sort_order = case r.titulo
         when 'Valor do m²' then 1
         when 'Sinal' then 2
         when '12 meses' then 3
         when '24 meses' then 4
         when '36 meses' then 5
         when '48 meses' then 6
         when '60 meses' then 7
         when '100 meses' then 8
       end
 where r.versao_id = 'ae51cbe9-664b-4fce-9400-11d110988e2e'
   and r.titulo in ('Valor do m²','Sinal','12 meses','24 meses','36 meses','48 meses','60 meses','100 meses');

-- Alicante e Martin Sehner: Área, Valor do m², Tipologia, Vagas, Sinal, Financiamento.
update sienge_calculo_regras
   set sort_order = case titulo when 'Sinal' then 4 when 'Financiamento' then 5 end
 where versao_id in ('17ff4db1-0198-43e7-a7b8-3612bbc38475','7b5f6d39-af9c-42d9-ae2f-90863811ed62')
   and titulo in ('Sinal','Financiamento');
