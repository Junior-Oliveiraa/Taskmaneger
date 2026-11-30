-- Visitas: novos locais (Obra Gênova, Obra Rivage) e telefone/e-mail opcionais
-- no formulário público. A lista de locais passa a viver numa função só, usada
-- pela leitura do formulário e pela gravação (espelha LOCAIS_VISITA no front).

create or replace function public.visita_locais()
returns text[]
language sql
immutable
set search_path to 'public'
as $$
  select array['Casa Uchôa', 'Stand Gênova', 'Escritório Central', 'Obra Gênova', 'Obra Rivage']::text[];
$$;

-- Um link por local, como os pontos de atendimento que já existiam.
insert into public.comercial_visita_links (nome, local, sort_order)
select v.local, v.local, v.ordem
  from (values ('Obra Gênova', 4), ('Obra Rivage', 5)) as v(local, ordem)
 where not exists (select 1 from public.comercial_visita_links l where l.local = v.local);

create or replace function public.get_form_visita(p_token text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  v_link public.comercial_visita_links%rowtype;
begin
  select * into v_link from public.comercial_visita_links where token = p_token and ativo;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'nome',  v_link.nome,
    'local', v_link.local,
    'locais', to_jsonb(public.visita_locais()),
    'hoje', (now() at time zone 'America/Sao_Paulo')::date,
    -- Mesmo recorte do formulário interno: versão principal com unidades, sem os ocultos.
    'empreendimentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.name) order by coalesce(d.sort_order, 999), p.name)
        from public.projects p
        left join public.sienge_project_display d on d.project_id = p.id
       where coalesce(d.hidden, false) = false
         and exists (
           select 1
             from public.sienge_tabela_vendas_versoes v
             join public.sienge_tabela_vendas u on u.versao_id = v.id
            where v.project_id = p.id and v.principal
         )
    ), '[]'::jsonb),
    -- Corretores do CV (base do Programa de Parceiros) e os já usados no kanban.
    'corretores', coalesce((
      select jsonb_agg(c order by c)
        from (
          select distinct btrim(nome) as c from public.gam_participantes where no_cv
          union
          select distinct btrim(corretor) from public.comercial_propostas where btrim(corretor) <> ''
          union
          select distinct btrim(corretor) from public.comercial_movimentos where btrim(coalesce(corretor, '')) <> ''
        ) x
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.registrar_visita_publica(p_token text, p_dados jsonb)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_link      public.comercial_visita_links%rowtype;
  v_hoje      date := (now() at time zone 'America/Sao_Paulo')::date;
  v_local     text;
  v_cliente   text := btrim(coalesce(p_dados ->> 'cliente', ''));
  v_data      date;
  v_hora      text := btrim(coalesce(p_dados ->> 'hora', ''));
  v_interesse text := p_dados ->> 'interesse';
  v_projeto   text := nullif(btrim(coalesce(p_dados ->> 'projectId', '')), '');
  v_telefone  text := left(btrim(coalesce(p_dados ->> 'telefone', '')), 40);
  v_email     text := left(btrim(coalesce(p_dados ->> 'email', '')), 200);
  v_idade     int;
  v_id        uuid;
  v_numero    bigint;
begin
  select * into v_link from public.comercial_visita_links where token = p_token and ativo;
  if not found then
    raise exception 'Link inválido ou desativado.' using errcode = '42501';
  end if;

  -- Freio contra envio em massa: 30 visitas por link a cada 10 minutos.
  if (select count(*) from public.comercial_propostas
       where visita_link_id = v_link.id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitos cadastros seguidos. Aguarde alguns minutos.' using errcode = '54000';
  end if;

  v_local := coalesce(v_link.local, p_dados ->> 'local');
  if v_local is null or not (v_local = any (public.visita_locais())) then
    raise exception 'Escolha o local da visita.' using errcode = '22023';
  end if;

  if v_cliente = '' or length(v_cliente) > 200 then
    raise exception 'Informe o nome do cliente.' using errcode = '22023';
  end if;

  if v_email <> '' and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'E-mail inválido.' using errcode = '22023';
  end if;

  begin
    v_data := coalesce(nullif(p_dados ->> 'data', '')::date, v_hoje);
  exception when others then
    raise exception 'Data inválida.' using errcode = '22023';
  end;
  if v_data > v_hoje or v_data < v_hoje - 90 then
    raise exception 'A data da visita precisa estar entre os últimos 90 dias e hoje.' using errcode = '22023';
  end if;

  -- Sem hora informada: a do cadastro, se a visita é de hoje.
  if v_hora = '' and v_data = v_hoje then
    v_hora := to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI');
  end if;
  if v_hora <> '' and v_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Hora inválida.' using errcode = '22023';
  end if;

  if v_interesse = 'geral' then
    v_projeto := null;
  elsif v_interesse = 'especifico' then
    if v_projeto is null or not exists (select 1 from public.projects where id = v_projeto) then
      raise exception 'Escolha o empreendimento de interesse.' using errcode = '22023';
    end if;
  else
    raise exception 'Informe o interesse do cliente.' using errcode = '22023';
  end if;

  if nullif(p_dados ->> 'idade', '') is not null then
    begin
      v_idade := (p_dados ->> 'idade')::int;
    exception when others then
      raise exception 'Idade inválida.' using errcode = '22023';
    end;
    if v_idade < 0 or v_idade > 120 then
      raise exception 'Idade inválida.' using errcode = '22023';
    end if;
  end if;

  insert into public.comercial_propostas (project_id, cliente, corretor, etapa, enviada_em, visita, visita_link_id, responsavel_id)
  values (
    v_projeto,
    v_cliente,
    left(btrim(coalesce(p_dados ->> 'corretor', '')), 200),
    'visita',
    v_data,
    jsonb_build_object(
      'local',       v_local,
      'hora',        v_hora,
      'interesse',   v_interesse,
      'telefone',    v_telefone,
      'email',       v_email,
      'profissao',   left(btrim(coalesce(p_dados ->> 'profissao', '')), 200),
      'ondeMora',    left(btrim(coalesce(p_dados ->> 'ondeMora', '')), 200),
      'idade',       v_idade,
      'estadoCivil', left(btrim(coalesce(p_dados ->> 'estadoCivil', '')), 60),
      'observacao',  left(btrim(coalesce(p_dados ->> 'observacao', '')), 4000)
    ),
    v_link.id,
    null
  )
  returning id, numero into v_id, v_numero;

  insert into public.comercial_propostas_mensagens (proposta_id, texto, tipo)
  values (v_id, format('visita cadastrada pelo link "%s"', v_link.nome), 'evento');

  return v_numero;
end;
$$;
