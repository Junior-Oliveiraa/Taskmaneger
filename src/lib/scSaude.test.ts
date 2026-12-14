import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularSaude, cobertura, contarFaixas, diasDesde, faixaDaNota, ordenarPorContato, ultimoContatoPorPessoa, type EntradaSaude } from './scSaude';

const AGORA = new Date('2026-12-13T15:00:00Z').getTime();
const vazio = (p: Partial<EntradaSaude> = {}): EntradaSaude => ({
  hoje: '2026-12-13', agora: AGORA, respostas: [], tratativas: [], combinados: [], reservas: [], itens: [], ...p,
});
const resp = (indicador: 'nps' | 'csat' | 'ces', nota: number, em = '2026-12-01T12:00:00Z') =>
  ({ indicador, nota, sentimento: 'positivo' as const, respondido_em: em });

test('faixas nos limites', () => {
  assert.deepEqual([100, 80, 79, 60, 59, 40, 39, 0].map(faixaDaNota), ['saudavel', 'saudavel', 'atencao', 'atencao', 'risco', 'risco', 'critico', 'critico']);
});

test('sem nenhum dado: sem dados suficientes, e não é nota baixa', () => {
  const s = calcularSaude(vazio());
  assert.equal(s.nota, null);
  assert.equal(s.faixa, 'sem_dados');
  assert.equal(s.pesoDisponivel, 0);
  assert.equal(s.principais.length, 0);
});

test('só satisfação (peso 30 < 50): ainda sem dados suficientes', () => {
  const s = calcularSaude(vazio({ respostas: [resp('nps', 10)] }));
  assert.equal(s.pesoDisponivel, 30);
  assert.equal(s.faixa, 'sem_dados');
});

test('peso redistribuído: satisfação, tratativas e prazos (peso 75) todos 100 → nota 100', () => {
  const s = calcularSaude(vazio({
    respostas: [resp('nps', 10)],
    tratativas: [{ status: 'resolvida', prazo: '2026-12-05T00:00:00Z', resolvida_em: '2026-12-04T00:00:00Z', sentimento: 'negativo' }],
  }));
  assert.equal(s.pesoDisponivel, 75);
  assert.equal(s.nota, 100);
  assert.equal(s.faixa, 'saudavel');
  const soma = s.fatores.reduce((a, f) => a + f.pesoEfetivo, 0);
  assert.ok(Math.abs(soma - 100) < 1e-9);
});

test('ausência de resposta ou de tratativa não derruba a nota', () => {
  const base = vazio({
    respostas: [resp('nps', 9)],
    reservas: [{ distrato: false, encerrada: false, data_chaves: '2026-10-01', prevista: '2026-10-10' }],
    itens: [{ situacao: 'aprovado', prazo_correcao: null, corrigido_em: null }],
  });
  const s = calcularSaude(base);
  assert.equal(s.fatores.find(f => f.id === 'tratativas')?.nota, null);
  assert.equal(s.nota, Math.round((90 * 30 + 100 * 20 + 100 * 15) / 65));
});

test('escalas convertidas: CSAT 5 = 100, CES 1 = 0, usa a última de cada indicador', () => {
  const s = calcularSaude(vazio({ respostas: [resp('csat', 1, '2026-01-01T00:00:00Z'), resp('csat', 5), resp('ces', 7)] }));
  assert.equal(s.fatores.find(f => f.id === 'satisfacao')?.nota, 100);
  assert.equal(calcularSaude(vazio({ respostas: [resp('ces', 1)] })).fatores[0].nota, 0);
});

test('tratativas: aberta -20, vencida -30 a mais, reabertura -10', () => {
  const t = (p: object) => ({ status: 'aberta', prazo: '2026-12-20T00:00:00Z', resolvida_em: null, sentimento: 'neutro' as const, ...p });
  const f = (ts: object[]) => calcularSaude(vazio({ tratativas: ts as never })).fatores.find(x => x.id === 'tratativas')?.nota;
  assert.equal(f([t({})]), 80);
  assert.equal(f([t({ prazo: '2026-12-10T00:00:00Z' })]), 50);
  assert.equal(f([t({ status: 'resolvida', reaberturas: 2, resolvida_em: '2026-12-01T00:00:00Z' })]), 80);
  assert.equal(f([t({}), t({}), t({}), t({}), t({}), t({})]), 0);
});

