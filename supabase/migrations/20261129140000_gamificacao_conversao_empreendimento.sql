-- Calculadora de premiação: taxa de conversão de cada empreendimento.
--
-- Cada empreendimento tem a sua: % das visitas que viram proposta e % das
-- propostas que viram venda. A calculadora abre o funil com a taxa salva do
-- empreendimento e compara os empreendimentos com a taxa de cada um. Não há
-- taxa padrão: empreendimento sem linha aqui aparece como "não configurada".

create table if not exists public.gam_conversao_empreendimento (
  project_id      text primary key references public.projects(id) on delete cascade,
  visita_proposta numeric(5,2) not null check (visita_proposta > 0 and visita_proposta <= 100),
  proposta_venda  numeric(5,2) not null check (proposta_venda > 0 and proposta_venda <= 100),
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid default auth.uid()
);

comment on table public.gam_conversao_empreendimento is
  'Taxa de conversão (em %) por empreendimento: visita → proposta e proposta → venda. Usada pela Calculadora de premiação da Gamificação.';

drop trigger if exists gam_carimbar on public.gam_conversao_empreendimento;
create trigger gam_carimbar before update on public.gam_conversao_empreendimento
  for each row execute function public.gam_carimbar();

drop trigger if exists gam_auditar on public.gam_conversao_empreendimento;
create trigger gam_auditar after insert or update or delete on public.gam_conversao_empreendimento
  for each row execute function public.gam_auditar('project_id');

alter table public.gam_conversao_empreendimento enable row level security;
revoke all on public.gam_conversao_empreendimento from anon, authenticated;
grant select, insert, update, delete on public.gam_conversao_empreendimento to authenticated;

drop policy if exists equipe_ler on public.gam_conversao_empreendimento;
create policy equipe_ler on public.gam_conversao_empreendimento for select to authenticated
  using ((select public.pode('gamificacao', 'ver')));

drop policy if exists equipe_inserir on public.gam_conversao_empreendimento;
create policy equipe_inserir on public.gam_conversao_empreendimento for insert to authenticated
  with check ((select public.pode('gamificacao', 'editar')));

drop policy if exists equipe_alterar on public.gam_conversao_empreendimento;
create policy equipe_alterar on public.gam_conversao_empreendimento for update to authenticated
  using ((select public.pode('gamificacao', 'editar')))
  with check ((select public.pode('gamificacao', 'editar')));

drop policy if exists equipe_apagar on public.gam_conversao_empreendimento;
create policy equipe_apagar on public.gam_conversao_empreendimento for delete to authenticated
  using ((select public.pode('gamificacao', 'editar')));
