import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  associadosPorTitular, contatoEfetivo, dataBrasilia, diasDesde, resumoPendencias, faseDaReserva, filtrarClientes, formatarCelular, inicioPendencias, montarClientes, nomeCliente, nomeEmpreendimento, ordenarClientes,
  recebePesquisa, reservaEncerrada, type PessoaSc, type ReservaSc, type VinculoSc,
} from './sucessoCliente';

const HOJE = '2026-12-12';

const reserva = (over: Partial<ReservaSc> = {}): ReservaSc => ({
  idreserva_cv: 1, idempreendimento_cv: 10, empreendimento: 'Rivage', etapa: null, bloco: 'Torre A', idunidade_cv: 100,
  unidade: '101', idcliente_cv: 7, situacao: 'Vendida', data_venda: '2026-01-10', data_contrato: '2026-01-15',
  data_cancelamento: null, distrato: false, data_distrato: null, ativo_cv: true, data_vistoria: null, data_chaves: null,
  ...over,
});

const pessoa = (over: Partial<PessoaSc> = {}): PessoaSc => ({
  idpessoa_cv: 7, nome: 'Maria Souza', tipo_pessoa: 'PF', documento_final: '725', email_cv: 'maria@ex.com',
  celular_cv: '5582999998888', telefone_cv: null, email_manual: null, celular_manual: null, canal_preferido: null,
  bloqueado: false, bloqueio_motivo: null, descadastrado_em: null, atualizado_cv_em: null, ...over,
});

const vinculo = (over: Partial<VinculoSc> = {}): VinculoSc => ({
  idreserva_cv: 1, idpessoa_cv: 7, papel: 'titular', tipo_associacao: null, ativo_cv: true, recebe_pesquisa: null, ...over,
});

test('fase da jornada: compra até 30 dias do contrato, depois obra', () => {
  assert.equal(faseDaReserva(reserva({ data_contrato: '2026-11-20' }), HOJE), 'compra');
  assert.equal(faseDaReserva(reserva({ data_contrato: '2026-11-12' }), HOJE), 'compra'); // 30 dias
  assert.equal(faseDaReserva(reserva({ data_contrato: '2026-11-11' }), HOJE), 'obra');
  // Sem contrato, usa a data da venda.
  assert.equal(faseDaReserva(reserva({ data_contrato: null, data_venda: '2026-12-01' }), HOJE), 'compra');
});

test('fase da jornada: datas manuais e encerramento', () => {
  assert.equal(faseDaReserva(reserva({ data_vistoria: '2026-12-01' }), HOJE), 'vistoria');
  assert.equal(faseDaReserva(reserva({ data_vistoria: '2026-12-01', data_chaves: '2026-12-05' }), HOJE), 'entregue');
  assert.equal(faseDaReserva(reserva({ distrato: true, data_chaves: '2026-12-05' }), HOJE), 'encerrada');
  assert.equal(faseDaReserva(reserva({ data_cancelamento: '2026-03-01' }), HOJE), 'encerrada');
  assert.equal(faseDaReserva(reserva({ ativo_cv: false }), HOJE), 'encerrada');
  assert.equal(reservaEncerrada(reserva()), false);
});

test('recebe pesquisa: titular por padrão; escolha manual vale por cima', () => {
  assert.equal(recebePesquisa(vinculo()), true);
  assert.equal(recebePesquisa(vinculo({ papel: 'associado' })), false);
  assert.equal(recebePesquisa(vinculo({ papel: 'associado', recebe_pesquisa: true })), true);
  assert.equal(recebePesquisa(vinculo({ recebe_pesquisa: false })), false);
  assert.equal(recebePesquisa(vinculo({ papel: 'ex_titular', recebe_pesquisa: true })), false);
  assert.equal(recebePesquisa(vinculo({ ativo_cv: false })), false);
});

