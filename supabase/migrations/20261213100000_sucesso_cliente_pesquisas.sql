-- =============================================================================
-- Sucesso do Cliente — fase 2: editor, pesquisas prontas e landing page
-- -----------------------------------------------------------------------------
-- Plano: docs/sucesso-do-cliente.md.
--
-- Pedido do usuário (2026-12-13): tudo nasce desativado. Nesta fase não existe
-- envio nem ativação: só o editor, a prévia e os links de TESTE (convite com
-- teste = true, sem cliente). Respostas de teste nunca entram nos indicadores e
-- não travam a versão. Ativação, envio por e-mail e automação vêm na fase 3.
--
-- Versões: o conteúdo (perguntas, visual, ação para promotores) vive em
-- sc_pesquisa_versoes. Salvar edita a versão atual enquanto ela não tiver
-- resposta real; com resposta real, salvar cria a versão seguinte — a resposta
-- antiga continua apontando para a versão que o cliente viu.
--
-- Página pública /pesquisa/<token>: só fala com três RPCs liberadas para anon
-- (sc_pesquisa_publica, sc_responder_pesquisa, sc_acao_promotor_publica). O token
-- (256 bits aleatórios) é o segredo do link e não dá acesso a mais nada; a página
-- recebe só o primeiro nome, o empreendimento e a unidade.
--
-- Reverter: drop table sc_depoimentos, sc_indicacoes, sc_respostas, sc_convites,
--   sc_pesquisa_versoes, sc_pesquisas cascade; drop das funções sc_* desta migração.
-- =============================================================================

-- ── 1. Tabelas ───────────────────────────────────────────────────────────────

