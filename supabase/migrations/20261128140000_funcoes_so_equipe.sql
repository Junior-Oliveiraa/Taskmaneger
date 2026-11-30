-- Gamificação, etapa 2 — revisão antes de criar logins de corretor.
--
-- Funções SECURITY DEFINER liberadas a qualquer logado que liam dados internos
-- sem checar quem chama. Com a política so_equipe (20261128130000) as tabelas
-- já estão fechadas para corretor e 'sem_acesso', mas estas funções passam por
-- cima das políticas. Passam a devolver nulo para quem não é da equipe.
--
-- Regra: libera quando há equipe logada (eh_equipe) ou quando não há usuário
-- (auth.uid() nulo: service role, cron, edge functions). As que são chamadas por
-- gatilhos continuam funcionando para a equipe, que é quem dispara o gatilho.
--
-- Reverter: recriar cada função com o corpo antigo (o mesmo, sem o "case").

-- Limite de desconto do empreendimento (usado pelo gatilho comercial_propostas_desconto).
create or replace function public.comercial_limite_desconto(p_project_id text)
returns numeric language sql stable security definer set search_path to 'public' as $$
  select case when auth.uid() is null or public.eh_equipe() then coalesce(
    (select limite_pct from public.comercial_descontos_limite where project_id = p_project_id),
    (select desconto_limite_padrao from public.comercial_metas_config where id = 'default'),
    1.5
  ) end;
$$;

-- Contagens mostradas antes de excluir um empreendimento.
create or replace function public.impacto_exclusao_empreendimento(p_project_id text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when auth.uid() is null or public.eh_equipe() then jsonb_build_object(
    'tarefas',    (select count(*) from public.tasks t where t.project_id = p_project_id),
    'unidades',   (select count(*) from public.sienge_tabela_vendas u where u.project_id = p_project_id),
    'versoes',    (select count(*) from public.sienge_tabela_vendas_versoes v where v.project_id = p_project_id),
    'vendas',     (select count(*) from public.sienge_vendas v where v.project_id = p_project_id),
    'metas',      (select count(*) from public.sienge_project_metas m where m.project_id = p_project_id),
    'temLp',      exists (select 1 from public.sienge_lp_corretor lp where lp.project_id = p_project_id),
    -- Títulos NÃO são apagados: eles se ligam por nome, não por chave. Ficam
    -- órfãos, e é isso que a tela precisa avisar.
    'titulos',    (select count(*) from public.sienge_titles ti
                    where ti.empreendimento = (select name from public.projects where id = p_project_id))
  ) end;
$$;

-- Usada nas políticas de notifications e task_history (já fechadas por so_equipe).
create or replace function public.is_task_private(p_task_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when auth.uid() is null or public.eh_equipe()
    then coalesce((select t.is_private from public.tasks t where t.id = p_task_id), false) end;
$$;

-- Prazos do marketing (usados pelos gatilhos de validação de datas).
create or replace function public.marketing_limite_projeto(p_projeto uuid)
returns date language sql stable security definer set search_path to 'public' as $$
  select pj.data_entrega
    from public.marketing_projetos pj
   where pj.id = p_projeto
     and (auth.uid() is null or public.eh_equipe());
$$;

create or replace function public.marketing_maior_prazo_projeto(p_projeto uuid)
returns date language sql stable security definer set search_path to 'public' as $$
  select max(nullif(left(t.due_date::text, 10), '')::date)
    from public.marketing_projeto_tarefas l
    join public.tasks t on t.id::text = l.task_id::text
   where l.projeto_id = p_projeto
     and (auth.uid() is null or public.eh_equipe());
$$;

create or replace function public.marketing_prazo_tarefa(p_task_id uuid)
returns date language sql stable security definer set search_path to 'public' as $$
  select nullif(left(t.due_date::text, 10), '')::date
    from public.tasks t
   where t.id::text = p_task_id::text
     and (auth.uid() is null or public.eh_equipe());
$$;

-- Montagem interna da LP da Tabela de Vendas: só é chamada por get_lp_corretor e
-- get_lp_corretor_validacao, que rodam como dono da função. Ninguém de fora
-- precisa chamá-la direto.
revoke execute on function public.lp_corretor_payload(public.sienge_lp_corretor, public.sienge_tabela_vendas_versoes, boolean)
  from public, anon, authenticated;
