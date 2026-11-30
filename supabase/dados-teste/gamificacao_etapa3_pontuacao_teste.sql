-- Testes da migração 20261128160000_gamificacao_pontuacao. Roda dentro de uma
-- transação desfeita no fim (rollback): nada fica gravado — nem cards, nem
-- pontos, nem mensagens de WhatsApp enfileiradas.
-- Cole a migração no lugar indicado (ou use o arquivo montado pelo Claude).

begin;

-- @@MIGRATIONS@@

-- ── Cenário ──────────────────────────────────────────────────────────────────
-- Participantes: c1 ativou ontem; c2 não ativou; c3 ativou mas está bloqueado.
insert into public.gam_participantes (id, cpf, nome, situacao, ativado_em, bloqueio_motivo) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000191', 'Corretora Teste Ária', 'ativo', now() - interval '1 day', null),
  ('00000000-0000-4000-8000-0000000000c2', '00000000272', 'Corretor Teste Dois', 'pendente', null, null),
  ('00000000-0000-4000-8000-0000000000c3', '00000000353', 'Corretor Teste Três', 'bloqueado', now() - interval '1 day', 'teste');
insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio) values
  ('00000000-0000-4000-8000-0000000000c1', null, 'corretor', current_date - 30),
  ('00000000-0000-4000-8000-0000000000c2', null, 'corretor', current_date - 30),
  ('00000000-0000-4000-8000-0000000000c3', null, 'corretor', current_date - 30);

update public.gam_config set lancamento_em = current_date - 10 where id = 'default';
update public.gam_etapas_pontuacao set ativa = true, pontos = case etapa when 'visita' then 10 when 'em_analise' then 30 else 200 end;

select set_config('teste.proj', (select id from public.projects limit 1), true);

-- ── 1. Sem período: fica pendente; ao cadastrar o período, pontua ────────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a001', current_setting('teste.proj'), 'Cliente Um', 'CORRETORA TESTE ARIA', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a001') <> 'pendente' then
    raise exception 'FALHOU 1a: sem período deveria ficar pendente';
  end if;
end $$;

insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate)
values ('00000000-0000-4000-8000-0000000000d1', 'Teste', current_date - 30, current_date + 60, current_date + 75);
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a001') <> 'pontuado' then
    raise exception 'FALHOU 1b: cadastrar o período não pontuou a pendência (%)',
      (select motivo from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a001');
  end if;
end $$;

-- ── 2. Caminho completo, ida e volta: cada etapa uma vez ─────────────────────
update public.comercial_propostas set etapa = 'realizada'  where id = '00000000-0000-4000-8000-00000000a001';
update public.comercial_propostas set etapa = 'em_analise' where id = '00000000-0000-4000-8000-00000000a001';
update public.comercial_propostas set etapa = 'realizada'  where id = '00000000-0000-4000-8000-00000000a001';
update public.comercial_propostas set etapa = 'em_analise' where id = '00000000-0000-4000-8000-00000000a001';
update public.comercial_propostas set etapa = 'venda'      where id = '00000000-0000-4000-8000-00000000a001';
update public.comercial_propostas set etapa = 'perdido'    where id = '00000000-0000-4000-8000-00000000a001';
do $$ begin
  if (select count(*) from public.gam_lancamentos where proposta_id = '00000000-0000-4000-8000-00000000a001') <> 3 then
    raise exception 'FALHOU 2a: esperava 3 lançamentos (visita, proposta, venda)';
  end if;
  if (select ranking from public.gam_saldos where participante_id = '00000000-0000-4000-8000-0000000000c1') <> 240
     or (select troca from public.gam_saldos where participante_id = '00000000-0000-4000-8000-0000000000c1') <> 240 then
    raise exception 'FALHOU 2b: saldo deveria ser 240 nos dois';
  end if;
end $$;

-- ── 3. Card criado direto como proposta: sem pontos de visita ────────────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a002', current_setting('teste.proj'), 'Cliente Dois', 'Corretora Teste Ária', 'realizada');
update public.comercial_propostas set etapa = 'em_analise' where id = '00000000-0000-4000-8000-00000000a002';
do $$ begin
  if exists (select 1 from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a002' and etapa = 'visita') then
    raise exception 'FALHOU 3a: etapa pulada gerou visita';
  end if;
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a002' and etapa = 'em_analise') <> 'pontuado' then
    raise exception 'FALHOU 3b: proposta não pontuou';
  end if;
end $$;

-- ── 4. Não ativou e bloqueado: não pontuam ───────────────────────────────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa) values
  ('00000000-0000-4000-8000-00000000a003', current_setting('teste.proj'), 'Cliente Três', 'Corretor Teste Dois', 'visita'),
  ('00000000-0000-4000-8000-00000000a004', current_setting('teste.proj'), 'Cliente Quatro', 'Corretor Teste Três', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a003') <> 'nao_pontua' then
    raise exception 'FALHOU 4a: corretor sem conta ativada pontuou';
  end if;
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a004') <> 'nao_pontua' then
    raise exception 'FALHOU 4b: corretor bloqueado pontuou';
  end if;
end $$;

-- ── 5. Corretor fora da lista: pendente; corrigido, pontua ───────────────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a005', current_setting('teste.proj'), 'Cliente Cinco', 'Fulano Que Não Existe', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a005') <> 'pendente' then
    raise exception 'FALHOU 5a: corretor desconhecido deveria ficar pendente';
  end if;
end $$;
update public.comercial_propostas set corretor = 'Corretora Teste Ária' where id = '00000000-0000-4000-8000-00000000a005';
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a005') <> 'pontuado' then
    raise exception 'FALHOU 5b: corrigir o corretor não pontuou';
  end if;
end $$;

-- Trocar o corretor depois de pontuar não move os pontos.
update public.comercial_propostas set corretor = 'Corretor Teste Dois' where id = '00000000-0000-4000-8000-00000000a005';
do $$ begin
  if (select participante_id from public.gam_lancamentos where proposta_id = '00000000-0000-4000-8000-00000000a005')
     <> '00000000-0000-4000-8000-0000000000c1' then
    raise exception 'FALHOU 5c: troca de corretor moveu os pontos';
  end if;
end $$;

-- ── 6. Visita sem empreendimento: pendente; definido, pontua ─────────────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a006', null, 'Cliente Seis', 'Corretora Teste Ária', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a006') <> 'pendente' then
    raise exception 'FALHOU 6a: visita sem empreendimento deveria ficar pendente';
  end if;
