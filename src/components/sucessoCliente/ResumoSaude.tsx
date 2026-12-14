import React from 'react';
import { Clock, FlaskConical } from 'lucide-react';
import { BOTAO } from './kit';
import { type ClienteLinha } from '../../lib/sucessoCliente';
import { ehFicticio } from '../../lib/scFicticios';
import { FAIXAS_SAUDE, cobertura, contarFaixas, type FaixaSaude, type SaudeCliente } from '../../lib/scSaude';
import { useAlternarFicticios, useModoFicticios } from './Ficticios';
import { COR_FAIXA, HACHURA, cartaoCrm } from './cores';

// Topo do cartão da carteira na aba Clientes (desenho aprovado em 2026-12-13):
// cobertura (quantos têm nota) e a carteira inteira numa barra. A barra é a
// situação de hoje, sem filtros; cada item da legenda filtra a lista abaixo.
// A antiga fila "sem plano de ação" virou a situação "Sem plano" da lista.

export default function ResumoSaude({ clientes, saude, faixa, onFaixa }: {
  clientes: ClienteLinha[];
  saude: Map<number, SaudeCliente> | null | undefined;
  /** Faixa filtrada na lista (vazio = todas). */
  faixa: FaixaSaude | '';
  onFaixa: (f: FaixaSaude | '') => void;
}) {
  const modoFicticios = useModoFicticios();
  const alternarFicticios = useAlternarFicticios();

  // Espaço reservado enquanto calcula: a lista abaixo não pula quando a saúde chega.
  if (!saude) return <div aria-hidden className="h-[104px] rounded-xl bg-zinc-900/40 animate-pulse" />;

  const total = contarFaixas([...saude.values()]);
  const cob = cobertura(total);
  // Só no modo "Reais e fictícios": no "Só fictícios" não há nada misturado.
  const temFicticio = modoFicticios === 'todos' && clientes.some(c => ehFicticio(c.pessoa.idpessoa_cv));
  const faixas: { id: FaixaSaude; label: string }[] = [...FAIXAS_SAUDE, { id: 'sem_dados', label: 'Sem dados' }];
  const descricaoBarra = `Carteira de ${cob.total} clientes: ` + faixas.map(f => `${total[f.id]} ${f.label.toLowerCase()}`).join(', ');

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="saude-carteira" className="text-body font-medium text-zinc-200">Saúde da carteira</h2>
        <span className="inline-flex items-center gap-1.5 text-caption text-zinc-500">
          <Clock size={14} aria-hidden /> Barra: hoje, toda a carteira · os filtros valem para a lista
        </span>
      </header>

      {temFicticio && (
        <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-body text-zinc-300">
          <FlaskConical size={16} className="shrink-0 text-zinc-400" aria-hidden />
          <p className="flex-1 min-w-[220px]">Há dados fictícios misturados aos reais. Eles aparecem com a etiqueta Demo.</p>
          <button type="button" className={BOTAO} onClick={alternarFicticios}>Ocultar fictícios</button>
        </div>
      )}

      {/* Cobertura: quantos clientes já têm nota de saúde. */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <span className="text-title font-semibold tabular-nums text-zinc-50">{cob.avaliados}</span>
        <span className="text-body text-zinc-400">de <span className="tabular-nums">{cob.total}</span> clientes com saúde avaliada</span>
        {/* Cobertura baixa é aviso, não perigo: fica neutra (o bordô é só do crítico). */}
        <span className={`rounded-full border px-2 py-0.5 text-caption tabular-nums ${cob.pct < 50 ? 'border-dashed border-zinc-600 text-zinc-300' : 'border-zinc-800 text-zinc-400'}`}>
          {cob.pct}% de cobertura
        </span>
        {total.sem_dados > 0 && (
          <button type="button" className={`${BOTAO} sm:ml-auto`} aria-pressed={faixa === 'sem_dados'}
            onClick={() => onFaixa(faixa === 'sem_dados' ? '' : 'sem_dados')}>
            {faixa === 'sem_dados' ? 'Mostrar todos' : `Ver os ${total.sem_dados} sem dados`}
          </button>
        )}
      </div>

      {cob.total > 0 && (
        <div className="flex flex-col gap-3">
          {/* Cada faixa desenhada como os cards de fila do CRM: fundo translúcido e contorno na cor.
              Faixas encostadas: contorno em cima e embaixo; nas laterais só nas pontas da barra. */}
          <div role="img" aria-label={descricaoBarra} className="flex h-5">
            {faixas.filter(f => total[f.id] > 0).map(f => (
              <span key={f.id} className={`h-full min-w-2 border-y first:border-l first:rounded-l-md last:border-r last:rounded-r-md transition-opacity ${faixa && faixa !== f.id ? 'opacity-30' : ''} ${f.id === 'sem_dados' ? 'border-zinc-800' : ''}`}
                style={{ flexGrow: total[f.id], ...(f.id === 'sem_dados' ? { background: HACHURA } : cartaoCrm(COR_FAIXA[f.id])) }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-2 gap-y-1 text-body text-zinc-400">
            {faixas.map(f => {
              const ativa = faixa === f.id;
              return (
                <li key={f.id}>
                  <button type="button" aria-pressed={ativa} onClick={() => onFaixa(ativa ? '' : f.id)}
                    title={ativa ? 'Mostrar todas as faixas' : `Filtrar a lista: ${f.label}`}
                    className={`inline-flex items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-[#1a1a1d] hover:text-zinc-200 ${ativa ? 'bg-[#1a1a1d] text-zinc-200' : ''} ${faixa && !ativa ? 'opacity-60' : ''}`}>
                    <span aria-hidden className={`size-3 rounded-[3px] border ${f.id === 'sem_dados' ? 'border-zinc-600' : ''}`}
                      style={f.id === 'sem_dados' ? { background: HACHURA } : cartaoCrm(COR_FAIXA[f.id])} />
                    {f.id === 'critico' && total.critico > 0 ? (
                      <>
                        <span className="font-medium" style={{ color: COR_FAIXA.critico }}>{f.label}</span>
                        <span className="tabular-nums font-semibold" style={{ color: COR_FAIXA.critico }}>{total[f.id]}</span>
                        {cob.avaliados > 0 && <span className="text-caption" style={{ color: COR_FAIXA.critico }}>{cob.criticosPct}% dos avaliados</span>}
                      </>
                    ) : (
                      <>{f.label} <span className="tabular-nums text-zinc-100">{total[f.id]}</span></>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
