-- Testes da etapa 1 da gamificação. Roda DENTRO de uma transação que é
-- desfeita no fim (rollback): nada fica gravado.
--
-- Uso (na pasta do projeto), DEPOIS de colar as duas migrations no lugar
-- indicado — ou use o arquivo montado pelo Claude, que já as inclui:
--   npx supabase db query --remote --yes -f supabase/dados-teste/gamificacao_etapa1_teste.sql
--
-- Cada verificação que falha interrompe com "FALHOU: ...". Se chegar ao fim,
-- a última consulta mostra "TODOS OS TESTES PASSARAM".

begin;

-- @@MIGRATIONS@@

-- ── Cenário ──────────────────────────────────────────────────────────────────
-- Conta criada pelo cadastro público (sem tipo) e conta de corretor.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'teste-cadastro@example.invalid', '{}', '{}', now(), now()),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'teste-corretor@example.invalid', '{}', '{"tipo":"corretor"}', now(), now()),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'teste-corretor2@example.invalid', '{}', '{"tipo":"corretor"}', now(), now());

insert into public.gam_participantes (id, auth_user_id, cpf, nome, situacao) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', '00000000191', 'Corretor Teste 1', 'ativo'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000b2', '00000000272', 'Corretor Teste 2', 'ativo');
insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate)
  values ('00000000-0000-4000-8000-0000000000d1', 'Teste', '2099-01-01', '2099-03-31', '2099-04-15');
insert into public.gam_lancamentos (participante_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 'etapa', '00000000-0000-4000-8000-0000000000e1', 'visita', 100, 100),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000d1', 'etapa', '00000000-0000-4000-8000-0000000000e2', 'visita', 50, 50);

-- ── 1. Cadastro público nasce sem acesso; corretor não vira usuário ──────────
do $$ begin
  if (select perfil from public.users_profile where id = '00000000-0000-4000-8000-0000000000a1') is distinct from 'sem_acesso' then
    raise exception 'FALHOU 1a: cadastro público não ficou com perfil sem_acesso';
  end if;
  if exists (select 1 from public.users_profile where id = '00000000-0000-4000-8000-0000000000b1') then
    raise exception 'FALHOU 1b: conta de corretor ganhou users_profile';
  end if;
end $$;

-- ── 2. Conta sem acesso não lê nada interno ──────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$ begin
  if public.eh_equipe() then raise exception 'FALHOU 2a: sem_acesso conta como equipe'; end if;
  if exists (select 1 from public.users_profile) then raise exception 'FALHOU 2b: sem_acesso lê users_profile'; end if;
  if exists (select 1 from public.projects) then raise exception 'FALHOU 2c: sem_acesso lê projects'; end if;
  if exists (select 1 from public.whatsapp_outbox) then raise exception 'FALHOU 2d: sem_acesso lê whatsapp_outbox'; end if;
  if exists (select 1 from public.gam_participantes) then raise exception 'FALHOU 2e: sem_acesso lê participantes'; end if;
end $$;

-- ── 3. Corretor vê só o que é dele ───────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$
declare ok boolean;
begin
  if public.eh_equipe() then raise exception 'FALHOU 3a: corretor conta como equipe'; end if;
  if exists (select 1 from public.users_profile) then raise exception 'FALHOU 3b: corretor lê users_profile'; end if;
  if exists (select 1 from public.tasks) then raise exception 'FALHOU 3c: corretor lê tasks'; end if;
  if exists (select 1 from public.comercial_propostas) then raise exception 'FALHOU 3d: corretor lê propostas'; end if;
  if exists (select 1 from public.notifications) then raise exception 'FALHOU 3e: corretor lê notifications'; end if;
  if (select count(*) from public.gam_participantes) <> 1 then raise exception 'FALHOU 3f: corretor não vê só o próprio cadastro'; end if;
  if (select count(*) from public.gam_lancamentos) <> 1 then raise exception 'FALHOU 3g: corretor vê extrato de outro'; end if;
  if (select troca from public.gam_saldos) <> 100 then raise exception 'FALHOU 3h: saldo do corretor errado'; end if;
  if exists (select 1 from public.gam_config) then raise exception 'FALHOU 3i: corretor lê configuração'; end if;
  if not exists (select 1 from public.gam_periodos) then raise exception 'FALHOU 3j: corretor não vê os prazos do período'; end if;

  ok := false;
  begin
    insert into public.gam_lancamentos (participante_id, periodo_id, origem, pontos_ranking, pontos_troca)
    values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 'bonus', 999, 999);
  exception when others then ok := true;
  end;
  if not ok then raise exception 'FALHOU 3k: corretor gravou no extrato'; end if;

  ok := false;
  begin
    perform public.gam_retirar_pontos('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000d1', 1, 1, 'x');
  exception when others then ok := true;
  end;
  if not ok then raise exception 'FALHOU 3l: corretor retirou pontos'; end if;
end $$;
reset role;

-- ── 4. Extrato: imutável, uma vez por etapa, nunca negativo ──────────────────
do $$
declare ok boolean;
begin
  ok := false;
  begin update public.gam_lancamentos set pontos_troca = 1; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 4a: extrato aceitou update'; end if;

  ok := false;
  begin delete from public.gam_lancamentos; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 4b: extrato aceitou delete'; end if;

  ok := false;
  begin
    insert into public.gam_lancamentos (participante_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca)
    values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 'etapa', '00000000-0000-4000-8000-0000000000e1', 'visita', 10, 10);
  exception when unique_violation then ok := true;
  end;
  if not ok then raise exception 'FALHOU 4c: mesma etapa pontuou duas vezes'; end if;

  ok := false;
  begin
    insert into public.gam_lancamentos (participante_id, periodo_id, origem, pontos_troca)
    values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 'resgate', -101);
  exception when others then ok := true;
  end;
  if not ok then raise exception 'FALHOU 4d: resgate deixou saldo negativo'; end if;
end $$;

-- ── 5. Retirada manual pelo administrador: deduz até zerar ───────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'administrador' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_retirar_pontos('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 30, 250, 'Teste: retirada maior que o saldo');
do $$ begin
  if (select troca from public.gam_saldos where participante_id = '00000000-0000-4000-8000-0000000000c1') <> 0 then
    raise exception 'FALHOU 5a: troca não zerou';
  end if;
  if (select ranking from public.gam_saldos where participante_id = '00000000-0000-4000-8000-0000000000c1') <> 70 then
    raise exception 'FALHOU 5b: ranking deveria ficar 70';
  end if;
  if not exists (select 1 from public.gam_auditoria where tabela = 'gam_lancamentos' and acao = 'insert') then
    raise exception 'FALHOU 5c: retirada não foi para a auditoria';
  end if;
  if not public.eh_equipe() or (select count(*) from public.users_profile) = 0 then
    raise exception 'FALHOU 5d: administrador perdeu acesso à equipe';
  end if;
end $$;
reset role;

-- ── 6. Master lê a gamificação; consultoria não ──────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.gam_participantes) < 2 then raise exception 'FALHOU 6a: master não vê participantes'; end if;
  if (select count(*) from public.tasks) = 0 then raise exception 'FALHOU 6b: master perdeu acesso às tarefas'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'consultoria' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if exists (select 1 from public.gam_participantes) then raise exception 'FALHOU 6c: consultoria vê participantes'; end if;
end $$;
reset role;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
