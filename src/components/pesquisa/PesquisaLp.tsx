import React, { useRef, useState } from 'react';
import { ArrowUpRight, Check, Plus } from 'lucide-react';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import {
  aplicarVariaveis, COR_PADRAO, ESCALAS, ehEscala, mascaraCelular, normalizarCelular, primeiraPendente,
  respostasParaEnvio, sentimento, validarIndicacoes,
  type AcaoPromotor, type Escala, type IndicacaoForm, type Pergunta, type Respostas, type VisualPesquisa,
} from '../../lib/scPesquisa';
import type { DadosAcao, RespostaEnviada } from '../../lib/scPesquisaPublica';
import { APOIO, BTN, CAMPO, DISPLAY, ERRO, FOCO, FONTE, LINHA, OK, PRETO, ROTULO_CAMPO, SUAVE, TEXTO } from '../parceiros/estiloLp';

// Página da pesquisa de satisfação (Sucesso do Cliente, fase 2). A mesma tela
// serve o link público /pesquisa/<token> e a prévia do editor no Orbit; por isso
// responde ao tamanho do contêiner (@container) e não ao da janela.
// Visual: linha da LP do Programa de Parceiros (estiloLp, só importado, sem
// alteração), com a cor de destaque escolhida em cada pesquisa.

export interface DadosPesquisaLp {
  nome: string | null;
  empreendimento: string | null;
  unidade: string | null;
  perguntas: Pergunta[];
  visual: VisualPesquisa;
  acao_promotor: AcaoPromotor;
  teste?: boolean;
}

interface Props {
  dados: DadosPesquisaLp;
  /** Indicador principal: na prévia, decide se a ação para promotores aparece. */
  indicador: Escala;
  /** Sem estas funções, é a prévia: nada é gravado. */
  onEnviar?: (respostas: Record<string, number | string | string[]>) => Promise<RespostaEnviada>;
  onAcao?: (dados: DadosAcao) => Promise<void>;
  /** Rótulo na faixa do topo ("Prévia", "Link de teste"). */
  aviso?: string;
  /** Link "não quero mais receber" (só em convite real). */
  linkSair?: string;
}

const AREA = `w-full min-h-[120px] bg-white border border-[#D1D5DB] px-4 py-3 text-[16px] ${TEXTO} outline-none placeholder:text-[#9CA3AF] focus:border-[#0056B3] transition-colors resize-y`;

/** Moldura da página: faixa preta com logo e título, corpo cinza-claro e rodapé. */
export function MolduraPesquisa({ visual, titulo, subtitulo, aviso, linkSair, children }: {
  visual: VisualPesquisa; titulo: string; subtitulo?: string; aviso?: string;
  /** Link "não quero mais receber" (só em convite real). */
  linkSair?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`${FONTE} @container min-h-full bg-[#F5F5F5] ${TEXTO}`}>
      {aviso && (
        <p className="m-0 px-4 py-2 text-center text-[13px] bg-amber-100 text-amber-900 border-b border-amber-200">{aviso}</p>
      )}
      <section className={`relative ${PRETO} text-white overflow-hidden`}>
        {visual.capa_url && (
          <div className="absolute inset-0" aria-hidden>
            <img src={visual.capa_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/60" />
          </div>
        )}
        <div className="relative z-10 max-w-[760px] mx-auto px-6">
          <header className="flex items-center h-[72px] border-b border-white/10">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 w-auto brightness-0 invert" />
          </header>
          <div className="pt-10 pb-10 @3xl:pt-14 @3xl:pb-14">
            <p className="m-0 mb-3 text-[12px] tracking-[0.3em] uppercase text-white/70">Pesquisa de satisfação</p>
            <h1 className={`m-0 text-balance ${DISPLAY} font-normal text-[32px] @3xl:text-[44px] leading-[1.1]`}>{titulo}</h1>
            {subtitulo && <p className="m-0 mt-4 max-w-[60ch] text-[16px] leading-relaxed text-white/80 whitespace-pre-line">{subtitulo}</p>}
          </div>
        </div>
      </section>
      <main className="max-w-[760px] mx-auto px-6 py-8 @3xl:py-12">{children}</main>
      <footer className={`max-w-[760px] mx-auto px-6 pb-10 text-[12px] ${SUAVE} flex flex-wrap justify-between gap-x-6 gap-y-2`}>
        <span>© {new Date().getFullYear()} {LP_EMPRESA.nome}</span>
        {linkSair && <a href={linkSair} className={`underline underline-offset-2 hover:text-[#4B5563] ${FOCO}`}>Não quero mais receber pesquisas</a>}
      </footer>
    </div>
  );
}

