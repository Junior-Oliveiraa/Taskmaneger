-- =============================================================================
-- Tabela Corretor agrupada: colunas unificadas por nome
-- -----------------------------------------------------------------------------
-- As colunas continuam sendo criadas em cada empreendimento. Na agrupada, as que
-- têm o mesmo nome (sem diferença de maiúscula, acento ou espaço sobrando)
-- viram uma coluna só — "Vagas" do Alicante e "vagas" do Santé Nord são a mesma
-- — e quem não tem a coluna mostra "—".
--
-- Quais colunas unificadas a página agrupada mostra é decidido no painel DELA:
-- sienge_lp_corretor.colunas_visiveis / colunas_linha da agrupada guardam
-- 'rotulo:<nome normalizado>'. Ao montar cada membro, a função libera as
-- colunas dele cujo nome bate com essa lista, mais a coluna de área — é a
-- agrupada que decide o que sai do banco pela página dela, do mesmo jeito que
-- cada LP decide pela sua.
--
-- lp_norm_rotulo e normalizarRotulo (src/lib/tabelaAgrupada.ts) precisam
-- produzir o mesmo texto: a chave é comparada dos dois lados.
-- =============================================================================

create or replace function public.lp_norm_rotulo(p text)
returns text
language sql
immutable
as $$
  select lower(regexp_replace(trim(translate(coalesce(p, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')), '\s+', ' ', 'g'));
$$;

-- Coluna de área de um empreendimento: a do tipo 'area'; senão a numérica cujo
-- nome diz área (Green Park e Vivenda guardam o "m²" como número comum).
-- Espelha colunaAreaDoMembro em src/lib/tabelaAgrupada.ts.
create or replace function public.lp_eh_coluna_area(p_tipo text, p_label text, p_key text)
returns boolean
language sql
immutable
as $$
  select p_tipo = 'area'
      or (p_tipo = 'numero' and (coalesce(p_label, '') || ' ' || coalesce(p_key, '')) ~* '(área|area|metragem|m²|m2)');
$$;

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
  v_rotulos text[];
  v_extras  jsonb;
  m_lp      public.sienge_lp_corretor%rowtype;
  m_versao  public.sienge_tabela_vendas_versoes%rowtype;
begin
  -- Nomes normalizados das colunas unificadas escolhidas no painel da agrupada.
  select coalesce(array_agg(substring(v from 8)), '{}')
    into v_rotulos
    from jsonb_array_elements_text(coalesce(lp.colunas_visiveis, '[]'::jsonb)) as t(v)
   where v like 'rotulo:%';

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

    -- Colunas do membro liberadas pela agrupada: a de área e as de nome
    -- escolhido no painel dela. Somam-se às que a LP do próprio membro já
    -- libera, que continuam aparecendo ao abrir a linha.
    select coalesce(jsonb_agg(distinct c.key), '[]'::jsonb)
      into v_extras
      from public.sienge_tabela_vendas_colunas c
     where c.versao_id = m_versao.id
       and (public.lp_eh_coluna_area(c.tipo, c.label, c.key)
            or public.lp_norm_rotulo(c.label) = any(v_rotulos));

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
      -- 'rotulo:<nome>' das colunas unificadas: visíveis (linha ou detalhe) e
      -- as que vão na linha da tabela.
      'colunasVisiveis',       coalesce(lp.colunas_visiveis, '[]'::jsonb),
      'colunasLinha',          coalesce(lp.colunas_linha, '[]'::jsonb),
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
