-- =============================================================================
-- Sucesso do Cliente: clientes e dados FICTÍCIOS para entender a lógica no Orbit.
--
-- Tudo tem id negativo (empreendimentos -901..-904, pessoas -1001..-1130,
-- reservas -2001..-2130) e nome terminado em "(fictício)". E-mails em
-- @ficticio.example (domínio reservado, nunca entrega) e celulares com DDD 00.
-- As datas são relativas a hoje (sc_hoje()).
--
-- Não ativa pesquisa, não sai da simulação e não manda nada: só grava histórico
-- (convites, mensagens, respostas, tratativas, visita à obra) como se as
-- pesquisas já rodassem há uns meses. A sincronização com o CV não toca nestes
-- registros (ids que não existem no CV; associados com visto_em no futuro).
--
-- REVERTER ANTES de sair da simulação/ativar pesquisas:
--   npx supabase db query --remote --yes -f supabase/dados-teste/sucesso_cliente_ficticios_reverter.sql
-- =============================================================================

begin;

do $$
begin
  if exists (select 1 from public.sc_empreendimentos where idempreendimento_cv between -999 and -900) then
    raise exception 'Os dados fictícios do Sucesso do Cliente já estão carregados.';
  end if;
end $$;

-- ── Auxiliares (só desta sessão) ─────────────────────────────────────────────

-- n dias atrás (negativo = no futuro).
create function pg_temp.d(n int) returns date
language sql stable as $$ select public.sc_hoje() - n $$;

-- n dias atrás, às h horas (Brasília).
create function pg_temp.t(n int, h numeric default 10) returns timestamptz
language sql stable as $$
  select ((public.sc_hoje() - n)::timestamp + make_interval(secs => (h * 3600)::double precision)) at time zone 'America/Sao_Paulo'
$$;

create function pg_temp.pessoa(p_id bigint, p_nome text, p_email text, p_celular text) returns void
language sql as $$
  insert into public.sc_pessoas (idpessoa_cv, nome, tipo_pessoa, documento_hash, documento_final, email_cv, celular_cv, atualizado_cv_em)
  values (p_id, p_nome || ' (fictício)', 'PF', public.sc_hash_documento(lpad(abs(p_id)::text, 11, '9')),
          right(lpad(abs(p_id)::text, 11, '9'), 3), p_email, p_celular, now());
$$;

-- Reserva vendida com o titular. Datas em "dias atrás"; nulo = sem a data.
create function pg_temp.reserva(p_id bigint, p_emp bigint, p_unidade text, p_cliente bigint, p_venda int,
                                p_vistoria int default null, p_chaves int default null, p_distrato int default null) returns void
language sql as $$
  insert into public.sc_reservas (idreserva_cv, idempreendimento_cv, empreendimento, etapa, bloco, idunidade_cv, unidade,
                                  idcliente_cv, situacao, data_venda, data_contrato, distrato, data_distrato,
                                  data_vistoria, data_chaves, atualizado_cv_em)
  select p_id, p_emp, e.nome, 'ETAPA 01', 'BLOCO ÚNICO', p_id - 1000000, p_unidade, p_cliente,
         case when p_distrato is null then 'Vendida' else 'Distrato' end,
         pg_temp.d(p_venda), pg_temp.d(p_venda - 3), p_distrato is not null, pg_temp.d(p_distrato),
         pg_temp.d(p_vistoria), pg_temp.d(p_chaves), now()
    from public.sc_empreendimentos e where e.idempreendimento_cv = p_emp;
  insert into public.sc_reserva_pessoas (idreserva_cv, idpessoa_cv, papel, visto_em) values (p_id, p_cliente, 'titular', now());
$$;

/**
 * Convite de uma pesquisa pronta, com a mensagem de e-mail e, se respondida, a
 * resposta. p_situacao: respondida | aberta (abriu, não respondeu) | entregue
 * (não abriu) | expirada (abriu, passou dos 15 dias) | falhou (bounce).
 * Devolve o id da resposta (respondida) ou do convite.
 */
create function pg_temp.convite(p_pessoa bigint, p_reserva bigint, p_pesquisa text, p_evento text, p_fase text,
                                p_dias int, p_situacao text, p_nota int default null, p_motivo text default null,
                                p_extra jsonb default '{}', p_origem text default 'automatico') returns uuid
