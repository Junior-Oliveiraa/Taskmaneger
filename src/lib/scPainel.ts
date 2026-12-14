// Sucesso do Cliente — fase 5: painel de indicadores e relatórios.
// O banco (sc_painel) devolve só contagens agrupadas; aqui viram NPS, CSAT, CES,
// taxa de resposta e números das tratativas. Regras puras, testadas em
// scPainel.test.ts.
import type { Escala } from './scPesquisa';

export type Dimensao = 'geral' | 'mes' | 'emp' | 'pesquisa' | 'fase';

export interface LinhaRespostas {
  dim: Dimensao; chave: string | null;
  respostas: number; nps_n: number; promotores: number; detratores: number;
  csat_n: number; csat_satisfeitos: number; ces_n: number; ces_soma: number;
}
export interface LinhaConvites { dim: Dimensao; chave: string | null; enviados: number; respondidos: number }
export interface LinhaTratativas {
  dim: Dimensao; chave: string | null;
  total: number; pendentes: number; vencidas: number; resolvidas: number; no_prazo: number; horas_resolucao: number;
}

export interface DadosPainel {
  respostas: LinhaRespostas[];
  convites: LinhaConvites[];
  tratativas: LinhaTratativas[];
  distribuicao: Record<Escala, { nota: number; qtd: number }[]>;
  opcoes: { empreendimentos: { id: number; nome: string }[]; pesquisas: { id: string; nome: string; indicador: Escala }[] };
  gerado_em: string;
}

export interface FiltrosPainel {
  de: string | null;
  ate: string | null;
  empreendimentos: number[];
  pesquisas: string[];
  fases: string[];
  /** Incluir os registros fictícios (dados de teste). Padrão: não. */
  ficticios?: boolean;
}

export interface Metricas {
  respostas: number;
  npsN: number; nps: number | null;
  promotores: number; neutros: number; detratores: number;
  promotoresPct: number | null; neutrosPct: number | null; detratoresPct: number | null;
  csatN: number; csat: number | null;
  cesN: number; ces: number | null;
  enviados: number; respondidos: number; taxa: number | null;
  tratativas: number; pendentes: number; vencidas: number; resolvidas: number;
  noPrazoPct: number | null; horasMedias: number | null;
}

const pct = (parte: number, total: number) => (total ? Math.round((parte / total) * 100) : null);

/** NPS = % promotores − % detratores (sobre as respostas com nota NPS). */
export function calcularNps(promotores: number, detratores: number, n: number): number | null {
  return n ? Math.round(((promotores - detratores) / n) * 100) : null;
}

