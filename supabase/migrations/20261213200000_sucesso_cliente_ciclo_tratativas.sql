-- =============================================================================
-- Sucesso do Cliente — ciclo das tratativas (fase 3 do plano de melhorias)
-- -----------------------------------------------------------------------------
-- Itens 13 a 16:
--   13. Categoria, subcategoria, prioridade, setor, causa, solução e anexos.
--       Resolver exige causa e solução (no RPC; as já resolvidas não mudam).
--   14. Reabrir (com motivo) e contar reaberturas. A reincidência (mesma unidade
--       e categoria em 90 dias) é calculada na tela, sem coluna.
--   15. Contatos com o cliente (canal, data, resumo, combinado) e o primeiro
--       retorno (sc_tratativas.primeiro_contato_em).
--   16. Abertura automática só liga com responsável na regra padrão. Aviso antes
--       do vencimento e escalada ao gestor: NASCEM DESLIGADOS.
--
-- Avisos continuam só dentro do Orbit (sino e Caixa de entrada), sem dado pessoal
-- no texto. As rotinas de aviso ignoram tratativas fictícias (id negativo).
-- Nada é ligado aqui. Os dados existentes não são alterados.
--
-- Reverter: supabase/reversoes/20261213200000_sucesso_cliente_ciclo_tratativas_reverter.sql
-- =============================================================================

-- ── 1. Catálogo (categorias, subcategorias, setores) ─────────────────────────

create table if not exists public.sc_catalogo (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('categoria', 'subcategoria', 'setor')),
  nome text not null check (length(btrim(nome)) between 1 and 80),
  pai_id uuid references public.sc_catalogo(id) on delete cascade,
  ativa boolean not null default true,
  ordem int not null default 0,
  criado_em timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint sc_catalogo_pai check ((tipo = 'subcategoria') = (pai_id is not null))
);
create unique index if not exists sc_catalogo_nome_unico
  on public.sc_catalogo (tipo, coalesce(pai_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(nome)));

insert into public.sc_catalogo (tipo, nome, ordem)
select v.tipo, v.nome, v.ordem
  from (values
    ('categoria', 'Obra e qualidade', 1), ('categoria', 'Prazo de entrega', 2), ('categoria', 'Vistoria e entrega', 3),
    ('categoria', 'Documentação e contrato', 4), ('categoria', 'Financeiro e boleto', 5), ('categoria', 'Atendimento', 6),
    ('categoria', 'Outros', 7),
    ('setor', 'Engenharia', 1), ('setor', 'Pós-obra', 2), ('setor', 'Comercial', 3),
    ('setor', 'Financeiro', 4), ('setor', 'Jurídico', 5), ('setor', 'Atendimento', 6)
  ) as v(tipo, nome, ordem)
 where not exists (select 1 from public.sc_catalogo c where c.tipo = v.tipo and lower(c.nome) = lower(v.nome));

-- ── 2. Novas colunas e tabelas ───────────────────────────────────────────────

alter table public.sc_tratativas
  add column if not exists categoria_id uuid references public.sc_catalogo(id) on delete set null,
  add column if not exists subcategoria_id uuid references public.sc_catalogo(id) on delete set null,
  add column if not exists setor_id uuid references public.sc_catalogo(id) on delete set null,
  add column if not exists prioridade text not null default 'normal' check (prioridade in ('baixa', 'normal', 'alta', 'urgente')),
  add column if not exists causa text,
  add column if not exists solucao text,
  add column if not exists reaberturas int not null default 0,
  add column if not exists reaberta_em timestamptz,
  add column if not exists primeiro_contato_em timestamptz,
  add column if not exists aviso_previo_em timestamptz,
  add column if not exists escalada_em timestamptz;
create index if not exists sc_tratativas_unidade_categoria on public.sc_tratativas (idreserva_cv, categoria_id);

alter table public.sc_config
  add column if not exists aviso_vencimento_horas int check (aviso_vencimento_horas is null or aviso_vencimento_horas between 1 and 168),
  add column if not exists escalar_gestor boolean not null default false,
  add column if not exists gestores uuid[] not null default '{}';

-- Novos tipos no histórico.
alter table public.sc_tratativa_notas drop constraint if exists sc_tratativa_notas_tipo_check;
alter table public.sc_tratativa_notas add constraint sc_tratativa_notas_tipo_check
  check (tipo in ('abertura', 'nota', 'status', 'responsavel', 'prazo', 'reabertura', 'classificacao'));

