import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FILTRO_PENDENCIAS_VAZIO, datasDoLote, filtrarPendencias, filtroPendenciasAtivo, type LinhaPendencia } from './scPendencias';

const l = (id: number, p: Partial<LinhaPendencia>): LinhaPendencia => ({
  idreserva: id, idempreendimento: 1, empreendimento: 'Bela Vista', unidade: 'Q1L1', titular: 'Maria Souza', tipos: ['data_vistoria'], dias: 3, ...p,
});
const linhas = [
  l(1, {}),
  l(2, { idempreendimento: 2, empreendimento: 'Alto da Serra', unidade: 'Q2L10', titular: 'João Antunes', tipos: ['data_vistoria', 'data_chaves'], dias: 40 }),
  l(3, { unidade: 'Q1L3', titular: 'José Álvaro', tipos: ['data_chaves'], dias: 10 }),
];
const f = (p: Partial<typeof FILTRO_PENDENCIAS_VAZIO>) => ({ ...FILTRO_PENDENCIAS_VAZIO, ...p });
const ids = (x: LinhaPendencia[]) => x.map(i => i.idreserva);

test('sem filtro devolve tudo e não conta como ativo', () => {
  assert.deepEqual(ids(filtrarPendencias(linhas, FILTRO_PENDENCIAS_VAZIO)), [1, 2, 3]);
  assert.equal(filtroPendenciasAtivo(FILTRO_PENDENCIAS_VAZIO), false);
  assert.equal(filtroPendenciasAtivo(f({ busca: ' ' })), false);
  assert.equal(filtroPendenciasAtivo(f({ tipo: 'data_chaves' })), true);
});

test('busca ignora acento e caixa e exige todas as palavras', () => {
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ busca: 'jose alvaro' }))), [3]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ busca: 'q2l10' }))), [2]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ busca: 'serra joão' }))), [2]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ busca: 'maria serra' }))), []);
});

test('filtros de empreendimento, tipo e tempo pendente combinam', () => {
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ empreendimento: '1' }))), [1, 3]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ tipo: 'data_chaves' }))), [2, 3]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ atraso: '7' }))), [2, 3]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ atraso: '30' }))), [2]);
  assert.deepEqual(ids(filtrarPendencias(linhas, f({ empreendimento: '1', tipo: 'data_chaves', atraso: '7' }))), [3]);
});

test('lote: só grava a data do que está pendente e preserva a outra', () => {
  const atuais = { vistoria: '2026-11-01', chaves: null };
  assert.deepEqual(datasDoLote({ tipos: ['data_chaves'] }, atuais, { vistoria: '2026-12-01', chaves: '2026-12-10' }), { vistoria: '2026-11-01', chaves: '2026-12-10' });
  assert.deepEqual(datasDoLote({ tipos: ['data_vistoria'] }, { vistoria: null, chaves: null }, { vistoria: '2026-12-01', chaves: '' }), { vistoria: '2026-12-01', chaves: null });
  assert.equal(datasDoLote({ tipos: ['data_vistoria'] }, atuais, { vistoria: '', chaves: '2026-12-10' }), null);
});
