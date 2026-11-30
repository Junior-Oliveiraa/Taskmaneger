-- Contestação: a equipe aprova ou reprova (em vez de só "responder").
-- Aprovar: a resposta é opcional (há um texto padrão); a correção de pontos,
-- se for o caso, continua sendo feita no card do Kanban. Reprovar: exige a
-- justificativa, que o corretor vê. "respondida" fica para as antigas.

alter table public.gam_contestacoes drop constraint if exists gam_contestacoes_situacao_check;
alter table public.gam_contestacoes drop constraint if exists gam_contestacoes_check;
alter table public.gam_contestacoes
  add constraint gam_contestacoes_situacao_check
    check (situacao in ('aberta', 'respondida', 'aprovada', 'reprovada')),
  add constraint gam_contestacoes_check
    check (situacao = 'aberta' or coalesce(btrim(resposta), '') <> '');

create or replace function public.gam_contestacao_decidir(p_contestacao uuid, p_aprovar boolean, p_resposta text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_resposta text := nullif(btrim(coalesce(p_resposta, '')), '');
begin
  if not public.pode('gamificacao', 'editar') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_aprovar is null then
    raise exception 'Escolha aprovar ou reprovar.' using errcode = '22023';
  end if;
  if not p_aprovar and v_resposta is null then
    raise exception 'Para reprovar, escreva a justificativa ao corretor.' using errcode = '22023';
  end if;
  update public.gam_contestacoes
     set situacao = case when p_aprovar then 'aprovada' else 'reprovada' end,
         resposta = coalesce(v_resposta, 'Contestação aprovada. A pontuação foi revisada.'),
         respondido_em = now(),
         respondido_por = auth.uid()
   where id = p_contestacao and situacao = 'aberta';
  if not found then
    raise exception 'Contestação não encontrada ou já decidida.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.gam_contestacao_decidir(uuid, boolean, text) from public, anon;
grant execute on function public.gam_contestacao_decidir(uuid, boolean, text) to authenticated;
