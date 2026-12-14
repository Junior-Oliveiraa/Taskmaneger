-- =============================================================================
-- Sucesso do Cliente — separar registros fictícios dos reais (indicadores e envios)
-- -----------------------------------------------------------------------------
-- Os dados de teste usam ids NEGATIVOS (pessoas, reservas, empreendimentos) e o
-- script supabase/dados-teste/sucesso_cliente_ficticios_reverter.sql apaga tudo o
-- que tem id negativo. Aqui o critério é o mesmo.
--
-- • sc_eh_ficticio(pessoa, reserva, empreendimento): verdadeiro se algum id é < 0.
-- • sc_painel_respostas ganha o parâmetro p_fic (nova assinatura; a antiga fica
--   como está, sem uso pela tela).
-- • sc_painel(p) e sc_relatorio_respostas(p): leem p.ficticios (padrão false) e
--   deixam de contar convites, respostas e tratativas fictícias.
-- • sc_simulacao(p_ficticios default false): deixa de listar candidatos fictícios.
--
-- Nada é apagado nem alterado nos dados, e nada é ligado. As rotinas de envio
-- (sc_processar_envios) não são tocadas.
--
-- Reverter: supabase/reversoes/20261213180000_sucesso_cliente_ficticios_reverter.sql
-- =============================================================================

create or replace function public.sc_eh_ficticio(p_pessoa bigint, p_reserva bigint, p_emp bigint)
returns boolean
language sql
immutable
as $$
  select coalesce(p_pessoa < 0, false) or coalesce(p_reserva < 0, false) or coalesce(p_emp < 0, false);
$$;

-- ── Base filtrada das respostas (nova assinatura com p_fic) ──────────────────

create or replace function public.sc_painel_respostas(p_de date, p_ate date, p_emps bigint[], p_pesq uuid[], p_fases text[], p_fic boolean)
returns table (resposta_id uuid, mes text, emp bigint, pesquisa_id uuid, fase text, nota_nps int, nota_csat int, nota_ces int)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, to_char(r.respondido_em at time zone 'America/Sao_Paulo', 'YYYY-MM'), r.idempreendimento_cv, r.pesquisa_id, c.fase,
         r.nota_nps, r.nota_csat, r.nota_ces
    from public.sc_respostas r
    join public.sc_convites c on c.id = r.convite_id
   where not r.teste
     and (p_fic or not public.sc_eh_ficticio(r.idpessoa_cv, r.idreserva_cv, r.idempreendimento_cv))
     and (p_de is null or (r.respondido_em at time zone 'America/Sao_Paulo')::date >= p_de)
     and (p_ate is null or (r.respondido_em at time zone 'America/Sao_Paulo')::date <= p_ate)
     and (p_emps is null or r.idempreendimento_cv = any (p_emps))
     and (p_pesq is null or r.pesquisa_id = any (p_pesq))
     and (p_fases is null or c.fase = any (p_fases));
$$;
revoke all on function public.sc_painel_respostas(date, date, bigint[], uuid[], text[], boolean) from public, anon, authenticated;

-- ── Painel e relatório ───────────────────────────────────────────────────────

-- ── 3. Painel: só números ────────────────────────────────────────────────────

