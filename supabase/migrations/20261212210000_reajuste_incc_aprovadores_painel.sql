-- =============================================================================
-- Reajuste INCC-DI — escolher os aprovadores na Tabela de Vendas
-- -----------------------------------------------------------------------------
-- Painel "Reajuste" da Tabela de Vendas (só administrador): quem recebe a
-- sugestão do dia 1º e decide. Cada aprovador é real (decide e altera preços)
-- ou de teste (só sugestões de teste; nada muda), e pode ficar pausado.
--
-- Reverter: drop de reajuste_aprovadores_painel, reajuste_aprovador_salvar e
-- reajuste_aprovador_remover.
-- =============================================================================

create or replace function public.reajuste_exigir_admin()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.users_profile where id = auth.uid() and perfil = 'administrador') then
    raise exception 'Só um administrador pode escolher os aprovadores do reajuste.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.reajuste_exigir_admin() from public, anon, authenticated;

/** Aprovadores atuais e usuários que podem ser escolhidos. */
create or replace function public.reajuste_aprovadores_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.reajuste_exigir_admin();
  return jsonb_build_object(
    'aprovadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', a.user_id,
               'nome', coalesce(nullif(btrim(u.name), ''), u.email),
               'ativo', a.ativo,
               'teste', a.teste,
               'tem_telefone', length(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g')) >= 10
             ) order by a.teste, coalesce(nullif(btrim(u.name), ''), u.email))
        from public.reajuste_aprovadores a
        join public.users_profile u on u.id = a.user_id), '[]'::jsonb),
    'usuarios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id,
               'nome', coalesce(nullif(btrim(u.name), ''), u.email),
               'tem_telefone', length(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g')) >= 10
             ) order by coalesce(nullif(btrim(u.name), ''), u.email))
        from public.users_profile u
       where coalesce(u.perfil, '') <> 'sem_acesso'
         and not exists (select 1 from public.reajuste_aprovadores a where a.user_id = u.id)), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.reajuste_aprovadores_painel() from public, anon;
grant execute on function public.reajuste_aprovadores_painel() to authenticated;

/** Inclui ou altera um aprovador. */
create or replace function public.reajuste_aprovador_salvar(p_user uuid, p_ativo boolean, p_teste boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.reajuste_exigir_admin();
  if not exists (select 1 from public.users_profile where id = p_user) then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
  insert into public.reajuste_aprovadores (user_id, ativo, teste)
  values (p_user, coalesce(p_ativo, true), coalesce(p_teste, false))
  on conflict (user_id) do update set ativo = excluded.ativo, teste = excluded.teste;
end;
$$;
revoke all on function public.reajuste_aprovador_salvar(uuid, boolean, boolean) from public, anon;
grant execute on function public.reajuste_aprovador_salvar(uuid, boolean, boolean) to authenticated;

create or replace function public.reajuste_aprovador_remover(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.reajuste_exigir_admin();
  delete from public.reajuste_aprovadores where user_id = p_user;
end;
$$;
revoke all on function public.reajuste_aprovador_remover(uuid) from public, anon;
grant execute on function public.reajuste_aprovador_remover(uuid) to authenticated;

notify pgrst, 'reload schema';
