import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarVariaveis, descricaoGatilho, inserirAntesDoMotivo, mascaraCelular, moverPergunta, novaPergunta, normalizarCelular,
  primeiraPendente, respostasParaEnvio, sentimento, validarConteudo, validarIndicacoes,
  type ConteudoPesquisa, type Pergunta,
} from './scPesquisa';

const NOTA: Pergunta = { id: 'nota', tipo: 'nps', titulo: 'De 0 a 10?', obrigatoria: true, fixa: true };
const MOTIVO: Pergunta = { id: 'motivo', tipo: 'texto', titulo: 'Qual o principal motivo da sua nota?', fixa: true };
const conteudo = (perguntas: Pergunta[] = [NOTA, MOTIVO], over: Partial<ConteudoPesquisa> = {}): ConteudoPesquisa => ({
  perguntas, visual: { titulo: 'Oi', cor: '#0056B3' }, acao_promotor: { tipo: 'nenhuma' }, mensagens: { assunto: 'A', texto: 'B' }, ...over,
});

test('sentimento: mesmas faixas do banco', () => {
  assert.deepEqual([10, 9, 8, 7, 6, 0].map(n => sentimento('nps', n)), ['positivo', 'positivo', 'neutro', 'neutro', 'negativo', 'negativo']);
  assert.deepEqual([5, 4, 3, 2, 1].map(n => sentimento('csat', n)), ['positivo', 'positivo', 'neutro', 'negativo', 'negativo']);
  assert.deepEqual([7, 5, 4, 3, 1].map(n => sentimento('ces', n)), ['positivo', 'positivo', 'neutro', 'negativo', 'negativo']);
});

test('aplicarVariaveis troca e limpa espaço de variável vazia', () => {
  const v = { nome: 'Maria', empreendimento: 'Rivage', unidade: 'Bloco A · 101' };
  assert.equal(aplicarVariaveis('Olá, {nome}! Unidade {unidade} no {empreendimento}.', v), 'Olá, Maria! Unidade Bloco A · 101 no Rivage.');
  assert.equal(aplicarVariaveis('Obrigado, {nome}!', { nome: null }), 'Obrigado!');
  assert.equal(aplicarVariaveis('Oi {nome} tudo bem', {}), 'Oi tudo bem');
  assert.equal(aplicarVariaveis(undefined, v), '');
  assert.equal(aplicarVariaveis('{outro} fica', v), '{outro} fica');
});

test('descricaoGatilho', () => {
  assert.equal(descricaoGatilho('contrato', 7), '7 dias após o contrato ou a venda na Tabela de Vendas');
  assert.equal(descricaoGatilho('vistoria', 1), '1 dia após a vistoria');
  assert.equal(descricaoGatilho('obra', 180), 'A cada 180 dias durante a obra e após visita à obra');
  assert.equal(descricaoGatilho('manual', null), 'Envio manual, por cliente e unidade');
});

test('nova pergunta entra antes do motivo, com id único', () => {
  const p = novaPergunta('escolha', ['nota', 'motivo', 'p3']);
  assert.equal(p.id, 'p4');
  assert.deepEqual(p.opcoes, ['Opção 1', 'Opção 2']);
  const lista = inserirAntesDoMotivo([NOTA, MOTIVO], p);
  assert.deepEqual(lista.map(x => x.id), ['nota', 'p4', 'motivo']);
});

test('moverPergunta não mexe no motivo nem passa dele', () => {
  const a: Pergunta = { id: 'a', tipo: 'texto', titulo: 'A' };
  const lista = [NOTA, a, MOTIVO];
  assert.deepEqual(moverPergunta(lista, 'a', -1).map(x => x.id), ['a', 'nota', 'motivo']);
  assert.equal(moverPergunta(lista, 'a', 1), lista);
  assert.equal(moverPergunta(lista, 'motivo', -1), lista);
  assert.equal(moverPergunta(lista, 'nota', -1), lista);
});

