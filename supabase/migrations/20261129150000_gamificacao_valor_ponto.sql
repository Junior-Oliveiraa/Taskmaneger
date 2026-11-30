-- Valor do ponto fixo do programa (decisão de 29/11/2026: R$ 0,25 por ponto).
--
-- O ponto é a mesma moeda em todos os empreendimentos: o corretor junta pontos
-- de vários produtos e troca no mesmo catálogo. O valor fica em gam_config e o
-- administrador pode ajustar na tela Kanban e períodos.
--
-- Os pontos de cada prêmio de troca deixam de ser digitados: o banco calcula
-- custo ÷ valor do ponto, arredondado para cima (R$ 150 a R$ 0,25 = 600 pontos).
-- Mudar o valor do ponto recalcula todos os prêmios. Resgates já pedidos
-- guardam os pontos do momento e não mudam; saldos dos corretores também não.
--
-- Reversão: drop dos gatilhos gam_premio_pontos e gam_config_valor_ponto, das
-- funções de mesmo nome, da coluna gam_config.valor_ponto, e recriar
-- gam_painel_premios como em 20261128170000.

alter table public.gam_config
  add column if not exists valor_ponto numeric(8, 4) not null default 0.25
  check (valor_ponto > 0);

comment on column public.gam_config.valor_ponto is
  'R$ por ponto, igual para todos os empreendimentos. Pontos dos prêmios = custo ÷ valor_ponto (para cima).';

-- Pontos do prêmio a partir do custo. Prêmio só de campanha não tem pontos.
create or replace function public.gam_premio_pontos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valor numeric;
begin
  select valor_ponto into v_valor from public.gam_config where id = 'default';
  if new.forma = 'campanha' then
    new.pontos := null;
  else
    new.pontos := greatest(1, ceil(new.valor_reais / coalesce(nullif(v_valor, 0), 0.25)))::integer;
  end if;
  return new;
end;
$$;

revoke execute on function public.gam_premio_pontos() from public, anon, authenticated;

drop trigger if exists gam_premio_pontos on public.gam_premios;
create trigger gam_premio_pontos before insert or update on public.gam_premios
  for each row execute function public.gam_premio_pontos();

-- Mudou o valor do ponto: recalcula os pontos de todos os prêmios.
create or replace function public.gam_config_valor_ponto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.valor_ponto is distinct from old.valor_ponto then
    update public.gam_premios set valor_reais = valor_reais;
  end if;
  return new;
end;
$$;

revoke execute on function public.gam_config_valor_ponto() from public, anon, authenticated;

drop trigger if exists gam_config_valor_ponto on public.gam_config;
create trigger gam_config_valor_ponto after update of valor_ponto on public.gam_config
  for each row execute function public.gam_config_valor_ponto();

-- Prêmios já cadastrados passam a seguir o valor do ponto.
update public.gam_premios set valor_reais = valor_reais;

-- Painel de prêmios: o valor do ponto agora é o da configuração (antes era a
-- média dos prêmios ativos). Mesmas colunas de 20261128170000.
create or replace function public.gam_painel_premios()
returns table (valor_ponto numeric, soma_valores numeric, soma_pontos bigint, pontos_em_aberto bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    with pr as (
      select coalesce(sum(valor_reais), 0) as v, coalesce(sum(pontos), 0)::bigint as p
        from public.gam_premios
       where ativo and forma in ('troca', 'ambos') and pontos is not null
    ),
    aberto as (
      select coalesce(sum(s.troca), 0)::bigint as t
        from (
          select l.participante_id, l.periodo_id, sum(l.pontos_troca) as troca
            from public.gam_lancamentos l
           group by l.participante_id, l.periodo_id
          having sum(l.pontos_troca) > 0
        ) s
       where public.gam_prazo_resgate(s.participante_id, s.periodo_id) >= public.gam_hoje()
    )
    select (select c.valor_ponto from public.gam_config c where c.id = 'default'), pr.v, pr.p, aberto.t
      from pr, aberto;
end;
$$;

revoke execute on function public.gam_painel_premios() from public, anon;
grant execute on function public.gam_painel_premios() to authenticated;
