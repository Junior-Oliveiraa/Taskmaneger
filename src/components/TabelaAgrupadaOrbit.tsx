import React, { useMemo } from 'react';
import { ArrowUpRight, Layers } from 'lucide-react';
import { SiengeTabelaVendaColuna, SiengeTabelaVendaUnidade, SiengeTabelaVendaVersao } from '../types';
import { LP_SITUACAO_LABELS, formatLpValor, formatMoeda } from '../lib/lpCorretor';
import { colunaAreaDe, colunasUnificadas } from '../lib/tabelaAgrupada';

// Tabela de Vendas de uma página agrupada (ex.: Uchôa). Ela não tem unidades
// próprias: mostra, só para consulta, as da versão principal de cada
// empreendimento reunido — a mesma que a Tabela Corretor dela serve. Colunas de
// mesmo nome em empreendimentos diferentes são uma só, e quem não tem a coluna
// mostra "—". Criar coluna, importar e editar continuam sendo na tabela de cada
// empreendimento; o nome dele na linha leva até lá.

const SITUACAO_COR: Record<string, string> = {
  disponivel: 'bg-emerald-400',
  reservado: 'bg-amber-400',
  vendida: 'bg-blue-400',
  permuta: 'bg-violet-400',
  bloqueada: 'bg-zinc-500',
};

export default function TabelaAgrupadaOrbit({ membros, versoes, unidades, colunas, filtrar, onAbrirEmpreendimento }: {
  /** Empreendimentos reunidos, na ordem escolhida no painel. */
  membros: { id: string; name: string }[];
  versoes: SiengeTabelaVendaVersao[];
  unidades: SiengeTabelaVendaUnidade[];
  colunas: SiengeTabelaVendaColuna[];
  /** Busca e filtro de situação da barra de cima. */
  filtrar: (lista: SiengeTabelaVendaUnidade[]) => SiengeTabelaVendaUnidade[];
  onAbrirEmpreendimento: (projectId: string) => void;
}) {
  const porMembro = useMemo(() => membros.map(m => {
    const principal = versoes.find(v => v.projectId === m.id && v.principal) || null;
    const cols = principal ? colunas.filter(c => c.versaoId === principal.id) : [];
    const uns = principal
      ? unidades.filter(u => u.versaoId === principal.id).sort((a, b) => a.unidade.localeCompare(b.unidade, 'pt-BR', { numeric: true }))
      : [];
    return { ...m, principal, colunas: cols, area: colunaAreaDe(cols), unidades: uns };
  }), [membros, versoes, unidades, colunas]);

  const unificadas = useMemo(
    () => colunasUnificadas(porMembro.map(m => ({ projectId: m.id, colunas: m.colunas }))),
    [porMembro]
  );

  const linhas = useMemo(() => {
    const todas = porMembro.flatMap(m => m.unidades.map(u => ({ membro: m, u })));
    const visiveis = new Set(filtrar(todas.map(l => l.u)).map(u => u.id));
    return todas.filter(l => visiveis.has(l.u.id));
  }, [porMembro, filtrar]);

  const total = porMembro.reduce((s, m) => s + m.unidades.length, 0);
  const TH = 'px-3 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider whitespace-nowrap border-b border-zinc-800';
  const TD = 'px-3 py-2 text-xs whitespace-nowrap border-b border-zinc-900';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2 p-3 bg-blue-500/[0.05] border border-blue-500/20 rounded-xl">
        <Layers size={14} className="text-blue-400 shrink-0 mt-0.5" />
        <div className="text-[11px] text-zinc-400 leading-relaxed">
          <p className="text-xs font-semibold text-zinc-200">Tabela agrupada — só consulta</p>
          {membros.length === 0
            ? <p>Nenhum empreendimento escolhido. Abra Tabela Corretor e adicione os empreendimentos desta tabela.</p>
            : (
              <p>
                Reúne a versão principal de {membros.map(m => m.name).join(', ')} ({total} {total === 1 ? 'unidade' : 'unidades'}).
                Para editar valores, importar ou criar colunas, abra a tabela do empreendimento — clique no nome dele na linha.
                Colunas com o mesmo nome aparecem uma vez só.
              </p>
            )}
        </div>
      </div>

      {porMembro.some(m => !m.principal) && (
        <p className="text-[11px] text-amber-400">
          Sem tabela de vendas ainda: {porMembro.filter(m => !m.principal).map(m => m.name).join(', ')}.
        </p>
      )}

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th className={TH}>Empreendimento</th>
              <th className={TH}>Unidade</th>
              <th className={`${TH} text-right`}>Valor da unidade</th>
              <th className={TH}>Situação</th>
              <th className={`${TH} text-right`}>Área</th>
              {unificadas.map(c => <th key={c.id} className={`${TH} ${c.tipo === 'texto' ? '' : 'text-right'}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ membro, u }) => (
              <tr key={u.id} className="hover:bg-zinc-900/40 transition-colors">
                <td className={TD}>
                  <button
                    type="button"
                    onClick={() => onAbrirEmpreendimento(membro.id)}
                    title={`Abrir a tabela de ${membro.name}`}
                    className="inline-flex items-center gap-1 font-semibold text-zinc-200 hover:text-blue-300 transition-colors"
                  >
                    {membro.name} <ArrowUpRight size={11} className="text-zinc-600" />
                  </button>
                </td>
                <td className={`${TD} font-semibold text-zinc-100`}>{u.unidade}</td>
                <td className={`${TD} text-right text-zinc-200 tabular-nums`}>{u.valorTabela > 0 ? formatMoeda(u.valorTabela) : '—'}</td>
                <td className={TD}>
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    <span className={`w-1.5 h-1.5 rounded-[2px] ${SITUACAO_COR[u.situacao] || 'bg-zinc-500'}`} />
                    {LP_SITUACAO_LABELS[u.situacao]}
                  </span>
                </td>
                <td className={`${TD} text-right text-zinc-400 tabular-nums`}>
                  {membro.area ? formatLpValor('area', u.camposExtra?.[membro.area.key]) : '—'}
                </td>
                {unificadas.map(c => {
                  const key = c.chaves.get(membro.id);
                  const valor = key ? u.camposExtra?.[key] : undefined;
                  return (
                    <td key={c.id} className={`${TD} text-zinc-400 tabular-nums ${c.tipo === 'texto' ? '' : 'text-right'}`}>
                      {formatLpValor(c.tipo as Parameters<typeof formatLpValor>[0], valor as number | string | undefined)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {linhas.length === 0 && (
          <p className="text-xs text-zinc-500 text-center py-10">
            {total === 0 ? 'Os empreendimentos desta tabela ainda não têm unidades.' : 'Nenhuma unidade corresponde à busca.'}
          </p>
        )}
      </div>
    </div>
  );
}
