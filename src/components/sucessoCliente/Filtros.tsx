import React from 'react';
import { FilterX } from 'lucide-react';
import { LINK } from './kit';

/** Filtro com rótulo visível (o texto de dentro do campo some quando há valor). */
export function Filtro({ rotulo, children, className = '' }: { rotulo: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <span className="text-caption text-zinc-400">{rotulo}</span>
      {children}
    </div>
  );
}

/** "Limpar filtros": só aparece com algum filtro fora do padrão. */
export function LimparFiltros({ ativo, onLimpar }: { ativo: boolean; onLimpar: () => void }) {
  if (!ativo) return null;
  return (
    <button type="button" className={`${LINK} self-end h-8 [@media(pointer:coarse)]:h-10`} onClick={onLimpar}>
      <FilterX size={14} aria-hidden /> Limpar filtros
    </button>
  );
}
