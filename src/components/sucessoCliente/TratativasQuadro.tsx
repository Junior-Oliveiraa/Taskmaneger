import React, { useState } from 'react';
import { CheckCircle2, Clock, Flag, RotateCcw } from 'lucide-react';
import { CARD, FOCO } from './kit';
import { STATUS_TRATATIVA, atrasada, type StatusTratativa, type TratativaSc } from '../../lib/scTratativa';
import { atualizarTratativa } from '../../lib/scTratativaApi';
import { useRecarregarSc } from './dados';
import { SeloNota } from './SeloFase';
import { AURORA, veu } from './cores';

// Quadro das tratativas, no desenho do kanban de Minhas tarefas. Arrastar entre
// Aberta e Em andamento muda o status. Resolver (pede causa e solução) e reabrir
// (pede motivo) abrem o painel da tratativa, onde esses dados são preenchidos.
// O card diz do que se trata (categoria + comentário do cliente) e quem cuida;
// sem responsável, dá para assumir ali mesmo. Resolvidas ficam compactas.

const COLUNAS: StatusTratativa[] = ['aberta', 'em_andamento', 'resolvida'];
const PONTO: Record<StatusTratativa, string> = {
  aberta: AURORA.azulClaro,
  em_andamento: AURORA.azul,
  resolvida: AURORA.verde,
};
const ORDEM: Record<StatusTratativa, string> = {
  aberta: 'Vencidas primeiro',
  em_andamento: 'Vencidas primeiro',
  resolvida: 'Mais recentes primeiro',
};
const POR_COLUNA = 20;
const RESOLVIDAS = 8;
const PILULA = 'inline-flex items-center gap-1 rounded-full border px-2 text-caption leading-5 whitespace-nowrap';

export interface TextosCard {
  cliente: string;
  unidade: string;
  fase: string;
  categoria: string | null;
  /** Nome de quem cuida; null = sem responsável. */
  responsavel: string | null;
  /** Reincidente, reaberta… (a prioridade tem selo próprio). */
  marcas: string[];
}

/** "Venceu há 3 dias", "Vence em 5 horas". */
function prazoCard(t: TratativaSc, agora: number): { texto: string; tom: string } {
  const diff = new Date(t.prazo).getTime() - agora;
  const horas = Math.max(1, Math.round(Math.abs(diff) / 3_600_000));
  const dias = Math.round(horas / 24);
  const quanto = horas < 48 ? `${horas} ${horas === 1 ? 'hora' : 'horas'}` : `${dias} dias`;
  if (diff < 0) return { texto: `Venceu há ${quanto}`, tom: 'text-orange-300' };
  return { texto: `Vence em ${quanto}`, tom: horas <= 24 ? 'text-orange-300' : 'text-zinc-400' };
}

const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();

function SeloPrioridade({ prioridade }: { prioridade: TratativaSc['prioridade'] }) {
  if (prioridade !== 'urgente' && prioridade !== 'alta') return null;
  const urgente = prioridade === 'urgente';
  return (
    <span className={`${PILULA} ${urgente ? 'border-orange-400/40 bg-orange-400/15 text-orange-200' : 'border-orange-400/25 bg-orange-400/10 text-orange-300'}`}>
      <Flag size={12} aria-hidden /> {urgente ? 'Urgente' : 'Prioridade alta'}
    </span>
  );
}

