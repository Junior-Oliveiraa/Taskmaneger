-- Reverte 20261213280000_sucesso_cliente_perfil (apaga os dados de perfil preenchidos).
begin;
drop function if exists public.sc_salvar_perfil(bigint, text, text, date, text, text);
alter table public.sc_pessoas
  drop column if exists como_chamar,
  drop column if exists profissao,
  drop column if exists data_nascimento,
  drop column if exists interesses,
  drop column if exists observacoes;
delete from supabase_migrations.schema_migrations where version = '20261213280000';
notify pgrst, 'reload schema';
commit;
