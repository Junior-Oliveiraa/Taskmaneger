-- Reverte 20261213220000_sucesso_cliente_visitas_vistorias_sync.sql: devolve
-- sc_candidatos_interno e sc_salvar_visita às definições originais (20261213120000) e
-- remove tabelas, colunas, gatilho, rotina agendada e bucket novos.
-- ATENÇÃO: apaga status/horário/responsável/presença das visitas, fotos (registros),
-- agendamentos e checklists de vistoria/entrega, vínculos de tarefas e o histórico de
-- sincronizações. As visitas continuam existindo (data, observação e clientes).
-- Arquivos já enviados ao bucket sc-visitas NÃO são apagados por SQL (o bucket só é
-- removido se estiver vazio). As tarefas do Orbit em si não são tocadas.
--   npx supabase db query --remote --yes -f supabase/reversoes/20261213220000_sucesso_cliente_visitas_vistorias_sync_reverter.sql

begin;

select cron.unschedule('sc-visitas') where exists (select 1 from cron.job where jobname = 'sc-visitas');
drop function if exists public.sc_avisar_visitas();
drop function if exists public.sc_salvar_lembrete_visitas(boolean);
drop function if exists public.sc_reprocessar();
drop function if exists public.sc_duplicados(boolean);
drop function if exists public.sc_vincular_tarefa(text, bigint, bigint, uuid, uuid);
drop function if exists public.sc_excluir_inspecao(uuid);
drop function if exists public.sc_salvar_inspecao(uuid, bigint, text, date, time, uuid, text, text, jsonb);
drop function if exists public.sc_excluir_foto_visita(uuid);
drop function if exists public.sc_registrar_foto_visita(uuid, text, text, int, text);
drop function if exists public.sc_salvar_visita(uuid, bigint, date, text, jsonb, time, uuid, text);

