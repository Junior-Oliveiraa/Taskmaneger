import React from 'react';
import { rotuloFase, type Fase } from '../../lib/sucessoCliente';
import type { Escala, Sentimento } from '../../lib/scPesquisa';
import { ROTULO_ESCALA, STATUS_TRATATIVA, type StatusTratativa } from '../../lib/scTratativa';

// Selo discreto da fase da jornada: círculo com véu ~15% e contorno ~40% na cor
// (mesma receita dos indicadores de status das Campanhas).
const COR: Record<Fase, string> = {
  compra: 'bg-sky-400/15 border-sky-400/40',
  obra: 'bg-amber-400/15 border-amber-400/40',
  vistoria: 'bg-violet-400/15 border-violet-400/40',
  entregue: 'bg-emerald-400/15 border-emerald-400/40',
  encerrada: 'bg-zinc-500/15 border-zinc-500/40',
};

export function SeloFase({ fase }: { fase: Fase }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300">
      <span aria-hidden className={`size-2.5 rounded-full border ${COR[fase]}`} />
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

const COR_SENTIMENTO: Record<Sentimento, string> = {
  positivo: 'bg-emerald-400/15 border-emerald-400/40',
  neutro: 'bg-amber-400/15 border-amber-400/40',
  negativo: 'bg-red-400/15 border-red-400/40',
};

/** Nota de uma resposta (ex.: "3 · NPS"), com a leitura em cor no mesmo desenho. */
export function SeloNota({ nota, indicador, sentimento }: { nota: number; indicador: Escala; sentimento: Sentimento }) {
  const leitura = sentimento === 'positivo' ? 'positiva' : sentimento === 'neutro' ? 'neutra' : 'negativa';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300" title={`Leitura ${leitura}`}>
      <span aria-hidden className={`size-2.5 rounded-full border ${COR_SENTIMENTO[sentimento]}`} />
      <span className="tabular-nums">{nota}</span>
      <span className="text-zinc-500">· {ROTULO_ESCALA[indicador]}</span>
      <span className="sr-only">, leitura {leitura}</span>
    </span>
  );
}

const COR_STATUS: Record<StatusTratativa, string> = {
  aberta: 'bg-sky-400/15 border-sky-400/40',
  em_andamento: 'bg-violet-400/15 border-violet-400/40',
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
