import React from 'react';
import { Send } from 'lucide-react';
import { BOTAO } from './kit';
import { FAIXAS_SAUDE, faixaDaNota, rotuloFaixa, type SaudeCliente } from '../../lib/scSaude';
import { COR_FAIXA, HACHURA, veu } from './cores';

// Selo da saúde do cliente, no mesmo desenho do selo da fase (cor + texto, nunca só cor).
// Cores da paleta suave (cores.ts), as mesmas da barra da saúde da carteira.

export function SeloSaude({ saude }: { saude: Pick<SaudeCliente, 'faixa' | 'nota'> }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-zinc-300">
      <span aria-hidden className="size-2.5 rounded-full border" style={veu(COR_FAIXA[saude.faixa])} />
      {saude.faixa === 'sem_dados' ? 'Sem dados' : rotuloFaixa(saude.faixa)}
      {saude.nota != null && <span className="tabular-nums text-zinc-500">{saude.nota}</span>}
    </span>
  );
}

/**
 * Régua 0–100 com as quatro faixas (crítico → saudável) e um marcador na nota.
 * A faixa do cliente fica cheia; as outras, num véu. A leitura vem do texto ao lado.
 */
export function ReguaSaude({ nota, faixa, className = '' }: Pick<SaudeCliente, 'nota' | 'faixa'> & { className?: string }) {
  const faixas = [...FAIXAS_SAUDE].reverse(); // 0 → 100
  const rotulo = nota == null ? 'Saúde sem dados suficientes' : `Saúde ${nota} de 100, ${rotuloFaixa(faixa).toLowerCase()}`;
  return (
    <div role="img" aria-label={rotulo} className={`relative py-1 ${className}`}>
      <div className="flex h-1.5 gap-[2px] overflow-hidden rounded-full">
        {faixas.map(f => (
          <span key={f.id} className="h-full" style={{
            flexGrow: f.ate - f.de + 1,
            background: nota == null ? HACHURA : f.id === faixa ? COR_FAIXA[f.id] : `color-mix(in srgb, ${COR_FAIXA[f.id]} 22%, transparent)`,
          }} />
        ))}
      </div>
      {nota != null && (
        <span aria-hidden className="absolute top-0 h-3.5 w-[3px] -translate-x-1/2 rounded-full bg-zinc-50 ring-2 ring-[#0c0c0e]"
          style={{ left: `${Math.max(1.5, Math.min(98.5, nota))}%` }} />
      )}
    </div>
  );
}

/** Barra de um fator (0–100), na cor da faixa que a nota do fator teria. */
function BarraFator({ nota }: { nota: number }) {
  return (
    <span aria-hidden className="block h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/70">
      <span className="block h-full rounded-full" style={{ width: `${Math.max(2, nota)}%`, background: COR_FAIXA[faixaDaNota(nota)] }} />
    </span>
  );
}

/** Bloco da ficha: nota na régua, motivo do crítico e cada fator com dado numa barra. */
export function BlocoSaude({ saude, onEnviarPesquisa }: { saude: SaudeCliente; onEnviarPesquisa?: () => void }) {
  // Fatores com dado, do que mais puxa a nota para baixo ao que menos puxa.
  const comDado = saude.fatores.filter(f => f.nota != null)
    .sort((a, b) => b.pesoEfetivo * (100 - (b.nota as number)) - a.pesoEfetivo * (100 - (a.nota as number)) || b.peso - a.peso);
  const semNota = saude.nota == null;
  const semPesquisa = saude.fatores.find(f => f.id === 'satisfacao')?.nota == null;
  return (
    <section aria-label="Saúde do cliente" className="rounded-xl border border-zinc-900 bg-[#0c0c0e] p-4 flex flex-col gap-4">
      {semNota && !saude.critico ? (
        <div className="flex flex-wrap items-center gap-4">
          <span aria-hidden className="size-12 shrink-0 inline-flex items-center justify-center rounded-full border-2 border-dashed border-zinc-700 text-body text-zinc-500">?</span>
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <h3 className="text-body font-semibold text-zinc-100">Saúde do cliente ainda sem nota</h3>
            <p className="text-body text-zinc-400">
              {semPesquisa ? 'A nota aparece depois da primeira pesquisa respondida.' : 'Faltam dados de tratativas, prazos ou vistoria para a nota.'}
            </p>
          </div>
          {semPesquisa && onEnviarPesquisa && (
            <button type="button" className={BOTAO} onClick={onEnviarPesquisa}>
              <Send size={14} aria-hidden /> Enviar pesquisa
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-body font-semibold text-zinc-100">Saúde do cliente</h3>
            <span className="text-body"><SeloSaude saude={saude} /></span>
          </div>
          {saude.nota != null && <ReguaSaude nota={saude.nota} faixa={saude.faixa} />}
          {saude.critico && <p className="text-caption text-orange-300">{saude.critico}</p>}
        </>
      )}
      {comDado.length > 0 && (
        <ul className="flex flex-col gap-2.5" aria-label="Fatores da saúde">
          {comDado.map(f => (
            <li key={f.id} className="flex flex-col gap-1 text-caption">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-zinc-300">{f.label} <span className="text-zinc-500">· peso {Math.round(f.pesoEfetivo)}% · {f.motivo}</span></span>
                <span className="shrink-0 tabular-nums text-zinc-300">{f.nota}</span>
              </span>
              <BarraFator nota={f.nota as number} />
            </li>
          ))}
        </ul>
      )}
      <ul aria-label="Faixas da saúde" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-zinc-900 pt-3 text-caption">
        {FAIXAS_SAUDE.map(f => (
          <li key={f.id} className={`inline-flex items-center gap-1.5 ${f.id === saude.faixa ? 'font-medium text-zinc-200' : 'text-zinc-500'}`}
            title={`${f.de} a ${f.ate}`}>
            <span aria-hidden className="size-2 rounded-full" style={{ background: COR_FAIXA[f.id] }} />
            {f.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
