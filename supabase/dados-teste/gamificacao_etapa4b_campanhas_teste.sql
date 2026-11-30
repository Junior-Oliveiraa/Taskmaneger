-- Testes da migração 20261128180000_gamificacao_campanhas. Roda dentro de uma
-- transação desfeita no fim (rollback): nada fica gravado.
-- Cole a migração no lugar indicado (ou use o arquivo montado pelo Claude).

begin;

-- @@MIGRATIONS@@

-- ── Cenário ──────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
select ('00000000-0000-4000-8000-0000000000b' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'teste' || n || '@parceiros.invalid', '{}', '{"tipo":"corretor"}', now(), now()
  from generate_series(1, 4) n;

insert into public.gam_imobiliarias (id, cv_id, nome) values
  ('00000000-0000-4000-8000-0000000000e1', 'teste-e1', 'Imobiliária Teste Um'),
  ('00000000-0000-4000-8000-0000000000e2', 'teste-e2', 'Imobiliária Teste Dois');

insert into public.gam_participantes (id, auth_user_id, cpf, nome, situacao, ativado_em, autoriza_nome_ranking) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', '00000000191', 'Ana Autônoma Teste', 'ativo', now() - interval '200 days', true),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000b2', '00000000272', 'Bruno Corretor Teste', 'ativo', now() - interval '200 days', false),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000b3', '00000000353', 'Carla Dona Teste', 'ativo', now() - interval '200 days', false),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000b4', '00000000434', 'Davi Outra Teste', 'ativo', now() - interval '200 days', false);
insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio) values
  ('00000000-0000-4000-8000-0000000000c1', null, 'corretor', public.gam_hoje() - 300),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', 'corretor', public.gam_hoje() - 300),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000e1', 'dono', public.gam_hoje() - 300),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', 'corretor', public.gam_hoje() - 300);

insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate)
values ('00000000-0000-4000-8000-0000000000d2', 'Teste atual', public.gam_hoje() - 30, public.gam_hoje() + 60, public.gam_hoje() + 75);

select set_config('teste.pa', (select id from public.projects order by id limit 1), true);
select set_config('teste.pb', (select id from public.projects order by id limit 1 offset 1), true);
select set_config('teste.pc', (select id from public.projects order by id limit 1 offset 2), true);

insert into public.gam_premios (id, nome, foto_url, valor_reais, pontos, forma, estoque, ativo) values
  ('00000000-0000-4000-8000-00000000f001', 'Prêmio Campanha Teste', '/x.svg', 1000, null, 'campanha', 3, true);

-- Pontos de etapa já lançados (antes de ativar a campanha 1).
create temporary table t_l (pid uuid, imob uuid, etapa text, proj text, quando timestamptz) on commit drop;
insert into t_l values
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', 'visita', current_setting('teste.pa'), now() - interval '10 days'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', 'visita', current_setting('teste.pb'), now() - interval '10 days' + interval '1 minute'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', 'visita', current_setting('teste.pc'), now() - interval '10 days' + interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', 'visita', current_setting('teste.pb'), now() - interval '15 days'),
  ('00000000-0000-4000-8000-0000000000c1', null, 'visita', current_setting('teste.pa'), now() - interval '10 days');
insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em, project_id)
select pid, imob, '00000000-0000-4000-8000-0000000000d2', 'etapa', gen_random_uuid(), etapa, 10, 10, quando, proj from t_l;

-- Campanha 1: corretores e imobiliárias, empreendimentos A e B, A vale 2x,
-- meta 2 visitas na semana = +30. Terminou ontem.
insert into public.gam_campanhas (id, nome, inicio, fim, classificacoes, empreendimentos, contestacao_dias, regulamento)
values ('00000000-0000-4000-8000-00000000ca01', 'Campanha Teste 1', public.gam_hoje() - 20, public.gam_hoje() - 1,
        array['corretores', 'imobiliarias'], array[current_setting('teste.pa'), current_setting('teste.pb')], 5, 'Regulamento teste');
