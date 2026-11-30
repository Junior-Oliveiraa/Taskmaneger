import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// Extrato de um participante (aba Participantes). Lê gam_lancamentos e
// gam_saldos, que só existem no banco: a tela não calcula nada além da soma
// exibida por período, que é a mesma da view gam_saldos.

interface Lancamento {
  id: number;
  periodo_id: string;
  origem: 'etapa' | 'bonus' | 'ajuste' | 'resgate' | 'devolucao_resgate' | 'expiracao';
  proposta_id: string | null;
  etapa: 'visita' | 'em_analise' | 'venda' | null;
  pontos_ranking: number;
  pontos_troca: number;
  motivo: string | null;
  ocorrido_em: string;
}
interface Saldo { periodo_id: string; ranking: number; troca: number; vendas: number; propostas: number }
interface Periodo { id: string; nome: string; inicio: string; fim_acumulo: string; limite_resgate: string }

const ETAPA: Record<string, string> = { visita: 'Visita cadastrada', em_analise: 'Proposta em análise', venda: 'Venda' };
const ORIGEM: Record<Lancamento['origem'], string> = {
  etapa: 'Etapa do kanban',
  bonus: 'Bônus',
  ajuste: 'Retirada manual',
  resgate: 'Resgate',
  devolucao_resgate: 'Devolução de resgate',
  expiracao: 'Pontos expirados',
};

const dataBr = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');
const pontos = (n: number) => (n > 0 ? `+${n}` : String(n));

export default function ExtratoModal({ participanteId, nome, onFechar }: { participanteId: string; nome: string; onFechar: () => void }) {
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [saldos, setSaldos] = useState<Saldo[]>([]);
  const [periodos, setPeriodos] = useState<Map<string, Periodo>>(new Map());
  const [cards, setCards] = useState<Map<string, { numero: number | null; cliente: string | null }>>(new Map());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFechar]);

  useEffect(() => {
    (async () => {
      const [l, s, p] = await Promise.all([
        supabase.from('gam_lancamentos')
          .select('id, periodo_id, origem, proposta_id, etapa, pontos_ranking, pontos_troca, motivo, ocorrido_em')
          .eq('participante_id', participanteId).order('ocorrido_em', { ascending: false }),
        supabase.from('gam_saldos').select('periodo_id, ranking, troca, vendas, propostas').eq('participante_id', participanteId),
        supabase.from('gam_periodos').select('id, nome, inicio, fim_acumulo, limite_resgate').order('inicio', { ascending: false }),
      ]);
      const e = l.error || s.error || p.error;
      if (e) setErro(e.message);
      const ls = (l.data ?? []) as Lancamento[];
      setLancamentos(ls);
      setSaldos((s.data ?? []) as Saldo[]);
      setPeriodos(new Map(((p.data ?? []) as Periodo[]).map(x => [x.id, x])));
      const ids = [...new Set(ls.map(x => x.proposta_id).filter(Boolean))] as string[];
      if (ids.length) {
        const { data } = await supabase.from('comercial_propostas').select('id, numero, cliente').in('id', ids);
        setCards(new Map((data ?? []).map((c: any) => [c.id, c])));
      }
      setCarregando(false);
    })();
  }, [participanteId]);

  const ordemPeriodos = [...periodos.values()].filter(p => saldos.some(s => s.periodo_id === p.id));

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <div
        role="dialog" aria-modal="true" aria-label={`Extrato de ${nome}`}
        className="bg-[#18181b] border border-zinc-800/80 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-900">
          <div>
            <h3 className="text-heading font-semibold text-zinc-100">Extrato</h3>
            <p className="text-body text-zinc-400">{nome}</p>
          </div>
          <button type="button" onClick={onFechar} className="text-zinc-500 hover:text-zinc-200" aria-label="Fechar"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-auto px-5 py-4 flex flex-col gap-5 scrollbar-minimal">
          {carregando ? (
            <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>
          ) : erro ? (
            <p className="text-body text-red-400">{erro}</p>
          ) : lancamentos.length === 0 ? (
            <p className="text-body text-zinc-500">Nenhum ponto lançado ainda.</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {ordemPeriodos.map(p => {
                  const s = saldos.find(x => x.periodo_id === p.id)!;
                  return (
                    <div key={p.id} className="rounded-2xl border border-zinc-900 bg-[#121214] px-4 py-3">
                      <p className="text-body font-medium text-zinc-200">{p.nome}</p>
                      <p className="text-caption text-zinc-500">{dataBr(p.inicio)} a {dataBr(p.fim_acumulo)} · resgate até {dataBr(p.limite_resgate)}</p>
                      <div className="mt-3 flex gap-6">
                        <div><p className="text-caption text-zinc-500">Ranking</p><p className="text-metric text-zinc-100 tabular-nums">{s.ranking}</p></div>
                        <div><p className="text-caption text-zinc-500">Troca</p><p className="text-metric text-zinc-100 tabular-nums">{s.troca}</p></div>
                      </div>
                      <p className="mt-2 text-caption text-zinc-500">{s.propostas} proposta(s) · {s.vendas} venda(s)</p>
                    </div>
                  );
                })}
              </div>

              <table className="w-full text-body">
                <thead>
                  <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                    <th className="py-2 pr-4 font-medium">Data</th>
                    <th className="py-2 pr-4 font-medium">Lançamento</th>
                    <th className="py-2 pr-4 font-medium text-right">Ranking</th>
                    <th className="py-2 font-medium text-right">Troca</th>
                  </tr>
                </thead>
                <tbody>
                  {lancamentos.map(l => {
                    const card = l.proposta_id ? cards.get(l.proposta_id) : null;
                    return (
                      <tr key={l.id} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors align-top">
                        <td className="py-2 pr-4 text-zinc-400 tabular-nums whitespace-nowrap">{dataBr(l.ocorrido_em)}</td>
                        <td className="py-2 pr-4 text-zinc-200">
                          {l.origem === 'etapa' && l.etapa ? ETAPA[l.etapa] : ORIGEM[l.origem]}
                          <span className="block text-caption text-zinc-500">
                            {[card ? `Card #${card.numero ?? ''} ${card.cliente ?? ''}` : null, l.motivo, periodos.get(l.periodo_id)?.nome].filter(Boolean).join(' · ')}
                          </span>
                        </td>
                        <td className={`py-2 pr-4 text-right tabular-nums ${l.pontos_ranking < 0 ? 'text-red-400' : 'text-zinc-200'}`}>{l.pontos_ranking ? pontos(l.pontos_ranking) : ''}</td>
                        <td className={`py-2 text-right tabular-nums ${l.pontos_troca < 0 ? 'text-red-400' : 'text-zinc-200'}`}>{l.pontos_troca ? pontos(l.pontos_troca) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
