-- Gamificação, etapa 5 — LP pública, administração da LP e foto do corretor.
-- Desenho e decisões em docs/gamificacao-etapa5.md.
--
-- • Conteúdo da LP num documento só (gam_lp), com rascunho (o Orbit edita) e
--   publicado (a LP mostra). Publicar copia o rascunho.
-- • gam_lp_publica: leitura sem login do conteúdo publicado, das campanhas
--   ativas ou agendadas (nome, capa, resumo, datas), dos prêmios da loja (com
--   valor estimado só nos marcados) e dos pontos por etapa.
-- • Foto do corretor em bucket privado (gam-fotos), uma pasta por
--   participante. Os outros corretores só leem a foto de quem autorizou; a
--   tela usa links temporários.
-- • gam_ranking e gam_campanha_classificacao passam a devolver a foto.
--
-- Reverter: drop de gam_lp e das funções gam_lp_publica, gam_lp_publicar,
-- gam_foto_liberada e gam_atualizar_perfil; políticas gam_fotos_* e bucket
-- gam-fotos; recriar gam_ranking e gam_campanha_classificacao sem a coluna foto
-- (migrações 20261128170000 e 20261128180000).

-- ── 1. Conteúdo da LP ────────────────────────────────────────────────────────

create table if not exists public.gam_lp (
  id              text primary key default 'default' check (id = 'default'),
  rascunho        jsonb not null,
  publicado       jsonb,
  publicado_em    timestamptz,
  publicado_por   uuid,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid
);

-- Conteúdo inicial: chamadas da especificação; produtos com banner e resumo da
-- LP da Tabela de Vendas e link do site da Uchôa. Tudo editável.
insert into public.gam_lp (id, rascunho, publicado, publicado_em)
select 'default', c, c, now()
  from (
    select jsonb_build_object(
      'blocos', jsonb_build_array(
        jsonb_build_object('id', 'abertura',  'visivel', true),
        jsonb_build_object('id', 'vantagens', 'visivel', true),
        jsonb_build_object('id', 'produtos',  'visivel', true),
        jsonb_build_object('id', 'campanhas', 'visivel', true),
        jsonb_build_object('id', 'cadastro',  'visivel', true)),
      'abertura', jsonb_build_object(
        'titulo', 'Seja corretor Uchôa e transforme seu trabalho em prêmios',
        'texto', 'Cada visita, proposta e venda vira pontos para trocar por prêmios e disputar campanhas.',
        'botao_participar', 'Quero participar',
        'botao_entrar', 'Entrar',
        'slides', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', 's-' || l.project_id, 'imagem', l.banner_url, 'titulo', p.name,
                   'texto', coalesce(l.subtitulo, ''), 'botao', '', 'link', '',
                   'visivel', true, 'inicio', null, 'fim', null) order by p.name)
            from public.sienge_lp_corretor l join public.projects p on p.id = l.project_id
           where l.project_id in ('p1', 'p2', 'p3') and l.banner_url is not null), '[]'::jsonb)),
      'vantagens', jsonb_build_object(
        'titulo', 'Estrutura e proximidade para você vender mais',
        'texto', '',
        'itens', jsonb_build_array(
          jsonb_build_object('id', 'v1', 'titulo', 'Encontros e eventos exclusivos', 'texto', 'Lançamentos, treinamentos e momentos só para corretores parceiros.', 'imagem', null, 'visivel', true),
          jsonb_build_object('id', 'v2', 'titulo', 'Estrutura de atendimento', 'texto', 'Equipe pronta para apoiar você do primeiro contato à assinatura.', 'imagem', null, 'visivel', true),
          jsonb_build_object('id', 'v3', 'titulo', 'Sala imersiva', 'texto', 'Apresente os empreendimentos com uma experiência que encanta o cliente.', 'imagem', null, 'visivel', true),
          jsonb_build_object('id', 'v4', 'titulo', 'Relacionamento próximo com a diretoria', 'texto', 'Acesso direto a quem decide, para fechar negócios com agilidade.', 'imagem', null, 'visivel', true))),
      'produtos', jsonb_build_object(
        'titulo', 'Um produto para cada tipo de cliente',
        'texto', 'Opções no Minha Casa, Minha Vida, médio e alto padrão.',
        'itens', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', 'p-' || l.project_id, 'nome', p.name, 'resumo', coalesce(l.subtitulo, ''),
                   'foto', l.banner_url, 'botao', 'Conhecer', 'link', 'https://www.uchoaempreendimentos.com.br',
                   'visivel', true) order by p.name)
            from public.sienge_lp_corretor l join public.projects p on p.id = l.project_id
           where l.project_id in ('p1', 'p2', 'p3')), '[]'::jsonb)),
      'campanhas', jsonb_build_object(
        'titulo', 'Visite, proponha, venda e ganhe',
        'texto', 'Você pontua quando um card seu avança no kanban da Uchôa. Os pontos valem prêmios na loja e posição nas campanhas.',
        'titulo_premios', 'Prêmios da loja'),
      'cadastro', jsonb_build_object(
        'titulo', 'Faça parte das nossas campanhas',
        'texto', 'Já é corretor cadastrado na Uchôa? Crie sua senha com o seu CPF e comece a pontuar.',
        'botao', 'Criar minha senha',
        'regulamento', '',
        'faq', jsonb_build_array(
          jsonb_build_object('id', 'f1', 'pergunta', 'Quem pode participar?', 'resposta', 'Corretores cadastrados na Uchôa no CV, com CPF.', 'visivel', true),
          jsonb_build_object('id', 'f2', 'pergunta', 'Como ganho pontos?', 'resposta', 'Visitas cadastradas, propostas em análise e vendas dos seus clientes geram pontos automaticamente.', 'visivel', true),
          jsonb_build_object('id', 'f3', 'pergunta', 'Resgatar prêmios muda minha posição no ranking?', 'resposta', 'Não. O resgate usa os pontos de troca; os de ranking continuam.', 'visivel', true))),
      'contato', jsonb_build_object(
        'whatsapp', '5582981096793',
        'texto_sem_cadastro', 'Ainda não está cadastrado no CV? Fale com a Uchôa para fazer o cadastro e participar.',
        'texto_suporte', 'Esqueceu a senha? Fale com o suporte da Uchôa para recuperar o acesso.'),
      'area', jsonb_build_object(
        'boas_vindas', 'Acompanhe seus pontos, campanhas e prêmios.',
        'texto_loja', 'Troque seus pontos por prêmios. Sua posição no ranking não muda.',
        'texto_rankings', 'Sua posição nos rankings do programa.')
    ) as c
  ) x
