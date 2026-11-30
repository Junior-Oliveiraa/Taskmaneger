-- Testes da migração 20261128170000_gamificacao_loja_rankings. Roda dentro de
-- uma transação desfeita no fim (rollback): nada fica gravado.
-- Cole a migração no lugar indicado (ou use o arquivo montado pelo Claude).

begin;

-- @@MIGRATIONS@@

-- ── Cenário ──────────────────────────────────────────────────────────────────
-- c1 autônomo (autoriza nome); c2 corretor da imobiliária e1 (não autoriza);
-- c3 gerente da e1; c4 corretor da e2. Mais 11 corretores da e1 (x01..x11)
-- para o top 10.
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
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000b3', '00000000353', 'Carla Gerente Teste', 'ativo', now() - interval '200 days', false),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000b4', '00000000434', 'Davi Outra Teste', 'ativo', now() - interval '200 days', false);
insert into public.gam_participantes (id, cpf, nome, situacao, ativado_em)
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, lpad((90000000000 + n)::text, 11, '0'),
       'Extra Teste ' || n, 'ativo', now() - interval '200 days'
  from generate_series(1, 11) n;

insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio) values
  ('00000000-0000-4000-8000-0000000000c1', null, 'corretor', current_date - 300),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', 'corretor', current_date - 300),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000e1', 'gerente', current_date - 300),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', 'corretor', current_date - 300);
insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio)
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-0000000000e1', 'corretor', current_date - 300
  from generate_series(1, 11) n;

-- Períodos: d0 vencido; d1 acabou o acúmulo mas ainda dá para resgatar; d2 atual.
insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate) values
  ('00000000-0000-4000-8000-0000000000d0', 'Teste vencido', current_date - 200, current_date - 110, current_date - 95),
  ('00000000-0000-4000-8000-0000000000d1', 'Teste em resgate', current_date - 100, current_date - 31, current_date + 5),
  ('00000000-0000-4000-8000-0000000000d2', 'Teste atual', current_date - 30, current_date + 60, current_date + 75);

-- Pontos (direto no extrato, como se viessem do kanban).
create temporary table t_l (pid uuid, imob uuid, per uuid, etapa text, pts int, dias int) on commit drop;
insert into t_l values
  ('00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-0000000000d0', 'visita', 30, 150),
  ('00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-0000000000d1', 'em_analise', 80, 50),
  ('00000000-0000-4000-8000-0000000000c1', null, '00000000-0000-4000-8000-0000000000d2', 'visita', 50, 5),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d2', 'em_analise', 150, 10),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', 'venda', 150, 12);
-- Extras: 1000, 990, ... 900 pontos (todos acima do c2).
insert into t_l
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-0000000000e1',
       '00000000-0000-4000-8000-0000000000d2', 'visita', 1010 - n * 10, 3
  from generate_series(1, 11) n;
insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em)
select pid, imob, per, 'etapa', gen_random_uuid(), etapa, pts, pts, now() - make_interval(days => dias) from t_l;

-- Prêmios de teste ativos.
insert into public.gam_premios (id, nome, foto_url, valor_reais, pontos, forma, estoque, ativo) values
  ('00000000-0000-4000-8000-00000000f001', 'Prêmio Teste 100', '/x.svg', 50, 100, 'troca', 1, true),
  ('00000000-0000-4000-8000-00000000f002', 'Prêmio Teste 500', '/x.svg', 250, 500, 'troca', null, true),
  ('00000000-0000-4000-8000-00000000f003', 'Prêmio Só Campanha', '/x.svg', 9000, null, 'campanha', null, true);

-- ── 1. Catálogo de exemplo cadastrado, inativo ───────────────────────────────
do $$ begin
  if (select count(*) from public.gam_premios where nome in ('Copo personalizado', 'Smartphone') and not ativo) <> 2 then
    raise exception 'FALHOU 1a: catálogo de exemplo ausente ou ativo';
  end if;
end $$;

