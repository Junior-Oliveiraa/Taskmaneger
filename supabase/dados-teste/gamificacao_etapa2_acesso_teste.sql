-- Testes da migração 20261128150000_gamificacao_acesso. Roda dentro de uma
-- transação desfeita no fim (rollback): nada fica gravado.
-- Cole a migração no lugar indicado (ou use o arquivo montado pelo Claude).

begin;

-- @@MIGRATIONS@@

-- ── Cenário ──────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '00000000191@parceiros.invalid', '{}', '{"tipo":"corretor"}', now(), now()),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '00000000272@parceiros.invalid', '{}', '{"tipo":"corretor"}', now(), now());

insert into public.gam_imobiliarias (id, cv_id, nome) values
  ('00000000-0000-4000-8000-0000000000e1', 'teste-1', 'Imobiliária Teste 1'),
  ('00000000-0000-4000-8000-0000000000e2', 'teste-2', 'Imobiliária Teste 2');
insert into public.gam_participantes (id, auth_user_id, cpf, nome, situacao, ativado_em) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', '00000000191', 'Corretor Teste 1', 'ativo', now()),
  ('00000000-0000-4000-8000-0000000000c2', null, '00000000272', 'Corretor Teste 2', 'pendente', null);
insert into public.gam_vinculos (participante_id, imobiliaria_id, papel) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000e1', 'corretor'),
  ('00000000-0000-4000-8000-0000000000c2', null, 'corretor');

-- ── 1. Corretor ativo vê o próprio cadastro e só a própria imobiliária ───────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ begin
  if public.gam_meu_participante() is null then raise exception 'FALHOU 1a: corretor ativo sem participante'; end if;
  if (select count(*) from public.gam_participantes) <> 1 then raise exception 'FALHOU 1b: corretor não vê só o próprio cadastro'; end if;
  if (select count(*) from public.gam_imobiliarias) <> 1 then raise exception 'FALHOU 1c: corretor não vê só a própria imobiliária'; end if;
  if (select nome from public.gam_imobiliarias) <> 'Imobiliária Teste 1' then raise exception 'FALHOU 1d: imobiliária errada'; end if;
  if exists (select 1 from public.gam_sync) then raise exception 'FALHOU 1e: corretor lê a sincronização'; end if;
end $$;

-- Corretor não chama as funções da equipe.
do $$
declare ok boolean;
begin
  ok := false;
  begin perform public.gam_definir_papel('00000000-0000-4000-8000-0000000000c1', 'dono'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 1f: corretor mudou o próprio papel'; end if;
  ok := false;
  begin perform public.gam_redefinir_acesso('00000000-0000-4000-8000-0000000000c1'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 1g: corretor redefiniu acesso'; end if;
  ok := false;
  begin perform public.gam_login_orfao('x@parceiros.invalid'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 1h: corretor chamou gam_login_orfao'; end if;
  ok := false;
  begin perform 1 from public.gam_tentativas; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 1i: corretor lê gam_tentativas'; end if;
end $$;
reset role;

-- ── 2. Fora do CV: perde o acesso à área ─────────────────────────────────────
update public.gam_participantes set no_cv = false where id = '00000000-0000-4000-8000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ begin
  if public.gam_meu_participante() is not null then raise exception 'FALHOU 2a: fora do CV continua com acesso'; end if;
  if exists (select 1 from public.gam_participantes) then raise exception 'FALHOU 2b: fora do CV lê o cadastro'; end if;
  if exists (select 1 from public.gam_imobiliarias) then raise exception 'FALHOU 2c: fora do CV lê a imobiliária'; end if;
end $$;
reset role;
update public.gam_participantes set no_cv = true where id = '00000000-0000-4000-8000-0000000000c1';

-- ── 3. Master ajusta o papel; autônomo só pode ser corretor ──────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_definir_papel('00000000-0000-4000-8000-0000000000c1', 'gerente');
do $$
declare ok boolean := false;
begin
  if (select papel from public.gam_vinculos where participante_id = '00000000-0000-4000-8000-0000000000c1' and fim is null) <> 'gerente' then
    raise exception 'FALHOU 3a: papel não mudou';
  end if;
  if not (select papel_manual from public.gam_participantes where id = '00000000-0000-4000-8000-0000000000c1') then
    raise exception 'FALHOU 3b: papel_manual não marcado';
  end if;
  begin perform public.gam_definir_papel('00000000-0000-4000-8000-0000000000c2', 'dono'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 3c: autônomo virou dono'; end if;
  if (select count(*) from public.gam_sync) > 1 then raise exception 'FALHOU 3d: gam_sync com mais de uma linha'; end if;
end $$;
reset role;

-- Consultoria não ajusta papel.
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'consultoria' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  begin perform public.gam_definir_papel('00000000-0000-4000-8000-0000000000c1', 'corretor'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 3e: consultoria mudou papel'; end if;
end $$;
reset role;

-- ── 4. Administrador redefine o acesso ───────────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'administrador' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.gam_redefinir_acesso('00000000-0000-4000-8000-0000000000c1');
  if v is distinct from '00000000-0000-4000-8000-0000000000b1' then raise exception 'FALHOU 4a: não devolveu o login'; end if;
  if exists (select 1 from public.gam_participantes where id = '00000000-0000-4000-8000-0000000000c1'
             and (auth_user_id is not null or situacao <> 'pendente' or ativado_em is not null)) then
    raise exception 'FALHOU 4b: participante não voltou a pendente';
  end if;
  if not exists (select 1 from public.gam_auditoria where tabela = 'gam_participantes' and registro = '00000000-0000-4000-8000-0000000000c1'
                 and usuario_id = auth.uid()) then
    raise exception 'FALHOU 4c: redefinição sem auditoria do administrador';
  end if;
end $$;
reset role;

-- O login que ficou sem participante é encontrado (só pela service role).
do $$ begin
  if public.gam_login_orfao('00000000191@parceiros.invalid') is distinct from '00000000-0000-4000-8000-0000000000b1' then
    raise exception 'FALHOU 4d: login órfão não encontrado';
  end if;
  if not has_function_privilege('service_role', 'public.gam_login_orfao(text)', 'execute') then
    raise exception 'FALHOU 4e: service_role sem acesso a gam_login_orfao';
  end if;
end $$;

-- ── 5. Agendamento criado ────────────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'gam-cvcrm-sync') then raise exception 'FALHOU 5a: cron não agendado'; end if;
end $$;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
