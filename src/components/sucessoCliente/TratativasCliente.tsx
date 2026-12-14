import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { CAIXA, LINK } from './kit';
import { nomeUnidade, solicitarAberturaTratativaSc, type ClienteLinha } from '../../lib/sucessoCliente';
import { CHAVE_PESQUISAS, carregarPesquisas } from '../../lib/scPesquisaApi';
import { atrasada, ordenarTratativas, prazoRelativo } from '../../lib/scTratativa';
import { useResponsaveisSc, useTratativasSc } from './dados';
import RespostasSemTratativa from './RespostasSemTratativa';
import { SeloNota, SeloStatusTratativa } from './SeloFase';

// Perfil do cliente — tratativas dele (fase 4). O trabalho em si (status,
// prazo, anotações) acontece no painel da tratativa, na aba Tratativas.

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function TratativasCliente({ cliente, podeEditar = false, onFechar }: { cliente: ClienteLinha; podeEditar?: boolean; onFechar: () => void }) {
  const id = cliente.pessoa.idpessoa_cv;
  const tratativas = useTratativasSc();
  const usuarios = useResponsaveisSc();
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const lista = useMemo(() => ordenarTratativas((tratativas.data ?? []).filter(t => t.idpessoa_cv === id)), [tratativas.data, id]);
  const unidade = new Map(cliente.unidades.map(u => [u.reserva.idreserva_cv, `${u.reserva.empreendimento} · ${nomeUnidade(u.reserva)}`]));
  const agora = Date.now();

  function abrir(tid: string) {
    solicitarAberturaTratativaSc(tid);
    onFechar();
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Tratativas</h3>
      {tratativas.isLoading && <p className="text-caption text-zinc-500">Carregando…</p>}
      {!tratativas.isLoading && lista.length === 0 && (
        <p className="text-caption text-zinc-500">
          Este cliente ainda não tem tratativa.
        </p>
      )}
      {lista.map(t => {
        const ultima = t.sc_tratativa_notas.filter(n => n.tipo === 'nota').pop();
        return (
          <div key={t.id} className={`${CAIXA} p-3 flex flex-col gap-1.5`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-body text-zinc-200">{pesquisas.data?.find(p => p.id === t.pesquisa_id)?.nome ?? 'Pesquisa'}</span>
              <SeloNota nota={t.nota} indicador={t.indicador} sentimento={t.sentimento} />
              <SeloStatusTratativa status={t.status} />
              <button type="button" className={`${LINK} ml-auto`} onClick={() => abrir(t.id)}>
                Abrir <ArrowUpRight size={14} aria-hidden />
              </button>
            </div>
            <span className="text-caption text-zinc-500">
              {[t.idreserva_cv != null ? unidade.get(t.idreserva_cv) : null, `aberta em ${dataHora(t.aberta_em)}`, `responsável: ${usuarios.nome(t.responsavel)}`]
                .filter(Boolean).join(' · ')}
            </span>
            {t.status !== 'resolvida' && (
              <span className={`text-caption ${atrasada(t, agora) ? 'text-orange-300' : 'text-zinc-400'}`}>Prazo {dataHora(t.prazo)} · {prazoRelativo(t, agora)}</span>
            )}
            {t.status === 'resolvida' && t.desfecho && <span className="text-caption text-zinc-400">Desfecho: {t.desfecho}</span>}
            {t.status !== 'resolvida' && ultima && <span className="text-caption text-zinc-400">Última anotação: {ultima.texto}</span>}
          </div>
        );
      })}

      {podeEditar && (
        <div className="flex flex-col gap-2 pt-2">
          <h4 className="text-body font-medium text-zinc-300">Abrir uma tratativa</h4>
          <p className="text-caption text-zinc-500">Escolha a resposta que motivou o caso. Vale mesmo com a abertura automática desligada.</p>
          <RespostasSemTratativa idpessoa={id} podeEditar={podeEditar}
            unidade={r => (r != null ? unidade.get(r) ?? '' : '')} onAberta={abrir} />
        </div>
      )}
    </section>
  );
}