create table if not exists public.sc_pesquisas (
  id uuid primary key default gen_random_uuid(),
  -- Pesquisa pronta (compra, obra, ...). Nulo = campanha criada no Orbit (fase 3).
  chave text unique,
  nome text not null,
  -- Indicador principal e escalas da pesquisa (fixas: não se mistura escala).
  indicador text not null check (indicador in ('nps', 'csat', 'ces')),
  escalas text[] not null,
  gatilho text not null check (gatilho in ('contrato', 'obra', 'vistoria', 'chaves', 'pos_entrega', 'um_ano', 'manual')),
  -- Dias depois do fato-base (na obra: tamanho do ciclo). Nulo no gatilho manual.
  prazo_dias int check (prazo_dias between 0 and 730),
  -- Nulo = todos os empreendimentos.
  empreendimentos bigint[],
  canal text not null default 'email' check (canal in ('email', 'whatsapp', 'whatsapp_email')),
  -- Tudo nasce desativado; só a fase 3 liga.
  ativa boolean not null default false,
  ativada_em timestamptz,
  versao_atual uuid,
  ordem int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.sc_pesquisa_versoes (
  id uuid primary key default gen_random_uuid(),
  pesquisa_id uuid not null references public.sc_pesquisas(id) on delete cascade,
  numero int not null,
  perguntas jsonb not null,
  visual jsonb not null default '{}',
  acao_promotor jsonb not null default '{"tipo": "nenhuma"}',
  criada_em timestamptz not null default now(),
  criada_por uuid,
  editada_em timestamptz,
  editada_por uuid,
  unique (pesquisa_id, numero)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sc_pesquisas_versao_atual_fkey') then
    alter table public.sc_pesquisas add constraint sc_pesquisas_versao_atual_fkey
      foreign key (versao_atual) references public.sc_pesquisa_versoes(id) deferrable initially deferred;
  end if;
end $$;

create table if not exists public.sc_convites (
  id uuid primary key default gen_random_uuid(),
  -- 256 bits aleatórios: o link /pesquisa/<token>.
  token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  pesquisa_id uuid not null references public.sc_pesquisas(id) on delete cascade,
  versao_id uuid not null references public.sc_pesquisa_versoes(id),
  idpessoa_cv bigint references public.sc_pessoas(idpessoa_cv) on delete cascade,
  idreserva_cv bigint references public.sc_reservas(idreserva_cv) on delete cascade,
  -- Fato que gerou o convite (contrato, obra:ciclo, visita:<id>, chamado...).
  evento text not null,
  teste boolean not null default false,
  -- Nome mostrado no link de teste (quem gerou).
  nome_teste text,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  expira_em timestamptz not null default now() + interval '15 days',
  aberto_em timestamptz,
  respondido_em timestamptz,
  cancelado_em timestamptz,
  check (teste or idpessoa_cv is not null)
);
-- Nunca a mesma pesquisa duas vezes para a mesma pessoa, unidade e evento.
create unique index if not exists sc_convites_unico
  on public.sc_convites (pesquisa_id, idpessoa_cv, coalesce(idreserva_cv, 0), evento) where not teste;
create index if not exists sc_convites_pessoa on public.sc_convites (idpessoa_cv);

create table if not exists public.sc_respostas (
  id uuid primary key default gen_random_uuid(),
  convite_id uuid not null unique references public.sc_convites(id) on delete cascade,
  pesquisa_id uuid not null references public.sc_pesquisas(id) on delete cascade,
  versao_id uuid not null references public.sc_pesquisa_versoes(id),
  idpessoa_cv bigint,
  idreserva_cv bigint,
  idempreendimento_cv bigint,
  teste boolean not null default false,
  -- Nota do indicador principal e a leitura dela (positivo / neutro / negativo).
  indicador text not null check (indicador in ('nps', 'csat', 'ces')),
  nota int not null,
  sentimento text not null check (sentimento in ('positivo', 'neutro', 'negativo')),
  -- Cada escala na sua coluna (os indicadores nunca misturam escalas).
  nota_nps int check (nota_nps between 0 and 10),
  nota_csat int check (nota_csat between 1 and 5),
  nota_ces int check (nota_ces between 1 and 7),
  motivo text,
  -- Foto das perguntas e respostas: [{id, tipo, titulo, valor}].
  respostas jsonb not null,
  respondido_em timestamptz not null default now()
);
create index if not exists sc_respostas_pesquisa on public.sc_respostas (pesquisa_id, respondido_em desc);

create table if not exists public.sc_indicacoes (
  id uuid primary key default gen_random_uuid(),
  resposta_id uuid not null references public.sc_respostas(id) on delete cascade,
  nome text not null,
  celular text,
  email text,
  status text not null default 'nova' check (status in ('nova', 'contatada', 'descartada')),
  criado_em timestamptz not null default now()
);

create table if not exists public.sc_depoimentos (
  id uuid primary key default gen_random_uuid(),
  resposta_id uuid not null unique references public.sc_respostas(id) on delete cascade,
  texto text not null,
  autoriza_publicar boolean not null default false,
  criado_em timestamptz not null default now()
);

-- ── 2. RLS: leitura para o módulo; escrita só por RPC ────────────────────────

do $$
declare t text;
begin
  foreach t in array array['sc_pesquisas', 'sc_pesquisa_versoes', 'sc_convites', 'sc_respostas', 'sc_indicacoes', 'sc_depoimentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))',
                   t || '_ler', t);
  end loop;
  foreach t in array array['sc_pesquisas', 'sc_pesquisa_versoes'] loop
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- ── 3. Regras ────────────────────────────────────────────────────────────────

/** Leitura da nota: NPS 9–10 / 7–8 / 0–6; CSAT 4–5 / 3 / 1–2; CES 5–7 / 4 / 1–3. Igual a src/lib/scPesquisa.ts. */
create or replace function public.sc_sentimento(p_indicador text, p_nota int)
returns text
language sql immutable
as $$
  select case p_indicador
    when 'nps' then case when p_nota >= 9 then 'positivo' when p_nota >= 7 then 'neutro' else 'negativo' end
    when 'csat' then case when p_nota >= 4 then 'positivo' when p_nota = 3 then 'neutro' else 'negativo' end
    when 'ces' then case when p_nota >= 5 then 'positivo' when p_nota = 4 then 'neutro' else 'negativo' end
  end;
$$;

/**
 * Confere e normaliza o conteúdo de uma versão ({perguntas, visual, acao_promotor}).
 * Devolve o conteúdo só com as chaves conhecidas. Mesmas regras de validarConteudo
 * (src/lib/scPesquisa.ts), que avisa antes de salvar.
 */
create or replace function public.sc_normalizar_conteudo(p_escalas text[], p_c jsonb)
returns jsonb
language plpgsql stable
set search_path = public
as $$
declare
  v_perg jsonb := p_c -> 'perguntas';
  v_vis jsonb := coalesce(p_c -> 'visual', '{}');
  v_acao jsonb := coalesce(p_c -> 'acao_promotor', '{}');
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
      -- As perguntas de nota são sempre obrigatórias.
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
        'link', case when v_tipo_acao = 'link' then public.sc_texto(v_acao ->> 'link') end)) end
  );
