-- Testes da migração 20261128190000_gamificacao_lp. Roda dentro de uma
-- transação desfeita no fim (rollback): nada fica gravado.

begin;

-- @@MIGRATIONS@@

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
select ('00000000-0000-4000-8000-0000000000b' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'teste' || n || '@parceiros.invalid', '{}', '{"tipo":"corretor"}', now(), now()
  from generate_series(1, 3) n;
insert into public.gam_participantes (id, auth_user_id, cpf, nome, situacao, ativado_em, autoriza_nome_ranking, autoriza_foto_ranking, foto_path) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', '00000000191', 'Ana Teste', 'ativo', now(), true, true, '00000000-0000-4000-8000-0000000000c1/a.webp'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000b2', '00000000272', 'Bruno Teste', 'ativo', now(), false, false, '00000000-0000-4000-8000-0000000000c2/b.webp'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000b3', '00000000353', 'Carla Teste', 'ativo', now(), false, false, null);
insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio)
select id, null, 'corretor', public.gam_hoje() - 100 from public.gam_participantes
 where id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3');
insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate)
values ('00000000-0000-4000-8000-0000000000d2', 'Teste', public.gam_hoje() - 30, public.gam_hoje() + 60, public.gam_hoje() + 75);
insert into public.gam_lancamentos (participante_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em)
select id, '00000000-0000-4000-8000-0000000000d2', 'etapa', gen_random_uuid(), 'visita', 10, 10, now()
  from public.gam_participantes where id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2');
insert into public.gam_rankings (id, nome, tipo, inicio, fim, publicado)
values ('00000000-0000-4000-8000-00000000ab01', 'Teste', 'autonomos', public.gam_hoje() - 30, public.gam_hoje() + 30, true);
insert into public.gam_premios (id, nome, foto_url, valor_reais, pontos, forma, ativo, mostrar_valor_lp) values
  ('00000000-0000-4000-8000-00000000f001', 'Prêmio Com Valor', '/x.svg', 123, 100, 'troca', true, true),
  ('00000000-0000-4000-8000-00000000f002', 'Prêmio Sem Valor', '/x.svg', 456, 200, 'troca', true, false);

-- ── 1. Leitura pública ───────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare j jsonb := public.gam_lp_publica();
begin
  if j -> 'conteudo' -> 'abertura' ->> 'titulo' is null then raise exception 'FALHOU 1a: LP pública sem conteúdo inicial'; end if;
  if jsonb_array_length(j -> 'conteudo' -> 'produtos' -> 'itens') < 1 then raise exception 'FALHOU 1b: produtos iniciais vazios'; end if;
  if (select (p ->> 'valor_estimado')::numeric from jsonb_array_elements(j -> 'premios') p where p ->> 'nome' = 'Prêmio Com Valor') <> 123 then
    raise exception 'FALHOU 1c: valor estimado marcado não apareceu';
  end if;
  if exists (select 1 from jsonb_array_elements(j -> 'premios') p where p ->> 'nome' = 'Prêmio Sem Valor' and p ->> 'valor_estimado' is not null) then
    raise exception 'FALHOU 1d: valor oculto apareceu na LP pública';
  end if;
  begin
    perform 1 from public.gam_lp;
    raise exception 'FALHOU 1e: anônimo leu gam_lp';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── 2. Corretor não lê o rascunho nem publica ────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$
declare ok boolean := false;
begin
  if (select count(*) from public.gam_lp) <> 0 then raise exception 'FALHOU 2a: corretor leu o rascunho'; end if;
  begin perform public.gam_lp_publicar(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 2b: corretor publicou a LP'; end if;
end $$;
reset role;

-- ── 3. Equipe edita o rascunho e publica ─────────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.gam_lp set rascunho = jsonb_set(rascunho, '{abertura,titulo}', '"Título de teste"') where id = 'default';
do $$ begin
  if (select publicado -> 'abertura' ->> 'titulo' from public.gam_lp) = 'Título de teste' then raise exception 'FALHOU 3a: rascunho vazou para o publicado'; end if;
  perform public.gam_lp_publicar();
  if (select publicado -> 'abertura' ->> 'titulo' from public.gam_lp) <> 'Título de teste' then raise exception 'FALHOU 3b: publicar não copiou o rascunho'; end if;
end $$;
reset role;

-- ── 4. Foto: só a própria pasta; os outros veem só quem autorizou ────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$
declare ok boolean := false;
begin
  begin perform public.gam_atualizar_perfil(true, true, '00000000-0000-4000-8000-0000000000c1/x.webp'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 4a: gravou foto na pasta de outro'; end if;
  if not public.gam_foto_liberada('00000000-0000-4000-8000-0000000000c2') then raise exception 'FALHOU 4b: não vê a própria foto'; end if;
  if not public.gam_foto_liberada('00000000-0000-4000-8000-0000000000c1') then raise exception 'FALHOU 4c: não vê foto autorizada'; end if;
  if public.gam_foto_liberada('00000000-0000-4000-8000-0000000000c3') then raise exception 'FALHOU 4d: vê foto não autorizada'; end if;
  -- Ranking: foto de quem autorizou (c1) e a própria (c2).
  if (select foto from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where nome = 'Ana Teste') is null then
    raise exception 'FALHOU 4e: ranking sem a foto autorizada';
  end if;
  if (select foto from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where eu) is null then
    raise exception 'FALHOU 4f: ranking sem a própria foto';
  end if;
  perform public.gam_atualizar_perfil(true, false, '00000000-0000-4000-8000-0000000000c2/nova.webp');
end $$;
reset role;

-- c3 não vê a foto do c2 (que não autorizou) no ranking.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated"}', true);
do $$ begin
  if (select foto from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where nome <> 'Ana Teste' limit 1) is not null then
    raise exception 'FALHOU 4g: foto não autorizada no ranking';
  end if;
  if public.gam_foto_liberada('00000000-0000-4000-8000-0000000000c2') then raise exception 'FALHOU 4h: foto não autorizada liberada'; end if;
end $$;
reset role;
do $$ begin
  if (select foto_path from public.gam_participantes where id = '00000000-0000-4000-8000-0000000000c2') <> '00000000-0000-4000-8000-0000000000c2/nova.webp'
     or (select autoriza_nome_ranking from public.gam_participantes where id = '00000000-0000-4000-8000-0000000000c2') is not true then
    raise exception 'FALHOU 4i: perfil não atualizado';
  end if;
end $$;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
