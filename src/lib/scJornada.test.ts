import test from 'node:test';
import assert from 'node:assert/strict';
import { etapasDaFase, frasePrazo, mesmoConteudo, semJornadaAtiva, validarJornada, type Jornada, type RascunhoJornada } from './scJornada';

const jornada = (over: Partial<Jornada> = {}): Jornada => ({
  id: 'j1', nome: 'Padrão', ativa: false, ativada_em: null, empreendimentos: [10], etapas: [], ...over,
});
const rascunho = (over: Partial<RascunhoJornada> = {}): RascunhoJornada => ({
  id: null, nome: 'Nova', empreendimentos: [20], etapas: [{ pesquisa_id: 'p1', gatilho: 'contrato', prazo_dias: 7 }], ...over,
});
const nome = (id: number) => `Emp ${id}`;

test('frasePrazo: dia do fato, prazo e ciclo da obra', () => {
  assert.equal(frasePrazo('contrato', 7), '7 dias após o contrato');
  assert.equal(frasePrazo('vistoria', 1), '1 dia após a vistoria');
  assert.equal(frasePrazo('chaves', 0), 'No dia da entrega');
  assert.equal(frasePrazo('obra', 90), 'A cada 90 dias e após visita à obra');
});

test('validarJornada: nome, empreendimentos, outra jornada, repetida e prazos', () => {
  assert.equal(validarJornada(rascunho(), [], nome), null);
  assert.match(validarJornada(rascunho({ nome: '  ' }), [], nome)!, /nome/);
  assert.match(validarJornada(rascunho({ empreendimentos: [] }), [], nome)!, /empreendimento/);
  assert.equal(validarJornada(rascunho({ empreendimentos: [10] }), [jornada()], nome), 'Emp 10 já está na jornada Padrão. Tire-o de lá antes.');
  // A própria jornada não conta como "outra".
  assert.equal(validarJornada(rascunho({ id: 'j1', empreendimentos: [10] }), [jornada()], nome), null);
  const dup = [{ pesquisa_id: 'p1', gatilho: 'contrato' as const, prazo_dias: 7 }, { pesquisa_id: 'p1', gatilho: 'contrato' as const, prazo_dias: 30 }];
  assert.match(validarJornada(rascunho({ etapas: dup }), [], nome)!, /duas vezes/);
  // A mesma pesquisa em fases diferentes pode.
  assert.equal(validarJornada(rascunho({ etapas: [dup[0], { pesquisa_id: 'p1', gatilho: 'vistoria', prazo_dias: 3 }] }), [], nome), null);
  assert.match(validarJornada(rascunho({ etapas: [{ pesquisa_id: 'p2', gatilho: 'obra', prazo_dias: 20 }] }), [], nome)!, /30 a 365/);
  assert.match(validarJornada(rascunho({ etapas: [{ pesquisa_id: 'p2', gatilho: 'um_ano', prazo_dias: 800 }] }), [], nome)!, /730/);
  assert.equal(validarJornada(rascunho({ etapas: [] }), [], nome), null); // salvar sem etapa pode; ativar, não (banco)
});

test('etapasDaFase: só a fase, por prazo', () => {
  const etapas = [
    { pesquisa_id: 'a', gatilho: 'pos_entrega' as const, prazo_dias: 180 },
    { pesquisa_id: 'b', gatilho: 'contrato' as const, prazo_dias: 7 },
    { pesquisa_id: 'c', gatilho: 'pos_entrega' as const, prazo_dias: 30 },
  ];
  assert.deepEqual(etapasDaFase(etapas, 'pos_entrega').map(e => e.pesquisa_id), ['c', 'a']);
});

test('semJornadaAtiva: só jornada ativa tira o empreendimento da configuração da pesquisa', () => {
  const js = [jornada({ empreendimentos: [1, 2], ativa: true }), jornada({ id: 'j2', empreendimentos: [3] })];
  assert.deepEqual(semJornadaAtiva([1, 2, 3, 4], js), [3, 4]);
});

test('mesmoConteudo: ignora ordem e espaços do nome', () => {
  const j = jornada({ empreendimentos: [1, 2], etapas: [{ pesquisa_id: 'a', gatilho: 'contrato', prazo_dias: 7 }, { pesquisa_id: 'b', gatilho: 'obra', prazo_dias: 90 }] });
  assert.equal(mesmoConteudo({ id: 'j1', nome: ' Padrão ', empreendimentos: [2, 1], etapas: [...j.etapas].reverse() }, j), true);
  assert.equal(mesmoConteudo({ id: 'j1', nome: 'Padrão', empreendimentos: [1, 2], etapas: [{ ...j.etapas[0], prazo_dias: 8 }, j.etapas[1]] }, j), false);
  assert.equal(mesmoConteudo(rascunho(), undefined), false);
});
