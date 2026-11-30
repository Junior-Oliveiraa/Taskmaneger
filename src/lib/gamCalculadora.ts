// Calculadora de premiação (aba da Gamificação). Simulação pura: parte da meta
// de vendas, das taxas de conversão que o gestor informa (visita → proposta →
// venda) e da verba (% do VGV ou total do mês); diz quantas visitas e propostas
// a meta exige e indica os pontos por etapa, o prêmio extra por visitas e se a
// conta fecha.
//
// O valor do ponto (R$/ponto) é o MESMO para todos os empreendimentos: o
// corretor junta pontos de vários produtos e troca no mesmo catálogo. O que
// muda por empreendimento é quantos pontos cada etapa rende: a verba de pontos
// de um produto de VGV alto (Rivage) compra mais pontos por visita do que a de
// um de VGV baixo (Gênova).

export type Estrategia = 'visitas' | 'equilibrio' | 'venda';

/** Peso de cada etapa (visita, proposta, venda) na verba de pontos. */
export const PESOS: Record<Estrategia, [number, number, number]> = {
  visitas: [0.5, 0.2, 0.3],
  equilibrio: [1 / 3, 1 / 3, 1 / 3],
  venda: [0.25, 0.25, 0.5],
};

export interface ItemCatalogo { nome: string; custo: number; pontosHoje: number | null }

export interface EntradaCalculadora {
  meta: number;            // vendas por mês
  visitaProposta: number;  // %
  propostaVenda: number;   // %
  verbaPct: number;        // % do VGV (usado quando não há verbaTotal)
  /** Verba total do mês em R$; quando > 0, substitui o % do VGV (verba por venda = total ÷ meta). */
  verbaTotal?: number | null;
  vgv: number;            // VGV médio por venda (R$)
  /** R$ por ponto, igual para todos os empreendimentos (dos prêmios ativos ou especificado na tela). */
  valorPonto: number;
  pctPontos: number;       // % da verba em pontos
  pctMetaVisitas: number;  // % da verba no prêmio extra por visitas
  estrategia: Estrategia;
  faixas: number[];        // visitas por corretor no mês
  catalogo: ItemCatalogo[];
}

export interface LinhaFunil { nome: string; meta: number; dinheiro: boolean }
export interface Faixa { visitas: number; maximo: number; premio: ItemCatalogo | null; vendas: number }
export interface LinhaResultado { vendas: number; ehMeta: boolean; verba: number; pontos: number; extra: number; saldo: number }

export interface ResultadoCalculadora {
  invalido: boolean;
  metaVendas: number;       // meta usada no cálculo (inteira, arredondada para cima)
  metaArredondada: boolean; // a meta informada tinha fração
  propostas: number;        // propostas por mês para a meta
  conversao: number;       // visita → venda (0..1)
  necessarias: number;      // visitas por mês para a meta
  funil: LinhaFunil[];
  pontos: { visita: number; proposta: number; venda: number };
  /** Pontos de uma venda completa: as visitas e propostas que ela pede em média + a venda. */
  pontosPorVenda: number;
  /** Os pontos da venda completa por etapa (visitas e propostas já multiplicadas pela média por venda). */
  vendaCompleta: { visitas: number; propostas: number; venda: number };
  valorPonto: number;       // R$ por ponto
  verbaPorVenda: number;    // R$ de verba que cada venda gera
  fracaoPontos: number;     // 0..1 da verba em pontos
  fracaoExtra: number;      // 0..1 da verba no prêmio extra por visitas
  reserva: number;          // 0..1 da verba
  extraPorVisita: number;   // R$ de prêmio extra que cada visita sustenta
  faixas: Faixa[];
  resultados: LinhaResultado[];
  equilibrioVendas: number; // vendas para o saldo zerar (Infinity se nunca)
  equilibrioConversao: number;
  fecha: boolean;
  catalogo: (ItemCatalogo & { pontosIndicados: number | null })[];
}

