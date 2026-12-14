-- =============================================================================
-- Sucesso do Cliente: dados FICTÍCIOS ADICIONAIS (2026-12-13) — pelo menos 3
-- casos de cada situação que a ferramenta mostra. Complementa
-- sucesso_cliente_ficticios_carregar.sql (que precisa estar carregado antes).
--
-- Ids: empreendimento -905, pessoas -1201..-1254, reservas -2201..-2260.
-- Nome terminado em "(fictício)", e-mail @ficticio.example (nunca entrega),
-- celular com DDD 00. Datas relativas a hoje (sc_hoje()).
--
-- Situações cobertas (3 ou mais cada):
--  Saúde ....... saudável, atenção, em risco (com e sem plano), crítico (detrator
--                com tratativa vencida, nota baixa, distrato), sem dados (sem
--                resposta; só satisfação = peso < 50)
--  Fase ........ compra, obra, vistoria, entregue, distrato
--  Cadastro .... sem e-mail, sem contato nenhum, e-mail com bounce, contato
--                corrigido no Orbit, prefere WhatsApp, prefere e-mail, bloqueado,
--                descadastrado, jornada desativada, comprador associado (1 recebe
--                pesquisa), cliente com 2 unidades, distrato + unidade ativa
--  Convites .... respondido, abriu sem responder, entregue sem abrir, expirado,
--                falhou (bounce), envio manual (assistência técnica)
--  Respostas ... com indicação, com depoimento
--  Tratativas .. aberta no prazo, em andamento, vencida, sem responsável,
--                resolvida no prazo, resolvida fora do prazo, reaberta
--  Contato ..... registrado há poucos dias, há mais de 21 dias (destaque), nunca
--  Combinados .. cumprido, quebrado (vencido), a vencer
--  Planos ...... aberto, vencido, concluído, cancelado
--  Vistorias ... realizada toda aprovada, realizada com reprovados em aberto,
--                agendada, entrega agendada, cancelada
--  Visitas ..... realizada (presentes e ausente), agendada, cancelada
--  Perfil ...... completo, aniversário nos próximos dias, só profissão
--
-- Carregar:  npx supabase db query --remote --yes -f supabase/dados-teste/sucesso_cliente_ficticios_extras.sql
-- Reverter (todos os fictícios, os de antes e estes):
--            npx supabase db query --remote --yes -f supabase/dados-teste/sucesso_cliente_ficticios_reverter.sql
-- =============================================================================

begin;

do $$
begin
  if not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = -901) then
    raise exception 'Carregue antes sucesso_cliente_ficticios_carregar.sql.';
  end if;
  if exists (select 1 from public.sc_pessoas where idpessoa_cv between -1299 and -1201) then
    raise exception 'Os dados fictícios adicionais já estão carregados.';
  end if;
end $$;

-- ── Auxiliares (só desta sessão) ─────────────────────────────────────────────

create function pg_temp.d(n int) returns date
language sql stable as $$ select public.sc_hoje() - n $$;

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
  select p_id, p_emp, e.nome, 'ETAPA 01', 'TORRE A', p_id - 1000000, p_unidade, p_cliente,
         case when p_distrato is null then 'Vendida' else 'Distrato' end,
         pg_temp.d(p_venda), pg_temp.d(p_venda - 3), p_distrato is not null, pg_temp.d(p_distrato),
         pg_temp.d(p_vistoria), pg_temp.d(p_chaves), now()
    from public.sc_empreendimentos e where e.idempreendimento_cv = p_emp;
  insert into public.sc_reserva_pessoas (idreserva_cv, idpessoa_cv, papel, visto_em) values (p_id, p_cliente, 'titular', '2099-01-01');
$$;

/** Convite (mesma lógica do script principal). p_situacao: respondida | aberta | entregue | expirada | falhou. */
create function pg_temp.convite(p_pessoa bigint, p_reserva bigint, p_pesquisa text, p_evento text, p_fase text,
                                p_dias int, p_situacao text, p_nota int default null, p_motivo text default null,
                                p_extra jsonb default '{}', p_origem text default 'automatico') returns uuid
language plpgsql as $$
declare
  p public.sc_pesquisas;
  v public.sc_pesquisa_versoes;
  q jsonb; val jsonb;
  v_conv uuid; v_resp uuid; v_email text;
  v_criado timestamptz := pg_temp.t(p_dias, 9.5);
  v_respondido timestamptz; v_aberto timestamptz;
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
 * Tratativa a partir de uma resposta. Horas contadas da abertura: prazo (p_prazo_h)
 * e, se resolvida, quando resolveu (p_resolver_h). Prazo no passado = vencida.
 */
create function pg_temp.trat(p_resposta uuid, p_status text, p_responsavel uuid, p_abrir_h int, p_prazo_h int,
                             p_resolver_h int default null, p_desfecho text default null, p_reaberturas int default 0,
                             p_categoria text default null, p_prioridade text default 'normal', p_notas jsonb default '[]') returns uuid
language plpgsql as $$
declare
  v_autor uuid := 'f1ae073d-4e48-4fba-a7c2-460452252547';
  r public.sc_respostas;
  v_fase text; v_id uuid;
  v_aberta timestamptz; v_prazo timestamptz; v_resolvida timestamptz; v_reaberta timestamptz;
  n jsonb;
