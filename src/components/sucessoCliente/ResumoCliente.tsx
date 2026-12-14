import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, BellOff, ClipboardList, HardHat, Mail, MailOpen, MessageSquare, MousePointerClick, Pencil, Quote, Send, UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { CAIXA, LINK } from './kit';
import { AURORA, COR_SENTIMENTO, veu } from './cores';
import { nomeUnidade, type ClienteLinha } from '../../lib/sucessoCliente';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import { rotuloEvento } from '../../lib/scPesquisa';
import { CHAVE_PESQUISAS, carregarConvitesPessoa, carregarPesquisas, carregarVisitas } from '../../lib/scPesquisaApi';
import { montarLinhaDoTempo, type EventoLinha, type HistoricoCliente, type TipoEvento } from '../../lib/scTratativa';
import { useResponsaveisSc, useTratativasSc } from './dados';
import { useSaudeClientes } from './saude';
import { BlocoSaude } from './SeloSaude';
import PlanosAcao from './PlanosAcao';
import AcaoTratativa from './AcaoTratativa';

// Perfil do cliente — Resumo (fase 4): saúde em detalhe, planos de ação e a
// linha do tempo com tudo o que aconteceu com ele. Os indicadores do cliente
// ficam no topo da ficha (TopoCliente.tsx).

const LIMITE_INICIAL = 30;

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Ícone de cada tipo de evento, dentro do círculo da linha do tempo. */
const ICONE_TIPO: Record<TipoEvento, LucideIcon> = {
  convite: Send, email: Mail, abriu: MailOpen, clicou: MousePointerClick, falha: AlertTriangle,
  resposta: MessageSquare, indicacao: UserPlus, depoimento: Quote, tratativa: ClipboardList,
  alteracao: Pencil, visita: HardHat, descadastro: BellOff,
};
/** Cor do círculo (aurora): sentimento da resposta, ou o tipo do evento; bordô = falha/urgência. */
const COR_TIPO: Partial<Record<TipoEvento, string>> = {
  tratativa: AURORA.ardosia, falha: AURORA.prazo, descadastro: AURORA.prazo,
  indicacao: AURORA.azulClaro, depoimento: AURORA.verde, visita: AURORA.azul, alteracao: AURORA.azul,
};
const corDo = (e: EventoLinha) => (e.sentimento && COR_SENTIMENTO[e.sentimento]) || COR_TIPO[e.tipo] || AURORA.neutro;

/** Destaca "Orbit" no título (como na inspiração aprovada). */
const tituloEvento = (t: string) => {
  const i = t.indexOf('Orbit');
  return i < 0 ? t : <>{t.slice(0, i)}<span className="text-blue-300">Orbit</span>{t.slice(i + 5)}</>;
};

