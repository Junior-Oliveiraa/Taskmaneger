import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  atrasada, contarTratativas, filtrarTratativas, horasPorExtenso, indicadoresCliente, montarLinhaDoTempo, ordenarRegras,
  ordenarTratativas, prazoRelativo, regraAplicavel, resumirPorCliente, valorResposta,
  type HistoricoCliente, type RegraTratativa, type TratativaSc,
} from './scTratativa';

const AGORA = new Date('2026-12-13T12:00:00Z').getTime();
const h = (horas: number) => new Date(AGORA + horas * 3_600_000).toISOString();

const regra = (id: string, emp: number | null, fase: RegraTratativa['fase']): RegraTratativa =>
  ({ id, idempreendimento_cv: emp, fase, responsavel: 'u', avisar: [], prazo_horas: 48 });

test('regraAplicavel: empreendimento + fase > empreendimento > fase > padrão', () => {
  const regras = [regra('padrao', null, null), regra('fase', null, 'obra'), regra('emp', 1, null), regra('ambos', 1, 'obra')];
  assert.equal(regraAplicavel(regras, 1, 'obra')?.id, 'ambos');
  assert.equal(regraAplicavel(regras, 1, 'compra')?.id, 'emp');
  assert.equal(regraAplicavel(regras, 2, 'obra')?.id, 'fase');
  assert.equal(regraAplicavel(regras, 2, 'compra')?.id, 'padrao');
  assert.equal(regraAplicavel(regras, null, null)?.id, 'padrao');
  assert.equal(regraAplicavel(regras.filter(r => r.id !== 'emp' && r.id !== 'ambos'), 1, 'obra')?.id, 'fase');
});

test('ordenarRegras: padrão primeiro, depois empreendimento e fase', () => {
  const nomes: Record<number, string> = { 1: 'Bela Vista', 2: 'Alto' };
  const lista = ordenarRegras([regra('b', 1, null), regra('c', null, 'vistoria'), regra('a', 2, 'obra'), regra('p', null, null), regra('d', 2, 'compra')],
    id => nomes[id]);
  assert.deepEqual(lista.map(r => r.id), ['p', 'c', 'd', 'a', 'b']);
});

test('horasPorExtenso', () => {
  assert.equal(horasPorExtenso(1), '1 hora');
  assert.equal(horasPorExtenso(48), '48 horas');
  assert.equal(horasPorExtenso(72), '3 dias');
  assert.equal(horasPorExtenso(80), '3 dias e 8 horas');
});

test('atraso e prazo relativo', () => {
  assert.equal(atrasada({ status: 'aberta', prazo: h(-1) }, AGORA), true);
  assert.equal(atrasada({ status: 'resolvida', prazo: h(-1) }, AGORA), false);
  assert.equal(atrasada({ status: 'em_andamento', prazo: h(2) }, AGORA), false);
  assert.equal(prazoRelativo({ status: 'aberta', prazo: h(5) }, AGORA), 'vence em 5 h');
  assert.equal(prazoRelativo({ status: 'aberta', prazo: h(0.2) }, AGORA), 'vence em 1 h');
  assert.equal(prazoRelativo({ status: 'aberta', prazo: h(-72) }, AGORA), 'venceu há 3 dias');
  assert.equal(prazoRelativo({ status: 'resolvida', prazo: h(-72) }, AGORA), '');
});

type T = Pick<TratativaSc, 'status' | 'prazo' | 'responsavel' | 'idempreendimento_cv' | 'resolvida_em' | 'aberta_em'> & { id: string };
const lista: T[] = [
  { id: 'a', status: 'aberta', prazo: h(-2), responsavel: 'eu', idempreendimento_cv: 1, resolvida_em: null, aberta_em: h(-50) },
  { id: 'b', status: 'em_andamento', prazo: h(10), responsavel: 'outro', idempreendimento_cv: 2, resolvida_em: null, aberta_em: h(-38) },
  { id: 'c', status: 'resolvida', prazo: h(-100), responsavel: 'eu', idempreendimento_cv: 1, resolvida_em: h(-5), aberta_em: h(-150) },
  { id: 'd', status: 'resolvida', prazo: h(-90), responsavel: null, idempreendimento_cv: 1, resolvida_em: h(-1), aberta_em: h(-140) },
  { id: 'e', status: 'aberta', prazo: h(1), responsavel: null, idempreendimento_cv: 1, resolvida_em: null, aberta_em: h(-47) },
];

test('filtrar e contar tratativas', () => {
  const ids = (f: Parameters<typeof filtrarTratativas>[1], emp?: number) => filtrarTratativas(lista, f, 'eu', AGORA, emp).map(t => t.id);
  assert.deepEqual(ids('pendentes'), ['a', 'b', 'e']);
  assert.deepEqual(ids('atrasadas'), ['a']);
  assert.deepEqual(ids('minhas'), ['a']);
  assert.deepEqual(ids('resolvidas'), ['c', 'd']);
  assert.deepEqual(ids('pendentes', 1), ['a', 'e']);
  assert.deepEqual(filtrarTratativas(lista, 'minhas', null, AGORA), []);
  assert.deepEqual(contarTratativas(lista, 'eu', AGORA), { pendentes: 3, atrasadas: 1, minhas: 1, resolvidas: 2, todas: 5 });
});

test('ordenar: pendentes pelo prazo, resolvidas das mais recentes', () => {
  assert.deepEqual(ordenarTratativas(lista).map(t => t.id), ['a', 'e', 'b', 'd', 'c']);
});

