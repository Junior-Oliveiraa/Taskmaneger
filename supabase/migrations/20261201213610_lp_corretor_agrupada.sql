-- =============================================================================
-- Tabela Corretor agrupada
-- -----------------------------------------------------------------------------
-- Uma LP que não tem unidades próprias: ela junta, numa tabela só, as unidades
-- de outros empreendimentos escolhidos no painel (ex.: a LP "Uchôa" reunindo
-- Alicante, Martin Sehner, Santé Nord, Vivenda do Bosque e Green Park).
--
-- Diferente de "terceiros" (projects.terceiros), em que as unidades de vários
-- imóveis são digitadas dentro de UM empreendimento: aqui cada empreendimento
-- segue com a própria tabela, as próprias versões e a própria configuração de
-- LP. É isso que mantém o dashboard comercial separando um do outro e evita
-- digitar o mesmo preço em dois lugares.
--
-- O que cada membro leva para a página agrupada vem da LP DELE (colunas
-- visíveis, RI, imagens, ficha técnica, book, plantas, link de reserva), lido
-- pela mesma lp_corretor_payload — então a fronteira de segurança é a mesma:
-- coluna oculta no membro não sai do banco pela página agrupada.
--
-- Versão servida de cada membro: a PRINCIPAL. Na página pública vale o snapshot
-- publicado dela (membro sem publicação fica de fora); na validação, a tabela
-- ao vivo. O link e o "publicada" que valem são os da LP agrupada; a LP própria
-- do membro pode continuar despublicada.
-- =============================================================================

alter table public.sienge_lp_corretor
  add column if not exists agrupada boolean not null default false,
  add column if not exists agrupa_projetos jsonb not null default '[]'::jsonb;

comment on column public.sienge_lp_corretor.agrupada is
  'LP agrupada: não serve unidades próprias, reúne as dos empreendimentos em agrupa_projetos.';
comment on column public.sienge_lp_corretor.agrupa_projetos is
  'Ids (projects.id) dos empreendimentos reunidos por uma LP agrupada, na ordem escolhida no painel.';

-- ─── Montagem ────────────────────────────────────────────────────────────────