on conflict (id) do nothing;

drop trigger if exists gam_carimbar on public.gam_lp;
create trigger gam_carimbar before update on public.gam_lp
  for each row execute function public.gam_carimbar();
drop trigger if exists gam_auditar on public.gam_lp;
create trigger gam_auditar after update on public.gam_lp
  for each row when (old.publicado is distinct from new.publicado) execute function public.gam_auditar();

alter table public.gam_lp enable row level security;
revoke all on public.gam_lp from anon, authenticated;
grant select, update on public.gam_lp to authenticated;
drop policy if exists equipe_ler on public.gam_lp;
create policy equipe_ler on public.gam_lp for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));
drop policy if exists equipe_alterar on public.gam_lp;
create policy equipe_alterar on public.gam_lp for update to authenticated
  using ((select public.pode('gamificacao', 'editar')))
  with check ((select public.pode('gamificacao', 'editar')));

create or replace function public.gam_lp_publicar()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão para publicar a LP.' using errcode = '42501';
  end if;
  update public.gam_lp
     set publicado = rascunho, publicado_em = now(), publicado_por = auth.uid()
   where id = 'default';
end;
$$;

revoke execute on function public.gam_lp_publicar() from public, anon;
grant execute on function public.gam_lp_publicar() to authenticated;

-- Tudo o que a página pública precisa, sem login. Nada de valores ocultos,
-- regras detalhadas, classificação ou nomes de corretores.
create or replace function public.gam_lp_publica()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'conteudo', (select publicado from public.gam_lp where id = 'default'),
    'campanhas', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'capa_url', c.capa_url,
               'inicio', c.inicio, 'fim', c.fim) order by c.inicio), '[]'::jsonb)
        from public.gam_campanhas c
       where public.fase_campanha(c) in ('agendada', 'ativa')),
    'premios', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'nome', p.nome, 'descricao', p.descricao, 'foto_url', p.foto_url, 'pontos', p.pontos,
               'valor_estimado', case when p.mostrar_valor_lp then p.valor_reais end) order by p.ordem, p.pontos), '[]'::jsonb)
        from public.gam_premios p
       where p.ativo and p.forma in ('troca', 'ambos') and p.pontos is not null),
    'etapas', (
      select coalesce(jsonb_agg(jsonb_build_object('etapa', e.etapa, 'pontos', e.pontos)
               order by array_position(array['visita', 'em_analise', 'venda'], e.etapa)), '[]'::jsonb)
        from public.gam_etapas_pontuacao e
       where e.ativa and e.pontos > 0)
  );
