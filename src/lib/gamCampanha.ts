// Prontidão de uma campanha da gamificação: o que bloqueia a ativação e o
// que só é recomendado. Puro (sem Supabase) para servir à lista, ao editor e
// aos testes. O banco só exige o regulamento; o resto é conferido aqui antes
// de liberar o botão "Ativar campanha".

import { camposAPreencher } from './gamRegulamento';

export type Tipo = 'autonomos' | 'corretores' | 'imobiliarias';
export type EtapaId = 'visita' | 'em_analise' | 'venda';
export type Saldo = 'ambos' | 'ranking' | 'troca';
export type Janela = 'semana' | 'mes' | 'campanha';

export interface Meta { etapa: EtapaId; quantidade: number; janela: Janela; bonus: number; saldo: Saldo }
/** Prêmio de uma posição: um prêmio do catálogo (premio_id) ou uma quantidade de pontos de troca. */
export interface PremioPos { tipo: Tipo; posicao: number; premio_id: string | null; pontos?: number | null }

export type SecaoId = 'info' | 'publico' | 'empreendimentos' | 'regras' | 'regulamento';
export type Nivel = 'ok' | 'bloqueio' | 'recomendado';

export interface Pendencia {
  secao: SecaoId;
  nivel: 'bloqueio' | 'recomendado';
  titulo: string;
  detalhe: string;
  acao: string;
}

export interface EntradaProntidao {
  nome: string;
  descricao: string | null;
  capa_url: string | null;
  inicio: string;
  fim: string;
  classificacoes: Tipo[];
  imobiliarias: string[] | null;
  empreendimentos: string[] | null;
  regulamento: string | null;
  metas: Meta[];
  premiosPos: PremioPos[];
  /** Maior ponto de cada etapa entre os empreendimentos da campanha (0 = não pontua). Não há ponto padrão. */
  etapas: Record<EtapaId, number>;
  /** Valor da meta (R$) menos metas e prêmios por posição. Sem ele, a checagem de saldo não roda. */
  saldoMeta?: { total: number; metas: number; premios: number; saldo: number };
}

export interface Prontidao {
  pendencias: Pendencia[];
  secoes: Record<SecaoId, Nivel>;
  prontos: number;
  total: number;
  bloqueios: number;
  recomendacoes: number;
}

/** Regulamento mais curto que isto é tratado como texto genérico. */
export const REGULAMENTO_MIN = 150;

const ETAPA_CURTA: Record<EtapaId, [string, string]> = {
  visita: ['visita', 'visitas'],
  em_analise: ['proposta', 'propostas'],
  venda: ['venda', 'vendas'],
};
export const contarEtapa = (n: number, et: EtapaId) => `${n} ${ETAPA_CURTA[et][n === 1 ? 0 : 1]}`;

/** Metas da mesma etapa e janela em que pedir menos dá mais bônus. */
export function metasDesproporcionais(metas: Meta[]): [Meta, Meta][] {
  const pares: [Meta, Meta][] = [];
  for (const a of metas) {
    for (const b of metas) {
      if (a !== b && a.etapa === b.etapa && a.janela === b.janela && a.quantidade < b.quantidade && a.bonus > b.bonus) pares.push([a, b]);
    }
  }
  return pares;
}

