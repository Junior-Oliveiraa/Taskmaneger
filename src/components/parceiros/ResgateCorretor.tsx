import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Loader2, MapPin, Send } from 'lucide-react';
import { supabaseParceiros as sb } from '../../lib/supabaseParceiros';
import { dataHoraBr, passosResgate, SITUACAO_RESGATE, useConversaResgate, type SituacaoResgate } from '../../lib/gamResgate';
import {
  APOIO, AZUL, BTN, BTN_CONTORNO, CAIXA, CINZA, DISPLAY, ERRO, FOCO, LINHA, PRETO, ROTULO, SUAVE, TEXTO,
} from './estiloLp';

// Página de um resgate na área do corretor: andamento, previsão, código de
// retirada, onde retirar (sempre na sede) e a conversa com o responsável da
// Uchôa. Pedido ainda não aprovado pode ser cancelado (os pontos voltam).

export interface MeuResgate {
  id: string; premio_nome: string; foto_url: string; pontos: number; situacao: SituacaoResgate; motivo_recusa: string | null;
  variacao: string | null; pedido_em: string; aprovado_em: string | null; pronto_em: string | null; entregue_em: string | null;
  confirmado_em: string | null; recusado_em: string | null; cancelado_em: string | null; prazo_previsto: string | null;
  retirada_em: string | null; codigo_retirada: string | null; responsavel: string | null; nao_lidas: number;
}
export interface InfoRetirada { local: string; horario: string | null; prazo_dias: number; responsavel: string | null }

const dataBr = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');