end;
$$;
revoke all on function public.sc_normalizar_conteudo(text[], jsonb) from public, anon, authenticated;

-- ── 4. Pesquisas prontas (todas desativadas) ─────────────────────────────────

do $$
declare
  v_motivo constant jsonb := '{"id": "motivo", "tipo": "texto", "titulo": "Qual o principal motivo da sua nota?", "obrigatoria": false, "fixa": true}';
  v_nps_min constant text := 'Nada provável';
  v_nps_max constant text := 'Muito provável';
  v_indicacao constant jsonb := jsonb_build_object('tipo', 'indicacao',
    'titulo', 'Que bom que você recomendaria a Uchôa!',
    'texto', 'Conhece alguém que procura um imóvel? Deixe o contato e a nossa equipe fala com a pessoa em seu nome. Só indique quem concordar em receber o contato.',
    'botao', 'Enviar indicação');
  v_depoimento constant jsonb := jsonb_build_object('tipo', 'depoimento',
    'titulo', 'Que bom ter você com a gente!',
    'texto', 'Conte em poucas palavras como tem sido a sua experiência. Se você autorizar, podemos publicar o seu depoimento.',
    'botao', 'Enviar depoimento');
  v_nenhuma constant jsonb := '{"tipo": "nenhuma"}';
  r record;
  v_id uuid;
  v_ver uuid;
