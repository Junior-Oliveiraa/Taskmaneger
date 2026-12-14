// Paleta do Sucesso do Cliente: estilo aurora boreal com as cores escolhidas
// pelo usuário em 2026-12-13 (azul #3D5BA9, azul claro #29ABE2, verde #29D09B,
// degradê de botão #14789D → #2BC39B, cinza ardósia #466E8A, escuro #333333).
// A aurora fica na decoração (fundo, abas, avatar, botão principal). Nos DADOS a
// cor diz o quanto importa: o que está bem fica frio e apagado; perigo (crítico,
// detrator, vencida) em vermelho bordô. A leitura nunca depende só da cor.
// As classes Tailwind de destaque (blue, sky, emerald, teal, violet, amber, orange, red)
// são remapeadas para esta paleta pela classe `.aurora` em src/index.css.
import type React from 'react';
import type { FaixaSaude } from '../../lib/scSaude';
import type { Sentimento } from '../../lib/scPesquisa';

/** Cores da aurora (decoração) e os dois bordôs: `urgente` = perigo, `prazo` = prazo menor (pedido de 2026-12-13: nada em laranja). */
export const AURORA = {
  azul: '#3d5ba9',
  azulClaro: '#29abe2',
  verde: '#29d09b',
  verdeAgua: '#2bc39b',
  /** Azul-petróleo: início do degradê dos botões. */
  petroleo: '#14789d',
  /** Cinza ardósia (cinza azulado). */
  ardosia: '#466e8a',
  escuro: '#333333',
  /** Azul neon (linha do NPS); tom em --sc-linha. */
  azulNeon: 'var(--sc-linha, #3b76ff)',
  /** Vermelho bordô: detrator / leitura negativa. */
  bordo: '#8b1e3f',
  /** Bordô suave: prazos menores (plano vencido, pendentes, falha). Tom por tema em --sc-prazo. */
  prazo: 'var(--sc-prazo, #9c4a62)',
  /** Bordô: o que é perigo de verdade (crítico, detrator, tratativa vencida). Tom por tema em --sc-negativo. */
  urgente: 'var(--sc-negativo, #8b1e3f)',
  neutro: '#71717a',
} as const;

// Escala de preocupação (pedidos de 2026-12-13), com a paleta do usuário: saudável
// no verde, atenção no azul claro, risco no azul e o perigo em vermelho bordô. O azul
// #3D5BA9 fica abaixo de 3:1 no card escuro (2,6); a leitura vem do nome e do número.
const ALERTA = 'var(--sc-atencao, #29abe2)'; // vale observar: azul claro da paleta
const RISCO = 'var(--sc-risco, #3d5ba9)'; // azul da paleta: preocupa

/** Degradê da aurora (azul → azul claro → verde-água → verde), para traços e anéis de destaque. */
export const AURORA_DEGRADE = `linear-gradient(90deg, ${AURORA.azul}, ${AURORA.azulClaro}, ${AURORA.verdeAgua}, ${AURORA.verde})`;

/** Degradê do botão principal (petróleo → verde-água). */
export const DEGRADE_BOTAO = `linear-gradient(135deg, ${AURORA.petroleo}, ${AURORA.verdeAgua})`;

/** Leitura da nota (detrator/neutro/promotor; negativa/neutra/positiva).
 *  Positivo/promotor no verde da aurora e negativo/detrator em vermelho bordô (pedidos de 2026-12-13); as
 *  variáveis --sc-positivo e --sc-negativo (index.css) ajustam o tom por tema para ler sobre o card. */
export const COR_SENTIMENTO: Record<Sentimento, string> = { negativo: AURORA.urgente, neutro: '#71717a', positivo: `var(--sc-positivo, ${AURORA.verde})` };

/** Degradê vertical das colunas de notas (topo → base), na família de cada leitura. */
export const DEGRADE_SENTIMENTO: Record<Sentimento, [string, string]> = {
  negativo: [COR_SENTIMENTO.negativo, '#6e1530'],
  neutro: ['#8b8b94', '#5c5c66'],
  positivo: [COR_SENTIMENTO.positivo, AURORA.petroleo],
};

/** Faixas de saúde (paleta do usuário): verde, azul claro, azul e bordô no crítico. */
export const COR_FAIXA: Record<FaixaSaude, string> = {
  saudavel: COR_SENTIMENTO.positivo, // verde neon da aurora, igual ao promotor (pedido de 2026-12-13)
  atencao: ALERTA,
  risco: RISCO,
  critico: AURORA.urgente,
  sem_dados: '#71717a',
};

/** Selo discreto: véu ~15% e contorno ~40% na cor (mesma receita dos selos de fase). */
export const veu = (cor: string): React.CSSProperties => ({
  background: `color-mix(in srgb, ${cor} 15%, transparent)`,
  borderColor: `color-mix(in srgb, ${cor} 40%, transparent)`,
});

/** Receita dos cards de fila do CRM (Comercial › Leads: "Ações para agora"…), com o fundo mais cheio (18%, pedido de 2026-12-13) e contorno a 30% na cor. */
export const cartaoCrm = (cor: string): React.CSSProperties => ({
  background: `color-mix(in srgb, ${cor} 18%, transparent)`,
  borderColor: `color-mix(in srgb, ${cor} 30%, transparent)`,
});

/** Hachura de "sem dados" (acompanha o tema). */
export const HACHURA = 'repeating-linear-gradient(135deg, var(--t-border-strong) 0 3px, transparent 3px 6px)';
