-- Gamificação, etapa 4a — prêmios, loja, resgates, rankings e visibilidade.
-- Desenho e decisões em docs/gamificacao-etapa4.md.
--
-- • Prêmios cadastrados no Orbit, com valor em reais só para a equipe. O
--   corretor vê prêmio, foto, pontos e estoque (função gam_loja).
-- • Resgate numa única operação: confere prazo, saldo de troca e estoque,
--   debita os pontos (períodos abertos, do mais antigo para o mais novo) e baixa
--   o estoque. Recusado, devolve pontos e estoque.
-- • Prazo de resgate = limite do período; se um resgate for recusado depois do
--   limite, o corretor ganha 7 dias a partir da recusa. Passado o prazo, um job
--   diário lança "pontos expirados".
-- • Rankings com datas próprias (podem cobrir vários períodos), calculados no
--   banco a partir do extrato; visibilidade por tipo de ranking e perfil.
--
-- Reverter: cron.unschedule('gam-expirar-pontos'); drop das funções criadas
-- aqui; drop das tabelas gam_resgates, gam_premios, gam_rankings e
-- gam_visibilidade (antes, drop da coluna gam_lancamentos.resgate_id); recriar
-- gam_lancamentos_origem_check sem 'expiracao' e apagar as constraints novas;
-- delete do bucket gam-premios e das políticas gam_premios_*.

-- ── 1. Extrato: expiração e ligação com o resgate ────────────────────────────

alter table public.gam_lancamentos drop constraint if exists gam_lancamentos_origem_check;
alter table public.gam_lancamentos add constraint gam_lancamentos_origem_check
  check (origem in ('etapa', 'bonus', 'ajuste', 'resgate', 'devolucao_resgate', 'expiracao'));

alter table public.gam_lancamentos drop constraint if exists gam_lancamentos_expiracao_check;
alter table public.gam_lancamentos add constraint gam_lancamentos_expiracao_check
  check (origem <> 'expiracao' or (pontos_ranking = 0 and pontos_troca < 0));

alter table public.gam_lancamentos drop constraint if exists gam_lancamentos_resgate_debita_check;
alter table public.gam_lancamentos add constraint gam_lancamentos_resgate_debita_check
  check (origem <> 'resgate' or pontos_troca < 0);

-- ── 2. Prêmios ───────────────────────────────────────────────────────────────

create table if not exists public.gam_premios (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null check (btrim(nome) <> ''),
  descricao         text,
  foto_url          text not null check (btrim(foto_url) <> ''),
  -- Só a equipe vê. A área do corretor nunca recebe esta coluna.
  valor_reais       numeric(12, 2) not null check (valor_reais >= 0),
  pontos            integer check (pontos is null or pontos > 0),
  forma             text not null default 'troca' check (forma in ('troca', 'campanha', 'ambos')),
  -- Nulo = sem controle de estoque.
  estoque           integer check (estoque is null or estoque >= 0),
  ativo             boolean not null default true,
  -- A LP pública (etapa 5) pode exibir um valor estimado deste prêmio.
  mostrar_valor_lp  boolean not null default false,
  ordem             integer not null default 0,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  atualizado_por    uuid,
  check (forma = 'campanha' or pontos is not null)
);

-- Catálogo de exemplo (inativo até revisão; editável e excluível).
insert into public.gam_premios (nome, descricao, foto_url, valor_reais, pontos, forma, estoque, ativo, ordem)
select v.nome, v.descricao, v.foto, v.valor, v.pontos, v.forma, null, false, v.ordem
  from (values
    ('Copo personalizado', 'Copo térmico com a marca Uchôa.',          '/gamificacao/premios/copo.svg',       40.00,  100, 'troca', 1),
    ('Mochila',            'Mochila para notebook.',                    '/gamificacao/premios/mochila.svg',   150.00,  300, 'troca', 2),
    ('Fone de ouvido',     'Fone de ouvido sem fio.',                   '/gamificacao/premios/fone.svg',      310.00,  600, 'troca', 3),
    ('Smartwatch',         'Relógio inteligente.',                      '/gamificacao/premios/smartwatch.svg',450.00,  900, 'troca', 4),
    ('Notebook',           'Notebook para o dia a dia.',                '/gamificacao/premios/notebook.svg', 3500.00, 1500, 'ambos', 5),
    ('Smartphone',         'Smartphone de última geração.',             '/gamificacao/premios/smartphone.svg',5000.00, 2000, 'ambos', 6)
  ) as v(nome, descricao, foto, valor, pontos, forma, ordem)
 where not exists (select 1 from public.gam_premios);