test('validarConteudo: aceita a pronta e recusa o que o banco recusa', () => {
  assert.equal(validarConteudo(conteudo(), ['nps']), null);
  assert.match(validarConteudo(conteudo([MOTIVO]), ['nps'])!, /nota/);
  assert.match(validarConteudo(conteudo([MOTIVO, NOTA]), ['nps'])!, /motivo/);
  assert.match(validarConteudo(conteudo([NOTA, { ...MOTIVO, titulo: ' ' }]), ['nps'])!, /sem texto/);
  assert.match(validarConteudo(conteudo([NOTA, { id: 'p1', tipo: 'escolha', titulo: 'X', opcoes: ['A'] }, MOTIVO]), ['nps'])!, /2 a 12/);
  assert.match(validarConteudo(conteudo([NOTA, { id: 'p1', tipo: 'multipla', titulo: 'X', opcoes: ['A', 'A '] }, MOTIVO]), ['nps'])!, /repetidas/);
  assert.match(validarConteudo(conteudo([NOTA, { id: 'nota', tipo: 'texto', titulo: 'X' }, MOTIVO]), ['nps'])!, /repetido/);
  assert.match(validarConteudo(conteudo(undefined, { visual: { cor: 'azul' } }), ['nps'])!, /Cor/);
  assert.match(validarConteudo(conteudo(undefined, { visual: { capa_url: 'http://x.com/a.jpg' } }), ['nps'])!, /https/);
  assert.match(validarConteudo(conteudo(undefined, { acao_promotor: { tipo: 'link', link: '' } }), ['nps'])!, /https/);
  assert.match(validarConteudo(conteudo(undefined, { mensagens: { assunto: 'x'.repeat(121) } }), ['nps'])!, /E-mail/);
  // assistência: CES + CSAT, as duas obrigatórias
  const csat: Pergunta = { id: 'satisfacao', tipo: 'csat', titulo: 'Satisfação?' };
  assert.equal(validarConteudo(conteudo([{ ...NOTA, tipo: 'ces' }, csat, MOTIVO]), ['ces', 'csat']), null);
  assert.match(validarConteudo(conteudo([{ ...NOTA, tipo: 'ces' }, MOTIVO]), ['ces', 'csat'])!, /nota/);
});

test('primeiraPendente: nota sempre obrigatória; texto só se marcado', () => {
  const extra: Pergunta = { id: 'p1', tipo: 'multipla', titulo: 'X', opcoes: ['A', 'B'], obrigatoria: true };
  const ps = [NOTA, extra, MOTIVO];
  assert.equal(primeiraPendente(ps, {})?.id, 'nota');
  assert.equal(primeiraPendente(ps, { nota: 0 })?.id, 'p1');
  assert.equal(primeiraPendente(ps, { nota: 0, p1: [] })?.id, 'p1');
  assert.equal(primeiraPendente(ps, { nota: 0, p1: ['A'] }), null);
  assert.equal(primeiraPendente([{ ...NOTA, obrigatoria: false }], {})?.id, 'nota');
});

test('respostasParaEnvio apara texto e tira vazios', () => {
  const ps = [NOTA, MOTIVO];
  assert.deepEqual(respostasParaEnvio(ps, { nota: 0, motivo: '  bom  ' }), { nota: 0, motivo: 'bom' });
  assert.deepEqual(respostasParaEnvio(ps, { nota: 10, motivo: '   ', outra: 'x' }), { nota: 10 });
});

test('celular e indicações', () => {
  assert.equal(mascaraCelular('82999991234'), '(82) 99999-1234');
  assert.equal(mascaraCelular('8233334444'), '(82) 3333-4444');
  assert.equal(normalizarCelular('(82) 99999-1234'), '5582999991234');
  assert.equal(normalizarCelular('5582999991234'), '5582999991234');
  assert.equal(normalizarCelular('123'), null);
  const vazia = { nome: '', celular: '', email: '' };
  assert.match(validarIndicacoes([vazia])!, /pelo menos uma/);
  assert.match(validarIndicacoes([{ ...vazia, nome: 'Ana' }])!, /celular ou o e-mail/);
  assert.match(validarIndicacoes([{ ...vazia, celular: '82999991234' }])!, /nome/);
  assert.match(validarIndicacoes([{ nome: 'Ana', celular: '123', email: '' }])!, /Celular de Ana/);
  assert.match(validarIndicacoes([{ nome: 'Ana', celular: '', email: 'ana@' }])!, /E-mail de Ana/);
  assert.equal(validarIndicacoes([{ nome: 'Ana', celular: '82999991234', email: '' }, vazia]), null);
});

test('rotuloEvento', async () => {
  const { rotuloEvento } = await import('./scPesquisa');
  assert.equal(rotuloEvento('compra'), 'Compra');
  assert.equal(rotuloEvento('obra:2'), 'Obra, ciclo 2');
  assert.equal(rotuloEvento('visita:6b1f'), 'Visita à obra');
  assert.equal(rotuloEvento('manual:CH-1'), 'Manual · CH-1');
  assert.equal(rotuloEvento('manual:20261213-101500'), 'Manual');
  assert.equal(rotuloEvento('outro'), 'outro');
});