create table if not exists public.sc_tratativa_contatos (
  id uuid primary key default gen_random_uuid(),
  tratativa_id uuid not null references public.sc_tratativas(id) on delete cascade,
  canal text not null check (canal in ('telefone', 'whatsapp', 'email', 'presencial', 'visita', 'outro')),
  em timestamptz not null,
  resumo text not null check (length(btrim(resumo)) between 1 and 4000),
  combinado text check (combinado is null or length(combinado) <= 4000),
  combinado_ate date,
  autor uuid,
  criado_em timestamptz not null default now()
);
create index if not exists sc_tratativa_contatos_tratativa on public.sc_tratativa_contatos (tratativa_id, em);

create table if not exists public.sc_tratativa_anexos (
  id uuid primary key default gen_random_uuid(),
  tratativa_id uuid not null references public.sc_tratativas(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 200),
  caminho text not null unique,
  tamanho int not null check (tamanho between 1 and 10485760),
  tipo text not null,
  autor uuid,
  criado_em timestamptz not null default now()
);
create index if not exists sc_tratativa_anexos_tratativa on public.sc_tratativa_anexos (tratativa_id);

-- ── 3. RLS, auditoria e bucket privado ───────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['sc_catalogo', 'sc_tratativa_contatos', 'sc_tratativa_anexos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ler', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pode(''sucesso_cliente'', ''ver''))', t || '_ler', t);
    execute format('drop trigger if exists sc_auditar on public.%I', t);
    execute format('create trigger sc_auditar after insert or update or delete on public.%I for each row execute function public.sc_auditar()', t);
  end loop;
end $$;

-- Anexos têm dado pessoal: bucket PRIVADO (acesso por link temporário), PDF e imagens, até 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sc-anexos', 'sc-anexos', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

drop policy if exists sc_anexos_ler on storage.objects;
create policy sc_anexos_ler on storage.objects for select to authenticated
  using (bucket_id = 'sc-anexos' and (select public.pode('sucesso_cliente', 'ver')));
drop policy if exists sc_anexos_inserir on storage.objects;
create policy sc_anexos_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'sc-anexos' and (select public.pode('sucesso_cliente', 'editar')));
drop policy if exists sc_anexos_apagar on storage.objects;
create policy sc_anexos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'sc-anexos' and (select public.pode('sucesso_cliente', 'editar')));

-- ── 4. Configuração: abertura automática exige responsável padrão ───────────