$$;

revoke execute on function public.gam_lp_publica() from public;
grant execute on function public.gam_lp_publica() to anon, authenticated;

-- ── 2. Foto do corretor ──────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gam-fotos', 'gam-fotos', false, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

-- A foto da pasta pode ser vista por quem está logado? (própria, equipe com o
-- módulo ou participante que autorizou a foto no ranking, para outro
-- participante ativo).
create or replace function public.gam_foto_liberada(p_pasta text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_pasta = public.gam_meu_participante()::text
      or public.pode('gamificacao', 'ver')
      or (public.gam_meu_participante() is not null
          and exists (select 1 from public.gam_participantes p
                       where p.id::text = p_pasta and p.autoriza_foto_ranking and p.situacao <> 'bloqueado'));
$$;

revoke execute on function public.gam_foto_liberada(text) from public, anon;
grant execute on function public.gam_foto_liberada(text) to authenticated;

drop policy if exists gam_fotos_ler on storage.objects;
create policy gam_fotos_ler on storage.objects for select to authenticated
  using (bucket_id = 'gam-fotos' and public.gam_foto_liberada((storage.foldername(name))[1]));
drop policy if exists gam_fotos_inserir on storage.objects;
create policy gam_fotos_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'gam-fotos' and (storage.foldername(name))[1] = (select public.gam_meu_participante())::text);
drop policy if exists gam_fotos_alterar on storage.objects;
create policy gam_fotos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'gam-fotos' and (storage.foldername(name))[1] = (select public.gam_meu_participante())::text);
drop policy if exists gam_fotos_apagar on storage.objects;
create policy gam_fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'gam-fotos' and (storage.foldername(name))[1] = (select public.gam_meu_participante())::text);

