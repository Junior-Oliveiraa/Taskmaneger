-- =============================================================================
-- Conta nova nasce sem acesso
-- -----------------------------------------------------------------------------
-- O cadastro público do Supabase Auth está ligado e o trigger on_auth_user_created
-- criava o perfil com o padrão 'assistente' — que tem finanças, CRM e tarefas
-- com edição. Qualquer pessoa que se cadastrasse pela API ganhava esse acesso.
--
-- Agora toda conta nova nasce com o perfil 'sem_acesso', que não tem linha em
-- perfis_permissoes: pode_algum() devolve false para tudo, is_admin() e
-- is_permission_level_1() também. A tela de Usuários (edge function
-- admin-users) continua igual: cria a conta e em seguida grava o perfil
-- escolhido pelo administrador.
--
-- Não resolve as políticas que liberam leitura a qualquer usuário logado
-- (users_profile, whatsapp_outbox etc.) — isso fica para a etapa 1 da
-- gamificação (docs/gamificacao.md).
--
-- Reverter (estado anterior):
--   alter table public.users_profile alter column perfil set default 'assistente';
--   handle_new_user sem a coluna perfil no insert (ver 20261112120000).
--   check sem 'sem_acesso' (só depois de trocar o perfil de quem estiver nele).
-- =============================================================================

alter table public.users_profile drop constraint if exists users_profile_perfil_check;
alter table public.users_profile
  add constraint users_profile_perfil_check
  check (perfil in ('administrador', 'master', 'analista', 'assistente', 'financeiro', 'consultoria', 'sem_acesso'));

alter table public.users_profile alter column perfil set default 'sem_acesso';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users_profile (id, name, email, role, perfil)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.email,
    'user',
    'sem_acesso'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