create or replace function public.sc_salvar_config_tratativas(p_automaticas boolean, p_neutras boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if coalesce(p_automaticas, false)
     and not exists (select 1 from public.sc_tratativa_regras where idempreendimento_cv is null and fase is null and responsavel is not null) then
    raise exception 'Defina o responsável na regra padrão antes de ligar a abertura automática.' using errcode = '22023';
  end if;
  update public.sc_config
     set tratativas_automaticas = coalesce(p_automaticas, false),
         tratativas_neutras = coalesce(p_automaticas, false) and coalesce(p_neutras, false),
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

/** Avisos do prazo: antecedência em horas (nulo = desligado), escalada ao gestor e quem são os gestores. */
create or replace function public.sc_salvar_avisos_tratativas(p_horas int, p_escalar boolean, p_gestores uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_g uuid[] := coalesce((select array_agg(distinct x) from unnest(coalesce(p_gestores, '{}')) x where x is not null), '{}');
  v_u uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_horas is not null and p_horas not between 1 and 168 then
    raise exception 'A antecedência do aviso vai de 1 a 168 horas.' using errcode = '22023';
  end if;
  if cardinality(v_g) > 20 then raise exception 'Escolha no máximo 20 gestores.' using errcode = '22023'; end if;
  foreach v_u in array v_g loop
    if not public.sc_usuario_pode(v_u, 'ver') then
      raise exception 'Só quem tem acesso ao Sucesso do Cliente pode ser gestor.' using errcode = '22023';
    end if;
  end loop;
  if coalesce(p_escalar, false) and cardinality(v_g) = 0 then
    raise exception 'Escolha ao menos um gestor para ligar a escalada.' using errcode = '22023';
  end if;
  update public.sc_config
     set aviso_vencimento_horas = p_horas, escalar_gestor = coalesce(p_escalar, false), gestores = v_g,
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

-- ── 5. Regra padrão: não perde o responsável com a abertura automática ligada ─

create or replace function public.sc_salvar_regra_tratativa(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  atual public.sc_tratativa_regras;
  v_emp bigint := nullif(p ->> 'idempreendimento_cv', '')::bigint;
  v_fase text := nullif(p ->> 'fase', '');
  v_resp uuid := nullif(p ->> 'responsavel', '')::uuid;
  v_avisar uuid[];
  v_prazo int := coalesce(nullif(p ->> 'prazo_horas', '')::int, 48);
  v_u uuid;
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;

  select coalesce(array_agg(distinct x::uuid), '{}') into v_avisar
    from jsonb_array_elements_text(coalesce(p -> 'avisar', '[]')) x where x <> '';
  if cardinality(v_avisar) > 20 then raise exception 'Escolha no máximo 20 pessoas para avisar.' using errcode = '22023'; end if;
  if v_prazo not between 1 and 720 then raise exception 'Prazo entre 1 hora e 30 dias.' using errcode = '22023'; end if;
  if v_fase is not null and v_fase not in ('compra', 'obra', 'vistoria', 'entregue') then
    raise exception 'Fase inválida.' using errcode = '22023';
  end if;
  if v_resp is not null and not public.sc_usuario_pode(v_resp, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  foreach v_u in array v_avisar loop
    if not public.sc_usuario_pode(v_u, 'ver') then
      raise exception 'Só quem tem acesso ao Sucesso do Cliente pode ser avisado.' using errcode = '22023';
    end if;
  end loop;

  if p_id is not null then
    select * into atual from public.sc_tratativa_regras where id = p_id for update;
    if not found then raise exception 'Regra não encontrada.' using errcode = 'P0002'; end if;
    if atual.idempreendimento_cv is null and atual.fase is null then
      v_emp := null; v_fase := null;
    elsif v_emp is null and v_fase is null then
      raise exception 'Escolha o empreendimento, a fase ou os dois.' using errcode = '22023';
    end if;
  elsif v_emp is null and v_fase is null then
    raise exception 'Escolha o empreendimento, a fase ou os dois.' using errcode = '22023';
  end if;
  -- Com a abertura automática ligada, a regra padrão não pode ficar sem responsável.
  if p_id is not null and v_emp is null and v_fase is null and v_resp is null
     and exists (select 1 from public.sc_tratativa_regras where id = p_id and idempreendimento_cv is null and fase is null)
     and (select tratativas_automaticas from public.sc_config where id = 'default') then
    raise exception 'Desligue a abertura automática antes de tirar o responsável da regra padrão.' using errcode = '22023';
  end if;
  if (v_emp is not null or v_fase is not null) and v_resp is null then
    raise exception 'Escolha o responsável desta regra.' using errcode = '22023';
  end if;
  if v_emp is not null and not exists (select 1 from public.sc_empreendimentos where idempreendimento_cv = v_emp) then
    raise exception 'Empreendimento não encontrado.' using errcode = 'P0002';
  end if;

  begin
    if p_id is null then
      insert into public.sc_tratativa_regras (idempreendimento_cv, fase, responsavel, avisar, prazo_horas, updated_by)
      values (v_emp, v_fase, v_resp, v_avisar, v_prazo, auth.uid())
      returning id into v_id;
    else
      update public.sc_tratativa_regras
         set idempreendimento_cv = v_emp, fase = v_fase, responsavel = v_resp, avisar = v_avisar,
             prazo_horas = v_prazo, updated_at = now(), updated_by = auth.uid()
       where id = p_id
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe uma regra para este empreendimento e fase.' using errcode = '23505';
  end;
  return v_id;
end;
$$;

-- ── 6. Atualizar tratativa: classificação, causa e solução ───────────────────

/**
 * Muda status, responsável, prazo e/ou a classificação (chaves presentes em p:
 * status, responsavel, prazo, categoria_id, subcategoria_id, setor_id, prioridade,
 * causa, solucao; "desfecho" vale como solução, por compatibilidade). Resolver
 * exige causa e solução. Cada mudança entra no histórico.
 */
create or replace function public.sc_atualizar_tratativa(p_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.sc_tratativas;
  v_status text;
  v_resp uuid;
  v_prazo timestamptz;
  v_cat uuid;
  v_sub uuid;
  v_setor uuid;
  v_prio text;
  v_causa text;
  v_solucao text;
  v_rotulo jsonb := '{"aberta":"Aberta","em_andamento":"Em andamento","resolvida":"Resolvida"}';
  v_pesquisa text;
  v_mud text[] := '{}';
  v_n text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
  select * into t from public.sc_tratativas where id = p_id for update;
  if not found then raise exception 'Tratativa não encontrada.' using errcode = 'P0002'; end if;

  v_status := coalesce(nullif(p ->> 'status', ''), t.status);
  if v_status not in ('aberta', 'em_andamento', 'resolvida') then raise exception 'Status inválido.' using errcode = '22023'; end if;
  if t.status = 'resolvida' and v_status <> 'resolvida' then
    raise exception 'Para voltar uma tratativa resolvida, use "Reabrir tratativa" (pede o motivo).' using errcode = '22023';
  end if;
  v_resp := case when p ? 'responsavel' then nullif(p ->> 'responsavel', '')::uuid else t.responsavel end;
  v_prazo := case when p ? 'prazo' then (p ->> 'prazo')::timestamptz else t.prazo end;
  v_cat := case when p ? 'categoria_id' then nullif(p ->> 'categoria_id', '')::uuid else t.categoria_id end;
  v_sub := case when p ? 'subcategoria_id' then nullif(p ->> 'subcategoria_id', '')::uuid else t.subcategoria_id end;
  v_setor := case when p ? 'setor_id' then nullif(p ->> 'setor_id', '')::uuid else t.setor_id end;
  v_prio := coalesce(nullif(p ->> 'prioridade', ''), t.prioridade);
  v_causa := case when p ? 'causa' then public.sc_texto(p ->> 'causa') else t.causa end;
  v_solucao := case when p ? 'solucao' then public.sc_texto(p ->> 'solucao')
                    when p ? 'desfecho' then public.sc_texto(p ->> 'desfecho')
                    else t.solucao end;

  if v_resp is distinct from t.responsavel and v_resp is not null and not public.sc_usuario_pode(v_resp, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  if v_prazo is null then raise exception 'Informe o prazo.' using errcode = '22023'; end if;
  if v_prazo is distinct from t.prazo and v_prazo <= now() then
    raise exception 'O novo prazo precisa ser no futuro.' using errcode = '22023';
  end if;
  if v_prio not in ('baixa', 'normal', 'alta', 'urgente') then raise exception 'Prioridade inválida.' using errcode = '22023'; end if;
  if v_cat is not null and not exists (select 1 from public.sc_catalogo where id = v_cat and tipo = 'categoria') then
    raise exception 'Categoria inválida.' using errcode = '22023';
  end if;
  if v_sub is not null and not exists (select 1 from public.sc_catalogo where id = v_sub and tipo = 'subcategoria' and pai_id = v_cat) then
    raise exception 'A subcategoria não pertence à categoria escolhida.' using errcode = '22023';
  end if;
  if v_setor is not null and not exists (select 1 from public.sc_catalogo where id = v_setor and tipo = 'setor') then
    raise exception 'Setor inválido.' using errcode = '22023';
  end if;
  if length(coalesce(v_causa, '')) > 4000 or length(coalesce(v_solucao, '')) > 4000 then
    raise exception 'Causa e solução têm no máximo 4.000 caracteres.' using errcode = '22023';
  end if;

  if v_status = 'resolvida' and t.status <> 'resolvida' then
    if v_causa is null then raise exception 'Informe a causa antes de resolver.' using errcode = '22023'; end if;
    if v_solucao is null then raise exception 'Informe a solução antes de resolver.' using errcode = '22023'; end if;
  end if;

  if v_status is distinct from t.status then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'status', 'Status: ' || (v_rotulo ->> t.status) || ' → ' || (v_rotulo ->> v_status)
            || case when v_status = 'resolvida' then '. Causa: ' || v_causa || ' Solução: ' || v_solucao else '' end, auth.uid());
  end if;
  if v_resp is distinct from t.responsavel then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'responsavel', 'Responsável: ' || case when t.responsavel is null then 'ninguém' else public.sc_nome_usuario(t.responsavel) end
            || ' → ' || case when v_resp is null then 'ninguém' else public.sc_nome_usuario(v_resp) end, auth.uid());
  end if;
  if v_prazo is distinct from t.prazo then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'prazo', 'Prazo: ' || public.sc_prazo_legivel(t.prazo) || ' → ' || public.sc_prazo_legivel(v_prazo), auth.uid());
  end if;

  -- Classificação: uma linha no histórico com o que mudou.
  if v_cat is distinct from t.categoria_id then
    select nome into v_n from public.sc_catalogo where id = v_cat;
    v_mud := v_mud || ('categoria: ' || coalesce(v_n, 'nenhuma'));
  end if;
  if v_sub is distinct from t.subcategoria_id then
    select nome into v_n from public.sc_catalogo where id = v_sub;
    v_mud := v_mud || ('subcategoria: ' || coalesce(v_n, 'nenhuma'));
  end if;
  if v_setor is distinct from t.setor_id then
    select nome into v_n from public.sc_catalogo where id = v_setor;
    v_mud := v_mud || ('setor: ' || coalesce(v_n, 'nenhum'));
  end if;
  if v_prio is distinct from t.prioridade then v_mud := v_mud || ('prioridade: ' || v_prio); end if;
  if v_causa is distinct from t.causa then v_mud := v_mud || 'causa atualizada'; end if;
  if v_solucao is distinct from t.solucao then v_mud := v_mud || 'solução atualizada'; end if;
  if cardinality(v_mud) > 0 then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'classificacao', 'Classificação: ' || array_to_string(v_mud, '; ') || '.', auth.uid());
  end if;

  update public.sc_tratativas
     set status = v_status,
         responsavel = v_resp,
         prazo = v_prazo,
         categoria_id = v_cat, subcategoria_id = v_sub, setor_id = v_setor, prioridade = v_prio,
         causa = v_causa, solucao = v_solucao,
         atraso_avisado_em = case when v_prazo is distinct from t.prazo then null else atraso_avisado_em end,
         aviso_previo_em = case when v_prazo is distinct from t.prazo then null else aviso_previo_em end,
         escalada_em = case when v_prazo is distinct from t.prazo then null else escalada_em end,
         desfecho = case when v_status = 'resolvida' then coalesce(case when t.status <> 'resolvida' then v_solucao end, desfecho) else null end,
         resolvida_em = case when v_status = 'resolvida' then coalesce(resolvida_em, now()) else null end,
         resolvida_por = case when v_status = 'resolvida' then coalesce(resolvida_por, auth.uid()) else null end,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;

  if v_resp is distinct from t.responsavel and v_resp is not null and v_resp is distinct from auth.uid() and v_status <> 'resolvida' then
    select nome into v_pesquisa from public.sc_pesquisas where id = t.pesquisa_id;
    perform public.sc_notificar_tratativa(v_resp, p_id,
      'Sucesso do Cliente: tratativa passada para você (nota ' || t.nota || ' em ' || coalesce(v_pesquisa, 'pesquisa') || ')',
      'Prazo: ' || public.sc_prazo_legivel(v_prazo) || '. Abra Sucesso do Cliente › Tratativas.');
  end if;
end;
$$;

-- ── 7. Reabrir ───────────────────────────────────────────────────────────────

/** Reabre uma tratativa resolvida: motivo obrigatório; prazo novo (o informado ou o da regra). */
create or replace function public.sc_reabrir_tratativa(p_id uuid, p_motivo text, p_prazo timestamptz default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.sc_tratativas;
  regra public.sc_tratativa_regras;
  v_motivo text := public.sc_texto(p_motivo);
  v_prazo timestamptz;
  v_pesquisa text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_motivo is null then raise exception 'Conte por que está reabrindo.' using errcode = '22023'; end if;
  if length(v_motivo) > 4000 then raise exception 'Motivo longo demais (máximo de 4.000 caracteres).' using errcode = '22023'; end if;
  select * into t from public.sc_tratativas where id = p_id for update;
  if not found then raise exception 'Tratativa não encontrada.' using errcode = 'P0002'; end if;
  if t.status <> 'resolvida' then raise exception 'Só dá para reabrir uma tratativa resolvida.' using errcode = '22023'; end if;

  regra := public.sc_regra_tratativa(t.idempreendimento_cv, t.fase);
  v_prazo := coalesce(p_prazo, now() + make_interval(hours => coalesce(regra.prazo_horas, 48)));
  if v_prazo <= now() then raise exception 'O novo prazo precisa ser no futuro.' using errcode = '22023'; end if;

  insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
  values (p_id, 'reabertura',
          'Reaberta (' || (t.reaberturas + 1) || 'ª vez): ' || v_motivo
          || coalesce(' Solução anterior: ' || t.solucao || '.', ''), auth.uid());

  update public.sc_tratativas
     set status = 'aberta', desfecho = null, resolvida_em = null, resolvida_por = null,
         reaberturas = reaberturas + 1, reaberta_em = now(), prazo = v_prazo,
         atraso_avisado_em = null, aviso_previo_em = null, escalada_em = null,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;

  if t.responsavel is not null and t.responsavel is distinct from auth.uid() then
    select nome into v_pesquisa from public.sc_pesquisas where id = t.pesquisa_id;
    perform public.sc_notificar_tratativa(t.responsavel, p_id,
      'Sucesso do Cliente: tratativa reaberta (nota ' || t.nota || ' em ' || coalesce(v_pesquisa, 'pesquisa') || ')',
      'Prazo: ' || public.sc_prazo_legivel(v_prazo) || '. Abra Sucesso do Cliente › Tratativas.');
  end if;
end;
$$;

-- ── 8. Contatos ──────────────────────────────────────────────────────────────

create or replace function public.sc_atualizar_primeiro_contato(p_tratativa uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.sc_tratativas
     set primeiro_contato_em = (select min(em) from public.sc_tratativa_contatos where tratativa_id = p_tratativa),
         updated_at = now(), updated_by = auth.uid()
   where id = p_tratativa;
$$;
revoke all on function public.sc_atualizar_primeiro_contato(uuid) from public, anon, authenticated;

/** Registra um contato com o cliente. p: {canal, em, resumo, combinado, combinado_ate}. */
create or replace function public.sc_registrar_contato(p_tratativa uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.sc_tratativas;
  v_em timestamptz := coalesce(nullif(p ->> 'em', '')::timestamptz, now());
  v_resumo text := public.sc_texto(p ->> 'resumo');
  v_comb text := public.sc_texto(p ->> 'combinado');
  v_ate date := nullif(p ->> 'combinado_ate', '')::date;
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
  select * into t from public.sc_tratativas where id = p_tratativa for update;
  if not found then raise exception 'Tratativa não encontrada.' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'canal', '') not in ('telefone', 'whatsapp', 'email', 'presencial', 'visita', 'outro') then
    raise exception 'Escolha o canal do contato.' using errcode = '22023';
  end if;
  if v_resumo is null then raise exception 'Conte o que foi conversado.' using errcode = '22023'; end if;
  if length(v_resumo) > 4000 or length(coalesce(v_comb, '')) > 4000 then
    raise exception 'Texto longo demais (máximo de 4.000 caracteres).' using errcode = '22023';
  end if;
  if v_em > now() + interval '5 minutes' then raise exception 'A data do contato não pode ser no futuro.' using errcode = '22023'; end if;
  if v_em < t.aberta_em then raise exception 'O contato não pode ser anterior à abertura da tratativa.' using errcode = '22023'; end if;
  if v_ate is not null and v_ate < (v_em at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data combinada não pode ser anterior ao contato.' using errcode = '22023';
  end if;

  insert into public.sc_tratativa_contatos (tratativa_id, canal, em, resumo, combinado, combinado_ate, autor)
  values (p_tratativa, p ->> 'canal', v_em, v_resumo, v_comb, v_ate, auth.uid())
  returning id into v_id;
  perform public.sc_atualizar_primeiro_contato(p_tratativa);
  return v_id;
end;
$$;

create or replace function public.sc_excluir_contato(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_tratativa_contatos where id = p_id returning tratativa_id into v_t;
  if not found then raise exception 'Contato não encontrado.' using errcode = 'P0002'; end if;
  perform public.sc_atualizar_primeiro_contato(v_t);
end;
$$;

-- ── 9. Catálogo ──────────────────────────────────────────────────────────────

/** Cria (p_id nulo) ou altera um item do catálogo. p: {tipo, nome, pai_id, ativa, ordem}. */
create or replace function public.sc_salvar_catalogo(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipo text := p ->> 'tipo';
  v_nome text := public.sc_texto(p ->> 'nome');
  v_pai uuid := nullif(p ->> 'pai_id', '')::uuid;
  v_ativa boolean := coalesce((p ->> 'ativa')::boolean, true);
  v_ordem int := coalesce(nullif(p ->> 'ordem', '')::int, 0);
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if v_tipo not in ('categoria', 'subcategoria', 'setor') then raise exception 'Tipo inválido.' using errcode = '22023'; end if;
  if v_nome is null or length(v_nome) > 80 then raise exception 'Informe o nome (até 80 caracteres).' using errcode = '22023'; end if;
  if v_tipo = 'subcategoria' and not exists (select 1 from public.sc_catalogo where id = v_pai and tipo = 'categoria') then
    raise exception 'Escolha a categoria da subcategoria.' using errcode = '22023';
  end if;
  if v_tipo <> 'subcategoria' then v_pai := null; end if;
  begin
    if p_id is null then
      insert into public.sc_catalogo (tipo, nome, pai_id, ativa, ordem, updated_by) values (v_tipo, v_nome, v_pai, v_ativa, v_ordem, auth.uid())
      returning id into v_id;
    else
      update public.sc_catalogo set nome = v_nome, ativa = v_ativa, ordem = v_ordem, updated_at = now(), updated_by = auth.uid()
       where id = p_id returning id into v_id;
      if not found then raise exception 'Item não encontrado.' using errcode = 'P0002'; end if;
    end if;
  exception when unique_violation then
    raise exception 'Já existe um item com esse nome.' using errcode = '23505';
  end;
  return v_id;
end;
$$;

/** Exclui só o que nunca foi usado; o resto se desativa. */
create or replace function public.sc_excluir_catalogo(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if exists (select 1 from public.sc_tratativas where categoria_id = p_id or subcategoria_id = p_id or setor_id = p_id)
     or exists (select 1 from public.sc_catalogo c join public.sc_tratativas t on t.subcategoria_id = c.id where c.pai_id = p_id) then
    raise exception 'Este item já foi usado em tratativas. Desative-o em vez de excluir.' using errcode = '23503';
  end if;
  delete from public.sc_catalogo where id = p_id;
  if not found then raise exception 'Item não encontrado.' using errcode = 'P0002'; end if;
end;
$$;

-- ── 10. Anexos (o arquivo vai para o bucket sc-anexos; aqui fica o registro) ─

create or replace function public.sc_registrar_anexo(p_tratativa uuid, p_nome text, p_caminho text, p_tamanho int, p_tipo text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if not exists (select 1 from public.sc_tratativas where id = p_tratativa) then
    raise exception 'Tratativa não encontrada.' using errcode = 'P0002';
  end if;
  if p_caminho is null or left(p_caminho, length(p_tratativa::text) + 1) <> p_tratativa::text || '/' or p_caminho like '%..%' then
    raise exception 'Caminho do anexo inválido.' using errcode = '22023';
  end if;
  if (select count(*) from public.sc_tratativa_anexos where tratativa_id = p_tratativa) >= 20 then
    raise exception 'No máximo 20 anexos por tratativa.' using errcode = '22023';
  end if;
  insert into public.sc_tratativa_anexos (tratativa_id, nome, caminho, tamanho, tipo, autor)
  values (p_tratativa, left(btrim(p_nome), 200), p_caminho, p_tamanho, p_tipo, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

/** Remove o registro e devolve o caminho, para a tela apagar o arquivo do bucket. */
create or replace function public.sc_excluir_anexo(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caminho text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  delete from public.sc_tratativa_anexos where id = p_id returning caminho into v_caminho;
  if not found then raise exception 'Anexo não encontrado.' using errcode = 'P0002'; end if;
  return v_caminho;
end;
$$;

-- ── 11. Avisos: antes do vencimento, ao vencer e escalada ao gestor ──────────

create or replace function public.sc_avisar_tratativas_atrasadas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.sc_config;
  t record;
  v_usuario uuid;
  v_avisados int := 0;
begin
  select * into cfg from public.sc_config where id = 'default';

  -- 1) Antes do vencimento (só se a antecedência estiver configurada).
  if cfg.aviso_vencimento_horas is not null then
    for t in
      select tr.*, p.nome as pesquisa_nome
        from public.sc_tratativas tr
        left join public.sc_pesquisas p on p.id = tr.pesquisa_id
       where tr.status <> 'resolvida' and tr.prazo >= now()
         and tr.prazo <= now() + make_interval(hours => cfg.aviso_vencimento_horas)
         and tr.aviso_previo_em is null
         and not public.sc_eh_ficticio(tr.idpessoa_cv, tr.idreserva_cv, tr.idempreendimento_cv)
       for update of tr skip locked
    loop
      for v_usuario in
        select distinct u from unnest(array[t.responsavel] || t.avisar) u where u is not null
      loop
        if public.sc_notificar_tratativa(v_usuario, t.id,
             'Sucesso do Cliente: tratativa vence em breve (nota ' || t.nota || ' em ' || coalesce(t.pesquisa_nome, 'pesquisa') || ')',
             'Vence em ' || public.sc_prazo_legivel(t.prazo) || '. Abra Sucesso do Cliente › Tratativas.') then
          v_avisados := v_avisados + 1;
        end if;
      end loop;
      update public.sc_tratativas set aviso_previo_em = now() where id = t.id;
    end loop;
  end if;

  -- 2) Prazo vencido: um aviso por tratativa.
  for t in
    select tr.*, p.nome as pesquisa_nome
      from public.sc_tratativas tr
      left join public.sc_pesquisas p on p.id = tr.pesquisa_id
     where tr.status <> 'resolvida' and tr.prazo < now() and tr.atraso_avisado_em is null
       and not public.sc_eh_ficticio(tr.idpessoa_cv, tr.idreserva_cv, tr.idempreendimento_cv)
     for update of tr skip locked
  loop
    for v_usuario in
      select distinct u from unnest(array[t.responsavel] || t.avisar) u where u is not null
    loop
      if public.sc_notificar_tratativa(v_usuario, t.id,
           'Sucesso do Cliente: tratativa com prazo vencido (nota ' || t.nota || ' em ' || coalesce(t.pesquisa_nome, 'pesquisa') || ')',
           'Venceu em ' || public.sc_prazo_legivel(t.prazo) || '. Abra Sucesso do Cliente › Tratativas.') then
        v_avisados := v_avisados + 1;
      end if;
    end loop;
    update public.sc_tratativas set atraso_avisado_em = now() where id = t.id;
  end loop;

  -- 3) Escalada ao gestor (só ligada e com gestores): uma vez por tratativa vencida.
  if cfg.escalar_gestor and cardinality(cfg.gestores) > 0 then
    for t in
      select tr.*, p.nome as pesquisa_nome
        from public.sc_tratativas tr
        left join public.sc_pesquisas p on p.id = tr.pesquisa_id
       where tr.status <> 'resolvida' and tr.prazo < now() and tr.escalada_em is null
         and not public.sc_eh_ficticio(tr.idpessoa_cv, tr.idreserva_cv, tr.idempreendimento_cv)
       for update of tr skip locked
    loop
      for v_usuario in select distinct g from unnest(cfg.gestores) g where g is not null loop
        if public.sc_notificar_tratativa(v_usuario, t.id,
             'Sucesso do Cliente: tratativa vencida escalada ao gestor (nota ' || t.nota || ' em ' || coalesce(t.pesquisa_nome, 'pesquisa') || ')',
             'Venceu em ' || public.sc_prazo_legivel(t.prazo) || ', sem resolução. Abra Sucesso do Cliente › Tratativas.') then
          v_avisados := v_avisados + 1;
        end if;
      end loop;
      insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
      values (t.id, 'prazo', 'Prazo vencido: escalada ao(s) gestor(es).', null);
      update public.sc_tratativas set escalada_em = now() where id = t.id;
    end loop;
  end if;

  return v_avisados;
end;
$$;
revoke all on function public.sc_avisar_tratativas_atrasadas() from public, anon, authenticated;

-- ── 12. Permissões das RPCs ──────────────────────────────────────────────────

do $$
declare f text;
begin
  foreach f in array array[
    'sc_salvar_config_tratativas(boolean, boolean)',
    'sc_salvar_avisos_tratativas(int, boolean, uuid[])',
    'sc_salvar_regra_tratativa(uuid, jsonb)',
    'sc_atualizar_tratativa(uuid, jsonb)',
    'sc_reabrir_tratativa(uuid, text, timestamptz)',
    'sc_registrar_contato(uuid, jsonb)',
    'sc_excluir_contato(uuid)',
    'sc_salvar_catalogo(uuid, jsonb)',
    'sc_excluir_catalogo(uuid)',
    'sc_registrar_anexo(uuid, text, text, int, text)',
    'sc_excluir_anexo(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
