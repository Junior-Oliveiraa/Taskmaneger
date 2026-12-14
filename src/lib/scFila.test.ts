import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contarFila, montarFila, type EntradaFila } from './scFila';

const AGORA = new Date('2026-12-13T15:00:00Z').getTime();
const base = (p: Partial<EntradaFila>): EntradaFila => ({
  tratativas: [], respostas: [], empreendimentos: [], reservas: [], hoje: '2026-12-13', agora: AGORA, ...p,
});
const trat = (id: string, resposta: string, prazo: string, status: 'aberta' | 'resolvida' = 'aberta') =>
  ({ id, resposta_id: resposta, status, prazo, idpessoa_cv: 1, idempreendimento_cv: 1 });
const resp = (id: string, sentimento: 'negativo' | 'neutro' | 'positivo', em = '2026-12-10T12:00:00Z') =>
  ({ id, idpessoa_cv: 1, indicador: 'nps', nota: sentimento === 'negativo' ? 3 : 10, sentimento, respondido_em: em });

test('vencidas: só abertas com prazo passado, a mais atrasada primeiro', () => {
  const f = montarFila(base({ tratativas: [
    trat('a', 'r1', '2026-12-13T10:00:00Z'), trat('b', 'r2', '2026-12-11T15:00:00Z'),
    trat('c', 'r3', '2026-12-20T00:00:00Z'), trat('d', 'r4', '2026-12-01T00:00:00Z', 'resolvida'),
  ] }));
  assert.deepEqual(f.map(i => i.tratativa), ['b', 'a']);
  assert.equal(f[0].valor, 48);
});

test('detratores: só negativos sem tratativa; neutros, positivos e já tratados ficam de fora', () => {
  const f = montarFila(base({
    respostas: [resp('r1', 'negativo'), resp('r2', 'negativo', '2026-12-01T12:00:00Z'), resp('r3', 'neutro'), resp('r4', 'positivo'), resp('r5', 'negativo')],
    tratativas: [trat('t', 'r5', '2026-12-30T00:00:00Z')],
  }));
  assert.deepEqual(f.map(i => i.resposta), ['r2', 'r1']);
  assert.equal(f[0].valor, 12);
});

test('entrega próxima: até 60 dias e com unidade sem chaves; atrasada entra com valor negativo', () => {
  const emp = (id: number, d: string | null) => ({ idempreendimento_cv: id, nome: `E${id}`, data_prevista_entrega: d });
  const res = (e: number, chaves: string | null, ativa = true) => ({ idempreendimento_cv: e, ativa, data_chaves: chaves });
  const f = montarFila(base({
    empreendimentos: [emp(1, '2027-01-20'), emp(2, '2027-06-01'), emp(3, '2026-12-01'), emp(4, '2027-01-05'), emp(5, '2027-01-05')],
    reservas: [res(1, null), res(2, null), res(3, null), res(4, '2026-12-01'), res(5, null, false)],
  }));
  assert.deepEqual(f.map(i => i.idempreendimento), [3, 1]);
  assert.equal(f[0].valor, -12);
  assert.equal(f[1].valor, 38);
});

test('sem data de entrega: só quando há unidade viva', () => {
  const f = montarFila(base({
    empreendimentos: [{ idempreendimento_cv: 1, nome: 'Com venda', data_prevista_entrega: null }, { idempreendimento_cv: 2, nome: 'Sem venda', data_prevista_entrega: null }],
    reservas: [{ idempreendimento_cv: 1, ativa: true, data_chaves: null }, { idempreendimento_cv: 2, ativa: false, data_chaves: null }],
  }));
  assert.deepEqual(f.map(i => [i.tipo, i.idempreendimento, i.unidades]), [['sem_previsao', 1, 1]]);
});

test('ordem dos grupos e contagem', () => {
  const f = montarFila(base({
    respostas: [resp('r1', 'negativo')],
    tratativas: [trat('a', 'r9', '2026-12-10T00:00:00Z')],
    empreendimentos: [{ idempreendimento_cv: 1, nome: 'X', data_prevista_entrega: null }],
    reservas: [{ idempreendimento_cv: 1, ativa: true, data_chaves: null }],
  }));
  assert.deepEqual(f.map(i => i.tipo), ['vencida', 'detrator', 'sem_previsao']);
  assert.deepEqual(contarFila(f), { vencida: 1, plano: 0, detrator: 1, entrega: 0, sem_previsao: 1 });
});

test('plano de ação vencido entra; no prazo ou concluído não', () => {
  const p = (id: string, prazo: string, status = 'aberta') => ({ id, idpessoa_cv: 1, prazo, status });
  const f = montarFila(base({ planos: [p('a', '2026-12-10'), p('b', '2026-12-13'), p('c', '2026-12-01', 'concluida')] }));
  assert.deepEqual(f.map(i => [i.tipo, i.chave, i.valor]), [['plano', 'p:a', 3]]);
});

test('fila vazia quando nada exige ação', () => {
  assert.deepEqual(montarFila(base({})), []);
});