end $$;
update public.comercial_propostas set project_id = current_setting('teste.proj') where id = '00000000-0000-4000-8000-00000000a006';
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a006') <> 'pontuado' then
    raise exception 'FALHOU 6b: definir o empreendimento não pontuou';
  end if;
end $$;

-- ── 7. Mesmo cliente com outro corretor pontua (sem regra de 30 dias) ────────
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a007', current_setting('teste.proj'), 'Cliente Um', 'Corretora Teste Ária', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a007') <> 'pontuado' then
    raise exception 'FALHOU 7a: visita repetida do mesmo cliente não pontuou';
  end if;
end $$;

-- ── 8. Etapa desligada e antes do lançamento: não pontuam ────────────────────
update public.gam_etapas_pontuacao set ativa = false where etapa = 'venda';
update public.comercial_propostas set etapa = 'venda' where id = '00000000-0000-4000-8000-00000000a002';
update public.gam_config set lancamento_em = current_date + 1 where id = 'default';
insert into public.comercial_propostas (id, project_id, cliente, corretor, etapa)
values ('00000000-0000-4000-8000-00000000a008', current_setting('teste.proj'), 'Cliente Oito', 'Corretora Teste Ária', 'visita');
do $$ begin
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a002' and etapa = 'venda') <> 'nao_pontua' then
    raise exception 'FALHOU 8a: etapa desligada pontuou';
  end if;
  if (select situacao from public.gam_eventos where proposta_id = '00000000-0000-4000-8000-00000000a008') <> 'nao_pontua' then
    raise exception 'FALHOU 8b: etapa antes do lançamento pontuou';
  end if;
end $$;

-- ── 9. Acesso ────────────────────────────────────────────────────────────────
-- Consultoria (equipe sem o módulo) lê a lista de corretores, mas não os eventos.
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'consultoria' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  if (select count(*) from public.gam_corretores_cv()) = 0 then raise exception 'FALHOU 9a: equipe não lê a lista de corretores'; end if;
  if exists (select 1 from public.gam_eventos) then raise exception 'FALHOU 9b: consultoria lê os eventos'; end if;
  begin perform public.gam_reprocessar_pendentes(); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 9c: consultoria reprocessou a pontuação'; end if;
end $$;
reset role;

-- Conta sem perfil (corretor) não lê a lista.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f9","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.gam_corretores_cv()) <> 0 then raise exception 'FALHOU 9d: conta de fora lê a lista de corretores'; end if;
end $$;
reset role;

-- Formulário público continua respondendo, agora com os corretores do CV.
do $$ begin
  if exists (select 1 from public.comercial_visita_links where ativo) then
    if not ((public.get_form_visita((select token from public.comercial_visita_links where ativo limit 1)) -> 'corretores') ? 'Corretora Teste Ária') then
      raise exception 'FALHOU 9e: formulário público sem os corretores do CV';
    end if;
  end if;
end $$;

-- ── 10. Retirada manual: master e administrador sim; consultoria não ───────
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'master' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.gam_retirar_pontos('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 5, 5, 'Teste: retirada pelo master');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from public.users_profile where perfil = 'consultoria' limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare ok boolean := false;
begin
  begin perform public.gam_retirar_pontos('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 1, 1, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU 10a: consultoria retirou pontos'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.gam_lancamentos where origem = 'ajuste' and motivo = 'Teste: retirada pelo master') then
    raise exception 'FALHOU 10b: master não retirou pontos';
  end if;
end $$;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
