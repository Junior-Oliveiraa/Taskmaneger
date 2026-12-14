import React from 'react';
import { rotuloFase, type Fase } from '../../lib/sucessoCliente';
import type { Escala, Sentimento } from '../../lib/scPesquisa';
import { ROTULO_ESCALA, STATUS_TRATATIVA, type StatusTratativa } from '../../lib/scTratativa';
import { AURORA, COR_SENTIMENTO, veu } from './cores';

// Selo discreto da fase da jornada: círculo com véu ~15% e contorno ~40% na cor
// (mesma receita dos indicadores de status das Campanhas). Cores da aurora, na
// ordem da jornada: azul claro → azul → petróleo → verde (aurora boreal).
export const COR_FASE: Record<Fase, string> = {
  compra: AURORA.azulClaro,
  obra: AURORA.azul,
  vistoria: AURORA.petroleo,
  entregue: AURORA.verde,
  encerrada: '#71717a',
};

export function SeloFase({ fase }: { fase: Fase }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300">
      <span aria-hidden className="size-2.5 rounded-full border" style={veu(COR_FASE[fase])} />
      {rotuloFase(fase)}
    </span>
  );
}

/** Situação da pesquisa, no mesmo desenho do selo da fase. */
export function SeloAtiva({ ativa }: { ativa: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300">
      <span aria-hidden className={`size-2.5 rounded-full border ${ativa ? 'bg-emerald-400/15 border-emerald-400/40' : 'bg-zinc-500/15 border-zinc-500/40'}`} />
      {ativa ? 'Ativa' : 'Desativada'}
    </span>
  );
}

/** Nota de uma resposta (ex.: "3 · NPS"), com a leitura em cor no mesmo desenho.
 *  Mesma paleta suave dos gráficos do Painel (cores.ts): neutro é cinza, não âmbar. */
export function SeloNota({ nota, indicador, sentimento }: { nota: number; indicador: Escala; sentimento: Sentimento }) {
  const leitura = sentimento === 'positivo' ? 'positiva' : sentimento === 'neutro' ? 'neutra' : 'negativa';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300" title={`Leitura ${leitura}`}>
      <span aria-hidden className="size-2.5 rounded-full border" style={veu(COR_SENTIMENTO[sentimento])} />
      <span className="tabular-nums">{nota}</span>
      <span className="text-zinc-500">· {ROTULO_ESCALA[indicador]}</span>
      <span className="sr-only">, leitura {leitura}</span>
    </span>
  );
}

const COR_STATUS: Record<StatusTratativa, string> = {
  aberta: 'bg-sky-400/15 border-sky-400/40',
  em_andamento: 'bg-blue-600/15 border-blue-600/40',
  resolvida: 'bg-emerald-400/15 border-emerald-400/40',
};

export function SeloStatusTratativa({ status }: { status: StatusTratativa }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300">
      <span aria-hidden className={`size-2.5 rounded-full border ${COR_STATUS[status]}`} />
      {STATUS_TRATATIVA[status]}
    </span>
  );
}