-- Fotos dos prêmios: leitura pública (a LP pública também mostra), envio só
-- de quem edita a Gamificação.
insert into storage.buckets (id, name, public)
values ('gam-premios', 'gam-premios', true)
on conflict (id) do update set public = true;

drop policy if exists gam_premios_inserir on storage.objects;
create policy gam_premios_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'gam-premios' and (select public.pode('gamificacao', 'editar')));
drop policy if exists gam_premios_alterar on storage.objects;
create policy gam_premios_alterar on storage.objects for update to authenticated
  using (bucket_id = 'gam-premios' and (select public.pode('gamificacao', 'editar')));
drop policy if exists gam_premios_apagar on storage.objects;
create policy gam_premios_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'gam-premios' and (select public.pode('gamificacao', 'editar')));

-- ── 3. Resgates ──────────────────────────────────────────────────────────────

create table if not exists public.gam_resgates (
  id               uuid primary key default gen_random_uuid(),
  participante_id  uuid not null references public.gam_participantes(id) on delete restrict,
  premio_id        uuid not null references public.gam_premios(id) on delete restrict,
  premio_nome      text not null,
  pontos           integer not null check (pontos > 0),
  situacao         text not null default 'pedido'
                     check (situacao in ('pedido', 'aprovado', 'entregue', 'confirmado', 'recusado')),
  motivo_recusa    text,
  pedido_em        timestamptz not null default now(),
  aprovado_em      timestamptz,
  aprovado_por     uuid,
  entregue_em      timestamptz,
  entregue_por     uuid,
  confirmado_em    timestamptz,
  recusado_em      timestamptz,
  recusado_por     uuid,
  check (situacao <> 'recusado' or coalesce(btrim(motivo_recusa), '') <> '')
);
create index if not exists gam_resgates_participante on public.gam_resgates (participante_id, pedido_em desc);
create index if not exists gam_resgates_situacao on public.gam_resgates (situacao, pedido_em desc);

alter table public.gam_lancamentos
  add column if not exists resgate_id uuid references public.gam_resgates(id) on delete restrict;
create index if not exists gam_lancamentos_resgate on public.gam_lancamentos (resgate_id) where resgate_id is not null;

alter table public.gam_lancamentos drop constraint if exists gam_lancamentos_resgate_id_check;
alter table public.gam_lancamentos add constraint gam_lancamentos_resgate_id_check
  check (origem not in ('resgate', 'devolucao_resgate') or resgate_id is not null);

-- ── 4. Rankings e visibilidade ───────────────────────────────────────────────

create table if not exists public.gam_rankings (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (btrim(nome) <> ''),
  tipo            text not null check (tipo in ('autonomos', 'corretores', 'imobiliarias')),
  inicio          date not null,
  fim             date not null,
  -- Só ranking publicado aparece na área do corretor.
  publicado       boolean not null default false,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid,
  check (fim >= inicio)
);

create table if not exists public.gam_visibilidade (
  tipo            text not null check (tipo in ('autonomos', 'corretores', 'imobiliarias')),
  perfil          text not null check (perfil in ('autonomo', 'corretor', 'gerente', 'dono')),
  nivel           text not null check (nivel in ('nenhum', 'top10', 'completo')),
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid,
  primary key (tipo, perfil)
);

insert into public.gam_visibilidade (tipo, perfil, nivel) values
  ('autonomos',    'autonomo', 'completo'),
  ('autonomos',    'corretor', 'nenhum'),
  ('autonomos',    'gerente',  'nenhum'),
  ('autonomos',    'dono',     'nenhum'),
  ('corretores',   'autonomo', 'nenhum'),
  ('corretores',   'corretor', 'top10'),
  ('corretores',   'gerente',  'completo'),
  ('corretores',   'dono',     'completo'),
  ('imobiliarias', 'autonomo', 'nenhum'),
  ('imobiliarias', 'corretor', 'completo'),
  ('imobiliarias', 'gerente',  'completo'),
  ('imobiliarias', 'dono',     'completo')
