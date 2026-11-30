-- Testes da migração 20261128200000_gamificacao_painel_auditoria. Roda dentro
-- de uma transação desfeita no fim (rollback): nada fica gravado.

begin;

-- @@MIGRATIONS@@

-- Gera um registro de auditoria feito pelo master.
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.gam_config set dias_resgate_apos_fim = dias_resgate_apos_fim + 1 where id = 'default';
do $$
declare j jsonb := public.gam_painel();
begin
  if j -> 'base' ->> 'participantes' is null or jsonb_array_length(j -> 'semanas') <> 12 then
    raise exception 'FALHOU 1a: painel incompleto (%)', j;
  end if;
  if not exists (select 1 from public.gam_auditoria_lista(public.gam_hoje(), public.gam_hoje(), null, 'gam_config', 10)
                  where acao = 'update' and usuario <> 'Sistema') then
    raise exception 'FALHOU 1b: master não vê a própria alteração na auditoria';
  end if;
end $$;
reset role;

-- Analista com o módulo Gamificação (ver) não lê a auditoria.
update public.perfis_permissoes set nivel = 'ver' where perfil = 'analista' and modulo = 'gamificacao';
do $$
declare v uuid := (select id from public.users_profile where perfil = 'analista' limit 1);
begin
  if v is null then return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
end $$;
set local role authenticated;
do $$
declare ok boolean := false;
begin
  if public.pode('gamificacao', 'ver') then
    perform public.gam_painel();  -- painel liberado para quem tem o módulo
    if (select count(*) from public.gam_auditoria) <> 0 then raise exception 'FALHOU 2a: analista leu gam_auditoria'; end if;
    begin perform public.gam_auditoria_lista(); exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'FALHOU 2b: analista listou a auditoria'; end if;
  end if;
end $$;
reset role;

-- Conta de fora: nada.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f9","role":"authenticated"}', true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  begin perform public.gam_painel(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 3a: conta de fora leu o painel'; end if;
end $$;
reset role;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