const EPS = 0.000001;
const pos = (v: number) => Math.max(0, Number.isFinite(v) ? v : 0);
/** Arredonda para cima, tolerando o erro de ponto flutuante (2,0000001 → 2), sem −0. */
const teto = (v: number) => Math.max(0, Math.ceil(v - EPS));

export function calcularPremiacao(e: EntradaCalculadora): ResultadoCalculadora {
  // Não se vende fração de unidade: a meta, as propostas e as visitas
  // necessárias sobem sempre para o inteiro seguinte.
  const metaInformada = pos(e.meta);
  const meta = teto(metaInformada);
  const p =Math.min(100, pos(e.visitaProposta)) / 100;
  const q = Math.min(100, pos(e.propostaVenda)) / 100;
  const vgv = pos(e.vgv);
  const total = pos(e.verbaTotal ?? 0);
  const porVenda = total > 0 ? (meta > 0 ? total / meta : 0) : vgv * pos(e.verbaPct) / 100;
  const fPontos = Math.min(100, pos(e.pctPontos)) / 100;
  const fMeta = Math.min(1 - fPontos, pos(e.pctMetaVisitas) / 100);
  const reserva = Math.max(0, 1 - fPontos - fMeta);

  const valorPonto = pos(e.valorPonto);
  const conv = p * q;
  const invalido = !(meta > 0 && conv > 0 && porVenda > 0 && valorPonto > 0);
  const propostas = q ? teto(meta / q) : 0;
  const necessarias = p ? teto(propostas / p) : 0;

  // Verba de pontos de uma venda, dividida entre as etapas pelos pesos da
  // estratégia. Uma venda leva em média 1/conv visitas e 1/q propostas, então
  // a parte das visitas é repartida por essas visitas (× conv) e a das
  // propostas por essas propostas (× q). Em reais ÷ valor do ponto = pontos.
  const [wV, wP, wS] = PESOS[e.estrategia];
  const verbaPontosVenda = porVenda * fPontos;
  const emPontos = (reaisEtapa: number) => (valorPonto > 0 ? reaisEtapa / valorPonto : 0);
  const ptVenda = Math.round(emPontos(verbaPontosVenda * wS));
  const ptProposta = Math.round(emPontos(verbaPontosVenda * wP * q));
  const ptVisita = conv && verbaPontosVenda > 0 ? Math.max(1, Math.round(emPontos(verbaPontosVenda * wV * conv))) : 0;
  const extraPorVisita = conv * porVenda * fMeta;

  const funil: LinhaFunil[] = [
    { nome: 'Visitas', meta: necessarias, dinheiro: false },
    { nome: 'Propostas', meta: propostas, dinheiro: false },
    { nome: 'Vendas', meta, dinheiro: false },
    { nome: 'VGV', meta: meta * vgv, dinheiro: true },
    { nome: 'Verba de premiação', meta: meta * porVenda, dinheiro: true },
  ];

  const porCusto = [...e.catalogo].filter(c => c.custo > 0).sort((a, b) => a.custo - b.custo);
  const faixas: Faixa[] = e.faixas.map(v => {
    const visitas = pos(v);
    const maximo = visitas * extraPorVisita;
    let premio: ItemCatalogo | null = null;
    for (const c of porCusto) if (c.custo <= maximo + EPS) premio = c;
    return { visitas, maximo, premio, vendas: visitas * conv };
  });

  const extra = necessarias * extraPorVisita;
  const pontosFixos = (necessarias * ptVisita + propostas * ptProposta) * valorPonto;
  const margem = porVenda - ptVenda * valorPonto;
  const equilibrioVendas = margem > 0 ? (pontosFixos + extra) / margem : Infinity;
  const equilibrioConversao = necessarias ? equilibrioVendas / necessarias : 0;
  const alvo = Math.max(1, meta);
  const resultados = [...new Set([0, alvo - 1, alvo, alvo + 1])].filter(k => k >= 0).map(k => {
    const verba = k * porVenda;
    const pontos = pontosFixos + k * ptVenda * valorPonto;
    return { vendas: k, ehMeta: k === alvo, verba, pontos, extra, saldo: verba - pontos - extra };
  });

  return {
    invalido, metaVendas: meta, metaArredondada: meta - metaInformada > EPS, propostas,
    conversao: conv, necessarias, funil,
    pontos: { visita: ptVisita, proposta: ptProposta, venda: ptVenda },
    pontosPorVenda: conv ? ptVisita / conv + ptProposta / q + ptVenda : 0,
    vendaCompleta: conv
      ? { visitas: ptVisita / conv, propostas: ptProposta / q, venda: ptVenda }
      : { visitas: 0, propostas: 0, venda: 0 },
    valorPonto, verbaPorVenda: porVenda, fracaoPontos: fPontos, fracaoExtra: fMeta, reserva, extraPorVisita, faixas, resultados,
    equilibrioVendas, equilibrioConversao,
    fecha: !invalido && equilibrioConversao <= conv + EPS,
    catalogo: e.catalogo.map(c => ({
      ...c,
      // Pontos indicados arredondados para cima em dezenas.
      pontosIndicados: valorPonto && c.custo > 0 ? Math.ceil(c.custo / valorPonto / 10 - EPS) * 10 : null,
    })),
  };
}

