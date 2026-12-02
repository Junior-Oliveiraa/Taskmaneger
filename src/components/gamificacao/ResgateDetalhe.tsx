import React, { useEffect, useRef, useState } from 'react';
import { Check, KeyRound, Loader2, Send, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { dataHoraBr, passosResgate, RESGATE_ABERTO, SITUACAO_RESGATE, useConversaResgate, type SituacaoResgate } from '../../lib/gamResgate';
import { BOTAO, BOTAO_PRIMARIO, CAMPO, FOCO, Lista } from './ui';

// Detalhe de um resgate na aba Prêmios e resgates: andamento, ações da equipe
// (aprovar com previsão, marcar pronto com a retirada combinada, confirmar a
// retirada pelo código, recusar, trocar o responsável) e a conversa com o
// corretor. As regras ficam no banco (gam_resgate_atualizar).

export interface ResgateEquipe {
  id: string;
  premio_nome: string;
  variacao: string | null;
  pontos: number;
  situacao: SituacaoResgate;
  motivo_recusa: string | null;
  pedido_em: string;
  aprovado_em: string | null;
  pronto_em: string | null;
  entregue_em: string | null;
  confirmado_em: string | null;
  recusado_em: string | null;
  cancelado_em: string | null;
  prazo_previsto: string | null;
  retirada_em: string | null;
  responsavel_id: string | null;
  campanha_id: string | null;
  gam_participantes: { nome: string; telefone: string | null } | { nome: string; telefone: string | null }[] | null;
}

type Acao = 'aprovar' | 'pronto' | 'retirar' | 'prazo' | 'recusar' | 'responsavel';

const dataBr = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');
/** Valor de <input type="datetime-local"> a partir de um ISO, no fuso do navegador. */
const paraLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function ResgateDetalhe({ resgate, podeEditar, onFechar, onMudou }: {
  resgate: ResgateEquipe;
  podeEditar: boolean;
  onFechar: () => void;
  onMudou: () => Promise<void> | void;
}) {
  const { allUsers } = useAuth();
  const r = resgate;
  const part = Array.isArray(r.gam_participantes) ? r.gam_participantes[0] : r.gam_participantes;
  const [prazo, setPrazo] = useState(r.prazo_previsto ?? '');
  const [quando, setQuando] = useState(paraLocal(r.retirada_em));
  const [codigo, setCodigo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [recusando, setRecusando] = useState(false);
  const [ocupado, setOcupado] = useState<Acao | null>(null);
  const [erro, setErro] = useState('');
  const [texto, setTexto] = useState('');
  const conversa = useConversaResgate(supabase, r.id, onMudou);
  const fimRef = useRef<HTMLDivElement>(null);
  const aberto = RESGATE_ABERTO.includes(r.situacao);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFechar]);
  useEffect(() => { setPrazo(r.prazo_previsto ?? ''); setQuando(paraLocal(r.retirada_em)); }, [r.prazo_previsto, r.retirada_em]);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'end' }); }, [conversa.mensagens?.length]);

  async function agir(acao: Acao, extra: Record<string, unknown> = {}) {
    setOcupado(acao);
    setErro('');
    const { error } = await supabase.rpc('gam_resgate_atualizar', { p_resgate: r.id, p_acao: acao, ...extra });
    setOcupado(null);
    if (error) { setErro(error.message); return; }
    setCodigo(''); setRecusando(false); setMotivo('');
    await onMudou();
    await conversa.recarregar();
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (await conversa.enviar(texto)) setTexto('');
  }

  const quandoIso = quando ? new Date(quando).toISOString() : null;
  const usuarios = [...allUsers].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR'));
  const passos = passosResgate(r);
  const rotulo = 'text-caption text-zinc-500';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <div role="dialog" aria-modal="true" aria-label={`Resgate de ${r.premio_nome}`}
        className="bg-[#18181b] border border-zinc-800/80 rounded-xl w-full max-w-5xl h-[min(860px,92vh)] flex flex-col shadow-2xl animate-slide-up"
        onClick={e => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-900">
          <div className="min-w-0">
            <h3 className="text-heading font-semibold text-zinc-100 truncate">{r.premio_nome}{r.variacao ? ` · ${r.variacao}` : ''}</h3>
            <p className="text-body text-zinc-400">
              {part?.nome ?? 'Corretor'} · {r.pontos > 0 ? `${r.pontos.toLocaleString('pt-BR')} pontos` : 'prêmio de campanha'} · {SITUACAO_RESGATE[r.situacao]}
            </p>
          </div>
          <button type="button" onClick={onFechar} className={`text-zinc-500 hover:text-zinc-200 rounded ${FOCO}`} aria-label="Fechar"><X size={18} /></button>
        </header>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          {/* Andamento e ações */}
          <div className="min-h-0 overflow-auto scrollbar-minimal px-5 py-4 flex flex-col gap-5 border-b lg:border-b-0 lg:border-r border-zinc-900">
            <ol className="flex flex-col gap-3" aria-label="Andamento">
              {passos.map(p => (
                <li key={p.id} className="flex gap-3">
                  <span className={`mt-0.5 size-5 shrink-0 rounded-full inline-flex items-center justify-center border ${p.feito ? (p.id === 'recusado' || p.id === 'cancelado' ? 'bg-zinc-700 border-zinc-600 text-zinc-200' : 'bg-blue-600 border-blue-500 text-white') : 'border-zinc-700 text-transparent'}`}>
                    <Check size={12} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-body ${p.atual ? 'text-zinc-50 font-medium' : p.feito ? 'text-zinc-300' : 'text-zinc-500'}`}>{p.titulo}</span>
                    <span className="block text-caption text-zinc-500">{p.data ? dataHoraBr(p.data) : p.nota ?? ''}{p.data && p.nota ? ` · ${p.nota}` : ''}</span>
                  </span>
                </li>
              ))}
            </ol>

            {r.motivo_recusa && <p className="text-body text-zinc-400">Motivo: {r.motivo_recusa}</p>}
            {part?.telefone && <p className="text-caption text-zinc-500">Celular do corretor: {part.telefone}</p>}

            {podeEditar && aberto && (
              <div className="flex flex-col gap-4">
                {r.situacao === 'pedido' && (
                  <div className="flex flex-col gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={rotulo}>Previsão para o prêmio ficar pronto</span>
                      <input type="date" className={`${CAMPO} w-48`} value={prazo} onChange={e => setPrazo(e.target.value)} />
                    </label>
                    <button type="button" className={`${BOTAO_PRIMARIO} self-start`} disabled={!!ocupado}
                      onClick={() => agir('aprovar', { p_prazo: prazo || null })}>
                      {ocupado === 'aprovar' && <Loader2 size={14} className="animate-spin" />} Aprovar pedido
                    </button>
                  </div>
                )}

                {r.situacao === 'aprovado' && (
                  <div className="flex flex-col gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={rotulo}>Retirada combinada (opcional)</span>
                      <input type="datetime-local" className={`${CAMPO} w-60`} value={quando} onChange={e => setQuando(e.target.value)} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={BOTAO_PRIMARIO} disabled={!!ocupado} onClick={() => agir('pronto', { p_quando: quandoIso })}>
                        {ocupado === 'pronto' && <Loader2 size={14} className="animate-spin" />} Prêmio pronto para retirada
                      </button>
                      <button type="button" className={BOTAO} disabled={!!ocupado || !prazo || prazo === r.prazo_previsto}
                        onClick={() => agir('prazo', { p_prazo: prazo })}>Mudar previsão</button>
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className={rotulo}>Previsão</span>
                      <input type="date" className={`${CAMPO} w-48`} value={prazo} onChange={e => setPrazo(e.target.value)} />
                    </label>
                  </div>
                )}

                {r.situacao === 'pronto' && (
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={rotulo}>Retirada combinada</span>
                      <input type="datetime-local" className={`${CAMPO} w-60`} value={quando} onChange={e => setQuando(e.target.value)} />
                    </label>
                    <button type="button" className={BOTAO} disabled={!!ocupado || !quando || quandoIso === r.retirada_em}
                      onClick={() => agir('prazo', { p_quando: quandoIso })}>Salvar e avisar o corretor</button>
                  </div>
                )}

                {(r.situacao === 'aprovado' || r.situacao === 'pronto') && (
                  <form className="flex flex-col gap-1" onSubmit={e => { e.preventDefault(); agir('retirar', { p_codigo: codigo }); }}>
                    <span className={rotulo}>Retirada na sede: peça ao corretor o código de 4 dígitos da área dele</span>
                    <div className="flex flex-wrap gap-2">
                      <input className={`${CAMPO} w-28 tabular-nums tracking-[0.3em]`} inputMode="numeric" maxLength={4} placeholder="0000"
                        value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label="Código de retirada" />
                      <button type="submit" className={BOTAO_PRIMARIO} disabled={!!ocupado || codigo.length !== 4}>
                        {ocupado === 'retirar' ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Confirmar retirada
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-col gap-1">
                  <span className={rotulo}>Responsável por este resgate</span>
                  <Lista<string> className="w-full max-w-xs" valor={r.responsavel_id ?? ''} placeholder="Sem responsável"
                    onChange={v => agir('responsavel', { p_responsavel: v || null })}
                    opcoes={usuarios.map(u => ({ value: u.id, label: u.name || u.email }))} ariaLabel="Responsável por este resgate" />
                </div>

                {recusando ? (
                  <form className="flex flex-col gap-2" onSubmit={e => { e.preventDefault(); if (motivo.trim()) agir('recusar', { p_motivo: motivo.trim() }); }}>
                    <label className="flex flex-col gap-1">
                      <span className={rotulo}>Motivo da recusa (o corretor vê). {r.pontos > 0 ? 'Os pontos e o estoque voltam.' : ''}</span>
                      <input className={`${CAMPO} w-full`} value={motivo} autoFocus onChange={e => setMotivo(e.target.value)} />
                    </label>
                    <div className="flex gap-2">
                      <button type="button" className={BOTAO} onClick={() => setRecusando(false)}>Cancelar</button>
                      <button type="submit" className={`${BOTAO} text-red-300`} disabled={!motivo.trim() || !!ocupado}>Recusar resgate</button>
                    </div>
                  </form>
                ) : (
                  <button type="button" className={`self-start text-body text-zinc-400 hover:text-red-400 rounded ${FOCO}`} onClick={() => setRecusando(true)}>
                    Recusar resgate
                  </button>
                )}
              </div>
            )}

            {r.prazo_previsto && aberto && r.situacao !== 'pronto' && (
              <p className="text-caption text-zinc-500">Previsão atual: {dataBr(r.prazo_previsto)}</p>
            )}
            {erro && <p role="alert" className="text-body text-red-400">{erro}</p>}
          </div>

          {/* Conversa */}
          <div className="min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-auto scrollbar-minimal px-5 py-4 flex flex-col gap-3" aria-live="polite">
              {conversa.mensagens == null ? (
                <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando conversa…</div>
              ) : conversa.mensagens.map(m => m.autor === 'sistema' ? (
                <p key={m.id} className="self-center max-w-[90%] text-center text-caption text-zinc-500">
                  {m.texto} <span className="text-zinc-600">· {dataHoraBr(m.criado_em)}</span>
                </p>
              ) : (
                <div key={m.id} className={`max-w-[85%] flex flex-col ${m.autor === 'equipe' ? 'self-end items-end' : 'self-start items-start'}`}>
                  <span className="text-caption text-zinc-500">{m.autor_nome ?? (m.autor === 'equipe' ? 'Equipe' : 'Corretor')} · {dataHoraBr(m.criado_em)}</span>
                  <p className={`mt-0.5 rounded-xl px-3 py-2 text-body whitespace-pre-wrap ${m.autor === 'equipe' ? 'bg-blue-600 text-white' : 'bg-[#232327] text-zinc-100'}`}>{m.texto}</p>
                </div>
              ))}
              <div ref={fimRef} />
            </div>
            {podeEditar ? (
              <form onSubmit={enviar} className="border-t border-zinc-900 p-3 flex items-end gap-2">
                <textarea className={`${CAMPO} flex-1 h-auto min-h-[40px] max-h-32 py-2 resize-none`} rows={2} maxLength={2000}
                  placeholder="Escreva para o corretor (ele recebe aviso por WhatsApp)" value={texto}
                  onChange={e => setTexto(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (texto.trim()) enviar(e as unknown as React.FormEvent); } }} />
                <button type="submit" className={BOTAO_PRIMARIO} disabled={conversa.enviando || !texto.trim()} aria-label="Enviar mensagem">
                  {conversa.enviando ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                </button>
              </form>
            ) : (
              <p className="border-t border-zinc-900 p-3 text-caption text-zinc-500">Só quem edita a Gamificação responde ao corretor.</p>
            )}
            {conversa.erro && <p role="alert" className="px-3 pb-3 text-caption text-red-400">{conversa.erro}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
