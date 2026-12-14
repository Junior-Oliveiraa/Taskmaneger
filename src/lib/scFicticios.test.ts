import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseSemFicticios, ehFicticio, semFicticios } from './scFicticios';

test('ehFicticio: qualquer id negativo; nulos e positivos são reais', () => {
  assert.equal(ehFicticio(-1), true);
  assert.equal(ehFicticio(10, null, -2001), true);
  assert.equal(ehFicticio(10, null, undefined), false);
  assert.equal(ehFicticio(), false);
  assert.equal(ehFicticio(0), false);
});

test('semFicticios: esconde por padrão e mostra tudo quando pedido', () => {
  const l = [{ p: 1, e: 5 }, { p: -3, e: 5 }, { p: 2, e: -901 }];
  assert.deepEqual(semFicticios(l, false, x => [x.p, x.e]), [{ p: 1, e: 5 }]);
  assert.equal(semFicticios(l, true, x => [x.p, x.e]).length, 3);
});

test('baseSemFicticios: pessoas, reservas e vínculos', () => {
  const b = {
    pessoas: [{ idpessoa_cv: 1 }, { idpessoa_cv: -1 }],
    reservas: [{ idreserva_cv: 10, idempreendimento_cv: 5 }, { idreserva_cv: -2001, idempreendimento_cv: -901 }, { idreserva_cv: 11, idempreendimento_cv: -901 }],
    vinculos: [{ idreserva_cv: 10, idpessoa_cv: 1 }, { idreserva_cv: -2001, idpessoa_cv: -1 }, { idreserva_cv: 10, idpessoa_cv: -1 }],
  };
  const r = baseSemFicticios(b, false);
  assert.deepEqual(r.pessoas, [{ idpessoa_cv: 1 }]);
  assert.deepEqual(r.reservas.map(x => x.idreserva_cv), [10]);
  assert.deepEqual(r.vinculos, [{ idreserva_cv: 10, idpessoa_cv: 1 }]);
  assert.equal(baseSemFicticios(b, true), b);
});

test('modo "so": só os fictícios (o inverso do padrão); "reais" e "todos" valem como false e true', () => {
  const l = [{ p: 1, e: 5 }, { p: -3, e: 5 }, { p: 2, e: -901 }];
  assert.deepEqual(semFicticios(l, 'so', x => [x.p, x.e]), [{ p: -3, e: 5 }, { p: 2, e: -901 }]);
  assert.deepEqual(semFicticios(l, 'reais', x => [x.p, x.e]), [{ p: 1, e: 5 }]);
  assert.equal(semFicticios(l, 'todos', x => [x.p, x.e]).length, 3);
  const b = {
    pessoas: [{ idpessoa_cv: 1 }, { idpessoa_cv: -1 }],
    reservas: [{ idreserva_cv: 10, idempreendimento_cv: 5 }, { idreserva_cv: -2001, idempreendimento_cv: -901 }],
    vinculos: [{ idreserva_cv: 10, idpessoa_cv: 1 }, { idreserva_cv: -2001, idpessoa_cv: -1 }],
  };
  const r = baseSemFicticios(b, 'so');
  assert.deepEqual(r.pessoas, [{ idpessoa_cv: -1 }]);
  assert.deepEqual(r.reservas.map(x => x.idreserva_cv), [-2001]);
  assert.deepEqual(r.vinculos, [{ idreserva_cv: -2001, idpessoa_cv: -1 }]);
});