create or replace function public.lp_corretor_payload_agrupada(
  lp public.sienge_lp_corretor,
  p_ao_vivo boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_membros jsonb := '[]'::jsonb;
  v_id      text;
  m_lp      public.sienge_lp_corretor%rowtype;
  m_versao  public.sienge_tabela_vendas_versoes%rowtype;
begin
  for v_id in
    select t.v
      from jsonb_array_elements_text(coalesce(lp.agrupa_projetos, '[]'::jsonb)) with ordinality as t(v, ord)
     order by t.ord
  loop
    -- A própria LP nunca entra nela mesma.
    continue when v_id = lp.project_id;
    continue when not exists (select 1 from public.projects p where p.id = v_id);

    select * into m_lp from public.sienge_lp_corretor where project_id = v_id;
    if found then
      -- Agrupada dentro de agrupada não tem unidades para servir.
      continue when m_lp.agrupada;
    else
      -- Membro sem configuração de LP: entra só com unidade, valor e situação.
      -- Nenhuma coluna extra sai do banco, porque nenhuma foi liberada.
      m_lp := null;
      m_lp.project_id       := v_id;
      m_lp.slug             := v_id;
      m_lp.publicada        := false;
      m_lp.imagens          := '[]'::jsonb;
      m_lp.plantas          := '[]'::jsonb;
      m_lp.ficha_tecnica    := '[]'::jsonb;
      m_lp.imoveis          := '[]'::jsonb;
      m_lp.colunas_visiveis := '[]'::jsonb;
      m_lp.colunas_linha    := '[]'::jsonb;
      m_lp.ri_registrado    := true;
      m_lp.agrupada         := false;
      m_lp.agrupa_projetos  := '[]'::jsonb;
    end if;

    select * into m_versao
      from public.sienge_tabela_vendas_versoes v
     where v.project_id = v_id
       and v.principal
       and (p_ao_vivo or v.tabela_publicada is not null)
     limit 1;
    continue when not found;

    v_membros := v_membros || jsonb_build_array(public.lp_corretor_payload(m_lp, m_versao, p_ao_vivo));
  end loop;

  return jsonb_build_object(
    'agrupada', true,
    'config', jsonb_build_object(
      'projectId',             lp.project_id,
      'slug',                  lp.slug,
      'titulo',                lp.titulo,
      'subtitulo',             lp.subtitulo,
      'descricao',             lp.descricao,
      'logoEmpreendimentoUrl', lp.logo_empreendimento_url,
      'bannerUrl',             lp.banner_url,
      'imagens',               '[]'::jsonb,
      'plantas',               '[]'::jsonb,
      'fichaTecnica',          '[]'::jsonb,
      'imoveis',               '[]'::jsonb,
      'bookUrl',               null,
      'observacoes',           lp.observacoes,
      'cvcrmUrlTemplate',      null,
      'colunasLinha',          '[]'::jsonb,
      'colunaTipologia',       null,
      'atualizadoEm',          case
                                 when p_ao_vivo then now()
                                 else coalesce((
                                   select max((m -> 'config' ->> 'atualizadoEm')::timestamptz)
                                     from jsonb_array_elements(v_membros) as m
                                 ), lp.updated_at)
                               end
    ),
    'validacao', p_ao_vivo,
    'versoes',   '[]'::jsonb,
    'versaoId',  null,
    'projeto', (
      select jsonb_build_object(
               'id', p.id,
               'nome', p.name,
               'coverImage', p.cover_image,
               'terceiros', false
             )
        from public.projects p where p.id = lp.project_id
    ),
    'colunas',  '[]'::jsonb,
    'regras',   '[]'::jsonb,
    'unidades', '[]'::jsonb,
    'membros',  v_membros
  );
end;
$$;

-- Como lp_corretor_payload: recebe a linha da LP como argumento, então quem
-- pudesse chamá-la escolheria qual LP ler. Só as duas RPCs abaixo a usam.
revoke execute on function public.lp_corretor_payload_agrupada(public.sienge_lp_corretor, boolean)
  from public, anon, authenticated;

-- ─── Leituras: a agrupada desvia antes de procurar versão ────────────────────
-- A LP agrupada não tem versão própria com unidades; sem o desvio a busca de
-- versão abaixo responderia "indisponível".

create or replace function public.get_lp_corretor(p_slug text, p_versao_id uuid default null)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  lp       public.sienge_lp_corretor%rowtype;
  v_versao public.sienge_tabela_vendas_versoes%rowtype;
begin
  select * into lp from public.sienge_lp_corretor where slug = p_slug and publicada;
  if not found then
    return null;
  end if;

  if lp.agrupada then
    return public.lp_corretor_payload_agrupada(lp, false);
  end if;

  select * into v_versao
    from public.sienge_tabela_vendas_versoes
   where project_id = lp.project_id
     and lp_visivel
     and tabela_publicada is not null
     and id = p_versao_id;

  if not found then
    select * into v_versao
      from public.sienge_tabela_vendas_versoes
     where project_id = lp.project_id
       and lp_visivel
       and tabela_publicada is not null
     order by sort_order, created_at
     limit 1;
  end if;

  if not found then
    return null;
  end if;

  return public.lp_corretor_payload(lp, v_versao, false);
end;
$function$;

create or replace function public.get_lp_corretor_validacao(p_token text, p_versao_id uuid default null)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  lp       public.sienge_lp_corretor%rowtype;
  v_versao public.sienge_tabela_vendas_versoes%rowtype;
begin
  if p_token is null or length(p_token) < 16 then
    return null;
  end if;

  select * into lp
    from public.sienge_lp_corretor
   where validacao_token = p_token and validacao_habilitada;
  if not found then
    return null;
  end if;

  if lp.agrupada then
    return public.lp_corretor_payload_agrupada(lp, true);
  end if;

  select * into v_versao
    from public.sienge_tabela_vendas_versoes
   where project_id = lp.project_id and id = p_versao_id;

  if not found then
    select * into v_versao
      from public.sienge_tabela_vendas_versoes
     where project_id = lp.project_id
     order by principal desc, sort_order, created_at
     limit 1;
  end if;

  if not found then
    return null;
  end if;

  return public.lp_corretor_payload(lp, v_versao, true);
end;
$function$;

revoke all on function public.get_lp_corretor(text, uuid) from public;
grant execute on function public.get_lp_corretor(text, uuid) to anon, authenticated;
revoke all on function public.get_lp_corretor_validacao(text, uuid) from public;
grant execute on function public.get_lp_corretor_validacao(text, uuid) to anon, authenticated;
