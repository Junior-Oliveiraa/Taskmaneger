// Health Score do cliente (fase 5, item 24): nota de 0 a 100 calculada com os dados
// que o Orbit já tem. Regras:
//  - 5 fatores com pesos fixos (satisfação 30, tratativas 25, prazos prometidos 20,
//    qualidade do imóvel 15, financeiro/contratual 10).
//  - Fator sem dado NÃO baixa a nota: sai da conta e o peso é redistribuído entre os
//    demais. Ficar sem resposta ou sem interação nunca penaliza o cliente.
//  - Com menos de 50 de peso disponível: "Sem dados suficientes".
//  - Distrato registrado, ou detrator com tratativa vencida: Crítico, qualquer que seja a nota.
//  - Financeiro: o Orbit não tem fonte de inadimplência por cliente. O fator fica sem dado
//    até alguém informar `financeiro` (0–100); nenhum valor é inventado.
import { diasEntre } from './sucessoCliente';
import type { Escala, Sentimento } from './scPesquisa';

export type IdFator = 'satisfacao' | 'tratativas' | 'prazos' | 'qualidade' | 'financeiro';
export const FATORES: { id: IdFator; label: string; peso: number }[] = [
  { id: 'satisfacao', label: 'Satisfação', peso: 30 },
  { id: 'tratativas', label: 'Tratativas', peso: 25 },
  { id: 'prazos', label: 'Prazos prometidos', peso: 20 },
  { id: 'qualidade', label: 'Qualidade do imóvel', peso: 15 },
  { id: 'financeiro', label: 'Financeiro e contratual', peso: 10 },
];
export const PESO_MINIMO = 50;

export type FaixaSaude = 'saudavel' | 'atencao' | 'risco' | 'critico' | 'sem_dados';
export const FAIXAS_SAUDE: { id: FaixaSaude; label: string; de: number; ate: number }[] = [
  { id: 'saudavel', label: 'Saudável', de: 80, ate: 100 },
  { id: 'atencao', label: 'Atenção', de: 60, ate: 79 },
  { id: 'risco', label: 'Em risco', de: 40, ate: 59 },
  { id: 'critico', label: 'Crítico', de: 0, ate: 39 },
];
export const rotuloFaixa = (f: FaixaSaude) => FAIXAS_SAUDE.find(x => x.id === f)?.label ?? 'Sem dados suficientes';
export const faixaDaNota = (nota: number): FaixaSaude => (nota >= 80 ? 'saudavel' : nota >= 60 ? 'atencao' : nota >= 40 ? 'risco' : 'critico');

export interface EntradaSaude {
  hoje: string;
  agora: number;
  /** Respostas do cliente (qualquer pesquisa). */
  respostas: { indicador: Escala; nota: number; sentimento: Sentimento; respondido_em: string }[];
  tratativas: { status: string; prazo: string; resolvida_em: string | null; reaberturas?: number; sentimento: Sentimento }[];
  /** Combinados registrados nos contatos (com data); `resolvida` = a tratativa do contato já foi resolvida. */
  combinados: { ate: string; resolvida: boolean }[];
  reservas: { distrato: boolean; encerrada: boolean; data_chaves: string | null; prevista: string | null }[];
  /** Itens de vistoria/entrega das unidades do cliente. */
  itens: { situacao: 'pendente' | 'aprovado' | 'reprovado'; prazo_correcao: string | null; corrigido_em: string | null }[];
  /** 0–100 vindo de uma fonte financeira autorizada; ausente = sem fonte. */
  financeiro?: number | null;
}

export interface FatorSaude {
  id: IdFator;
  label: string;
  peso: number;
  /** 0–100, ou null se não há dado. */
  nota: number | null;
  /** Peso depois de redistribuir os fatores sem dado (soma 100). */
  pesoEfetivo: number;
  /** O que sustenta a nota, ou por que não há dado. */
  motivo: string;
}

