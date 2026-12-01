-- Gamificação: sem ponto padrão. Só pontua dentro de campanha.
--
-- Decisões de 01/12/2026:
-- • Não há ponto padrão (gam_etapas_pontuacao deixa de valer). Uma etapa do
--   kanban só pontua se uma campanha ativada cobre a data, o público do
--   corretor e o empreendimento do card; vale o ponto que a campanha definiu
--   para aquele empreendimento (gam_campanha_pontos). Fora de campanha, nada.
-- • Os pontos de etapa vão para ranking e troca (como antes).
-- • Campanhas ativadas não podem se sobrepor (mesmas datas, empreendimento e
--   público): o banco recusa ao ativar ou ao mudar datas e alcance.
-- • Sai o bônus de "diferença para o ponto padrão" e o teto de bônus (a seção
--   Bônus da campanha saiu do editor). As metas de frequência continuam, cada
--   uma com o seu saldo.
--
-- Depende de 20261130230000_gamificacao_campanha_pontos.

-- ── 1. Sobreposição de campanhas ─────────────────────────────────────────────

-- Duas campanhas disputam o mesmo ponto de etapa? (datas, empreendimentos e público)
create or replace function public.gam_campanhas_sobrepoem(a public.gam_campanhas, b public.gam_campanhas)
returns boolean
language sql
immutable
as $$
  select a.inicio <= b.fim and b.inicio <= a.fim
     and (a.empreendimentos is null or b.empreendimentos is null or a.empreendimentos && b.empreendimentos)
     and (
           ('autonomos' = any(a.classificacoes) and 'autonomos' = any(b.classificacoes))
           or (a.classificacoes && array['corretores', 'imobiliarias']::text[]
               and b.classificacoes && array['corretores', 'imobiliarias']::text[]
               and (a.imobiliarias is null or b.imobiliarias is null or a.imobiliarias && b.imobiliarias))
         );
$$;

create or replace function public.gam_campanhas_sem_sobreposicao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outra public.gam_campanhas;
begin
  if new.ativada_em is null or new.ganhadores_em is not null then return new; end if;
  -- Só confere quando a campanha é ativada ou muda o que ela cobre.
  if tg_op = 'UPDATE' and old.ativada_em is not null
     and new.inicio = old.inicio and new.fim = old.fim
     and new.empreendimentos is not distinct from old.empreendimentos
     and new.classificacoes = old.classificacoes
     and new.imobiliarias is not distinct from old.imobiliarias then
    return new;
  end if;
  select * into v_outra from public.gam_campanhas x
   where x.id <> new.id and x.ativada_em is not null and x.ganhadores_em is null
     and public.gam_campanhas_sobrepoem(new, x)
   order by x.inicio limit 1;
  if found then
    raise exception 'A campanha "%" (% a %) já cobre o mesmo empreendimento e público nessas datas. Ajuste as datas, os empreendimentos ou o público.',
      v_outra.nome, to_char(v_outra.inicio, 'DD/MM/YYYY'), to_char(v_outra.fim, 'DD/MM/YYYY')
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke execute on function public.gam_campanhas_sem_sobreposicao() from public, anon, authenticated;

drop trigger if exists gam_campanhas_sem_sobreposicao on public.gam_campanhas;
create trigger gam_campanhas_sem_sobreposicao before insert or update on public.gam_campanhas
  for each row execute function public.gam_campanhas_sem_sobreposicao();

-- ── 2. Ponto de etapa só dentro de campanha ──────────────────────────────────