export default function ResumoCliente({ cliente, alteracoes, podeEditar = false, onIrPara }: {
  cliente: ClienteLinha;
  podeEditar?: boolean;
  alteracoes: HistoricoCliente['alteracoes'];
  /** Troca a aba da ficha (ex.: "Enviar pesquisa" leva às Pesquisas). */
  onIrPara?: (parte: 'pesquisas') => void;
}) {
  const id = cliente.pessoa.idpessoa_cv;
  const convites = useQuery({ queryKey: [...CHAVE_PESQUISAS, 'cliente', id], queryFn: () => carregarConvitesPessoa(id) });
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const visitas = useQuery({ queryKey: [...CHAVE_SC, 'visitas'], queryFn: carregarVisitas });
  const tratativas = useTratativasSc();
  const usuarios = useResponsaveisSc();
  const saude = useSaudeClientes()?.get(id);
  const [limite, setLimite] = useState(LIMITE_INICIAL);

  const doCliente = useMemo(() => (tratativas.data ?? []).filter(t => t.idpessoa_cv === id), [tratativas.data, id]);

  const eventos = useMemo(() => {
    const nomePesquisa = new Map((pesquisas.data ?? []).map(p => [p.id, p.nome]));
    const unidade = new Map(cliente.unidades.map(u => [u.reserva.idreserva_cv, `${u.reserva.empreendimento} · ${nomeUnidade(u.reserva)}`]));
    const empPorId = new Map(cliente.unidades.map(u => [u.reserva.idempreendimento_cv, u.reserva.empreendimento]));
    return montarLinhaDoTempo({
      convites: convites.data ?? [],
      tratativas: doCliente,
      alteracoes,
      visitas: (visitas.data ?? [])
        .filter(v => v.status === 'realizada' && v.sc_visita_pessoas.some(p => p.idpessoa_cv === id && p.presenca === 'presente'))
        .map(v => ({ id: v.id, data: v.data, empreendimento: empPorId.get(v.idempreendimento_cv) ?? 'Empreendimento' })),
      descadastrado_em: cliente.pessoa.descadastrado_em,
    }, {
      pesquisa: pid => nomePesquisa.get(pid) ?? 'Pesquisa',
      unidade: r => (r != null ? unidade.get(r) ?? '' : ''),
      usuario: usuarios.nome,
      evento: rotuloEvento,
    });
  }, [convites.data, pesquisas.data, visitas.data, doCliente, alteracoes, cliente, id, usuarios.nome]);

  const carregando = convites.isLoading || tratativas.isLoading;

  return (
    <>
      {saude && <BlocoSaude saude={saude} onEnviarPesquisa={podeEditar && onIrPara ? () => onIrPara('pesquisas') : undefined} />}
      {saude && <PlanosAcao idpessoa={id} faixa={saude.faixa} podeEditar={podeEditar} />}

      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-heading font-semibold text-zinc-200">Linha do tempo</h3>
          {eventos.length > 1 && <span className="text-caption text-zinc-500">Mais recentes primeiro</span>}
        </div>
        {carregando && <p className="text-caption text-zinc-500">Carregando…</p>}
        {convites.error && <p className="text-body text-red-300">{(convites.error as Error).message}</p>}
        {!carregando && eventos.length === 0 && <p className="text-caption text-zinc-500">Nada aconteceu com este cliente no Orbit ainda.</p>}
        <ol className="flex flex-col">
          {eventos.slice(0, limite).map((e, idx, lista) => {
            const Icone = ICONE_TIPO[e.tipo];
            const cor = corDo(e);
            return (
            <li key={e.id} className="relative flex gap-4 pb-6 last:pb-0">
              {idx < lista.length - 1 && <span aria-hidden className="absolute left-[13px] top-8 bottom-1 w-px bg-zinc-800" />}
              <span aria-hidden className="relative size-7 shrink-0 inline-flex items-center justify-center rounded-full border"
                style={{ ...veu(cor), color: cor }}>
                <Icone size={13} />
              </span>
              <div className="min-w-0 flex flex-col gap-1 pt-0.5">
                <span className="text-body font-semibold text-zinc-100">{tituloEvento(e.titulo)}</span>
                {e.mudanca ? (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-zinc-400">
                    <span>{e.mudanca.campo}:</span>
                    <span className={e.mudanca.antes === 'vazio' ? 'italic text-zinc-500' : 'text-zinc-400 line-through decoration-zinc-600'}>{e.mudanca.antes}</span>
                    <span aria-label="mudou para" className="text-zinc-500">→</span>
                    <span className={`rounded px-1.5 py-0.5 ${e.mudanca.depois === 'vazio' ? 'italic text-zinc-500' : 'bg-emerald-400/10 font-medium text-emerald-300'}`}>{e.mudanca.depois}</span>
                  </span>
                ) : e.detalhe && <span className="text-caption text-zinc-400 whitespace-pre-wrap break-words">{e.detalhe}</span>}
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
                {e.respostaId && (
                  <AcaoTratativa respostaId={e.respostaId} podeEditar={podeEditar}
                    status={doCliente.find(t => t.resposta_id === e.respostaId)?.status ?? null} />
                )}
                <span className="inline-flex items-center gap-1.5 text-caption text-zinc-500 tabular-nums">
                  {e.autor && (
                    <>
                      <span aria-hidden className="size-4 inline-flex items-center justify-center rounded-full bg-blue-500/20 text-[10px] font-semibold text-blue-200">
                        {e.autor.trim()[0]?.toUpperCase()}
                      </span>
                      <span className="text-zinc-400">{e.autor}</span> ·
                    </>
                  )}
                  {dataHora(e.em)}
                </span>
              </div>
            </li>
            );
          })}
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
