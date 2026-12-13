import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dentroDoHorario, escaparHtml, inicioDoDiaBrasilia, montarEmail, type DadosEmail } from '../../supabase/functions/sc-enviar/email';

const base = (over: Partial<DadosEmail> = {}): DadosEmail => ({
  tipo: 'convite',
  mensagens: {
    assunto: 'Como foi a sua compra, {nome}?',
    texto: 'Olá, {nome}!\n\nQueremos saber da unidade {unidade} no {empreendimento}.',
    lembrete_assunto: 'Lembrete: como foi?',
    lembrete_texto: 'Ainda dá tempo, {nome}.',
    botao: 'Responder',
  },
  cor: '#123456',
  vars: { nome: 'Maria', empreendimento: 'Rivage', unidade: 'Torre A · 101' },
  link: 'https://orbit.ex/pesquisa/abc',
  sair: 'https://orbit.ex/pesquisa/sair/abc',
  expiraEm: '2026-12-28T15:00:00Z',
  empresa: 'Uchôa Empreendimentos',
  logoUrl: 'https://orbit.ex/Logo_Primaria.png',
  teste: false,
  ...over,
});

test('convite: variáveis, botão, cor, validade e descadastro', () => {
  const e = montarEmail(base());
  assert.equal(e.assunto, 'Como foi a sua compra, Maria?');
  assert.match(e.html, /Queremos saber da unidade Torre A · 101 no Rivage\./);
  assert.match(e.html, /href="https:\/\/orbit\.ex\/pesquisa\/abc"/);
  assert.match(e.html, /background:#123456/);
  assert.match(e.html, /vale até 28\/12\/2026/);
  assert.match(e.html, /pesquisa\/sair\/abc/);
  assert.match(e.texto, /Responder: https:\/\/orbit\.ex\/pesquisa\/abc/);
  assert.match(e.texto, /Não quer mais receber/);
});

test('lembrete usa os textos do lembrete; sem eles, cai no do convite', () => {
  assert.equal(montarEmail(base({ tipo: 'lembrete' })).assunto, 'Lembrete: como foi?');
  const semTexto = montarEmail(base({ tipo: 'lembrete', mensagens: { assunto: 'Oi {nome}', texto: 'Corpo' } }));
  assert.equal(semTexto.assunto, 'Lembrete: Oi Maria');
  assert.match(semTexto.html, /Corpo/);
});

test('teste: marca o assunto, avisa e não tem descadastro', () => {
  const e = montarEmail(base({ teste: true, sair: null }));
  assert.equal(e.assunto, '[Teste] Como foi a sua compra, Maria?');
  assert.match(e.html, /E-mail de teste/);
  assert.doesNotMatch(e.html, /sair/);
});

test('escapa HTML do texto e cor inválida vira o azul padrão', () => {
  const e = montarEmail(base({ cor: 'red"><script>', mensagens: { assunto: 'A', texto: '<b>oi</b> & tchau' } }));
  assert.match(e.html, /&lt;b&gt;oi&lt;\/b&gt; &amp; tchau/);
  assert.doesNotMatch(e.html, /<script>/);
  assert.match(e.html, /#0056B3/);
  assert.equal(escaparHtml(`"'`), '&quot;&#39;');
});

test('horário comercial de Brasília, só em dia útil', () => {
  // 2026-12-14 é segunda; 12:00Z = 09:00 em Brasília.
  assert.equal(dentroDoHorario(new Date('2026-12-14T12:00:00Z'), 9, 18), true);
  assert.equal(dentroDoHorario(new Date('2026-12-14T11:59:00Z'), 9, 18), false);
  assert.equal(dentroDoHorario(new Date('2026-12-14T21:00:00Z'), 9, 18), false); // 18h
  assert.equal(dentroDoHorario(new Date('2026-12-13T15:00:00Z'), 9, 18), false); // domingo
  assert.equal(inicioDoDiaBrasilia(new Date('2026-12-14T02:00:00Z')), '2026-12-13T03:00:00.000Z');
});