begin
  select * into r from public.sc_respostas where id = p_resposta;
  select fase into v_fase from public.sc_convites where id = r.convite_id;
  v_aberta := least(r.respondido_em + make_interval(hours => p_abrir_h), now() - interval '30 minutes');
  v_prazo := v_aberta + make_interval(hours => p_prazo_h);
  if p_status = 'resolvida' then
    v_resolvida := least(v_aberta + make_interval(hours => coalesce(p_resolver_h, 24)), now() - interval '10 minutes');
  end if;
  if p_reaberturas > 0 then v_reaberta := least(v_aberta + interval '1 day', now() - interval '20 minutes'); end if;

  insert into public.sc_tratativas (resposta_id, pesquisa_id, idpessoa_cv, idreserva_cv, idempreendimento_cv, fase,
                                    indicador, nota, sentimento, origem, status, responsavel, avisar, prazo, desfecho,
                                    aberta_em, aberta_por, resolvida_em, resolvida_por, atraso_avisado_em, updated_at, updated_by,
                                    categoria_id, prioridade, reaberturas, reaberta_em)
  values (r.id, r.pesquisa_id, r.idpessoa_cv, r.idreserva_cv, r.idempreendimento_cv, v_fase,
          r.indicador, r.nota, r.sentimento, 'manual', p_status, p_responsavel, '{}', v_prazo, p_desfecho,
          v_aberta, v_autor, v_resolvida, case when v_resolvida is not null then v_autor end,
          -- Já vencida: marca como avisada para a rotina das :05 não notificar ninguém.
          case when p_status <> 'resolvida' and v_prazo < now() then now() end,
          coalesce(v_resolvida, v_aberta), v_autor,
          (select id from public.sc_catalogo where tipo = 'categoria' and nome = p_categoria), p_prioridade,
          p_reaberturas, v_reaberta)
  returning id into v_id;

  insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
  values (v_id, 'abertura', 'Aberta à mão a partir da nota ' || r.nota || '.'
          || case when p_responsavel is null then ' Sem responsável definido.' else '' end, v_autor, v_aberta);
  if p_reaberturas > 0 then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
    values (v_id, 'reabertura', 'Reaberta: o cliente disse que o problema voltou.', v_autor, v_reaberta);
  end if;
  for n in select value from jsonb_array_elements(p_notas) loop
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
    values (v_id, n ->> 'tipo', n ->> 'texto', v_autor,
            least(v_aberta + make_interval(hours => (n ->> 'h')::int), now() - interval '10 minutes'));
  end loop;
  if v_resolvida is not null then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor, criada_em)
    values (v_id, 'status', 'Status: Em andamento → Resolvida. ' || p_desfecho, v_autor, v_resolvida);
  end if;
  return v_id;
end;
$$;

/** Contato registrado na tratativa (p_dias atrás), com combinado opcional (p_ate: dias atrás; negativo = no futuro). */
create function pg_temp.contato(p_trat uuid, p_canal text, p_dias int, p_resumo text,
                                p_combinado text default null, p_ate int default null) returns void
language plpgsql as $$
declare v_em timestamptz := pg_temp.t(p_dias, 14);
begin
  insert into public.sc_tratativa_contatos (tratativa_id, canal, em, resumo, combinado, combinado_ate, autor, criado_em)
  values (p_trat, p_canal, v_em, p_resumo, p_combinado, case when p_ate is not null then pg_temp.d(p_ate) end,
          'f1ae073d-4e48-4fba-a7c2-460452252547', v_em);
  update public.sc_tratativas set primeiro_contato_em = least(coalesce(primeiro_contato_em, v_em), v_em) where id = p_trat;
end;
$$;

/** Plano de ação. p_prazo: dias atrás (negativo = no futuro). */
create function pg_temp.plano(p_pessoa bigint, p_acao text, p_prazo int, p_status text, p_criado int) returns void
language sql as $$
  insert into public.sc_planos_acao (idpessoa_cv, acao, responsavel, prazo, status, concluida_em, criado_em, criado_por, updated_at, updated_by)
  values (p_pessoa, p_acao, 'f1ae073d-4e48-4fba-a7c2-460452252547', pg_temp.d(p_prazo), p_status,
          case when p_status = 'concluida' then pg_temp.t(greatest(p_prazo, 1), 16) end,
          pg_temp.t(p_criado), 'f1ae073d-4e48-4fba-a7c2-460452252547', now(), 'f1ae073d-4e48-4fba-a7c2-460452252547');
$$;

/**
 * Vistoria ou entrega. p_itens: [{d: descrição, s: situação, p: prazo (dias atrás), c: corrigido (dias atrás)}].
 */
create function pg_temp.inspecao(p_reserva bigint, p_tipo text, p_status text, p_dias int, p_itens jsonb default '[]') returns void
language plpgsql as $$
declare v_id uuid; i jsonb; k int := 0;
begin
  insert into public.sc_inspecoes (idreserva_cv, tipo, status, data, horario, responsavel, observacao, criado_por, updated_by)
  values (p_reserva, p_tipo, p_status, pg_temp.d(p_dias), '10:00', 'f1ae073d-4e48-4fba-a7c2-460452252547',
          case p_status when 'cancelada' then 'Cliente pediu para remarcar (fictício).' else null end,
          'f1ae073d-4e48-4fba-a7c2-460452252547', 'f1ae073d-4e48-4fba-a7c2-460452252547')
  returning id into v_id;
  for i in select value from jsonb_array_elements(p_itens) loop
    k := k + 1;
    insert into public.sc_inspecao_itens (inspecao_id, ordem, descricao, situacao, prazo_correcao, corrigido_em)
    values (v_id, k, i ->> 'd', i ->> 's',
            case when i ? 'p' then pg_temp.d((i ->> 'p')::int) end,
            case when i ? 'c' then pg_temp.d((i ->> 'c')::int) end);
  end loop;
end;
$$;

-- ── Empreendimento novo: Recanto das Flores, entregue ANTES da previsão ──────
-- (prazo de entrega cumprido: é o que deixa os clientes de lá "Saudáveis").

insert into public.sc_empreendimentos (idempreendimento_cv, nome, data_prevista_entrega, atualizado_cv_em)
values (-905, 'Recanto das Flores (fictício)', pg_temp.d(100), now());

-- Empreendimentos: -901 Palmeiras (em obra) · -902 Mirante (entrega em 20 dias)
-- -903 Vale Verde (entregue com 10 dias de atraso) · -904 Parque das Águas (1 ano)
-- -905 Recanto das Flores (entregue no prazo).

-- ── Pessoas ──────────────────────────────────────────────────────────────────

