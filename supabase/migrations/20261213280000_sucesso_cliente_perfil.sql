-- Sucesso do Cliente — perfil do cliente na ficha (2026-12-13).
-- Informações que ajudam o relacionamento: como prefere ser chamado, profissão,
-- data de nascimento, interesses e observações. Preenchidas no Orbit; a
-- sincronização com o CV nunca toca nestas colunas (o upsert só manda as do CV).
-- Reversão: supabase/reversoes/20261213280000_sucesso_cliente_perfil_reverter.sql

alter table public.sc_pessoas
  add column if not exists como_chamar text,
  add column if not exists profissao text,
  add column if not exists data_nascimento date,
  add column if not exists interesses text,
  add column if not exists observacoes text;

create or replace function public.sc_salvar_perfil(
  p_idpessoa bigint,
  p_como_chamar text,
  p_profissao text,
  p_data_nascimento date,
  p_interesses text,
  p_observacoes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao('sucesso_cliente', 'editar');
  if p_data_nascimento is not null and (p_data_nascimento > public.sc_hoje() or p_data_nascimento < date '1900-01-01') then
    raise exception 'Data de nascimento inválida.' using errcode = '22023';
  end if;
  if length(coalesce(p_como_chamar, '')) > 80 or length(coalesce(p_profissao, '')) > 120
     or length(coalesce(p_interesses, '')) > 500 or length(coalesce(p_observacoes, '')) > 2000 then
    raise exception 'Texto longo demais.' using errcode = '22023';
  end if;

  update public.sc_pessoas
     set como_chamar = public.sc_texto(p_como_chamar),
         profissao = public.sc_texto(p_profissao),
         data_nascimento = p_data_nascimento,
         interesses = public.sc_texto(p_interesses),
         observacoes = public.sc_texto(p_observacoes),
         updated_at = now(),
         updated_by = auth.uid()
   where idpessoa_cv = p_idpessoa;
  if not found then raise exception 'Cliente não encontrado.' using errcode = 'P0002'; end if;
end;
$$;

revoke all on function public.sc_salvar_perfil(bigint, text, text, date, text, text) from public, anon;
grant execute on function public.sc_salvar_perfil(bigint, text, text, date, text, text) to authenticated;

notify pgrst, 'reload schema';
