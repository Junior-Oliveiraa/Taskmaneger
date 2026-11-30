-- Testes da migração 20261128140000_funcoes_so_equipe. Roda dentro de uma
-- transação desfeita no fim (rollback): nada fica gravado.
-- Cole a migração no lugar indicado (ou use o arquivo montado pelo Claude).

begin;

-- @@MIGRATIONS@@

-- ── 1. Quem não é da equipe recebe nulo ──────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
do $$
declare v_proj text := (select id from public.projects limit 1);
        v_task uuid := (select id from public.tasks limit 1);
begin
  if public.eh_equipe() then raise exception 'FALHOU 1a: conta sem perfil conta como equipe'; end if;
  if public.comercial_limite_desconto(v_proj) is not null then raise exception 'FALHOU 1b: comercial_limite_desconto'; end if;
  if public.impacto_exclusao_empreendimento(v_proj) is not null then raise exception 'FALHOU 1c: impacto_exclusao_empreendimento'; end if;
  if public.is_task_private(v_task) is not null then raise exception 'FALHOU 1d: is_task_private'; end if;
  if public.marketing_prazo_tarefa(v_task) is not null then raise exception 'FALHOU 1e: marketing_prazo_tarefa'; end if;
  if public.marketing_limite_projeto((select id from public.marketing_projetos limit 1)) is not null then raise exception 'FALHOU 1f: marketing_limite_projeto'; end if;
  if public.marketing_maior_prazo_projeto((select projeto_id from public.marketing_projeto_tarefas limit 1)) is not null then raise exception 'FALHOU 1g: marketing_maior_prazo_projeto'; end if;
end $$;
reset role;

do $$ begin
  if has_function_privilege('authenticated', 'public.lp_corretor_payload(public.sienge_lp_corretor, public.sienge_tabela_vendas_versoes, boolean)', 'execute')
     or has_function_privilege('anon', 'public.lp_corretor_payload(public.sienge_lp_corretor, public.sienge_tabela_vendas_versoes, boolean)', 'execute') then
    raise exception 'FALHOU 1h: lp_corretor_payload continua liberada';
  end if;
end $$;

-- ── 2. A equipe continua recebendo os valores ────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'administrador' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if public.comercial_limite_desconto((select id from public.projects limit 1)) is null then raise exception 'FALHOU 2a: equipe perdeu comercial_limite_desconto'; end if;
  if public.impacto_exclusao_empreendimento((select id from public.projects limit 1)) is null then raise exception 'FALHOU 2b: equipe perdeu impacto_exclusao_empreendimento'; end if;
  if public.is_task_private((select id from public.tasks limit 1)) is null then raise exception 'FALHOU 2c: equipe perdeu is_task_private'; end if;
end $$;
reset role;

-- ── 3. A LP pública da Tabela de Vendas continua abrindo ─────────────────────
select set_config('teste.slug', coalesce((select slug from public.sienge_lp_corretor where slug is not null limit 1), ''), true);
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  if current_setting('teste.slug') <> '' then
    perform public.get_lp_corretor(current_setting('teste.slug'), null);  -- falha se a chamada interna perdeu permissão
  end if;
end $$;
reset role;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