/** Taxa de conversão (em %) de um empreendimento: gam_conversao_empreendimento. */
export interface TaxaConversao { vp: number; ps: number }

/** Mensagem de erro das taxas, ou null se são válidas (acima de 0% e até 100%). */
export function validarTaxas(t: TaxaConversao): string | null {
  const ok = (v: number) => Number.isFinite(v) && v > 0 && v <= 100;
  if (!ok(t.vp)) return 'Visita vira proposta: use uma taxa acima de 0% e até 100%.';
  if (!ok(t.ps)) return 'Proposta vira venda: use uma taxa acima de 0% e até 100%.';
  return null;
}

/**
 * Meta de VGV do Dashboard Comercial (aba Metas) usada como padrão: a do mês
 * atual ('2026-11') ou, sem ela, a do próximo mês que tiver meta.
 */
export function metaDoMes(porMes: Map<string, number> | undefined, mesAtual: string): { mes: string; valor: number } | null {
  if (!porMes) return null;
  const atual = porMes.get(mesAtual);
  if (atual && atual > 0) return { mes: mesAtual, valor: atual };
  const proximo = [...porMes.entries()].filter(([m, v]) => m > mesAtual && v > 0).sort(([a], [b]) => a.localeCompare(b))[0];
  return proximo ? { mes: proximo[0], valor: proximo[1] } : null;
}

/**
 * Meta de VGV convertida em vendas por mês: `exata` é a divisão pelo VGV
 * médio; `vendas` sobe para o inteiro seguinte (não se vende fração).
 */
export function metaEmVendas(metaVgv: number, vgvMedio: number): { exata: number; vendas: number } {
  if (!(vgvMedio > 0) || !(metaVgv > 0)) return { exata: 0, vendas: 0 };
  const exata = metaVgv / vgvMedio;
  return { exata, vendas: Math.ceil(exata - EPS) };
}

/** Média do valor de tabela por versão, só com unidades disponíveis. */
export function mediasPorVersao(unidades: { versao_id: string | null; valor_tabela: number | string }[]): Map<string, { media: number; unidades: number }> {
  const soma = new Map<string, { total: number; n: number }>();
  for (const u of unidades) {
    const v = Number(u.valor_tabela);
    if (!u.versao_id || !(v > 0)) continue;
    const s = soma.get(u.versao_id) ?? { total: 0, n: 0 };
    s.total += v; s.n += 1;
    soma.set(u.versao_id, s);
  }
  const out = new Map<string, { media: number; unidades: number }>();
  soma.forEach((s, id) => out.set(id, { media: Math.round(s.total / s.n), unidades: s.n }));
  return out;
}
