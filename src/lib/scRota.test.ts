import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABAS_SC, SECOES_SC, buscaComRotaSc, lerRotaSc, rotuloAbaSc, secaoDaAba } from './scRota';

test('lerRotaSc: só reconhece a URL do módulo', () => {
  assert.equal(lerRotaSc(''), null);
  assert.equal(lerRotaSc('?tarefa=1'), null);
  assert.deepEqual(lerRotaSc('?secao=sucesso_cliente&aba=painel'), { aba: 'painel', tratativa: null, cliente: null });
});

test('lerRotaSc: aba desconhecida cai em clientes; tratativa e cliente só nas abas certas', () => {
  assert.equal(lerRotaSc('?secao=sucesso_cliente&aba=xyz')!.aba, 'clientes');
  const t = lerRotaSc('?secao=sucesso_cliente&aba=tratativas&tratativa=3f2a9c1e-1111-4222-8333-444455556666&cliente=7')!;
  assert.deepEqual([t.aba, t.tratativa, t.cliente], ['tratativas', '3f2a9c1e-1111-4222-8333-444455556666', null]);
  const c = lerRotaSc('?secao=sucesso_cliente&aba=clientes&cliente=-2001')!;
  assert.deepEqual([c.aba, c.cliente], ['clientes', -2001]);
  assert.equal(lerRotaSc('?secao=sucesso_cliente&aba=clientes&cliente=abc')!.cliente, null);
  assert.equal(lerRotaSc('?secao=sucesso_cliente&aba=tratativas&tratativa=<script>')!.tratativa, null);
});

test('buscaComRotaSc: grava, troca, preserva outros parâmetros e remove', () => {
  assert.equal(buscaComRotaSc('', { aba: 'envios', tratativa: null, cliente: null }), '?secao=sucesso_cliente&aba=envios');
  assert.equal(
    buscaComRotaSc('?tarefa=9&aba=velha&cliente=3', { aba: 'tratativas', tratativa: 'abc12345-1', cliente: 5 }),
    '?tarefa=9&secao=sucesso_cliente&aba=tratativas&tratativa=abc12345-1',
  );
  assert.equal(buscaComRotaSc('?secao=sucesso_cliente&aba=painel&tarefa=9', null), '?tarefa=9');
  assert.equal(buscaComRotaSc('?secao=sucesso_cliente&aba=painel', null), '');
});

test('menu: cada aba pertence a um item só, e o rótulo mostra item e aba', () => {
  assert.equal(new Set(ABAS_SC.map(a => a.id)).size, ABAS_SC.length);
  assert.deepEqual(SECOES_SC.map(s => s.abas[0].id), ['painel', 'clientes', 'tratativas', 'jornada', 'visitas']);
  assert.equal(secaoDaAba('envios').id, 'jornada');
  assert.equal(rotuloAbaSc('pendencias'), 'Tratativas · Pendências');
  assert.equal(rotuloAbaSc('painel'), 'Indicadores');
  assert.equal(lerRotaSc('?secao=sucesso_cliente&aba=regras')?.aba, 'regras');
});
