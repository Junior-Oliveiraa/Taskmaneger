-- =============================================================================
-- Sucesso do Cliente — fase 5: painel (indicadores agregados) e relatórios
-- -----------------------------------------------------------------------------
-- Plano: docs/sucesso-do-cliente.md.
--
-- • sc_painel(filtros): só contagens agregadas (nenhum nome, contato ou
--   comentário). Liberada para quem vê sucesso_cliente OU
--   sucesso_cliente_indicadores — é o que o perfil Diretoria enxerga.
-- • sc_relatorio_respostas(filtros): respostas linha a linha (cliente, unidade,
--   comentários). Só para quem vê sucesso_cliente (dados pessoais).
-- • Fase da jornada gravada no convite (sc_convites.fase), calculada quando o
--   convite nasce: é a "fase" dos comparativos e do filtro.
--
-- Filtros (jsonb, todos opcionais): de, ate (datas, Brasília), empreendimentos[],
-- pesquisas[], fases[]. Respostas pela data da resposta; convites (taxa de
-- resposta) pela data do convite; tratativas pela data de abertura. Respostas e
-- convites de teste nunca entram.
--
-- Nada é ligado aqui: só leitura e uma coluna nova.
--
-- Reverter: drop das funções sc_painel, sc_relatorio_respostas,
--   sc_painel_respostas, sc_convite_fase; drop do trigger sc_convite_fase em
--   sc_convites; alter table sc_convites drop column fase.
-- =============================================================================

-- ── 1. Fase da jornada no convite ────────────────────────────────────────────

alter table public.sc_convites add column if not exists fase text;

create or replace function public.sc_convite_fase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  res public.sc_reservas;
begin
  if new.fase is null and new.idreserva_cv is not null then
    select * into res from public.sc_reservas where idreserva_cv = new.idreserva_cv;
    if found then new.fase := public.sc_fase_reserva(res, public.sc_hoje()); end if;
  end if;
  return new;
end;
$$;
revoke all on function public.sc_convite_fase() from public, anon, authenticated;

drop trigger if exists sc_convite_fase on public.sc_convites;
create trigger sc_convite_fase before insert on public.sc_convites
  for each row execute function public.sc_convite_fase();

-- Convites que já existem: a fase de hoje (aproximação; são poucos e anteriores à fase 5).
update public.sc_convites c
   set fase = public.sc_fase_reserva(r, public.sc_hoje())
  from public.sc_reservas r
 where r.idreserva_cv = c.idreserva_cv and c.fase is null;

-- ── 2. Base filtrada das respostas (interna) ─────────────────────────────────

create or replace function public.sc_painel_respostas(p_de date, p_ate date, p_emps bigint[], p_pesq uuid[], p_fases text[])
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
     and (p_de is null or (r.respondido_em at time zone 'America/Sao_Paulo')::date >= p_de)
     and (p_ate is null or (r.respondido_em at time zone 'America/Sao_Paulo')::date <= p_ate)
     and (p_emps is null or r.idempreendimento_cv = any (p_emps))
     and (p_pesq is null or r.pesquisa_id = any (p_pesq))
     and (p_fases is null or c.fase = any (p_fases));
$$;
revoke all on function public.sc_painel_respostas(date, date, bigint[], uuid[], text[]) from public, anon, authenticated;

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
    from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases) b
   group by grouping sets ((), (b.mes), (b.emp), (b.pesquisa_id), (b.fase))) g;

  -- Convites (taxa de resposta), pela data do convite.
  with base as (
    select to_char(c.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes, res.idempreendimento_cv as emp,
           c.pesquisa_id, c.fase, c.respondido_em is not null as respondido
      from public.sc_convites c
      left join public.sc_reservas res on res.idreserva_cv = c.idreserva_cv
     where not c.teste and c.cancelado_em is null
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
     where (v_de is null or (t.aberta_em at time zone 'America/Sao_Paulo')::date >= v_de)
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
           'nps', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases) b where b.nota_nps = n)) order by n) from generate_series(0, 10) n),
           'csat', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases) b where b.nota_csat = n)) order by n) from generate_series(1, 5) n),
           'ces', (select jsonb_agg(jsonb_build_object('nota', n, 'qtd', (select count(*) from public.sc_painel_respostas(v_de, v_ate, v_emps, v_pesq, v_fases) b where b.nota_ces = n)) order by n) from generate_series(1, 7) n))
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
begin
  perform public.exigir_permissao('sucesso_cliente', 'ver');
  p := coalesce(p, '{}');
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
          from public.sc_painel_respostas(nullif(p ->> 'de', '')::date, nullif(p ->> 'ate', '')::date, v_emps, v_pesq, v_fases) b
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

do $$
declare f text;
begin
  foreach f in array array['sc_painel(jsonb)', 'sc_relatorio_respostas(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
