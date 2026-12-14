-- Sucesso do Cliente — integração com o CV CRM desativada (2026-12-13), a pedido,
-- para testar o módulo com dados fictícios sem o CV mexer na base.
--  - sc_sync.desativada: a edge function sc-cvcrm-sync recusa qualquer chamada
--    (cron, venda ou botão) enquanto estiver true; a aba Sincronização mostra o aviso.
--  - As rotinas sc-cvcrm-sync (semanal) e sc-cvcrm-sync-venda (15 min) ficam
--    pausadas (cron.alter_job active=false): o agendamento é mantido.
-- Reativar: supabase/reversoes/20261213300000_sucesso_cliente_cv_desativado_reverter.sql

alter table public.sc_sync add column if not exists desativada boolean not null default false;
update public.sc_sync set desativada = true where id = 'default';

select cron.alter_job(jobid, active := false) from cron.job where jobname in ('sc-cvcrm-sync', 'sc-cvcrm-sync-venda');

notify pgrst, 'reload schema';
