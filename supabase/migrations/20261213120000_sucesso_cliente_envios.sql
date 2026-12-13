-- =============================================================================
-- Sucesso do Cliente — fase 3: ativação, automação, e-mail (Brevo), simulação,
-- envio manual, visitas à obra e descadastro
-- -----------------------------------------------------------------------------
-- Plano: docs/sucesso-do-cliente.md.
--
-- Tudo nasce desligado (pedido do usuário):
--   • sc_config.modo = 'simulacao': a rotina só calcula o que sairia (aba Envios);
--     nenhum convite automático é criado e nenhum e-mail vai a cliente.
--   • sem remetente e sem endereço do site, o modo 'envio' nem pode ser ligado.
--   • as pesquisas continuam desativadas (sc_ativar_pesquisa liga uma a uma).
--
-- Regras (docs): convite só quando a data de disparo (fato + prazo) cai a partir
-- da ativação da pesquisa e no máximo 30 dias atrás (sem fila retroativa); nunca
-- a mesma pesquisa para a mesma pessoa, unidade e evento; obra (ciclo e visita)
-- respeita 30 dias desde o último convite da pessoa; distrato, bloqueio e
-- descadastro barram; um lembrete 3 dias depois do convite, com o mesmo link.
--
-- Compra: o fato é o que vier primeiro entre a venda e o contrato. A venda na
-- Tabela de Vendas dispara a sincronização com o CV (20261212230000), que traz a
-- reserva com a data da venda; não há caminho separado para não duplicar.
--
-- Envio: sc_processar_envios (cron, 30 em 30 min) cria convites e a fila em
-- sc_mensagens e chama a edge function sc-enviar, que manda pelo Brevo dentro do
-- horário e do limite diário. sc-brevo-webhook registra entrega, abertura,
-- clique, falha e descadastro.
--
-- Reverter: drop das tabelas sc_mensagens, sc_visita_pessoas, sc_visitas_obra;
--   drop das colunas novas de sc_config, sc_segredos, sc_convites e
--   sc_pesquisa_versoes; drop das funções novas; cron.unschedule('sc-envios');
--   reaplicar as funções da 20261213100000.
-- =============================================================================

-- ── 1. Configuração, segredos e colunas novas ────────────────────────────────