create or replace function public.sc_painel(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_de date;
  v_ate date;
  v_emps bigint[];
  v_pesq uuid[];
  v_fases text[];
  v_fic boolean;
  v_r jsonb;
  v_c jsonb;
  v_t jsonb;
  v_d jsonb;
  v_o jsonb;
begin
  if coalesce(auth.role(), '') = 'authenticated'
     and not public.pode_algum(array['sucesso_cliente', 'sucesso_cliente_indicadores'], 'ver') then
    raise exception 'Seu perfil não tem permissão para esta ação.' using errcode = '42501';
  end if;
  p := coalesce(p, '{}');
  v_de := nullif(p ->> 'de', '')::date;
  v_ate := nullif(p ->> 'ate', '')::date;
  v_fic := coalesce((p ->> 'ficticios')::boolean, false);
  select array_agg(x::bigint) into v_emps from jsonb_array_elements_text(coalesce(p -> 'empreendimentos', '[]')) x;
  select array_agg(x::uuid) into v_pesq from jsonb_array_elements_text(coalesce(p -> 'pesquisas', '[]')) x;
  select array_agg(x) into v_fases from jsonb_array_elements_text(coalesce(p -> 'fases', '[]')) x;

  -- Respostas: geral, por mês, empreendimento, pesquisa e fase (cada escala na sua coluna).
  select coalesce(jsonb_agg(g.linha), '[]') into v_r from (select jsonb_build_object(
           'dim', case when grouping(b.mes) = 0 then 'mes' when grouping(b.emp) = 0 then 'emp'
                       when grouping(b.pesquisa_id) = 0 then 'pesquisa' when grouping(b.fase) = 0 then 'fase' else 'geral' end,
           'chave', case when grouping(b.mes) = 0 then b.mes when grouping(b.emp) = 0 then b.emp::text
                         when grouping(b.pesquisa_id) = 0 then b.pesquisa_id::text when grouping(b.fase) = 0 then b.fase end,
           'respostas', count(*),
           'nps_n', count(b.nota_nps),
           'promotores', count(*) filter (where b.nota_nps >= 9),
           'detratores', count(*) filter (where b.nota_nps <= 6),
           'csat_n', count(b.nota_csat),
           'csat_satisfeitos', count(*) filter (where b.nota_csat >= 4),
           'ces_n', count(b.nota_ces),
           'ces_soma', coalesce(sum(b.nota_ces), 0)) as linha
    from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases, v_fic) b
   group by grouping sets ((), (b.mes), (b.emp), (b.pesquisa_id), (b.fase))) g;

  -- Convites (taxa de resposta), pela data do convite.
  with base as (
    select to_char(c.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes, res.idempreendimento_cv as emp,
           c.pesquisa_id, c.fase, c.respondido_em is not null as respondido
      from public.sc_convites c
      left join public.sc_reservas res on res.idreserva_cv = c.idreserva_cv
     where not c.teste and c.cancelado_em is null
       and (v_fic or not public.sc_eh_ficticio(c.idpessoa_cv, c.idreserva_cv, res.idempreendimento_cv))
       and (v_de is null or (c.criado_em at time zone 'America/Sao_Paulo')::date >= v_de)
       and (v_ate is null or (c.criado_em at time zone 'America/Sao_Paulo')::date <= v_ate)
       and (v_emps is null or res.idempreendimento_cv = any (v_emps))
       and (v_pesq is null or c.pesquisa_id = any (v_pesq))
       and (v_fases is null or c.fase = any (v_fases))
  )
  select coalesce(jsonb_agg(g.linha), '[]') into v_c from (select jsonb_build_object(
           'dim', case when grouping(mes) = 0 then 'mes' when grouping(emp) = 0 then 'emp'
                       when grouping(pesquisa_id) = 0 then 'pesquisa' when grouping(fase) = 0 then 'fase' else 'geral' end,
           'chave', case when grouping(mes) = 0 then mes when grouping(emp) = 0 then emp::text
                         when grouping(pesquisa_id) = 0 then pesquisa_id::text when grouping(fase) = 0 then fase end,
           'enviados', count(*),
           'respondidos', count(*) filter (where respondido)) as linha
    from base
   group by grouping sets ((), (mes), (emp), (pesquisa_id), (fase))) g;

  -- Tratativas, pela data de abertura.
  with base as (
    select to_char(t.aberta_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes, t.idempreendimento_cv as emp,
           t.pesquisa_id, t.fase, t.status, t.prazo, t.aberta_em, t.resolvida_em
      from public.sc_tratativas t
     where (v_fic or not public.sc_eh_ficticio(t.idpessoa_cv, t.idreserva_cv, t.idempreendimento_cv))
       and (v_de is null or (t.aberta_em at time zone 'America/Sao_Paulo')::date >= v_de)
       and (v_ate is null or (t.aberta_em at time zone 'America/Sao_Paulo')::date <= v_ate)
       and (v_emps is null or t.idempreendimento_cv = any (v_emps))
       and (v_pesq is null or t.pesquisa_id = any (v_pesq))
       and (v_fases is null or t.fase = any (v_fases))
  )
  select coalesce(jsonb_agg(g.linha), '[]') into v_t from (select jsonb_build_object(
           'dim', case when grouping(mes) = 0 then 'mes' when grouping(emp) = 0 then 'emp'
                       when grouping(pesquisa_id) = 0 then 'pesquisa' when grouping(fase) = 0 then 'fase' else 'geral' end,
           'chave', case when grouping(mes) = 0 then mes when grouping(emp) = 0 then emp::text
                         when grouping(pesquisa_id) = 0 then pesquisa_id::text when grouping(fase) = 0 then fase end,
           'total', count(*),
           'pendentes', count(*) filter (where status <> 'resolvida'),
           'vencidas', count(*) filter (where status <> 'resolvida' and prazo < now()),
           'resolvidas', count(*) filter (where status = 'resolvida'),
           'no_prazo', count(*) filter (where status = 'resolvida' and resolvida_em <= prazo),
           'horas_resolucao', coalesce(round((sum(extract(epoch from resolvida_em - aberta_em) / 3600)
                                             filter (where status = 'resolvida'))::numeric), 0)) as linha
    from base
   group by grouping sets ((), (mes), (emp), (pesquisa_id), (fase))) g;

  -- Distribuição das notas (quantas de cada nota, por escala).
  select jsonb_build_object(
           'nps', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases, v_fic) b where b.nota_nps = n)) order by n) from generate_series(0, 10) n),
           'csat', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases, v_fic) b where b.nota_csat = n)) order by n) from generate_series(1, 5) n),
           'ces', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases, v_fic) b where b.nota_ces = n)) order by n) from generate_series(1, 7) n))
    into v_d;

  select jsonb_build_object(
           'empreendimentos', coalesce((select jsonb_agg(jsonb_build_object('id', e.idempreendimento_cv, 'nome', e.nome) order by e.nome)
                                          from public.sc_empreendimentos e), '[]'),
           'pesquisas', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'indicador', s.indicador) order by s.ordem, s.nome)
                                    from public.sc_pesquisas s), '[]'))
    into v_o;

  return jsonb_build_object('respostas', v_r, 'convites', v_c, 'tratativas', v_t, 'distribuicao', v_d, 'opcoes', v_o, 'gerado_em', now());