export default function TratativasQuadro({ lista, podeEditar, agora, onAbrir, onAssumir, textos }: {
  lista: TratativaSc[];
  podeEditar: boolean;
  agora: number;
  onAbrir: (id: string) => void;
  /** Atribui a tratativa a quem está usando; ausente = não mostra "Assumir". */
  onAssumir?: (id: string) => Promise<void>;
  textos: (t: TratativaSc) => TextosCard;
}) {
  const recarregar = useRecarregarSc();
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<StatusTratativa | null>(null);
  const [movendo, setMovendo] = useState<{ id: string; status: StatusTratativa } | null>(null);
  const [assumindo, setAssumindo] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [limites, setLimites] = useState<Partial<Record<StatusTratativa, number>>>({});
  const statusDe = (t: TratativaSc) => (movendo?.id === t.id ? movendo.status : t.status);

  async function soltar(destino: StatusTratativa) {
    const t = lista.find(x => x.id === arrastando);
    setArrastando(null);
    setAlvo(null);
    if (!t || t.status === destino) return;
    if (destino === 'resolvida' || t.status === 'resolvida') { onAbrir(t.id); return; }
    setErro('');
    setMovendo({ id: t.id, status: destino });
    try {
      await atualizarTratativa(t.id, { status: destino });
      await recarregar();
    } catch (e) {
      setErro((e as Error).message);
    }
    setMovendo(null);
  }

  async function assumir(id: string) {
    if (!onAssumir) return;
    setErro('');
    setAssumindo(id);
    try { await onAssumir(id); } catch (e) { setErro((e as Error).message); }
    setAssumindo(null);
  }

  const arrastavel = (t: TratativaSc) => ({
    draggable: podeEditar,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); setArrastando(t.id); },
    onDragEnd: () => { setArrastando(null); setAlvo(null); },
  });

  // Funções (não componentes): componente definido dentro do render remontaria o card no meio do arrasto.
  function card(t: TratativaSc) {
    const x = textos(t);
    const prazo = prazoCard(t, agora);
    return (
      <div {...arrastavel(t)}
        className={`${CARD} !rounded-xl relative p-3 flex flex-col gap-2 hover:bg-[#161619] hover:border-zinc-800 transition-colors focus-within:ring-2 focus-within:ring-blue-500/60 ${
          podeEditar ? 'cursor-grab active:cursor-grabbing' : ''} ${arrastando === t.id ? 'opacity-40' : ''}`}>
        <div className="flex items-center gap-2 min-h-5">
          <span className={`inline-flex items-center gap-1 text-caption tabular-nums ${prazo.tom}`}>
            <Clock size={13} aria-hidden /> {prazo.texto}
          </span>
          <span className="ml-auto"><SeloPrioridade prioridade={t.prioridade} /></span>
        </div>
        <div className="flex flex-col min-w-0">
          {/* O botão do nome cobre o card inteiro (after:inset-0): um clique em qualquer ponto abre a tratativa. */}
          <button type="button" onClick={() => onAbrir(t.id)}
            className="text-left text-body font-medium text-zinc-100 truncate focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl">
            {x.cliente}
          </button>
          <span className="text-caption text-zinc-500 truncate">{[x.unidade, x.fase].filter(Boolean).join(' · ')}</span>
        </div>
        <span className={`self-start rounded px-2 text-caption leading-5 ${x.categoria
          ? 'bg-zinc-800/70 text-zinc-200' : 'border border-dashed border-zinc-700 text-zinc-500'}`}>
          {x.categoria ?? 'Sem categoria'}
        </span>
        {t.comentario && (
          <p className="text-body text-zinc-400 line-clamp-2" title={t.comentario}>“{t.comentario}”</p>
        )}
        {x.marcas.length > 0 && <span className="text-caption text-orange-300">{x.marcas.join(' · ')}</span>}
        <div className="flex items-center gap-2 pt-2 mt-1 border-t border-zinc-900 text-caption min-h-9">
          <SeloNota nota={t.nota} indicador={t.indicador} sentimento={t.sentimento} />
          {x.responsavel ? (
            <span className="ml-auto inline-flex items-center gap-1.5 min-w-0 text-zinc-400">
              <span aria-hidden className="grid place-items-center size-5 shrink-0 rounded-full bg-sky-400/15 text-[10px] font-medium text-sky-200">{iniciais(x.responsavel)}</span>
              <span className="truncate">{x.responsavel}</span>
            </span>
          ) : (
            <span className="ml-auto inline-flex items-center gap-2">
              <span className="text-orange-300">Sem responsável</span>
              {onAssumir && (
                <button type="button" disabled={assumindo === t.id} onClick={() => void assumir(t.id)}
                  className={`relative z-10 h-7 px-2.5 rounded-md border border-zinc-800 text-caption font-medium text-zinc-200 hover:bg-[#1c1c20] hover:border-zinc-700 disabled:opacity-50 transition-colors ${FOCO}`}>
                  {assumindo === t.id ? 'Assumindo…' : 'Assumir'}
                </button>
              )}
            </span>
          )}
        </div>
      </div>
    );
  }

  function compacto(t: TratativaSc) {
    const x = textos(t);
    return (
      <div {...arrastavel(t)}
        className={`${CARD} !rounded-xl relative flex items-center gap-2.5 px-3 py-2 hover:bg-[#161619] hover:border-zinc-800 transition-colors focus-within:ring-2 focus-within:ring-blue-500/60 ${
          arrastando === t.id ? 'opacity-40' : ''}`}>
        <CheckCircle2 size={16} className="shrink-0 text-emerald-400/80" aria-hidden />
        <span className="flex flex-col min-w-0 flex-1">
          <button type="button" onClick={() => onAbrir(t.id)}
            className="text-left text-body text-zinc-100 truncate focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl">
            {x.cliente}
          </button>
          <span className="text-caption text-zinc-500 truncate">{x.unidade || x.categoria || ''}</span>
        </span>
        {!!t.reaberturas && (
          <span className={`${PILULA} border-zinc-800 text-zinc-400`} title={`Reaberta ${t.reaberturas} ${t.reaberturas === 1 ? 'vez' : 'vezes'}`}>
            <RotateCcw size={12} aria-hidden /> {t.reaberturas}×
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {erro && <p role="alert" className="text-body text-red-300">{erro}</p>}
      <div className="grid gap-3 items-start md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_300px]">
        {COLUNAS.map(col => {
          const itens = lista.filter(t => statusDe(t) === col);
          const resolvida = col === 'resolvida';
          const limite = limites[col] ?? (resolvida ? RESOLVIDAS : POR_COLUNA);
          return (
            <section key={col} aria-label={STATUS_TRATATIVA[col]}
              className={`rounded-2xl border flex flex-col min-w-0 transition-colors duration-150 ${resolvida ? 'md:col-span-2 xl:col-span-1' : ''} ${
                alvo === col ? 'bg-blue-500/5 border-blue-500/30' : 'bg-[#0c0c0e] border-zinc-900'}`}
              onDragOver={e => { if (arrastando) { e.preventDefault(); setAlvo(col); } }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setAlvo(a => (a === col ? null : a)); }}
              onDrop={e => { e.preventDefault(); void soltar(col); }}>
              <header className="flex items-center gap-2 h-12 px-4 shrink-0">
                <span aria-hidden className="size-2.5 rounded-full border" style={veu(PONTO[col])} />
                <h3 className={`text-body truncate ${itens.length ? 'font-medium text-zinc-100' : 'text-zinc-400'}`}>{STATUS_TRATATIVA[col]}</h3>
                <span className="text-body tabular-nums text-zinc-400">{itens.length}</span>
                {itens.length > 1 && <span className="ml-auto text-caption text-zinc-500 truncate">{ORDEM[col]}</span>}
              </header>
              <ul className={`px-2 pb-3 min-h-[120px] ${resolvida ? 'grid gap-1.5 md:grid-cols-2 xl:grid-cols-1 content-start' : 'flex flex-col gap-2'}`}>
                {!itens.length && <li className="px-2 py-1 text-body text-zinc-500">Nenhuma tratativa com esses filtros</li>}
                {itens.slice(0, limite).map(t => (
                  <li key={t.id}>{resolvida ? compacto(t) : card(t)}</li>
                ))}
                {itens.length > limite && (
                  <li className="md:col-span-2 xl:col-span-1">
                    <button type="button"
                      className={`w-full h-9 rounded-lg border border-dashed border-zinc-800 text-body text-zinc-400 hover:text-zinc-100 hover:bg-[#161619] transition-colors ${FOCO}`}
                      onClick={() => setLimites(l => ({ ...l, [col]: limite + (resolvida ? RESOLVIDAS * 2 : POR_COLUNA) }))}>
                      Mostrar mais {Math.min(itens.length - limite, resolvida ? RESOLVIDAS * 2 : POR_COLUNA)} de {itens.length - limite}
                    </button>
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