select pg_temp.pessoa(-1201, 'Helena Vasconcelos',   'helena.vasconcelos@ficticio.example',  '(00) 91201-0000');
select pg_temp.pessoa(-1202, 'Otávio Prado',         'otavio.prado@ficticio.example',        '(00) 91202-0000');
select pg_temp.pessoa(-1203, 'Lara Montenegro',      'lara.montenegro@ficticio.example',     '(00) 91203-0000');
select pg_temp.pessoa(-1204, 'Diego Fontes',         'diego.fontes@ficticio.example',        '(00) 91204-0000');
select pg_temp.pessoa(-1205, 'Simone Arruda',        'simone.arruda@ficticio.example',       '(00) 91205-0000');
select pg_temp.pessoa(-1206, 'Fábio Correia',        'fabio.correia@ficticio.example',       '(00) 91206-0000');
select pg_temp.pessoa(-1207, 'Vanessa Rocha',        'vanessa.rocha@ficticio.example',       '(00) 91207-0000');
select pg_temp.pessoa(-1208, 'Gilberto Saldanha',    'gilberto.saldanha@ficticio.example',   '(00) 91208-0000');
select pg_temp.pessoa(-1209, 'Cristina Bezerra',     'cristina.bezerra@ficticio.example',    '(00) 91209-0000');
select pg_temp.pessoa(-1210, 'Murilo Antunes',       'murilo.antunes@ficticio.example',      '(00) 91210-0000');
select pg_temp.pessoa(-1211, 'Débora Lacerda',       'debora.lacerda@ficticio.example',      '(00) 91211-0000');
select pg_temp.pessoa(-1212, 'Renan Falcão',         'renan.falcao@ficticio.example',        '(00) 91212-0000');
select pg_temp.pessoa(-1213, 'Sônia Magalhães',      'sonia.magalhaes@ficticio.example',     '(00) 91213-0000');
select pg_temp.pessoa(-1214, 'Alexandre Viana',      'alexandre.viana@ficticio.example',     '(00) 91214-0000');
select pg_temp.pessoa(-1215, 'Teresa Coutinho',      'teresa.coutinho@ficticio.example',     '(00) 91215-0000');
select pg_temp.pessoa(-1216, 'Wellington Brandão',   'wellington.brandao@ficticio.example',  '(00) 91216-0000');
select pg_temp.pessoa(-1217, 'Aline Sampaio',        'aline.sampaio@ficticio.example',       '(00) 91217-0000');
select pg_temp.pessoa(-1218, 'Joaquim Pacheco',      'joaquim.pacheco@ficticio.example',     '(00) 91218-0000');
select pg_temp.pessoa(-1219, 'Marta Quintela',       'marta.quintela@ficticio.example',      '(00) 91219-0000');
select pg_temp.pessoa(-1220, 'Leandro Siqueira',     'leandro.siqueira@ficticio.example',    '(00) 91220-0000');
select pg_temp.pessoa(-1221, 'Bianca Toledo',        'bianca.toledo@ficticio.example',       '(00) 91221-0000');
select pg_temp.pessoa(-1222, 'Igor Medeiros',        'igor.medeiros@ficticio.example',       '(00) 91222-0000');
select pg_temp.pessoa(-1223, 'Paloma Rezende',       'paloma.rezende@ficticio.example',      '(00) 91223-0000');
select pg_temp.pessoa(-1224, 'Hugo Barreto',         'hugo.barreto@ficticio.example',        '(00) 91224-0000');
select pg_temp.pessoa(-1225, 'Clara Nascimento',     'clara.nascimento@ficticio.example',    '(00) 91225-0000');
select pg_temp.pessoa(-1226, 'Fernando Aguiar',      'fernando.aguiar@ficticio.example',     '(00) 91226-0000');
select pg_temp.pessoa(-1227, 'Regina Bastos',        'regina.bastos@ficticio.example',       '(00) 91227-0000');
-- Sem e-mail (só celular).
select pg_temp.pessoa(-1228, 'Nelson Figueiredo',    null,                                   '(00) 91228-0000');
select pg_temp.pessoa(-1229, 'Irene Cavalcanti',     null,                                   '(00) 91229-0000');
select pg_temp.pessoa(-1230, 'Caetano Ribas',        null,                                   '(00) 91230-0000');
-- Sem contato nenhum.
select pg_temp.pessoa(-1231, 'Olga Pimentel',        null,                                   null);
select pg_temp.pessoa(-1232, 'Valter Guedes',        null,                                   null);
select pg_temp.pessoa(-1233, 'Yara Bittencourt',     null,                                   null);
-- E-mail com erro de digitação: o convite volta (bounce).
select pg_temp.pessoa(-1234, 'Edson Paiva',          'edson.paiva@ficticio.exmple',          '(00) 91234-0000');
select pg_temp.pessoa(-1235, 'Rosana Leme',          'rosana.leme@ficitcio.example',         '(00) 91235-0000');
select pg_temp.pessoa(-1236, 'Túlio Marinho',        'tulio.marinho@ficticio.exampel',       '(00) 91236-0000');
-- Bloqueados.
select pg_temp.pessoa(-1237, 'Gisele Andrade',       'gisele.andrade@ficticio.example',      '(00) 91237-0000');
select pg_temp.pessoa(-1238, 'Mauro Tenório',        'mauro.tenorio@ficticio.example',       '(00) 91238-0000');
select pg_temp.pessoa(-1239, 'Elaine Furtado',       'elaine.furtado@ficticio.example',      '(00) 91239-0000');
-- Descadastrados.
select pg_temp.pessoa(-1240, 'Rubens Castilho',      'rubens.castilho@ficticio.example',     '(00) 91240-0000');
select pg_temp.pessoa(-1241, 'Lúcia Amaral',         'lucia.amaral@ficticio.example',        '(00) 91241-0000');
select pg_temp.pessoa(-1242, 'Douglas Veloso',       'douglas.veloso@ficticio.example',      '(00) 91242-0000');
-- Jornada desativada.
select pg_temp.pessoa(-1243, 'Sabrina Lobato',       'sabrina.lobato@ficticio.example',      '(00) 91243-0000');
select pg_temp.pessoa(-1244, 'Afonso Telles',        'afonso.telles@ficticio.example',       '(00) 91244-0000');
select pg_temp.pessoa(-1245, 'Noemi Barcellos',      'noemi.barcellos@ficticio.example',     '(00) 91245-0000');
-- Cônjuges (compradores associados).
select pg_temp.pessoa(-1246, 'Paulo Vasconcelos',    'paulo.vasconcelos@ficticio.example',   '(00) 91246-0000');
select pg_temp.pessoa(-1247, 'Marina Fontes',        'marina.fontes@ficticio.example',       '(00) 91247-0000');
select pg_temp.pessoa(-1248, 'Jorge Rocha',          null,                                   '(00) 91248-0000');
select pg_temp.pessoa(-1249, 'Celina Duarte',        'celina.duarte@ficticio.example',       '(00) 91249-0000');
select pg_temp.pessoa(-1250, 'Rogério Tavora',       'rogerio.tavora@ficticio.example',      '(00) 91250-0000');
select pg_temp.pessoa(-1251, 'Ivone Salgado',        'ivone.salgado@ficticio.example',       '(00) 91251-0000');
select pg_temp.pessoa(-1252, 'Heitor Campelo',       'heitor.campelo@ficticio.example',      '(00) 91252-0000');
select pg_temp.pessoa(-1253, 'Lívia Brandt',         'livia.brandt@ficticio.example',        '(00) 91253-0000');
select pg_temp.pessoa(-1254, 'Moacir Gusmão',        'moacir.gusmao@ficticio.example',       '(00) 91254-0000');