export function metricas(r?: Partial<LinhaRespostas>, c?: Partial<LinhaConvites>, t?: Partial<LinhaTratativas>): Metricas {
  const npsN = r?.nps_n ?? 0;
  const promotores = r?.promotores ?? 0;
  const detratores = r?.detratores ?? 0;
  const neutros = Math.max(0, npsN - promotores - detratores);
  const csatN = r?.csat_n ?? 0;
  const cesN = r?.ces_n ?? 0;
  const enviados = c?.enviados ?? 0;
  const respondidos = c?.respondidos ?? 0;
  const resolvidas = t?.resolvidas ?? 0;
  return {
    respostas: r?.respostas ?? 0,
    npsN, nps: calcularNps(promotores, detratores, npsN),
    promotores, neutros, detratores,
    promotoresPct: pct(promotores, npsN), neutrosPct: pct(neutros, npsN), detratoresPct: pct(detratores, npsN),
    csatN, csat: pct(r?.csat_satisfeitos ?? 0, csatN),
    cesN, ces: cesN ? Math.round(((r?.ces_soma ?? 0) / cesN) * 10) / 10 : null,
    enviados, respondidos, taxa: pct(respondidos, enviados),
    tratativas: t?.total ?? 0, pendentes: t?.pendentes ?? 0, vencidas: t?.vencidas ?? 0, resolvidas,
    noPrazoPct: pct(t?.no_prazo ?? 0, resolvidas),
    horasMedias: resolvidas ? Math.round((t?.horas_resolucao ?? 0) / resolvidas) : null,
  };
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-11" → "nov/26". */
export const rotuloMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

/** Meses de `de` a `ate` (inclusive), "AAAA-MM". */
export function mesesEntre(de: string, ate: string): string[] {
  const out: string[] = [];
  let [a, m] = de.split('-').map(Number);
  const [aFim, mFim] = ate.split('-').map(Number);
  while (a < aFim || (a === aFim && m <= mFim)) {
    out.push(`${a}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; a += 1; }
    if (out.length > 600) break;
  }
  return out;
}

export const ROTULO_FASE: Record<string, string> = {
  compra: 'Compra', obra: 'Obra', vistoria: 'Vistoria', entregue: 'Entregue', encerrada: 'Distrato',
};

export type DimComparativo = 'emp' | 'pesquisa' | 'fase';
export const DIMENSOES: { id: DimComparativo; label: string; coluna: string }[] = [
  { id: 'emp', label: 'Empreendimento', coluna: 'Empreendimento' },
  { id: 'pesquisa', label: 'Pesquisa', coluna: 'Pesquisa' },
  { id: 'fase', label: 'Fase da jornada', coluna: 'Fase da jornada' },
];

export interface LinhaComparativo { chave: string | null; nome: string; m: Metricas }
export interface Painel {
  geral: Metricas;
  mensal: { mes: string; rotulo: string; m: Metricas }[];
  comparativos: Record<DimComparativo, LinhaComparativo[]>;
}

export function montarPainel(d: DadosPainel): Painel {
  const de = <T extends { dim: Dimensao; chave: string | null }>(lista: T[], dim: Dimensao) => {
    const mapa = new Map<string, T>();
    for (const l of lista) if (l.dim === dim) mapa.set(l.chave ?? '', l);
    return mapa;
  };
  const geral = metricas(de(d.respostas, 'geral').get(''), de(d.convites, 'geral').get(''), de(d.tratativas, 'geral').get(''));

  const rm = de(d.respostas, 'mes'), cm = de(d.convites, 'mes'), tm = de(d.tratativas, 'mes');
  const chavesMes = [...rm.keys(), ...cm.keys(), ...tm.keys()].filter(Boolean).sort();
  const mensal = chavesMes.length
    ? mesesEntre(chavesMes[0], chavesMes[chavesMes.length - 1]).map(mes => ({ mes, rotulo: rotuloMes(mes), m: metricas(rm.get(mes), cm.get(mes), tm.get(mes)) }))
    : [];

  const nomeEmp = new Map(d.opcoes.empreendimentos.map(e => [String(e.id), e.nome]));
  const nomePesq = new Map(d.opcoes.pesquisas.map(p => [p.id, p.nome]));
  const nome = (dim: DimComparativo, chave: string | null) => {
    if (dim === 'emp') return (chave && nomeEmp.get(chave)) || 'Sem empreendimento';
    if (dim === 'pesquisa') return (chave && nomePesq.get(chave)) || 'Pesquisa excluída';
    return (chave && ROTULO_FASE[chave]) || 'Sem fase';
  };
  const comparativo = (dim: DimComparativo): LinhaComparativo[] => {
    const r = de(d.respostas, dim), c = de(d.convites, dim), t = de(d.tratativas, dim);
    const chaves = [...new Set([...r.keys(), ...c.keys(), ...t.keys()])];
    return chaves
      .map(k => ({ chave: k || null, nome: nome(dim, k || null), m: metricas(r.get(k), c.get(k), t.get(k)) }))
      .sort((a, b) => b.m.respostas - a.m.respostas || b.m.enviados - a.m.enviados || a.nome.localeCompare(b.nome, 'pt-BR'));
  };
  return { geral, mensal, comparativos: { emp: comparativo('emp'), pesquisa: comparativo('pesquisa'), fase: comparativo('fase') } };
}

// ── Período ──────────────────────────────────────────────────────────────────

export type Periodo = '30d' | '90d' | '12m' | 'ano' | 'tudo' | 'personalizado';
export const PERIODOS: { id: Periodo; label: string }[] = [
  { id: '30d', label: 'Últimos 30 dias' }, { id: '90d', label: 'Últimos 90 dias' }, { id: '12m', label: 'Últimos 12 meses' },
  { id: 'ano', label: 'Este ano' }, { id: 'tudo', label: 'Tudo' }, { id: 'personalizado', label: 'Escolher datas' },
];

const somarDias = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/** Datas do período (hoje em Brasília, "AAAA-MM-DD"). Personalizado devolve nulos. */
export function datasDoPeriodo(p: Periodo, hoje: string): { de: string | null; ate: string | null } {
  if (p === '30d') return { de: somarDias(hoje, -29), ate: hoje };
  if (p === '90d') return { de: somarDias(hoje, -89), ate: hoje };
  if (p === '12m') return { de: `${Number(hoje.slice(0, 4)) - 1}-${hoje.slice(5, 7)}-01`, ate: hoje };
  if (p === 'ano') return { de: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
  return { de: null, ate: null };
}

const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Os filtros por extenso (cabeçalho dos relatórios). */
export function descreverFiltros(f: FiltrosPainel, opcoes: DadosPainel['opcoes']): string[] {
  const periodo = f.de && f.ate ? `${dataBr(f.de)} a ${dataBr(f.ate)}` : f.de ? `a partir de ${dataBr(f.de)}` : f.ate ? `até ${dataBr(f.ate)}` : 'todo o período';
  const lista = (ids: (string | number)[], nomes: Map<string, string>, todos: string) =>
    ids.length ? ids.map(i => nomes.get(String(i)) ?? String(i)).join(', ') : todos;
  return [
    `Período: ${periodo}`,
    `Empreendimentos: ${lista(f.empreendimentos, new Map(opcoes.empreendimentos.map(e => [String(e.id), e.nome])), 'todos')}`,
    `Pesquisas: ${lista(f.pesquisas, new Map(opcoes.pesquisas.map(p => [p.id, p.nome])), 'todas')}`,
    `Fases da jornada: ${lista(f.fases, new Map(Object.entries(ROTULO_FASE)), 'todas')}`,
    // Arquivo com dados fictícios nunca pode passar por real (pode chegar à diretoria).
    ...(f.ficticios ? [AVISO_FICTICIOS] : []),
  ];
}

export const AVISO_FICTICIOS = 'Atenção: inclui dados fictícios de demonstração — não use estes números como reais.';

/** Nome de arquivo com a marca dos dados fictícios, quando ligados. */
export const nomeArquivoPainel = (base: string, f: Pick<FiltrosPainel, 'ficticios'>) => (f.ficticios ? `${base}-com-ficticios` : base);

// ── Tabelas para Excel, CSV e PDF ────────────────────────────────────────────

export type Celula = string | number | null;

export const COLUNAS_METRICAS = [
  'Respostas', 'NPS', 'Promotores %', 'Neutros %', 'Detratores %', 'CSAT %', 'CES (média)',
  'Convites', 'Taxa de resposta %', 'Tratativas', 'Tratativas vencidas',
];

export const valoresMetricas = (m: Metricas): Celula[] => [
  m.respostas, m.nps, m.promotoresPct, m.neutrosPct, m.detratoresPct, m.csat, m.ces,
  m.enviados, m.taxa, m.tratativas, m.vencidas,
];

export function tabelaComparativo(p: Painel, dim: DimComparativo): { cabecalho: string[]; linhas: Celula[][] } {
  return {
    cabecalho: [DIMENSOES.find(x => x.id === dim)!.coluna, ...COLUNAS_METRICAS],
    linhas: p.comparativos[dim].map(l => [l.nome, ...valoresMetricas(l.m)]),
  };
}

export function tabelaMensal(p: Painel): { cabecalho: string[]; linhas: Celula[][] } {
  return { cabecalho: ['Mês', ...COLUNAS_METRICAS], linhas: p.mensal.map(l => [l.rotulo, ...valoresMetricas(l.m)]) };
}

/** Respostas linha a linha (sc_relatorio_respostas; só com o módulo de dados pessoais). */
export interface LinhaRelatorio {
  resposta_id: string;
  respondido_em: string;
  pesquisa: string | null;
  indicador: Escala;
  nota: number;
  sentimento: 'positivo' | 'neutro' | 'negativo';
  nota_nps: number | null;
  nota_csat: number | null;
  nota_ces: number | null;
  motivo: string | null;
  outras: string | null;
  cliente: string | null;
  idpessoa_cv: number | null;
  empreendimento: string | null;
  unidade: string | null;
  fase: string | null;
  origem: string;
  tratativa: 'aberta' | 'em_andamento' | 'resolvida' | null;
}

const LEITURA: Record<LinhaRelatorio['sentimento'], string> = { positivo: 'Positiva', neutro: 'Neutra', negativo: 'Negativa' };
const TRATATIVA: Record<string, string> = { aberta: 'Aberta', em_andamento: 'Em andamento', resolvida: 'Resolvida' };

export function tabelaRespostas(linhas: LinhaRelatorio[]): { cabecalho: string[]; linhas: Celula[][] } {
  return {
    cabecalho: ['Data', 'Cliente', 'Empreendimento', 'Unidade', 'Fase', 'Pesquisa', 'NPS', 'CSAT', 'CES', 'Leitura',
      'Motivo', 'Outras respostas', 'Tratativa'],
    linhas: linhas.map(l => [
      new Date(l.respondido_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }),
      l.cliente, l.empreendimento, l.unidade, l.fase ? ROTULO_FASE[l.fase] ?? l.fase : null, l.pesquisa,
      l.nota_nps, l.nota_csat, l.nota_ces, LEITURA[l.sentimento], l.motivo, l.outras, l.tratativa ? TRATATIVA[l.tratativa] : null,
    ]),
  };
}

/** CSV para o Excel em português: ";" como separador, vírgula decimal e BOM UTF-8. */
export function paraCsv(cabecalho: string[], linhas: Celula[][]): string {
  const celula = (v: Celula) => {
    if (v == null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cabecalho, ...linhas].map(l => l.map(celula).join(';')).join('\r\n');
}

/**
 * "% no prazo" considera SÓ as tratativas já resolvidas: as abertas (mesmo vencidas)
 * não entram na conta. O texto deixa isso explícito para não parecer 100% de tudo.
 */
export function textoNoPrazo(m: { resolvidas: number; pendentes: number; noPrazoPct: number | null }): string | null {
  if (m.noPrazoPct == null) return null;
  const abertas = m.pendentes > 0 ? `; ${m.pendentes} ${m.pendentes === 1 ? 'ainda aberta' : 'ainda abertas'}, fora da conta` : '';
  return `${m.noPrazoPct}% das resolvidas no prazo (${m.resolvidas} ${m.resolvidas === 1 ? 'resolvida' : 'resolvidas'}${abertas})`;
}