-- ── 2. Corretor: loja sem valor; tabelas internas fechadas ───────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.gam_premios) <> 0 then raise exception 'FALHOU 2a: corretor lê gam_premios (valor em reais)'; end if;
  if (select count(*) from public.gam_loja()) <> 2 then raise exception 'FALHOU 2b: loja deveria ter 2 prêmios trocáveis'; end if;
  if exists (select 1 from public.gam_loja() where nome = 'Prêmio Só Campanha') then raise exception 'FALHOU 2c: prêmio de campanha na loja'; end if;
  if (select count(*) from public.gam_rankings) <> 0 or (select count(*) from public.gam_visibilidade) <> 0 then
    raise exception 'FALHOU 2d: corretor lê rankings/visibilidade direto';
  end if;
end $$;

-- ── 3. Resgate: debita, baixa estoque; sem estoque e sem saldo recusam ───────
select public.gam_resgatar('00000000-0000-4000-8000-00000000f001');
do $$
declare ok boolean;
begin
  if (select sum(troca) from public.gam_meus_saldos()) <> 50 then raise exception 'FALHOU 3a: saldo deveria ser 50'; end if;
  if (select count(*) from public.gam_meus_resgates() where situacao = 'pedido') <> 1 then raise exception 'FALHOU 3b: resgate não aparece'; end if;
  ok := false;
  begin perform public.gam_resgatar('00000000-0000-4000-8000-00000000f001'); exception when others then ok := sqlerrm like '%estoque%'; end;
  if not ok then raise exception 'FALHOU 3c: resgatou sem estoque'; end if;
  ok := false;
  begin perform public.gam_resgatar('00000000-0000-4000-8000-00000000f002'); exception when others then ok := sqlerrm like '%insuficiente%'; end;
  if not ok then raise exception 'FALHOU 3d: resgatou sem saldo'; end if;
  ok := false;
  begin perform public.gam_resgatar('00000000-0000-4000-8000-00000000f003'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 3e: resgatou prêmio só de campanha'; end if;
  ok := false;
  begin perform public.gam_resgate_atualizar((select id from public.gam_meus_resgates() limit 1), 'aprovar'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 3f: corretor aprovou o próprio resgate'; end if;
end $$;
reset role;
do $$ begin
  if (select estoque from public.gam_premios where id = '00000000-0000-4000-8000-00000000f001') <> 0 then raise exception 'FALHOU 3g: estoque não baixou'; end if;
  if (select ranking from public.gam_saldos where participante_id = '00000000-0000-4000-8000-0000000000c2') <> 150 then
    raise exception 'FALHOU 3h: resgate mexeu no ranking';
  end if;
end $$;

-- ── 4. Resgate usa primeiro o período com prazo mais próximo ─────────────────
update public.gam_premios set estoque = 5 where id = '00000000-0000-4000-8000-00000000f001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ begin
  -- d0 vencido não conta: 80 (d1) + 50 (d2) = 130.
  if (select sum(troca) from public.gam_meus_saldos()) <> 130 then raise exception 'FALHOU 4a: saldo disponível deveria ser 130'; end if;
end $$;
select public.gam_resgatar('00000000-0000-4000-8000-00000000f001');
reset role;
do $$ begin
  if (select array_agg(pontos_troca order by periodo_id) from public.gam_lancamentos
       where participante_id = '00000000-0000-4000-8000-0000000000c1' and origem = 'resgate') <> array[-80, -20] then
    raise exception 'FALHOU 4b: deveria tirar 80 do d1 e 20 do d2';
  end if;
end $$;

-- ── 5. Recusa (equipe): devolve pontos e estoque ─────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_resgate_atualizar(
  (select id from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c1'), 'recusar', 'Teste de recusa');
select public.gam_resgate_atualizar(
  (select id from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c2'), 'aprovar');
select public.gam_resgate_atualizar(
  (select id from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c2'), 'entregar');
do $$
declare ok boolean := false;
begin
  begin
    perform public.gam_resgate_atualizar(
      (select id from public.gam_resgates where participante_id = '00000000-0000-4000-8000-0000000000c2'), 'recusar', 'x');
  exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 5a: recusou resgate já entregue'; end if;
  if (select count(*) from public.gam_painel_premios() where valor_ponto is not null) <> 1 then
    raise exception 'FALHOU 5b: painel sem valor do ponto';
  end if;
end $$;
reset role;
do $$ begin
  if (select sum(pontos_troca) from public.gam_lancamentos
       where participante_id = '00000000-0000-4000-8000-0000000000c1'
         and periodo_id in ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2')) <> 130 then
    raise exception 'FALHOU 5c: recusa não devolveu os pontos';
  end if;
  if (select estoque from public.gam_premios where id = '00000000-0000-4000-8000-00000000f001') <> 5 then
    raise exception 'FALHOU 5d: recusa não devolveu o estoque';
  end if;
end $$;

-- Corretor confirma o recebimento.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
select public.gam_confirmar_recebimento((select id from public.gam_meus_resgates() limit 1));
do $$ begin
  if (select situacao from public.gam_meus_resgates() limit 1) <> 'confirmado' then raise exception 'FALHOU 5e: não confirmou'; end if;
  begin
    perform public.gam_painel_premios();
    raise exception 'FALHOU 5f: corretor leu o painel de valores';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── 6. Expiração; recusa depois do limite dá 7 dias ──────────────────────────
-- c4 tem um resgate antigo do período vencido d0, recusado hoje.
insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em)
values ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d0',
        'etapa', gen_random_uuid(), 'visita', 100, 100, now() - interval '150 days');
insert into public.gam_resgates (id, participante_id, premio_id, premio_nome, pontos, pedido_em)
values ('00000000-0000-4000-8000-00000000aa01', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-00000000f001', 'Prêmio Teste 100', 100, now() - interval '100 days');
insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id, ocorrido_em)
values ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d0',
        'resgate', -100, 'Prêmio Teste 100', '00000000-0000-4000-8000-00000000aa01', now() - interval '100 days');
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_resgate_atualizar('00000000-0000-4000-8000-00000000aa01', 'recusar', 'Teste: recusa depois do limite');
reset role;

select public.gam_expirar_pontos();
do $$ begin
  -- c1: 30 pontos do d0 expiram.
  if (select sum(pontos_troca) from public.gam_lancamentos
       where participante_id = '00000000-0000-4000-8000-0000000000c1' and periodo_id = '00000000-0000-4000-8000-0000000000d0') <> 0 then
    raise exception 'FALHOU 6a: pontos vencidos não expiraram';
  end if;
  if not exists (select 1 from public.gam_lancamentos where participante_id = '00000000-0000-4000-8000-0000000000c1' and origem = 'expiracao') then
    raise exception 'FALHOU 6b: sem lançamento de expiração';
  end if;
  -- c4: devolução de hoje ganha 7 dias; não expira.
  if (select sum(pontos_troca) from public.gam_lancamentos
       where participante_id = '00000000-0000-4000-8000-0000000000c4' and periodo_id = '00000000-0000-4000-8000-0000000000d0') <> 100 then
    raise exception 'FALHOU 6c: devolução recente expirou antes dos 7 dias';
  end if;
  if public.gam_prazo_resgate('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000d0') <> current_date + 7 then
    raise exception 'FALHOU 6d: prazo deveria ser hoje + 7';
  end if;
  -- Rodar de novo não duplica.
  if public.gam_expirar_pontos() <> 0 then raise exception 'FALHOU 6e: expiração duplicada'; end if;
end $$;

-- ── 7. Rankings e visibilidade ───────────────────────────────────────────────
insert into public.gam_rankings (id, nome, tipo, inicio, fim, publicado) values
  ('00000000-0000-4000-8000-00000000ab01', 'Teste corretores', 'corretores',   current_date - 100, current_date + 60, true),
  ('00000000-0000-4000-8000-00000000ab02', 'Teste autônomos',  'autonomos',    current_date - 100, current_date + 60, true),
  ('00000000-0000-4000-8000-00000000ab03', 'Teste imobiliárias', 'imobiliarias', current_date - 100, current_date + 60, true),
  ('00000000-0000-4000-8000-00000000ab04', 'Teste rascunho',   'corretores',   current_date - 100, current_date + 60, false);

-- Empate em pontos: c2 (150, proposta) x c4 (150, venda) → c4 na frente.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
do $$
declare ok boolean;
begin
  -- Top 10 + a própria posição (13ª: 11 extras e o c4 à frente).
  if (select count(*) from public.gam_ranking('00000000-0000-4000-8000-00000000ab01')) <> 11 then
    raise exception 'FALHOU 7a: top 10 + própria posição deveria ter 11 linhas (%)',
      (select count(*) from public.gam_ranking('00000000-0000-4000-8000-00000000ab01'));
  end if;
  if (select posicao from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where eu) <> 13 then
    raise exception 'FALHOU 7b: posição do c2 deveria ser 13 (desempate por vendas)';
  end if;
  if (select nome from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where eu) <> 'Bruno Corretor Teste' then
    raise exception 'FALHOU 7c: o próprio nome deveria aparecer';
  end if;
  if exists (select 1 from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where nome like 'Extra Teste%') then
    raise exception 'FALHOU 7d: nome sem autorização apareceu';
  end if;
  if exists (select 1 from public.gam_ranking('00000000-0000-4000-8000-00000000ab01') where participante_id is not null) then
    raise exception 'FALHOU 7e: corretor recebeu ids de outros participantes';
  end if;
  ok := false;
  begin perform public.gam_ranking('00000000-0000-4000-8000-00000000ab02'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 7f: corretor de imobiliária viu o ranking de autônomos'; end if;
  ok := false;
  begin perform public.gam_ranking('00000000-0000-4000-8000-00000000ab04'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 7g: ranking não publicado apareceu'; end if;
  -- Imobiliárias: e1 (soma dos extras + c2) em 1º; e2 depois.
  if (select nome from public.gam_ranking('00000000-0000-4000-8000-00000000ab03') where posicao = 1) <> 'Imobiliária Teste Um' then
    raise exception 'FALHOU 7h: imobiliária errada em 1º';
  end if;
  if not (select eu from public.gam_ranking('00000000-0000-4000-8000-00000000ab03') where posicao = 1) then
    raise exception 'FALHOU 7i: a própria imobiliária não está marcada';
  end if;
  if (select count(*) from public.gam_meus_rankings()) <> 2 then
    raise exception 'FALHOU 7j: corretor de imobiliária deveria ver 2 rankings (%)', (select count(*) from public.gam_meus_rankings());
  end if;
  ok := false;
  begin perform public.gam_minha_equipe(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 7k: corretor viu a equipe'; end if;
end $$;
reset role;

-- Autônomo: vê o ranking de autônomos completo, com o próprio nome.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ begin
  if (select pontos from public.gam_ranking('00000000-0000-4000-8000-00000000ab02') where eu) <> 130 then
    raise exception 'FALHOU 7l: autônomo deveria ter 130 no ranking (80 + 50; resgates não tiram)';
  end if;
end $$;
reset role;

-- Gerente: equipe da imobiliária e ranking completo.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.gam_minha_equipe()) <> 13 then
    raise exception 'FALHOU 7m: equipe da e1 deveria ter 13 pessoas (%)', (select count(*) from public.gam_minha_equipe());
  end if;
  if (select count(*) from public.gam_ranking('00000000-0000-4000-8000-00000000ab01')) <> 13 then
    raise exception 'FALHOU 7n: gerente deveria ver o ranking completo';
  end if;
end $$;
reset role;

-- Equipe com o módulo: vê tudo, inclusive rascunho, com nomes.
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if not exists (select 1 from public.gam_ranking('00000000-0000-4000-8000-00000000ab04') where nome = 'Extra Teste 1') then
    raise exception 'FALHOU 7o: equipe não vê o rascunho com nomes';
  end if;
end $$;
reset role;

-- Conta sem perfil nem participante: nada.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f9","role":"authenticated"}', true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  begin perform public.gam_loja(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FALHOU 8a: conta de fora leu a loja'; end if;
end $$;
reset role;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
