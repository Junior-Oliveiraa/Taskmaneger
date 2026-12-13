-- Reverte sucesso_cliente_ficticios_carregar.sql: apaga tudo com id negativo
-- (empreendimentos, pessoas, reservas) e o que pendurou neles, inclusive o que
-- for criado pela tela durante o teste (convites, tratativas, regras, visitas,
-- avisos internos e o histórico de auditoria desses registros).
--   npx supabase db query --remote --yes -f supabase/dados-teste/sucesso_cliente_ficticios_reverter.sql

begin;

create temporary table f_ids on commit drop as
  select id::text as id from public.sc_tratativas where idpessoa_cv < 0 or idreserva_cv < 0 or idempreendimento_cv < 0
  union all select id::text from public.sc_visitas_obra where idempreendimento_cv < 0
  union all select id::text from public.sc_tratativa_regras where idempreendimento_cv < 0
  union all select id::text from public.sc_convites where idpessoa_cv < 0 or idreserva_cv < 0
  union all select id::text from public.sc_respostas where idpessoa_cv < 0 or idreserva_cv < 0 or idempreendimento_cv < 0;

delete from public.notifications where type = 'sc_tratativa' and target_id in (select id from f_ids);
delete from public.sc_auditoria
 where registro in (select id from f_ids)
    or (tabela in ('sc_pessoas', 'sc_reservas', 'sc_reserva_pessoas', 'sc_empreendimentos') and registro like '-%');

-- Respostas antes dos convites (levam tratativas, notas, indicações e depoimentos).
delete from public.sc_respostas where idpessoa_cv < 0 or idreserva_cv < 0 or idempreendimento_cv < 0;
delete from public.sc_convites where idpessoa_cv < 0 or idreserva_cv < 0;           -- e as mensagens
delete from public.sc_visitas_obra where idempreendimento_cv < 0;                    -- e as pessoas da visita
delete from public.sc_tratativa_regras where idempreendimento_cv < 0;
delete from public.sc_reservas where idreserva_cv < 0;                               -- vínculos e pendências
delete from public.sc_pessoas where idpessoa_cv < 0;
delete from public.sc_empreendimentos where idempreendimento_cv < 0;

select (select count(*) from public.sc_pessoas where idpessoa_cv < 0) as pessoas,
       (select count(*) from public.sc_reservas where idreserva_cv < 0) as reservas,
       (select count(*) from public.sc_empreendimentos where idempreendimento_cv < 0) as empreendimentos,
       (select count(*) from public.sc_respostas where idpessoa_cv < 0) as respostas;

commit;
