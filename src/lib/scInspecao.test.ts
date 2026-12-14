import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erroInspecao, itensPadrao, prazoDoItem, reprovadoEmAberto, resumoChecklist, type ItemInspecao } from './scInspecao';

const it = (p: Partial<ItemInspecao>): ItemInspecao => ({ descricao: 'Pintura', situacao: 'pendente', observacao: null, prazo_correcao: null, corrigido_em: null, ...p });

test('checklist padrão: entrega tem os itens da vistoria mais chaves e medidores', () => {
  assert.ok(itensPadrao('entrega').length > itensPadrao('vistoria').length);
  assert.ok(itensPadrao('vistoria').every(i => i.situacao === 'pendente'));
});

test('validação: reprovado exige prazo; realizada não pode ser futura; item sem descrição', () => {
  const ok = { status: 'agendada' as const, data: '2026-12-20', itens: [it({})] };
  assert.equal(erroInspecao(ok, '2026-12-13'), null);
  assert.match(erroInspecao({ ...ok, status: 'realizada' }, '2026-12-13') ?? '', /futura/);
  assert.match(erroInspecao({ ...ok, itens: [it({ situacao: 'reprovado' })] }, '2026-12-13') ?? '', /prazo de correção/);
  assert.equal(erroInspecao({ ...ok, itens: [it({ situacao: 'reprovado', prazo_correcao: '2026-12-30' })] }, '2026-12-13'), null);
  assert.match(erroInspecao({ ...ok, itens: [it({ descricao: '  ' })] }, '2026-12-13') ?? '', /descrição/);
  assert.match(erroInspecao({ ...ok, data: '' }, '2026-12-13') ?? '', /data/i);
});

test('reprovado em aberto some quando corrigido', () => {
  assert.equal(reprovadoEmAberto(it({ situacao: 'reprovado' })), true);
  assert.equal(reprovadoEmAberto(it({ situacao: 'reprovado', corrigido_em: '2026-12-10' })), false);
  assert.equal(reprovadoEmAberto(it({ situacao: 'aprovado' })), false);
});

test('prazo do item', () => {
  assert.equal(prazoDoItem({ prazo_correcao: '2026-12-12' }, '2026-12-13'), 'vencido');
  assert.equal(prazoDoItem({ prazo_correcao: '2026-12-13' }, '2026-12-13'), 'hoje');
  assert.equal(prazoDoItem({ prazo_correcao: '2026-12-14' }, '2026-12-13'), 'no_prazo');
  assert.equal(prazoDoItem({ prazo_correcao: null }, '2026-12-13'), 'sem_prazo');
});

test('resumo do checklist', () => {
  assert.equal(resumoChecklist([]), 'Sem checklist');
  assert.equal(resumoChecklist([it({ situacao: 'aprovado' }), it({ situacao: 'aprovado' }), it({ situacao: 'reprovado' }), it({})]), '2 aprovados · 1 reprovado · 1 a conferir');
  assert.equal(resumoChecklist([it({ situacao: 'reprovado', corrigido_em: '2026-12-10' }), it({ situacao: 'reprovado' })]), '2 reprovados (1 em aberto)');
});