-- Contato corrigido no Orbit (vale por cima do CV) e canal preferido.
update public.sc_pessoas set email_manual = replace(email_cv, '@', '.novo@'), celular_manual = '5500988' || right(idpessoa_cv::text, 4) || '00'
 where idpessoa_cv in (-1201, -1202, -1203);
update public.sc_pessoas set canal_preferido = 'whatsapp' where idpessoa_cv in (-1204, -1205, -1206);
update public.sc_pessoas set canal_preferido = 'email'    where idpessoa_cv in (-1207, -1208, -1209);
update public.sc_pessoas set bloqueado = true, bloqueio_motivo = m.motivo
  from (values (-1237, 'Processo judicial em andamento (fictício).'), (-1238, 'Pediu para não ser contatado (fictício).'),
               (-1239, 'Falecido; contato pelo espólio (fictício).')) m(id, motivo)
 where idpessoa_cv = m.id;
update public.sc_pessoas set descadastrado_em = pg_temp.t(x.dias, 15), descadastro_origem = 'link'
  from (values (-1240, 40), (-1241, 15), (-1242, 5)) x(id, dias)
 where idpessoa_cv = x.id;

-- Perfil do cliente: completo, aniversário chegando e só profissão.
update public.sc_pessoas set como_chamar = x.chamar, profissao = x.prof, interesses = x.inter, observacoes = x.obs,
       data_nascimento = (public.sc_hoje() + x.aniv) - make_interval(years => x.idade)
  from (values
    (-1201, 'Helena', 'Arquiteta', 'Decoração, vinhos, viaja para a serra', 'Muito detalhista; prefere tudo por escrito.', 3, 42),
    (-1202, 'Dr. Otávio', 'Médico cardiologista', 'Corrida, tem dois filhos pequenos', 'Atende só depois das 18h.', 10, 51),
    (-1203, 'Lara', 'Professora universitária', 'Pets (dois gatos), leitura', 'Indicou a irmã, que comprou no Mirante.', 25, 37)
  ) x(id, chamar, prof, inter, obs, aniv, idade)
 where idpessoa_cv = x.id;
update public.sc_pessoas set profissao = x.prof
  from (values (-1204, 'Engenheiro civil'), (-1205, 'Advogada'), (-1206, 'Empresário')) x(id, prof)
 where idpessoa_cv = x.id;

-- ── Reservas ─────────────────────────────────────────────────────────────────
--                    reserva  emp   unidade  cliente venda vistoria chaves distrato
-- Saudáveis: Recanto, chaves antes da previsão.
select pg_temp.reserva(-2201, -905, '101',   -1201,  900,  120,  110);
select pg_temp.reserva(-2202, -905, '203',   -1202,  880,  118,  108);
select pg_temp.reserva(-2203, -905, '305',   -1203,  870,  119,  109);
-- Atenção: Palmeiras, em obra.
select pg_temp.reserva(-2204, -901, '1101',  -1204,  300);
select pg_temp.reserva(-2205, -901, '1102',  -1205,  280);
select pg_temp.reserva(-2206, -901, '1103',  -1206,  260);
-- Em risco sem plano: Palmeiras, em obra.
select pg_temp.reserva(-2207, -901, '1201',  -1207,  320);
select pg_temp.reserva(-2208, -901, '1202',  -1208,  310);
select pg_temp.reserva(-2209, -901, '1203',  -1209,  305);
-- Em risco com plano aberto: Mirante, em vistoria.
select pg_temp.reserva(-2210, -902, '1301',  -1210,  700,  8);
select pg_temp.reserva(-2211, -902, '1302',  -1211,  690,  7);
select pg_temp.reserva(-2212, -902, '1303',  -1212,  680,  6);
-- Crítico (detrator com tratativa vencida): Vale Verde, entregue.
select pg_temp.reserva(-2213, -903, '1401',  -1213,  900,  282,  272);
select pg_temp.reserva(-2214, -903, '1402',  -1214,  890,  281,  271);
select pg_temp.reserva(-2215, -903, '1403',  -1215,  880,  280,  270);
-- Crítico (nota baixa): Parque das Águas, 1 ano.
select pg_temp.reserva(-2216, -904, 'Casa 61', -1216, 1100, 390, 385);
select pg_temp.reserva(-2217, -904, 'Casa 62', -1217, 1090, 388, 383);
select pg_temp.reserva(-2218, -904, 'Casa 63', -1218, 1080, 386, 381);
-- Distrato (só a unidade com distrato).
select pg_temp.reserva(-2219, -901, '1501',  -1219,  250,  null, null, 40);
select pg_temp.reserva(-2220, -901, '1502',  -1220,  240,  null, null, 25);
-- Distrato numa unidade e outra unidade ativa.
select pg_temp.reserva(-2221, -901, '1503',  -1221,  230,  null, null, 12);
select pg_temp.reserva(-2251, -902, '1504',  -1221,  600);
-- Compra (contrato há menos de 30 dias), sem resposta: sem dados.
select pg_temp.reserva(-2222, -901, '1601',  -1222,  12);
select pg_temp.reserva(-2223, -901, '1602',  -1223,  20);
select pg_temp.reserva(-2224, -901, '1603',  -1224,  26);
-- Só satisfação (peso 30 < 50): sem dados. Duas unidades cada.
select pg_temp.reserva(-2225, -901, '1701',  -1225,  200);
select pg_temp.reserva(-2226, -901, '1702',  -1226,  190);
select pg_temp.reserva(-2227, -901, '1703',  -1227,  180);
select pg_temp.reserva(-2252, -902, '1704',  -1225,  650);
select pg_temp.reserva(-2253, -902, '1705',  -1226,  640);
select pg_temp.reserva(-2254, -902, '1706',  -1227,  630);
-- Sem e-mail / sem contato / bounce / bloqueados / descadastrados / jornada desativada.
select pg_temp.reserva(-2228, -901, '1801',  -1228,  150);
select pg_temp.reserva(-2229, -901, '1802',  -1229,  140);
select pg_temp.reserva(-2230, -901, '1803',  -1230,  130);
select pg_temp.reserva(-2231, -902, '1901',  -1231,  620);
select pg_temp.reserva(-2232, -903, '1902',  -1232,  860,  279,  269);
select pg_temp.reserva(-2233, -905, '1903',  -1233,  850,  116,  106);
select pg_temp.reserva(-2234, -901, '2001',  -1234,  120);
select pg_temp.reserva(-2235, -902, '2002',  -1235,  610);
select pg_temp.reserva(-2236, -903, '2003',  -1236,  850,  278,  268);
select pg_temp.reserva(-2237, -901, '2101',  -1237,  110);
select pg_temp.reserva(-2238, -903, '2102',  -1238,  840,  277,  267);
select pg_temp.reserva(-2239, -904, 'Casa 71', -1239, 1070, 384, 379);
select pg_temp.reserva(-2240, -905, '2201',  -1240,  845,  115,  105);
select pg_temp.reserva(-2241, -903, '2202',  -1241,  835,  276,  266);
select pg_temp.reserva(-2242, -901, '2203',  -1242,  100);
select pg_temp.reserva(-2243, -902, '2301',  -1243,  600);
select pg_temp.reserva(-2244, -902, '2302',  -1244,  590);
select pg_temp.reserva(-2245, -902, '2303',  -1245,  580);
-- Tratativas resolvidas no prazo / fora do prazo e reabertas.
select pg_temp.reserva(-2249, -903, '2401',  -1249,  830,  275,  265);
select pg_temp.reserva(-2250, -903, '2402',  -1250,  820,  274,  264);
select pg_temp.reserva(-2255, -903, '2403',  -1251,  815,  273,  263);
select pg_temp.reserva(-2256, -904, 'Casa 81', -1252, 1060, 383, 378);
select pg_temp.reserva(-2257, -904, 'Casa 82', -1253, 1050, 382, 377);
select pg_temp.reserva(-2258, -904, 'Casa 83', -1254, 1040, 381, 376);

