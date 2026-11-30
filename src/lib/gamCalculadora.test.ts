import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularPremiacao, mediasPorVersao, metaDoMes, metaEmVendas, validarTaxas,
  type EntradaCalculadora,
} from './gamCalculadora';

const CATALOGO = [
  { nome: 'Copo personalizado', custo: 40, pontosHoje: 100 },
  { nome: 'Mochila', custo: 150, pontosHoje: 300 },
  { nome: 'Fone de ouvido', custo: 310, pontosHoje: 600 },
  { nome: 'Smartwatch', custo: 450, pontosHoje: 900 },
  { nome: 'Notebook', custo: 3500, pontosHoje: 1500 },
  { nome: 'Smartphone', custo: 5000, pontosHoje: 2000 },
];

// Valores iniciais do protótipo (Rivage, condomínio).
const BASE: EntradaCalculadora = {
  meta: 2, visitaProposta: 12.5, propostaVenda: 40, verbaPct: 0.1, vgv: 2159608,
  valorPonto: 4, pctPontos: 60, pctMetaVisitas: 25, estrategia: 'visitas', faixas: [4, 8, 12], catalogo: CATALOGO,
};

const perto = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);

test('funil: visitas e propostas que a meta exige', () => {
  const r = calcularPremiacao(BASE);
  assert.equal(r.invalido, false);
  perto(r.conversao, 0.05, 1e-9);
  assert.equal(r.necessarias, 40);
  assert.equal(r.propostas, 5);
  perto(r.funil[1].meta, 5);
});

test('pontos por etapa: verba de pontos da venda ÷ valor do ponto, pelos pesos', () => {
  const r = calcularPremiacao(BASE);
  assert.deepEqual(r.pontos, { visita: 8, proposta: 26, venda: 97 });
  assert.equal(r.valorPonto, 4);
  perto(r.reserva, 0.15, 1e-9);
});

test('faixas de visitas: prêmio mais caro que cabe no limite', () => {
  const r = calcularPremiacao(BASE);
  assert.deepEqual(r.faixas.map(f => f.premio?.nome), ['Copo personalizado', 'Mochila', 'Fone de ouvido']);
  assert.equal(calcularPremiacao({ ...BASE, faixas: [1] }).faixas[0].premio, null);
});

test('a conta fecha: equilíbrio e saldo na meta', () => {
  const r = calcularPremiacao(BASE);
  assert.equal(r.fecha, true);
  perto(r.equilibrioVendas, 1.6255, 0.001);
  assert.deepEqual(r.resultados.map(x => x.vendas), [0, 1, 2, 3]);
  const meta = r.resultados.find(x => x.ehMeta)!;
  assert.equal(meta.vendas, 2);
  perto(meta.saldo, 663.41);
});

test('catálogo: pontos indicados arredondados para cima em dezenas', () => {
  const r = calcularPremiacao(BASE);
  assert.equal(r.catalogo.find(c => c.nome === 'Smartphone')!.pontosIndicados, 1250);
  assert.equal(r.catalogo.find(c => c.nome === 'Copo personalizado')!.pontosIndicados, 10);
});

test('sem conversão ou verba: inválido, sem divisão por zero', () => {
  const r = calcularPremiacao({ ...BASE, propostaVenda: 0 });
  assert.equal(r.invalido, true);
  assert.equal(r.necessarias, 0);
  assert.equal(r.pontos.visita, 0);
  assert.equal(r.fecha, false);
  assert.equal(calcularPremiacao({ ...BASE, verbaPct: 0 }).invalido, true);
});

test('metaDoMes: mês atual, senão o próximo com meta', () => {
  const m = new Map([['2026-10', 1], ['2026-12', 500], ['2027-03', 700], ['2026-11', 0]]);
  assert.deepEqual(metaDoMes(m, '2026-12'), { mes: '2026-12', valor: 500 });
  assert.deepEqual(metaDoMes(m, '2026-11'), { mes: '2026-12', valor: 500 });
  assert.equal(metaDoMes(m, '2027-04'), null);
  assert.equal(metaDoMes(undefined, '2026-11'), null);
});