language plpgsql as $$
declare
  p public.sc_pesquisas;
  v public.sc_pesquisa_versoes;
  q jsonb;
  val jsonb;
  v_conv uuid;
  v_resp uuid;
  v_email text;
  v_criado timestamptz := pg_temp.t(p_dias, 9.5);
  v_respondido timestamptz;
  v_aberto timestamptz;
  v_snap jsonb := '[]';
  v_nps int; v_csat int; v_ces int;
begin
  select * into p from public.sc_pesquisas where chave = p_pesquisa;
  select * into v from public.sc_pesquisa_versoes where id = p.versao_atual;
  select coalesce(email_manual, email_cv) into v_email from public.sc_pessoas where idpessoa_cv = p_pessoa;

  if p_situacao = 'respondida' then
    v_respondido := least(v_criado + make_interval(hours => 3 + (abs(p_pessoa)::int % 6) * 7), now() - interval '1 hour');
    v_aberto := v_respondido - interval '4 minutes';
  elsif p_situacao in ('aberta', 'expirada') then
    v_aberto := least(v_criado + interval '5 hours', now() - interval '2 hours');
  end if;

  insert into public.sc_convites (pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, evento, teste, criado_em, expira_em,
                                  aberto_em, respondido_em, origem, data_disparo, fase)
  values (p.id, v.id, p_pessoa, p_reserva, p_evento, false, v_criado, v_criado + interval '15 days',
          v_aberto, v_respondido, p_origem, pg_temp.d(p_dias), p_fase)
  returning id into v_conv;

  if v_email is not null then
    insert into public.sc_mensagens (convite_id, tipo, canal, destino, manual, status, tentativas, erro, provedor_id,
                                     criada_em, enviada_em, entregue_em, aberta_em, clicada_em, falha_em)
    values (v_conv, 'convite', 'email', v_email, p_origem = 'manual',
            case p_situacao when 'respondida' then 'clicada' when 'entregue' then 'entregue' when 'falhou' then 'falhou' else 'aberta' end,
            1,
            case when p_situacao = 'falhou' then 'hard_bounce: o endereço de e-mail não existe' end,
            case when p_situacao <> 'falhou' then 'ficticio-' || v_conv end,
            v_criado, v_criado + interval '1 minute',
            case when p_situacao <> 'falhou' then v_criado + interval '2 minutes' end,
            case when p_situacao = 'respondida' then v_respondido - interval '5 minutes' else v_aberto end,
            case when p_situacao = 'respondida' then v_respondido - interval '4 minutes' end,
            case when p_situacao = 'falhou' then v_criado + interval '2 minutes' end);

    -- Sem resposta depois de 3 dias: um lembrete, com o mesmo link.
    if p_situacao in ('aberta', 'entregue', 'expirada') and v_criado <= now() - interval '3 days' then
      insert into public.sc_mensagens (convite_id, tipo, canal, destino, status, tentativas, provedor_id,
                                       criada_em, enviada_em, entregue_em, aberta_em)
      values (v_conv, 'lembrete', 'email', v_email, case when p_situacao = 'expirada' then 'aberta' else 'entregue' end, 1,
              'ficticio-l-' || v_conv, v_criado + interval '3 days', v_criado + interval '3 days 1 minute',
              v_criado + interval '3 days 2 minutes',
              case when p_situacao = 'expirada' then v_criado + interval '3 days 4 hours' end);
    end if;
  end if;

  if p_situacao <> 'respondida' then return v_conv; end if;

  -- A foto das perguntas e respostas, como sc_responder_pesquisa grava.
  for q in select value from jsonb_array_elements(v.perguntas) loop
    val := case
      when q ->> 'id' = 'nota' then to_jsonb(p_nota)
      when q ->> 'id' = 'motivo' then to_jsonb(p_motivo)
      else p_extra -> (q ->> 'id')
    end;
    if val is null or val = 'null'::jsonb then continue; end if;
    v_snap := v_snap || jsonb_build_array(jsonb_build_object('id', q ->> 'id', 'tipo', q ->> 'tipo', 'titulo', q ->> 'titulo', 'valor', val));
    if q ->> 'tipo' = 'nps' then v_nps := val::text::int;
    elsif q ->> 'tipo' = 'csat' then v_csat := val::text::int;
    elsif q ->> 'tipo' = 'ces' then v_ces := val::text::int; end if;
  end loop;

  insert into public.sc_respostas (convite_id, pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, idempreendimento_cv, teste,
                                   indicador, nota, sentimento, nota_nps, nota_csat, nota_ces, motivo, respostas, respondido_em)
  select v_conv, p.id, v.id, p_pessoa, p_reserva, r.idempreendimento_cv, false,
         p.indicador, p_nota, public.sc_sentimento(p.indicador, p_nota), v_nps, v_csat, v_ces, p_motivo, v_snap, v_respondido
    from public.sc_reservas r where r.idreserva_cv = p_reserva
  returning id into v_resp;
  return v_resp;
