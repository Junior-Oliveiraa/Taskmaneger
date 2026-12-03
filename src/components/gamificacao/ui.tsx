// Kit visual da Gamificação: a mesma estrutura de Início, Minhas tarefas e
// Caixa de entrada (fundo #08080a, cards #121214 com borda zinc-900 e raio
// 2xl, cabeçalho do card separado por linha, linhas com hover #161619,
// indicadores no KpiCard, filtros no ControleSegmentado). Usado no Orbit, na
// área do corretor e na LP pública — não importa nada do app interno.
import React, { useCallback, useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import { SelectLista } from '../comercial/CampoLista';

export const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60';
export const EASE = 'duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]';

/**
 * Destaque de pendência: com `ativo`, o elemento que recebe o ref rola para
 * o centro da tela e ganha um contorno azul que some sozinho (index.css,
 * .destaque-pendencia). Ref de callback: dispara quando o elemento aparece,
 * então funciona com telas que carregam os dados depois. Uma vez por montagem.
 */
export function useDestaque<T extends HTMLElement = HTMLElement>(ativo: boolean) {
  const feito = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return useCallback((el: T | null) => {
    if (!el || !ativo || feito.current) return;
    feito.current = true;
    requestAnimationFrame(() => {
      const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'center' });
      el.classList.remove('destaque-pendencia');
      void el.offsetWidth; // reinicia a animação
      el.classList.add('destaque-pendencia');
      timer.current = window.setTimeout(() => el.classList.remove('destaque-pendencia'), 2800);
    });
  }, [ativo]);
}

/** Superfície de card (igual ao KpiCard e ao quadro Minhas tarefas). */
export const CARD = 'bg-[#121214] border border-zinc-900 rounded-2xl shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]';

/**
 * Card com cabeçalho: o primeiro <header> filho vira a faixa de título
 * separada por linha (como em Minhas tarefas). Use com `p-4`.
 */
export const CARTAO =
  `${CARD} [&>header:first-child]:-mx-4 [&>header:first-child]:-mt-4 [&>header:first-child]:px-4 ` +
  '[&>header:first-child]:py-3 [&>header:first-child]:border-b [&>header:first-child]:border-zinc-900';

/** Caixa interna (formulário em linha, bloco de configuração). */
export const CAIXA = 'rounded-xl border border-zinc-900 bg-[#0c0c0e]';

export const BOTAO =
  `inline-flex items-center justify-center gap-1.5 h-8 [@media(pointer:coarse)]:h-10 px-3 rounded-lg border border-white/10 ` +
  `text-body font-medium text-zinc-200 hover:bg-[#1f1f23] active:scale-[0.98] transition disabled:opacity-50 disabled:pointer-events-none ${EASE} ${FOCO}`;
export const BOTAO_PRIMARIO =
  `inline-flex items-center justify-center gap-1.5 h-8 [@media(pointer:coarse)]:h-10 px-3 rounded-lg bg-blue-600 ` +
  `text-body font-medium text-white hover:bg-blue-500 active:scale-[0.98] transition disabled:opacity-50 disabled:pointer-events-none ${EASE} ${FOCO}`;
export const LINK = `inline-flex items-center gap-1 rounded text-body font-medium text-zinc-400 hover:text-zinc-100 transition-colors ${FOCO}`;

export const CAMPO =
  'h-8 [@media(pointer:coarse)]:h-10 rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 text-body text-zinc-100 ' +
  'placeholder:text-zinc-500 outline-none focus:border-zinc-600 [color-scheme:dark] disabled:opacity-60';
export const AREA_TEXTO =
  'rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 py-2 text-body text-zinc-100 placeholder:text-zinc-500 ' +
  'outline-none focus:border-zinc-600 disabled:opacity-60';

/**
 * Campo numérico com os botões de subir e descer do próprio projeto (as setas
 * nativas do navegador ficam escondidas). As setas do teclado continuam
 * funcionando no campo; os botões ficam fora do Tab.
 */
