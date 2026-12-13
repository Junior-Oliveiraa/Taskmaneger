import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CAIXA, LINK } from '../gamificacao/ui';
import { nomeUnidade, type ClienteLinha } from '../../lib/sucessoCliente';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import { rotuloEvento, type Sentimento } from '../../lib/scPesquisa';
import { CHAVE_PESQUISAS, carregarConvitesPessoa, carregarPesquisas, carregarVisitas } from '../../lib/scPesquisaApi';
import { ROTULO_ESCALA, indicadoresCliente, montarLinhaDoTempo, type EventoLinha, type TipoEvento } from '../../lib/scTratativa';
import { useResponsaveisSc, useTratativasSc } from './dados';

// Perfil do cliente — Resumo (fase 4): indicadores do cliente (cada escala
// separada) e a linha do tempo com tudo o que aconteceu com ele.

const LIMITE_INICIAL = 30;

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const decimal = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

const COR_SENTIMENTO: Record<Sentimento, string> = {
  positivo: 'bg-emerald-400/15 border-emerald-400/40',
  neutro: 'bg-amber-400/15 border-amber-400/40',
  negativo: 'bg-red-400/15 border-red-400/40',
};
const COR_TIPO: Partial<Record<TipoEvento, string>> = {
  tratativa: 'bg-violet-400/15 border-violet-400/40',
  falha: 'bg-red-400/15 border-red-400/40',
  descadastro: 'bg-red-400/15 border-red-400/40',
  indicacao: 'bg-emerald-400/15 border-emerald-400/40',
  depoimento: 'bg-emerald-400/15 border-emerald-400/40',
  visita: 'bg-amber-400/15 border-amber-400/40',
};
const corDo = (e: EventoLinha) =>
  (e.sentimento && COR_SENTIMENTO[e.sentimento]) || COR_TIPO[e.tipo] || 'bg-zinc-500/15 border-zinc-500/40';