end;
$$;

/**
 * Tratativa aberta à mão a partir de uma resposta. p_notas: [{tipo, texto, h}],
 * h = horas depois da abertura. Resolvida: a hora da última nota.
 */
create function pg_temp.tratativa(p_resposta uuid, p_status text, p_responsavel uuid, p_abrir_h int, p_prazo_h int,
                                  p_desfecho text default null, p_notas jsonb default '[]') returns void
language plpgsql as $$
declare
  v_autor uuid := 'f1ae073d-4e48-4fba-a7c2-460452252547';
  r public.sc_respostas;
  v_fase text;
  v_id uuid;
  v_aberta timestamptz;
  v_prazo timestamptz;
  v_resolvida timestamptz;
  n jsonb;
begin
  select * into r from public.sc_respostas where id = p_resposta;
  select fase into v_fase from public.sc_convites where id = r.convite_id;
  v_aberta := least(r.respondido_em + make_interval(hours => p_abrir_h), now() - interval '30 minutes');
  v_prazo := v_aberta + make_interval(hours => p_prazo_h);
  if p_status = 'resolvida' then
    select least(v_aberta + make_interval(hours => max((x ->> 'h')::int)), now() - interval '10 minutes')
      into v_resolvida from jsonb_array_elements(p_notas) x;
  end if;

  insert into public.sc_tratativas (resposta_id, pesquisa_id, idpessoa_cv, idreserva_cv, idempreendimento_cv, fase,
                                    indicador, nota, sentimento, origem, status, responsavel, avisar, prazo, desfecho,
                                    aberta_em, aberta_por, resolvida_em, resolvida_por, atraso_avisado_em, updated_at, updated_by)
  values (r.id, r.pesquisa_id, r.idpessoa_cv, r.idreserva_cv, r.idempreendimento_cv, v_fase,
          r.indicador, r.nota, r.sentimento, 'manual', p_status, p_responsavel, '{}', v_prazo, p_desfecho,
          v_aberta, v_autor, v_resolvida, case when v_resolvida is not null then v_autor end,
          -- Já vencida: marca como avisada para a rotina das :05 não notificar ninguém.
          case when p_status <> 'resolvida' and v_prazo < now() then now() end,
          coalesce(v_resolvida, v_aberta), v_autor)
  returning id into v_id;

  insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
  values (v_id, 'abertura', 'Aberta à mão a partir da nota ' || r.nota || '.'
          || case when p_responsavel is null then ' Sem responsável definido na regra.' else '' end, v_autor, v_aberta);
  for n in select value from jsonb_array_elements(p_notas) loop
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
    values (v_id, n ->> 'tipo', n ->> 'texto', v_autor,
            least(v_aberta + make_interval(hours => (n ->> 'h')::int), now() - interval '10 minutes'));
  end loop;
end;
$$;

-- ── Empreendimentos ──────────────────────────────────────────────────────────
-- Palmeiras: em obra. Mirante: entrega em 20 dias (abre pendências de datas).
-- Vale Verde: entregue há ~9 meses. Parque das Águas: entregue há ~1 ano.

