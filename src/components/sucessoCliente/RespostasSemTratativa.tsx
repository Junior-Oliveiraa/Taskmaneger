import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CAIXA } from './kit';
import { CHAVE_PESQUISAS, carregarConvitesPessoa, carregarPesquisas } from '../../lib/scPesquisaApi';
import { respostasDoConvite } from '../../lib/scTratativa';
import { useTratativasSc } from './dados';
import { SeloNota } from './SeloFase';
import AcaoTratativa from './AcaoTratativa';

// Respostas de um cliente que ainda não têm tratativa, cada uma com o botão
// "Abrir tratativa". Usado na ficha do cliente e no seletor da aba Tratativas.

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function RespostasSemTratativa({ idpessoa, unidade, podeEditar, onAberta }: {
  idpessoa: number;
  /** Nome da unidade pelo id da reserva (opcional). */
  unidade?: (idreserva: number | null) => string;
  podeEditar: boolean;
  onAberta?: (tratativaId: string) => void;
}) {
  const convites = useQuery({ queryKey: [...CHAVE_PESQUISAS, 'cliente', idpessoa], queryFn: () => carregarConvitesPessoa(idpessoa) });
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const tratativas = useTratativasSc();

  const itens = useMemo(() => {
    const comTratativa = new Set((tratativas.data ?? []).map(t => t.resposta_id));
    const nome = new Map((pesquisas.data ?? []).map(p => [p.id, p.nome]));
    return (convites.data ?? []).flatMap(c => respostasDoConvite(c.sc_respostas).map(r => ({ c, r, pesquisa: nome.get(c.pesquisa_id) ?? 'Pesquisa' })))
      .filter(x => !comTratativa.has(x.r.id))
      .sort((a, b) => b.r.respondido_em.localeCompare(a.r.respondido_em));
  }, [convites.data, tratativas.data, pesquisas.data]);

  if (convites.isLoading) return <p className="text-caption text-zinc-500">Carregando respostas…</p>;
  if (convites.error) return <p role="alert" className="text-body text-red-300">{(convites.error as Error).message}</p>;
  if (!itens.length) return <p className="text-caption text-zinc-500">Todas as respostas deste cliente já têm tratativa, ou ele ainda não respondeu nenhuma pesquisa.</p>;

  return (
    <ul className="flex flex-col gap-2">
      {itens.map(({ c, r, pesquisa }) => (
        <li key={r.id} className={`${CAIXA} p-3 flex flex-col gap-1.5`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-body text-zinc-200">{pesquisa}</span>
            <SeloNota nota={r.nota} indicador={r.indicador} sentimento={r.sentimento} />
          </div>
          <span className="text-caption text-zinc-500">
            {[unidade?.(c.idreserva_cv), `respondeu em ${dataHora(r.respondido_em)}`].filter(Boolean).join(' · ')}
          </span>
          {r.motivo && <span className="text-caption text-zinc-400">“{r.motivo}”</span>}
          <AcaoTratativa respostaId={r.id} status={null} podeEditar={podeEditar} onAberta={onAberta} />
        </li>
      ))}
    </ul>
  );
}