alter table public.sc_config
  add column if not exists modo text not null default 'simulacao',
  add column if not exists remetente_email text,
  add column if not exists remetente_nome text not null default 'Uchôa Empreendimentos',
  add column if not exists responder_para text,
  -- Endereço público do Orbit, base dos links nos e-mails (https://...).
  add column if not exists site_url text,
  -- Horário comercial de Brasília (início inclusivo, fim exclusivo), seg. a sex.
  add column if not exists envio_inicio int not null default 9,
  add column if not exists envio_fim int not null default 18,
  add column if not exists limite_diario int not null default 200,
  add column if not exists modo_alterado_em timestamptz,
  add column if not exists modo_alterado_por uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sc_config_modo_check') then
    alter table public.sc_config add constraint sc_config_modo_check check (modo in ('simulacao', 'envio'));
    alter table public.sc_config add constraint sc_config_horario_check
      check (envio_inicio between 0 and 23 and envio_fim between 1 and 24 and envio_inicio < envio_fim);
    alter table public.sc_config add constraint sc_config_limite_check check (limite_diario between 1 and 5000);
  end if;
end $$;

-- Segredo do endereço do webhook do Brevo (?t=...). RLS sem política (fase 1).
alter table public.sc_segredos
  add column if not exists webhook_token text not null default encode(extensions.gen_random_bytes(24), 'hex');

-- Texto do e-mail: {assunto, texto, lembrete_assunto, lembrete_texto, botao}.
alter table public.sc_pesquisa_versoes add column if not exists mensagens jsonb not null default '{}';

alter table public.sc_convites
  add column if not exists origem text not null default 'teste',
  add column if not exists data_disparo date;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sc_convites_origem_check') then
    alter table public.sc_convites add constraint sc_convites_origem_check check (origem in ('teste', 'automatico', 'manual'));
  end if;
end $$;

-- ── 2. Tabelas ───────────────────────────────────────────────────────────────

-- Cada tentativa de contato por canal (hoje só e-mail; WhatsApp desligado).
create table if not exists public.sc_mensagens (
  id uuid primary key default gen_random_uuid(),
  convite_id uuid not null references public.sc_convites(id) on delete cascade,
  tipo text not null check (tipo in ('convite', 'lembrete')),
  canal text not null default 'email' check (canal in ('email', 'whatsapp')),
  destino text not null,
  -- Pedida por alguém no Orbit (envio manual ou e-mail de teste): sai na hora,
  -- fora do horário comercial, mas conta no limite diário.
  manual boolean not null default false,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviada', 'entregue', 'aberta', 'clicada', 'falhou', 'cancelada')),
  tentativas int not null default 0,
  erro text,
  provedor_id text,
  criada_em timestamptz not null default now(),
  enviada_em timestamptz,
  entregue_em timestamptz,
  aberta_em timestamptz,
  clicada_em timestamptz,
  falha_em timestamptz,
  unique (convite_id, tipo)
);
create index if not exists sc_mensagens_status on public.sc_mensagens (status, criada_em);
create index if not exists sc_mensagens_provedor on public.sc_mensagens (provedor_id);

-- Visitas à obra, registradas à mão: cada visita é um evento da pesquisa de obra.
create table if not exists public.sc_visitas_obra (
  id uuid primary key default gen_random_uuid(),
  idempreendimento_cv bigint not null references public.sc_empreendimentos(idempreendimento_cv) on delete cascade,
  data date not null,
  observacao text,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create table if not exists public.sc_visita_pessoas (
  visita_id uuid not null references public.sc_visitas_obra(id) on delete cascade,
  idreserva_cv bigint not null references public.sc_reservas(idreserva_cv) on delete cascade,
  idpessoa_cv bigint not null references public.sc_pessoas(idpessoa_cv) on delete cascade,
  primary key (visita_id, idreserva_cv, idpessoa_cv)
);

do $$
declare t text;
begin
  foreach t in array array['sc_mensagens', 'sc_visitas_obra', 'sc_visita_pessoas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))',
                   t || '_ler', t);
  end loop;
  execute 'drop trigger if exists sc_auditar on public.sc_visitas_obra';
  execute 'create trigger sc_auditar after insert or update or delete on public.sc_visitas_obra for each row execute function public.sc_auditar()';
end $$;

-- ── 3. Textos de e-mail das pesquisas prontas ────────────────────────────────

update public.sc_pesquisa_versoes v
   set mensagens = jsonb_build_object(
         'assunto', t.assunto,
         'texto', 'Olá, {nome}!' || E'\n\n' || t.frase || E'\n\n' || 'Leva menos de um minuto. Obrigado por nos ajudar a melhorar.',
         'lembrete_assunto', 'Lembrete: ' || t.assunto,
         'lembrete_texto', 'Olá, {nome}!' || E'\n\n' || 'Ainda dá tempo de responder a nossa pesquisa. A sua opinião faz diferença para nós.',
         'botao', 'Responder pesquisa')
  from public.sc_pesquisas p,
       (values
         ('compra', 'Como foi a sua compra, {nome}?', 'Queremos saber como foi a compra da sua unidade {unidade} no {empreendimento}.'),
         ('obra', '{nome}, como está sendo acompanhar a sua obra?', 'Queremos saber como está sendo acompanhar a obra do {empreendimento}.'),
         ('vistoria', 'Como foi a vistoria da sua unidade?', 'Queremos saber como foi a vistoria da unidade {unidade}.'),
         ('chaves', '{nome}, como foi receber as suas chaves?', 'Queremos saber como foi a entrega das chaves da unidade {unidade} no {empreendimento}.'),
         ('pos_entrega', 'Como estão os primeiros meses no seu imóvel?', 'Já faz alguns meses que você recebeu a unidade {unidade}. Queremos saber como está sendo.'),
         ('um_ano', 'Um ano no seu imóvel: conte para a gente', 'Faz um ano que você recebeu as chaves da unidade {unidade}. Queremos saber como tem sido.'),
         ('assistencia', 'Como foi o atendimento da assistência técnica?', 'Queremos saber como foi o atendimento da assistência técnica na unidade {unidade}.')
       ) as t(chave, assunto, frase)
 where p.id = v.pesquisa_id and p.chave = t.chave and v.mensagens = '{}'::jsonb;

-- ── 4. Conteúdo da versão: agora com os textos do e-mail ─────────────────────

create or replace function public.sc_normalizar_conteudo(p_escalas text[], p_c jsonb)
returns jsonb
language plpgsql stable
set search_path = public
as $$
declare
  v_perg jsonb := p_c -> 'perguntas';
  v_vis jsonb := coalesce(p_c -> 'visual', '{}');
  v_acao jsonb := coalesce(p_c -> 'acao_promotor', '{}');
  v_msg jsonb := coalesce(p_c -> 'mensagens', '{}');
  q jsonb;
  n int := 0;
  v_tipo text;
  v_ids text[] := '{}';
  v_ops jsonb;
  v_escalas text[] := '{}';
  v_saida jsonb := '[]';
  v_tipo_acao text := coalesce(public.sc_texto(v_acao ->> 'tipo'), 'nenhuma');
begin
  if v_perg is null or jsonb_typeof(v_perg) <> 'array' or jsonb_array_length(v_perg) = 0 then
    raise exception 'A pesquisa precisa de pelo menos uma pergunta.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_perg) > 20 then
    raise exception 'Use no máximo 20 perguntas.' using errcode = '22023';
  end if;

  for q in select value from jsonb_array_elements(v_perg) loop
    n := n + 1;
    v_tipo := q ->> 'tipo';
    if v_tipo is null or v_tipo not in ('nps', 'csat', 'ces', 'texto', 'escolha', 'multipla', 'sim_nao') then
      raise exception 'Pergunta %: tipo inválido.', n using errcode = '22023';
    end if;
    if coalesce(q ->> 'id', '') !~ '^[a-z0-9_]{1,40}$' or (q ->> 'id') = any(v_ids) then
      raise exception 'Pergunta %: identificador inválido ou repetido.', n using errcode = '22023';
    end if;
    v_ids := v_ids || (q ->> 'id');
    if public.sc_texto(q ->> 'titulo') is null then
      raise exception 'A pergunta % está sem texto.', n using errcode = '22023';
    end if;
    if length(q ->> 'titulo') > 300 then
      raise exception 'Pergunta %: texto longo demais (máximo de 300 caracteres).', n using errcode = '22023';
    end if;
    if v_tipo in ('nps', 'csat', 'ces') then
      if v_tipo = any(v_escalas) then
        raise exception 'A escala % aparece duas vezes.', upper(v_tipo) using errcode = '22023';
      end if;
      v_escalas := v_escalas || v_tipo;
    end if;
    v_ops := null;
    if v_tipo in ('escolha', 'multipla') then
      v_ops := q -> 'opcoes';
      if v_ops is null or jsonb_typeof(v_ops) <> 'array' or jsonb_array_length(v_ops) not between 2 and 12 then
        raise exception 'Pergunta %: informe de 2 a 12 opções.', n using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements(v_ops) o
                  where jsonb_typeof(o) <> 'string' or public.sc_texto(o #>> '{}') is null or length(o #>> '{}') > 120) then
        raise exception 'Pergunta %: há opção vazia ou longa demais (máximo de 120 caracteres).', n using errcode = '22023';
      end if;
      if (select count(distinct btrim(o)) from jsonb_array_elements_text(v_ops) o) <> jsonb_array_length(v_ops) then
        raise exception 'Pergunta %: há opções repetidas.', n using errcode = '22023';
      end if;
      select jsonb_agg(btrim(o)) into v_ops from jsonb_array_elements_text(v_ops) o;
    end if;

    v_saida := v_saida || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', q ->> 'id',
      'tipo', v_tipo,
      'titulo', btrim(q ->> 'titulo'),
      'obrigatoria', case when v_tipo in ('nps', 'csat', 'ces') then true
                          else coalesce((q ->> 'obrigatoria')::boolean, false) end,
      'fixa', case when v_tipo in ('nps', 'csat', 'ces') or q ->> 'id' = 'motivo' then true end,
      'opcoes', v_ops,
      'rotulo_min', case when v_tipo in ('nps', 'csat', 'ces') then left(public.sc_texto(q ->> 'rotulo_min'), 40) end,
      'rotulo_max', case when v_tipo in ('nps', 'csat', 'ces') then left(public.sc_texto(q ->> 'rotulo_max'), 40) end
    )));
  end loop;

  if (select array_agg(e order by e) from unnest(v_escalas) e) is distinct from
     (select array_agg(e order by e) from unnest(p_escalas) e) then
    raise exception 'As perguntas de nota desta pesquisa não podem ser removidas nem trocadas.' using errcode = '22023';
  end if;
  if v_saida -> -1 ->> 'id' is distinct from 'motivo' or v_saida -> -1 ->> 'tipo' <> 'texto' then
    raise exception 'A última pergunta é sempre a do motivo da nota.' using errcode = '22023';
  end if;

  if public.sc_texto(v_vis ->> 'cor') is not null and v_vis ->> 'cor' !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'Cor inválida: use o formato #RRGGBB.' using errcode = '22023';
  end if;
  if public.sc_texto(v_vis ->> 'capa_url') is not null and v_vis ->> 'capa_url' !~ '^https://\S+$' then
    raise exception 'A imagem de capa precisa de um endereço começando com https://.' using errcode = '22023';
  end if;
  if length(coalesce(v_vis ->> 'titulo', '')) > 120 or length(coalesce(v_vis ->> 'introducao', '')) > 600
     or length(coalesce(v_vis ->> 'agradecimento', '')) > 600 then
    raise exception 'Título até 120 caracteres; abertura e agradecimento até 600.' using errcode = '22023';
  end if;

  if v_tipo_acao not in ('nenhuma', 'indicacao', 'depoimento', 'link') then
    raise exception 'Ação para promotores inválida.' using errcode = '22023';
  end if;
  if v_tipo_acao = 'link' and coalesce(v_acao ->> 'link', '') !~ '^https://\S+$' then
    raise exception 'Informe o endereço (https://) do botão para quem deu nota alta.' using errcode = '22023';
  end if;
  if length(coalesce(v_acao ->> 'titulo', '')) > 120 or length(coalesce(v_acao ->> 'texto', '')) > 600
     or length(coalesce(v_acao ->> 'botao', '')) > 40 then
    raise exception 'Ação para promotores: título até 120, texto até 600 e botão até 40 caracteres.' using errcode = '22023';
  end if;

  if length(coalesce(v_msg ->> 'assunto', '')) > 120 or length(coalesce(v_msg ->> 'lembrete_assunto', '')) > 120
     or length(coalesce(v_msg ->> 'texto', '')) > 2000 or length(coalesce(v_msg ->> 'lembrete_texto', '')) > 2000
     or length(coalesce(v_msg ->> 'botao', '')) > 40 then
    raise exception 'E-mail: assuntos até 120 caracteres, textos até 2.000 e botão até 40.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'perguntas', v_saida,
    'visual', jsonb_strip_nulls(jsonb_build_object(
      'titulo', public.sc_texto(v_vis ->> 'titulo'),
      'introducao', public.sc_texto(v_vis ->> 'introducao'),
      'agradecimento', public.sc_texto(v_vis ->> 'agradecimento'),
      'cor', public.sc_texto(v_vis ->> 'cor'),
      'capa_url', public.sc_texto(v_vis ->> 'capa_url'))),
    'acao_promotor', case when v_tipo_acao = 'nenhuma' then '{"tipo": "nenhuma"}'::jsonb
      else jsonb_strip_nulls(jsonb_build_object(
        'tipo', v_tipo_acao,
        'titulo', public.sc_texto(v_acao ->> 'titulo'),
        'texto', public.sc_texto(v_acao ->> 'texto'),
        'botao', public.sc_texto(v_acao ->> 'botao'),
        'link', case when v_tipo_acao = 'link' then public.sc_texto(v_acao ->> 'link') end)) end,
    'mensagens', jsonb_strip_nulls(jsonb_build_object(
      'assunto', public.sc_texto(v_msg ->> 'assunto'),
      'texto', public.sc_texto(v_msg ->> 'texto'),
      'lembrete_assunto', public.sc_texto(v_msg ->> 'lembrete_assunto'),
      'lembrete_texto', public.sc_texto(v_msg ->> 'lembrete_texto'),
      'botao', public.sc_texto(v_msg ->> 'botao')))
  );
