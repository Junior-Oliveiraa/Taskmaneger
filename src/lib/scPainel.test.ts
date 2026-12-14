import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AVISO_FICTICIOS, nomeArquivoPainel, calcularNps, textoNoPrazo, datasDoPeriodo, descreverFiltros, mesesEntre, metricas, montarPainel, paraCsv, rotuloMes, tabelaComparativo,
  tabelaRespostas, type DadosPainel, type LinhaRespostas,
} from './scPainel';

const resp = (dim: LinhaRespostas['dim'], chave: string | null, o: Partial<LinhaRespostas>): LinhaRespostas => ({
  dim, chave, respostas: 0, nps_n: 0, promotores: 0, detratores: 0, csat_n: 0, csat_satisfeitos: 0, ces_n: 0, ces_soma: 0, ...o,
});

test('NPS = % promotores − % detratores', () => {
  assert.equal(calcularNps(2, 1, 4), 25);
  assert.equal(calcularNps(0, 3, 3), -100);
  assert.equal(calcularNps(0, 0, 0), null);
});

test('metricas: escalas separadas, taxa e tratativas', () => {
  const m = metricas(
    { respostas: 5, nps_n: 4, promotores: 2, detratores: 1, csat_n: 2, csat_satisfeitos: 1, ces_n: 3, ces_soma: 14 },
    { enviados: 8, respondidos: 5 },
    { total: 3, pendentes: 1, vencidas: 1, resolvidas: 2, no_prazo: 1, horas_resolucao: 50 },
  );
  assert.equal(m.nps, 25);
  assert.deepEqual([m.promotoresPct, m.neutrosPct, m.detratoresPct, m.neutros], [50, 25, 25, 1]);
  assert.equal(m.csat, 50);
  assert.equal(m.ces, 4.7);
  assert.equal(m.taxa, 63);
  assert.equal(m.noPrazoPct, 50);
  assert.equal(m.horasMedias, 25);
  const vazio = metricas();
  assert.deepEqual([vazio.nps, vazio.csat, vazio.ces, vazio.taxa, vazio.noPrazoPct, vazio.horasMedias], [null, null, null, null, null, null]);
});