on conflict (tipo, perfil) do nothing;

-- ── 5. Carimbo, auditoria e acesso ───────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['gam_premios', 'gam_rankings', 'gam_visibilidade'] loop
    execute format('drop trigger if exists gam_carimbar on public.%I', t);
    execute format('create trigger gam_carimbar before update on public.%I for each row execute function public.gam_carimbar()', t);
  end loop;
  foreach t in array array['gam_premios', 'gam_rankings', 'gam_resgates'] loop
    execute format('drop trigger if exists gam_auditar on public.%I', t);
    execute format('create trigger gam_auditar after insert or update or delete on public.%I for each row execute function public.gam_auditar()', t);
  end loop;
end $$;

drop trigger if exists gam_auditar on public.gam_visibilidade;
create trigger gam_auditar after update on public.gam_visibilidade
  for each row execute function public.gam_auditar('tipo');

alter table public.gam_premios      enable row level security;
alter table public.gam_resgates     enable row level security;
alter table public.gam_rankings     enable row level security;
alter table public.gam_visibilidade enable row level security;

revoke all on public.gam_premios, public.gam_resgates, public.gam_rankings, public.gam_visibilidade
  from anon, authenticated;
grant select, insert, update, delete on public.gam_premios, public.gam_rankings to authenticated;
grant select, update on public.gam_visibilidade to authenticated;
-- Resgates: só leitura. Quem grava são as funções do banco.
grant select on public.gam_resgates to authenticated;

