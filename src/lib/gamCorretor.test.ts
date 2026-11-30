import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpfValido, formatarCpf, emailDeLogin, ehImobiliariaAutonomo, papelPeloCv, nomeProprio } from './gamCorretor';

test('cpfValido confere os dígitos verificadores', () => {
  assert.equal(cpfValido('529.982.247-25'), true);
  assert.equal(cpfValido('52998224725'), true);
  assert.equal(cpfValido('52998224724'), false);
  assert.equal(cpfValido('111.111.111-11'), false);
  assert.equal(cpfValido('12.345.678/0001-90'), false); // CNPJ
  assert.equal(cpfValido(''), false);
  assert.equal(cpfValido(null), false);
});

test('formatarCpf formata inclusive durante a digitação', () => {
  assert.equal(formatarCpf('52998224725'), '529.982.247-25');
  assert.equal(formatarCpf('5299'), '529.9');
  assert.equal(formatarCpf('5299822'), '529.982.2');
  assert.equal(formatarCpf('529982247259999'), '529.982.247-25');
});

test('emailDeLogin usa só os dígitos do CPF', () => {
  assert.equal(emailDeLogin('529.982.247-25'), '52998224725@parceiros.invalid');
});

test('ehImobiliariaAutonomo reconhece os rótulos do CV', () => {
  assert.equal(ehImobiliariaAutonomo('Autônomo'), true);
  assert.equal(ehImobiliariaAutonomo('AUTONOMA'), true);
  assert.equal(ehImobiliariaAutonomo(' autonomo '), true);
  assert.equal(ehImobiliariaAutonomo('Autônomo Imóveis Ltda'), false);
  assert.equal(ehImobiliariaAutonomo(null), false);
});

test('papelPeloCv: diretor é dono, gerente é gerente, demais corretor', () => {
  const imob = { gerente_cpf: '111.444.777-35', diretor_cpf: '529.982.247-25' };
  assert.equal(papelPeloCv('52998224725', imob), 'dono');
  assert.equal(papelPeloCv('11144477735', imob), 'gerente');
  assert.equal(papelPeloCv('12345678909', imob), 'corretor');
  assert.equal(papelPeloCv('52998224725', null), 'corretor');
  assert.equal(papelPeloCv('', { gerente_cpf: '', diretor_cpf: '' }), 'corretor');
});

test('nomeProprio deixa só as iniciais maiúsculas', () => {
  assert.equal(nomeProprio('DOMINAX EMPREENDIMENTOS IMOBILIARIOS LTDA'), 'Dominax Empreendimentos Imobiliarios Ltda');
  assert.equal(nomeProprio('ALM IMÓVEIS'), 'Alm Imóveis');
  assert.equal(nomeProprio('RE/MAX Prime Lançamentos'), 'Re/Max Prime Lançamentos');
  assert.equal(nomeProprio('Imobiliária Lopes Maceió'), 'Imobiliária Lopes Maceió');
  assert.equal(nomeProprio('  CASA  DE   IMÓVEIS E CIA '), 'Casa de Imóveis e Cia');
  assert.equal(nomeProprio('DA SILVA IMÓVEIS'), 'Da Silva Imóveis');
  assert.equal(nomeProprio(null), '');
});