-- Definições originais.
create or replace function public.sc_candidatos_interno(p_hoje date)
returns table (
  pesquisa_id uuid, gatilho text, idpessoa_cv bigint, idreserva_cv bigint, idempreendimento_cv bigint,
  evento text, fato date, data_disparo date, email text, situacao text
)
language sql stable
set search_path = public
as $$
  with p as (
    select id, gatilho, prazo_dias, empreendimentos, (ativada_em at time zone 'America/Sao_Paulo')::date as ativada
      from public.sc_pesquisas
     where ativa and gatilho <> 'manual' and ativada_em is not null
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
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'compra'::text as evento, d.compra as fato, d.compra + p.prazo_dias as disparo
      from p join d on p.gatilho = 'contrato' where d.compra is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'vistoria', d.data_vistoria, d.data_vistoria + p.prazo_dias
      from p join d on p.gatilho = 'vistoria' where d.data_vistoria is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           p.gatilho, d.data_chaves, d.data_chaves + p.prazo_dias
      from p join d on p.gatilho in ('chaves', 'pos_entrega', 'um_ano') where d.data_chaves is not null
    union all
    -- Obra: o ciclo mais recente já vencido, enquanto as chaves não foram entregues.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'obra:' || c.k, d.compra, d.compra + c.k * p.prazo_dias
      from p join d on p.gatilho = 'obra'
      cross join lateral (select (p_hoje - d.compra) / p.prazo_dias as k) c
     where d.compra is not null and p.prazo_dias > 0 and c.k >= 1
       and (d.data_chaves is null or d.compra + c.k * p.prazo_dias < d.data_chaves)
    union all
    -- Visita à obra: um dia depois da visita.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'visita:' || v.id, v.data, v.data + 1
      from p
      join public.sc_visitas_obra v on p.gatilho = 'obra'
      join public.sc_visita_pessoas vp on vp.visita_id = v.id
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
           else 'enviar'
         end
    from ev
    join public.sc_pessoas pe on pe.idpessoa_cv = ev.idpessoa_cv
   where (ev.empreendimentos is null or ev.idempreendimento_cv = any(ev.empreendimentos))
     and ev.disparo <= p_hoje
     and ev.disparo >= greatest(ev.ativada, p_hoje - 30)
     and not exists (
       select 1 from public.sc_convites x
        where x.pesquisa_id = ev.id and x.idpessoa_cv = ev.idpessoa_cv
          and coalesce(x.idreserva_cv, 0) = ev.idreserva_cv and x.evento = ev.evento and not x.teste);
$$;
revoke all on function public.sc_candidatos_interno(date) from public, anon, authenticated;


/** Cria ou edita uma visita. p_pessoas: [{idreserva_cv, idpessoa_cv}]. Devolve o id. */
create or replace function public.sc_salvar_visita(p_id uuid, p_idempreendimento bigint, p_data date, p_observacao text, p_pessoas jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  i jsonb;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_data is null or p_data > public.sc_hoje() then
    raise exception 'Informe a data da visita (não pode ser futura).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = p_idempreendimento) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;
  if p_pessoas is null or jsonb_typeof(p_pessoas) <> 'array' or jsonb_array_length(p_pessoas) = 0 then
    raise exception 'Escolha pelo menos um cliente que visitou.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.sc_visitas_obra (idempreendimento_cv, data, observacao, criado_por)
    values (p_idempreendimento, p_data, left(public.sc_texto(p_observacao), 500), auth.uid())
    returning id into v_id;
  else
    if exists (select 1 from public.sc_convites where evento = 'visita:' || v_id and not teste) then
      raise exception 'Esta visita já gerou convites e não pode mais ser alterada.' using errcode = '22023';
    end if;
    update public.sc_visitas_obra
       set idempreendimento_cv = p_idempreendimento, data = p_data, observacao = left(public.sc_texto(p_observacao), 500),
           updated_at = now(), updated_by = auth.uid()
     where id = v_id;
    if not found then raise exception 'Visita não encontrada.' using errcode = 'P0002'; end if;
    delete from public.sc_visita_pessoas where visita_id = v_id;
  end if;

  for i in select value from jsonb_array_elements(p_pessoas) loop
    if not exists (
      select 1 from public.sc_reserva_pessoas rp join public.sc_reservas r on r.idreserva_cv = rp.idreserva_cv
       where rp.idreserva_cv = (i ->> 'idreserva_cv')::bigint and rp.idpessoa_cv = (i ->> 'idpessoa_cv')::bigint
         and r.idempreendimento_cv = p_idempreendimento) then
      raise exception 'Cliente fora deste empreendimento.' using errcode = '22023';
    end if;
    insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv)
    values (v_id, (i ->> 'idreserva_cv')::bigint, (i ->> 'idpessoa_cv')::bigint)
    on conflict do nothing;
  end loop;
  return v_id;
end;
$$;

drop trigger if exists sc_sync_historico on public.sc_sync;
drop function if exists public.sc_sync_historico();

drop table if exists public.sc_tarefa_vinculos;
drop table if exists public.sc_inspecao_itens;
drop table if exists public.sc_inspecoes;
drop table if exists public.sc_visita_fotos;
drop table if exists public.sc_sync_execucoes;

alter table public.sc_visita_pessoas drop constraint if exists sc_visita_pessoas_presenca_check;
alter table public.sc_visita_pessoas drop column if exists presenca;
alter table public.sc_visitas_obra drop constraint if exists sc_visitas_obra_status_check;
alter table public.sc_visitas_obra drop column if exists status, drop column if exists horario,
  drop column if exists responsavel, drop column if exists lembrete_em;
alter table public.sc_config drop column if exists lembrete_visitas;

drop policy if exists sc_visitas_ler on storage.objects;
drop policy if exists sc_visitas_inserir on storage.objects;
drop policy if exists sc_visitas_apagar on storage.objects;
delete from storage.buckets b where b.id = 'sc-visitas' and not exists (select 1 from storage.objects o where o.bucket_id = 'sc-visitas');

do $$
declare f text;
begin
  foreach f in array array['sc_salvar_visita(uuid, bigint, date, text, jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
