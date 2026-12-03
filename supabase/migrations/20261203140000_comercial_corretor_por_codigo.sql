-- Corretor do card pelo código do cadastro, não pelo nome.
--
-- Antes: o card guardava só o nome do corretor e a pontuação comparava esse
-- texto com a base do CV. Um nome incompleto ("Gustavo Borges" para "Gustavo
-- Borges da Rocha") deixava a visita pendente.
--
-- Agora:
-- • comercial_propostas.corretor_participante_id liga o card ao cadastro do
--   corretor (gam_participantes). Quem cadastra continua escolhendo pelo nome;
--   a lista manda o código. O CPF não vai para o navegador do Comercial.
-- • Com código, o nome do card passa a ser o do cadastro (nunca divergem).
-- • Sem código (formulário público, nome digitado à mão, telas antigas), o
--   banco tenta ligar pelo nome exato, como antes.
-- • A pontuação usa só o código gravado no card.
-- • gam_corretores_cv passa a devolver o id do participante.
--
-- Reverter: drop trigger comercial_propostas_corretor e a função; recriar
-- gam_kanban_pontuar e gam_corretores_cv como em 20261128160000; drop column
-- corretor_participante_id.

-- ── 1. Coluna ────────────────────────────────────────────────────────────────

alter table public.comercial_propostas
  add column if not exists corretor_participante_id uuid
  references public.gam_participantes(id) on delete set null;

create index if not exists comercial_propostas_corretor_participante
  on public.comercial_propostas (corretor_participante_id);

-- ── 2. Nome e código sempre juntos ──────────────────────────────────────────
-- Roda antes de comercial_propostas_edicao (ordem alfabética): trocar o código
-- troca o nome, e a edição continua exigindo o responsável ou o Diretor.

create or replace function public.comercial_propostas_corretor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
begin
  if new.corretor_participante_id is not null
     and (tg_op = 'INSERT' or new.corretor_participante_id is distinct from old.corretor_participante_id) then
    -- Escolhido da lista: o nome vem do cadastro.
    select nome into v_nome from public.gam_participantes where id = new.corretor_participante_id;
    if found then
      new.corretor := v_nome;
    else
      new.corretor_participante_id := null;
    end if;
  elsif tg_op = 'UPDATE' and new.corretor is distinct from old.corretor
        and new.corretor_participante_id is not distinct from old.corretor_participante_id then
    -- Nome trocado por um caminho que não manda o código: vale o novo nome.
    new.corretor_participante_id := public.gam_identificar_corretor(new.corretor);
  elsif new.corretor_participante_id is null
        and (tg_op = 'INSERT' or new.corretor is distinct from old.corretor) then
    new.corretor_participante_id := public.gam_identificar_corretor(new.corretor);
  end if;
  return new;
end;
$$;

revoke execute on function public.comercial_propostas_corretor() from public, anon, authenticated;

drop trigger if exists comercial_propostas_corretor on public.comercial_propostas;
create trigger comercial_propostas_corretor
  before insert or update on public.comercial_propostas
  for each row execute function public.comercial_propostas_corretor();

-- ── 3. Lista dos formulários com o código ───────────────────────────────────

drop function if exists public.gam_corretores_cv();
create function public.gam_corretores_cv()
returns table (id uuid, nome text, imobiliaria text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.nome, coalesce(i.nome, 'Autônomo')
    from public.gam_participantes p
    left join public.gam_vinculos v on v.participante_id = p.id and v.fim is null
    left join public.gam_imobiliarias i on i.id = v.imobiliaria_id
   where p.no_cv and public.eh_equipe()
   order by p.nome;
$$;

revoke execute on function public.gam_corretores_cv() from public, anon;
grant execute on function public.gam_corretores_cv() to authenticated;

-- ── 4. Pontuação pelo código do card ────────────────────────────────────────

create or replace function public.gam_kanban_pontuar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  -- Etapa que pontua alcançada (no cadastro ou numa mudança de etapa).
  if new.etapa in ('visita', 'em_analise', 'venda')
     and (tg_op = 'INSERT' or new.etapa is distinct from old.etapa) then
    insert into public.gam_eventos (proposta_id, etapa, corretor_texto, participante_id)
    values (new.id, new.etapa, nullif(btrim(new.corretor), ''), new.corretor_participante_id)
    on conflict (proposta_id, etapa) do nothing;
  end if;

  -- Corretor corrigido no card: liga os eventos que ainda não tinham corretor.
  -- Os que já tinham ficam com o corretor da época (troca não move pontos).
  if tg_op = 'UPDATE' and new.corretor_participante_id is not null
     and new.corretor_participante_id is distinct from old.corretor_participante_id then
    update public.gam_eventos
       set participante_id = new.corretor_participante_id,
           corretor_texto = nullif(btrim(new.corretor), ''), atualizado_em = now()
     where proposta_id = new.id and situacao = 'pendente' and participante_id is null;
  end if;

  for r in select id from public.gam_eventos where proposta_id = new.id and situacao = 'pendente' loop
    perform public.gam_processar_evento_seguro(r.id);
  end loop;
  return null;
exception when others then
  -- Nada da gamificação pode impedir a gravação do card.
  raise warning 'gam_kanban_pontuar: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.gam_kanban_pontuar() from public, anon, authenticated;

-- ── 5. Cards existentes ──────────────────────────────────────────────────────
-- Liga pelo nome exato os cards que já existem, sem disparar os gatilhos do
-- card (conversa, WhatsApp, edição). Depois liga os eventos pendentes e tenta
-- pontuar de novo.

alter table public.comercial_propostas disable trigger user;
update public.comercial_propostas
   set corretor_participante_id = public.gam_identificar_corretor(corretor)
 where corretor_participante_id is null and public.gam_identificar_corretor(corretor) is not null;
alter table public.comercial_propostas enable trigger user;

update public.gam_eventos e
   set participante_id = c.corretor_participante_id, atualizado_em = now()
  from public.comercial_propostas c
 where c.id = e.proposta_id and e.situacao = 'pendente'
   and e.participante_id is null and c.corretor_participante_id is not null;

select public.gam_reprocessar_pendentes();
