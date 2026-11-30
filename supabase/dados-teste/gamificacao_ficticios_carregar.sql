-- Dados FICTÍCIOS para ver rankings, campanhas e o fluxo de apuração no Orbit.
-- Tudo usa IDs fixos com o prefixo 00000000-0000-4000-9000-… (CPF 99900000…),
-- para o script gamificacao_ficticios_reverter.sql apagar exatamente isto.
-- Não cria login (auth.users): os corretores existem só para os rankings.
--
-- O que entra:
--   2 imobiliárias fictícias, 10 corretores (4 autônomos, 3 + 3 em imobiliárias,
--   com 1 dono em cada), 1 período de pontuação (01/09/26 a 31/03/27),
--   pontos de visita/proposta/venda de 01/09 a 28/11, 3 rankings publicados
--   (set–nov), 1 campanha fictícia encerrada em 31/10 (fase Apuração, pronta
--   para publicar resultado prévio e ganhadores), 1 contestação em aberto e
--   aceites do regulamento. A campanha real "Viver bem é Viver no Gênova"
--   (ativa, autônomos, Gênova) recebe os pontos dos autônomos fictícios.

begin;

-- ── Imobiliárias e corretores ────────────────────────────────────────────────
insert into public.gam_imobiliarias (id, cv_id, nome, no_cv) values
  ('00000000-0000-4000-9000-000000000201', 'ficticio-201', 'Imobiliária Horizonte (fictícia)', false),
  ('00000000-0000-4000-9000-000000000202', 'ficticio-202', 'Imobiliária Maré Alta (fictícia)', false);

create temporary table f_corretores (n int, nome text, imob uuid, papel text, forca int, autoriza boolean) on commit drop;
insert into f_corretores values
  (1,  'Ana Beatriz Lins',    null, 'corretor', 9, true),
  (2,  'Caio Menezes',        null, 'corretor', 6, true),
  (3,  'Débora Farias',       null, 'corretor', 4, false),
  (4,  'Eduardo Pacheco',     null, 'corretor', 2, true),
  (5,  'Fernanda Rocha',      '00000000-0000-4000-9000-000000000201', 'dono',     5, true),
  (6,  'Gustavo Albuquerque', '00000000-0000-4000-9000-000000000201', 'corretor', 10, true),
  (7,  'Helena Cavalcanti',   '00000000-0000-4000-9000-000000000201', 'corretor', 7, false),
  (8,  'Igor Tenório',        '00000000-0000-4000-9000-000000000202', 'dono',     3, true),
  (9,  'Juliana Barros',      '00000000-0000-4000-9000-000000000202', 'corretor', 8, true),
  (10, 'Lucas Wanderley',     '00000000-0000-4000-9000-000000000202', 'corretor', 1, true);

insert into public.gam_participantes (id, cpf, nome, email, situacao, ativado_em, autoriza_nome_ranking, no_cv)
select ('00000000-0000-4000-9000-' || lpad((100 + n)::text, 12, '0'))::uuid,
       '999000000' || lpad(n::text, 2, '0'), nome || ' (fictício)',
       'ficticio' || n || '@parceiros.invalid', 'ativo', now() - interval '90 days', autoriza, false
  from f_corretores;

insert into public.gam_vinculos (participante_id, imobiliaria_id, papel, inicio)
select ('00000000-0000-4000-9000-' || lpad((100 + n)::text, 12, '0'))::uuid, imob, papel, date '2026-08-01'
  from f_corretores;

-- ── Período de pontuação ─────────────────────────────────────────────────────
insert into public.gam_periodos (id, nome, inicio, fim_acumulo, limite_resgate)
values ('00000000-0000-4000-9000-000000000301', 'Período fictício (teste)', date '2026-09-01', date '2027-03-31', date '2027-04-30');

-- ── Campanha fictícia encerrada (antes dos pontos, para o bônus entrar sozinho)
insert into public.gam_campanhas (id, nome, descricao, inicio, fim, classificacoes, imobiliarias, empreendimentos, contestacao_dias, regulamento)
values ('00000000-0000-4000-9000-000000000501', 'Arrancada de Setembro (fictícia)',
        'Campanha fictícia para testar apuração, resultado prévio, contestação e ganhadores.',
        date '2026-09-01', date '2026-10-31', array['autonomos', 'corretores', 'imobiliarias'], null, null, 0,
        'Regulamento fictício. Participam corretores autônomos, corretores de imobiliárias e imobiliárias com cadastro ativo. '
        || 'Pontuam visitas cadastradas, propostas em análise e vendas de qualquer empreendimento entre 01/09/2026 e 31/10/2026. '
        || 'Três vendas na campanha dão +150 pontos. Empate: mais vendas, depois mais propostas, depois quem chegou primeiro à pontuação. '
        || 'Prêmios entregues em até 30 dias após a publicação dos ganhadores.');