export default function ResumoCliente({ cliente, alteracoes }: {
  cliente: ClienteLinha;
  alteracoes: { id: string; em: string; texto: string; usuario: string | null }[];
}) {
  const id = cliente.pessoa.idpessoa_cv;
  const convites = useQuery({ queryKey: [...CHAVE_PESQUISAS, 'cliente', id], queryFn: () => carregarConvitesPessoa(id) });
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const visitas = useQuery({ queryKey: [...CHAVE_SC, 'visitas'], queryFn: carregarVisitas });
  const tratativas = useTratativasSc();
  const usuarios = useResponsaveisSc();
  const [limite, setLimite] = useState(LIMITE_INICIAL);

  const doCliente = useMemo(() => (tratativas.data ?? []).filter(t => t.idpessoa_cv === id), [tratativas.data, id]);
  const ind = useMemo(() => indicadoresCliente(convites.data ?? []), [convites.data]);

  const eventos = useMemo(() => {
    const nomePesquisa = new Map((pesquisas.data ?? []).map(p => [p.id, p.nome]));
    const unidade = new Map(cliente.unidades.map(u => [u.reserva.idreserva_cv, `${u.reserva.empreendimento} · ${nomeUnidade(u.reserva)}`]));
    const empPorId = new Map(cliente.unidades.map(u => [u.reserva.idempreendimento_cv, u.reserva.empreendimento]));
    return montarLinhaDoTempo({
      convites: convites.data ?? [],
      tratativas: doCliente,
      alteracoes,
      visitas: (visitas.data ?? [])
        .filter(v => v.sc_visita_pessoas.some(p => p.idpessoa_cv === id))
        .map(v => ({ id: v.id, data: v.data, empreendimento: empPorId.get(v.idempreendimento_cv) ?? 'Empreendimento' })),
      descadastrado_em: cliente.pessoa.descadastrado_em,
    }, {
      pesquisa: pid => nomePesquisa.get(pid) ?? 'Pesquisa',
      unidade: r => (r != null ? unidade.get(r) ?? '' : ''),
      usuario: usuarios.nome,
      evento: rotuloEvento,
    });
  }, [convites.data, pesquisas.data, visitas.data, doCliente, alteracoes, cliente, id, usuarios.nome]);

  const pendentes = doCliente.filter(t => t.status !== 'resolvida').length;
  const carregando = convites.isLoading || tratativas.isLoading;

  return (
    <>
      <section className="flex flex-col gap-3" aria-label="Indicadores do cliente">
        <h3 className="text-heading font-semibold text-zinc-200">Indicadores do cliente</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <Bloco titulo="Pesquisas respondidas" valor={ind.recebidas ? `${ind.respondidas} de ${ind.recebidas}` : '—'}
            nota={ind.taxa != null ? `${ind.taxa}% de resposta` : 'Nenhuma recebida'} />
          {ind.porIndicador.map(i => (
            <Bloco key={i.indicador} titulo={`${ROTULO_ESCALA[i.indicador]} · última nota`} valor={String(i.ultima)} sentimento={i.ultimaSentimento}
              nota={i.qtd > 1 ? `média ${decimal(i.media)} em ${i.qtd} respostas` : '1 resposta'} />
          ))}
          <Bloco titulo="Tratativas" valor={String(pendentes)} nota={`${pendentes === 1 ? 'pendente' : 'pendentes'} · ${doCliente.length} no total`} />
        </div>
        <p className="text-caption text-zinc-500">Cada escala é mostrada à parte: NPS de 0 a 10, CSAT de 1 a 5 e CES de 1 a 7.</p>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-heading font-semibold text-zinc-200">Linha do tempo</h3>
        {carregando && <p className="text-caption text-zinc-500">Carregando…</p>}
        {convites.error && <p className="text-body text-red-300">{(convites.error as Error).message}</p>}
        {!carregando && eventos.length === 0 && <p className="text-caption text-zinc-500">Nada aconteceu com este cliente no Orbit ainda.</p>}
        <ol className="flex flex-col">
          {eventos.slice(0, limite).map(e => (
            <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
              <span aria-hidden className="absolute left-[4px] top-4 bottom-0 w-px bg-zinc-900" />
              <span aria-hidden className={`relative mt-1.5 size-2.5 shrink-0 rounded-full border ${corDo(e)}`} />
              <div className="min-w-0 flex flex-col gap-0.5">
                <span className="text-body text-zinc-200">{e.titulo}</span>
                {e.detalhe && <span className="text-caption text-zinc-400 whitespace-pre-wrap break-words">{e.detalhe}</span>}
                {!!e.respostas?.length && (
                  <details className="text-caption text-zinc-400">
                    <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">Ver as outras respostas</summary>
                    <dl className={`${CAIXA} mt-1.5 p-2.5 flex flex-col gap-1.5`}>
                      {e.respostas.map((r, i) => (
                        <div key={i}><dt className="text-zinc-500">{r.titulo}</dt><dd className="text-zinc-300 whitespace-pre-wrap">{r.valor}</dd></div>
                      ))}
                    </dl>
                  </details>
                )}
                <span className="text-caption text-zinc-500 tabular-nums">{dataHora(e.em)}</span>
              </div>
            </li>
          ))}
        </ol>
        {eventos.length > limite && (
          <button type="button" className={`${LINK} self-start`} onClick={() => setLimite(l => l + LIMITE_INICIAL)}>
            Mostrar mais ({eventos.length - limite})
          </button>
        )}
      </section>
    </>
  );
}

function Bloco({ titulo, valor, nota, sentimento }: { titulo: string; valor: string; nota?: string; sentimento?: Sentimento }) {
  return (
    <div className={`${CAIXA} p-3 flex flex-col gap-1 min-w-0`}>
      <span className="text-caption text-zinc-400 truncate">{titulo}</span>
      <span className="inline-flex items-center gap-2 text-title font-semibold tabular-nums text-zinc-50">
        {sentimento && <span aria-hidden className={`size-2.5 rounded-full border ${COR_SENTIMENTO[sentimento]}`} />}
        {valor}
      </span>
      {nota && <span className="text-caption text-zinc-500">{nota}</span>}
    </div>
  );
}