begin
  for r in select * from (values
    (1, 'compra', 'Compra', 'nps', array['nps'], 'contrato', 7,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'nps', 'obrigatoria', true, 'fixa', true, 'rotulo_min', v_nps_min, 'rotulo_max', v_nps_max,
         'titulo', 'Pensando na sua experiência de compra, de 0 a 10, o quanto você recomendaria a Uchôa a um amigo ou familiar?'),
       v_motivo),
     jsonb_build_object('titulo', 'Como foi a sua compra?',
       'introducao', 'Olá, {nome}! Queremos saber como foi a compra da sua unidade {unidade} no {empreendimento}. Leva menos de um minuto.',
       'agradecimento', 'Obrigado, {nome}! A sua resposta ajuda a gente a melhorar.', 'cor', '#0056B3'),
     v_indicacao),
    (2, 'obra', 'Obra', 'nps', array['nps'], 'obra', 180,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'nps', 'obrigatoria', true, 'fixa', true, 'rotulo_min', v_nps_min, 'rotulo_max', v_nps_max,
         'titulo', 'Pensando no acompanhamento da obra do {empreendimento}, de 0 a 10, o quanto você recomendaria a Uchôa a um amigo ou familiar?'),
       v_motivo),
     jsonb_build_object('titulo', 'Como está sendo acompanhar a sua obra?',
       'introducao', 'Olá, {nome}! A sua opinião sobre o andamento do {empreendimento} é muito importante para nós.',
       'agradecimento', 'Obrigado, {nome}! Seguimos juntos até a entrega das chaves.', 'cor', '#0056B3'),
     v_nenhuma),
    (3, 'vistoria', 'Vistoria', 'csat', array['csat'], 'vistoria', 2,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'csat', 'obrigatoria', true, 'fixa', true, 'rotulo_min', 'Muito insatisfeito', 'rotulo_max', 'Muito satisfeito',
         'titulo', 'Qual o seu nível de satisfação com a vistoria da sua unidade?'),
       v_motivo),
     jsonb_build_object('titulo', 'Como foi a vistoria?',
       'introducao', 'Olá, {nome}! Conte para a gente como foi a vistoria da unidade {unidade}.',
       'agradecimento', 'Obrigado, {nome}! A sua avaliação chega direto à nossa equipe.', 'cor', '#0056B3'),
     v_nenhuma),
    (4, 'chaves', 'Entrega das chaves', 'nps', array['nps'], 'chaves', 7,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'nps', 'obrigatoria', true, 'fixa', true, 'rotulo_min', v_nps_min, 'rotulo_max', v_nps_max,
         'titulo', 'Agora que você recebeu as chaves, de 0 a 10, o quanto você recomendaria a Uchôa a um amigo ou familiar?'),
       v_motivo),
     jsonb_build_object('titulo', 'Bem-vindo ao seu novo lar!',
       'introducao', 'Olá, {nome}! Como foi receber as chaves da unidade {unidade} no {empreendimento}?',
       'agradecimento', 'Obrigado, {nome}! Desejamos muitas alegrias no seu novo lar.', 'cor', '#0056B3'),
     v_depoimento),
    (5, 'pos_entrega', 'Pós-entrega', 'nps', array['nps'], 'pos_entrega', 90,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'nps', 'obrigatoria', true, 'fixa', true, 'rotulo_min', v_nps_min, 'rotulo_max', v_nps_max,
         'titulo', 'Depois destes primeiros meses no seu imóvel, de 0 a 10, o quanto você recomendaria a Uchôa a um amigo ou familiar?'),
       v_motivo),
     jsonb_build_object('titulo', 'Como estão os primeiros meses?',
       'introducao', 'Olá, {nome}! Já faz alguns meses que você recebeu a unidade {unidade}. Queremos saber como está sendo.',
       'agradecimento', 'Obrigado, {nome}! Conte sempre com a gente.', 'cor', '#0056B3'),
     v_depoimento),
    (6, 'um_ano', 'Um ano de entrega', 'nps', array['nps'], 'um_ano', 365,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'nps', 'obrigatoria', true, 'fixa', true, 'rotulo_min', v_nps_min, 'rotulo_max', v_nps_max,
         'titulo', 'Depois de um ano no seu imóvel, de 0 a 10, o quanto você recomendaria a Uchôa a um amigo ou familiar?'),
       v_motivo),
     jsonb_build_object('titulo', 'Um ano no seu imóvel',
       'introducao', 'Olá, {nome}! Faz um ano que você recebeu as chaves da unidade {unidade}. Como tem sido?',
       'agradecimento', 'Obrigado, {nome}! Feliz primeiro ano no {empreendimento}.', 'cor', '#0056B3'),
     v_indicacao),
    (7, 'assistencia', 'Assistência técnica', 'ces', array['ces', 'csat'], 'manual', null,
     jsonb_build_array(
       jsonb_build_object('id', 'nota', 'tipo', 'ces', 'obrigatoria', true, 'fixa', true, 'rotulo_min', 'Discordo totalmente', 'rotulo_max', 'Concordo totalmente',
         'titulo', 'A Uchôa facilitou a resolução da sua solicitação de assistência técnica?'),
       jsonb_build_object('id', 'satisfacao', 'tipo', 'csat', 'obrigatoria', true, 'fixa', true, 'rotulo_min', 'Muito insatisfeito', 'rotulo_max', 'Muito satisfeito',
         'titulo', 'Qual o seu nível de satisfação com o atendimento da assistência técnica?'),
       v_motivo),
     jsonb_build_object('titulo', 'Como foi o atendimento?',
       'introducao', 'Olá, {nome}! Conte para a gente como foi o atendimento da assistência técnica na unidade {unidade}.',
       'agradecimento', 'Obrigado, {nome}! A sua avaliação ajuda a melhorar o nosso atendimento.', 'cor', '#0056B3'),
     v_nenhuma)
  ) as t(ordem, chave, nome, indicador, escalas, gatilho, prazo, perguntas, visual, acao) loop
    if exists (select 1 from public.sc_pesquisas where chave = r.chave) then continue; end if;
    insert into public.sc_pesquisas (chave, nome, indicador, escalas, gatilho, prazo_dias, ordem)
    values (r.chave, r.nome, r.indicador, r.escalas, r.gatilho, r.prazo, r.ordem)
    returning id into v_id;
    insert into public.sc_pesquisa_versoes (pesquisa_id, numero, perguntas, visual, acao_promotor)
    values (v_id, 1, r.perguntas, r.visual, r.acao)
    returning id into v_ver;
    update public.sc_pesquisas set versao_atual = v_ver where id = v_id;
  end loop;
end $$;

-- ── 5. RPCs do editor (exigem sucesso_cliente com edição) ────────────────────

