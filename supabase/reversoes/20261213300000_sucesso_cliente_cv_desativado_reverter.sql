-- Reativa a integração do Sucesso do Cliente com o CV CRM (desfaz 20261213300000).
-- A coluna sc_sync.desativada fica (false), para a edge function seguir lendo.
-- Depois de reativar, rode "Sincronizar agora" na aba Sincronização.
begin;
update public.sc_sync set desativada = false where id = 'default';
select cron.alter_job(jobid, active := true) from cron.job where jobname in ('sc-cvcrm-sync', 'sc-cvcrm-sync-venda');
commit;