export function avaliarCampanha(e: EntradaProntidao): Prontidao {
  const checagens: { secao: SecaoId; ok: boolean; p: Omit<Pendencia, 'secao'> }[] = [];
  const add = (secao: SecaoId, ok: boolean, p: Omit<Pendencia, 'secao'>) => checagens.push({ secao, ok, p });

  add('info', !!e.nome.trim(), { nivel: 'bloqueio', titulo: 'Sem nome.', detalhe: 'O corretor vê a campanha por este nome.', acao: 'Dar nome' });
  add('info', !!e.inicio && !!e.fim && e.fim >= e.inicio, {
    nivel: 'bloqueio', titulo: 'Período incompleto.', detalhe: 'Informe início e fim; o fim não pode ser antes do início.', acao: 'Definir datas',
  });
  add('info', !!e.descricao?.trim(), { nivel: 'recomendado', titulo: 'Sem resumo.', detalhe: 'É o que o corretor lê antes de abrir a campanha.', acao: 'Escrever' });
  add('info', !!e.capa_url, { nivel: 'recomendado', titulo: 'Sem imagem de capa.', detalhe: 'A campanha aparece sem imagem para o corretor.', acao: 'Adicionar' });

  add('publico', e.classificacoes.length > 0 && !(e.imobiliarias && e.imobiliarias.length === 0), {
    nivel: 'bloqueio', titulo: 'Público vazio.', detalhe: 'Escolha ao menos uma classificação e as imobiliárias.', acao: 'Escolher',
  });
  add('empreendimentos', !(e.empreendimentos && e.empreendimentos.length === 0), {
    nivel: 'bloqueio', titulo: 'Nenhum empreendimento.', detalhe: 'Sem empreendimento, nenhum ponto de etapa conta.', acao: 'Escolher',
  });

  const etapasZeradas = (Object.keys(e.etapas) as EtapaId[]).filter(et => !(e.etapas[et] > 0));
  add('regras', etapasZeradas.length < 3, {
    nivel: 'bloqueio', titulo: 'Etapas valem 0 pontos.', detalhe: 'Sem ponto padrão, só pontua o que a campanha define. Informe os pontos de visita, proposta e venda de cada empreendimento.', acao: 'Definir pontos',
  });
  const metasMortas = e.metas.filter(m => !(e.etapas[m.etapa] > 0));
  add('regras', metasMortas.length === 0, {
    nivel: 'bloqueio',
    titulo: metasMortas.length === 1 ? 'Uma meta nunca é atingida.' : `${metasMortas.length} metas nunca são atingidas.`,
    detalhe: `${[...new Set(metasMortas.map(m => ETAPA_CURTA[m.etapa][1]))].join(', ')} não pontuam, então não contam para meta.`,
    acao: 'Revisar metas',
  });
  const desprop = metasDesproporcionais(e.metas);
  const [menor, maior] = desprop[0] ?? [];
  add('regras', desprop.length === 0, {
    nivel: 'bloqueio', titulo: 'Bônus desproporcional.',
    detalhe: menor ? `${contarEtapa(menor.quantidade, menor.etapa)} dá +${menor.bonus}; ${contarEtapa(maior.quantidade, maior.etapa)} dão +${maior.bonus}.` : '',
    acao: 'Revisar metas',
  });
  if (e.saldoMeta) {
    const { total, metas, premios, saldo } = e.saldoMeta;
    const premia = metas > 0 || premios > 0;
    add('regras', !premia || total > 0, {
      nivel: 'bloqueio', titulo: 'Sem valor da meta.', detalhe: 'Metas e prêmios por posição saem do valor da meta de cada empreendimento.', acao: 'Informar valor',
    });
    add('regras', !premia || total <= 0 || saldo >= 0, {
      nivel: 'recomendado', titulo: 'Premiação acima do valor da meta.',
      detalhe: `Metas e prêmios somam ${(metas + premios).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}; o valor da meta é ${total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
      acao: 'Revisar',
    });
  }
  const pps = e.premiosPos.filter(p => e.classificacoes.includes(p.tipo));
  add('regras', pps.length > 0, { nivel: 'recomendado', titulo: 'Nenhum prêmio por posição.', detalhe: 'O ranking da campanha não premia ninguém.', acao: 'Adicionar' });
  add('regras', pps.every(p => !!p.premio_id || (p.pontos ?? 0) > 0), { nivel: 'bloqueio', titulo: 'Posição sem prêmio.', detalhe: 'Escolha o prêmio (ou os pontos) de cada posição ou remova a posição.', acao: 'Escolher' });

  const reg = e.regulamento?.trim() ?? '';
  add('regulamento', reg.length >= REGULAMENTO_MIN, {
    nivel: 'bloqueio',
    titulo: reg ? 'Regulamento genérico.' : 'Sem regulamento.',
    detalhe: reg ? 'Curto demais para cobrir quem participa, como pontua, desempate, prêmios e prazos.' : 'O corretor aceita o regulamento ao abrir a campanha.',
    acao: 'Escrever',
  });
  const faltam = camposAPreencher(reg);
  add('regulamento', faltam.length === 0, {
    nivel: 'bloqueio',
    titulo: 'Regulamento com campos a preencher.',
    detalhe: `Preencha ou apague: ${faltam.slice(0, 4).join(', ')}${faltam.length > 4 ? ` e mais ${faltam.length - 4}` : ''}.`,
    acao: 'Preencher',
  });

  const pendencias = checagens.filter(c => !c.ok).map(c => ({ secao: c.secao, ...c.p }))
    .sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'bloqueio' ? -1 : 1));
  const secoes = { info: 'ok', publico: 'ok', empreendimentos: 'ok', regras: 'ok', regulamento: 'ok' } as Record<SecaoId, Nivel>;
  for (const p of pendencias) if (secoes[p.secao] !== 'bloqueio') secoes[p.secao] = p.nivel;
  const bloqueios = pendencias.filter(p => p.nivel === 'bloqueio').length;
  return {
    pendencias, secoes, bloqueios,
    recomendacoes: pendencias.length - bloqueios,
    prontos: checagens.length - pendencias.length,
    total: checagens.length,
  };
}

/** Dias inteiros de hoje até a data (AAAA-MM-DD); negativo se já passou. */
export function diasAte(data: string, hoje = new Date()): number {
  const [a, m, d] = data.slice(0, 10).split('-').map(Number);
  const alvo = Date.UTC(a, m - 1, d);
  const h = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((alvo - h) / 86400000);
}

/** Simulação do que um corretor ganha com as regras (não grava nada). */
export function simular({ qtd, etapas, metas, teto }: {
  qtd: Record<EtapaId, number>; etapas: Record<EtapaId, number>; metas: Meta[]; teto: number | null;
}): { base: number; bonusMetas: number; bonus: number; total: number } {
  const base = (Object.keys(etapas) as EtapaId[]).reduce((s, et) => s + (qtd[et] || 0) * etapas[et], 0);
  // Etapa que não pontua não gera lançamento, então não conta para meta.
  const bonusMetas = metas.reduce((s, m) => s + (etapas[m.etapa] > 0 && (qtd[m.etapa] || 0) >= m.quantidade ? m.bonus : 0), 0);
  const bonus = teto != null ? Math.min(bonusMetas, teto) : bonusMetas;
  return { base, bonusMetas, bonus, total: base + bonus };
}

/** Fase da campanha (coluna calculada fase_campanha no banco). */
export const FASE: Record<string, { texto: string; cls: string }> = {
  rascunho: { texto: 'Rascunho', cls: 'text-zinc-400' },
  agendada: { texto: 'Agendada', cls: 'text-blue-400' },
  ativa: { texto: 'Ativa', cls: 'text-emerald-400' },
  apuracao: { texto: 'Em apuração', cls: 'text-amber-400' },
  contestacao: { texto: 'Prazo de contestação', cls: 'text-amber-400' },
  aguardando_publicacao: { texto: 'Pronta para publicar ganhadores', cls: 'text-amber-400' },
  encerrada: { texto: 'Encerrada', cls: 'text-zinc-400' },
};

/** Passo do ciclo (0 a 4) em que a fase está. */
export const CICLO = ['Criação', 'Vigência', 'Apuração', 'Contestação', 'Ganhadores publicados'];
export function passoDoCiclo(fase: string): number {
  return { rascunho: 0, agendada: 1, ativa: 1, apuracao: 2, contestacao: 3, aguardando_publicacao: 3, encerrada: 4 }[fase] ?? 0;
}