export default function PesquisaLp({ dados, indicador, onEnviar, onAcao, aviso, linkSair }: Props) {
  const vars = { nome: dados.nome, empreendimento: dados.empreendimento, unidade: dados.unidade };
  const cor = dados.visual.cor || COR_PADRAO;
  const [respostas, setRespostas] = useState<Respostas>({});
  const [erro, setErro] = useState('');
  const [faltando, setFaltando] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<RespostaEnviada | null>(null);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  const responder = (id: string, v: Respostas[string]) => {
    setRespostas(r => ({ ...r, [id]: v }));
    if (faltando === id) { setFaltando(null); setErro(''); }
  };

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const pend = primeiraPendente(dados.perguntas, respostas);
    if (pend) {
      setFaltando(pend.id);
      setErro('Responda as perguntas marcadas antes de enviar.');
      refs.current[pend.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setErro('');
    const envio = respostasParaEnvio(dados.perguntas, respostas);
    if (!onEnviar) {
      // Prévia: mostra o que o cliente veria, sem gravar.
      const nota = Number(envio[dados.perguntas.find(p => p.tipo === indicador)?.id ?? ''] ?? 0);
      const s = sentimento(indicador, nota);
      setResultado({ sentimento: s, acao: s === 'positivo' && dados.acao_promotor.tipo !== 'nenhuma' ? dados.acao_promotor : null });
      return;
    }
    setEnviando(true);
    try {
      setResultado(await onEnviar(envio));
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  const titulo = aplicarVariaveis(dados.visual.titulo, vars) || 'Queremos ouvir você';
  const intro = aplicarVariaveis(dados.visual.introducao, vars);

  if (resultado) {
    return (
      <MolduraPesquisa visual={dados.visual} titulo="Resposta enviada" aviso={aviso} linkSair={linkSair}>
        <div className="flex flex-col gap-6">
          <div className={`bg-white border ${LINHA} p-6 @3xl:p-8 flex gap-4 items-start`}>
            <span className="size-10 shrink-0 inline-flex items-center justify-center text-white" style={{ backgroundColor: cor }}>
              <Check size={20} aria-hidden />
            </span>
            <p className="m-0 text-[18px] leading-relaxed whitespace-pre-line">
              {aplicarVariaveis(dados.visual.agradecimento, vars) || 'Obrigado pela sua resposta!'}
            </p>
          </div>
          {resultado.acao && <AcaoPromotorLp acao={resultado.acao} cor={cor} onAcao={onAcao} />}
          {!onEnviar && (
            <button type="button" onClick={() => { setResultado(null); setRespostas({}); }} className={`self-start text-[14px] underline underline-offset-2 ${APOIO} ${FOCO}`}>
              Voltar ao início da prévia
            </button>
          )}
        </div>
      </MolduraPesquisa>
    );
  }

  return (
    <MolduraPesquisa visual={dados.visual} titulo={titulo} subtitulo={intro} aviso={aviso} linkSair={linkSair}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
        {dados.perguntas.map((p, i) => (
          <fieldset
            key={p.id}
            ref={el => { refs.current[p.id] = el; }}
            className={`m-0 min-w-0 bg-white border p-6 @3xl:p-8 transition-colors ${faltando === p.id ? 'border-red-400' : LINHA}`}
          >
            <legend className="sr-only">{aplicarVariaveis(p.titulo, vars)}</legend>
            <p className="m-0 mb-2 text-[12px] tracking-[0.2em] uppercase font-semibold" style={{ color: cor }} aria-hidden>
              {String(i + 1).padStart(2, '0')}
              {!(p.obrigatoria || ehEscala(p.tipo)) && <span className={`ml-2 normal-case tracking-normal font-normal ${SUAVE}`}>opcional</span>}
            </p>
            <p className={`m-0 mb-5 ${DISPLAY} text-[20px] @3xl:text-[22px] leading-snug`}>{aplicarVariaveis(p.titulo, vars)}</p>
            <CampoPergunta p={p} valor={respostas[p.id]} cor={cor} onValor={v => responder(p.id, v)} />
          </fieldset>
        ))}
        {erro && <p className={ERRO} role="alert">{erro}</p>}
        <button type="submit" disabled={enviando}
          className={`${BTN} h-14 px-8 w-full @lg:w-auto @lg:self-start text-white hover:opacity-90`} style={{ backgroundColor: cor }}>
          {enviando ? 'Enviando…' : 'Enviar resposta'}
        </button>
      </form>
    </MolduraPesquisa>
  );
}

function CampoPergunta({ p, valor, cor, onValor }: {
  p: Pergunta; valor: Respostas[string]; cor: string; onValor: (v: Respostas[string]) => void;
}) {
  if (ehEscala(p.tipo)) {
    const e = ESCALAS[p.tipo];
    const notas = Array.from({ length: e.max - e.min + 1 }, (_, i) => e.min + i);
    const colunas = notas.length === 11 ? 'grid-cols-11' : notas.length === 7 ? 'grid-cols-7' : 'grid-cols-5';
    return (
      <div>
        <div role="radiogroup" aria-label={p.titulo} className={`grid ${colunas} gap-1 @lg:gap-2`}>
          {notas.map(n => {
            const sel = valor === n;
            return (
              <button key={n} type="button" role="radio" aria-checked={sel} onClick={() => onValor(n)}
                className={`h-12 @lg:h-14 border text-[16px] font-medium tabular-nums transition-colors ${FOCO} ${sel ? 'text-white' : 'bg-white border-[#D1D5DB] hover:border-[#0A0A0A]'}`}
                style={sel ? { backgroundColor: cor, borderColor: cor } : undefined}>
                {n}
              </button>
            );
          })}
        </div>
        <div className={`mt-2 flex justify-between gap-4 text-[13px] ${APOIO}`}>
          <span>{p.rotulo_min || e.rotuloMin}</span>
          <span className="text-right">{p.rotulo_max || e.rotuloMax}</span>
        </div>
      </div>
    );
  }
  if (p.tipo === 'texto') {
    const t = typeof valor === 'string' ? valor : '';
    return (
      <div>
        <textarea value={t} maxLength={2000} onChange={e => onValor(e.target.value)} aria-label={p.titulo}
          placeholder="Escreva aqui" className={AREA} />
        {t.length > 1800 && <p className={`m-0 mt-1 text-[12px] text-right ${SUAVE}`}>{2000 - t.length} caracteres restantes</p>}
      </div>
    );
  }
  if (p.tipo === 'sim_nao') {
    return (
      <div role="radiogroup" aria-label={p.titulo} className="grid grid-cols-2 gap-2 max-w-[360px]">
        {[['sim', 'Sim'], ['nao', 'Não']].map(([v, l]) => {
          const sel = valor === v;
          return (
            <button key={v} type="button" role="radio" aria-checked={sel} onClick={() => onValor(v)}
              className={`h-12 border text-[16px] transition-colors ${FOCO} ${sel ? 'text-white' : 'bg-white border-[#D1D5DB] hover:border-[#0A0A0A]'}`}
              style={sel ? { backgroundColor: cor, borderColor: cor } : undefined}>
              {l}
            </button>
          );
        })}
      </div>
    );
  }
  const multipla = p.tipo === 'multipla';
  const marcadas = multipla ? (Array.isArray(valor) ? valor : []) : [];
  return (
    <div role={multipla ? 'group' : 'radiogroup'} aria-label={p.titulo} className="flex flex-col gap-2">
      {multipla && <p className={`m-0 -mt-2 mb-1 text-[13px] ${APOIO}`}>Pode marcar mais de uma.</p>}
      {(p.opcoes ?? []).map(o => {
        const sel = multipla ? marcadas.includes(o) : valor === o;
        return (
          <button key={o} type="button" role={multipla ? 'checkbox' : 'radio'} aria-checked={sel}
            onClick={() => onValor(multipla ? (sel ? marcadas.filter(x => x !== o) : [...marcadas, o]) : o)}
            className={`flex items-center gap-3 min-h-12 px-4 py-2 border text-left text-[16px] bg-white transition-colors ${FOCO} ${sel ? '' : 'border-[#D1D5DB] hover:border-[#0A0A0A]'}`}
            style={sel ? { borderColor: cor } : undefined}>
            <span className={`size-5 shrink-0 inline-flex items-center justify-center border ${multipla ? '' : 'rounded-full'} ${sel ? 'text-white' : 'border-[#9CA3AF]'}`}
              style={sel ? { backgroundColor: cor, borderColor: cor } : undefined} aria-hidden>
              {sel && <Check size={14} />}
            </span>
            {o}
          </button>
        );
      })}
    </div>
  );
}

/** Indicação, depoimento ou botão para quem deu nota positiva. */
function AcaoPromotorLp({ acao, cor, onAcao }: { acao: AcaoPromotor; cor: string; onAcao?: (d: DadosAcao) => Promise<void> }) {
  const [indicacoes, setIndicacoes] = useState<IndicacaoForm[]>([{ nome: '', celular: '', email: '' }]);
  const [texto, setTexto] = useState('');
  const [autoriza, setAutoriza] = useState(false);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(false);

  const botao = `${BTN} h-12 px-6 text-white hover:opacity-90`;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    let dados: DadosAcao;
    if (acao.tipo === 'indicacao') {
      const problema = validarIndicacoes(indicacoes);
      if (problema) { setErro(problema); return; }
      dados = {
        indicacoes: indicacoes.filter(i => i.nome.trim()).map(i => ({
          nome: i.nome.trim(), celular: i.celular.trim() ? normalizarCelular(i.celular) : null, email: i.email.trim() || null,
        })),
      };
    } else {
      if (texto.trim().length < 10) { setErro('Escreva um pouco mais (pelo menos 10 caracteres).'); return; }
      dados = { texto: texto.trim(), autoriza_publicar: autoriza };
    }
    setErro('');
    setEnviando(true);
    try {
      if (onAcao) await onAcao(dados);
      setFeito(true);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className={`bg-white border ${LINHA} p-6 @3xl:p-8`} aria-label={acao.titulo || 'Para você'}>
      {acao.titulo && <h2 className={`m-0 mb-2 ${DISPLAY} font-normal text-[24px] leading-snug`}>{acao.titulo}</h2>}
      {acao.texto && <p className={`m-0 mb-5 text-[16px] leading-relaxed ${APOIO} whitespace-pre-line`}>{acao.texto}</p>}

      {acao.tipo === 'link' && acao.link && (
        <a href={acao.link} target="_blank" rel="noopener noreferrer" className={botao} style={{ backgroundColor: cor }}>
          {acao.botao || 'Abrir'} <ArrowUpRight size={16} aria-hidden />
        </a>
      )}

      {feito && <p className={OK} role="status">{acao.tipo === 'indicacao' ? 'Indicação enviada. Obrigado!' : 'Depoimento enviado. Obrigado!'}</p>}

      {!feito && acao.tipo === 'indicacao' && (
        <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
          {indicacoes.map((ind, i) => (
            <div key={i} className={`flex flex-col gap-3 ${i > 0 ? `pt-5 border-t ${LINHA}` : ''}`}>
              <label>
                <span className={ROTULO_CAMPO}>Nome{indicacoes.length > 1 ? ` (${i + 1})` : ''}</span>
                <input className={CAMPO} value={ind.nome} maxLength={120} autoComplete="off"
                  onChange={e => setIndicacoes(l => l.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} />
              </label>
              <div className="grid gap-3 @lg:grid-cols-2">
                <label>
                  <span className={ROTULO_CAMPO}>Celular</span>
                  <input className={CAMPO} value={ind.celular} inputMode="tel" autoComplete="off" placeholder="(82) 99999-1234"
                    onChange={e => setIndicacoes(l => l.map((x, j) => (j === i ? { ...x, celular: mascaraCelular(e.target.value) } : x)))} />
                </label>
                <label>
                  <span className={ROTULO_CAMPO}>E-mail</span>
                  <input className={CAMPO} value={ind.email} type="email" inputMode="email" autoComplete="off" maxLength={160}
                    onChange={e => setIndicacoes(l => l.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
                </label>
              </div>
            </div>
          ))}
          {indicacoes.length < 3 && (
            <button type="button" onClick={() => setIndicacoes(l => [...l, { nome: '', celular: '', email: '' }])}
              className={`self-start inline-flex items-center gap-2 text-[14px] underline underline-offset-2 ${APOIO} ${FOCO}`}>
              <Plus size={16} aria-hidden /> Indicar outra pessoa
            </button>
          )}
          {erro && <p className={ERRO} role="alert">{erro}</p>}
          <button type="submit" disabled={enviando} className={`${botao} self-start`} style={{ backgroundColor: cor }}>
            {enviando ? 'Enviando…' : acao.botao || 'Enviar indicação'}
          </button>
        </form>
      )}

      {!feito && acao.tipo === 'depoimento' && (
        <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
          <textarea value={texto} maxLength={1500} onChange={e => setTexto(e.target.value)} aria-label="Seu depoimento"
            placeholder="Escreva aqui" className={AREA} />
          <label className="flex items-start gap-3 text-[15px] cursor-pointer">
            <input type="checkbox" checked={autoriza} onChange={e => setAutoriza(e.target.checked)} className="mt-1 size-4 accent-[#0056B3]" />
            <span>Autorizo a {LP_EMPRESA.nome} a publicar este depoimento com o meu primeiro nome.</span>
          </label>
          {erro && <p className={ERRO} role="alert">{erro}</p>}
          <button type="submit" disabled={enviando} className={`${botao} self-start`} style={{ backgroundColor: cor }}>
            {enviando ? 'Enviando…' : acao.botao || 'Enviar depoimento'}
          </button>
        </form>
      )}
    </section>
  );
}
