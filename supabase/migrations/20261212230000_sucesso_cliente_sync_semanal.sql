-- =============================================================================
-- Sucesso do Cliente: sincronização com o CV semanal + quando houver venda
-- -----------------------------------------------------------------------------
-- Pedido do usuário (2026-12-12): não precisa ser diária. Roda:
--   1. toda segunda-feira às 06h40 (Brasília);
--   2. quando uma unidade de qualquer Tabela de Vendas (qualquer versão) muda
--      para "vendida".
--
-- A venda só marca sc_sync.pendente_desde (o gatilho nunca impede a mudança de
-- situação). A rotina sc-cvcrm-sync-venda, a cada 15 minutos, chama a edge
-- function se houver pendência: vendas seguidas viram uma chamada só, dentro do
-- limite do CVDW. A edge function limpa a pendência ao terminar bem; com erro,
-- tenta de novo depois de 1 hora.
--
-- O gatilho fica em sienge_tabela_vendas e não no histórico de unidades porque
-- log_sienge_unidade_historico ignora mudanças feitas dentro de outro gatilho
-- (pg_trigger_depth() > 1), e uma venda assim passaria despercebida.
--
-- Reverter: drop trigger sc_venda_tabela on sienge_tabela_vendas;
--   drop function sc_marcar_sync_pendente(), sc_disparar_sync_pendente();
--   cron.unschedule('sc-cvcrm-sync-venda'); reagendar 'sc-cvcrm-sync' em '40 9 * * *';
--   alter table sc_sync drop column pendente_desde.
-- =============================================================================

alter table public.sc_sync add column if not exists pendente_desde timestamptz;

create or replace function public.sc_marcar_sync_pendente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    update public.sc_sync set pendente_desde = coalesce(pendente_desde, now()) where id = 'default';
  exception when others then
    raise warning 'sc_marcar_sync_pendente: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.sc_marcar_sync_pendente() from public, anon, authenticated;

drop trigger if exists sc_venda_tabela on public.sienge_tabela_vendas;
create trigger sc_venda_tabela
  after update of situacao on public.sienge_tabela_vendas
  for each row when (old.situacao is distinct from new.situacao and new.situacao = 'vendida')
  execute function public.sc_marcar_sync_pendente();

-- Chamada pelo cron: dispara a edge function se houver venda pendente e nenhuma
-- sincronização recente em andamento (ou falha há menos de 1 hora).
create or replace function public.sc_disparar_sync_pendente()
returns boolean
language plpgsql
security definer
set search_path = public, net
as $$
declare
  s public.sc_sync%rowtype;
begin
  select * into s from public.sc_sync where id = 'default';
  if s.pendente_desde is null then return false; end if;
  if s.iniciado_em is not null and s.status = 'em_andamento' and s.iniciado_em > now() - interval '15 minutes' then return false; end if;
  if s.iniciado_em is not null and s.status = 'erro' and s.iniciado_em > now() - interval '1 hour' then return false; end if;
  if s.iniciado_em is not null and s.iniciado_em > now() - interval '10 minutes' then return false; end if;

  perform net.http_post(
    url := 'https://quyoeoftqackmrjxpreb.supabase.co/functions/v1/sc-cvcrm-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"origem": "venda"}'::jsonb,
    timeout_milliseconds := 150000
  );
  return true;
end;
$$;
revoke all on function public.sc_disparar_sync_pendente() from public, anon, authenticated;

-- Semanal: segunda-feira às 06h40 (Brasília) = 09h40 UTC.
select cron.unschedule('sc-cvcrm-sync') where exists (select 1 from cron.job where jobname = 'sc-cvcrm-sync');
select cron.schedule('sc-cvcrm-sync', '40 9 * * 1', $cron$
    select net.http_post(
      url := 'https://quyoeoftqackmrjxpreb.supabase.co/functions/v1/sc-cvcrm-sync',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb,
      timeout_milliseconds := 150000
    );
$cron$);

select cron.unschedule('sc-cvcrm-sync-venda') where exists (select 1 from cron.job where jobname = 'sc-cvcrm-sync-venda');
select cron.schedule('sc-cvcrm-sync-venda', '*/15 * * * *', $cron$ select public.sc_disparar_sync_pendente(); $cron$);

notify pgrst, 'reload schema';