test('metaEmVendas: VGV da meta ÷ VGV médio, vendas arredondadas para cima', () => {
  const m = metaEmVendas(6150000, 2159608);
  perto(m.exata, 2.8477, 0.001);
  assert.equal(m.vendas, 3);
  assert.equal(metaEmVendas(4319216, 2159608).vendas, 2);
  assert.deepEqual(metaEmVendas(6150000, 0), { exata: 0, vendas: 0 });
});

test('meta fracionada sobe para o inteiro; propostas e visitas também', () => {
  const r = calcularPremiacao({ ...BASE, meta: 2.85 });
  assert.equal(r.metaVendas, 3);
  assert.equal(r.metaArredondada, true);
  assert.equal(r.propostas, 8);       // 3 ÷ 40% = 7,5 → 8
  assert.equal(r.necessarias, 64);    // 8 ÷ 12,5% = 64
  assert.equal(r.resultados.find(x => x.ehMeta)!.vendas, 3);
  assert.equal(calcularPremiacao(BASE).metaArredondada, false);
});

test('validarTaxas: acima de 0% e até 100%', () => {
  assert.equal(validarTaxas({ vp: 12.5, ps: 40 }), null);
  assert.match(validarTaxas({ vp: 0, ps: 40 })!, /Visita vira proposta/);
  assert.match(validarTaxas({ vp: 12.5, ps: 120 })!, /Proposta vira venda/);
});

test('verba total do mês: verba por venda = total ÷ meta', () => {
  const r = calcularPremiacao({ ...BASE, meta: 3, verbaTotal: 9000 });
  perto(r.funil.find(l => l.nome === 'Verba de premiação')!.meta, 9000);
  perto(r.resultados.find(x => x.ehMeta)!.verba, 9000);
  // Sem total, volta ao % do VGV.
  perto(calcularPremiacao({ ...BASE, verbaTotal: 0 }).funil.find(l => l.nome === 'Verba de premiação')!.meta, 4319.216);
});

test('mediasPorVersao: média por versão, ignora sem versão e valor zero', () => {
  const m = mediasPorVersao([
    { versao_id: 'a', valor_tabela: '100' }, { versao_id: 'a', valor_tabela: 200 },
    { versao_id: null, valor_tabela: 999 }, { versao_id: 'b', valor_tabela: 0 },
  ]);
  assert.deepEqual(m.get('a'), { media: 150, unidades: 2 });
  assert.equal(m.has('b'), false);
});

test('mesmo valor do ponto: produto de VGV alto rende mais pontos por etapa', () => {
  const rivage = calcularPremiacao(BASE);
  const genova = calcularPremiacao({ ...BASE, vgv: 551577 });
  assert.equal(rivage.valorPonto, genova.valorPonto);
  assert.ok(rivage.pontos.visita > genova.pontos.visita);
  assert.ok(rivage.pontos.venda > genova.pontos.venda);
  assert.deepEqual(genova.pontos, { visita: 2, proposta: 7, venda: 25 });
});

test('sem valor do ponto: inválido', () => {
  assert.equal(calcularPremiacao({ ...BASE, valorPonto: 0 }).invalido, true);
});


test('divisão da verba e venda completa em reais por etapa', () => {
  const r = calcularPremiacao(BASE);
  perto(r.fracaoPontos + r.fracaoExtra + r.reserva, 1);
  const c = r.vendaCompleta;
  perto(c.visitas + c.propostas + c.venda, r.pontosPorVenda);
  // A venda completa custa (perto de) a parte de pontos da verba de uma venda.
  perto(r.pontosPorVenda * r.valorPonto, r.verbaPorVenda * r.fracaoPontos, r.verbaPorVenda * 0.02);
});