-- O corretor troca a foto e as autorizações do ranking (LGPD).
create or replace function public.gam_atualizar_perfil(p_autoriza_nome boolean, p_autoriza_foto boolean, p_foto_path text default null, p_remover_foto boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_part uuid := public.gam_meu_participante();
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  if p_foto_path is not null and p_foto_path not like v_part::text || '/%' then
    raise exception 'Foto inválida.' using errcode = '22023';
  end if;
  update public.gam_participantes
     set autoriza_nome_ranking = coalesce(p_autoriza_nome, autoriza_nome_ranking),
         autoriza_foto_ranking = coalesce(p_autoriza_foto, autoriza_foto_ranking),
         foto_path = case when p_remover_foto then null else coalesce(p_foto_path, foto_path) end
   where id = v_part;
end;
$$;

revoke execute on function public.gam_atualizar_perfil(boolean, boolean, text, boolean) from public, anon;
grant execute on function public.gam_atualizar_perfil(boolean, boolean, text, boolean) to authenticated;

-- ── 3. Rankings e classificação com foto ─────────────────────────────────────

drop function if exists public.gam_ranking(uuid);
create function public.gam_ranking(p_ranking uuid)
returns table (posicao integer, participante_id uuid, nome text, imobiliaria text,
               pontos bigint, vendas bigint, propostas bigint, eu boolean, foto text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rk       public.gam_rankings;
  v_part   uuid;
  v_equipe boolean := public.pode('gamificacao', 'ver');
  v_nivel  text := 'completo';
  v_imob   uuid;
begin
  select * into rk from public.gam_rankings where id = p_ranking;
  if not found then
    raise exception 'Ranking não encontrado.' using errcode = 'P0002';
  end if;

  if not v_equipe then
    v_part := public.gam_meu_participante();
    if v_part is null then
      raise exception 'Acesso não permitido.' using errcode = '42501';
    end if;
    if not rk.publicado or rk.inicio > public.gam_hoje() then
      raise exception 'Ranking não disponível.' using errcode = '42501';
    end if;
    select v.nivel into v_nivel from public.gam_visibilidade v
     where v.tipo = rk.tipo and v.perfil = public.gam_perfil_participante(v_part);
    if coalesce(v_nivel, 'nenhum') = 'nenhum' then
      raise exception 'Este ranking não está disponível para o seu perfil.' using errcode = '42501';
    end if;
    select vv.imobiliaria_id into v_imob from public.gam_vinculos vv where vv.participante_id = v_part and vv.fim is null;
  end if;

  if rk.tipo = 'imobiliarias' then
    return query
      select c.posicao, null::uuid, i.nome, null::text, c.pontos, c.vendas, c.propostas,
             (v_imob is not null and c.imobiliaria_id = v_imob), null::text
        from public.gam_ranking_calcular(p_ranking) c
        join public.gam_imobiliarias i on i.id = c.imobiliaria_id
       where v_nivel = 'completo' or c.posicao <= 10 or c.imobiliaria_id = v_imob
       order by c.posicao;
  else
    return query
      select c.posicao,
             case when v_equipe then c.participante_id end,
             case when v_equipe or p.autoriza_nome_ranking or p.id = v_part then p.nome
                  else public.gam_iniciais(p.nome) end,
             (select i.nome from public.gam_vinculos v
                join public.gam_imobiliarias i on i.id = v.imobiliaria_id
               where v.participante_id = p.id and v.fim is null),
             c.pontos, c.vendas, c.propostas,
             coalesce(p.id = v_part, false),
             case when v_equipe or p.autoriza_foto_ranking or p.id = v_part then p.foto_path end
        from public.gam_ranking_calcular(p_ranking) c
        join public.gam_participantes p on p.id = c.participante_id
       where v_nivel = 'completo' or c.posicao <= 10 or p.id = v_part
       order by c.posicao;
  end if;
end;
$$;

revoke execute on function public.gam_ranking(uuid) from public, anon;
grant execute on function public.gam_ranking(uuid) to authenticated;

drop function if exists public.gam_campanha_classificacao(uuid, text);
create function public.gam_campanha_classificacao(p_campanha uuid, p_tipo text)
returns table (posicao integer, participante_id uuid, nome text, imobiliaria text,
               pontos bigint, vendas bigint, propostas bigint, eu boolean, foto text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c        public.gam_campanhas;
  v_part   uuid;
  v_equipe boolean := public.pode('gamificacao', 'ver');
  v_nivel  text := 'completo';
  v_imob   uuid;
begin
  select * into c from public.gam_campanhas where id = p_campanha;
  if not found then raise exception 'Campanha não encontrada.' using errcode = 'P0002'; end if;

  if not v_equipe then
    v_part := public.gam_meu_participante();
    if v_part is null or public.fase_campanha(c) in ('rascunho', 'agendada') then
      raise exception 'Classificação não disponível.' using errcode = '42501';
    end if;
    select v.nivel into v_nivel from public.gam_visibilidade v
     where v.tipo = p_tipo and v.perfil = public.gam_perfil_participante(v_part);
    if coalesce(v_nivel, 'nenhum') = 'nenhum' then
      raise exception 'Esta classificação não está disponível para o seu perfil.' using errcode = '42501';
    end if;
    select vv.imobiliaria_id into v_imob from public.gam_vinculos vv where vv.participante_id = v_part and vv.fim is null;
  end if;

  if p_tipo = 'imobiliarias' then
    return query
      select k.posicao, null::uuid, i.nome, null::text, k.pontos, k.vendas, k.propostas,
             (v_imob is not null and k.imobiliaria_id = v_imob), null::text
        from public.gam_campanha_classificar(p_campanha, p_tipo) k
        join public.gam_imobiliarias i on i.id = k.imobiliaria_id
       where v_nivel = 'completo' or k.posicao <= 10 or k.imobiliaria_id = v_imob
       order by k.posicao;
  else
    return query
      select k.posicao,
             case when v_equipe then k.participante_id end,
             case when v_equipe or p.autoriza_nome_ranking or p.id = v_part then p.nome
                  else public.gam_iniciais(p.nome) end,
             (select i.nome from public.gam_vinculos v
                join public.gam_imobiliarias i on i.id = v.imobiliaria_id
               where v.participante_id = p.id and v.fim is null),
             k.pontos, k.vendas, k.propostas,
             coalesce(p.id = v_part, false),
             case when v_equipe or p.autoriza_foto_ranking or p.id = v_part then p.foto_path end
        from public.gam_campanha_classificar(p_campanha, p_tipo) k
        join public.gam_participantes p on p.id = k.participante_id
       where v_nivel = 'completo' or k.posicao <= 10 or p.id = v_part
       order by k.posicao;
  end if;
end;
$$;

revoke execute on function public.gam_campanha_classificacao(uuid, text) from public, anon;
grant execute on function public.gam_campanha_classificacao(uuid, text) to authenticated;