export interface SaudeCliente {
  nota: number | null;
  faixa: FaixaSaude;
  pesoDisponivel: number;
  fatores: FatorSaude[];
  /** Até 3 fatores que mais puxaram a nota para baixo (ou, se nada puxou, os de maior peso). */
  principais: FatorSaude[];
  /** Regra que forçou "Crítico", se houve. */
  critico: string | null;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

function satisfacao(e: EntradaSaude): { nota: number | null; motivo: string } {
  const ultima = new Map<Escala, EntradaSaude['respostas'][number]>();
  for (const r of e.respostas) {
    const a = ultima.get(r.indicador);
    if (!a || r.respondido_em > a.respondido_em) ultima.set(r.indicador, r);
  }
  if (!ultima.size) return { nota: null, motivo: 'Ainda não respondeu pesquisa.' };
  const conv = (r: { indicador: Escala; nota: number }) =>
    r.indicador === 'nps' ? r.nota * 10 : r.indicador === 'csat' ? ((r.nota - 1) / 4) * 100 : ((r.nota - 1) / 6) * 100;
  const lista = [...ultima.values()];
  const nota = clamp(lista.reduce((s, r) => s + conv(r), 0) / lista.length);
  return { nota, motivo: lista.map(r => `${r.indicador.toUpperCase()} ${r.nota}`).join(' · ') };
}

function tratativas(e: EntradaSaude): { nota: number | null; motivo: string } {
  if (!e.tratativas.length) return { nota: null, motivo: 'Nenhuma tratativa aberta.' };
  const abertas = e.tratativas.filter(t => t.status !== 'resolvida');
  const vencidas = abertas.filter(t => Date.parse(t.prazo) < e.agora).length;
  const reaberturas = e.tratativas.reduce((s, t) => s + (t.reaberturas ?? 0), 0);
  const nota = clamp(100 - 20 * abertas.length - 30 * vencidas - 10 * reaberturas);
  const partes = [
    abertas.length && plural(abertas.length, 'aberta', 'abertas'),
    vencidas && plural(vencidas, 'vencida', 'vencidas'),
    reaberturas && plural(reaberturas, 'reabertura', 'reaberturas'),
  ].filter(Boolean);
  return { nota, motivo: partes.length ? partes.join(' · ') : 'Todas resolvidas, sem reabertura.' };
}

function prazos(e: EntradaSaude): { nota: number | null; motivo: string } {
  let cumpridos = 0, quebrados = 0;
  for (const t of e.tratativas) {
    if (t.status === 'resolvida') { if (t.resolvida_em && Date.parse(t.resolvida_em) <= Date.parse(t.prazo)) cumpridos++; else if (t.resolvida_em) quebrados++; }
    else if (Date.parse(t.prazo) < e.agora) quebrados++;
  }
  for (const c of e.combinados) {
    if (c.resolvida) cumpridos++;
    else if (c.ate < e.hoje) quebrados++;
  }
  for (const r of e.reservas) {
    if (r.encerrada || !r.prevista) continue;
    if (r.data_chaves) { if (r.data_chaves <= r.prevista) cumpridos++; else quebrados++; }
    else if (r.prevista < e.hoje) quebrados++;
  }
  for (const i of e.itens) {
    if (i.situacao !== 'reprovado' || !i.prazo_correcao) continue;
    if (i.corrigido_em) { if (i.corrigido_em <= i.prazo_correcao) cumpridos++; else quebrados++; }
    else if (i.prazo_correcao < e.hoje) quebrados++;
  }
  const total = cumpridos + quebrados;
  if (!total) return { nota: null, motivo: 'Nenhum prazo prometido venceu ainda.' };
  return { nota: (cumpridos / total) * 100, motivo: `${cumpridos} de ${total} prazos cumpridos` };
}

function qualidade(e: EntradaSaude): { nota: number | null; motivo: string } {
  const avaliados = e.itens.filter(i => i.situacao !== 'pendente');
  if (!avaliados.length) return { nota: null, motivo: 'Sem vistoria ou entrega conferida.' };
  const ok = avaliados.filter(i => i.situacao === 'aprovado' || !!i.corrigido_em).length;
  const abertos = avaliados.length - ok;
  return { nota: (ok / avaliados.length) * 100, motivo: `${ok} de ${avaliados.length} itens ok${abertos ? `, ${plural(abertos, 'reprovado em aberto', 'reprovados em aberto')}` : ''}` };
}

export function calcularSaude(e: EntradaSaude): SaudeCliente {
  const brutos: Record<IdFator, { nota: number | null; motivo: string }> = {
    satisfacao: satisfacao(e),
    tratativas: tratativas(e),
    prazos: prazos(e),
    qualidade: qualidade(e),
    financeiro: e.financeiro == null
      ? { nota: null, motivo: 'Sem fonte de dados financeiros no Orbit.' }
      : { nota: clamp(e.financeiro), motivo: 'Informado pela fonte financeira.' },
  };
  const pesoDisponivel = FATORES.filter(f => brutos[f.id].nota != null).reduce((s, f) => s + f.peso, 0);
  const fatores: FatorSaude[] = FATORES.map(f => ({
    ...f, nota: brutos[f.id].nota == null ? null : Math.round(brutos[f.id].nota as number), motivo: brutos[f.id].motivo,
    pesoEfetivo: brutos[f.id].nota == null || !pesoDisponivel ? 0 : (f.peso / pesoDisponivel) * 100,
  }));

  const suficiente = pesoDisponivel >= PESO_MINIMO;
  const nota = suficiente
    ? Math.round(FATORES.reduce((s, f) => s + (brutos[f.id].nota == null ? 0 : (brutos[f.id].nota as number) * f.peso), 0) / pesoDisponivel)
    : null;

  let critico: string | null = null;
  if (e.reservas.some(r => r.distrato)) critico = 'Distrato registrado.';
  else if (e.tratativas.some(t => t.status !== 'resolvida' && Date.parse(t.prazo) < e.agora && t.sentimento === 'negativo')) {
    critico = 'Detrator com tratativa vencida.';
  }

  const faixa: FaixaSaude = critico ? 'critico' : nota == null ? 'sem_dados' : faixaDaNota(nota);

  const comDado = fatores.filter(f => f.nota != null);
  const principais = [...comDado]
    .sort((a, b) => (b.pesoEfetivo * (100 - (b.nota as number))) - (a.pesoEfetivo * (100 - (a.nota as number))) || b.peso - a.peso)
    .slice(0, 3);
  return { nota, faixa, pesoDisponivel, fatores, principais, critico };
}

export function contarFaixas(lista: Pick<SaudeCliente, 'faixa'>[]): Record<FaixaSaude, number> {
  const c: Record<FaixaSaude, number> = { saudavel: 0, atencao: 0, risco: 0, critico: 0, sem_dados: 0 };
  for (const s of lista) c[s.faixa]++;
  return c;
}

/** Dias que faltam para uma data (negativo = já passou). */
export const diasAte = (hoje: string, data: string) => diasEntre(hoje, data);

// ── Montagem para todos os clientes de uma vez ───────────────────────────────

export interface DadosSaude {
  hoje: string;
  agora: number;
  respostas: { idpessoa_cv: number | null; indicador: Escala; nota: number; sentimento: Sentimento; respondido_em: string }[];
  tratativas: { id: string; idpessoa_cv: number | null; status: string; prazo: string; resolvida_em: string | null; reaberturas?: number; sentimento: Sentimento }[];
  combinados: { tratativa_id: string; combinado_ate: string }[];
  /** Unidades de cada pessoa (titular ou associado; ex-titular não conta). */
  vinculos: { idreserva_cv: number; idpessoa_cv: number; papel: string; ativo_cv: boolean }[];
  reservas: { idreserva_cv: number; idempreendimento_cv: number; distrato: boolean; data_cancelamento: string | null; ativo_cv: boolean; data_chaves: string | null }[];
  previstaPorEmp: Map<number, string | null>;
  inspecoes: { idreserva_cv: number; status: string; sc_inspecao_itens: EntradaSaude['itens'] }[];
}

/** Saúde de cada pessoa que tem unidade. Quem não tem dado nenhum sai como "Sem dados suficientes". */
export function saudePorCliente(d: DadosSaude): Map<number, SaudeCliente> {
  const por = <T,>(lista: T[], chave: (x: T) => number | null) => {
    const m = new Map<number, T[]>();
    for (const x of lista) { const k = chave(x); if (k != null) m.set(k, [...(m.get(k) ?? []), x]); }
    return m;
  };
  const respostas = por(d.respostas, r => r.idpessoa_cv);
  const trats = por(d.tratativas, t => t.idpessoa_cv);
  const vincs = por(d.vinculos.filter(v => v.ativo_cv && v.papel !== 'ex_titular'), v => v.idpessoa_cv);
  const reserva = new Map(d.reservas.map(r => [r.idreserva_cv, r]));
  const insp = por(d.inspecoes.filter(i => i.status !== 'cancelada'), i => i.idreserva_cv);
  const resolvida = new Map(d.tratativas.map(t => [t.id, t.status === 'resolvida']));
  const donoTrat = new Map(d.tratativas.map(t => [t.id, t.idpessoa_cv]));
  const combs = por(d.combinados.filter(c => donoTrat.get(c.tratativa_id) != null), c => donoTrat.get(c.tratativa_id) ?? null);

  const out = new Map<number, SaudeCliente>();
  for (const [pessoa, vs] of vincs) {
    const rs = vs.map(v => reserva.get(v.idreserva_cv)).filter((r): r is NonNullable<typeof r> => !!r);
    out.set(pessoa, calcularSaude({
      hoje: d.hoje, agora: d.agora,
      respostas: respostas.get(pessoa) ?? [],
      tratativas: trats.get(pessoa) ?? [],
      combinados: (combs.get(pessoa) ?? []).map(c => ({ ate: c.combinado_ate, resolvida: resolvida.get(c.tratativa_id) ?? false })),
      reservas: rs.map(r => ({
        distrato: r.distrato, encerrada: r.distrato || !!r.data_cancelamento || !r.ativo_cv,
        data_chaves: r.data_chaves, prevista: d.previstaPorEmp.get(r.idempreendimento_cv) ?? null,
      })),
      itens: rs.flatMap(r => (insp.get(r.idreserva_cv) ?? []).flatMap(i => i.sc_inspecao_itens)),
    }));
  }
  return out;
}

// ── Plano de ação (item 25) ──────────────────────────────────────────────────

export interface PlanoAcao {
  id: string;
  idpessoa_cv: number;
  acao: string;
  responsavel: string;
  prazo: string;
  status: 'aberta' | 'concluida' | 'cancelada';
  concluida_em: string | null;
}

/** Quem pede plano de ação. */
export const pedePlano = (f: FaixaSaude) => f === 'risco' || f === 'critico';
export const planoVencido = (p: Pick<PlanoAcao, 'status' | 'prazo'>, hoje: string) => p.status === 'aberta' && p.prazo < hoje;

// ── Saúde da carteira na aba Clientes ────────────────────────────────────────

/** Quantos clientes têm nota (cobertura) e quanto do total os críticos representam entre os avaliados. */
export function cobertura(c: Record<FaixaSaude, number>) {
  const total = c.saudavel + c.atencao + c.risco + c.critico + c.sem_dados;
  const avaliados = total - c.sem_dados;
  return {
    total, avaliados,
    pct: total ? Math.round((avaliados / total) * 100) : 0,
    criticosPct: avaliados ? Math.round((c.critico / avaliados) * 100) : 0,
  };
}

/**
 * Último contato de cada cliente. O Orbit só registra contato dentro das
 * tratativas (sc_tratativa_contatos); quem não tem nenhum fica fora do mapa.
 */
export function ultimoContatoPorPessoa(
  contatos: { tratativa_id: string; em: string }[],
  tratativas: { id: string; idpessoa_cv: number | null }[],
): Map<number, string> {
  const dono = new Map(tratativas.map(t => [t.id, t.idpessoa_cv]));
  const out = new Map<number, string>();
  for (const c of contatos) {
    const p = dono.get(c.tratativa_id);
    if (p == null) continue;
    const atual = out.get(p);
    if (!atual || Date.parse(c.em) > Date.parse(atual)) out.set(p, c.em);
  }
  return out;
}

/** Dias inteiros desde uma data (nunca negativo). */
export const diasDesde = (iso: string, agora: number) => Math.max(0, Math.floor((agora - Date.parse(iso)) / 86_400_000));

/**
 * Fila sem plano por mais tempo sem contato: quem nunca teve contato registrado
 * vem primeiro; depois o contato mais antigo. Empate: crítico antes, depois a menor nota.
 */
export function ordenarPorContato(ids: number[], ultimo: Map<number, string>, saude: Map<number, Pick<SaudeCliente, 'faixa' | 'nota'>>): number[] {
  const t = (id: number) => { const u = ultimo.get(id); return u ? Date.parse(u) : -Infinity; };
  return [...ids].sort((a, b) => {
    const d = t(a) - t(b);
    if (d) return d;
    const fa = saude.get(a), fb = saude.get(b);
    if (fa?.faixa !== fb?.faixa) return fa?.faixa === 'critico' ? -1 : 1;
    return (fa?.nota ?? 101) - (fb?.nota ?? 101);
  });
}

/** Clientes Em risco ou Críticos sem plano de ação aberto; críticos primeiro, depois a menor nota. */
export function semPlano(saude: Map<number, SaudeCliente>, planos: Pick<PlanoAcao, 'idpessoa_cv' | 'status'>[]): number[] {
  const com = new Set(planos.filter(p => p.status === 'aberta').map(p => p.idpessoa_cv));
  return [...saude.entries()]
    .filter(([id, s]) => pedePlano(s.faixa) && !com.has(id))
    .sort(([, a], [, b]) => (a.faixa === b.faixa ? (a.nota ?? 101) - (b.nota ?? 101) : a.faixa === 'critico' ? -1 : 1))
    .map(([id]) => id);
}