test('prazos: tratativa no prazo, combinado vencido, entrega atrasada, item corrigido fora do prazo', () => {
  const s = calcularSaude(vazio({
    tratativas: [{ status: 'resolvida', prazo: '2026-12-05T00:00:00Z', resolvida_em: '2026-12-04T00:00:00Z', sentimento: 'neutro' }],
    combinados: [{ ate: '2026-12-01', resolvida: false }, { ate: '2026-12-20', resolvida: false }],
    reservas: [{ distrato: false, encerrada: false, data_chaves: '2026-11-20', prevista: '2026-11-10' }],
    itens: [{ situacao: 'reprovado', prazo_correcao: '2026-12-05', corrigido_em: '2026-12-04' }],
  }));
  // cumpridos: tratativa, item = 2; quebrados: combinado vencido, entrega atrasada = 2
  assert.equal(s.fatores.find(f => f.id === 'prazos')?.nota, 50);
});

test('qualidade: item reprovado já corrigido conta como ok', () => {
  const s = calcularSaude(vazio({ itens: [
    { situacao: 'aprovado', prazo_correcao: null, corrigido_em: null },
    { situacao: 'reprovado', prazo_correcao: '2026-12-20', corrigido_em: '2026-12-10' },
    { situacao: 'reprovado', prazo_correcao: '2026-12-20', corrigido_em: null },
    { situacao: 'pendente', prazo_correcao: null, corrigido_em: null },
  ] }));
  assert.equal(s.fatores.find(f => f.id === 'qualidade')?.nota, 67);
});

test('financeiro sem fonte fica sem dado; com fonte entra com peso 10', () => {
  assert.equal(calcularSaude(vazio()).fatores.find(f => f.id === 'financeiro')?.nota, null);
  const s = calcularSaude(vazio({ respostas: [resp('nps', 10)], tratativas: [{ status: 'resolvida', prazo: '2026-12-05T00:00:00Z', resolvida_em: '2026-12-04T00:00:00Z', sentimento: 'neutro' }], financeiro: 0 }));
  assert.equal(s.pesoDisponivel, 85);
  assert.equal(s.nota, Math.round((100 * 30 + 100 * 25 + 100 * 20) / 85));
});

test('crítico: distrato ou detrator com tratativa vencida, mesmo com nota alta ou sem dados', () => {
  const a = calcularSaude(vazio({ reservas: [{ distrato: true, encerrada: true, data_chaves: null, prevista: null }] }));
  assert.equal(a.faixa, 'critico');
  assert.match(a.critico ?? '', /Distrato/);
  const b = calcularSaude(vazio({
    respostas: [resp('nps', 10)],
    tratativas: [{ status: 'aberta', prazo: '2026-12-10T00:00:00Z', resolvida_em: null, sentimento: 'negativo' }],
    itens: [{ situacao: 'aprovado', prazo_correcao: null, corrigido_em: null }],
  }));
  assert.equal(b.faixa, 'critico');
  assert.match(b.critico ?? '', /Detrator/);
  const c = calcularSaude(vazio({ tratativas: [{ status: 'aberta', prazo: '2026-12-10T00:00:00Z', resolvida_em: null, sentimento: 'neutro' }] }));
  assert.equal(c.critico, null);
});

test('principais: os 3 fatores que mais puxaram para baixo', () => {
  const s = calcularSaude(vazio({
    respostas: [resp('nps', 10)],
    tratativas: [{ status: 'aberta', prazo: '2026-12-20T00:00:00Z', resolvida_em: null, sentimento: 'neutro' }],
    itens: [{ situacao: 'reprovado', prazo_correcao: '2026-12-20', corrigido_em: null }],
    reservas: [{ distrato: false, encerrada: false, data_chaves: '2026-11-20', prevista: '2026-11-10' }],
  }));
  assert.equal(s.principais.length, 3);
  assert.deepEqual(s.principais.map(f => f.id), ['prazos', 'qualidade', 'tratativas']);
  assert.ok(!s.principais.some(f => f.id === 'satisfacao'));
});

test('contagem por faixa', () => {
  assert.deepEqual(contarFaixas([{ faixa: 'saudavel' }, { faixa: 'saudavel' }, { faixa: 'sem_dados' }]), { saudavel: 2, atencao: 0, risco: 0, critico: 0, sem_dados: 1 });
});

import { saudePorCliente, type DadosSaude } from './scSaude';

