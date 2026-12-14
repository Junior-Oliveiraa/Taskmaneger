import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserRound, X } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, FOCO, LINK, Lista } from './kit';
import { contatoEfetivo, formatarCelular, hojeBrasilia, montarClientes, nomeUnidade, solicitarNovaTarefaSc } from '../../lib/sucessoCliente';
import { CHAVE_PESQUISAS, carregarPesquisas } from '../../lib/scPesquisaApi';
import { CHAVE_TRATATIVAS, anotarTratativa, atualizarTratativa, carregarResposta, reabrirTratativa } from '../../lib/scTratativaApi';
import { STATUS_TRATATIVA, atrasada, faltaParaResolver, prazoRelativo, reincidente, valorResposta, type StatusTratativa, type TratativaSc } from '../../lib/scTratativa';
import Copiavel from './Copiavel';
import { useBaseSc, useResponsaveisSc, useTratativasSc } from './dados';
import { Anexos, Classificacao, Contatos } from './CicloTratativa';
import { SeloNota } from './SeloFase';
import ClientePainel from './ClientePainel';
import LimiteParte from './LimiteParte';

// Uma tratativa: andamento (status, responsável, prazo), o que o cliente
// respondeu, como falar com ele e o histórico com as anotações.

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** ISO → valor do <input type="datetime-local"> no fuso do navegador. */
const paraCampo = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export default function TratativaPainel({ tratativa: t, podeEditar, onFechar }: {
  tratativa: TratativaSc;
  podeEditar: boolean;
  onFechar: () => void;
}) {
  const base = useBaseSc();
  const usuarios = useResponsaveisSc();
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const resposta = useQuery({ queryKey: [...CHAVE_TRATATIVAS, 'resposta', t.resposta_id], queryFn: () => carregarResposta(t.resposta_id) });
  const qc = useQueryClient();
  const todas = useTratativasSc();
  const [perfilAberto, setPerfilAberto] = useState(false);
  const ehReincidente = reincidente(t, todas.data ?? []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !perfilAberto) onFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar, perfilAberto]);

  const pessoa = base.data?.pessoas.find(p => p.idpessoa_cv === t.idpessoa_cv) ?? null;
  const reserva = base.data?.reservas.find(r => r.idreserva_cv === t.idreserva_cv) ?? null;
  const cliente = useMemo(() => {
    if (!base.data || t.idpessoa_cv == null) return null;
    return montarClientes(base.data.pessoas, base.data.reservas, base.data.vinculos, hojeBrasilia())
      .find(c => c.pessoa.idpessoa_cv === t.idpessoa_cv) ?? null;
  }, [base.data, t.idpessoa_cv]);
  const contato = pessoa ? contatoEfetivo(pessoa) : null;
  const nomePesquisa = pesquisas.data?.find(p => p.id === t.pesquisa_id)?.nome ?? 'Pesquisa';
  const recarregar = () => qc.invalidateQueries({ queryKey: CHAVE_TRATATIVAS });

  return (
    <div className="fixed inset-0 z-[100] flex justify-end bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <aside
        role="dialog" aria-modal="true" aria-label={`Tratativa de ${pessoa?.nome ?? 'cliente'}`}
        className="h-full w-full max-w-[620px] bg-[#0f0f11] border-l border-zinc-900 shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-900">
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-zinc-50 truncate">{pessoa?.nome ?? 'Cliente'}</h2>
            <p className="mt-1 text-caption text-zinc-400">
              {[nomePesquisa, reserva && `${reserva.empreendimento} · ${nomeUnidade(reserva)}`, `aberta em ${dataHora(t.aberta_em)}`]
                .filter(Boolean).join(' · ')}
            </p>
            {(ehReincidente || !!t.reaberturas) && (
              <p className="mt-1 flex flex-wrap gap-x-3 text-caption text-amber-300">
                {ehReincidente && <span>Reincidente: mesma unidade e categoria em até 90 dias</span>}
                {!!t.reaberturas && <span>Reaberta {t.reaberturas} {t.reaberturas === 1 ? 'vez' : 'vezes'}</span>}
              </p>
            )}
            {podeEditar && t.status !== 'resolvida' && (
              <button type="button" className={`${LINK} mt-2`}
                onClick={() => solicitarNovaTarefaSc({
                  titulo: `Tratativa: ${reserva ? `${reserva.empreendimento} · ${nomeUnidade(reserva)}` : 'acompanhar atendimento'}`,
                  descricao: 'Tarefa criada no Sucesso do Cliente. Os detalhes do atendimento estão na tratativa, no Orbit.',
                  idpessoa: t.idpessoa_cv, idreserva: t.idreserva_cv, tratativa: t.id,
                })}>Criar tarefa</button>
            )}
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            className={`shrink-0 size-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-7">
          <LimiteParte nome="Andamento">
            <Andamento t={t} podeEditar={podeEditar} usuarios={usuarios.data ?? []} nomeUsuario={usuarios.nome} onSalvo={recarregar} />
          </LimiteParte>

          <LimiteParte nome="Classificação">
            <Classificacao t={t} podeEditar={podeEditar} onSalvo={recarregar} />
          </LimiteParte>

          <LimiteParte nome="O que o cliente respondeu">
          <section className="flex flex-col gap-2">
            <h3 className="text-heading font-semibold text-zinc-200">O que o cliente respondeu</h3>
            <div className={`${CAIXA} p-3 flex flex-col gap-2`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <SeloNota nota={t.nota} indicador={t.indicador} sentimento={t.sentimento} />
                {resposta.data && <span className="text-caption text-zinc-500">em {dataHora(resposta.data.respondido_em)}</span>}
              </div>
              {resposta.isLoading && <span className="text-caption text-zinc-500">Carregando…</span>}
              {resposta.data && (
                <dl className="flex flex-col gap-2">
                  {resposta.data.respostas.filter(q => q.tipo !== t.indicador).map(q => (
                    <div key={q.id}>
                      <dt className="text-caption text-zinc-500">{q.titulo}</dt>
                      <dd className="text-body text-zinc-200 whitespace-pre-wrap">{valorResposta(q.tipo, q.valor)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>
          </LimiteParte>

          <LimiteParte nome="Contato">
          <section className="flex flex-col gap-2">
            <h3 className="text-heading font-semibold text-zinc-200">Contato</h3>
            {contato && (contato.email || contato.celular) ? (
              <div className="flex flex-col gap-1 text-body text-zinc-300">
                {contato.email && <span className="self-start max-w-full"><Copiavel texto={contato.email} rotulo="e-mail"><span className="truncate">{contato.email}</span></Copiavel></span>}
                {contato.celular && <span className="self-start"><Copiavel texto={formatarCelular(contato.celular)} rotulo="celular">{formatarCelular(contato.celular)}</Copiavel></span>}
              </div>
            ) : <p className="text-caption text-zinc-500">Sem e-mail nem celular no cadastro.</p>}
            {cliente && (
              <button type="button" className={`${LINK} self-start`} onClick={() => setPerfilAberto(true)}>
                <UserRound size={14} aria-hidden /> Abrir o perfil do cliente
              </button>
            )}
          </section>
          </LimiteParte>

          <LimiteParte nome="Contatos com o cliente">
            <Contatos t={t} podeEditar={podeEditar} nomeUsuario={usuarios.nome} onSalvo={recarregar} />
          </LimiteParte>

          <LimiteParte nome="Anexos">
            <Anexos t={t} podeEditar={podeEditar} />
          </LimiteParte>

          <LimiteParte nome="Histórico">
            <Historico t={t} podeEditar={podeEditar} nomeUsuario={usuarios.nome} onSalvo={recarregar} />
          </LimiteParte>
        </div>
      </aside>

      {perfilAberto && cliente && base.data && (
        <div onClick={e => e.stopPropagation()}>
          <ClientePainel cliente={cliente} base={base.data} podeEditar={podeEditar} onFechar={() => setPerfilAberto(false)} />
        </div>
      )}
    </div>
  );
}

function Andamento({ t, podeEditar, usuarios, nomeUsuario, onSalvo }: {
  t: TratativaSc;
  podeEditar: boolean;
  usuarios: { id: string; nome: string; pode_editar: boolean }[];
  nomeUsuario: (id: string | null) => string;
  onSalvo: () => Promise<void>;
}) {
  const [status, setStatus] = useState<StatusTratativa>(t.status);
  const [causa, setCausa] = useState(t.causa ?? '');
  const [solucao, setSolucao] = useState(t.solucao ?? '');
  const [reabrindo, setReabrindo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [prazo, setPrazo] = useState(paraCampo(t.prazo));
  const [salvando, setSalvando] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const agora = Date.now();

  useEffect(() => { setStatus(t.status); setPrazo(paraCampo(t.prazo)); }, [t.status, t.prazo]);
  useEffect(() => { setCausa(t.causa ?? ''); setSolucao(t.solucao ?? ''); }, [t.causa, t.solucao]);

  async function salvar(chave: string, p: Parameters<typeof atualizarTratativa>[1], ok: string) {
    setSalvando(chave);
    setMsg(null);
    try {
      await atualizarTratativa(t.id, p);
      await onSalvo();
      setMsg({ ok: true, texto: ok });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
      setStatus(t.status);
    }
    setSalvando(null);
  }

  function mudarStatus(s: StatusTratativa) {
    setStatus(s);
    if (s === 'resolvida' || s === t.status) return; // resolver pede causa e solução antes
    void salvar('status', { status: s }, `Status: ${STATUS_TRATATIVA[s]}.`);
  }

  const opcoesResp = [
    { value: '', label: 'Sem responsável' },
    ...usuarios.filter(u => u.pode_editar || u.id === t.responsavel).map(u => ({ value: u.id, label: u.nome })),
  ];
  const vencida = atrasada(t, agora);

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-heading font-semibold text-zinc-200">Andamento</h3>
      <div className={podeEditar && t.status !== 'resolvida' ? '' : 'pointer-events-none opacity-60'}>
        <ControleSegmentado<StatusTratativa> ariaLabel="Status da tratativa" valor={status} onChange={mudarStatus}
          opcoes={(['aberta', 'em_andamento', 'resolvida'] as StatusTratativa[]).map(s => ({ id: s, label: STATUS_TRATATIVA[s] }))} />
      </div>

      {status === 'resolvida' && t.status !== 'resolvida' && podeEditar && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-400">Causa (obrigatória)</span>
            <textarea className={AREA_TEXTO} rows={2} maxLength={4000} value={causa} onChange={e => setCausa(e.target.value)}
              placeholder="O que provocou o problema?" aria-label="Causa" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-400">Solução (obrigatória)</span>
            <textarea className={AREA_TEXTO} rows={3} maxLength={4000} value={solucao} onChange={e => setSolucao(e.target.value)}
              placeholder="Como foi resolvida?" aria-label="Solução" />
          </label>
          {faltaParaResolver({ causa, solucao }) && <span className="text-caption text-zinc-500">{faltaParaResolver({ causa, solucao })}</span>}
          <div className="flex gap-2">
            <button type="button" className={BOTAO_PRIMARIO} disabled={!!faltaParaResolver({ causa, solucao }) || salvando === 'status'}
              onClick={() => salvar('status', { status: 'resolvida', causa, solucao }, 'Tratativa resolvida.')}>
              {salvando === 'status' && <Loader2 size={14} className="animate-spin" aria-hidden />} Marcar como resolvida
            </button>
            <button type="button" className={BOTAO} onClick={() => setStatus(t.status)}>Cancelar</button>
          </div>
        </div>
      )}
      {t.status === 'resolvida' && (t.desfecho || t.solucao) && (
        <div className={`${CAIXA} px-3 py-2 text-body text-zinc-300 whitespace-pre-wrap flex flex-col gap-1.5`}>
          <span className="block text-caption text-zinc-500">Resolvida em {dataHora(t.resolvida_em!)} por {nomeUsuario(t.resolvida_por)}</span>
          {t.causa && <span><span className="text-caption text-zinc-500">Causa: </span>{t.causa}</span>}
          <span><span className="text-caption text-zinc-500">Solução: </span>{t.solucao ?? t.desfecho}</span>
        </div>
      )}
      {t.status === 'resolvida' && podeEditar && (
        reabrindo ? (
          <div className="flex flex-col gap-2">
            <textarea className={AREA_TEXTO} rows={3} maxLength={4000} value={motivo} onChange={e => setMotivo(e.target.value)}
              placeholder="Por que está reabrindo? (obrigatório)" aria-label="Motivo da reabertura" />
            <span className="text-caption text-zinc-500">O prazo novo segue a regra desta tratativa e os avisos de prazo voltam a valer.</span>
            <div className="flex gap-2">
              <button type="button" className={BOTAO_PRIMARIO} disabled={!motivo.trim() || salvando === 'reabrir'}
                onClick={async () => {
                  setSalvando('reabrir'); setMsg(null);
                  try { await reabrirTratativa(t.id, motivo); await onSalvo(); setMotivo(''); setReabrindo(false); setMsg({ ok: true, texto: 'Tratativa reaberta.' }); }
                  catch (e) { setMsg({ ok: false, texto: (e as Error).message }); }
                  setSalvando(null);
                }}>
                {salvando === 'reabrir' && <Loader2 size={14} className="animate-spin" aria-hidden />} Reabrir tratativa
              </button>
              <button type="button" className={BOTAO} onClick={() => { setReabrindo(false); setMotivo(''); }}>Cancelar</button>
            </div>
          </div>
        ) : <button type="button" className={`${BOTAO} self-start`} onClick={() => setReabrindo(true)}>Reabrir tratativa</button>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-caption text-zinc-400">Responsável</span>
          <Lista<string> ariaLabel="Responsável" valor={t.responsavel ?? ''} disabled={!podeEditar || salvando === 'resp'} className="w-full"
            opcoes={opcoesResp}
            onChange={v => salvar('resp', { responsavel: v || null }, v ? `Responsável: ${nomeUsuario(v)}. Avisado no Orbit.` : 'Sem responsável.')} />
        </label>
        {t.status !== 'resolvida' && (
          <div className="flex flex-col gap-1">
            <span className="text-caption text-zinc-400">Prazo</span>
            <div className="flex gap-2">
              <input type="datetime-local" className={`${CAMPO} flex-1 min-w-0`} value={prazo} disabled={!podeEditar}
                onChange={e => setPrazo(e.target.value)} aria-label="Prazo" />
              {podeEditar && prazo !== paraCampo(t.prazo) && (
                <button type="button" className={BOTAO} disabled={!prazo || salvando === 'prazo'}
                  onClick={() => salvar('prazo', { prazo: new Date(prazo).toISOString() }, 'Prazo alterado.')}>
                  {salvando === 'prazo' && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
                </button>
              )}
            </div>
            <span className={`text-caption ${vencida ? 'text-amber-300' : 'text-zinc-500'}`}>{prazoRelativo(t, agora)}</span>
          </div>
        )}
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</p>}
    </section>
  );
}

function Historico({ t, podeEditar, nomeUsuario, onSalvo }: {
  t: TratativaSc;
  podeEditar: boolean;
  nomeUsuario: (id: string | null) => string;
  onSalvo: () => Promise<void>;
}) {
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  async function anotar() {
    setSalvando(true);
    setErro('');
    try {
      await anotarTratativa(t.id, texto);
      await onSalvo();
      setTexto('');
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Histórico</h3>
      {podeEditar && (
        <div className="flex flex-col gap-2">
          <textarea className={AREA_TEXTO} rows={3} maxLength={4000} value={texto} onChange={e => setTexto(e.target.value)}
            placeholder="Anotação: contato feito, combinado, próximo passo…" aria-label="Nova anotação" />
          <div className="flex items-center gap-3">
            <button type="button" className={BOTAO} disabled={!texto.trim() || salvando} onClick={anotar}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Anotar
            </button>
            {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
          </div>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        {[...(t.sc_tratativa_notas ?? [])].reverse().map(n => (
          <li key={n.id} className={n.tipo === 'nota' ? `${CAIXA} px-3 py-2` : 'px-3'}>
            <p className={`text-body whitespace-pre-wrap ${n.tipo === 'nota' ? 'text-zinc-200' : 'text-zinc-400'}`}>{n.texto}</p>
            <p className="text-caption text-zinc-500">{n.autor ? nomeUsuario(n.autor) : 'Automático'} · {dataHora(n.criada_em)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