create or replace function public.gam_processar_evento(p_evento bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e        public.gam_eventos;
  c        public.comercial_propostas;
  cfg      public.gam_config;
  p        public.gam_participantes;
  k        public.gam_campanhas;
  pt       public.gam_campanha_pontos;
  v_dia    date;
  v_per    uuid;
  v_imob   uuid;
  v_pts    integer;
  v_lanc   bigint;
  v_sit    text;
  v_motivo text;
begin
  select * into e from public.gam_eventos where id = p_evento for update;
  if not found or e.situacao <> 'pendente' then return; end if;

  select * into c   from public.comercial_propostas where id = e.proposta_id;
  select * into cfg from public.gam_config where id = 'default';
  if e.participante_id is not null then
    select * into p from public.gam_participantes where id = e.participante_id;
  end if;
  v_dia := (e.alcancada_em at time zone 'America/Sao_Paulo')::date;

  if c.id is null then
    v_sit := 'nao_pontua'; v_motivo := 'Card excluído antes de pontuar.';
  elsif cfg.lancamento_em is null or v_dia < cfg.lancamento_em then
    v_sit := 'nao_pontua'; v_motivo := 'Etapa alcançada antes do lançamento do programa.';
  elsif e.participante_id is null then
    v_sit := 'pendente'; v_motivo := 'Corretor não encontrado na base do CV. Escolha o corretor da lista no card.';
  elsif p.situacao = 'bloqueado' then
    v_sit := 'nao_pontua'; v_motivo := 'Corretor bloqueado no Programa de Parceiros.';
  elsif p.ativado_em is null or p.ativado_em > e.alcancada_em then
    v_sit := 'nao_pontua'; v_motivo := 'Corretor ainda não tinha ativado a conta no Programa de Parceiros.';
  elsif coalesce(btrim(c.cliente), '') = '' then
    v_sit := 'pendente'; v_motivo := 'Card sem cliente.';
  elsif c.project_id is null then
    v_sit := 'pendente'; v_motivo := 'Card sem empreendimento.';
  end if;

  if v_sit is null then
    select imobiliaria_id into v_imob
      from public.gam_vinculos
     where participante_id = e.participante_id
       and inicio <= v_dia and (fim is null or fim >= v_dia)
     order by inicio desc limit 1;
    if not found then
      select imobiliaria_id into v_imob from public.gam_vinculos
       where participante_id = e.participante_id and fim is null;
    end if;

    -- Campanha que cobre o ponto (não há sobreposição; a mais recente, por garantia).
    select * into k from public.gam_campanhas x
     where x.ativada_em is not null and v_dia between x.inicio and x.fim
       and public.gam_campanha_elegivel(x, v_imob, c.project_id, 'etapa')
     order by x.inicio desc limit 1;
    if k.id is null then
      v_sit := 'nao_pontua';
      v_motivo := 'Fora de campanha: nenhuma campanha ativa cobre este empreendimento e este corretor nesta data.';
    else
      select * into pt from public.gam_campanha_pontos where campanha_id = k.id and project_id = c.project_id;
      v_pts := case e.etapa when 'visita' then pt.visita when 'em_analise' then pt.proposta else pt.venda end;
      if coalesce(v_pts, 0) <= 0 then
        v_sit := 'nao_pontua';
        v_motivo := 'A campanha ' || k.nome || ' não pontua esta etapa neste empreendimento.';
      end if;
    end if;
  end if;

  if v_sit is null then
    select id into v_per from public.gam_periodos where v_dia between inicio and fim_acumulo;
    if v_per is null then
      v_sit := 'pendente'; v_motivo := 'Nenhum período cadastrado para esta data.';
    end if;
  end if;

  if v_sit is null then
    insert into public.gam_lancamentos
      (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, motivo, ocorrido_em, project_id)
    values
      (e.participante_id, v_imob, v_per, 'etapa', e.proposta_id, e.etapa, v_pts, v_pts, 'Campanha ' || k.nome, e.alcancada_em, c.project_id)
    on conflict do nothing
    returning id into v_lanc;

    if v_lanc is null then
      v_sit := 'nao_pontua'; v_motivo := 'Esta etapa do card já tinha pontuado.';
    else
      v_sit := 'pontuado'; v_motivo := null;
    end if;
  end if;

  update public.gam_eventos
     set situacao = v_sit, motivo = v_motivo, lancamento_id = v_lanc, atualizado_em = now()
   where id = e.id;
end;
$$;

revoke execute on function public.gam_processar_evento(bigint) from public, anon, authenticated;

-- ── 3. Regras da campanha: só metas de frequência ────────────────────────────

create or replace function public.gam_campanha_aplicar(p_campanha uuid, p_lanc bigint)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c      public.gam_campanhas;
  l      public.gam_lancamentos;
  v_dia  date;
  v_ws   date;
  v_we   date;
  v_qtd  bigint;
  v_n    integer := 0;
  v_id   bigint;
  m      public.gam_campanha_metas;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  select * into l from public.gam_lancamentos where id = p_lanc;
  if c.id is null or l.id is null or l.origem <> 'etapa' or c.ativada_em is null then return 0; end if;

  v_dia := (l.ocorrido_em at time zone 'America/Sao_Paulo')::date;
  if v_dia < c.inicio or v_dia > c.fim then return 0; end if;
  if not public.gam_campanha_elegivel(c, l.imobiliaria_id, public.gam_lanc_projeto(l), 'etapa') then return 0; end if;

  perform pg_advisory_xact_lock(hashtextextended('gam_camp:' || c.id::text || ':' || l.participante_id::text, 0));

  -- Metas de frequência da mesma etapa: credita na janela quando a contagem
  -- (até este ponto, em ordem de data) atinge a meta.
  for m in select * from public.gam_campanha_metas where campanha_id = c.id and etapa = l.etapa loop
    if m.janela = 'semana' then
      v_ws := v_dia - (extract(isodow from v_dia)::integer - 1);
      v_we := v_ws + 6;
    elsif m.janela = 'mes' then
      v_ws := date_trunc('month', v_dia)::date;
      v_we := (date_trunc('month', v_dia) + interval '1 month - 1 day')::date;
    else
      v_ws := c.inicio;
      v_we := c.fim;
    end if;
    v_ws := greatest(v_ws, c.inicio);
    v_we := least(v_we, c.fim);

    select count(*) into v_qtd
      from public.gam_lancamentos x
     where x.participante_id = l.participante_id
       and x.origem = 'etapa' and x.etapa = m.etapa
       and (x.ocorrido_em at time zone 'America/Sao_Paulo')::date between v_ws and v_we
       and (x.ocorrido_em, x.id) <= (l.ocorrido_em, l.id)
       and public.gam_campanha_elegivel(c, x.imobiliaria_id, public.gam_lanc_projeto(x), 'etapa');

    if v_qtd >= m.quantidade then
      v_id := null;
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_ranking, pontos_troca, motivo, ocorrido_em, campanha_id, chave)
      values
        (l.participante_id, l.imobiliaria_id, l.periodo_id, 'bonus',
         case when m.saldo in ('ambos', 'ranking') then m.bonus else 0 end,
         case when m.saldo in ('ambos', 'troca') then m.bonus else 0 end,
         'Campanha ' || c.nome || ': meta de ' || m.quantidade || ' ' ||
           case m.etapa when 'visita' then 'visita(s)' when 'em_analise' then 'proposta(s)' else 'venda(s)' end ||
           case m.janela when 'semana' then ' na semana' when 'mes' then ' no mês' else ' na campanha' end,
         l.ocorrido_em, c.id, 'meta:' || m.id || ':' || l.participante_id || ':' || v_ws)
      on conflict (campanha_id, chave) where origem = 'bonus' do nothing
      returning id into v_id;
      if v_id is not null then v_n := v_n + 1; end if;
    end if;
  end loop;

  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_aplicar(uuid, bigint) from public, anon, authenticated;