insert into public.sc_empreendimentos (idempreendimento_cv, nome, data_prevista_entrega, atualizado_cv_em) values
  (-901, 'Jardim das Palmeiras (fictício)', pg_temp.d(-560), now()),
  (-902, 'Mirante do Sol (fictício)',       pg_temp.d(-20),  now()),
  (-903, 'Vale Verde (fictício)',           pg_temp.d(280),  now()),
  (-904, 'Parque das Águas (fictício)',     pg_temp.d(400),  now());

-- ── Clientes com história ────────────────────────────────────────────────────

select pg_temp.pessoa(-1001, 'Mariana Costa',        'mariana.costa@ficticio.example',    '(00) 90000-1001');
select pg_temp.pessoa(-1002, 'Ricardo Almeida',      'ricardo.almeida@ficticio.example',  '(00) 90000-1002');
select pg_temp.pessoa(-1003, 'Fernanda Lima',        'fernanda.lima@ficticio.example',    '(00) 90000-1003');
select pg_temp.pessoa(-1004, 'Carlos Eduardo Rocha', 'carlos.rocha@ficticio.example',     '(00) 90000-1004');
select pg_temp.pessoa(-1005, 'Juliana Martins',      'juliana.martins@ficticio.example',  '(00) 90000-1005');
select pg_temp.pessoa(-1006, 'Bruno Carvalho',       'bruno.carvalho@ficticio.example',   '(00) 90000-1006');
select pg_temp.pessoa(-1007, 'Patrícia Gomes',       'patricia.gomes@ficticio.example',   '(00) 90000-1007');
select pg_temp.pessoa(-1008, 'Roberto Nunes',        'roberto.nunes@ficticio.example',    '(00) 90000-1008');
select pg_temp.pessoa(-1009, 'Camila Ribeiro',       'camila.ribeiro@ficticio.example',   '(00) 90000-1009');
select pg_temp.pessoa(-1010, 'André Souza',          'andre.souza@ficticio.example',      '(00) 90000-1010');
select pg_temp.pessoa(-1011, 'Luciana Ferreira',     'luciana.ferreira@ficticio.example', '(00) 90000-1011');
select pg_temp.pessoa(-1012, 'Paula Almeida',        'paula.almeida@ficticio.example',    '(00) 90000-1012');
select pg_temp.pessoa(-1013, 'Marcos Pereira',       'marcos.pereira@ficticio.example',   '(00) 90000-1013');
select pg_temp.pessoa(-1014, 'Sérgio Barbosa',       'sergio.barbosa@ficticio.example',   '(00) 90000-1014');
select pg_temp.pessoa(-1015, 'Tatiane Moreira',      null,                                '(00) 90000-1015');
select pg_temp.pessoa(-1016, 'Eduardo Teixeira',     'eduardo.teixeira@ficticio.example', '(00) 90000-1016');
-- E-mail com erro de digitação: o convite volta (bounce).
select pg_temp.pessoa(-1017, 'Gustavo Ramos',        'gustavo.ramos@ficticio.exmple',     '(00) 90000-1017');
select pg_temp.pessoa(-1018, 'Renata Dias',          'renata.dias@ficticio.example',      '(00) 90000-1018');

update public.sc_pessoas set descadastrado_em = pg_temp.t(200, 15), descadastro_origem = 'link' where idpessoa_cv = -1014;
update public.sc_pessoas set bloqueado = true, bloqueio_motivo = 'Pediu para não receber pesquisas (fictício).' where idpessoa_cv = -1016;

--                    reserva  emp   unidade    cliente  venda  vistoria chaves distrato
select pg_temp.reserva(-2001, -901, '101',      -1001,   40);
select pg_temp.reserva(-2002, -901, '204',      -1002,   25);
select pg_temp.reserva(-2003, -901, '305',      -1003,   200);
select pg_temp.reserva(-2004, -901, '402',      -1004,   210);
select pg_temp.reserva(-2005, -902, '702',      -1005,   720,   6);
select pg_temp.reserva(-2006, -902, '801',      -1006,   690,   5);
select pg_temp.reserva(-2007, -902, '903',      -1007,   610);
select pg_temp.reserva(-2008, -903, '1203',     -1008,   900,   280,     270);
select pg_temp.reserva(-2009, -903, '1504',     -1009,   880,   278,     268);
select pg_temp.reserva(-2010, -904, 'Casa 14',  -1010,   1100,  385,     380);
select pg_temp.reserva(-2011, -904, 'Casa 22',  -1011,   1090,  372,     367);
select pg_temp.reserva(-2013, -901, '603',      -1013,   160,   null,    null,  60);
select pg_temp.reserva(-2014, -903, '702',      -1014,   870,   280,     272);
select pg_temp.reserva(-2015, -901, '106',      -1015,   12);
select pg_temp.reserva(-2016, -903, '304',      -1016,   860,   275,     266);
select pg_temp.reserva(-2017, -902, '1001',     -1017,   650);
select pg_temp.reserva(-2018, -901, '502',      -1008,   70);
select pg_temp.reserva(-2019, -904, 'Casa 31',  -1018,   1120,  400,     395);