insert into public.gam_campanha_pesos values ('00000000-0000-4000-8000-00000000ca01', current_setting('teste.pa'), 2);
insert into public.gam_campanha_metas (campanha_id, etapa, quantidade, janela, bonus)
values ('00000000-0000-4000-8000-00000000ca01', 'visita', 2, 'semana', 30);
insert into public.gam_campanha_premios values
  ('00000000-0000-4000-8000-00000000ca01', 'corretores', 1, '00000000-0000-4000-8000-00000000f001'),
  ('00000000-0000-4000-8000-00000000ca01', 'imobiliarias', 1, '00000000-0000-4000-8000-00000000f001');

-- ── 1. Rascunho não dá bônus; ativar processa o passado ──────────────────────
do $$ begin
  if exists (select 1 from public.gam_lancamentos where origem = 'bonus') then raise exception 'FALHOU 1a: rascunho deu bônus'; end if;
  if (select public.fase_campanha(c) from public.gam_campanhas c where id = '00000000-0000-4000-8000-00000000ca01') <> 'rascunho' then
    raise exception 'FALHOU 1b: fase deveria ser rascunho';
  end if;
end $$;

select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if public.gam_campanha_ativar('00000000-0000-4000-8000-00000000ca01') <> 2 then
    raise exception 'FALHOU 1c: ativar deveria creditar 2 bônus (peso e meta)';
  end if;
  if public.gam_campanha_reprocessar('00000000-0000-4000-8000-00000000ca01') <> 0 then
    raise exception 'FALHOU 1d: reprocessar duplicou bônus';
  end if;
end $$;
reset role;
do $$ begin
  if (select sum(pontos_ranking) from public.gam_lancamentos where participante_id = '00000000-0000-4000-8000-0000000000c2' and origem = 'bonus') <> 40 then
    raise exception 'FALHOU 1e: c2 deveria ter 40 de bônus (10 do peso + 30 da meta)';
  end if;
  if exists (select 1 from public.gam_lancamentos where participante_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c4') and origem = 'bonus') then
    raise exception 'FALHOU 1f: autônomo (fora do público) ou c4 (sem meta, sem peso) ganhou bônus';
  end if;
  if (select public.fase_campanha(c) from public.gam_campanhas c where id = '00000000-0000-4000-8000-00000000ca01') <> 'apuracao' then
    raise exception 'FALHOU 1g: campanha encerrada ontem deveria estar em apuração';
  end if;
end $$;

-- ── 2. Regras travadas depois de ativar ──────────────────────────────────────
set local role authenticated;
do $$
declare ok boolean;
begin
  ok := false;
  begin update public.gam_campanhas set inicio = inicio - 1 where id = '00000000-0000-4000-8000-00000000ca01'; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 2a: mudou o início depois de ativar'; end if;
  ok := false;
  begin update public.gam_campanhas set fim = fim - 1 where id = '00000000-0000-4000-8000-00000000ca01'; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 2b: encurtou a campanha ativada'; end if;
  ok := false;
  begin insert into public.gam_campanha_pesos values ('00000000-0000-4000-8000-00000000ca01', current_setting('teste.pc'), 3); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 2c: incluiu peso depois de ativar'; end if;
  ok := false;
  begin delete from public.gam_campanhas where id = '00000000-0000-4000-8000-00000000ca01'; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 2d: excluiu campanha ativada'; end if;
  update public.gam_campanhas set descricao = 'Texto pode mudar' where id = '00000000-0000-4000-8000-00000000ca01';
end $$;
reset role;

-- ── 3. Classificação: base dos empreendimentos + bônus da campanha ───────────
do $$ begin
  -- c2: 10 (A) + 10 (B) + 40 bônus = 60; a visita do empreendimento C fica fora.
  if (select pontos from public.gam_campanha_classificar('00000000-0000-4000-8000-00000000ca01', 'corretores') where posicao = 1) <> 60
     or (select participante_id from public.gam_campanha_classificar('00000000-0000-4000-8000-00000000ca01', 'corretores') where posicao = 1)
        <> '00000000-0000-4000-8000-0000000000c2' then
    raise exception 'FALHOU 3a: c2 deveria liderar com 60';
  end if;
  if (select imobiliaria_id from public.gam_campanha_classificar('00000000-0000-4000-8000-00000000ca01', 'imobiliarias') where posicao = 1)
     <> '00000000-0000-4000-8000-0000000000e1' then
    raise exception 'FALHOU 3b: e1 deveria liderar as imobiliárias';
  end if;
  if exists (select 1 from public.gam_campanha_classificar('00000000-0000-4000-8000-00000000ca01', 'autonomos')) then
    raise exception 'FALHOU 3c: classificação de autônomos numa campanha sem autônomos';
  end if;
end $$;

-- ── 4. Campanha ativa: gatilho do extrato, saldo só ranking e teto ───────────
insert into public.gam_campanhas (id, nome, inicio, fim, classificacoes, bonus_teto, regulamento)
values ('00000000-0000-4000-8000-00000000ca02', 'Campanha Teste 2', public.gam_hoje() - 5, public.gam_hoje() + 10, array['autonomos'], 50, 'Regulamento teste 2');
insert into public.gam_campanha_metas (campanha_id, etapa, quantidade, janela, bonus, saldo)
values ('00000000-0000-4000-8000-00000000ca02', 'venda', 1, 'campanha', 100, 'ranking');
set local role authenticated;
select public.gam_campanha_ativar('00000000-0000-4000-8000-00000000ca02');
reset role;
insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em, project_id)
values ('00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-0000000000d2', 'etapa', gen_random_uuid(), 'venda', 200, 200, now(), current_setting('teste.pa'));
do $$ begin
  if (select pontos_ranking from public.gam_lancamentos where campanha_id = '00000000-0000-4000-8000-00000000ca02') <> 50
     or (select pontos_troca from public.gam_lancamentos where campanha_id = '00000000-0000-4000-8000-00000000ca02') <> 0 then
    raise exception 'FALHOU 4a: bônus deveria ser 50 (teto) só no ranking';
  end if;
  -- A campanha 1 já acabou: a venda de hoje não entra nela.
  if exists (select 1 from public.gam_lancamentos where campanha_id = '00000000-0000-4000-8000-00000000ca01' and participante_id = '00000000-0000-4000-8000-0000000000c1') then
    raise exception 'FALHOU 4b: campanha encerrada creditou bônus';
  end if;