test('contato manual vale por cima do CV', () => {
  assert.deepEqual(contatoEfetivo(pessoa()), { email: 'maria@ex.com', emailOrigem: 'cv', celular: '5582999998888', celularOrigem: 'cv' });
  const c = contatoEfetivo(pessoa({ email_manual: 'nova@ex.com', celular_cv: null }));
  assert.equal(c.email, 'nova@ex.com');
  assert.equal(c.emailOrigem, 'manual');
  assert.equal(c.celular, null);
  assert.equal(c.celularOrigem, null);
});

test('formatarCelular', () => {
  assert.equal(formatarCelular('5582999998888'), '(82) 99999-8888');
  assert.equal(formatarCelular('558299998888'), '(82) 9999-8888');
  assert.equal(formatarCelular(null), '');
});

test('montarClientes: distrato só bloqueia a unidade distratada', () => {
  const reservas = [reserva(), reserva({ idreserva_cv: 2, unidade: '202', distrato: true })];
  const vinculos = [vinculo(), vinculo({ idreserva_cv: 2 })];
  const [c] = montarClientes([pessoa()], reservas, vinculos, HOJE);
  assert.equal(c.unidades.length, 2);
  assert.equal(c.recebe, true);
  assert.equal(c.fase, 'obra');
  assert.equal(c.unidades.find(u => u.reserva.idreserva_cv === 2)!.recebe, false);

  const [todas] = montarClientes([pessoa()], [reserva({ distrato: true })], [vinculo()], HOJE);
  assert.equal(todas.recebe, false);
  assert.equal(todas.fase, 'encerrada');
});

test('montarClientes: associado aparece, mas não recebe por padrão; ex-titular some', () => {
  const pessoas = [pessoa(), pessoa({ idpessoa_cv: 8, nome: 'João Souza' }), pessoa({ idpessoa_cv: 9, nome: 'Antigo' })];
  const vinculos = [vinculo(), vinculo({ idpessoa_cv: 8, papel: 'associado' }), vinculo({ idpessoa_cv: 9, papel: 'ex_titular', ativo_cv: false })];
  const lista = montarClientes(pessoas, [reserva()], vinculos, HOJE);
  assert.deepEqual(lista.map(c => c.pessoa.nome), ['Maria Souza', 'João Souza']);
  const joao = lista.find(c => c.pessoa.idpessoa_cv === 8)!;
  assert.equal(joao.titular, false);
  assert.equal(joao.recebe, false);
});

test('montarClientes: bloqueado e descadastrado não recebem', () => {
  assert.equal(montarClientes([pessoa({ bloqueado: true })], [reserva()], [vinculo()], HOJE)[0].recebe, false);
  assert.equal(montarClientes([pessoa({ descadastrado_em: '2026-12-01T10:00:00Z' })], [reserva()], [vinculo()], HOJE)[0].recebe, false);
});

test('filtrar e ordenar clientes', () => {
  const pessoas = [
    pessoa(),
    pessoa({ idpessoa_cv: 8, nome: 'Álvaro Lima', email_cv: null, celular_cv: null, documento_final: '123' }),
  ];
  const reservas = [reserva(), reserva({ idreserva_cv: 2, idcliente_cv: 8, idempreendimento_cv: 20, empreendimento: 'Vila Real', unidade: '305' })];
  const vinculos = [vinculo(), vinculo({ idreserva_cv: 2, idpessoa_cv: 8 })];
  const lista = montarClientes(pessoas, reservas, vinculos, HOJE);

  assert.deepEqual(filtrarClientes(lista, { busca: 'alvaro' }).map(c => c.pessoa.idpessoa_cv), [8]);
  assert.deepEqual(filtrarClientes(lista, { busca: 'vila 305' }).map(c => c.pessoa.idpessoa_cv), [8]);
  assert.deepEqual(filtrarClientes(lista, { busca: 'maria 305' }).length, 0); // todas as palavras precisam casar
  assert.deepEqual(filtrarClientes(lista, { busca: '9999-8888' }).map(c => c.pessoa.idpessoa_cv), [7]);
  assert.deepEqual(filtrarClientes(lista, { busca: '123' }).map(c => c.pessoa.idpessoa_cv), [8]);
  assert.deepEqual(filtrarClientes(lista, { empreendimento: 10 }).map(c => c.pessoa.idpessoa_cv), [7]);
  assert.deepEqual(filtrarClientes(lista, { situacao: 'sem_contato' }).map(c => c.pessoa.idpessoa_cv), [8]);
  assert.deepEqual(ordenarClientes(lista, 'nome').map(c => c.pessoa.nome), ['Álvaro Lima', 'Maria Souza']);
});

