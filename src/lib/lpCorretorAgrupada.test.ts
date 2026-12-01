import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AREA_KEY, colunaAreaDoMembro, montarTabelaAgrupada } from './lpCorretorAgrupada';
import { colunasUnificadas, normalizarRotulo } from './tabelaAgrupada';
import type { LpCorretorPublicColuna, LpCorretorPublicData, LpCorretorPublicUnidade } from '../types';

const config = (p: Partial<LpCorretorPublicData['config']> = {}): LpCorretorPublicData['config'] => ({
  projectId: 'x', slug: 'x', titulo: null, subtitulo: null, descricao: null, logoEmpreendimentoUrl: null,
  bannerUrl: null, imagens: [], plantas: [], fichaTecnica: [], imoveis: [], bookUrl: null, observacoes: null,
  cvcrmUrlTemplate: null, colunasLinha: [], colunaTipologia: null, atualizadoEm: '2026-12-01T00:00:00Z', ...p,
});

const un = (id: string, unidade: string, extra: Record<string, number | string> = {}, situacao: LpCorretorPublicUnidade['situacao'] = 'disponivel'): LpCorretorPublicUnidade =>
  ({ id, unidade, imovel: null, valorTabela: 100, situacao, descricao: null, camposExtra: extra, calculados: {} });

const membro = (id: string, nome: string, colunas: LpCorretorPublicColuna[], unidades: LpCorretorPublicUnidade[], c = config()): LpCorretorPublicData => ({
  validacao: false, versoes: [], versaoId: 'v', config: c,
  projeto: { id, nome, coverImage: null, terceiros: false }, colunas, regras: [], unidades,
});

test('coluna de área: tipo área primeiro, depois número com nome de área; moeda nunca', () => {
  assert.equal(colunaAreaDoMembro([{ key: 'area', label: 'Área', tipo: 'area', sortOrder: 1 }])?.key, 'area');
  assert.equal(colunaAreaDoMembro([{ key: 'area_m2', label: 'm²', tipo: 'numero', sortOrder: 1 }])?.key, 'area_m2');
  assert.equal(colunaAreaDoMembro([{ key: 'valor_m2', label: 'Valor m²', tipo: 'moeda', sortOrder: 1 }]), null);
  assert.equal(colunaAreaDoMembro([{ key: 'vagas', label: 'Vagas', tipo: 'numero', sortOrder: 1 }]), null);
});

test('junta os empreendimentos na ordem do painel, com nome, área unificada e disponibilidade', () => {
  const data: LpCorretorPublicData = {
    ...membro('u', 'Uchôa', [], []),
    agrupada: true,
    versaoId: null,
    membros: [
      membro('vb', 'Vivenda do Bosque', [{ key: 'area_m2', label: 'm²', tipo: 'numero', sortOrder: 1 }],
        [un('1', 'C10', { area_m2: 200 }, 'reservado'), un('2', 'A2', { area_m2: 171.17 })],
        config({ cvcrmUrlTemplate: 'https://cv/{unidade}', imagens: [{ id: 'i', url: 'f.jpg', legenda: '' }] })),
      membro('gp', 'Green Park', [{ key: 'area', label: 'Área', tipo: 'area', sortOrder: 1 }], [un('3', 'L1Q3', { area: '650,97' })]),
    ],
  };
  const g = montarTabelaAgrupada(data);

  assert.deepEqual(g.unidades.map(u => `${u.imovel} ${u.unidade}`), ['Vivenda do Bosque A2', 'Vivenda do Bosque C10', 'Green Park L1Q3']);
  assert.deepEqual(g.unidades.map(u => u.camposExtra[AREA_KEY]), [171.17, 200, 650.97]);
  assert.deepEqual(g.entradasLinha.map(e => e.label), ['Área', 'Disponibilidade']);
  assert.equal(g.entradasLinha[1].read(g.unidades[1]), 'Reservado');
  assert.equal(g.colunaArea?.key, AREA_KEY);

  // O card da linha usa o material e a reserva do empreendimento dela.
  const vb = g.membroDe.get('1')!;
  assert.equal(vb.nome, 'Vivenda do Bosque');
  assert.equal(vb.cvcrmTemplate, 'https://cv/{unidade}');
  assert.equal(vb.resumo.imagens.length, 1);
  assert.equal(g.membroDe.get('3')!.nome, 'Green Park');
});

test('colunas de mesmo nome viram uma só; quem não tem mostra vazio', () => {
  assert.equal(normalizarRotulo('  Área   Privativa '), 'area privativa');
  const data: LpCorretorPublicData = {
    ...membro('u', 'Uchôa', [], []), agrupada: true,
    config: config({ colunasLinha: ['rotulo:vagas'] }),
    membros: [
      membro('a', 'Alicante', [{ key: 'vagas', label: 'Vagas', tipo: 'numero', sortOrder: 2 }], [un('1', '101', { vagas: 2 })]),
      membro('s', 'Santé Nord', [{ key: 'n_vagas', label: ' vagas ', tipo: 'numero', sortOrder: 1 }], [un('2', '201', { n_vagas: 1 })]),
      membro('g', 'Green Park', [], [un('3', 'L1')]),
    ],
  };
  const g = montarTabelaAgrupada(data);
  assert.deepEqual(g.entradasLinha.map(e => e.label), ['Área', 'Vagas', 'Disponibilidade']);
  const vagas = g.entradasLinha[1];
  assert.deepEqual(g.unidades.map(u => vagas.read(u)), [2, 1, undefined]);

  const unificadas = colunasUnificadas([
    { projectId: 'a', colunas: [{ key: 'area', label: 'Área', tipo: 'area', sortOrder: 1 }, { key: 'vagas', label: 'Vagas', tipo: 'numero', sortOrder: 2 }] },
    { projectId: 's', colunas: [{ key: 'n_vagas', label: 'VAGAS', tipo: 'numero', sortOrder: 1 }] },
  ]);
  assert.equal(unificadas.length, 1, 'a área tem coluna própria e não entra nas extras');
  assert.deepEqual([...unificadas[0].chaves.entries()], [['a', 'vagas'], ['s', 'n_vagas']]);
});

test('sem nenhuma coluna de área liberada, a página não tem filtro de área', () => {
  const data: LpCorretorPublicData = {
    ...membro('u', 'Uchôa', [], []), agrupada: true,
    membros: [membro('a', 'Alicante', [], [un('9', '101')])],
  };
  const g = montarTabelaAgrupada(data);
  assert.equal(g.colunaArea, null);
  assert.equal(g.unidades[0].camposExtra[AREA_KEY], '');
});