end $$;

-- ── 5. Área do corretor: campanhas do público, aceite, visibilidade ──────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$
declare j jsonb;
begin
  j := public.gam_minhas_campanhas();
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'nome' <> 'Campanha Teste 1' then
    raise exception 'FALHOU 5a: corretor de imobiliária deveria ver só a campanha 1 (%)', j;
  end if;
  if (j -> 0 -> 'minha_posicao' ->> 'posicao')::int <> 1 then raise exception 'FALHOU 5b: posição do c2 deveria ser 1'; end if;
  perform public.gam_aceitar_regulamento('00000000-0000-4000-8000-00000000ca01');
  if not (public.gam_minhas_campanhas() -> 0 ->> 'aceito')::boolean then raise exception 'FALHOU 5c: aceite não registrado'; end if;
  if (select count(*) from public.gam_campanha_classificacao('00000000-0000-4000-8000-00000000ca01', 'corretores')) <> 2 then
    raise exception 'FALHOU 5d: classificação visível deveria ter 2 linhas';
  end if;
  if exists (select 1 from public.gam_campanha_classificacao('00000000-0000-4000-8000-00000000ca01', 'corretores') where nome = 'Davi Outra Teste') then
    raise exception 'FALHOU 5e: nome sem autorização apareceu';
  end if;
  if (select count(*) from public.gam_campanhas) <> 0 then raise exception 'FALHOU 5f: corretor lê gam_campanhas direto'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$