test('pendências começam 30 dias antes da previsão de entrega', () => {
  assert.equal(inicioPendencias('2027-03-31'), '2027-03-01');
  assert.equal(inicioPendencias(null), null);
});

test('nomeCliente: primeira letra maiúscula e no máximo 3 nomes', () => {
  assert.equal(nomeCliente('MARIA DA SILVA SOUZA'), 'Maria da Silva');
  assert.equal(nomeCliente('  joão   pedro  de oliveira santos '), 'João Pedro');
  assert.equal(nomeCliente('ana maria'), 'Ana Maria');
  assert.equal(nomeCliente("JEAN-LUC D'ÁVILA COSTA"), "Jean-Luc D'Ávila Costa");
  assert.equal(nomeCliente(null), '');
});

test('nomeEmpreendimento: nome do Orbit, menos em terceiros', () => {
  assert.equal(nomeEmpreendimento({ nome: 'RES. SOL CV', projeto: 'Mirante do Sol' }, 'X'), 'Mirante do Sol');
  assert.equal(nomeEmpreendimento({ nome: 'RES. SOL CV', projeto: 'Mirante do Sol', terceiros: true }, 'X'), 'RES. SOL CV');
  assert.equal(nomeEmpreendimento({ nome: 'CV', projeto: null }, 'X'), 'CV');
  assert.equal(nomeEmpreendimento(undefined, 'Nome do CV'), 'Nome do CV');
});

test('diasDesde: conta o dia de Brasília, nunca negativo (22h em Brasília já é amanhã em UTC)', () => {
  // 12/12 22:30 em Brasília = 13/12 01:30 UTC. Com a data UTC, "hoje" (12/12) daria −1.
  assert.equal(dataBrasilia('2026-12-13T01:30:00Z'), '2026-12-12');
  assert.equal(diasDesde('2026-12-13T01:30:00Z', '2026-12-12'), 0);
  assert.equal(diasDesde('2026-12-10T15:00:00Z', '2026-12-12'), 2);
  assert.equal(diasDesde('2026-12-20T15:00:00Z', '2026-12-12'), 0);
});

test('resumoPendencias: unidades distintas e datas faltando', () => {
  const r = resumoPendencias([{ idreserva_cv: 1 }, { idreserva_cv: 1 }, { idreserva_cv: 2 }]);
  assert.deepEqual([r.unidades, r.datas], [2, 3]);
  assert.equal(r.texto, '2 unidades · 3 datas faltando');
  assert.equal(resumoPendencias([{ idreserva_cv: 9 }]).texto, '1 unidade · 1 data faltando');
});

test('associadosPorTitular: aninha o associado no titular da mesma unidade, sem repetir', () => {
  const linha = (idpessoa_cv: number, unidades: [number, string][]) => ({
    pessoa: { idpessoa_cv },
    unidades: unidades.map(([idreserva_cv, papel]) => ({ reserva: { idreserva_cv }, vinculo: { papel } })),
  }) as unknown as Parameters<typeof associadosPorTitular>[0][number];
  const mapa = associadosPorTitular([
    linha(1, [[10, 'titular'], [11, 'titular']]),
    linha(2, [[10, 'associado'], [11, 'associado']]),
    linha(3, [[99, 'associado']]),
    linha(4, [[12, 'titular']]),
  ]);
  assert.deepEqual(mapa.get(1)?.map(c => c.pessoa.idpessoa_cv), [2]);
  assert.equal(mapa.has(4), false);
  assert.equal(mapa.size, 1);
});
