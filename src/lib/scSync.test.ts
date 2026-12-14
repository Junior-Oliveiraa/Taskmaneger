import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agruparDuplicados, duracaoSync, semContato } from './scSync';

const c = (p: Partial<Parameters<typeof semContato>[0]>) => ({ email_cv: null, email_manual: null, celular_cv: null, celular_manual: null, telefone_cv: null, ...p });

test('sem contato: só quando não há e-mail, celular nem telefone', () => {
  assert.equal(semContato(c({})), true);
  assert.equal(semContato(c({ email_cv: '  ' })), true);
  assert.equal(semContato(c({ email_manual: 'a@b.com' })), false);
  assert.equal(semContato(c({ celular_cv: '11999999999' })), false);
  assert.equal(semContato(c({ telefone_cv: '1133334444' })), false);
});

test('duplicados: o mesmo grupo de pessoas vira uma linha com os motivos somados', () => {
  const g = agruparDuplicados([
    { motivo: 'e-mail', idpessoas: [3, 1] }, { motivo: 'celular', idpessoas: [1, 3] }, { motivo: 'nome', idpessoas: [5, 6] }, { motivo: 'e-mail', idpessoas: [1, 3] },
  ]);
  assert.deepEqual(g, [{ motivo: 'e-mail + celular', idpessoas: [1, 3] }, { motivo: 'nome', idpessoas: [5, 6] }]);
});

test('duração da sincronização', () => {
  assert.equal(duracaoSync({ iniciado_em: '2026-12-13T10:00:00Z', concluido_em: '2026-12-13T10:00:42Z' }), '42 s');
  assert.equal(duracaoSync({ iniciado_em: '2026-12-13T10:00:00Z', concluido_em: '2026-12-13T10:02:05Z' }), '2 min 5 s');
  assert.equal(duracaoSync({ iniciado_em: '2026-12-13T10:00:00Z', concluido_em: null }), '');
});