-- Jornada desativada: o titular não recebe as pesquisas.
update public.sc_reserva_pessoas set recebe_pesquisa = false where idreserva_cv in (-2243, -2244, -2245);

-- Cônjuges: associados; o da Helena também recebe as pesquisas.
insert into public.sc_reserva_pessoas (idreserva_cv, idpessoa_cv, papel, tipo_associacao, recebe_pesquisa, visto_em) values
  (-2201, -1246, 'associado', 'Cônjuge', true, '2099-01-01'),
  (-2204, -1247, 'associado', 'Cônjuge', null, '2099-01-01'),
  (-2207, -1248, 'associado', 'Cônjuge', null, '2099-01-01');

-- ── Histórico ────────────────────────────────────────────────────────────────

do $$
declare
  eu uuid := 'f1ae073d-4e48-4fba-a7c2-460452252547';
  r uuid; tr uuid; v uuid;
begin
  -- SAUDÁVEIS (Recanto): chaves nota 10, assistência manual bem avaliada, vistoria
  -- toda aprovada (um item reprovado e corrigido no prazo). Indicações.
  r := pg_temp.convite(-1201, -2201, 'chaves', 'chaves', 'entregue', 100, 'respondida', 10, 'Entrega antes do prazo e tudo perfeito.');
  insert into public.sc_indicacoes (resposta_id, nome, celular, status, criado_em)
  select r, 'Bruna Vasconcelos (fictício)', '(00) 92201-0000', 'nova', respondido_em + interval '2 minutes' from public.sc_respostas where id = r;
  r := pg_temp.convite(-1202, -2202, 'chaves', 'chaves', 'entregue', 98, 'respondida', 10, 'Equipe nota dez.');
  insert into public.sc_indicacoes (resposta_id, nome, email, status, criado_em)
  select r, 'Sílvio Prado (fictício)', 'silvio.prado@ficticio.example', 'contatada', respondido_em + interval '2 minutes' from public.sc_respostas where id = r;
  r := pg_temp.convite(-1203, -2203, 'chaves', 'chaves', 'entregue', 99, 'respondida', 9, 'Gostei muito do acabamento.');
  insert into public.sc_indicacoes (resposta_id, nome, celular, status, criado_em)
  select r, 'Teodoro Montenegro (fictício)', '(00) 92203-0000', 'descartada', respondido_em + interval '2 minutes' from public.sc_respostas where id = r;
  perform pg_temp.convite(-1201, -2201, 'assistencia', 'chamado:7001', 'entregue', 40, 'respondida', 7, 'Resolveram no mesmo dia.', '{"satisfacao": 5}', 'manual');
  perform pg_temp.convite(-1202, -2202, 'assistencia', 'chamado:7002', 'entregue', 30, 'respondida', 6, 'Rápido e educado.', '{"satisfacao": 5}', 'manual');
  perform pg_temp.convite(-1203, -2203, 'assistencia', 'chamado:7003', 'entregue', 20, 'respondida', 7, 'Sem problemas.', '{"satisfacao": 4}', 'manual');
  perform pg_temp.inspecao(-2201, 'vistoria', 'realizada', 120, '[{"d":"Pintura","s":"aprovado"},{"d":"Elétrica","s":"aprovado"},{"d":"Esquadrias","s":"reprovado","p":112,"c":114}]');
  perform pg_temp.inspecao(-2202, 'vistoria', 'realizada', 118, '[{"d":"Pintura","s":"aprovado"},{"d":"Hidráulica","s":"aprovado"},{"d":"Piso","s":"reprovado","p":110,"c":111}]');
  perform pg_temp.inspecao(-2203, 'vistoria', 'realizada', 119, '[{"d":"Pintura","s":"aprovado"},{"d":"Elétrica","s":"aprovado"},{"d":"Portas","s":"reprovado","p":111,"c":113}]');

  -- ATENÇÃO (Palmeiras): obra nota 7 e tratativa no prazo (uma em andamento). Visita agendada.
  r := pg_temp.convite(-1204, -2204, 'obra', 'obra:1', 'obra', 12, 'respondida', 7, 'A obra anda, mas quase não recebo notícias.');
  perform pg_temp.trat(r, 'em_andamento', eu, 2, 400, null, null, 0, 'Atendimento', 'normal',
    '[{"tipo":"status","texto":"Status: Aberta → Em andamento","h":3}]');
  r := pg_temp.convite(-1205, -2205, 'obra', 'obra:1', 'obra', 10, 'respondida', 7, 'Queria fotos mensais da obra.');
  perform pg_temp.trat(r, 'aberta', eu, 2, 360, null, null, 0, 'Obra e qualidade');
  r := pg_temp.convite(-1206, -2206, 'obra', 'obra:1', 'obra', 8, 'respondida', 7, 'Atendimento demorou para responder.');
  perform pg_temp.trat(r, 'aberta', eu, 2, 300, null, null, 0, 'Atendimento', 'baixa');
  insert into public.sc_visitas_obra (idempreendimento_cv, data, horario, status, observacao, responsavel, criado_por, updated_by)
  values (-901, pg_temp.d(-7), '09:30', 'agendada', 'Visita guiada ao andar-tipo (fictícia).', eu, eu, eu) returning id into v;
  insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv, presenca)
  values (v, -2204, -1204, 'pendente'), (v, -2205, -1205, 'pendente'), (v, -2206, -1206, 'pendente');

  -- EM RISCO SEM PLANO (Palmeiras): obra nota 4, tratativa aberta no prazo.
  -- Contato: há 5 dias, há 30 dias (destaque) e nunca. Visita realizada (2 presentes, 1 ausente).
  r := pg_temp.convite(-1207, -2207, 'obra', 'obra:1', 'obra', 40, 'respondida', 4, 'Mudaram o projeto da área de lazer sem avisar.');
  tr := pg_temp.trat(r, 'aberta', eu, 2, 1200, null, null, 0, 'Obra e qualidade', 'alta');
  perform pg_temp.contato(tr, 'telefone', 5, 'Expliquei a mudança do projeto; cliente pediu a planta nova.');
  r := pg_temp.convite(-1208, -2208, 'obra', 'obra:1', 'obra', 45, 'respondida', 4, 'Ninguém responde meus e-mails.');
  tr := pg_temp.trat(r, 'aberta', eu, 2, 1300, null, null, 0, 'Atendimento');
  perform pg_temp.contato(tr, 'email', 30, 'Mandei e-mail com o canal de atendimento direto.');
  r := pg_temp.convite(-1209, -2209, 'obra', 'obra:1', 'obra', 35, 'respondida', 4, 'Achei a obra atrasada.');
  perform pg_temp.trat(r, 'aberta', eu, 2, 1100, null, null, 0, 'Prazo de entrega');
  insert into public.sc_visitas_obra (idempreendimento_cv, data, horario, status, observacao, responsavel, criado_por, updated_by)
  values (-901, pg_temp.d(20), '10:00', 'realizada', 'Visita às áreas comuns (fictícia).', eu, eu, eu) returning id into v;
  insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv, presenca)
  values (v, -2207, -1207, 'presente'), (v, -2208, -1208, 'presente'), (v, -2209, -1209, 'ausente');
  insert into public.sc_visitas_obra (idempreendimento_cv, data, horario, status, observacao, responsavel, criado_por, updated_by)
  values (-901, pg_temp.d(3), '15:00', 'cancelada', 'Cancelada por chuva (fictícia).', eu, eu, eu);

  -- EM RISCO COM PLANO ABERTO (Mirante, em vistoria): vistoria CSAT 2, tratativa em
  -- andamento no prazo, combinado a vencer, vistoria com item reprovado em aberto.
  r := pg_temp.convite(-1210, -2210, 'vistoria', 'vistoria', 'vistoria', 6, 'respondida', 2, 'Vários acabamentos com defeito.');
  tr := pg_temp.trat(r, 'em_andamento', eu, 1, 240, null, null, 0, 'Vistoria e entrega', 'urgente');
  perform pg_temp.contato(tr, 'presencial', 2, 'Revisamos os itens com o cliente na unidade.', 'Corrigir rejunte e porta do quarto', -5);
  r := pg_temp.convite(-1211, -2211, 'vistoria', 'vistoria', 'vistoria', 5, 'respondida', 2, 'A vistoria foi corrida.');
  tr := pg_temp.trat(r, 'em_andamento', eu, 1, 240, null, null, 0, 'Vistoria e entrega', 'alta');
  perform pg_temp.contato(tr, 'whatsapp', 3, 'Marcamos nova vistoria.', 'Nova vistoria com o engenheiro', -3);
  r := pg_temp.convite(-1212, -2212, 'vistoria', 'vistoria', 'vistoria', 4, 'respondida', 2, 'Encontrei infiltração na varanda.');
  tr := pg_temp.trat(r, 'aberta', eu, 1, 240, null, null, 0, 'Vistoria e entrega', 'alta');
  perform pg_temp.contato(tr, 'telefone', 3, 'Engenharia vai avaliar a varanda.', 'Laudo da infiltração', -7);
  perform pg_temp.inspecao(-2210, 'vistoria', 'realizada', 8, '[{"d":"Rejunte","s":"reprovado","p":-5},{"d":"Porta do quarto","s":"reprovado","p":-5},{"d":"Pintura","s":"aprovado"},{"d":"Elétrica","s":"aprovado"}]');
  perform pg_temp.inspecao(-2211, 'vistoria', 'realizada', 7, '[{"d":"Piso da sala","s":"reprovado","p":-3},{"d":"Pintura","s":"aprovado"},{"d":"Hidráulica","s":"aprovado"},{"d":"Esquadrias","s":"aprovado"}]');
  perform pg_temp.inspecao(-2212, 'vistoria', 'realizada', 6, '[{"d":"Varanda (infiltração)","s":"reprovado","p":-7},{"d":"Pintura","s":"aprovado"},{"d":"Elétrica","s":"aprovado"},{"d":"Louças","s":"aprovado"}]');
  perform pg_temp.inspecao(-2210, 'entrega', 'agendada', -18);
  perform pg_temp.inspecao(-2211, 'entrega', 'agendada', -19);
  perform pg_temp.inspecao(-2212, 'entrega', 'agendada', -20);
  perform pg_temp.plano(-1210, 'Acompanhar as correções da vistoria e ligar para o cliente depois de cada uma.', -6, 'aberta', 3);
  perform pg_temp.plano(-1211, 'Refazer a vistoria com o engenheiro responsável.', -4, 'aberta', 3);
  perform pg_temp.plano(-1212, 'Laudo da varanda e cronograma de reparo por escrito.', -8, 'aberta', 2);

  -- CRÍTICO — detrator com tratativa VENCIDA, SEM RESPONSÁVEL (Vale Verde).
  -- Planos: vencido, concluído (volta para "sem plano") e cancelado.
  r := pg_temp.convite(-1213, -2213, 'pos_entrega', 'pos_entrega', 'entregue', 60, 'respondida', 2, 'Vazamento no teto do banheiro desde a entrega.');
  perform pg_temp.trat(r, 'aberta', null, 2, 48, null, null, 0, 'Obra e qualidade', 'urgente');
  r := pg_temp.convite(-1214, -2214, 'pos_entrega', 'pos_entrega', 'entregue', 55, 'respondida', 1, 'Entregaram com atraso e com defeitos.');
  perform pg_temp.trat(r, 'aberta', null, 2, 72, null, null, 0, 'Prazo de entrega', 'alta');
  r := pg_temp.convite(-1215, -2215, 'pos_entrega', 'pos_entrega', 'entregue', 50, 'respondida', 3, 'O boleto do condomínio veio errado duas vezes.');
  perform pg_temp.trat(r, 'em_andamento', null, 2, 96, null, null, 0, 'Financeiro e boleto');
  perform pg_temp.plano(-1213, 'Visita técnica ao banheiro e retorno ao cliente.', 10, 'aberta', 30);
  perform pg_temp.plano(-1214, 'Ligação do gerente para pedir desculpas pelo atraso.', 20, 'concluida', 35);
  perform pg_temp.plano(-1215, 'Corrigir o boleto com o financeiro.', 15, 'cancelada', 25);

  -- CRÍTICO — nota baixa (Parque das Águas): NPS 0, duas tratativas abertas no prazo,
  -- combinado QUEBRADO. Último contato há 10, 60 (destaque) e 11 dias.
  -- Planos: aberto (Joaquim), vencido (Wellington) e concluído (Aline).
  r := pg_temp.convite(-1216, -2216, 'um_ano', 'um_ano', 'entregue', 25, 'respondida', 0, 'Nada do que foi prometido no condomínio foi entregue.');
  tr := pg_temp.trat(r, 'aberta', eu, 2, 1000, null, null, 0, 'Obra e qualidade', 'alta');
  perform pg_temp.contato(tr, 'telefone', 10, 'Cliente muito insatisfeito com a área de lazer.', 'Enviar cronograma da área de lazer', 6);
  r := pg_temp.convite(-1217, -2217, 'um_ano', 'um_ano', 'entregue', 80, 'respondida', 1, 'Problemas no portão e na piscina.');
  tr := pg_temp.trat(r, 'aberta', eu, 2, 2500, null, null, 0, 'Obra e qualidade');
  perform pg_temp.contato(tr, 'email', 60, 'Prometemos o conserto do portão.', 'Conserto do portão', 45);
  r := pg_temp.convite(-1218, -2218, 'um_ano', 'um_ano', 'entregue', 20, 'respondida', 0, 'Não indico para ninguém.');
  perform pg_temp.trat(r, 'aberta', eu, 2, 800, null, null, 0, 'Atendimento');
  -- Segunda tratativa de cada (assistência manual mal avaliada).
  r := pg_temp.convite(-1216, -2216, 'assistencia', 'chamado:7101', 'entregue', 15, 'respondida', 1, 'O técnico não apareceu.', '{"satisfacao": 1}', 'manual');
  perform pg_temp.trat(r, 'aberta', eu, 1, 500, null, null, 0, 'Atendimento');
  r := pg_temp.convite(-1217, -2217, 'assistencia', 'chamado:7102', 'entregue', 14, 'respondida', 2, 'Voltaram três vezes e não resolveram.', '{"satisfacao": 1}', 'manual');
  perform pg_temp.trat(r, 'aberta', eu, 1, 500, null, null, 0, 'Obra e qualidade');
  r := pg_temp.convite(-1218, -2218, 'assistencia', 'chamado:7103', 'entregue', 13, 'respondida', 1, 'Demorou um mês para virem.', '{"satisfacao": 2}', 'manual');
  tr := pg_temp.trat(r, 'aberta', eu, 1, 500, null, null, 0, 'Atendimento');
  perform pg_temp.contato(tr, 'telefone', 11, 'Pedimos desculpas e prometemos prioridade.', 'Retorno do supervisor', 9);
  perform pg_temp.plano(-1218, 'Reunião com o síndico e o cliente sobre o condomínio.', -10, 'aberta', 5);
  perform pg_temp.plano(-1216, 'Apresentar o cronograma da área de lazer em reunião.', 3, 'aberta', 15);
  perform pg_temp.plano(-1217, 'Conserto do portão e da piscina com retorno por escrito.', 30, 'concluida', 50);
  -- Plano cancelado (Cristina, em risco: continua "sem plano").
  perform pg_temp.plano(-1209, 'Convidar para a visita à obra.', 10, 'cancelada', 25);

  -- DISTRATO: Marta e Leandro só com a unidade distratada (fase Distrato); Bianca
  -- distratou uma e segue com outra no Mirante. A Marta tinha respondido a compra.
  perform pg_temp.convite(-1219, -2219, 'compra', 'compra', 'compra', 240, 'respondida', 3, 'Não consegui o financiamento.');
  perform pg_temp.convite(-1220, -2220, 'compra', 'compra', 'compra', 230, 'respondida', 5, 'Condições mudaram depois da assinatura.');
  perform pg_temp.convite(-1221, -2251, 'obra', 'obra:3', 'obra', 60, 'respondida', 8, 'Agora estou tranquila com a unidade que ficou.');

  -- COMPRA, sem resposta ainda: entregue sem abrir, abriu sem responder e sem convite.
  perform pg_temp.convite(-1222, -2222, 'compra', 'compra', 'compra', 5, 'entregue');
  perform pg_temp.convite(-1223, -2223, 'compra', 'compra', 'compra', 9, 'aberta');

  -- SÓ SATISFAÇÃO (sem dados): respondeu a obra, nada mais. Com depoimento.
  r := pg_temp.convite(-1225, -2225, 'obra', 'obra:1', 'obra', 20, 'respondida', 9, 'Estou gostando de acompanhar a obra.');
  insert into public.sc_depoimentos (resposta_id, texto, autoriza_publicar, criado_em)
  select r, 'Acompanho a obra de perto e a equipe sempre responde. (depoimento fictício)', true, respondido_em + interval '3 minutes' from public.sc_respostas where id = r;
  r := pg_temp.convite(-1226, -2226, 'obra', 'obra:1', 'obra', 18, 'respondida', 10, 'Muito bom.');
  insert into public.sc_depoimentos (resposta_id, texto, autoriza_publicar, criado_em)
  select r, 'Segunda unidade que compro com eles. (depoimento fictício)', true, respondido_em + interval '3 minutes' from public.sc_respostas where id = r;
  r := pg_temp.convite(-1227, -2227, 'obra', 'obra:1', 'obra', 16, 'respondida', 9, 'Tudo dentro do esperado.');
  insert into public.sc_depoimentos (resposta_id, texto, autoriza_publicar, criado_em)
  select r, 'Atendimento atencioso do início ao fim. (depoimento fictício; não autorizou publicar)', false, respondido_em + interval '3 minutes' from public.sc_respostas where id = r;

  -- SEM E-MAIL: convite criado sem mensagem (só link); um abriu e respondeu pelo link.
  perform pg_temp.convite(-1228, -2228, 'obra', 'obra:1', 'obra', 10, 'entregue');
  perform pg_temp.convite(-1229, -2229, 'obra', 'obra:1', 'obra', 12, 'respondida', 8, 'Recebi o link pelo WhatsApp.', '{}', 'manual');
  -- ABRIU SEM RESPONDER (dentro dos 15 dias) e EXPIRADOS.
  perform pg_temp.convite(-1230, -2230, 'obra', 'obra:1', 'obra', 6, 'aberta');
  perform pg_temp.convite(-1204, -2204, 'compra', 'compra', 'compra', 290, 'expirada');
  perform pg_temp.convite(-1205, -2205, 'compra', 'compra', 'compra', 270, 'expirada');
  perform pg_temp.convite(-1206, -2206, 'compra', 'compra', 'compra', 250, 'expirada');

  -- BOUNCE: o convite volta.
  perform pg_temp.convite(-1234, -2234, 'obra', 'obra:1', 'obra', 30, 'falhou');
  perform pg_temp.convite(-1235, -2235, 'obra', 'obra:3', 'obra', 40, 'falhou');
  perform pg_temp.convite(-1236, -2236, 'pos_entrega', 'pos_entrega', 'entregue', 50, 'falhou');

  -- DESCADASTRADOS: receberam um convite antes de se descadastrar.
  perform pg_temp.convite(-1240, -2240, 'chaves', 'chaves', 'entregue', 95, 'entregue');
  perform pg_temp.convite(-1241, -2241, 'pos_entrega', 'pos_entrega', 'entregue', 60, 'aberta');
  perform pg_temp.convite(-1242, -2242, 'compra', 'compra', 'compra', 90, 'expirada');

  -- JORNADA DESATIVADA (Mirante): vistoria agendada e uma cancelada.
  perform pg_temp.inspecao(-2243, 'vistoria', 'agendada', -5);
  perform pg_temp.inspecao(-2244, 'vistoria', 'agendada', -6);
  perform pg_temp.inspecao(-2245, 'vistoria', 'cancelada', 2);
  perform pg_temp.inspecao(-2245, 'vistoria', 'agendada', -8);

  -- TRATATIVAS RESOLVIDAS NO PRAZO, com combinado cumprido (Vale Verde).
  r := pg_temp.convite(-1249, -2249, 'pos_entrega', 'pos_entrega', 'entregue', 120, 'respondida', 6, 'Interfone não funcionava.');
  tr := pg_temp.trat(r, 'resolvida', eu, 2, 72, 30, 'Interfone trocado; cliente confirmou.', 0, 'Obra e qualidade');
  perform pg_temp.contato(tr, 'telefone', 119, 'Agendamos a troca do interfone.', 'Troca do interfone', 118);
  r := pg_temp.convite(-1250, -2250, 'pos_entrega', 'pos_entrega', 'entregue', 110, 'respondida', 6, 'Demora na entrega do manual do proprietário.');
  tr := pg_temp.trat(r, 'resolvida', eu, 2, 72, 20, 'Manual enviado por e-mail e entregue impresso.', 0, 'Documentação e contrato');
  perform pg_temp.contato(tr, 'email', 109, 'Enviamos o manual em PDF.', 'Entregar manual impresso', 108);
  r := pg_temp.convite(-1251, -2255, 'pos_entrega', 'pos_entrega', 'entregue', 100, 'respondida', 5, 'Tomada da cozinha sem energia.');
  tr := pg_temp.trat(r, 'resolvida', eu, 2, 72, 40, 'Eletricista refez o circuito.', 0, 'Obra e qualidade');
  perform pg_temp.contato(tr, 'whatsapp', 99, 'Eletricista agendado.', 'Visita do eletricista', 98);

  -- TRATATIVAS RESOLVIDAS FORA DO PRAZO e REABERTAS (Parque das Águas).
  -- Planos: vencido (Heitor) e concluído (Lívia).
  r := pg_temp.convite(-1252, -2256, 'um_ano', 'um_ano', 'entregue', 40, 'respondida', 5, 'Infiltração voltou depois do reparo.');
  perform pg_temp.trat(r, 'resolvida', eu, 2, 48, 200, 'Segundo reparo feito com outra empresa.', 1, 'Obra e qualidade', 'alta');
  r := pg_temp.convite(-1253, -2257, 'um_ano', 'um_ano', 'entregue', 35, 'respondida', 5, 'Portão da garagem quebra toda semana.');
  perform pg_temp.trat(r, 'resolvida', eu, 2, 48, 150, 'Motor do portão substituído.', 1, 'Obra e qualidade');
  r := pg_temp.convite(-1254, -2258, 'um_ano', 'um_ano', 'entregue', 30, 'respondida', 6, 'A cobrança do IPTU veio no meu nome errado.');
  perform pg_temp.trat(r, 'resolvida', eu, 2, 48, 120, 'Cadastro corrigido na prefeitura.', 2, 'Documentação e contrato');
  perform pg_temp.plano(-1252, 'Revisão completa da impermeabilização.', 5, 'aberta', 20);
  perform pg_temp.plano(-1253, 'Acompanhar o portão por 30 dias.', 2, 'concluida', 20);
  perform pg_temp.plano(-1254, 'Ligar para o cliente após a correção do IPTU.', 8, 'cancelada', 15);
end $$;

-- Pendências de vistoria e chaves (Mirante entrega em 20 dias), como a rotina diária faz.
select public.sc_atualizar_pendencias();

-- Conferência.
select (select count(*) from public.sc_pessoas where idpessoa_cv between -1299 and -1201) as pessoas,
       (select count(*) from public.sc_reservas where idreserva_cv between -2299 and -2201) as reservas,
       (select count(*) from public.sc_convites where idpessoa_cv between -1299 and -1201) as convites,
       (select count(*) from public.sc_respostas where idpessoa_cv between -1299 and -1201) as respostas,
       (select count(*) from public.sc_tratativas where idpessoa_cv between -1299 and -1201) as tratativas,
       (select count(*) from public.sc_planos_acao where idpessoa_cv between -1299 and -1201) as planos,
       (select count(*) from public.sc_inspecoes where idreserva_cv between -2299 and -2201) as inspecoes,
       (select count(*) from public.sc_tratativa_contatos c join public.sc_tratativas t on t.id = c.tratativa_id
         where t.idpessoa_cv between -1299 and -1201) as contatos;

commit;
