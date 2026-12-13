import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contatosPorPessoa, dia, documento, ehDoPosVenda, montarCarga, telefone } from '../../supabase/functions/sc-cvcrm-sync/transform';

test('dia: aceita aaaa-mm-dd e dd/mm/aaaa; datas zeradas viram nulo', () => {
  assert.equal(dia('2026-10-22 09:51:03'), '2026-10-22');
  assert.equal(dia('01/02/2027'), '2027-02-01');
  assert.equal(dia('0000-00-00'), null);
  assert.equal(dia(''), null);
  assert.equal(dia(null), null);
});

test('telefone: normaliza para DDI 55 e recusa número curto', () => {
  assert.equal(telefone('(82) 99999-8888'), '5582999998888');
  assert.equal(telefone('+55 82 99999-8888'), '5582999998888');
  assert.equal(telefone('55999998888'), '5555999998888'); // DDD 55 sem DDI
  assert.equal(telefone('8299998888'), '558299998888');
  assert.equal(telefone('99998888'), null);
});

test('documento: só dígitos de CPF ou CNPJ', () => {
  assert.deepEqual(documento('529.982.247-25'), { documento: '52998224725', tipo: 'PF' });
  assert.deepEqual(documento('12.345.678/0001-90'), { documento: '12345678000190', tipo: 'PJ' });
  assert.deepEqual(documento('123'), { documento: null, tipo: null });
});

test('contatos: o mais recente vale; campo vazio mantém o anterior; inativo é ignorado', () => {
  const m = contatosPorPessoa([
    { idpessoa: 7, referencia_data: '2025-01-01 10:00:00', email: 'velho@ex.com', celular: '82999990000' },
    { idpessoa: 7, referencia_data: '2026-01-01 10:00:00', email: '', celular: '82988887777' },
    { idpessoa: 7, referencia_data: '2027-01-01 10:00:00', email: 'apagado@ex.com', ativo: 'N' },
    { idpessoa: 8, email: 'NAO-E-EMAIL' },
  ]);
  assert.deepEqual(m.get(7), { email: 'velho@ex.com', celular: '5582988887777', telefone: null });
  assert.deepEqual(m.get(8), { email: null, celular: null, telefone: null });
});

test('contatos: celular cadastrado no campo telefone vale como celular; fixo não', () => {
  const m = contatosPorPessoa([
    { idpessoa: 1, telefone: '(82) 99999-8888' },
    { idpessoa: 2, telefone: '(82) 3333-4444' },
    { idpessoa: 3, telefone: '(82) 99999-8888', celular: '(82) 98888-7777' },
  ]);
  assert.equal(m.get(1)!.celular, '5582999998888');
  assert.equal(m.get(2)!.celular, null);
  assert.equal(m.get(2)!.telefone, '558233334444');
  assert.equal(m.get(3)!.celular, '5582988887777');
});

test('ehDoPosVenda: venda, distrato ou já na base', () => {
  const vazio = new Set<string>();
  assert.equal(ehDoPosVenda({ idreserva: 1 }, new Set(['1']), vazio, vazio), true);
  assert.equal(ehDoPosVenda({ idreserva: 1 }, vazio, new Set(['1']), vazio), true);
  assert.equal(ehDoPosVenda({ idreserva: 1 }, vazio, vazio, new Set(['1'])), true);
  assert.equal(ehDoPosVenda({ idreserva: 1, venda: 'S' }, vazio, vazio, vazio), true);
  assert.equal(ehDoPosVenda({ idreserva: 1, data_venda: '2026-01-01' }, vazio, vazio, vazio), true);
  assert.equal(ehDoPosVenda({ idreserva: 1, venda: 'N' }, vazio, vazio, vazio), false);
});

test('montarCarga: titular, associados, contatos e distrato', () => {
  const carga = montarCarga(
    [
      { idreserva: 1, idempreendimento: 10, empreendimento: 'Rivage', bloco: 'A', unidade: '101', idunidade: 100,
        idcliente: 7, cliente: 'Maria  Souza', documento_cliente: '529.982.247-25', email: 'MARIA@EX.COM',
        situacao: 'Vendida', data_contrato: '2026-01-15 00:00:00', ativo: 'S' },
      { idreserva: 2, idempreendimento: 10, empreendimento: 'Rivage', unidade: '102', idcliente: 9, cliente: 'Pedro',
        situacao: 'Distrato' },
      // Reserva que não virou venda: fica de fora.
      { idreserva: 3, idempreendimento: 10, empreendimento: 'Rivage', idcliente: 11, cliente: 'Lead', venda: 'N' },
    ],
    [{ idreserva: 1, data_venda: '2026-01-10' }],
    [{ idreserva: 2, situacao_data: '2026-06-01 10:00:00' }],
    [
      { idreserva: 1, idpessoa: 8, nome: 'João Souza', documento: '111.444.777-35', tipo_associacao: 'Cônjuge' },
      { idreserva: 1, idpessoa: 7, nome: 'Maria Souza' }, // titular repetido
      { idreserva: 3, idpessoa: 12, nome: 'Fora' },        // reserva fora da carga
    ],
    [{ idpessoa: 7, celular: '82999998888' }, { idpessoa: 8, email: 'joao@ex.com' }],
  );

  assert.deepEqual(carga.reservas.map(r => r.idreserva_cv), [1, 2]);
  const r1 = carga.reservas[0];
  assert.equal(r1.data_venda, '2026-01-10');
  assert.equal(r1.data_contrato, '2026-01-15');
  assert.equal(r1.distrato, false);
  const r2 = carga.reservas[1];
  assert.equal(r2.distrato, true);
  assert.equal(r2.data_distrato, '2026-06-01');

  const maria = carga.pessoas.find(p => p.idpessoa_cv === 7)!;
  assert.equal(maria.nome, 'Maria Souza');
  assert.equal(maria.documento, '52998224725');
  assert.equal(maria.email_cv, 'maria@ex.com'); // e-mail da reserva quando o contato não tem
  assert.equal(maria.celular_cv, '5582999998888');
  assert.equal(carga.pessoas.some(p => p.idpessoa_cv === 12), false);

  assert.deepEqual(
    carga.vinculos.map(v => `${v.idreserva_cv}/${v.idpessoa_cv}/${v.papel}`).sort(),
    ['1/7/titular', '1/8/associado', '2/9/titular'],
  );
  assert.equal(carga.vinculos.find(v => v.idpessoa_cv === 8)!.tipo_associacao, 'Cônjuge');
  // Nenhum campo de vistoria ou chaves sai da sincronização.
  assert.equal('data_vistoria' in r1, false);
  assert.equal('data_chaves' in r1, false);

  assert.deepEqual(carga.estatisticas, {
    reservas: 2, reservas_ativas: 1, distratos: 1, clientes: 2, associados: 1, sem_email: 1, sem_celular: 2, empreendimentos: 1,
  });
});
