import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliarCampanha, diasAte, metasDesproporcionais, simular, type EntradaProntidao, type Meta } from './gamCampanha';
import { REGULAMENTO_CAMPANHA, REGULAMENTO_PROGRAMA, camposAPreencher } from './gamRegulamento';

const pronta: EntradaProntidao = {
  nome: 'Vivendo Alto Padrão', descricao: 'Vendas do Rivage.', capa_url: 'https://x/capa.jpg',
  inicio: '2026-12-01', fim: '2027-03-30', classificacoes: ['corretores'], imobiliarias: null, empreendimentos: null,
  regulamento: 'x'.repeat(200),
  metas: [{ etapa: 'visita', quantidade: 5, janela: 'campanha', bonus: 30, saldo: 'ambos' }],
  premiosPos: [{ tipo: 'corretores', posicao: 1, premio_id: 'p1' }],
  etapas: { visita: 10, em_analise: 20, venda: 100 },
};

test('avaliarCampanha: campanha completa não tem pendência', () => {
  const r = avaliarCampanha(pronta);
  assert.equal(r.bloqueios, 0);
  assert.equal(r.recomendacoes, 0);
  assert.equal(r.prontos, r.total);
});

test('avaliarCampanha: etapas zeradas, regulamento curto e bônus desproporcional bloqueiam', () => {
  const r = avaliarCampanha({
    ...pronta, regulamento: 'Regulamento.', etapas: { visita: 0, em_analise: 0, venda: 0 },
    metas: [
      { etapa: 'visita', quantidade: 5, janela: 'campanha', bonus: 30, saldo: 'ambos' },
      { etapa: 'visita', quantidade: 1, janela: 'campanha', bonus: 200, saldo: 'ambos' },
    ],
  });
  assert.deepEqual(r.pendencias.filter(p => p.nivel === 'bloqueio').map(p => p.titulo),
    ['Etapas valem 0 pontos.', '2 metas nunca são atingidas.', 'Bônus desproporcional.', 'Regulamento genérico.']);
  assert.equal(r.secoes.regras, 'bloqueio');
  assert.equal(r.secoes.info, 'ok');
  assert.match(r.pendencias[2].detalhe, /1 visita dá \+200; 5 visitas dão \+30/);
});

test('avaliarCampanha: recomendação não bloqueia e vem depois dos bloqueios', () => {
  const r = avaliarCampanha({ ...pronta, capa_url: null, premiosPos: [], regulamento: '' });
  assert.equal(r.bloqueios, 1);
  assert.equal(r.recomendacoes, 2);
  assert.equal(r.pendencias[0].nivel, 'bloqueio');
  assert.equal(r.secoes.regras, 'recomendado');
});

test('metasDesproporcionais: só compara mesma etapa e janela', () => {
  const m = (etapa: Meta['etapa'], quantidade: number, janela: Meta['janela'], bonus: number): Meta => ({ etapa, quantidade, janela, bonus, saldo: 'ambos' });
  assert.equal(metasDesproporcionais([m('visita', 1, 'semana', 200), m('visita', 5, 'mes', 30)]).length, 0);
  assert.equal(metasDesproporcionais([m('visita', 1, 'mes', 200), m('venda', 5, 'mes', 30)]).length, 0);
  assert.equal(metasDesproporcionais([m('visita', 1, 'mes', 200), m('visita', 5, 'mes', 30)]).length, 1);
});

test('simular: metas só nas etapas que pontuam, e teto', () => {
  const r = simular({
    qtd: { visita: 5, em_analise: 2, venda: 0 }, etapas: { visita: 10, em_analise: 0, venda: 100 },
    metas: [{ etapa: 'visita', quantidade: 5, janela: 'campanha', bonus: 30, saldo: 'ambos' }, { etapa: 'em_analise', quantidade: 2, janela: 'campanha', bonus: 30, saldo: 'ambos' }],
    teto: null,
  });
  assert.deepEqual(r, { base: 50, bonusMetas: 30, bonus: 30, total: 80 });
  assert.equal(simular({ qtd: { visita: 5, em_analise: 0, venda: 0 }, etapas: { visita: 10, em_analise: 0, venda: 0 }, metas: [{ etapa: 'visita', quantidade: 5, janela: 'campanha', bonus: 30, saldo: 'ambos' }], teto: 20 }).bonus, 20);
});

test('diasAte: conta dias de calendário', () => {
  const hoje = new Date(2026, 10, 29, 23, 0);
  assert.equal(diasAte('2026-12-01', hoje), 2);
  assert.equal(diasAte('2026-11-29', hoje), 0);
  assert.equal(diasAte('2026-11-28', hoje), -1);
});

test('avaliarCampanha: o modelo de regulamento sem preencher bloqueia a ativação', () => {
  const r = avaliarCampanha({ ...pronta, regulamento: REGULAMENTO_CAMPANHA });
  const p = r.pendencias.find(x => x.titulo === 'Regulamento com campos a preencher.');
  assert.ok(p && p.nivel === 'bloqueio' && p.detalhe.includes('[nome da campanha]'));
  assert.deepEqual(camposAPreencher('a [x] b [x] c [y]'), ['[x]', '[y]']);
  assert.deepEqual(camposAPreencher(REGULAMENTO_PROGRAMA.replace(/\[[^\]\n]+\]/g, 'ok')), []);
});
