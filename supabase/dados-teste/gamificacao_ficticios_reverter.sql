-- Reverte gamificacao_ficticios_carregar.sql: apaga tudo que tem ID com o
-- prefixo 00000000-0000-4000-9000-… e o que foi gerado a partir disso
-- (bônus de campanha, ganhadores e resgates publicados no teste, auditoria).
-- Lançamentos, auditoria e campanha ativada são protegidos por gatilhos; eles
-- são desligados só dentro desta transação e religados antes do commit.

begin;

create temporary table f_part on commit drop as
  select id from public.gam_participantes where id::text like '00000000-0000-4000-9000-%';
create temporary table f_imob on commit drop as
  select id from public.gam_imobiliarias where id::text like '00000000-0000-4000-9000-%';
create temporary table f_lanc on commit drop as
  select id from public.gam_lancamentos
   where participante_id in (select id from f_part)
      or campanha_id = '00000000-0000-4000-9000-000000000501'
      or periodo_id = '00000000-0000-4000-9000-000000000301';
create temporary table f_resg on commit drop as
  select id from public.gam_resgates
   where participante_id in (select id from f_part) or campanha_id = '00000000-0000-4000-9000-000000000501';

alter table public.gam_lancamentos disable trigger gam_lancamentos_imutavel;
alter table public.gam_lancamentos disable trigger gam_auditar;
alter table public.gam_auditoria disable trigger gam_auditoria_imutavel;
alter table public.gam_campanhas disable trigger gam_campanhas_travar;
alter table public.gam_campanhas disable trigger gam_auditar;
alter table public.gam_campanha_metas disable trigger gam_regras_travar;
alter table public.gam_campanha_metas disable trigger gam_auditar;
alter table public.gam_campanha_premios disable trigger gam_regras_travar;
alter table public.gam_campanha_premios disable trigger gam_auditar;
alter table public.gam_campanha_ganhadores disable trigger gam_auditar;
alter table public.gam_resgates disable trigger gam_auditar;
alter table public.gam_contestacoes disable trigger gam_auditar;
alter table public.gam_rankings disable trigger gam_auditar;
alter table public.gam_periodos disable trigger gam_auditar;
alter table public.gam_periodos disable trigger gam_periodos_reprocessar;
alter table public.gam_vinculos disable trigger gam_auditar;
alter table public.gam_participantes disable trigger gam_auditar;
alter table public.gam_imobiliarias disable trigger gam_auditar;

-- Auditoria gerada pela carga e pelo uso do teste.
delete from public.gam_auditoria
 where registro like '00000000-0000-4000-9000-%'
    or (tabela = 'gam_lancamentos' and registro in (select id::text from f_lanc))
    or (tabela = 'gam_resgates' and registro in (select id::text from f_resg))
    or (tabela in ('gam_campanha_metas', 'gam_campanha_premios', 'gam_campanha_ganhadores', 'gam_campanha_pesos')
        and coalesce(depois, antes)->>'campanha_id' = '00000000-0000-4000-9000-000000000501')
    or (tabela in ('gam_vinculos', 'gam_campanha_ganhadores')
        and coalesce(depois, antes)->>'participante_id' like '00000000-0000-4000-9000-%');

delete from public.gam_campanha_ganhadores
 where campanha_id = '00000000-0000-4000-9000-000000000501'
    or participante_id in (select id from f_part) or imobiliaria_id in (select id from f_imob);
update public.gam_lancamentos set resgate_id = null where resgate_id in (select id from f_resg);
delete from public.gam_lancamentos where id in (select id from f_lanc);
delete from public.gam_resgates where id in (select id from f_resg);
delete from public.gam_contestacoes where participante_id in (select id from f_part) or campanha_id = '00000000-0000-4000-9000-000000000501';
delete from public.gam_campanha_aceites where participante_id in (select id from f_part) or campanha_id = '00000000-0000-4000-9000-000000000501';
delete from public.gam_campanha_metas where campanha_id = '00000000-0000-4000-9000-000000000501';
delete from public.gam_campanha_premios where campanha_id = '00000000-0000-4000-9000-000000000501';
delete from public.gam_campanhas where id = '00000000-0000-4000-9000-000000000501';
delete from public.gam_rankings where id::text like '00000000-0000-4000-9000-%';
delete from public.gam_periodos where id = '00000000-0000-4000-9000-000000000301';
delete from public.gam_vinculos where participante_id in (select id from f_part);
delete from public.gam_participantes where id in (select id from f_part);
delete from public.gam_imobiliarias where id in (select id from f_imob);

alter table public.gam_lancamentos enable trigger gam_lancamentos_imutavel;
alter table public.gam_lancamentos enable trigger gam_auditar;
alter table public.gam_auditoria enable trigger gam_auditoria_imutavel;
alter table public.gam_campanhas enable trigger gam_campanhas_travar;
alter table public.gam_campanhas enable trigger gam_auditar;
alter table public.gam_campanha_metas enable trigger gam_regras_travar;
alter table public.gam_campanha_metas enable trigger gam_auditar;
alter table public.gam_campanha_premios enable trigger gam_regras_travar;
alter table public.gam_campanha_premios enable trigger gam_auditar;
alter table public.gam_campanha_ganhadores enable trigger gam_auditar;
alter table public.gam_resgates enable trigger gam_auditar;
alter table public.gam_contestacoes enable trigger gam_auditar;
alter table public.gam_rankings enable trigger gam_auditar;
alter table public.gam_periodos enable trigger gam_auditar;
alter table public.gam_periodos enable trigger gam_periodos_reprocessar;
alter table public.gam_vinculos enable trigger gam_auditar;
alter table public.gam_participantes enable trigger gam_auditar;
alter table public.gam_imobiliarias enable trigger gam_auditar;

-- Conferência: tudo zero.
select 'participantes' as item, count(*) from public.gam_participantes where id::text like '00000000-0000-4000-9000-%'
union all select 'lancamentos do periodo', count(*) from public.gam_lancamentos where periodo_id = '00000000-0000-4000-9000-000000000301'
union all select 'campanha', count(*) from public.gam_campanhas where id = '00000000-0000-4000-9000-000000000501';

commit;
