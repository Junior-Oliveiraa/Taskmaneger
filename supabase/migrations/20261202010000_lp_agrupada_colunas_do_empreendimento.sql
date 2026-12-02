-- =============================================================================
-- Tabela Corretor agrupada: colunas seguem a LP de cada empreendimento
-- -----------------------------------------------------------------------------
-- Pedido de 01/12/2026: o que cada empreendimento marca na própria Tabela
-- Corretor (Oculta / Linha / Detalhe) vale também na página agrupada. A
-- agrupada deixa de liberar colunas por conta própria (os 'rotulo:<nome>' de
-- 20261201215041): de cada membro sai só o que a LP dele libera, mais a coluna
-- de área, que a agrupada sempre mostra. Quais vão na linha é decidido no
-- navegador pelo colunasLinha de cada membro (src/lib/lpCorretorAgrupada.ts).
-- =============================================================================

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
  v_extras  jsonb;
  m_lp      public.sienge_lp_corretor%rowtype;
  m_versao  public.sienge_tabela_vendas_versoes%rowtype;
begin
  for v_id in
    select t.v
      from jsonb_array_elements_text(coalesce(lp.agrupa_projetos, '[]'::jsonb)) with ordinality as t(v, ord)
     order by t.ord
  loop
    continue when v_id = lp.project_id;
    continue when not exists (select 1 from public.projects p where p.id = v_id);

    select * into m_lp from public.sienge_lp_corretor where project_id = v_id;
    if found then
      continue when m_lp.agrupada;
    else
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

    -- Do membro sai o que a LP dele libera, mais a coluna de área (a agrupada
    -- sempre mostra a área).
    select coalesce(jsonb_agg(distinct c.key), '[]'::jsonb)
      into v_extras
      from public.sienge_tabela_vendas_colunas c
     where c.versao_id = m_versao.id
       and public.lp_eh_coluna_area(c.tipo, c.label, c.key);

    m_lp.colunas_visiveis := coalesce(m_lp.colunas_visiveis, '[]'::jsonb) || v_extras;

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
      -- As colunas da linha vêm do colunasLinha de cada membro.
      'colunasVisiveis',       '[]'::jsonb,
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

revoke execute on function public.lp_corretor_payload_agrupada(public.sienge_lp_corretor, boolean)
  from public, anon, authenticated;


-- As escolhas antigas da agrupada não valem mais.
update public.sienge_lp_corretor
   set colunas_visiveis = '[]'::jsonb, colunas_linha = '[]'::jsonb, updated_at = now()
 where agrupada and (colunas_visiveis <> '[]'::jsonb or colunas_linha <> '[]'::jsonb);
