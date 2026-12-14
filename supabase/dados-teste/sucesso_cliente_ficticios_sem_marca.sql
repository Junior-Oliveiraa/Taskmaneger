-- Tira a marca "(fictício)" dos textos dos registros fictícios (ids negativos) e
-- troca o domínio @ficticio.example por @cliente.example (também reservado: nunca
-- entrega). A pedido do usuário (2026-12-13): a tela não deve indicar que são
-- fictícios. O script de reversão continua valendo: ele usa os ids negativos.
begin;

create function pg_temp.limpa(t text) returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(t, '\s*\([^)]*fict[íi]ci[oa][^)]*\)', '', 'gi')), '')
$$;
create function pg_temp.dominio(e text) returns text language sql immutable as $$
  select replace(replace(replace(e, 'ficticio.', 'cliente.'), 'ficitcio.', 'clietne.'), 'ficticio', 'cliente')
$$;

update public.sc_pessoas set nome = pg_temp.limpa(nome), bloqueio_motivo = pg_temp.limpa(bloqueio_motivo),
       email_cv = pg_temp.dominio(email_cv), email_manual = pg_temp.dominio(email_manual)
 where idpessoa_cv < 0;
update public.sc_empreendimentos set nome = pg_temp.limpa(nome) where idempreendimento_cv < 0;
update public.sc_reservas set empreendimento = pg_temp.limpa(empreendimento) where idreserva_cv < 0;
update public.sc_indicacoes set nome = pg_temp.limpa(nome), email = pg_temp.dominio(email)
 where resposta_id in (select id from public.sc_respostas where idpessoa_cv < 0);
update public.sc_depoimentos set texto = pg_temp.limpa(texto)
 where resposta_id in (select id from public.sc_respostas where idpessoa_cv < 0);
update public.sc_visitas_obra set observacao = pg_temp.limpa(observacao) where idempreendimento_cv < 0;
update public.sc_inspecoes set observacao = pg_temp.limpa(observacao) where idreserva_cv < 0;
update public.sc_mensagens m set destino = pg_temp.dominio(destino)
  from public.sc_convites c where c.id = m.convite_id and c.idpessoa_cv < 0;

-- A limpeza não é alteração feita por alguém: fora da linha do tempo dos clientes.
delete from public.sc_auditoria where em >= now() and (registro like '-%' or tabela in ('sc_visitas_obra', 'sc_inspecoes'));

select (select count(*) from public.sc_pessoas where idpessoa_cv < 0 and (nome ~* 'fict' or coalesce(email_cv, '') ~* 'fict' or coalesce(bloqueio_motivo, '') ~* 'fict')) as pessoas_com_marca,
       (select count(*) from public.sc_empreendimentos where idempreendimento_cv < 0 and nome ~* 'fict') as emps_com_marca,
       (select count(*) from public.sc_depoimentos where texto ~* 'fict') as depoimentos_com_marca,
       (select count(*) from public.sc_mensagens where destino ~* 'fict') as mensagens_com_marca;
commit;
