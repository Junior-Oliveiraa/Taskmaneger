import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Texto que copia no clique (sem abrir o que está por trás). O ícone só aparece
 * ao passar o mouse ou focar pelo teclado; o espaço dele fica reservado para o
 * texto não se mexer. Depois de copiar, o visto fica por 1,5 s.
 */
export default function Copiavel({ texto, rotulo, children }: { texto: string; rotulo: string; children: React.ReactNode }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1500);
    } catch {
      // Sem permissão da área de transferência: nada a fazer além de não marcar como copiado.
    }
  }
  return (
    <button type="button" onClick={copiar} title={copiado ? 'Copiado!' : `Copiar ${rotulo}`} aria-label={`Copiar ${rotulo} ${texto}`}
      className="group inline-flex items-center gap-1.5 min-w-0 max-w-full whitespace-nowrap text-left rounded hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
      {children}
      {copiado
        ? <Check size={13} className="text-emerald-400 shrink-0" aria-hidden />
        : <Copy size={13} className="text-zinc-400 shrink-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" aria-hidden />}
      <span className="sr-only" aria-live="polite">{copiado ? 'Copiado' : ''}</span>
    </button>
  );
}