/**
 * Salva configuração e conteúdo. Conteúdo igual ao da versão atual não gera
 * versão; versão com resposta real (não de teste) fica travada e salvar cria a
 * seguinte. Devolve {numero, nova}.
 */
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

  update public.sc_pesquisas
     set nome = btrim(p_config ->> 'nome'), prazo_dias = v_prazo, empreendimentos = v_emps, canal = v_canal,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;

  select * into v from public.sc_pesquisa_versoes where id = p.versao_atual;
  if v.perguntas = v_c -> 'perguntas' and v.visual = v_c -> 'visual' and v.acao_promotor = v_c -> 'acao_promotor' then
    return jsonb_build_object('numero', v.numero, 'nova', false);
  end if;

  if exists (select 1 from public.sc_respostas where versao_id = v.id and not teste) then
    select max(numero) + 1 into v_num from public.sc_pesquisa_versoes where pesquisa_id = p_id;
    insert into public.sc_pesquisa_versoes (pesquisa_id, numero, perguntas, visual, acao_promotor, criada_por)
    values (p_id, v_num, v_c -> 'perguntas', v_c -> 'visual', v_c -> 'acao_promotor', auth.uid())
    returning * into v;
    update public.sc_pesquisas set versao_atual = v.id where id = p_id;
    return jsonb_build_object('numero', v.numero, 'nova', true);
  end if;

  update public.sc_pesquisa_versoes
     set perguntas = v_c -> 'perguntas', visual = v_c -> 'visual', acao_promotor = v_c -> 'acao_promotor',
         editada_em = now(), editada_por = auth.uid()
   where id = v.id;
  return jsonb_build_object('numero', v.numero, 'nova', false);
end;
$$;