-- Cônjuge do Ricardo: associado não recebe pesquisa por padrão. visto_em no
-- futuro para a sincronização não o marcar como "saiu da reserva".
insert into public.sc_reserva_pessoas (idreserva_cv, idpessoa_cv, papel, tipo_associacao, visto_em)
values (-2002, -1012, 'associado', 'Cônjuge', '2099-01-01');

do $$
declare
  v_autor uuid := 'f1ae073d-4e48-4fba-a7c2-460452252547';
  r uuid;
  v_visita uuid;
begin
  -- Mariana: promotora na compra, indicou dois amigos.
  r := pg_temp.convite(-1001, -2001, 'compra', 'compra', 'compra', 33, 'respondida', 10,
                       'O corretor foi muito atencioso e explicou cada detalhe da compra.');
  insert into public.sc_indicacoes (resposta_id, nome, celular, email, status, criado_em)
  select r, x.nome, x.cel, x.email, x.status, respondido_em + interval '2 minutes'
    from public.sc_respostas, (values ('Rafael Costa (fictício)', '(00) 90000-2001', null, 'nova'),
                                      ('Lívia Prado (fictício)', null, 'livia.prado@ficticio.example', 'contatada')) x(nome, cel, email, status)
   where id = r;

  -- Ricardo: detrator na compra; tratativa resolvida.
  r := pg_temp.convite(-1002, -2002, 'compra', 'compra', 'compra', 18, 'respondida', 3,
                       'A assinatura do contrato demorou e ninguém me explicou como fica o financiamento.');
  perform pg_temp.tratativa(r, 'resolvida', v_autor, 2, 48,
    'Cliente recebeu o cronograma do financiamento e o contato do correspondente bancário; disse que agora está tranquilo.',
    jsonb_build_array(
      jsonb_build_object('tipo', 'status', 'texto', 'Status: Aberta → Em andamento', 'h', 3),
      jsonb_build_object('tipo', 'nota', 'texto', 'Liguei para o cliente. Ele não tinha recebido o cronograma do financiamento; mandei por e-mail.', 'h', 5),
      jsonb_build_object('tipo', 'status', 'texto', 'Status: Em andamento → Resolvida. Cliente recebeu o cronograma do financiamento e o contato do correspondente bancário; disse que agora está tranquilo.', 'h', 26)));

  -- Visita à obra do Palmeiras com Fernanda e Carlos.
  insert into public.sc_visitas_obra (idempreendimento_cv, data, observacao, criado_por, updated_by)
  values (-901, pg_temp.d(10), 'Visita guiada à torre e ao decorado (fictícia).', v_autor, v_autor)
  returning id into v_visita;
  insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv) values (v_visita, -2003, -1003), (v_visita, -2004, -1004);

  -- Fernanda: detratora no ciclo da obra; tratativa em andamento, dentro do prazo.
  r := pg_temp.convite(-1003, -2003, 'obra', 'obra:1', 'obra', 20, 'respondida', 6,
                       'Faz semanas que não vejo movimento na obra e as notícias são raras.');
  perform pg_temp.tratativa(r, 'em_andamento', v_autor, 1, 600, null,
    jsonb_build_array(
      jsonb_build_object('tipo', 'status', 'texto', 'Status: Aberta → Em andamento', 'h', 2),
      jsonb_build_object('tipo', 'nota', 'texto', 'Convidei a cliente para a visita guiada à obra. Ela confirmou presença.', 'h', 4),
      jsonb_build_object('tipo', 'nota', 'texto', 'Cliente foi à visita. Falta mandar o relatório mensal de fotos que ela pediu.', 'h', 240)));
  -- A pesquisa da visita saiu, mas ela ainda não abriu.
  perform pg_temp.convite(-1003, -2003, 'obra', 'visita:' || v_visita, 'obra', 9, 'entregue');

  -- Carlos: neutro no ciclo da obra; promotor depois da visita.
  perform pg_temp.convite(-1004, -2004, 'obra', 'obra:1', 'obra', 30, 'respondida', 8,
                          'Gostaria de receber fotos da obra com mais frequência.');
  perform pg_temp.convite(-1004, -2004, 'obra', 'visita:' || v_visita, 'obra', 9, 'respondida', 9,
                          'A visita foi muito bem organizada, deu para ver tudo de perto.');

  -- Juliana: obra em junho; vistoria ruim há 4 dias; tratativa SEM responsável e vencida.
  perform pg_temp.convite(-1005, -2005, 'obra', 'obra:3', 'obra', 180, 'respondida', 7,
                          'A obra está andando, mas a comunicação poderia ser melhor.');
  r := pg_temp.convite(-1005, -2005, 'vistoria', 'vistoria', 'vistoria', 4, 'respondida', 2,
                       'Encontrei vários acabamentos com defeito e a equipe não anotou tudo na vistoria.');
  perform pg_temp.tratativa(r, 'aberta', null, 2, 48);

  -- Bruno: vistoria nota máxima.
  perform pg_temp.convite(-1006, -2006, 'vistoria', 'vistoria', 'vistoria', 3, 'respondida', 5,
                          'Equipe atenciosa e unidade impecável.');

  -- Patrícia: abriu a pesquisa da obra e não respondeu; o link expirou.
  perform pg_temp.convite(-1007, -2007, 'obra', 'obra:3', 'obra', 70, 'expirada');

  -- Gustavo: e-mail errado, o convite voltou.
  perform pg_temp.convite(-1017, -2017, 'obra', 'obra:3', 'obra', 110, 'falhou');

  -- Roberto: chaves com depoimento, pós-entrega, e uma 2ª unidade no Palmeiras.
  r := pg_temp.convite(-1008, -2008, 'chaves', 'chaves', 'entregue', 263, 'respondida', 10,
                       'Recebi o apartamento no prazo e com tudo funcionando.');
  insert into public.sc_depoimentos (resposta_id, texto, autoriza_publicar, criado_em)
  select r, 'Comprar foi tranquilo do começo ao fim. A entrega foi no prazo e a equipe esteve sempre disponível. (depoimento fictício)',
         true, respondido_em + interval '3 minutes'
    from public.sc_respostas where id = r;
  perform pg_temp.convite(-1008, -2008, 'pos_entrega', 'pos_entrega', 'entregue', 180, 'respondida', 9, 'Tudo certo até agora.');
  perform pg_temp.convite(-1008, -2018, 'compra', 'compra', 'compra', 63, 'respondida', 9,
                          'Já é a minha segunda compra; o processo foi rápido.');

  -- Camila: chaves neutra; pós-entrega detratora (tratativa resolvida); assistência técnica (envio manual).
  perform pg_temp.convite(-1009, -2009, 'chaves', 'chaves', 'entregue', 261, 'respondida', 7,
                          'Gostei do apartamento, mas a entrega das chaves atrasou dois dias.');
  r := pg_temp.convite(-1009, -2009, 'pos_entrega', 'pos_entrega', 'entregue', 178, 'respondida', 4,
                       'Infiltração no banheiro desde a entrega e o reparo está demorando.');
  perform pg_temp.tratativa(r, 'resolvida', v_autor, 4, 48,
    'Reparo da infiltração feito pela assistência técnica; a cliente confirmou que resolveu.',
    jsonb_build_array(
      jsonb_build_object('tipo', 'status', 'texto', 'Status: Aberta → Em andamento', 'h', 1),
      jsonb_build_object('tipo', 'nota', 'texto', 'Chamado de assistência aberto e visita técnica marcada.', 'h', 2),
      jsonb_build_object('tipo', 'nota', 'texto', 'Técnico refez a impermeabilização do box.', 'h', 30),
      jsonb_build_object('tipo', 'status', 'texto', 'Status: Em andamento → Resolvida. Reparo da infiltração feito pela assistência técnica; a cliente confirmou que resolveu.', 'h', 40)));
  perform pg_temp.convite(-1009, -2009, 'assistencia', 'chamado:4521', 'entregue', 150, 'respondida', 6,
                          'O técnico veio no dia combinado e resolveu rápido.', '{"satisfacao": 5}', 'manual');

  -- Sérgio: não respondeu a pesquisa das chaves e depois se descadastrou (não recebe mais nada).
  perform pg_temp.convite(-1014, -2014, 'chaves', 'chaves', 'entregue', 265, 'entregue');

  -- André: um ano de entrega, promotor com indicação (e a pesquisa das chaves, há mais de um ano).
  perform pg_temp.convite(-1010, -2010, 'chaves', 'chaves', 'entregue', 373, 'respondida', 10, 'Entrega perfeita.');
  r := pg_temp.convite(-1010, -2010, 'um_ano', 'um_ano', 'entregue', 15, 'respondida', 9,
                       'Um ano morando aqui e só tenho elogios.');
  insert into public.sc_indicacoes (resposta_id, nome, celular, status, criado_em)
  select r, 'Marcelo Souza (fictício)', '(00) 90000-2010', 'nova', respondido_em + interval '2 minutes'
    from public.sc_respostas where id = r;

  -- Luciana: um ano de entrega, detratora há 2 dias; tratativa aberta, dentro do prazo.
  r := pg_temp.convite(-1011, -2011, 'um_ano', 'um_ano', 'entregue', 2, 'respondida', 2,
                       'A área de lazer do condomínio está com problemas desde a entrega e ninguém resolve.');
  perform pg_temp.tratativa(r, 'aberta', v_autor, 1, 48);

  -- Renata: abriu a pesquisa de um ano, recebeu o lembrete e deixou expirar.
  perform pg_temp.convite(-1018, -2019, 'um_ano', 'um_ano', 'entregue', 30, 'expirada');

  -- Marcos: respondeu a compra e depois fez distrato (a resposta continua no histórico).
  perform pg_temp.convite(-1013, -2013, 'compra', 'compra', 'compra', 153, 'respondida', 5,
                          'Achei as condições de pagamento pouco flexíveis.');
