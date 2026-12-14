import React, { useMemo, useState } from 'react';
import { Building2, Loader2 } from 'lucide-react';
import { BOTAO, CAB_TABELA, CARD, CAMPO, Carregando, LINHA, Vazio } from './kit';
import { dataBr, inicioPendencias, reservaEncerrada } from '../../lib/sucessoCliente';
import { salvarPrevisao, type EmpreendimentoLinha } from '../../lib/sucessoClienteApi';
import { useBaseSc, useEmpreendimentosSc, useRecarregarSc } from './dados';

// Empreendimentos vindos do CV (os que têm unidade vendida) com a data prevista
// de entrega, preenchida no Orbit. É dela que saem as pendências de vistoria e
// chaves (a partir de 30 dias antes).

export default function EmpreendimentosAba({ podeEditar }: { podeEditar: boolean }) {
  const emps = useEmpreendimentosSc();
  const base = useBaseSc();

  const contagem = useMemo(() => {
    const m = new Map<number, { ativas: number; encerradas: number; entregues: number }>();
    for (const r of base.data?.reservas ?? []) {
      const c = m.get(r.idempreendimento_cv) ?? { ativas: 0, encerradas: 0, entregues: 0 };
      if (reservaEncerrada(r)) c.encerradas++;
      else { c.ativas++; if (r.data_chaves) c.entregues++; }
      m.set(r.idempreendimento_cv, c);
    }
    return m;
  }, [base.data]);

  if (emps.isLoading) return <Carregando />;
  if (emps.error) return <p className="text-body text-red-300">{(emps.error as Error).message}</p>;
  if (!emps.data?.length) {
    return <div className={CARD}><Vazio icone={Building2} titulo="Nenhum empreendimento ainda" texto="Eles aparecem com a primeira sincronização com o CV." /></div>;
  }

  const semData = emps.data.filter(e => !e.data_prevista_entrega && (contagem.get(e.idempreendimento_cv)?.ativas ?? 0) > 0);

  return (
    <div className="flex flex-col gap-3">
    {semData.length > 0 && (
      <div role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-body text-amber-200">
        {semData.length === 1 ? '1 empreendimento tem' : `${semData.length} empreendimentos têm`} unidades vendidas e nenhuma data prevista de entrega:{' '}
        {semData.map(e => e.nome).join(', ')}. Sem a data, as pendências de vistoria e chaves não abrem.
      </div>
    )}
    <div className={`${CARD} overflow-x-auto`}>
      <table className="w-full text-body">
        <thead>
          <tr className={CAB_TABELA}>
            <th className="px-4 py-2.5 font-medium">Empreendimento (CV)</th>
            <th className="px-4 py-2.5 font-medium">No Orbit</th>
            <th className="px-4 py-2.5 font-medium text-right">Unidades vendidas</th>
            <th className="px-4 py-2.5 font-medium text-right">Chaves entregues</th>
            <th className="px-4 py-2.5 font-medium">Data prevista de entrega</th>
          </tr>
        </thead>
        <tbody>
          {emps.data.map(e => <Linha key={e.idempreendimento_cv} e={e} c={contagem.get(e.idempreendimento_cv)} podeEditar={podeEditar}
            semData={semData.includes(e)} />)}
        </tbody>
      </table>
    </div>
    </div>
  );
}

function Linha({ e, c, podeEditar, semData }: { e: EmpreendimentoLinha; c?: { ativas: number; encerradas: number; entregues: number }; podeEditar: boolean; semData: boolean }) {
  const recarregar = useRecarregarSc();
  const [data, setData] = useState(e.data_prevista_entrega ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const mudou = data !== (e.data_prevista_entrega ?? '');

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await salvarPrevisao(e.idempreendimento_cv, data || null);
      await recarregar();
    } catch (err) {
      setErro((err as Error).message);
    }
    setSalvando(false);
  }

  const inicio = inicioPendencias(e.data_prevista_entrega);
  return (
    <tr className={LINHA}>
      <td className="px-4 py-2.5 text-zinc-100">{e.nome}</td>
      <td className="px-4 py-2.5 text-zinc-400">{e.projeto ?? <span className="text-zinc-600">sem vínculo</span>}</td>
      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">
        {c?.ativas ?? 0}
        {!!c?.encerradas && <div className="text-caption text-zinc-500">+{c.encerradas} distrato/cancelada</div>}
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{c?.entregues ?? 0}</td>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-2">
          <input type="date" aria-label={`Data prevista de entrega de ${e.nome}`} className={`${CAMPO} w-[160px]`} value={data}
            disabled={!podeEditar} onChange={ev => setData(ev.target.value)} />
          {podeEditar && (
            <button type="button" className={BOTAO} disabled={!mudou || salvando} onClick={salvar}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
          )}
        </div>
        {semData && !mudou && <div className="mt-1 text-caption text-amber-300">Sem data prevista de entrega</div>}
        {inicio && !mudou && <div className="mt-1 text-caption text-zinc-500">Pendências de vistoria e chaves a partir de {dataBr(inicio)}</div>}
        {erro && <div role="alert" className="mt-1 text-caption text-red-300">{erro}</div>}
      </td>
    </tr>
  );
}