test('resumirPorCliente: última resposta e tratativas pendentes', () => {
  const m = resumirPorCliente([
    { idpessoa_cv: 1, indicador: 'nps', nota: 9, sentimento: 'positivo', respondido_em: '2026-10-01T10:00:00Z' },
    { idpessoa_cv: 1, indicador: 'csat', nota: 2, sentimento: 'negativo', respondido_em: '2026-11-01T10:00:00Z' },
    { idpessoa_cv: 2, indicador: 'nps', nota: 7, sentimento: 'neutro', respondido_em: '2026-11-01T10:00:00Z' },
    { idpessoa_cv: null, indicador: 'nps', nota: 1, sentimento: 'negativo', respondido_em: '2026-11-01T10:00:00Z' },
  ], [{ idpessoa_cv: 1, status: 'aberta' }, { idpessoa_cv: 1, status: 'resolvida' }, { idpessoa_cv: 3, status: 'em_andamento' }]);
  assert.equal(m.get(1)?.ultima?.nota, 2);
  assert.equal(m.get(1)?.respostas, 2);
  assert.equal(m.get(1)?.tratativasPendentes, 1);
  assert.equal(m.get(2)?.tratativasPendentes, 0);
  assert.equal(m.get(3)?.ultima, null);
  assert.equal(m.get(3)?.tratativasPendentes, 1);
});

test('indicadoresCliente: escalas separadas, taxa de resposta', () => {
  const r = indicadoresCliente([
    { respondido_em: '2026-10-01', sc_respostas: [{ indicador: 'nps', nota: 6, sentimento: 'negativo', respondido_em: '2026-10-01' }] },
    { respondido_em: '2026-11-01', sc_respostas: [{ indicador: 'nps', nota: 9, sentimento: 'positivo', respondido_em: '2026-11-01' }] },
    { respondido_em: '2026-11-05', sc_respostas: [{ indicador: 'csat', nota: 4, sentimento: 'positivo', respondido_em: '2026-11-05' }] },
    { respondido_em: null, sc_respostas: [] },
  ]);
  assert.equal(r.recebidas, 4);
  assert.equal(r.respondidas, 3);
  assert.equal(r.taxa, 75);
  assert.deepEqual(r.porIndicador.map(i => [i.indicador, i.ultima, i.media, i.qtd]), [['nps', 9, 7.5, 2], ['csat', 4, 4, 1]]);
  assert.equal(indicadoresCliente([]).taxa, null);
});

test('valorResposta', () => {
  assert.equal(valorResposta('sim_nao', 'nao'), 'Não');
  assert.equal(valorResposta('multipla', ['A', 'B']), 'A, B');
  assert.equal(valorResposta('texto', ''), '—');
});

test('montarLinhaDoTempo: junta tudo, do mais recente ao mais antigo', () => {
  const hist: HistoricoCliente = {
    convites: [{
      id: 'c1', pesquisa_id: 'p1', idreserva_cv: 10, evento: 'contrato', origem: 'automatico', criado_em: '2026-11-01T10:00:00Z',
      sc_mensagens: [{ tipo: 'convite', destino: 'a@x.com', enviada_em: '2026-11-01T10:05:00Z', aberta_em: '2026-11-01T11:00:00Z', clicada_em: null, falha_em: null }],
      sc_respostas: [{
        id: 'r1', indicador: 'nps', nota: 3, sentimento: 'negativo', motivo: 'Atraso', respondido_em: '2026-11-01T11:05:00Z',
        respostas: [
          { id: 'nota', tipo: 'nps', titulo: 'Nota', valor: 3 },
          { id: 'q1', tipo: 'sim_nao', titulo: 'Recomendaria?', valor: 'nao' },
          { id: 'motivo', tipo: 'texto', titulo: 'Motivo', valor: 'Atraso' },
        ],
        sc_indicacoes: [], sc_depoimentos: [],
      }],
    }],
    tratativas: [{ id: 't1', pesquisa_id: 'p1', sc_tratativa_notas: [
      { id: 'n1', tratativa_id: 't1', tipo: 'abertura', texto: 'Aberta automaticamente pela nota 3.', autor: null, criada_em: '2026-11-01T11:05:01Z' },
      { id: 'n2', tratativa_id: 't1', tipo: 'nota', texto: 'Liguei.', autor: 'u1', criada_em: '2026-11-02T09:00:00Z' },
    ] }],
    alteracoes: [{ id: 'a1', em: '2026-10-20T10:00:00Z', texto: 'E-mail: vazio → a@x.com', usuario: 'Ana' }],
    visitas: [{ id: 'v1', data: '2026-10-25', empreendimento: 'Bela Vista' }],
    descadastrado_em: null,
  };
  const ev = montarLinhaDoTempo(hist, {
    pesquisa: () => 'Compra', unidade: () => 'Bela Vista · 101', usuario: id => (id === 'u1' ? 'Bia' : '?'), evento: () => 'Contrato',
  });
  assert.deepEqual(ev.map(e => e.tipo), ['tratativa', 'tratativa', 'resposta', 'abriu', 'email', 'convite', 'visita', 'alteracao']);
  const resp = ev.find(e => e.tipo === 'resposta')!;
  assert.equal(resp.titulo, 'Respondeu Compra: nota 3 (NPS)');
  assert.equal(resp.sentimento, 'negativo');
  assert.deepEqual(resp.respostas, [{ titulo: 'Recomendaria?', valor: 'Não' }]);
  assert.equal(ev[0].detalhe, 'Liguei. · Bia');
  assert.equal(ev[1].detalhe, 'Aberta automaticamente pela nota 3. · automático');
  assert.equal(ev.find(e => e.tipo === 'convite')!.detalhe, 'Contrato · Bela Vista · 101 · automático');
});
