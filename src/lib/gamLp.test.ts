import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkWhatsapp, mesclarLp, mover, slideNoAr, type LpSlide } from './gamLp';

test('mesclarLp: conteúdo vazio vira o padrão com os cinco blocos', () => {
  const c = mesclarLp(null);
  assert.deepEqual(c.blocos.map(b => b.id), ['abertura', 'campanhas', 'vantagens', 'produtos', 'cadastro']);
  assert.equal(c.abertura.botao_entrar, 'Entrar');
  assert.deepEqual(c.produtos.itens, []);
});

test('mesclarLp: mantém a ordem salva, tira repetidos e completa os que faltam', () => {
  const c = mesclarLp({ blocos: [{ id: 'produtos', visivel: false }, { id: 'abertura', visivel: true }, { id: 'produtos', visivel: true }] } as any);
  assert.deepEqual(c.blocos.map(b => b.id), ['produtos', 'abertura', 'campanhas', 'vantagens', 'cadastro']);
  assert.equal(c.blocos[0].visivel, false);
});

test('mesclarLp: campo novo ausente no banco recebe o padrão', () => {
  const c = mesclarLp({ abertura: { titulo: 'Oi' } } as any);
  assert.equal(c.abertura.titulo, 'Oi');
  assert.equal(c.abertura.botao_participar, 'Quero participar');
  assert.deepEqual(c.abertura.slides, []);
});

test('slideNoAr: visível, com imagem e dentro do período', () => {
  const s: LpSlide = { id: 's', imagem: '/a.jpg', titulo: '', texto: '', botao: '', link: '', visivel: true, inicio: '2026-12-01', fim: '2026-12-31' };
  assert.equal(slideNoAr(s, '2026-11-30'), false);
  assert.equal(slideNoAr(s, '2026-12-01'), true);
  assert.equal(slideNoAr(s, '2027-01-01'), false);
  assert.equal(slideNoAr({ ...s, imagem: null }, '2026-12-10'), false);
  assert.equal(slideNoAr({ ...s, visivel: false }, '2026-12-10'), false);
  assert.equal(slideNoAr({ ...s, inicio: null, fim: null }, '2030-01-01'), true);
});

test('linkWhatsapp: só com número válido', () => {
  assert.equal(linkWhatsapp('+55 82 98109-6793'), 'https://wa.me/5582981096793');
  assert.equal(linkWhatsapp('123'), null);
  assert.equal(linkWhatsapp('5582981096793', 'Olá'), 'https://wa.me/5582981096793?text=Ol%C3%A1');
});

test('mover: troca com o vizinho e ignora as pontas', () => {
  assert.deepEqual(mover([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(mover([1, 2, 3], 0, -1), [1, 2, 3]);
  assert.deepEqual(mover([1, 2, 3], 2, 1), [1, 2, 3]);
});