declare j jsonb; ok boolean := false;
begin
  j := public.gam_minhas_campanhas();
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'nome' <> 'Campanha Teste 2' then
    raise exception 'FALHOU 5g: autônomo deveria ver só a campanha 2';
  end if;
  if (j -> 0 -> 'metas' -> 0 ->> 'feito')::int <> 1 then raise exception 'FALHOU 5h: progresso da meta deveria ser 1'; end if;
  begin perform public.gam_campanha_classificacao('00000000-0000-4000-8000-00000000ca01', 'corretores'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 5i: autônomo viu a classificação de corretores'; end if;
end $$;
reset role;

-- ── 6. Resultado prévio, contestação e ganhadores ────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_campanha_resultado_previo('00000000-0000-4000-8000-00000000ca01');
do $$
declare ok boolean := false;
begin
  if (select public.fase_campanha(c) from public.gam_campanhas c where id = '00000000-0000-4000-8000-00000000ca01') <> 'contestacao' then
    raise exception 'FALHOU 6a: fase deveria ser contestação';
  end if;
  begin perform public.gam_campanha_publicar_ganhadores('00000000-0000-4000-8000-00000000ca01'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 6b: publicou ganhadores dentro do prazo de contestação'; end if;
end $$;
reset role;

-- c4 contesta.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b4","role":"authenticated"}', true);
select public.gam_contestar('Faltou uma visita minha.', '00000000-0000-4000-8000-00000000ca01');
do $$ begin
  if (select count(*) from public.gam_minhas_contestacoes() where situacao = 'aberta') <> 1 then raise exception 'FALHOU 6c: contestação não registrada'; end if;
end $$;
reset role;

-- Prazo de contestação acaba (simulado).
update public.gam_campanhas set contestacao_ate = public.gam_hoje() - 1 where id = '00000000-0000-4000-8000-00000000ca01';

select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  begin perform public.gam_campanha_publicar_ganhadores('00000000-0000-4000-8000-00000000ca01'); exception when others then ok := sqlerrm like '%contesta%'; end;
  if not ok then raise exception 'FALHOU 6d: publicou com contestação aberta'; end if;
  perform public.gam_contestacao_responder((select id from public.gam_contestacoes limit 1), 'Conferido: a visita era de outro empreendimento.');
  if public.gam_campanha_publicar_ganhadores('00000000-0000-4000-8000-00000000ca01') <> 2 then
    raise exception 'FALHOU 6e: deveria publicar 2 ganhadores';
  end if;
  ok := false;
  begin
    update public.gam_campanha_premios set posicao = 2 where campanha_id = '00000000-0000-4000-8000-00000000ca01' and tipo = 'corretores';
  exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 6f: alterou prêmio depois de publicar'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c2' and pontos = 0 and campanha_id is not null) then
    raise exception 'FALHOU 6g: prêmio do c2 não foi para resgates';
  end if;
  if not exists (select 1 from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c3' and campanha_id is not null) then
    raise exception 'FALHOU 6h: prêmio da imobiliária não foi para o dono';
  end if;
  if (select public.fase_campanha(c) from public.gam_campanhas c where id = '00000000-0000-4000-8000-00000000ca01') <> 'encerrada' then
    raise exception 'FALHOU 6i: fase deveria ser encerrada';
  end if;
end $$;

-- Recusar prêmio de campanha não mexe em estoque nem cria pontos.
set local role authenticated;
select public.gam_resgate_atualizar(
  (select id from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c3'), 'recusar', 'Teste');
reset role;
do $$ begin
  if (select estoque from public.gam_premios where id = '00000000-0000-4000-8000-00000000f001') <> 3 then
    raise exception 'FALHOU 6j: recusa de prêmio de campanha mexeu no estoque';
  end if;
  if exists (select 1 from public.gam_lancamentos where participante_id = '00000000-0000-4000-8000-0000000000c3') then
    raise exception 'FALHOU 6k: recusa de prêmio de campanha lançou pontos';
  end if;
end $$;

-- Ganhadores aparecem para o corretor, com o próprio nome.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$
declare j jsonb := public.gam_minhas_campanhas();
begin
  if not exists (select 1 from jsonb_array_elements(j -> 0 -> 'ganhadores') g where (g ->> 'eu')::boolean and g ->> 'nome' = 'Bruno Corretor Teste') then
    raise exception 'FALHOU 6l: ganhador não aparece para o corretor';
  end if;
end $$;
reset role;

-- ── 7. Kanban de ponta a ponta continua pontuando (gam_processar_evento) ─────
update public.gam_config set lancamento_em = public.gam_hoje() - 10 where id = 'default';
update public.gam_etapas_pontuacao set ativa = true, pontos = 10 where etapa = 'visita';
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a001', current_setting('teste.pa'), 'Cliente Teste', 'Ana Autônoma Teste', 'visita');
do $$ begin
  if (select project_id from public.gam_lancamentos where proposta_id = '00000000-0000-4000-8000-00000000a001') <> current_setting('teste.pa') then
    raise exception 'FALHOU 7a: ponto do kanban sem empreendimento';
  end if;
end $$;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