export function CampoNumero({ valor, onValor, min, max, step = 1, className = '', classeInput = '', ...resto }: {
  valor: string;
  onValor: (v: string) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Largura e posição do conjunto (ex.: w-24). */
  className?: string;
  /** Classes extras do campo (ex.: tamanho do número). */
  classeInput?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step' | 'className'>) {
  const casas = (String(step).split('.')[1] ?? '').length;
  const mudar = (direcao: 1 | -1) => {
    const atual = Number(String(valor).replace(',', '.')) || 0;
    let v = Math.round((atual + direcao * step) * 10 ** casas) / 10 ** casas;
    if (min != null) v = Math.max(min, v);
    if (max != null) v = Math.min(max, v);
    onValor(String(v));
  };
  // Os botões formam uma faixa encostada na borda direita, dentro do campo,
  // separada do número por uma linha (mesma cor da borda do CAMPO).
  const seta = `flex-1 min-h-0 inline-flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-[#1f1f23] active:bg-[#26262b] transition-colors disabled:opacity-40 disabled:pointer-events-none ${EASE}`;
  return (
    <div className={`relative ${className}`}>
      <input
        {...resto}
        type="number" inputMode="decimal" min={min} max={max} step={step}
        value={valor} onChange={e => onValor(e.target.value)}
        className={`${CAMPO} w-full pr-9 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${classeInput}`}
      />
      <span className="absolute inset-y-px right-px w-6 flex flex-col border-l border-zinc-800 rounded-r-[7px] overflow-hidden">
        <button type="button" tabIndex={-1} aria-label="Aumentar" disabled={resto.disabled} onClick={() => mudar(1)} className={seta}>
          <ChevronUp size={12} aria-hidden />
        </button>
        <span aria-hidden className="h-px bg-zinc-800" />
        <button type="button" tabIndex={-1} aria-label="Diminuir" disabled={resto.disabled} onClick={() => mudar(-1)} className={seta}>
          <ChevronDown size={12} aria-hidden />
        </button>
      </span>
    </div>
  );
}

/**
 * Linha do tempo em chevrons (setas encaixadas): Campanhas (ciclo da campanha)
 * e Calculadora (passos). Use com `clipPath: formaChevron(i, n)` e
 * `marginLeft: i === 0 ? 0 : -(PONTA_CHEVRON - 3)`; a lista leva
 * `flex rounded-md overflow-hidden`. Cores: atual bg-blue-500/25 (flex-[1.5]),
 * feito bg-blue-500/10 text-blue-200 com ✓, futuro bg-[#1a1a1d] text-zinc-500.
 */
export const PONTA_CHEVRON = 10; // px da ponta da seta
export function formaChevron(i: number, n: number): string {
  const dir = i === n - 1 ? '100% 0, 100% 100%' : `calc(100% - ${PONTA_CHEVRON}px) 0, 100% 50%, calc(100% - ${PONTA_CHEVRON}px) 100%`;
  const esq = i === 0 ? '0 100%' : `0 100%, ${PONTA_CHEVRON}px 50%`;
  return `polygon(0 0, ${dir}, ${esq})`;
}

/** Cabeçalho de tabela e linha clicável/escaneável. */
export const CAB_TABELA = 'text-left text-caption font-medium text-zinc-500 border-b border-zinc-900';
export const LINHA = `border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors ${EASE}`;

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" aria-hidden /> {texto}</div>;
}

/** Estado vazio (mesmo do quadro Minhas tarefas). */
export function Vazio({ icone: Icone, titulo, texto, acao }: { icone: LucideIcon; titulo: string; texto?: string; acao?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-10">
      <span className="size-10 inline-flex items-center justify-center rounded-xl bg-[#1f1f23] border border-white/10">
        <Icone size={18} className="text-zinc-400" aria-hidden />
      </span>
      <p className="mt-3 text-body font-medium text-zinc-200">{titulo}</p>
      {texto && <p className="mt-1 text-caption text-zinc-400 max-w-[40ch]">{texto}</p>}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

/** Aviso de resultado de uma ação, no topo da tela. */
export function Aviso({ texto, onFechar }: { texto: string; onFechar: () => void }) {
  if (!texto) return null;
  return (
    <div role="status" className={`${CARD} flex items-start justify-between gap-3 px-4 py-3 text-body text-zinc-200`}>
      <span>{texto}</span>
      <button type="button" onClick={onFechar} aria-label="Fechar aviso" className={`shrink-0 size-6 inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/** Indicador simples (rótulo, número, nota) no padrão do KpiCard. */
export function Indicador({ icone: Icone, titulo, valor, nota, destaque }: {
  icone: LucideIcon; titulo: string; valor: React.ReactNode; nota?: React.ReactNode; destaque?: boolean;
}) {
  return (
    <section aria-label={titulo} className={`h-full flex flex-col gap-3 p-4 ${CARD}`}>
      <header className="flex items-center gap-2.5 h-8">
        <span className={`size-8 shrink-0 inline-flex items-center justify-center rounded-lg border ${destaque ? 'bg-blue-500/10 border-blue-500/25 text-blue-300' : 'bg-[#1f1f23] border-white/10 text-zinc-300'}`}>
          <Icone size={16} aria-hidden />
        </span>
        <h2 className="text-body font-medium text-zinc-300 truncate">{titulo}</h2>
      </header>
      <span className="text-metric font-semibold tabular-nums text-zinc-50">{valor}</span>
      {nota && <div className="mt-auto text-caption text-zinc-400">{nota}</div>}
    </section>
  );
}

/**
 * Lista suspensa da Gamificação: o menu próprio do app (SelectLista) com o
 * visual do CAMPO, no lugar do <select> nativo, que abre o menu do sistema.
 */
export function Lista<T extends string>({ valor, onChange, opcoes, ariaLabel, disabled, placeholder, className = 'min-w-[160px]' }: {
  valor: T | '';
  onChange: (v: T) => void;
  opcoes: { value: T; label: string }[];
  ariaLabel?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Largura do campo (o menu acompanha). */
  className?: string;
}) {
  return (
    <div className={className}>
      <SelectLista value={valor} onChange={v => onChange(v as T)} opcoes={opcoes} ariaLabel={ariaLabel} disabled={disabled}
        placeholder={placeholder} classeGatilho={`${CAMPO} w-full gap-2 text-left hover:border-zinc-700 disabled:cursor-not-allowed`} />
    </div>
  );
}