test('saudePorCliente: monta por pessoa com suas unidades, tratativas e inspeções', () => {
  const d: DadosSaude = {
    hoje: '2026-12-13', agora: AGORA,
    respostas: [{ idpessoa_cv: 1, indicador: 'nps', nota: 10, sentimento: 'positivo', respondido_em: '2026-12-01T00:00:00Z' }, { idpessoa_cv: 2, indicador: 'nps', nota: 0, sentimento: 'negativo', respondido_em: '2026-12-01T00:00:00Z' }],
    tratativas: [{ id: 't1', idpessoa_cv: 2, status: 'aberta', prazo: '2026-12-10T00:00:00Z', resolvida_em: null, sentimento: 'negativo' }],
    combinados: [{ tratativa_id: 't1', combinado_ate: '2026-12-05' }],
    vinculos: [
      { idreserva_cv: 10, idpessoa_cv: 1, papel: 'titular', ativo_cv: true },
      { idreserva_cv: 20, idpessoa_cv: 2, papel: 'titular', ativo_cv: true },
      { idreserva_cv: 20, idpessoa_cv: 3, papel: 'ex_titular', ativo_cv: false },
    ],
    reservas: [
      { idreserva_cv: 10, idempreendimento_cv: 100, distrato: false, data_cancelamento: null, ativo_cv: true, data_chaves: null },
      { idreserva_cv: 20, idempreendimento_cv: 100, distrato: false, data_cancelamento: null, ativo_cv: true, data_chaves: null },
    ],
    previstaPorEmp: new Map([[100, '2026-12-31']]),
    inspecoes: [{ idreserva_cv: 10, status: 'realizada', sc_inspecao_itens: [{ situacao: 'aprovado', prazo_correcao: null, corrigido_em: null }] }],
  };
  const m = saudePorCliente(d);
  assert.deepEqual([...m.keys()].sort(), [1, 2]);
  assert.equal(m.get(1)?.faixa, 'sem_dados'); // satisfação 30 + qualidade 15 = 45 < 50
  assert.equal(m.get(2)?.faixa, 'critico');
  assert.match(m.get(2)?.critico ?? '', /Detrator/);
});

import { planoVencido, semPlano, type SaudeCliente } from './scSaude';

test('plano de ação: só em risco/crítico sem plano aberto; críticos primeiro', () => {
  const s = (faixa: SaudeCliente['faixa'], nota: number | null) => ({ faixa, nota }) as SaudeCliente;
  const m = new Map([[1, s('risco', 55)], [2, s('critico', 90)], [3, s('saudavel', 90)], [4, s('risco', 41)], [5, s('critico', 10)], [6, s('sem_dados', null)]]);
  assert.deepEqual(semPlano(m, []), [5, 2, 4, 1]);
  assert.deepEqual(semPlano(m, [{ idpessoa_cv: 5, status: 'aberta' }, { idpessoa_cv: 4, status: 'concluida' }]), [2, 4, 1]);
});

test('plano vencido: só o aberto com prazo passado', () => {
  assert.equal(planoVencido({ status: 'aberta', prazo: '2026-12-12' }, '2026-12-13'), true);
  assert.equal(planoVencido({ status: 'aberta', prazo: '2026-12-13' }, '2026-12-13'), false);
  assert.equal(planoVencido({ status: 'concluida', prazo: '2026-12-01' }, '2026-12-13'), false);
});

test('cobertura da carteira', () => {
  const c = cobertura({ saudavel: 6, atencao: 6, risco: 5, critico: 28, sem_dados: 417 });
  assert.deepEqual(c, { total: 462, avaliados: 45, pct: 10, criticosPct: 62 });
  assert.deepEqual(cobertura({ saudavel: 0, atencao: 0, risco: 0, critico: 0, sem_dados: 0 }), { total: 0, avaliados: 0, pct: 0, criticosPct: 0 });
});

test('último contato por cliente e ordem da fila', () => {
  const ultimo = ultimoContatoPorPessoa(
    [
      { tratativa_id: 't1', em: '2026-11-01T10:00:00Z' },
      { tratativa_id: 't1', em: '2026-12-01T10:00:00Z' },
      { tratativa_id: 't2', em: '2026-11-20T10:00:00Z' },
      { tratativa_id: 'sem-dono', em: '2026-12-10T10:00:00Z' },
    ],
    [{ id: 't1', idpessoa_cv: 1 }, { id: 't2', idpessoa_cv: 2 }, { id: 'sem-dono', idpessoa_cv: null }],
  );
  assert.equal(ultimo.get(1), '2026-12-01T10:00:00Z');
  assert.equal(ultimo.get(2), '2026-11-20T10:00:00Z');
  assert.equal(ultimo.size, 2);
  assert.equal(diasDesde('2026-12-01T10:00:00Z', AGORA), 12);
  assert.equal(diasDesde('2026-12-20T10:00:00Z', AGORA), 0);
  const saude = new Map([
    [1, { faixa: 'critico' as const, nota: 30 }], [2, { faixa: 'risco' as const, nota: 50 }],
    [3, { faixa: 'risco' as const, nota: 45 }], [4, { faixa: 'critico' as const, nota: 20 }],
  ]);
  // Sem contato registrado primeiro (crítico antes); depois o contato mais antigo.
  assert.deepEqual(ordenarPorContato([1, 2, 3, 4], ultimo, saude), [4, 3, 2, 1]);
});