insert into public.gam_campanha_metas (campanha_id, etapa, quantidade, janela, bonus, saldo)
values ('00000000-0000-4000-9000-000000000501', 'venda', 3, 'campanha', 150, 'ambos');
insert into public.gam_campanha_premios (campanha_id, tipo, posicao, premio_id) values
  ('00000000-0000-4000-9000-000000000501', 'corretores',   1, 'c9b2d82e-111c-4e71-9e1e-169560e1a022'),  -- Smartphone
  ('00000000-0000-4000-9000-000000000501', 'corretores',   2, '2129ca6e-28e0-49e8-a655-d7daab631ace'),  -- Notebook
  ('00000000-0000-4000-9000-000000000501', 'autonomos',    1, 'c9b2d82e-111c-4e71-9e1e-169560e1a022'),
  ('00000000-0000-4000-9000-000000000501', 'imobiliarias', 1, '2129ca6e-28e0-49e8-a655-d7daab631ace');
update public.gam_campanhas set ativada_em = timestamptz '2026-08-31 12:00-03'
 where id = '00000000-0000-4000-9000-000000000501';

-- ── Pontos (visitas, propostas, vendas) de 01/09 a 28/11 ─────────────────────
-- Quantidade proporcional à "força" de cada corretor; datas e empreendimentos
-- espalhados de forma determinística (sem random, o resultado é repetível).
create temporary table f_eventos on commit drop as
select ('00000000-0000-4000-9000-' || lpad((100 + c.n)::text, 12, '0'))::uuid as pid,
       c.imob, e.etapa, e.pts, k,
       (timestamp '2026-09-01 09:00' + ((c.n * 37 + k * 23 + e.ordem * 11) % 89) * interval '1 day'
         + ((c.n * 7 + k * 13) % 9) * interval '1 hour') at time zone 'America/Sao_Paulo' as quando,
       (array['p1', 'p2', 'p3'])[1 + ((c.n + k + e.ordem) % 3)] as proj
  from f_corretores c
  cross join lateral (values
    ('visita', 5, 1, 4 + c.forca * 2),
    ('em_analise', 20, 2, 1 + c.forca / 2),
    ('venda', 100, 3, c.forca / 3)
  ) as e(etapa, pts, ordem, qtd)
  cross join lateral generate_series(1, e.qtd) k;

insert into public.gam_lancamentos (participante_id, imobiliaria_id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, ocorrido_em, project_id, motivo)
select pid, imob, '00000000-0000-4000-9000-000000000301', 'etapa', gen_random_uuid(), etapa, pts, pts, quando, proj, 'Dado fictício de teste'
  from f_eventos
 order by quando;

-- ── Rankings publicados (set–nov) ────────────────────────────────────────────
insert into public.gam_rankings (id, nome, tipo, inicio, fim, publicado) values
  ('00000000-0000-4000-9000-000000000401', 'Trimestre set–nov (fictício): corretores', 'corretores', date '2026-09-01', date '2026-11-30', true),
  ('00000000-0000-4000-9000-000000000402', 'Trimestre set–nov (fictício): autônomos', 'autonomos', date '2026-09-01', date '2026-11-30', true),
  ('00000000-0000-4000-9000-000000000403', 'Trimestre set–nov (fictício): imobiliárias', 'imobiliarias', date '2026-09-01', date '2026-11-30', true);

-- ── Aceites do regulamento e uma contestação em aberto ───────────────────────
insert into public.gam_campanha_aceites (campanha_id, participante_id, aceito_em)
select '00000000-0000-4000-9000-000000000501'::uuid, ('00000000-0000-4000-9000-' || lpad((100 + n)::text, 12, '0'))::uuid, timestamptz '2026-09-02 10:00-03'
  from f_corretores
union all
select '9690842b-3267-4fe4-ac6b-39ad31abdc8c'::uuid, ('00000000-0000-4000-9000-' || lpad((100 + n)::text, 12, '0'))::uuid, timestamptz '2026-10-02 10:00-03'
  from f_corretores where imob is null;

insert into public.gam_contestacoes (id, participante_id, campanha_id, mensagem, criado_em)
values ('00000000-0000-4000-9000-000000000601', '00000000-0000-4000-9000-000000000102', '00000000-0000-4000-9000-000000000501',
        'Fiz uma venda no Flow em 30/10 que não apareceu na minha pontuação da campanha. Podem conferir? (contestação fictícia)',
        timestamptz '2026-11-03 15:20-03');

-- Conferência
select 'participantes' as item, count(*) from public.gam_participantes where id::text like '00000000-0000-4000-9000-%'
union all select 'lancamentos', count(*) from public.gam_lancamentos l where l.participante_id::text like '00000000-0000-4000-9000-%'
union all select 'bonus de campanha', count(*) from public.gam_lancamentos l where l.participante_id::text like '00000000-0000-4000-9000-%' and l.origem = 'bonus';

commit;