end $$;

-- ── Mais 30 clientes, para o painel ter volume por mês ───────────────────────

do $$
declare
  nomes text[] := array['Ana', 'Beatriz', 'Caio', 'Daniel', 'Elisa', 'Felipe', 'Gabriela', 'Henrique', 'Isabela', 'João',
                        'Karina', 'Leonardo', 'Manuela', 'Nicolas', 'Olívia', 'Pedro', 'Rafaela', 'Rodrigo', 'Sabrina', 'Thiago',
                        'Úrsula', 'Vinícius', 'Yasmin', 'Wagner', 'Larissa', 'Mateus', 'Natália', 'Otávio', 'Priscila', 'Samuel'];
  sobrenomes text[] := array['Araújo', 'Batista', 'Cardoso', 'Duarte', 'Esteves', 'Freitas', 'Guimarães', 'Holanda', 'Moura', 'Jardim',
                             'Lopes', 'Macedo', 'Nogueira', 'Oliveira', 'Pinto', 'Queiroz', 'Rezende', 'Santana', 'Tavares', 'Vasconcelos',
                             'Xavier', 'Zanetti', 'Brito', 'Cunha', 'Dantas', 'Farias', 'Leal', 'Monteiro', 'Peixoto', 'Sales'];
  notas int[] := array[10, 9, 8, 10, 6, 9, 10, 7, 9, 3, 10, 8, 9, 10, 5, 9, 10, 9, 7, 10, 4, 9, 10, 8, 9, 6, 10, 9, 8, 10];
  bons text[] := array['Atendimento excelente do começo ao fim.', 'Equipe sempre disponível para tirar dúvidas.',
                       'Cumpriram tudo o que foi prometido.', 'Acabamento de qualidade.', null];
  medios text[] := array['Bom, mas a comunicação pode melhorar.', 'Demoraram um pouco para responder.', null];
  ruins text[] := array['Prometeram uma coisa e entregaram outra.', 'Muita demora para resolver os problemas.',
                        'Não recebo notícias da obra.'];
  i int; pid bigint; rid bigint; emp int; nome text; email text;
  venda int; chaves int; dias int; k int; sit text; nota int; mot text; pesq text; evento text; fase text;