end;
$$;
revoke all on function public.sc_normalizar_conteudo(text[], jsonb) from public, anon, authenticated;

create or replace function public.sc_salvar_pesquisa(p_id uuid, p_config jsonb, p_conteudo jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.sc_pesquisas;
  v public.sc_pesquisa_versoes;
  v_c jsonb;
  v_prazo int;
  v_emps bigint[];
  v_canal text := coalesce(public.sc_texto(p_config ->> 'canal'), 'email');
  v_num int;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into p from public.sc_pesquisas where id = p_id for update;
  if not found then raise exception 'Pesquisa não encontrada.' using errcode = 'P0002'; end if;

  if public.sc_texto(p_config ->> 'nome') is null or length(p_config ->> 'nome') > 80 then
    raise exception 'Dê um nome à pesquisa (até 80 caracteres).' using errcode = '22023';
  end if;
  if p.gatilho <> 'manual' then
    if coalesce(p_config ->> 'prazo_dias', '') !~ '^\d{1,3}$' then
      raise exception 'Informe o prazo em dias.' using errcode = '22023';
    end if;
    v_prazo := (p_config ->> 'prazo_dias')::int;
    if p.gatilho = 'obra' and v_prazo not between 30 and 365 then
      raise exception 'O ciclo da obra vai de 30 a 365 dias.' using errcode = '22023';
    end if;
    if v_prazo > 730 then raise exception 'Prazo de no máximo 730 dias.' using errcode = '22023'; end if;
  end if;
  if v_canal not in ('email', 'whatsapp', 'whatsapp_email') then
    raise exception 'Canal inválido.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_config -> 'empreendimentos') = 'array' then
    select array_agg(distinct x::bigint) into v_emps
      from jsonb_array_elements_text(p_config -> 'empreendimentos') x
     where x ~ '^\d+$';
    if v_emps is null then
      raise exception 'Escolha pelo menos um empreendimento, ou "Todos".' using errcode = '22023';
    end if;
  end if;

  v_c := public.sc_normalizar_conteudo(p.escalas, p_conteudo);
  if p.ativa and (v_c -> 'mensagens' ->> 'assunto' is null or v_c -> 'mensagens' ->> 'texto' is null) then
    raise exception 'Pesquisa ativa precisa do assunto e do texto do e-mail.' using errcode = '22023';
  end if;

  update public.sc_pesquisas
     set nome = btrim(p_config ->> 'nome'), prazo_dias = v_prazo, empreendimentos = v_emps, canal = v_canal,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;

  select * into v from public.sc_pesquisa_versoes where id = p.versao_atual;
  if v.perguntas = v_c -> 'perguntas' and v.visual = v_c -> 'visual' and v.acao_promotor = v_c -> 'acao_promotor'
     and v.mensagens = v_c -> 'mensagens' then
    return jsonb_build_object('numero', v.numero, 'nova', false);
  end if;

  if exists (select 1 from public.sc_respostas where versao_id = v.id and not teste) then
    select max(numero) + 1 into v_num from public.sc_pesquisa_versoes where pesquisa_id = p_id;
    insert into public.sc_pesquisa_versoes (pesquisa_id, numero, perguntas, visual, acao_promotor, mensagens, criada_por)
    values (p_id, v_num, v_c -> 'perguntas', v_c -> 'visual', v_c -> 'acao_promotor', v_c -> 'mensagens', auth.uid())
    returning * into v;
    update public.sc_pesquisas set versao_atual = v.id where id = p_id;
    return jsonb_build_object('numero', v.numero, 'nova', true);
  end if;

  update public.sc_pesquisa_versoes
     set perguntas = v_c -> 'perguntas', visual = v_c -> 'visual', acao_promotor = v_c -> 'acao_promotor',
         mensagens = v_c -> 'mensagens', editada_em = now(), editada_por = auth.uid()
   where id = v.id;
  return jsonb_build_object('numero', v.numero, 'nova', false);
end;
$$;

-- ── 5. Ativação e configuração do envio ──────────────────────────────────────

/**
 * Liga ou desliga uma pesquisa. Ao ligar, ativada_em = agora: só entram convites
 * com data de disparo a partir de hoje (sem fila retroativa). Ao desligar, a fila
 * ainda não enviada daquela pesquisa é cancelada.
 */
create or replace function public.sc_ativar_pesquisa(p_id uuid, p_ativa boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.sc_pesquisas;
  v_msg jsonb;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into p from public.sc_pesquisas where id = p_id for update;
  if not found then raise exception 'Pesquisa não encontrada.' using errcode = 'P0002'; end if;
  if p.ativa = coalesce(p_ativa, false) then return; end if;

  if p_ativa then
    select mensagens into v_msg from public.sc_pesquisa_versoes where id = p.versao_atual;
    if public.sc_texto(v_msg ->> 'assunto') is null or public.sc_texto(v_msg ->> 'texto') is null then
      raise exception 'Escreva o assunto e o texto do e-mail antes de ativar.' using errcode = '22023';
    end if;
    update public.sc_pesquisas set ativa = true, ativada_em = now(), updated_at = now(), updated_by = auth.uid() where id = p_id;
  else
    update public.sc_pesquisas set ativa = false, updated_at = now(), updated_by = auth.uid() where id = p_id;
    update public.sc_mensagens m set status = 'cancelada', erro = 'Pesquisa desativada'
      from public.sc_convites c
     where c.id = m.convite_id and c.pesquisa_id = p_id and m.status = 'pendente' and not m.manual;
  end if;
end;
$$;

create or replace function public.sc_salvar_envio(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
  v_modo text := coalesce(public.sc_texto(p ->> 'modo'), 'simulacao');
  v_rem text := lower(public.sc_texto(p ->> 'remetente_email'));
  v_resp text := lower(public.sc_texto(p ->> 'responder_para'));
  v_site text := rtrim(public.sc_texto(p ->> 'site_url'), '/');
  v_ini int;
  v_fim int;
  v_lim int;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into cfg from public.sc_config where id = 'default' for update;
  if v_modo not in ('simulacao', 'envio') then raise exception 'Modo inválido.' using errcode = '22023'; end if;
  if v_rem is not null and v_rem !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail do remetente inválido.' using errcode = '22023';
  end if;
  if v_resp is not null and v_resp !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail de resposta inválido.' using errcode = '22023';
  end if;
  if v_site is not null and v_site !~ '^https://[^\s/]+$' then
    raise exception 'Endereço do site inválido: use https:// e só o domínio.' using errcode = '22023';
  end if;
  if coalesce(p ->> 'envio_inicio', '') !~ '^\d{1,2}$' or coalesce(p ->> 'envio_fim', '') !~ '^\d{1,2}$'
     or coalesce(p ->> 'limite_diario', '') !~ '^\d{1,4}$' then
    raise exception 'Informe horário e limite diário.' using errcode = '22023';
  end if;
  v_ini := (p ->> 'envio_inicio')::int; v_fim := (p ->> 'envio_fim')::int; v_lim := (p ->> 'limite_diario')::int;
  if v_ini > 23 or v_fim > 24 or v_ini >= v_fim then raise exception 'Horário inválido.' using errcode = '22023'; end if;
  if v_lim < 1 or v_lim > 5000 then raise exception 'Limite diário entre 1 e 5.000.' using errcode = '22023'; end if;
  if v_modo = 'envio' and (v_rem is null or v_site is null) then
    raise exception 'Para enviar de verdade, configure o remetente e o endereço do site.' using errcode = '22023';
  end if;

  update public.sc_config
     set modo = v_modo,
         remetente_email = v_rem,
         remetente_nome = coalesce(left(public.sc_texto(p ->> 'remetente_nome'), 80), 'Uchôa Empreendimentos'),
         responder_para = v_resp,
         site_url = v_site,
         envio_inicio = v_ini, envio_fim = v_fim, limite_diario = v_lim,
         modo_alterado_em = case when cfg.modo <> v_modo then now() else modo_alterado_em end,
         modo_alterado_por = case when cfg.modo <> v_modo then auth.uid() else modo_alterado_por end,
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

/** Endereço secreto do webhook do Brevo (só para quem edita o módulo). */
create or replace function public.sc_webhook_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  return (select webhook_token from public.sc_segredos where id = 'default');
end;
$$;

-- ── 6. Quem receberia o quê ──────────────────────────────────────────────────

/**
 * Convites devidos hoje pelas pesquisas ativas (gatilhos automáticos).
 * situacao: enviar | adiado (intervalo de 30 dias da obra) | sem_email |
 * bloqueado | descadastrado. Sem checagem de permissão: só para uso interno.
 */
create or replace function public.sc_candidatos_interno(p_hoje date)
returns table (
  pesquisa_id uuid, gatilho text, idpessoa_cv bigint, idreserva_cv bigint, idempreendimento_cv bigint,
  evento text, fato date, data_disparo date, email text, situacao text
)
language sql stable
set search_path = public
as $$
  with p as (
    select id, gatilho, prazo_dias, empreendimentos, (ativada_em at time zone 'America/Sao_Paulo')::date as ativada
      from public.sc_pesquisas
     where ativa and gatilho <> 'manual' and ativada_em is not null
  ),
  d as (
    select rp.idreserva_cv, rp.idpessoa_cv, r.idempreendimento_cv,
           least(r.data_venda, r.data_contrato) as compra, r.data_vistoria, r.data_chaves
      from public.sc_reserva_pessoas rp
      join public.sc_reservas r on r.idreserva_cv = rp.idreserva_cv
     where rp.ativo_cv and rp.papel <> 'ex_titular' and coalesce(rp.recebe_pesquisa, rp.papel = 'titular')
       and not r.distrato and r.data_cancelamento is null and r.ativo_cv
  ),
  ev as (
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'compra'::text as evento, d.compra as fato, d.compra + p.prazo_dias as disparo
      from p join d on p.gatilho = 'contrato' where d.compra is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'vistoria', d.data_vistoria, d.data_vistoria + p.prazo_dias
      from p join d on p.gatilho = 'vistoria' where d.data_vistoria is not null
    union all
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           p.gatilho, d.data_chaves, d.data_chaves + p.prazo_dias
      from p join d on p.gatilho in ('chaves', 'pos_entrega', 'um_ano') where d.data_chaves is not null
    union all
    -- Obra: o ciclo mais recente já vencido, enquanto as chaves não foram entregues.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'obra:' || c.k, d.compra, d.compra + c.k * p.prazo_dias
      from p join d on p.gatilho = 'obra'
      cross join lateral (select (p_hoje - d.compra) / p.prazo_dias as k) c
     where d.compra is not null and p.prazo_dias > 0 and c.k >= 1
       and (d.data_chaves is null or d.compra + c.k * p.prazo_dias < d.data_chaves)
    union all
    -- Visita à obra: um dia depois da visita.
    select p.id, p.gatilho, p.empreendimentos, p.ativada, d.idpessoa_cv, d.idreserva_cv, d.idempreendimento_cv,
           'visita:' || v.id, v.data, v.data + 1
      from p
      join public.sc_visitas_obra v on p.gatilho = 'obra'
      join public.sc_visita_pessoas vp on vp.visita_id = v.id
      join d on d.idreserva_cv = vp.idreserva_cv and d.idpessoa_cv = vp.idpessoa_cv
  )
  select ev.id, ev.gatilho, ev.idpessoa_cv, ev.idreserva_cv, ev.idempreendimento_cv, ev.evento, ev.fato, ev.disparo,
         coalesce(pe.email_manual, pe.email_cv),
         case
           when pe.descadastrado_em is not null then 'descadastrado'
           when pe.bloqueado then 'bloqueado'
           when coalesce(pe.email_manual, pe.email_cv) is null then 'sem_email'
           when ev.gatilho = 'obra' and exists (
             select 1 from public.sc_convites x
              where x.idpessoa_cv = ev.idpessoa_cv and not x.teste and x.criado_em > now() - interval '30 days') then 'adiado'
           else 'enviar'
         end
    from ev
    join public.sc_pessoas pe on pe.idpessoa_cv = ev.idpessoa_cv
   where (ev.empreendimentos is null or ev.idempreendimento_cv = any(ev.empreendimentos))
     and ev.disparo <= p_hoje
     and ev.disparo >= greatest(ev.ativada, p_hoje - 30)
     and not exists (
       select 1 from public.sc_convites x
        where x.pesquisa_id = ev.id and x.idpessoa_cv = ev.idpessoa_cv
          and coalesce(x.idreserva_cv, 0) = ev.idreserva_cv and x.evento = ev.evento and not x.teste);
$$;
revoke all on function public.sc_candidatos_interno(date) from public, anon, authenticated;

/** A lista da simulação (aba Envios): o que sairia hoje, com nomes. */
create or replace function public.sc_simulacao()
returns table (
  pesquisa_id uuid, pesquisa text, idpessoa_cv bigint, nome text, idreserva_cv bigint, empreendimento text,
  unidade text, evento text, fato date, data_disparo date, email text, situacao text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  return query
    select c.pesquisa_id, p.nome, c.idpessoa_cv, pe.nome, c.idreserva_cv, coalesce(e.nome, r.empreendimento),
           nullif(concat_ws(' · ', r.bloco, r.unidade), ''), c.evento, c.fato, c.data_disparo, c.email, c.situacao
      from public.sc_candidatos_interno(public.sc_hoje()) c
      join public.sc_pesquisas p on p.id = c.pesquisa_id
      join public.sc_pessoas pe on pe.idpessoa_cv = c.idpessoa_cv
      join public.sc_reservas r on r.idreserva_cv = c.idreserva_cv
      left join public.sc_empreendimentos e on e.idempreendimento_cv = r.idempreendimento_cv
     order by c.data_disparo, p.ordem, pe.nome;
end;
$$;

-- ── 7. Rotina de envio ───────────────────────────────────────────────────────

/** Chama a edge function sc-enviar (fila de e-mails). */
create or replace function public.sc_chamar_envio()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://quyoeoftqackmrjxpreb.supabase.co/functions/v1/sc-enviar',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"origem": "rotina"}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;
revoke all on function public.sc_chamar_envio() from public, anon, authenticated;

/**
 * Cria os convites devidos e os lembretes e chama o envio. Em simulação (ou sem
 * remetente / site), não faz nada. Devolve quantos convites criou.
 */
create or replace function public.sc_processar_envios()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
  c record;
  v_conv uuid;
  n int := 0;
begin
  select * into cfg from public.sc_config where id = 'default';
  if cfg.modo <> 'envio' or cfg.remetente_email is null or cfg.site_url is null then return 0; end if;

  -- Obra por último: o intervalo de 30 dias considera os convites criados antes no mesmo laço.
  for c in
    select * from public.sc_candidatos_interno(public.sc_hoje())
     where situacao = 'enviar'
     order by (gatilho = 'obra'), data_disparo
  loop
    if c.gatilho = 'obra' and exists (
         select 1 from public.sc_convites x
          where x.idpessoa_cv = c.idpessoa_cv and not x.teste and x.criado_em > now() - interval '30 days') then
      continue;
    end if;
    v_conv := null;
    insert into public.sc_convites (pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, evento, origem, data_disparo)
    select c.pesquisa_id, p.versao_atual, c.idpessoa_cv, c.idreserva_cv, c.evento, 'automatico', c.data_disparo
      from public.sc_pesquisas p where p.id = c.pesquisa_id
    on conflict do nothing
    returning id into v_conv;
    if v_conv is null then continue; end if;
    insert into public.sc_mensagens (convite_id, tipo, destino) values (v_conv, 'convite', c.email);
    n := n + 1;
  end loop;

  -- Um lembrete, 3 dias depois do convite, com o mesmo link (se ainda faltar mais de 1 dia para expirar).
  insert into public.sc_mensagens (convite_id, tipo, destino)
  select cv.id, 'lembrete', m.destino
    from public.sc_convites cv
    join public.sc_mensagens m on m.convite_id = cv.id and m.tipo = 'convite'
    join public.sc_pesquisas p on p.id = cv.pesquisa_id
   where not cv.teste and cv.respondido_em is null and cv.cancelado_em is null
     and cv.expira_em > now() + interval '1 day'
     and m.status in ('enviada', 'entregue', 'aberta', 'clicada') and m.enviada_em <= now() - interval '3 days'
     and p.ativa
     and not exists (select 1 from public.sc_mensagens l where l.convite_id = cv.id and l.tipo = 'lembrete')
  on conflict do nothing;

  if exists (select 1 from public.sc_mensagens where status = 'pendente') then
    perform public.sc_chamar_envio();
  end if;
  return n;
end;
$$;
revoke all on function public.sc_processar_envios() from public, anon, authenticated;

select cron.unschedule('sc-envios') where exists (select 1 from cron.job where jobname = 'sc-envios');
select cron.schedule('sc-envios', '*/30 * * * *', $cron$ select public.sc_processar_envios(); $cron$);

-- ── 8. Envio manual (ex.: assistência técnica) ───────────────────────────────

/**
 * Convite manual para um comprador de uma unidade: devolve {token, enviar}.
 * p_referencia (ex.: número do chamado) identifica o evento; sem ela, cada clique
 * é um evento novo. E-mail só no modo de envio real; em simulação, só o link.
 */
create or replace function public.sc_convite_manual(
  p_pesquisa uuid, p_idreserva bigint, p_idpessoa bigint, p_referencia text, p_enviar boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.sc_pesquisas;
  cfg public.sc_config;
  pe public.sc_pessoas;
  r public.sc_reservas;
  v_email text;
  v_ref text := left(public.sc_texto(p_referencia), 60);
  v_evento text;
  v_conv public.sc_convites;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select * into p from public.sc_pesquisas where id = p_pesquisa;
  if not found then raise exception 'Pesquisa não encontrada.' using errcode = 'P0002'; end if;
  if not p.ativa then raise exception 'Ative a pesquisa antes de gerar convites.' using errcode = '22023'; end if;
  if not exists (select 1 from public.sc_reserva_pessoas
                  where idreserva_cv = p_idreserva and idpessoa_cv = p_idpessoa and ativo_cv and papel <> 'ex_titular') then
    raise exception 'Este cliente não é comprador ativo desta unidade.' using errcode = '22023';
  end if;
  select * into r from public.sc_reservas where idreserva_cv = p_idreserva;
  if r.distrato or r.data_cancelamento is not null or not r.ativo_cv then
    raise exception 'Unidade com distrato ou cancelada não recebe pesquisa.' using errcode = '22023';
  end if;
  select * into pe from public.sc_pessoas where idpessoa_cv = p_idpessoa;
  if pe.descadastrado_em is not null then raise exception 'O cliente pediu para não receber pesquisas.' using errcode = '22023'; end if;
  if pe.bloqueado then raise exception 'O contato deste cliente está bloqueado.' using errcode = '22023'; end if;
  v_email := coalesce(pe.email_manual, pe.email_cv);

  if coalesce(p_enviar, false) then
    select * into cfg from public.sc_config where id = 'default';
    if cfg.modo <> 'envio' or cfg.remetente_email is null or cfg.site_url is null then
      raise exception 'O envio por e-mail está desligado (modo simulação). Copie o link.' using errcode = '22023';
    end if;
    if v_email is null then raise exception 'Cliente sem e-mail. Copie o link.' using errcode = '22023'; end if;
  end if;

  v_evento := 'manual:' || coalesce(v_ref, to_char(now() at time zone 'America/Sao_Paulo', 'YYYYMMDD-HH24MISS'));
  begin
    insert into public.sc_convites (pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, evento, origem, data_disparo, criado_por)
    values (p.id, p.versao_atual, p_idpessoa, p_idreserva, v_evento, 'manual', public.sc_hoje(), auth.uid())
    returning * into v_conv;
  exception when unique_violation then
    raise exception 'Já existe convite desta pesquisa para este cliente com a referência "%".', v_ref using errcode = '23505';
  end;
  if coalesce(p_enviar, false) then
    insert into public.sc_mensagens (convite_id, tipo, destino, manual) values (v_conv.id, 'convite', v_email, true);
  end if;
  return jsonb_build_object('token', v_conv.token, 'enviar', coalesce(p_enviar, false));
end;
$$;

-- ── 9. Visitas à obra ────────────────────────────────────────────────────────

/** Cria ou edita uma visita. p_pessoas: [{idreserva_cv, idpessoa_cv}]. Devolve o id. */
create or replace function public.sc_salvar_visita(p_id uuid, p_idempreendimento bigint, p_data date, p_observacao text, p_pessoas jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  i jsonb;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_data is null or p_data > public.sc_hoje() then
    raise exception 'Informe a data da visita (não pode ser futura).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = p_idempreendimento) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;
  if p_pessoas is null or jsonb_typeof(p_pessoas) <> 'array' or jsonb_array_length(p_pessoas) = 0 then
    raise exception 'Escolha pelo menos um cliente que visitou.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.sc_visitas_obra (idempreendimento_cv, data, observacao, criado_por)
    values (p_idempreendimento, p_data, left(public.sc_texto(p_observacao), 500), auth.uid())
    returning id into v_id;
  else
    if exists (select 1 from public.sc_convites where evento = 'visita:' || v_id and not teste) then
      raise exception 'Esta visita já gerou convites e não pode mais ser alterada.' using errcode = '22023';
    end if;
    update public.sc_visitas_obra
       set idempreendimento_cv = p_idempreendimento, data = p_data, observacao = left(public.sc_texto(p_observacao), 500),
           updated_at = now(), updated_by = auth.uid()
     where id = v_id;
    if not found then raise exception 'Visita não encontrada.' using errcode = 'P0002'; end if;
    delete from public.sc_visita_pessoas where visita_id = v_id;
  end if;

  for i in select value from jsonb_array_elements(p_pessoas) loop
    if not exists (
      select 1 from public.sc_reserva_pessoas rp join public.sc_reservas r on r.idreserva_cv = rp.idreserva_cv
       where rp.idreserva_cv = (i ->> 'idreserva_cv')::bigint and rp.idpessoa_cv = (i ->> 'idpessoa_cv')::bigint
         and r.idempreendimento_cv = p_idempreendimento) then
      raise exception 'Cliente fora deste empreendimento.' using errcode = '22023';
    end if;
    insert into public.sc_visita_pessoas (visita_id, idreserva_cv, idpessoa_cv)
    values (v_id, (i ->> 'idreserva_cv')::bigint, (i ->> 'idpessoa_cv')::bigint)
    on conflict do nothing;
  end loop;
  return v_id;
end;
$$;

create or replace function public.sc_excluir_visita(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if exists (select 1 from public.sc_convites where evento = 'visita:' || p_id and not teste) then
    raise exception 'Esta visita já gerou convites e não pode ser excluída.' using errcode = '22023';
  end if;
  delete from public.sc_visitas_obra where id = p_id;
  if not found then raise exception 'Visita não encontrada.' using errcode = 'P0002'; end if;
end;
$$;

-- ── 10. Retorno do Brevo e descadastro ───────────────────────────────────────

/** Registra um evento do Brevo (chamada pela edge function sc-brevo-webhook). */
create or replace function public.sc_evento_email(p_provedor_id text, p_evento text, p_em timestamptz, p_detalhe text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.sc_mensagens;
  v_rank constant text[] := array['pendente', 'enviada', 'entregue', 'aberta', 'clicada'];
  v_novo text;
begin
  select * into m from public.sc_mensagens where provedor_id = p_provedor_id for update;
  if not found then return; end if;

  v_novo := case
    when p_evento = 'delivered' then 'entregue'
    when p_evento in ('opened', 'unique_opened', 'proxy_open') then 'aberta'
    when p_evento = 'click' then 'clicada'
    when p_evento in ('hard_bounce', 'invalid_email', 'blocked', 'error') then 'falhou'
  end;

  update public.sc_mensagens
     set entregue_em = case when p_evento = 'delivered' then coalesce(entregue_em, p_em) else entregue_em end,
         aberta_em = case when v_novo = 'aberta' then coalesce(aberta_em, p_em) else aberta_em end,
         clicada_em = case when v_novo = 'clicada' then coalesce(clicada_em, p_em) else clicada_em end,
         falha_em = case when v_novo = 'falhou' then coalesce(falha_em, p_em) else falha_em end,
         erro = case when v_novo = 'falhou' or p_evento = 'soft_bounce' then left(coalesce(p_detalhe, p_evento), 300) else erro end,
         -- Status só avança (entregue → aberta → clicada); falha vale sempre.
         status = case
           when v_novo = 'falhou' then 'falhou'
           when v_novo is not null and status <> 'falhou'
                and array_position(v_rank, v_novo) > coalesce(array_position(v_rank, status), 0) then v_novo
           else status end
   where id = m.id;

  if p_evento in ('unsubscribed', 'spam') then
    update public.sc_pessoas pe
       set descadastrado_em = coalesce(descadastrado_em, now()),
           descadastro_origem = coalesce(descadastro_origem, case when p_evento = 'spam' then 'email_spam' else 'email' end)
      from public.sc_convites c
     where c.id = m.convite_id and pe.idpessoa_cv = c.idpessoa_cv;
    update public.sc_mensagens set status = 'cancelada', erro = 'Cliente descadastrado'
     where status = 'pendente' and convite_id in (
       select id from public.sc_convites where idpessoa_cv = (select idpessoa_cv from public.sc_convites where id = m.convite_id));
  end if;
end;
$$;
revoke all on function public.sc_evento_email(text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.sc_evento_email(text, text, timestamptz, text) to service_role;

/** "Não quero mais receber": pelo link do e-mail ou da página. Link de teste não descadastra ninguém. */
create or replace function public.sc_descadastrar_publico(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.sc_convites;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return false; end if;
  select * into c from public.sc_convites where token = p_token;
  if not found then return false; end if;
  if c.teste then return true; end if;
  update public.sc_pessoas
     set descadastrado_em = coalesce(descadastrado_em, now()), descadastro_origem = coalesce(descadastro_origem, 'link')
   where idpessoa_cv = c.idpessoa_cv;
  update public.sc_mensagens set status = 'cancelada', erro = 'Cliente descadastrado'
   where status = 'pendente' and convite_id in (select id from public.sc_convites where idpessoa_cv = c.idpessoa_cv);
  return true;
end;
$$;

/** Igual à da fase 2, com pode_sair (link real, não de teste). */
create or replace function public.sc_pesquisa_publica(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.sc_convites;
  v public.sc_pesquisa_versoes;
  v_nome text;
  v_emp text;
  v_unid text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('estado', 'invalida'); end if;
  select * into c from public.sc_convites where token = p_token;
  if not found or c.cancelado_em is not null then return jsonb_build_object('estado', 'invalida'); end if;
  select * into v from public.sc_pesquisa_versoes where id = c.versao_id;

  if c.teste then
    v_nome := c.nome_teste; v_emp := 'Residencial Exemplo'; v_unid := 'Bloco A · 101';
  else
    select initcap(split_part(lower(btrim(nome)), ' ', 1)) into v_nome from public.sc_pessoas where idpessoa_cv = c.idpessoa_cv;
    select coalesce(e.nome, r.empreendimento), nullif(concat_ws(' · ', r.bloco, r.unidade), '')
      into v_emp, v_unid
      from public.sc_reservas r left join public.sc_empreendimentos e on e.idempreendimento_cv = r.idempreendimento_cv
     where r.idreserva_cv = c.idreserva_cv;
  end if;

  if c.respondido_em is not null then
    return jsonb_build_object('estado', 'respondida', 'nome', v_nome, 'visual', v.visual);
  end if;
  if c.expira_em < now() then
    return jsonb_build_object('estado', 'expirada', 'nome', v_nome, 'visual', v.visual);
  end if;

  update public.sc_convites set aberto_em = coalesce(aberto_em, now()) where id = c.id;

  return jsonb_build_object(
    'estado', 'aberta',
    'teste', c.teste,
    'pode_sair', not c.teste,
    'nome', v_nome,
    'empreendimento', v_emp,
    'unidade', v_unid,
    'perguntas', v.perguntas,
    'visual', v.visual,
    'acao_promotor', v.acao_promotor
  );
end;
$$;

-- ── 11. Permissões ───────────────────────────────────────────────────────────

do $$
declare f text;
begin
  foreach f in array array[
    'sc_salvar_pesquisa(uuid, jsonb, jsonb)',
    'sc_ativar_pesquisa(uuid, boolean)',
    'sc_salvar_envio(jsonb)',
    'sc_webhook_token()',
    'sc_simulacao()',
    'sc_convite_manual(uuid, bigint, bigint, text, boolean)',
    'sc_salvar_visita(uuid, bigint, date, text, jsonb)',
    'sc_excluir_visita(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['sc_pesquisa_publica(text)', 'sc_descadastrar_publico(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