/** Link de teste da versão atual: sem cliente, com o primeiro nome de quem gerou. Devolve o token. */
create or replace function public.sc_gerar_link_teste(p_pesquisa uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_versao uuid;
  v_nome text;
  v_token text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  select versao_atual into v_versao from public.sc_pesquisas where id = p_pesquisa;
  if v_versao is null then raise exception 'Pesquisa não encontrada.' using errcode = 'P0002'; end if;
  select initcap(split_part(lower(btrim(name)), ' ', 1)) into v_nome from public.users_profile where id = auth.uid();
  insert into public.sc_convites (pesquisa_id, versao_id, evento, teste, nome_teste, criado_por)
  values (p_pesquisa, v_versao, 'teste', true, coalesce(nullif(v_nome, ''), 'Cliente'), auth.uid())
  returning token into v_token;
  return v_token;
end;
$$;

/** Apaga os links e as respostas de teste da pesquisa. Devolve quantos links saíram. */
create or replace function public.sc_apagar_testes(p_pesquisa uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_n int;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_convites where pesquisa_id = p_pesquisa and teste;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sc_salvar_pesquisa(uuid, jsonb, jsonb)',
    'sc_gerar_link_teste(uuid)',
    'sc_apagar_testes(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ── 6. Página pública (anon) ─────────────────────────────────────────────────

/** Conteúdo do link. estado: aberta | respondida | expirada | invalida. Marca a abertura. */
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
    'nome', v_nome,
    'empreendimento', v_emp,
    'unidade', v_unid,
    'perguntas', v.perguntas,
    'visual', v.visual,
    'acao_promotor', v.acao_promotor
  );
end;
$$;

/**
 * Grava a resposta (uma só por link). p_respostas = {id_da_pergunta: valor}.
 * Devolve {sentimento, acao}: acao = ação para promotores, só quando a nota é positiva.
 */
create or replace function public.sc_responder_pesquisa(p_token text, p_respostas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.sc_convites;
  v public.sc_pesquisa_versoes;
  p public.sc_pesquisas;
  q jsonb;
  val jsonb;
  v_tipo text;
  v_n int;
  v_txt text;
  v_snap jsonb := '[]';
  v_nps int; v_csat int; v_ces int;
  v_nota int;
  v_motivo text;
  v_sent text;
  v_emp bigint;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then raise exception 'Link inválido.' using errcode = 'P0002'; end if;
  if p_respostas is null or jsonb_typeof(p_respostas) <> 'object' then
    raise exception 'Respostas inválidas.' using errcode = '22023';
  end if;
  select * into c from public.sc_convites where token = p_token for update;
  if not found or c.cancelado_em is not null then raise exception 'Link inválido.' using errcode = 'P0002'; end if;
  if c.respondido_em is not null then raise exception 'Esta pesquisa já foi respondida. Obrigado!' using errcode = '23505'; end if;
  if c.expira_em < now() then raise exception 'Este link expirou.' using errcode = '22023'; end if;
  select * into v from public.sc_pesquisa_versoes where id = c.versao_id;
  select * into p from public.sc_pesquisas where id = c.pesquisa_id;

  for q in select value from jsonb_array_elements(v.perguntas) loop
    v_tipo := q ->> 'tipo';
    val := p_respostas -> (q ->> 'id');
    if val is null or jsonb_typeof(val) = 'null'
       or (jsonb_typeof(val) = 'string' and public.sc_texto(val #>> '{}') is null)
       or (jsonb_typeof(val) = 'array' and jsonb_array_length(val) = 0) then
      if coalesce((q ->> 'obrigatoria')::boolean, false) then
        raise exception 'Responda: %', q ->> 'titulo' using errcode = '22023';
      end if;
      continue;
    end if;

    if v_tipo in ('nps', 'csat', 'ces') then
      if jsonb_typeof(val) <> 'number' or val::text !~ '^\d{1,2}$' then
        raise exception 'Nota inválida em: %', q ->> 'titulo' using errcode = '22023';
      end if;
      v_n := val::text::int;
      if (v_tipo = 'nps' and v_n > 10) or (v_tipo = 'csat' and v_n not between 1 and 5) or (v_tipo = 'ces' and v_n not between 1 and 7) then
        raise exception 'Nota fora da escala em: %', q ->> 'titulo' using errcode = '22023';
      end if;
      if v_tipo = 'nps' then v_nps := v_n; elsif v_tipo = 'csat' then v_csat := v_n; else v_ces := v_n; end if;
    elsif v_tipo = 'texto' then
      if jsonb_typeof(val) <> 'string' then raise exception 'Resposta inválida em: %', q ->> 'titulo' using errcode = '22023'; end if;
      v_txt := btrim(val #>> '{}');
      if length(v_txt) > 2000 then
        raise exception 'Resposta longa demais (máximo de 2.000 caracteres) em: %', q ->> 'titulo' using errcode = '22023';
      end if;
      val := to_jsonb(v_txt);
      if q ->> 'id' = 'motivo' then v_motivo := v_txt; end if;
    elsif v_tipo = 'escolha' then
      if jsonb_typeof(val) <> 'string' or not (q -> 'opcoes') ? (val #>> '{}') then
        raise exception 'Escolha uma das opções em: %', q ->> 'titulo' using errcode = '22023';
      end if;
    elsif v_tipo = 'multipla' then
      if jsonb_typeof(val) <> 'array' or exists (
           select 1 from jsonb_array_elements(val) o where jsonb_typeof(o) <> 'string' or not (q -> 'opcoes') ? (o #>> '{}')) then
        raise exception 'Escolha entre as opções em: %', q ->> 'titulo' using errcode = '22023';
      end if;
      select jsonb_agg(distinct o) into val from jsonb_array_elements(val) o;
    elsif v_tipo = 'sim_nao' then
      if jsonb_typeof(val) <> 'string' or val #>> '{}' not in ('sim', 'nao') then
        raise exception 'Responda sim ou não em: %', q ->> 'titulo' using errcode = '22023';
      end if;
    end if;

    v_snap := v_snap || jsonb_build_array(jsonb_build_object('id', q ->> 'id', 'tipo', v_tipo, 'titulo', q ->> 'titulo', 'valor', val));
  end loop;

  v_nota := case p.indicador when 'nps' then v_nps when 'csat' then v_csat else v_ces end;
  if v_nota is null then raise exception 'Escolha uma nota.' using errcode = '22023'; end if;
  v_sent := public.sc_sentimento(p.indicador, v_nota);
  select idempreendimento_cv into v_emp from public.sc_reservas where idreserva_cv = c.idreserva_cv;

  insert into public.sc_respostas (convite_id, pesquisa_id, versao_id, idpessoa_cv, idreserva_cv, idempreendimento_cv, teste,
                                   indicador, nota, sentimento, nota_nps, nota_csat, nota_ces, motivo, respostas)
  values (c.id, c.pesquisa_id, c.versao_id, c.idpessoa_cv, c.idreserva_cv, v_emp, c.teste,
          p.indicador, v_nota, v_sent, v_nps, v_csat, v_ces, v_motivo, v_snap);
  update public.sc_convites set respondido_em = now(), aberto_em = coalesce(aberto_em, now()) where id = c.id;

  return jsonb_build_object(
    'sentimento', v_sent,
    'acao', case when v_sent = 'positivo' and v.acao_promotor ->> 'tipo' <> 'nenhuma' then v.acao_promotor end
  );
end;
$$;

/**
 * Indicação ou depoimento de quem deu nota positiva: uma vez por resposta, até
 * 24 h depois de responder. p_dados: {indicacoes: [{nome, celular, email}]} ou
 * {texto, autoriza_publicar}.
 */
create or replace function public.sc_acao_promotor_publica(p_token text, p_dados jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_resp public.sc_respostas;
  v_tipo text;
  i jsonb;
  v_nome text;
  v_cel text;
  v_email text;
  v_txt text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' or p_dados is null then raise exception 'Link inválido.' using errcode = 'P0002'; end if;
  select r.* into v_resp
    from public.sc_respostas r join public.sc_convites c on c.id = r.convite_id
   where c.token = p_token
   for update of r;
  if not found or v_resp.sentimento <> 'positivo' then raise exception 'Link inválido.' using errcode = 'P0002'; end if;
  if v_resp.respondido_em < now() - interval '24 hours' then
    raise exception 'O prazo para enviar terminou.' using errcode = '22023';
  end if;
  select acao_promotor ->> 'tipo' into v_tipo from public.sc_pesquisa_versoes where id = v_resp.versao_id;

  if v_tipo = 'indicacao' then
    if exists (select 1 from public.sc_indicacoes where resposta_id = v_resp.id) then
      raise exception 'Indicação já enviada. Obrigado!' using errcode = '23505';
    end if;
    if jsonb_typeof(p_dados -> 'indicacoes') <> 'array' or jsonb_array_length(p_dados -> 'indicacoes') not between 1 and 3 then
      raise exception 'Indique de 1 a 3 pessoas.' using errcode = '22023';
    end if;
    for i in select value from jsonb_array_elements(p_dados -> 'indicacoes') loop
      v_nome := public.sc_texto(i ->> 'nome');
      v_email := lower(public.sc_texto(i ->> 'email'));
      v_cel := nullif(regexp_replace(coalesce(i ->> 'celular', ''), '\D', '', 'g'), '');
      if v_nome is null or length(v_nome) > 120 then raise exception 'Informe o nome de quem você indica.' using errcode = '22023'; end if;
      if v_cel is not null and length(v_cel) in (10, 11) then v_cel := '55' || v_cel; end if;
      if v_cel is not null and length(v_cel) not in (12, 13) then
        raise exception 'Celular de % inválido: informe DDD e número.', v_nome using errcode = '22023';
      end if;
      if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 160) then
        raise exception 'E-mail de % inválido.', v_nome using errcode = '22023';
      end if;
      if v_cel is null and v_email is null then
        raise exception 'Informe o celular ou o e-mail de %.', v_nome using errcode = '22023';
      end if;
      insert into public.sc_indicacoes (resposta_id, nome, celular, email) values (v_resp.id, v_nome, v_cel, v_email);
    end loop;
  elsif v_tipo = 'depoimento' then
    if exists (select 1 from public.sc_depoimentos where resposta_id = v_resp.id) then
      raise exception 'Depoimento já enviado. Obrigado!' using errcode = '23505';
    end if;
    v_txt := public.sc_texto(p_dados ->> 'texto');
    if v_txt is null or length(v_txt) < 10 then raise exception 'Escreva um pouco mais (pelo menos 10 caracteres).' using errcode = '22023'; end if;
    if length(v_txt) > 1500 then raise exception 'Máximo de 1.500 caracteres.' using errcode = '22023'; end if;
    insert into public.sc_depoimentos (resposta_id, texto, autoriza_publicar)
    values (v_resp.id, v_txt, coalesce((p_dados ->> 'autoriza_publicar')::boolean, false));
  else
    raise exception 'Esta pesquisa não pede indicação nem depoimento.' using errcode = '22023';
  end if;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sc_pesquisa_publica(text)',
    'sc_responder_pesquisa(text, jsonb)',
    'sc_acao_promotor_publica(text, jsonb)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