begin
  for i in 1..30 loop
    pid := -1100 - i;
    rid := -2100 - i;
    nome := nomes[i] || ' ' || sobrenomes[i];
    email := translate(lower(nomes[i] || '.' || sobrenomes[i]), 'áàãâéêíóôõúüç', 'aaaaeeiooouuc') || '@ficticio.example';
    perform pg_temp.pessoa(pid, nome, email, '(00) 9' || lpad((1100 + i)::text, 4, '0') || '-0000');
    emp := (i - 1) % 4;

    if emp = 0 then          -- Palmeiras, em obra: pesquisa da compra.
      venda := 8 + (i * 23) % 160;
      perform pg_temp.reserva(rid, -901, (100 * (1 + i % 9) + i % 4 + 1)::text, pid, venda);
      pesq := 'compra'; evento := 'compra'; fase := 'compra'; dias := venda - 7;
    elsif emp = 1 then       -- Mirante, perto da entrega: ciclo da obra (180 dias).
      venda := 560 + (i * 13) % 170;
      perform pg_temp.reserva(rid, -902, (100 * (1 + i % 9) + i % 4 + 1)::text, pid, venda);
      k := (venda - 1) / 180;
      pesq := 'obra'; evento := 'obra:' || k; fase := 'obra'; dias := venda - 180 * k;
    elsif emp = 2 then       -- Vale Verde, entregue: pós-entrega (90 dias após as chaves).
      chaves := 250 + (i * 7) % 60;
      perform pg_temp.reserva(rid, -903, (100 * (1 + i % 9) + i % 4 + 1)::text, pid, chaves + 600, chaves + 8, chaves);
      pesq := 'pos_entrega'; evento := 'pos_entrega'; fase := 'entregue'; dias := chaves - 90;
    else                     -- Parque das Águas, entregue: um ano de entrega.
      chaves := 366 + (i * 11) % 150;
      perform pg_temp.reserva(rid, -904, 'Casa ' || (40 + i), pid, chaves + 700, chaves + 6, chaves);
      pesq := 'um_ano'; evento := 'um_ano'; fase := 'entregue'; dias := chaves - 365;
    end if;

    nota := notas[i];
    sit := case when i = 13 then 'falhou' when i % 7 = 0 then (case when dias < 15 then 'entregue' else 'expirada' end) else 'respondida' end;
    mot := case when nota >= 9 then bons[1 + i % array_length(bons, 1)]
                when nota >= 7 then medios[1 + i % array_length(medios, 1)]
                else ruins[1 + i % array_length(ruins, 1)] end;
    perform pg_temp.convite(pid, rid, pesq, evento, fase, dias, sit, nota, mot);
  end loop;
end $$;

-- Pendências de vistoria e chaves (Mirante entrega em 20 dias), como a rotina diária faz.
select public.sc_atualizar_pendencias();

-- Conferência.
select (select count(*) from public.sc_pessoas where idpessoa_cv < 0) as pessoas,
       (select count(*) from public.sc_reservas where idreserva_cv < 0) as reservas,
       (select count(*) from public.sc_convites where idpessoa_cv < 0) as convites,
       (select count(*) from public.sc_mensagens m join public.sc_convites c on c.id = m.convite_id where c.idpessoa_cv < 0) as mensagens,
       (select count(*) from public.sc_respostas where idpessoa_cv < 0) as respostas,
       (select count(*) from public.sc_tratativas where idpessoa_cv < 0) as tratativas,
       (select count(*) from public.sc_pendencias p where p.idreserva_cv < 0 and p.status = 'aberta') as pendencias,
       (select count(*) from public.notifications where type in ('sc_tratativa', 'sc_pendencia') and created_at > now() - interval '5 minutes') as avisos_novos;

commit;