export default function ResgateCorretor({ resgate: r, info, onVoltar, onMudou }: {
  resgate: MeuResgate; info: InfoRetirada | null; onVoltar: () => void; onMudou: () => Promise<void> | void;
}) {
  const conversa = useConversaResgate(sb, r.id, onMudou);
  const [texto, setTexto] = useState('');
  const [cancelando, setCancelando] = useState(false);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const [erro, setErro] = useState('');
  const fimRef = useRef<HTMLDivElement>(null);
  const passos = passosResgate(r);
  const aberto = r.situacao === 'pedido' || r.situacao === 'aprovado' || r.situacao === 'pronto';

  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'nearest' }); }, [conversa.mensagens?.length]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (await conversa.enviar(texto)) setTexto('');
  }

  async function cancelar() {
    setCancelando(true);
    setErro('');
    const { error } = await sb.rpc('gam_cancelar_resgate', { p_resgate: r.id });
    setCancelando(false);
    setConfirmarCancelar(false);
    if (error) { setErro(error.message); return; }
    await onMudou();
    await conversa.recarregar();
  }

  const local = info ? `${info.local}${info.horario ? ` · ${info.horario}` : ''}` : 'Sede da Uchôa';

  return (
    <div className="flex flex-col gap-6">
      <button type="button" onClick={onVoltar} className={`self-start inline-flex items-center gap-2 text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] transition-colors ${FOCO}`}>
        <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Loja e resgates
      </button>

      <section className={`flex flex-wrap ${CAIXA} overflow-hidden`}>
        <img src={r.foto_url} alt="" className="flex-[1_1_260px] min-w-0 w-full h-[220px] @3xl:h-auto @3xl:max-w-[340px] object-cover bg-[#E5E7EB]" />
        <div className="flex-[2_1_380px] min-w-0 p-6 @3xl:p-10 flex flex-col gap-3">
          <span className={ROTULO}>Meu resgate</span>
          <h2 className={`m-0 ${DISPLAY} font-normal text-[30px] @3xl:text-[40px] leading-tight ${TEXTO}`}>{r.premio_nome}</h2>
          <p className={`m-0 text-[14px] ${APOIO}`}>
            {[r.variacao, r.pontos > 0 ? `${r.pontos.toLocaleString('pt-BR')} pontos` : 'Prêmio de campanha', `pedido em ${dataHoraBr(r.pedido_em)}`].filter(Boolean).join(' · ')}
          </p>
          <span className={`self-start mt-1 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] border ${aberto ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'border-[#0A0A0A] text-[#0A0A0A]'}`}>
            {SITUACAO_RESGATE[r.situacao]}
          </span>
          {r.motivo_recusa && <p className={`m-0 text-[14px] ${APOIO}`}>Motivo: {r.motivo_recusa}</p>}
        </div>
      </section>

      <div className="grid grid-cols-1 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-6 items-start">
        <div className="flex flex-col gap-6">
          {/* Código de retirada: o que o corretor mostra na sede. */}
          {aberto && r.codigo_retirada && (
            <section className={`${PRETO} text-white p-6`}>
              <p className="m-0 text-[12px] tracking-[0.2em] uppercase font-semibold text-white/60">Código de retirada</p>
              <p className={`mt-4 m-0 ${DISPLAY} text-[56px] leading-none font-semibold tracking-[0.25em] tabular-nums`}>{r.codigo_retirada}</p>
              <p className="mt-3 m-0 text-[13px] font-light text-white/70">Mostre este código na sede, na hora de retirar o prêmio.</p>
            </section>
          )}

          <section className={`${CAIXA} p-6 flex flex-col gap-5`}>
            <div>
              <span className={ROTULO}>Andamento</span>
              {aberto && r.situacao !== 'pronto' && r.prazo_previsto && (
                <p className={`m-0 ${DISPLAY} text-[22px] ${TEXTO}`}>Previsão: {dataBr(r.prazo_previsto)}</p>
              )}
              {r.situacao === 'pronto' && (
                <p className={`m-0 ${DISPLAY} text-[22px] ${TEXTO}`}>
                  {r.retirada_em ? `Retirada combinada: ${dataHoraBr(r.retirada_em)}` : 'Pronto! Combine o dia da retirada pela conversa.'}
                </p>
              )}
            </div>
            <ol className="m-0 p-0 list-none flex flex-col">
              {passos.map((p, i) => (
                <li key={p.id} className="flex gap-4">
                  <span className="flex flex-col items-center">
                    <span className={`size-6 shrink-0 inline-flex items-center justify-center border ${p.feito ? (p.id === 'recusado' || p.id === 'cancelado' ? 'bg-[#6B7280] border-[#6B7280] text-white' : 'bg-[#0056B3] border-[#0056B3] text-white') : `bg-white ${LINHA} text-transparent`}`}>
                      <Check size={13} aria-hidden />
                    </span>
                    {i < passos.length - 1 && <span className={`w-px flex-1 min-h-6 ${p.feito ? 'bg-[#0056B3]' : 'bg-[#E5E7EB]'}`} aria-hidden />}
                  </span>
                  <span className="pb-5 min-w-0">
                    <span className={`block text-[15px] ${p.atual ? `font-semibold ${TEXTO}` : p.feito ? TEXTO : SUAVE}`}>{p.titulo}</span>
                    <span className={`block text-[12px] font-light ${APOIO}`}>
                      {[p.data ? dataHoraBr(p.data) : null, p.nota].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className={`${CINZA} border ${LINHA} p-6 flex gap-4`}>
            <MapPin size={20} strokeWidth={1.5} className={`${AZUL} shrink-0 mt-0.5`} aria-hidden />
            <div>
              <p className={`m-0 text-[12px] tracking-[0.2em] uppercase font-semibold ${AZUL}`}>Onde retirar</p>
              <p className={`mt-1 m-0 text-[15px] ${TEXTO}`}>{local}</p>
              <p className={`mt-1 m-0 text-[13px] font-light ${APOIO}`}>
                A retirada é sempre na sede: é o momento de registrar a sua conquista com fotos.
              </p>
            </div>
          </section>

          {r.situacao === 'pedido' && r.pontos > 0 && (
            confirmarCancelar ? (
              <div className={`${CAIXA} p-6 flex flex-col gap-4`}>
                <p className={`m-0 text-[14px] ${TEXTO}`}>Cancelar o pedido de {r.premio_nome}? Os {r.pontos.toLocaleString('pt-BR')} pontos voltam para o seu saldo.</p>
                <div className="flex gap-3">
                  <button type="button" className={`${BTN_CONTORNO} flex-1`} onClick={() => setConfirmarCancelar(false)} disabled={cancelando}>Voltar</button>
                  <button type="button" className={`${BTN} h-12 px-6 flex-1 bg-red-700 text-white hover:bg-red-800`} onClick={cancelar} disabled={cancelando}>
                    {cancelando && <Loader2 size={16} className="animate-spin" aria-hidden />} Cancelar pedido
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmarCancelar(true)}
                className={`self-start pb-0.5 border-b border-[#6B7280] text-[12px] tracking-[0.2em] uppercase font-semibold ${APOIO} hover:text-red-700 hover:border-red-700 transition-colors ${FOCO}`}>
                Cancelar pedido
              </button>
            )
          )}
          {erro && <p role="alert" className={ERRO}>{erro}</p>}
        </div>

        {/* Conversa com a Uchôa */}
        <section className={`${CAIXA} flex flex-col min-h-[420px]`}>
          <header className={`px-6 py-5 border-b ${LINHA}`}>
            <span className={ROTULO}>Conversa</span>
            <h3 className={`m-0 ${DISPLAY} font-normal text-[22px] leading-tight ${TEXTO}`}>Fale com a Uchôa</h3>
            <p className={`mt-1 m-0 text-[13px] font-light ${APOIO}`}>
              {r.responsavel ? `Quem cuida do seu resgate: ${r.responsavel.split(/\s+/)[0]}.` : 'A equipe da Uchôa responde por aqui.'} As respostas também chegam no seu WhatsApp.
            </p>
          </header>
          <div className="flex-1 max-h-[520px] overflow-auto px-6 py-5 flex flex-col gap-4" aria-live="polite">
            {conversa.mensagens == null ? (
              <div className="py-8 flex justify-center"><Loader2 size={20} className="text-[#0056B3] animate-spin" aria-label="Carregando" /></div>
            ) : conversa.mensagens.map(m => m.autor === 'sistema' ? (
              <p key={m.id} className={`m-0 self-center max-w-[92%] text-center text-[12px] font-light ${APOIO}`}>
                {m.texto} <span className={SUAVE}>· {dataHoraBr(m.criado_em)}</span>
              </p>
            ) : (
              <div key={m.id} className={`max-w-[85%] flex flex-col ${m.autor === 'corretor' ? 'self-end items-end' : 'self-start items-start'}`}>
                <span className={`text-[11px] ${SUAVE}`}>{m.autor === 'corretor' ? 'Você' : m.autor_nome ?? 'Uchôa'} · {dataHoraBr(m.criado_em)}</span>
                <p className={`m-0 mt-1 px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap ${m.autor === 'corretor' ? 'bg-[#0A0A0A] text-white' : `${CINZA} ${TEXTO}`}`}>{m.texto}</p>
              </div>
            ))}
            <div ref={fimRef} />
          </div>
          <form onSubmit={enviar} className={`border-t ${LINHA} p-4 flex items-end gap-3`}>
            <textarea aria-label="Mensagem para a Uchôa" rows={2} maxLength={2000} value={texto} onChange={e => setTexto(e.target.value)}
              placeholder="Escreva sua pergunta ou combine o dia da retirada"
              className={`flex-1 min-h-[52px] max-h-40 resize-none bg-white border border-[#D1D5DB] px-4 py-3 text-[16px] ${TEXTO} outline-none focus:border-[#0056B3] transition-colors`} />
            <button type="submit" className={`${BTN} h-[52px] px-5 bg-[#0A0A0A] text-white hover:bg-[#0A0A0A]/80`} disabled={conversa.enviando || !texto.trim()} aria-label="Enviar">
              {conversa.enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} strokeWidth={1.5} aria-hidden />}
            </button>
          </form>
          {conversa.erro && <p role="alert" className={`m-4 mt-0 ${ERRO}`}>{conversa.erro}</p>}
        </section>
      </div>
    </div>
  );
}