end;
$$;


-- ── 4. Relatório linha a linha (só com o módulo de dados pessoais) ───────────

create or replace function public.sc_relatorio_respostas(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_emps bigint[];
  v_pesq uuid[];
  v_fases text[];
  v_fic boolean;
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  p := coalesce(p, '{}');
  v_fic := coalesce((p ->> 'ficticios')::boolean, false);
  select array_agg(x::bigint) into v_emps from jsonb_array_elements_text(coalesce(p -> 'empreendimentos', '[]')) x;
  select array_agg(x::uuid) into v_pesq from jsonb_array_elements_text(coalesce(p -> 'pesquisas', '[]')) x;
  select array_agg(x) into v_fases from jsonb_array_elements_text(coalesce(p -> 'fases', '[]')) x;

  return coalesce((
    select jsonb_agg(linha order by (linha ->> 'respondido_em') desc)
      from (
        select jsonb_build_object(
                 'resposta_id', r.id,
                 'respondido_em', r.respondido_em,
                 'pesquisa', s.nome,
                 'indicador', r.indicador,
                 'nota', r.nota,
                 'sentimento', r.sentimento,
                 'nota_nps', r.nota_nps,
                 'nota_csat', r.nota_csat,
                 'nota_ces', r.nota_ces,
                 'motivo', r.motivo,
                 'outras', (select string_agg((q ->> 'titulo') || ': ' ||
                                              case jsonb_typeof(q -> 'valor')
                                                when 'array' then (select string_agg(v, ', ') from jsonb_array_elements_text(q -> 'valor') v)
                                                else q ->> 'valor' end, ' | ')
                              from jsonb_array_elements(r.respostas) q
                             where q ->> 'id' <> 'motivo' and q ->> 'tipo' not in ('nps', 'csat', 'ces')),
                 'cliente', pe.nome,
                 'idpessoa_cv', r.idpessoa_cv,
                 'empreendimento', coalesce(res.empreendimento, e.nome),
                 'unidade', nullif(concat_ws(' ', res.bloco, res.unidade), ''),
                 'fase', b.fase,
                 'origem', c.origem,
                 'tratativa', t.status) as linha
          from public.sc_painel_respostas(nullif(p ->> 'de', '')::date, nullif(p ->> 'ate', '')::date, v_emps, v_pesq, v_fases, v_fic) b
          join public.sc_respostas r on r.id = b.resposta_id
          join public.sc_convites c on c.id = r.convite_id
          left join public.sc_pesquisas s on s.id = r.pesquisa_id
          left join public.sc_pessoas pe on pe.idpessoa_cv = r.idpessoa_cv
          left join public.sc_reservas res on res.idreserva_cv = r.idreserva_cv
          left join public.sc_empreendimentos e on e.idempreendimento_cv = r.idempreendimento_cv
          left join public.sc_tratativas t on t.resposta_id = r.id
         order by r.respondido_em desc
         limit 20000
      ) x), '[]'::jsonb);
end;
$$;


-- ── Simulação de envios (nova assinatura; a sem parâmetro é removida) ────────

drop function if exists public.sc_simulacao();

/** A lista da simulação (aba Envios): o que sairia hoje, com nomes. */
create or replace function public.sc_simulacao(p_ficticios boolean default false)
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
     where p_ficticios or not public.sc_eh_ficticio(c.idpessoa_cv, c.idreserva_cv, r.idempreendimento_cv)
     order by c.data_disparo, p.ordem, pe.nome;
end;
$$;


do $$
declare f text;
begin
  foreach f in array array['sc_painel(jsonb)', 'sc_relatorio_respostas(jsonb)', 'sc_simulacao(boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