-- ── 4. Ativar/reprocessar: pontua as etapas do período que estavam fora de campanha ──

create or replace function public.gam_campanha_reprocessar(p_campanha uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c    public.gam_campanhas;
  v_n  integer := 0;
  r    record;
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.gam_campanhas where id = p_campanha;
  if c.ativada_em is null then return 0; end if;

  -- Etapas do período que não pontuaram por falta de campanha voltam a ser
  -- processadas (a campanha pode ter sido ativada depois delas).
  for r in
    select id from public.gam_eventos
     where situacao = 'nao_pontua'
       and (motivo like 'Fora de campanha%' or motivo like 'A campanha % não pontua%')
       and (alcancada_em at time zone 'America/Sao_Paulo')::date between c.inicio and c.fim
     order by alcancada_em, id
  loop
    update public.gam_eventos set situacao = 'pendente', motivo = null where id = r.id;
    perform public.gam_processar_evento_seguro(r.id);
    if exists (select 1 from public.gam_eventos where id = r.id and situacao = 'pontuado') then v_n := v_n + 1; end if;
  end loop;

  -- Metas de frequência sobre os pontos que já existiam (idempotente).
  for r in
    select id from public.gam_lancamentos
     where origem = 'etapa'
       and (ocorrido_em at time zone 'America/Sao_Paulo')::date between c.inicio and c.fim
     order by ocorrido_em, id
  loop
    v_n := v_n + public.gam_campanha_aplicar_seguro(c.id, r.id);
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.gam_campanha_reprocessar(uuid) from public, anon;
grant execute on function public.gam_campanha_reprocessar(uuid) to authenticated;

-- ── 5. LP pública: pontos por campanha ───────────────────────────────────────
-- 'etapas' passa a ser o maior ponto de cada etapa entre as campanhas no ar
-- (a LP mostra "até +N"); cada campanha traz os pontos por empreendimento.

create or replace function public.gam_lp_publica()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with no_ar as (
    select c.* from public.gam_campanhas c where public.fase_campanha(c) in ('agendada', 'ativa')
  ), pts as (
    select w.*, p.name as emp_nome from public.gam_campanha_pontos w
      join no_ar k on k.id = w.campanha_id
      left join public.projects p on p.id = w.project_id
  )
  select jsonb_build_object(
    'conteudo', (select publicado from public.gam_lp where id = 'default'),
    'campanhas', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'capa_url', c.capa_url,
               'inicio', c.inicio, 'fim', c.fim,
               'pontos', (select coalesce(jsonb_agg(jsonb_build_object('empreendimento', coalesce(x.emp_nome, 'Empreendimento'),
                            'visita', x.visita, 'proposta', x.proposta, 'venda', x.venda) order by x.emp_nome), '[]'::jsonb)
                            from pts x where x.campanha_id = c.id and (x.visita > 0 or x.proposta > 0 or x.venda > 0))
             ) order by c.inicio), '[]'::jsonb)
        from no_ar c),
    'premios', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'nome', p.nome, 'descricao', p.descricao, 'foto_url', p.foto_url, 'pontos', p.pontos,
               'valor_estimado', case when p.mostrar_valor_lp then p.valor_reais end) order by p.ordem, p.pontos), '[]'::jsonb)
        from public.gam_premios p
       where p.ativo and p.forma in ('troca', 'ambos') and p.pontos is not null),
    'etapas', (
      select coalesce(jsonb_agg(jsonb_build_object('etapa', e.etapa, 'pontos', e.pontos)
               order by array_position(array['visita', 'em_analise', 'venda'], e.etapa)), '[]'::jsonb)
        from (
          select 'visita' as etapa, max(visita) as pontos from pts
          union all select 'em_analise', max(proposta) from pts
          union all select 'venda', max(venda) from pts
        ) e
       where e.pontos > 0)
  );
