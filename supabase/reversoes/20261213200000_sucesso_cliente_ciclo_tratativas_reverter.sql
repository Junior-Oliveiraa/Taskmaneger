-- Reverte 20261213200000_sucesso_cliente_ciclo_tratativas.sql: devolve as funções às
-- definições originais (migração 20261213140000) e remove tabelas, colunas e o
-- bucket novos. ATENÇÃO: apaga categorias, contatos, registros de anexos, reaberturas,
-- causa/solução e a configuração de avisos e gestores. Arquivos já enviados ao bucket
-- sc-anexos NÃO são apagados por SQL (o bucket só é removido se estiver vazio).
--   npx supabase db query --remote --yes -f supabase/reversoes/20261213200000_sucesso_cliente_ciclo_tratativas_reverter.sql

begin;

create or replace function public.sc_salvar_config_tratativas(p_automaticas boolean, p_neutras boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  update public.sc_config
     set tratativas_automaticas = coalesce(p_automaticas, false),
         tratativas_neutras = coalesce(p_neutras, false),
         updated_at = now(), updated_by = auth.uid()
   where id = 'default';
end;
$$;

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
  v_desfecho text;
  v_rotulo jsonb := '{"aberta":"Aberta","em_andamento":"Em andamento","resolvida":"Resolvida"}';
  v_pesquisa text;
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
  select * into t from public.sc_tratativas where id = p_id for update;
  if not found then raise exception 'Tratativa não encontrada.' using errcode = 'P0002'; end if;

  v_status := coalesce(nullif(p ->> 'status', ''), t.status);
  if v_status not in ('aberta', 'em_andamento', 'resolvida') then raise exception 'Status inválido.' using errcode = '22023'; end if;
  v_resp := case when p ? 'responsavel' then nullif(p ->> 'responsavel', '')::uuid else t.responsavel end;
  v_prazo := case when p ? 'prazo' then (p ->> 'prazo')::timestamptz else t.prazo end;
  v_desfecho := public.sc_texto(p ->> 'desfecho');

  if v_resp is distinct from t.responsavel and v_resp is not null and not public.sc_usuario_pode(v_resp, 'editar') then
    raise exception 'O responsável precisa poder editar o Sucesso do Cliente.' using errcode = '22023';
  end if;
  if v_prazo is null then raise exception 'Informe o prazo.' using errcode = '22023'; end if;
  if v_prazo is distinct from t.prazo and v_prazo <= now() then
    raise exception 'O novo prazo precisa ser no futuro.' using errcode = '22023';
  end if;

  if v_status = 'resolvida' and t.status <> 'resolvida' then
    if v_desfecho is null then raise exception 'Conte como foi resolvida.' using errcode = '22023'; end if;
    if length(v_desfecho) > 4000 then raise exception 'Desfecho longo demais (máximo de 4.000 caracteres).' using errcode = '22023'; end if;
  end if;

  if v_status is distinct from t.status then
    insert into public.sc_tratativa_notas (tratativa_id, tipo, texto, autor)
    values (p_id, 'status', 'Status: ' || (v_rotulo ->> t.status) || ' → ' || (v_rotulo ->> v_status)
            || case when v_status = 'resolvida' then '. ' || v_desfecho else '' end, auth.uid());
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

  update public.sc_tratativas
     set status = v_status,
         responsavel = v_resp,
         prazo = v_prazo,
         atraso_avisado_em = case when v_prazo is distinct from t.prazo then null else atraso_avisado_em end,
         desfecho = case when v_status = 'resolvida' then coalesce(case when t.status <> 'resolvida' then v_desfecho end, desfecho) else null end,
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

create or replace function public.sc_avisar_tratativas_atrasadas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  v_usuario uuid;
  v_avisados int := 0;
begin
  for t in
    select tr.*, p.nome as pesquisa_nome
      from public.sc_tratativas tr
      left join public.sc_pesquisas p on p.id = tr.pesquisa_id
     where tr.status <> 'resolvida' and tr.prazo < now() and tr.atraso_avisado_em is null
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
  return v_avisados;
end;
$$;

drop function if exists public.sc_salvar_avisos_tratativas(int, boolean, uuid[]);
drop function if exists public.sc_reabrir_tratativa(uuid, text, timestamptz);
drop function if exists public.sc_registrar_contato(uuid, jsonb);
drop function if exists public.sc_excluir_contato(uuid);
drop function if exists public.sc_atualizar_primeiro_contato(uuid);
drop function if exists public.sc_salvar_catalogo(uuid, jsonb);
drop function if exists public.sc_excluir_catalogo(uuid);
drop function if exists public.sc_registrar_anexo(uuid, text, text, int, text);
drop function if exists public.sc_excluir_anexo(uuid);

drop policy if exists sc_anexos_ler on storage.objects;
drop policy if exists sc_anexos_inserir on storage.objects;
drop policy if exists sc_anexos_apagar on storage.objects;
delete from storage.buckets where id = 'sc-anexos' and not exists (select 1 from storage.objects where bucket_id = 'sc-anexos');

drop table if exists public.sc_tratativa_anexos;
drop table if exists public.sc_tratativa_contatos;

delete from public.sc_tratativa_notas where tipo in ('reabertura', 'classificacao');
alter table public.sc_tratativa_notas drop constraint if exists sc_tratativa_notas_tipo_check;
alter table public.sc_tratativa_notas add constraint sc_tratativa_notas_tipo_check
  check (tipo in ('abertura', 'nota', 'status', 'responsavel', 'prazo'));

drop index if exists public.sc_tratativas_unidade_categoria;
alter table public.sc_tratativas
  drop column if exists categoria_id, drop column if exists subcategoria_id, drop column if exists setor_id,
  drop column if exists prioridade, drop column if exists causa, drop column if exists solucao,
  drop column if exists reaberturas, drop column if exists reaberta_em, drop column if exists primeiro_contato_em,
  drop column if exists aviso_previo_em, drop column if exists escalada_em;
drop table if exists public.sc_catalogo;

alter table public.sc_config
  drop column if exists aviso_vencimento_horas, drop column if exists escalar_gestor, drop column if exists gestores;

notify pgrst, 'reload schema';

commit;
