import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Info } from 'lucide-react';
import { CAB_TABELA, CARD, Carregando, FOCO, LINHA, Vazio } from './kit';
import { CHAVE_PESQUISAS, carregarPesquisas } from '../../lib/scPesquisaApi';
import { descricaoGatilho, faseDoGatilho } from '../../lib/scPesquisa';
import { useEmpreendimentosSc } from './dados';
import PesquisaEditor from './PesquisaEditor';
import { SeloAtiva } from './SeloFase';

// Pesquisas: as 7 prontas, nascidas desativadas. Aqui se edita, vê a prévia,
// testa (link e e-mail de teste) e ativa; o envio real se liga na aba Envios.

export default function PesquisasAba({ podeEditar }: { podeEditar: boolean }) {
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const emps = useEmpreendimentosSc();
  const [aberta, setAberta] = useState<string | null>(null);

  if (pesquisas.isLoading) return <Carregando />;
  if (pesquisas.error) return <p className="text-body text-red-300">{(pesquisas.error as Error).message}</p>;
  const lista = pesquisas.data ?? [];

  const atual = lista.find(p => p.id === aberta);
  if (atual) return <PesquisaEditor pesquisa={atual} podeEditar={podeEditar} empreendimentos={emps.data ?? []} onVoltar={() => setAberta(null)} />;

  if (!lista.length) {
    return <div className={CARD}><Vazio icone={ClipboardList} titulo="Nenhuma pesquisa" texto="As pesquisas prontas não foram encontradas." /></div>;
  }

  const nomeEmps = (ids: number[] | null) => {
    if (!ids) return 'Todos';
    if (ids.length === 1) return emps.data?.find(e => e.idempreendimento_cv === ids[0])?.nome ?? '1 empreendimento';
    return `${ids.length} empreendimentos`;
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-body text-zinc-400 max-w-[80ch]">
        <Info size={16} className="mt-0.5 shrink-0 text-zinc-500" aria-hidden />
        As pesquisas nascem desativadas. Ative uma para ela entrar na lista de envio; nada sai para clientes enquanto a aba Envios
        estiver em simulação. Os links e e-mails de teste funcionam sempre e não entram nos indicadores. Nos empreendimentos
        com jornada ativa, valem as pesquisas e os prazos da aba Jornada, e não o "Quando" daqui.
      </p>
      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full text-body">
          <thead>
            <tr className={CAB_TABELA}>
              <th className="px-4 py-2.5 font-medium">Pesquisa</th>
              <th className="px-4 py-2.5 font-medium">Fase</th>
              <th className="px-4 py-2.5 font-medium">Indicador</th>
              <th className="px-4 py-2.5 font-medium">Quando</th>
              <th className="px-4 py-2.5 font-medium">Empreendimentos</th>
              <th className="px-4 py-2.5 font-medium text-right">Versão</th>
              <th className="px-4 py-2.5 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(p => (
              <tr key={p.id} className={`${LINHA} cursor-pointer`} onClick={() => setAberta(p.id)}>
                <td className="px-4 py-3">
                  <button type="button" onClick={e => { e.stopPropagation(); setAberta(p.id); }}
                    className={`text-left font-medium text-zinc-100 hover:underline underline-offset-2 rounded ${FOCO}`}>
                    {p.nome}
                  </button>
                </td>
                <td className="px-4 py-3 text-zinc-300 whitespace-nowrap">{faseDoGatilho(p.gatilho)}</td>
                <td className="px-4 py-3 text-zinc-300 whitespace-nowrap">{p.escalas.map(e => e.toUpperCase()).join(' + ')}</td>
                <td className="px-4 py-3 text-zinc-400">{descricaoGatilho(p.gatilho, p.prazo_dias)}</td>
                <td className="px-4 py-3 text-zinc-400 whitespace-nowrap">{p.gatilho === 'manual' ? '—' : nomeEmps(p.empreendimentos)}</td>
                <td className="px-4 py-3 text-zinc-400 text-right tabular-nums">v{p.versao.numero}</td>
                <td className="px-4 py-3"><SeloAtiva ativa={p.ativa} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