$$;

revoke execute on function public.gam_lp_publica() from public;
grant execute on function public.gam_lp_publica() to anon, authenticated;

-- ── 6. Pontuação de empreendimento: preencher uma vez em campanha ativa ──────
-- Campanhas ativadas antes desta regra não têm pontos por empreendimento. O
-- empreendimento ainda sem pontos pode ser preenchido uma vez (inserir); o
-- que já tem pontos continua travado (alterar e apagar recusam).

create or replace function public.gam_campanha_pontos_travar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.gam_campanhas;
begin
  select * into c from public.gam_campanhas where id = coalesce(new.campanha_id, old.campanha_id);
  if not found or c.ativada_em is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' and c.ganhadores_em is null
     and not exists (select 1 from public.gam_campanha_pontos x where x.campanha_id = new.campanha_id and x.project_id = new.project_id) then
    return new;
  end if;
  raise exception 'As regras travam ao ativar a campanha.' using errcode = '42501';
end;
$$;

revoke execute on function public.gam_campanha_pontos_travar() from public, anon, authenticated;

drop trigger if exists gam_regras_travar on public.gam_campanha_pontos;
create trigger gam_regras_travar before insert or update or delete on public.gam_campanha_pontos
  for each row execute function public.gam_campanha_pontos_travar();

-- ── 7. Pontos das campanhas no ar ────────────────────────────────────────────
-- "Vivendo Alto Padrão" (Rivage, p1): o padrão da Calculadora de premiação em
-- 01/12/2026 (meta de dez/2026 R$ 6.150.000 ÷ VGV médio R$ 2.159.608 = 3
-- vendas; 15% visita→proposta, 40% proposta→venda; verba 0,1% do VGV; 60% em
-- pontos, 25% para a meta; estratégia "Puxar visitas"; R$ 0,25 o ponto).
-- O Gênova (p3) não tem taxa de conversão: é preenchido no Orbit.
insert into public.gam_campanha_pontos (campanha_id, project_id, visita, proposta, venda, valor_meta)
select id, 'p1', 155, 415, 1555, 1619.71 from public.gam_campanhas where id = '3a16c24f-599a-4604-9b90-ef8e9ad3c343'
on conflict do nothing;

comment on table public.gam_etapas_pontuacao is
  'Sem uso desde 01/12/2026: não há ponto padrão; cada campanha define os pontos por empreendimento (gam_campanha_pontos).';

notify pgrst, 'reload schema';

-- Pontua as etapas que já existiam no período da Vivendo Alto Padrão.
select public.gam_campanha_reprocessar('3a16c24f-599a-4604-9b90-ef8e9ad3c343');
