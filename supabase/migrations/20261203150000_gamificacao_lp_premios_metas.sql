-- =============================================================================
-- Gamificação — LP pública mostra prêmios do ranking e bônus por meta
-- -----------------------------------------------------------------------------
-- Até aqui, cada campanha no ar (agendada ou ativa) levava à LP só os pontos
-- por etapa de cada empreendimento. Agora leva também:
--   classificacoes: o público (autônomos, corretores, imobiliárias);
--   bonus_teto:     o limite de bônus por participante (null = sem limite);
--   metas:          etapa, quantidade, janela e bônus de cada meta;
--   premios:        prêmio de cada posição do ranking, por público (nome e foto
--                   do catálogo, ou a quantidade de pontos quando o prêmio é
--                   em pontos; nome fica null e a página escreve "N pontos").
-- Só entram prêmios de públicos que a campanha tem, como na área do corretor.
-- O resto da função não muda.
--
-- Reverter: recriar gam_lp_publica como estava antes desta migration (sem as
-- chaves classificacoes, bonus_teto, metas e premios dentro de cada campanha).
-- =============================================================================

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
               'classificacoes', to_jsonb(c.classificacoes),
               'bonus_teto', c.bonus_teto,
               'pontos', (select coalesce(jsonb_agg(jsonb_build_object('empreendimento', coalesce(x.emp_nome, 'Empreendimento'),
                            'visita', x.visita, 'proposta', x.proposta, 'venda', x.venda) order by x.emp_nome), '[]'::jsonb)
                            from pts x where x.campanha_id = c.id and (x.visita > 0 or x.proposta > 0 or x.venda > 0)),
               'metas', (select coalesce(jsonb_agg(jsonb_build_object(
                            'etapa', m.etapa, 'quantidade', m.quantidade, 'janela', m.janela, 'bonus', m.bonus)
                            order by array_position(array['visita', 'em_analise', 'venda'], m.etapa),
                                     array_position(array['semana', 'mes', 'campanha'], m.janela), m.quantidade), '[]'::jsonb)
                            from public.gam_campanha_metas m where m.campanha_id = c.id),
               'premios', (select coalesce(jsonb_agg(jsonb_build_object(
                            'tipo', cp.tipo, 'posicao', cp.posicao, 'nome', g.nome, 'foto_url', g.foto_url, 'pontos', cp.pontos)
                            order by array_position(array['autonomos', 'corretores', 'imobiliarias'], cp.tipo), cp.posicao), '[]'::jsonb)
                            from public.gam_campanha_premios cp left join public.gam_premios g on g.id = cp.premio_id
                           where cp.campanha_id = c.id and cp.tipo = any(c.classificacoes))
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
