import React from 'react';
import { AURORA } from './cores';

// Brilho de fundo "aurora" do Sucesso do Cliente: manchas desfocadas de azul,
// azul claro, verde-água e verde (aurora boreal), em baixa opacidade, atrás do
// conteúdo. Só decoração (aria-hidden, sem clique). O pai precisa de `relative`
// e `isolate`.

const mancha = (cor: string, pos: React.CSSProperties, tam: string, opacidade: number): React.CSSProperties => ({
  ...pos,
  width: tam,
  height: tam,
  opacity: opacidade,
  background: `radial-gradient(closest-side, ${cor}, transparent)`,
});

export default function Aurora({ intensidade = 1, className = '' }: { intensidade?: number; className?: string }) {
  const o = (v: number) => Math.min(1, v * intensidade);
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] overflow-hidden ${className}`}>
      <span className="absolute rounded-full blur-3xl" style={mancha(AURORA.azul, { left: '-8%', top: '-55%' }, '55%', o(0.26))} />
      <span className="absolute rounded-full blur-3xl" style={mancha(AURORA.azulClaro, { left: '22%', top: '-70%' }, '45%', o(0.16))} />
      <span className="absolute rounded-full blur-3xl" style={mancha(AURORA.petroleo, { right: '12%', top: '-60%' }, '50%', o(0.22))} />
      <span className="absolute rounded-full blur-3xl" style={mancha(AURORA.verde, { right: '-10%', top: '-40%' }, '40%', o(0.12))} />
    </div>
  );
}