-- Só a equipe lê estas tabelas. O corretor usa as funções gam_loja,
-- gam_meus_resgates e gam_ranking, que entregam só o permitido.
do $$
declare t text;
begin
  foreach t in array array['gam_premios', 'gam_resgates', 'gam_rankings', 'gam_visibilidade'] loop
    execute format('drop policy if exists equipe_ler on public.%I', t);
    execute format('create policy equipe_ler on public.%I for select to authenticated
                      using ((select public.pode(''gamificacao'', ''ver'')))', t);
  end loop;
  foreach t in array array['gam_premios', 'gam_rankings'] loop
    execute format('drop policy if exists equipe_inserir on public.%I', t);
    execute format('create policy equipe_inserir on public.%I for insert to authenticated
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
    execute format('drop policy if exists equipe_apagar on public.%I', t);
    execute format('create policy equipe_apagar on public.%I for delete to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))', t);
  end loop;
  foreach t in array array['gam_premios', 'gam_rankings', 'gam_visibilidade'] loop
    execute format('drop policy if exists equipe_alterar on public.%I', t);
    execute format('create policy equipe_alterar on public.%I for update to authenticated
                      using ((select public.pode(''gamificacao'', ''editar'')))
                      with check ((select public.pode(''gamificacao'', ''editar'')))', t);
  end loop;
end $$;

-- ── 6. Funções auxiliares ────────────────────────────────────────────────────

create or replace function public.gam_hoje()
returns date
language sql
stable
as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Último dia para resgatar os pontos de troca de um período: o limite do
-- período ou, se houve recusa de resgate depois dele, 7 dias após a recusa.
create or replace function public.gam_prazo_resgate(p_participante uuid, p_periodo uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select greatest(
           pr.limite_resgate,
           coalesce((
             select max((l.ocorrido_em at time zone 'America/Sao_Paulo')::date) + 7
               from public.gam_lancamentos l
              where l.participante_id = p_participante
                and l.periodo_id = p_periodo
                and l.origem = 'devolucao_resgate'
                and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date > pr.limite_resgate
           ), pr.limite_resgate))
    from public.gam_periodos pr
   where pr.id = p_periodo;
$$;

revoke execute on function public.gam_prazo_resgate(uuid, uuid) from public, anon, authenticated;

-- Saldos de troca por período de um participante, com o prazo de cada um.
create or replace function public.gam_saldos_troca(p_participante uuid)
returns table (periodo_id uuid, nome text, inicio date, fim_acumulo date, prazo date, troca bigint)
language sql
stable
security definer
set search_path = public
as $$
  select pr.id, pr.nome, pr.inicio, pr.fim_acumulo,
         public.gam_prazo_resgate(p_participante, pr.id),
         coalesce((select sum(l.pontos_troca) from public.gam_lancamentos l
                    where l.participante_id = p_participante and l.periodo_id = pr.id), 0)::bigint
    from public.gam_periodos pr
   order by pr.inicio;
$$;

revoke execute on function public.gam_saldos_troca(uuid) from public, anon, authenticated;

-- "João Silva Souza" → "J. S."
create or replace function public.gam_iniciais(p_nome text)
returns text
language sql
immutable
as $$
  select case
           when array_length(p, 1) is null then ''
           when array_length(p, 1) = 1 then upper(left(p[1], 1)) || '.'
           else upper(left(p[1], 1)) || '. ' || upper(left(p[array_length(p, 1)], 1)) || '.'
         end
    from (select regexp_split_to_array(btrim(coalesce(p_nome, '')), '\s+') as p) x;
$$;

-- Perfil do participante para a visibilidade: autônomo, ou o papel no vínculo
-- aberto com a imobiliária.
create or replace function public.gam_perfil_participante(p_participante uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
           (select case when v.imobiliaria_id is null then 'autonomo' else v.papel end
              from public.gam_vinculos v
             where v.participante_id = p_participante and v.fim is null),
           'autonomo');
$$;

revoke execute on function public.gam_perfil_participante(uuid) from public, anon, authenticated;

-- ── 7. Loja e resgate (corretor) ─────────────────────────────────────────────

-- Prêmios disponíveis para troca, sem o valor em reais.
create or replace function public.gam_loja()
returns table (id uuid, nome text, descricao text, foto_url text, pontos integer, estoque integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.gam_meu_participante() is null and not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    select p.id, p.nome, p.descricao, p.foto_url, p.pontos, p.estoque
      from public.gam_premios p
     where p.ativo and p.forma in ('troca', 'ambos') and p.pontos is not null
     order by p.ordem, p.pontos, p.nome;
end;
$$;

revoke execute on function public.gam_loja() from public, anon;
grant execute on function public.gam_loja() to authenticated;

create or replace function public.gam_resgatar(p_premio uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_part     uuid := public.gam_meu_participante();
  pr         public.gam_premios;
  v_hoje     date := public.gam_hoje();
  v_total    bigint;
  v_resgate  uuid;
  v_falta    integer;
  v_tira     integer;
  v_imob     uuid;
  s          record;
begin
  if v_part is null then
    raise exception 'Seu acesso ao Programa de Parceiros não está ativo.' using errcode = '42501';
  end if;

  -- Um resgate por vez para o mesmo corretor.
  perform pg_advisory_xact_lock(hashtextextended('gam_resgate:' || v_part::text, 0));

  select * into pr from public.gam_premios where id = p_premio for update;
  if not found or not pr.ativo or pr.forma = 'campanha' or pr.pontos is null then
    raise exception 'Este prêmio não está disponível para troca.' using errcode = '22023';
  end if;
  if pr.estoque is not null and pr.estoque <= 0 then
    raise exception 'Este prêmio está sem estoque.' using errcode = '22023';
  end if;

  select coalesce(sum(t.troca), 0) into v_total
    from public.gam_saldos_troca(v_part) t
   where t.troca > 0 and t.inicio <= v_hoje and t.prazo >= v_hoje;
  if v_total < pr.pontos then
    raise exception 'Saldo de troca insuficiente: você tem % pontos e o prêmio custa %.', v_total, pr.pontos
      using errcode = '22023';
  end if;

  insert into public.gam_resgates (participante_id, premio_id, premio_nome, pontos)
  values (v_part, pr.id, pr.nome, pr.pontos)
  returning id into v_resgate;

  select imobiliaria_id into v_imob from public.gam_vinculos where participante_id = v_part and fim is null;

  -- Debita dos períodos abertos, do prazo mais próximo para o mais distante.
  v_falta := pr.pontos;
  for s in
    select t.periodo_id, t.troca
      from public.gam_saldos_troca(v_part) t
     where t.troca > 0 and t.inicio <= v_hoje and t.prazo >= v_hoje
     order by t.prazo, t.inicio
  loop
    exit when v_falta = 0;
    v_tira := least(v_falta, s.troca)::integer;
    insert into public.gam_lancamentos
      (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id)
    values
      (v_part, v_imob, s.periodo_id, 'resgate', -v_tira, pr.nome, v_resgate);
    v_falta := v_falta - v_tira;
  end loop;

  if pr.estoque is not null then
    update public.gam_premios set estoque = estoque - 1 where id = pr.id;
  end if;
  return v_resgate;
end;
$$;

revoke execute on function public.gam_resgatar(uuid) from public, anon;
grant execute on function public.gam_resgatar(uuid) to authenticated;

-- O corretor confirma que recebeu o prêmio.
create or replace function public.gam_confirmar_recebimento(p_resgate uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.gam_resgates
     set situacao = 'confirmado', confirmado_em = now()
   where id = p_resgate
     and participante_id = public.gam_meu_participante()
     and situacao = 'entregue';
  if not found then
    raise exception 'Só é possível confirmar um prêmio já entregue.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.gam_confirmar_recebimento(uuid) from public, anon;
grant execute on function public.gam_confirmar_recebimento(uuid) to authenticated;

create or replace function public.gam_meus_resgates()
returns table (id uuid, premio_nome text, foto_url text, pontos integer, situacao text,
               motivo_recusa text, pedido_em timestamptz, entregue_em timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.premio_nome, p.foto_url, r.pontos, r.situacao, r.motivo_recusa, r.pedido_em, r.entregue_em
    from public.gam_resgates r
    join public.gam_premios p on p.id = r.premio_id
   where r.participante_id = public.gam_meu_participante()
   order by r.pedido_em desc;
$$;

revoke execute on function public.gam_meus_resgates() from public, anon;
grant execute on function public.gam_meus_resgates() to authenticated;

-- ── 8. Aprovar, entregar e recusar (equipe) ──────────────────────────────────

create or replace function public.gam_resgate_atualizar(p_resgate uuid, p_acao text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r  public.gam_resgates;
  l  record;
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão para alterar resgates.' using errcode = '42501';
  end if;

  select * into r from public.gam_resgates where id = p_resgate for update;
  if not found then
    raise exception 'Resgate não encontrado.' using errcode = 'P0002';
  end if;

  if p_acao = 'aprovar' then
    if r.situacao <> 'pedido' then
      raise exception 'Só um pedido novo pode ser aprovado.' using errcode = '22023';
    end if;
    update public.gam_resgates set situacao = 'aprovado', aprovado_em = now(), aprovado_por = auth.uid() where id = r.id;

  elsif p_acao = 'entregar' then
    if r.situacao <> 'aprovado' then
      raise exception 'Aprove o resgate antes de marcar a entrega.' using errcode = '22023';
    end if;
    update public.gam_resgates set situacao = 'entregue', entregue_em = now(), entregue_por = auth.uid() where id = r.id;

  elsif p_acao = 'recusar' then
    if r.situacao not in ('pedido', 'aprovado') then
      raise exception 'Resgate já entregue ou recusado não pode ser recusado.' using errcode = '22023';
    end if;
    if coalesce(btrim(p_motivo), '') = '' then
      raise exception 'Informe o motivo da recusa.' using errcode = '22023';
    end if;
    update public.gam_resgates
       set situacao = 'recusado', motivo_recusa = btrim(p_motivo), recusado_em = now(), recusado_por = auth.uid()
     where id = r.id;
    -- Devolve os pontos para os mesmos períodos de onde saíram.
    for l in
      select periodo_id, imobiliaria_id, -pontos_troca as pontos
        from public.gam_lancamentos
       where resgate_id = r.id and origem = 'resgate'
    loop
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo, resgate_id)
      values
        (r.participante_id, l.imobiliaria_id, l.periodo_id, 'devolucao_resgate', l.pontos, btrim(p_motivo), r.id);
    end loop;
    update public.gam_premios set estoque = estoque + 1 where id = r.premio_id and estoque is not null;

  else
    raise exception 'Ação desconhecida: %', p_acao using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.gam_resgate_atualizar(uuid, text, text) from public, anon;
grant execute on function public.gam_resgate_atualizar(uuid, text, text) to authenticated;

-- ── 9. Expiração dos pontos de troca (job diário) ────────────────────────────

create or replace function public.gam_expirar_pontos()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje  date := public.gam_hoje();
  v_n     integer := 0;
  s       record;
begin
  for s in
    select l.participante_id, l.periodo_id, sum(l.pontos_troca) as troca
      from public.gam_lancamentos l
      join public.gam_periodos pr on pr.id = l.periodo_id
     where pr.limite_resgate < v_hoje
     group by l.participante_id, l.periodo_id
    having sum(l.pontos_troca) > 0
  loop
    if public.gam_prazo_resgate(s.participante_id, s.periodo_id) < v_hoje then
      insert into public.gam_lancamentos
        (participante_id, imobiliaria_id, periodo_id, origem, pontos_troca, motivo)
      values
        (s.participante_id,
         (select imobiliaria_id from public.gam_vinculos where participante_id = s.participante_id and fim is null),
         s.periodo_id, 'expiracao', -s.troca::integer,
         'Pontos de troca não resgatados até ' ||
           to_char(public.gam_prazo_resgate(s.participante_id, s.periodo_id), 'DD/MM/YYYY') || '.');
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.gam_expirar_pontos() from public, anon, authenticated;

select cron.unschedule('gam-expirar-pontos') where exists (select 1 from cron.job where jobname = 'gam-expirar-pontos');
-- 03:15 UTC = 00:15 em Brasília.
select cron.schedule('gam-expirar-pontos', '15 3 * * *', $cron$ select public.gam_expirar_pontos(); $cron$);

-- ── 10. Rankings ─────────────────────────────────────────────────────────────

-- Classificação completa, sem filtro de visibilidade. Uso interno.
-- Individual: soma os pontos de ranking com data no intervalo; autônomos =
-- pontos lançados sem imobiliária; corretores = lançados com imobiliária.
-- Imobiliárias: soma dos pontos lançados com cada imobiliária.
-- Empate: mais vendas, mais propostas, quem chegou primeiro ao total.
create or replace function public.gam_ranking_calcular(p_ranking uuid)
returns table (posicao integer, participante_id uuid, imobiliaria_id uuid, pontos bigint, vendas bigint, propostas bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rk public.gam_rankings;
begin
  select * into rk from public.gam_rankings where id = p_ranking;
  if not found then return; end if;

  if rk.tipo = 'imobiliarias' then
    return query
      with base as (
        select l.imobiliaria_id as imob,
               sum(l.pontos_ranking)::bigint as pts,
               count(*) filter (where l.origem = 'etapa' and l.etapa = 'venda')::bigint as vds,
               count(*) filter (where l.origem = 'etapa' and l.etapa = 'em_analise')::bigint as pps,
               max(l.ocorrido_em) filter (where l.pontos_ranking > 0) as chegou
          from public.gam_lancamentos l
         where l.pontos_ranking <> 0
           and l.imobiliaria_id is not null
           and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date between rk.inicio and rk.fim
         group by l.imobiliaria_id
      )
      select (row_number() over (order by b.pts desc, b.vds desc, b.pps desc, b.chegou asc nulls last, b.imob))::integer,
             null::uuid, b.imob, b.pts, b.vds, b.pps
        from base b
       where b.pts > 0;
  else
    return query
      with base as (
        select l.participante_id as pid,
               sum(l.pontos_ranking)::bigint as pts,
               count(*) filter (where l.origem = 'etapa' and l.etapa = 'venda')::bigint as vds,
               count(*) filter (where l.origem = 'etapa' and l.etapa = 'em_analise')::bigint as pps,
               max(l.ocorrido_em) filter (where l.pontos_ranking > 0) as chegou
          from public.gam_lancamentos l
          join public.gam_participantes p on p.id = l.participante_id
         where l.pontos_ranking <> 0
           and p.situacao <> 'bloqueado'
           and (case when rk.tipo = 'autonomos' then l.imobiliaria_id is null else l.imobiliaria_id is not null end)
           and (l.ocorrido_em at time zone 'America/Sao_Paulo')::date between rk.inicio and rk.fim
         group by l.participante_id
      )
      select (row_number() over (order by b.pts desc, b.vds desc, b.pps desc, b.chegou asc nulls last, b.pid))::integer,
             b.pid, null::uuid, b.pts, b.vds, b.pps
        from base b
       where b.pts > 0;
  end if;
end;
$$;

revoke execute on function public.gam_ranking_calcular(uuid) from public, anon, authenticated;

-- Ranking como cada um pode ver. Equipe com o módulo: completo, com nomes.
-- Corretor: ranking publicado e já iniciado, conforme gam_visibilidade; nome
-- só com autorização (senão, iniciais); top 10 inclui a própria posição.
create or replace function public.gam_ranking(p_ranking uuid)
returns table (posicao integer, participante_id uuid, nome text, imobiliaria text,
               pontos bigint, vendas bigint, propostas bigint, eu boolean)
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
    select imobiliaria_id into v_imob from public.gam_vinculos where gam_vinculos.participante_id = v_part and fim is null;
  end if;

  if rk.tipo = 'imobiliarias' then
    return query
      select c.posicao, null::uuid, i.nome, null::text, c.pontos, c.vendas, c.propostas,
             (v_imob is not null and c.imobiliaria_id = v_imob)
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
             coalesce(p.id = v_part, false)
        from public.gam_ranking_calcular(p_ranking) c
        join public.gam_participantes p on p.id = c.participante_id
       where v_nivel = 'completo' or c.posicao <= 10 or p.id = v_part
       order by c.posicao;
  end if;
end;
$$;

revoke execute on function public.gam_ranking(uuid) from public, anon;
grant execute on function public.gam_ranking(uuid) to authenticated;

-- Rankings que o corretor pode ver, com a posição dele (ou da imobiliária).
create or replace function public.gam_meus_rankings()
returns table (id uuid, nome text, tipo text, inicio date, fim date, nivel text, posicao integer, pontos bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_part   uuid := public.gam_meu_participante();
  v_perfil text;
  v_imob   uuid;
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  v_perfil := public.gam_perfil_participante(v_part);
  select v.imobiliaria_id into v_imob from public.gam_vinculos v where v.participante_id = v_part and v.fim is null;

  return query
    select rk.id, rk.nome, rk.tipo, rk.inicio, rk.fim, vis.nivel,
           c.posicao, coalesce(c.pontos, 0)::bigint
      from public.gam_rankings rk
      join public.gam_visibilidade vis on vis.tipo = rk.tipo and vis.perfil = v_perfil and vis.nivel <> 'nenhum'
      left join lateral (
        select x.posicao, x.pontos from public.gam_ranking_calcular(rk.id) x
         where (rk.tipo = 'imobiliarias' and x.imobiliaria_id = v_imob)
            or (rk.tipo <> 'imobiliarias' and x.participante_id = v_part)
      ) c on true
     where rk.publicado and rk.inicio <= public.gam_hoje()
     order by (rk.fim >= public.gam_hoje()) desc, rk.fim desc, rk.nome;
end;
$$;

revoke execute on function public.gam_meus_rankings() from public, anon;
grant execute on function public.gam_meus_rankings() to authenticated;

-- ── 11. Área do corretor: saldos, extrato e equipe ───────────────────────────

-- Períodos com prazo de resgate em aberto (ou com saldo), para a contagem
-- regressiva.
create or replace function public.gam_meus_saldos()
returns table (periodo_id uuid, nome text, inicio date, fim_acumulo date, prazo date, troca bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_part uuid := public.gam_meu_participante();
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    select t.periodo_id, t.nome, t.inicio, t.fim_acumulo, t.prazo, t.troca
      from public.gam_saldos_troca(v_part) t
     where t.inicio <= public.gam_hoje() and t.prazo >= public.gam_hoje()
     order by t.prazo;
end;
$$;

revoke execute on function public.gam_meus_saldos() from public, anon;
grant execute on function public.gam_meus_saldos() to authenticated;

create or replace function public.gam_meu_extrato()
returns table (id bigint, ocorrido_em timestamptz, origem text, etapa text, pontos_ranking integer,
               pontos_troca integer, descricao text, empreendimento text, cliente text)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, l.ocorrido_em, l.origem, l.etapa, l.pontos_ranking, l.pontos_troca,
         case when l.origem = 'etapa' then null else l.motivo end,
         pj.name, c.cliente
    from public.gam_lancamentos l
    left join public.comercial_propostas c on c.id = l.proposta_id
    left join public.projects pj on pj.id = c.project_id
   where l.participante_id = public.gam_meu_participante()
   order by l.ocorrido_em desc, l.id desc
   limit 300;
$$;

revoke execute on function public.gam_meu_extrato() from public, anon;
grant execute on function public.gam_meu_extrato() to authenticated;

-- Gerente e dono: corretores com vínculo aberto na mesma imobiliária e os
-- pontos que fizeram por ela no período atual.
create or replace function public.gam_minha_equipe()
returns table (nome text, papel text, ativou boolean, pontos bigint, visitas bigint, propostas bigint, vendas bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_part  uuid := public.gam_meu_participante();
  v_imob  uuid;
  v_papel text;
  v_per   uuid;
begin
  if v_part is null then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  select imobiliaria_id, gam_vinculos.papel into v_imob, v_papel
    from public.gam_vinculos where participante_id = v_part and fim is null;
  if v_imob is null or v_papel not in ('gerente', 'dono') then
    raise exception 'Disponível só para gerente e dono de imobiliária.' using errcode = '42501';
  end if;
  select id into v_per from public.gam_periodos where public.gam_hoje() between inicio and fim_acumulo;

  return query
    select p.nome, v.papel, (p.ativado_em is not null),
           coalesce(sum(l.pontos_ranking), 0)::bigint,
           count(l.id) filter (where l.origem = 'etapa' and l.etapa = 'visita'),
           count(l.id) filter (where l.origem = 'etapa' and l.etapa = 'em_analise'),
           count(l.id) filter (where l.origem = 'etapa' and l.etapa = 'venda')
      from public.gam_vinculos v
      join public.gam_participantes p on p.id = v.participante_id
      left join public.gam_lancamentos l
        on l.participante_id = p.id and l.imobiliaria_id = v_imob and l.periodo_id = v_per and l.pontos_ranking <> 0
     where v.imobiliaria_id = v_imob and v.fim is null and p.no_cv
     group by p.id, p.nome, v.papel, p.ativado_em
     order by 4 desc, p.nome;
end;
$$;

revoke execute on function public.gam_minha_equipe() from public, anon;
grant execute on function public.gam_minha_equipe() to authenticated;

-- ── 12. Painel de prêmios (equipe) ───────────────────────────────────────────

-- Valor do ponto = soma dos valores ÷ soma dos pontos dos prêmios ativos
-- trocáveis (cada um uma vez, sem olhar estoque). Pontos não resgatados =
-- saldos de troca com prazo em aberto.
create or replace function public.gam_painel_premios()
returns table (valor_ponto numeric, soma_valores numeric, soma_pontos bigint, pontos_em_aberto bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.pode('gamificacao', 'ver') then
    raise exception 'Acesso não permitido.' using errcode = '42501';
  end if;
  return query
    with pr as (
      select coalesce(sum(valor_reais), 0) as v, coalesce(sum(pontos), 0)::bigint as p
        from public.gam_premios
       where ativo and forma in ('troca', 'ambos') and pontos is not null
    ),
    aberto as (
      select coalesce(sum(s.troca), 0)::bigint as t
        from (
          select l.participante_id, l.periodo_id, sum(l.pontos_troca) as troca
            from public.gam_lancamentos l
           group by l.participante_id, l.periodo_id
          having sum(l.pontos_troca) > 0
        ) s
       where public.gam_prazo_resgate(s.participante_id, s.periodo_id) >= public.gam_hoje()
    )
    select case when pr.p > 0 then round(pr.v / pr.p, 4) end, pr.v, pr.p, aberto.t
      from pr, aberto;
end;
$$;

revoke execute on function public.gam_painel_premios() from public, anon;
grant execute on function public.gam_painel_premios() to authenticated;
