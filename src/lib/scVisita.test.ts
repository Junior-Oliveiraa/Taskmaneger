import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erroDataVisita, geraConvite, presencaPadrao, resumoPresenca } from './scVisita';

test('presença padrão: realizada → presente; as demais → a confirmar', () => {
  assert.equal(presencaPadrao('realizada'), 'presente');
  assert.equal(presencaPadrao('agendada'), 'pendente');
  assert.equal(presencaPadrao('confirmada'), 'pendente');
});

test('data: futura só em agendada, confirmada ou cancelada', () => {
  assert.equal(erroDataVisita('agendada', '2026-12-20', '2026-12-13'), null);
  assert.equal(erroDataVisita('cancelada', '2026-12-20', '2026-12-13'), null);
  assert.ok(erroDataVisita('realizada', '2026-12-20', '2026-12-13'));
  assert.ok(erroDataVisita('faltou', '2026-12-20', '2026-12-13'));
  assert.equal(erroDataVisita('realizada', '2026-12-13', '2026-12-13'), null);
  assert.ok(erroDataVisita('agendada', '', '2026-12-13'));
});

test('convite só para visita realizada com cliente presente', () => {
  assert.equal(geraConvite('realizada', 'presente'), true);
  assert.equal(geraConvite('realizada', 'ausente'), false);
  assert.equal(geraConvite('realizada', 'pendente'), false);
  assert.equal(geraConvite('faltou', 'presente'), false);
  assert.equal(geraConvite('agendada', 'presente'), false);
});

test('resumo de presença', () => {
  assert.equal(resumoPresenca('realizada', [{ presenca: 'presente' }, { presenca: 'ausente' }, { presenca: 'presente' }]), '2 de 3 presentes');
  assert.equal(resumoPresenca('agendada', [{ presenca: 'pendente' }]), '1 cliente');
  assert.equal(resumoPresenca('faltou', [{ presenca: 'ausente' }, { presenca: 'ausente' }]), '0 de 2 presentes');
});