test('meses', () => {
  assert.equal(rotuloMes('2026-11'), 'nov/26');
  assert.deepEqual(mesesEntre('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(mesesEntre('2026-05', '2026-05'), ['2026-05']);
});

const DADOS: DadosPainel = {
  respostas: [
    resp('geral', null, { respostas: 5, nps_n: 4, promotores: 2, detratores: 1, csat_n: 1 }),
    resp('mes', '2026-10', { respostas: 1, nps_n: 1, promotores: 1 }),
    resp('mes', '2026-12', { respostas: 4, nps_n: 3, promotores: 1, detratores: 1, csat_n: 1 }),
    resp('emp', '1', { respostas: 3, nps_n: 2, promotores: 2 }),
    resp('emp', '2', { respostas: 2, nps_n: 2, detratores: 1 }),
    resp('pesquisa', 'p1', { respostas: 5 }),
    resp('fase', null, { respostas: 1 }),
    resp('fase', 'obra', { respostas: 4 }),
  ],
  convites: [
    { dim: 'geral', chave: null, enviados: 6, respondidos: 5 },
    { dim: 'emp', chave: '3', enviados: 1, respondidos: 0 },
    { dim: 'mes', chave: '2026-12', enviados: 6, respondidos: 5 },
  ],
  tratativas: [{ dim: 'geral', chave: null, total: 2, pendentes: 1, vencidas: 1, resolvidas: 1, no_prazo: 1, horas_resolucao: 2 }],
  distribuicao: { nps: [], csat: [], ces: [] },
  opcoes: { empreendimentos: [{ id: 1, nome: 'Bela Vista' }, { id: 2, nome: 'Alto' }, { id: 3, nome: 'Cume' }], pesquisas: [{ id: 'p1', nome: 'Compra', indicador: 'nps' }] },
  gerado_em: '2026-12-13T12:00:00Z',
};

test('montarPainel: geral, meses contínuos e comparativos com nomes', () => {
  const p = montarPainel(DADOS);
  assert.equal(p.geral.nps, 25);
  assert.equal(p.geral.taxa, 83);
  assert.equal(p.geral.vencidas, 1);
  assert.deepEqual(p.mensal.map(m => m.rotulo), ['out/26', 'nov/26', 'dez/26']);
  assert.equal(p.mensal[1].m.respostas, 0);
  assert.equal(p.mensal[2].m.enviados, 6);
  assert.deepEqual(p.comparativos.emp.map(l => [l.nome, l.m.nps]), [['Bela Vista', 100], ['Alto', -50], ['Cume', null]]);
  assert.deepEqual(p.comparativos.fase.map(l => l.nome), ['Obra', 'Sem fase']);
  assert.equal(p.comparativos.pesquisa[0].nome, 'Compra');
  assert.deepEqual(montarPainel({ ...DADOS, respostas: [], convites: [], tratativas: [] }).mensal, []);
});

test('datasDoPeriodo', () => {
  assert.deepEqual(datasDoPeriodo('30d', '2026-12-13'), { de: '2026-11-14', ate: '2026-12-13' });
  assert.deepEqual(datasDoPeriodo('12m', '2026-12-13'), { de: '2025-12-01', ate: '2026-12-13' });
  assert.deepEqual(datasDoPeriodo('ano', '2026-12-13'), { de: '2026-01-01', ate: '2026-12-13' });
  assert.deepEqual(datasDoPeriodo('tudo', '2026-12-13'), { de: null, ate: null });
});

test('descreverFiltros', () => {
  assert.deepEqual(descreverFiltros({ de: '2026-01-01', ate: '2026-12-13', empreendimentos: [2], pesquisas: [], fases: ['obra', 'entregue'] }, DADOS.opcoes), [
    'Período: 01/01/2026 a 13/12/2026', 'Empreendimentos: Alto', 'Pesquisas: todas', 'Fases da jornada: Obra, Entregue',
  ]);
  const comFicticios = descreverFiltros({ de: null, ate: null, empreendimentos: [], pesquisas: [], fases: [], ficticios: true }, DADOS.opcoes);
  assert.equal(comFicticios.at(-1), AVISO_FICTICIOS);
  assert.equal(nomeArquivoPainel('sucesso-do-cliente', { ficticios: true }), 'sucesso-do-cliente-com-ficticios');
  assert.equal(nomeArquivoPainel('sucesso-do-cliente', { ficticios: false }), 'sucesso-do-cliente');
});

test('tabelas e CSV', () => {
  const t = tabelaComparativo(montarPainel(DADOS), 'emp');
  assert.equal(t.cabecalho[0], 'Empreendimento');
  assert.deepEqual(t.linhas[0].slice(0, 3), ['Bela Vista', 3, 100]);
  const csv = paraCsv(['A', 'B', 'C'], [['x;y', 4.7, null], ['diz "oi"', -50, 'ok']]);
  assert.equal(csv, '﻿A;B;C\r\n"x;y";4,7;\r\n"diz ""oi""";-50;ok');
  const r = tabelaRespostas([{
    resposta_id: 'r', respondido_em: '2026-12-13T15:00:00Z', pesquisa: 'Compra', indicador: 'nps', nota: 3, sentimento: 'negativo',
    nota_nps: 3, nota_csat: null, nota_ces: null, motivo: 'Atraso', outras: null, cliente: 'Ana', idpessoa_cv: 1,
    empreendimento: 'Alto', unidade: '101', fase: 'obra', origem: 'automatico', tratativa: 'em_andamento',
  }]);
  assert.deepEqual(r.linhas[0].slice(1), ['Ana', 'Alto', '101', 'Obra', 'Compra', 3, null, null, 'Negativa', 'Atraso', null, 'Em andamento']);
  assert.match(String(r.linhas[0][0]), /13\/12\/2026.*12:00/);
});

test('textoNoPrazo: deixa claro que só conta as resolvidas', () => {
  assert.equal(textoNoPrazo({ resolvidas: 3, pendentes: 5, noPrazoPct: 100 }), '100% das resolvidas no prazo (3 resolvidas; 5 ainda abertas, fora da conta)');
  assert.equal(textoNoPrazo({ resolvidas: 1, pendentes: 0, noPrazoPct: 0 }), '0% das resolvidas no prazo (1 resolvida)');
  assert.equal(textoNoPrazo({ resolvidas: 0, pendentes: 2, noPrazoPct: null }), null);
});
