import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, MessageCircle } from 'lucide-react';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import { linkWhatsapp, mesclarLp, slideNoAr, type LpDados } from '../../lib/gamLp';

// Página pública do Programa de Parceiros (etapa 5), no visual próprio da LP
// (design "LP Programa de Parceiros Uchôa — novo visual"): abertura e chamada
// final em marinho, seções brancas e cinza-claro alternadas, azul #1D4ED8 de
// destaque. Diferente do Orbit de propósito: é a vitrine para quem não tem login.
// O conteúdo vem do banco (gam_lp_publica); no Orbit, a mesma página serve de
// prévia, por isso tudo responde ao tamanho do contêiner (@container, cqi) e
// não ao da janela.

const MARINHO = 'bg-[#0A1428]';
const LINHA_ESCURA = 'border-[#22324F]';
const TEXTO_ESCURO_APOIO = 'text-[#B6C2D9]';
const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 focus-visible:ring-offset-2';
const BTN = `inline-flex items-center justify-center gap-2.5 rounded-xl font-semibold text-[17px] transition-transform duration-150 hover:-translate-y-px ${FOCO}`;
const BTN_AZUL = `${BTN} h-14 px-6 bg-blue-700 text-white hover:bg-blue-800`;
const BTN_CONTORNO_ESCURO = `${BTN} h-14 px-5 border border-[#2A3A5C] text-white hover:bg-white/5`;
const H2 = 'm-0 text-[clamp(30px,3.4cqi,44px)] leading-[1.1] tracking-[-0.03em] font-semibold text-[#0B1220]';
const WRAP = 'max-w-[1200px] mx-auto px-5 @3xl:px-6';

const ETAPA: Record<string, { nome: string; apoio: string }> = {
  visita: { nome: 'Visita cadastrada', apoio: 'pontos por visita registrada' },
  em_analise: { nome: 'Proposta em análise', apoio: 'pontos por proposta enviada' },
  venda: { nome: 'Venda', apoio: 'pontos por venda concluída' },
};

const dataBr = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const num = (n: number) => n.toLocaleString('pt-BR');

function hojeBrasilia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate.slice(0, 10)}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
}

const emDias = (n: number) => (n <= 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);

/** Rola até a seção sem mexer no endereço (na prévia do Orbit, rola só a moldura). */
function irPara(e: React.MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function LpPublica({ dados, onEntrar, onParticipar, previa }: {
  dados: LpDados;
  onEntrar: () => void;
  onParticipar: () => void;
  /** Dentro do Orbit: sem barra fixa e sem rolagem da janela. */
  previa?: boolean;
}) {
  const c = useMemo(() => mesclarLp(dados.conteudo), [dados.conteudo]);
  const hoje = hojeBrasilia();
  const slides = c.abertura.slides.filter(s => slideNoAr(s, hoje));
  const [slide, setSlide] = useState(0);
  const whats = linkWhatsapp(c.contato.whatsapp, 'Olá! Quero participar do Programa de Parceiros da Uchôa.');
  const vis = (id: string) => c.blocos.some(b => b.id === id && b.visivel);

  useEffect(() => { setSlide(0); }, [slides.length]);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setSlide(i => (i + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [slides.length]);

  const vantagens = c.vantagens.itens.filter(v => v.visivel);
  const produtos = c.produtos.itens.filter(p => p.visivel);
  const faq = c.cadastro.faq.filter(f => f.visivel);
  const totalExtrato = dados.etapas.reduce((s, e) => s + e.pontos, 0);
  // Foto da seção de vantagens: a primeira vantagem com imagem.
  const fotoVantagens = vantagens.find(v => v.imagem)?.imagem ?? null;

  const nav = [
    vis('campanhas') && dados.etapas.length > 0 && { id: 'como', label: 'Como pontuar' },
    vis('campanhas') && dados.premios.length > 0 && { id: 'premios', label: 'Prêmios' },
    vis('campanhas') && dados.campanhas.length > 0 && { id: 'campanhas', label: 'Campanhas' },
    vis('cadastro') && (faq.length > 0 || c.cadastro.regulamento) && { id: 'duvidas', label: 'Dúvidas' },
  ].filter(Boolean) as { id: string; label: string }[];

  // Cada bloco vira uma ou mais seções; o fundo alterna branco e cinza-claro na
  // ordem em que aparecem, para continuar certo quando a ordem muda no Orbit.
  type Secao = { key: string; render: (cinza: boolean) => React.ReactNode };
  const secoesDo: Record<string, Secao[]> = {
    abertura: [],
    vantagens: vantagens.length === 0 ? [] : [{
      key: 'vantagens',
      render: cinza => (
        <section key="vantagens" id="vantagens" aria-labelledby="vantagens-titulo" className={`py-20 @3xl:py-24 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
          <div className={`${WRAP} flex flex-wrap gap-10 @3xl:gap-16 items-center`}>
            {fotoVantagens && (
              <img src={fotoVantagens} alt="" loading="lazy"
                className="flex-[1_1_460px] min-w-0 w-full h-[320px] @3xl:h-[520px] rounded-[20px] object-cover bg-[#DCE3EE]" />
            )}
            <div className="flex-[1_1_440px] min-w-0">
              <h2 id="vantagens-titulo" className={H2}>{c.vantagens.titulo}</h2>
              {c.vantagens.texto && <p className="mt-4 text-[17px] leading-relaxed text-slate-600">{c.vantagens.texto}</p>}
              <ol className="mt-10 p-0 list-none flex flex-col border-b border-slate-300">
                {vantagens.map((v, i) => (
                  <li key={v.id} className="flex gap-6 py-[22px] border-t border-slate-300">
                    <span className="text-[14px] font-semibold tabular-nums text-blue-700 pt-1">{String(i + 1).padStart(2, '0')}</span>
                    <div>
                      <p className="m-0 text-[19px] font-semibold text-[#0B1220]">{v.titulo}</p>
                      {v.texto && <p className="mt-1.5 text-[16px] leading-relaxed text-slate-600">{v.texto}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      ),
    }],

    produtos: produtos.length === 0 ? [] : [{
      key: 'produtos',
      render: cinza => (
        <section key="produtos" id="produtos" aria-labelledby="produtos-titulo" className={`py-20 @3xl:py-28 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
          <div className={WRAP}>
            <div className="flex flex-wrap justify-between items-end gap-6">
              <h2 id="produtos-titulo" className={`${H2} max-w-[600px]`}>{c.produtos.titulo}</h2>
              {c.produtos.texto && <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-slate-600">{c.produtos.texto}</p>}
            </div>
            <div className="mt-12 grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-5">
              {produtos.map(p => {
                const corpo = (
                  <>
                    <div className="aspect-[4/5] rounded-[18px] overflow-hidden bg-[#DCE3EE]">
                      {p.foto && <img src={p.foto} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />}
                    </div>
                    <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1 pt-[18px] px-1">
                      <span className="text-[22px] font-semibold tracking-[-0.02em] text-[#0B1220]">{p.nome}</span>
                      {p.link && <span className="text-[15px] font-semibold text-blue-700">{p.botao || 'Conhecer'} →</span>}
                    </div>
                    {p.resumo && <p className="mt-1.5 px-1 text-[15px] leading-relaxed text-slate-600">{p.resumo}</p>}
                  </>
                );
                return p.link ? (
                  <a key={p.id} href={p.link} target="_blank" rel="noopener noreferrer" className={`group block rounded-[18px] no-underline ${FOCO}`}>{corpo}</a>
                ) : <div key={p.id}>{corpo}</div>;
              })}
            </div>
          </div>
        </section>
      ),
    }],

    campanhas: [
      ...(dados.etapas.length === 0 ? [] : [{
        key: 'como',
        render: (cinza: boolean) => (
          <section key="como" id="como" aria-labelledby="como-titulo" className={`py-20 @3xl:py-28 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
            <div className={WRAP}>
              <div className="flex flex-wrap justify-between items-end gap-6">
                <h2 id="como-titulo" className={`${H2} max-w-[560px]`}>{c.campanhas.titulo}</h2>
                {c.campanhas.texto && <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-slate-600">{c.campanhas.texto}</p>}
              </div>
              <div className="mt-14 grid grid-cols-1 @3xl:grid-cols-3 gap-4">
                {dados.etapas.map((e, i) => {
                  const ultima = i === dados.etapas.length - 1;
                  const info = ETAPA[e.etapa] ?? { nome: e.etapa, apoio: 'pontos' };
                  return (
                    <div key={e.etapa} className={`p-8 rounded-[18px] ${ultima ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-[#0B1220]'}`}>
                      <p className={`m-0 text-[14px] ${ultima ? 'text-[#DBE6FF]' : 'text-slate-600'}`}>{String(i + 1).padStart(2, '0')} · {info.nome}</p>
                      <p className="mt-7 text-[clamp(56px,6cqi,72px)] leading-none font-semibold tracking-[-0.04em] tabular-nums">+{num(e.pontos)}</p>
                      <p className={`mt-2.5 text-[15px] ${ultima ? 'text-[#DBE6FF]' : 'text-slate-600'}`}>{info.apoio}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ),
      }]),
      ...(dados.premios.length === 0 ? [] : [{
        key: 'premios',
        render: (cinza: boolean) => (
          <section key="premios" id="premios" aria-labelledby="premios-titulo" className={`py-20 @3xl:py-24 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
            <div className={WRAP}>
              <div className="flex flex-wrap justify-between items-end gap-6">
                <h2 id="premios-titulo" className={H2}>{c.campanhas.titulo_premios}</h2>
                <button type="button" onClick={onEntrar} className={`text-[16px] font-semibold text-blue-700 hover:text-blue-800 rounded ${FOCO}`}>Ver loja completa →</button>
              </div>
              <div className="mt-12 grid grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 gap-3 @3xl:gap-5">
                {dados.premios.map(p => (
                  <div key={p.id} className="bg-white rounded-[14px] @3xl:rounded-[18px] overflow-hidden border border-slate-200 flex flex-col">
                    <img src={p.foto_url} alt="" loading="lazy" className="aspect-square @3xl:aspect-[4/3] w-full object-cover bg-[#DCE3EE]" />
                    <div className="px-3.5 pt-3 pb-4 @3xl:px-[22px] @3xl:pt-5 @3xl:pb-6">
                      <p className="m-0 text-[15px] @3xl:text-[17px] font-semibold text-[#0B1220]">{p.nome}</p>
                      <p className="mt-1.5 @3xl:mt-2 text-[14px] @3xl:text-[15px] font-semibold tabular-nums text-blue-700">{num(p.pontos)} pontos</p>
                      {p.valor_estimado != null && <p className="mt-1 text-[13px] text-slate-600">Valor estimado: {reais(Number(p.valor_estimado))}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ),
      }]),
      ...(dados.campanhas.length === 0 ? [] : [{
        key: 'campanhas',
        render: (cinza: boolean) => (
          <section key="campanhas" id="campanhas" aria-labelledby="campanhas-titulo" className={`py-20 @3xl:py-28 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
            <div className={WRAP}>
              <h2 id="campanhas-titulo" className={H2}>Campanhas</h2>
              <div className="mt-12 flex flex-col gap-5">
                {dados.campanhas.map(k => {
                  const ativa = hoje >= k.inicio.slice(0, 10);
                  const selo = ativa ? `Em andamento · termina ${emDias(diasEntre(hoje, k.fim))}` : `Começa ${emDias(diasEntre(hoje, k.inicio))}`;
                  return (
                    <article key={k.id} className="flex flex-wrap bg-white border border-slate-200 rounded-[20px] overflow-hidden">
                      {k.capa_url && (
                        <img src={k.capa_url} alt="" loading="lazy" className="flex-[1_1_380px] min-w-0 w-full h-[200px] @3xl:h-auto @3xl:min-h-[280px] object-cover bg-[#DCE3EE]" />
                      )}
                      <div className="flex-[1_1_440px] min-w-0 p-6 @3xl:p-10 flex flex-col gap-4">
                        <div className="flex flex-wrap gap-2.5 items-center">
                          <span className={`inline-flex items-center gap-2 h-[30px] px-3 rounded-full text-[13px] font-semibold ${ativa ? 'bg-[#E8F0FF] text-blue-800' : 'bg-slate-100 text-slate-700'}`}>
                            {ativa && <span className="size-2 rounded-full bg-blue-700" aria-hidden />}{selo}
                          </span>
                          <span className="text-[14px] text-slate-600">{dataBr(k.inicio)} a {dataBr(k.fim)}</span>
                        </div>
                        <h3 className="m-0 text-[22px] @3xl:text-[30px] tracking-[-0.025em] font-semibold text-[#0B1220]">{k.nome}</h3>
                        {k.descricao && <p className="m-0 text-[16px] leading-relaxed text-slate-600">{k.descricao}</p>}
                        <button type="button" onClick={onEntrar}
                          className={`${BTN} self-start mt-2 h-12 px-5 text-[15px] rounded-[10px] ${ativa ? 'bg-[#0B1220] text-white hover:bg-[#1a2333]' : 'border border-slate-300 text-[#0B1220] hover:bg-slate-50'}`}>
                          {ativa ? 'Ver regras e ranking' : 'Entrar para acompanhar'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        ),
      }]),
    ],

    cadastro: (faq.length === 0 && !c.cadastro.regulamento) ? [] : [{
      key: 'duvidas',
      render: cinza => (
        <section key="duvidas" id="duvidas" aria-labelledby="duvidas-titulo" className={`py-20 @3xl:py-24 scroll-mt-4 ${cinza ? 'bg-[#F4F6FA]' : 'bg-white'}`}>
          <div className={`${WRAP} flex flex-wrap gap-8 @3xl:gap-12`}>
            <h2 id="duvidas-titulo" className={`${H2} flex-[1_1_300px]`}>Dúvidas</h2>
            <div className="flex-[2_1_560px] min-w-0 border-b border-slate-300">
              {[...faq.map(f => ({ id: f.id, p: f.pergunta, r: f.resposta })),
                ...(c.cadastro.regulamento ? [{ id: 'regulamento', p: 'Regulamento do programa', r: c.cadastro.regulamento }] : [])]
                .map((f, i) => (
                  <details key={f.id} open={i === 0} className="group border-t border-slate-300 py-6">
                    <summary className={`flex justify-between items-center gap-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[17px] @3xl:text-[19px] font-semibold text-[#0B1220] rounded ${FOCO}`}>
                      {f.p}
                      <ChevronDown size={20} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <p className="mt-3 text-[16px] leading-relaxed text-slate-600 whitespace-pre-wrap">{f.r}</p>
                  </details>
                ))}
            </div>
          </div>
        </section>
      ),
    }],
  };

  const secoes = c.blocos.filter(b => b.visivel).flatMap(b => secoesDo[b.id] ?? []);

  return (
    <div className={`@container bg-white text-[#0B1220] font-sans ${previa ? '' : 'min-h-dvh'}`}>
      {/* ABERTURA (o cabeçalho fica sempre; o restante segue a visibilidade do bloco) */}
      <section className={`${MARINHO} text-white`} aria-labelledby={vis('abertura') ? 'abertura-titulo' : undefined}>
        <div className={WRAP}>
          <header className={`flex items-center justify-between gap-6 h-[64px] @3xl:h-[76px] border-b ${LINHA_ESCURA}`}>
            <span className="flex items-center gap-3 min-w-0">
              <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-8 @3xl:h-9 w-auto" />
              <span className={`hidden @sm:inline text-[13px] ${TEXTO_ESCURO_APOIO} pl-3 border-l ${LINHA_ESCURA}`}>Parceiros</span>
            </span>
            {nav.length > 0 && (
              <nav aria-label="Seções" className="hidden @4xl:flex gap-8 text-[15px] font-medium">
                {nav.map(n => (
                  <a key={n.id} href={`#${n.id}`} onClick={e => irPara(e, n.id)} className={`text-white/85 hover:text-white no-underline rounded ${FOCO}`}>{n.label}</a>
                ))}
              </nav>
            )}
            <button type="button" onClick={onEntrar}
              className={`inline-flex items-center h-11 px-4 @3xl:px-[18px] border ${LINHA_ESCURA} rounded-[10px] text-white font-semibold text-[15px] hover:bg-white/5 ${FOCO}`}>
              {c.abertura.botao_entrar || 'Entrar'}
            </button>
          </header>

          {vis('abertura') && (
            <div className="flex flex-wrap gap-14 items-center pt-10 pb-14 @3xl:pt-[88px] @3xl:pb-[104px]">
              <div className="flex-[1_1_480px] min-w-0">
                <p className="m-0 mb-4 @3xl:mb-5 text-[13px] @3xl:text-[14px] font-semibold tracking-[0.08em] uppercase text-[#7FAAFF]">Programa de Parceiros Uchôa</p>
                <h1 id="abertura-titulo" className="m-0 text-[clamp(40px,5.4cqi,72px)] leading-[1.03] tracking-[-0.035em] font-semibold">{c.abertura.titulo}</h1>
                {c.abertura.texto && <p className={`mt-5 @3xl:mt-6 max-w-[520px] text-[17px] @3xl:text-[19px] leading-[1.55] ${TEXTO_ESCURO_APOIO}`}>{c.abertura.texto}</p>}
                <div className="flex flex-col @lg:flex-row @lg:flex-wrap gap-2.5 @lg:gap-3 mt-7 @3xl:mt-9">
                  <button type="button" onClick={onParticipar} className={BTN_AZUL}>
                    {c.abertura.botao_participar} <ArrowRight size={18} aria-hidden />
                  </button>
                  {whats && (
                    <a href={whats} target="_blank" rel="noopener noreferrer" className={`${BTN_CONTORNO_ESCURO} no-underline`}>Ainda não tenho cadastro</a>
                  )}
                </div>
                {c.abertura.nota && <p className={`mt-4 @3xl:mt-[18px] text-[14px] leading-normal ${TEXTO_ESCURO_APOIO}`}>{c.abertura.nota}</p>}
              </div>

              {slides.length > 0 && (
                <div className="flex-[1_1_440px] min-w-0 relative">
                  <div className="relative h-[260px] @3xl:h-[540px] rounded-2xl @3xl:rounded-[20px] overflow-hidden bg-[#13213D]">
                    {slides.map((s, i) => (
                      <div key={s.id} className={`absolute inset-0 transition-opacity duration-700 ${i === slide ? 'opacity-100' : 'opacity-0'}`} aria-hidden={i !== slide}>
                        <img src={s.imagem!} alt="" className="h-full w-full object-cover" loading={i === 0 ? 'eager' : 'lazy'} />
                        {(s.titulo || (s.botao && s.link)) && (
                          <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2">
                            {s.titulo && <span className="h-8 inline-flex items-center px-3 rounded-full bg-[#0A1428]/75 backdrop-blur text-[13px] font-semibold text-white">{s.titulo}</span>}
                            {s.botao && s.link && (
                              <a href={s.link} target="_blank" rel="noopener noreferrer" tabIndex={i === slide ? 0 : -1}
                                className={`h-8 inline-flex items-center px-3 rounded-full bg-white text-[13px] font-semibold text-[#0B1220] no-underline ${FOCO}`}>{s.botao} →</a>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                    {slides.length > 1 && (
                      <div className="absolute top-4 right-4 flex gap-1.5" role="tablist" aria-label="Imagens">
                        {slides.map((s, i) => (
                          <button key={s.id} type="button" role="tab" aria-selected={i === slide} aria-label={`Imagem ${i + 1}${s.titulo ? `: ${s.titulo}` : ''}`}
                            onClick={() => setSlide(i)}
                            className={`h-1.5 rounded-full transition-all ${FOCO} ${i === slide ? 'w-5 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/80'}`} />
                        ))}
                      </div>
                    )}
                  </div>

                  {dados.etapas.length > 0 && (
                    <div className="hidden @3xl:block absolute -left-7 -bottom-7 w-[320px] bg-white text-[#0B1220] rounded-2xl p-[22px] shadow-[0_24px_60px_rgba(10,20,40,0.28)]">
                      <div className="flex justify-between items-baseline">
                        <p className="m-0 font-semibold text-[15px]">Seu extrato</p>
                        <p className="m-0 text-[12px] text-slate-600">exemplo</p>
                      </div>
                      <div className="mt-3.5 flex flex-col gap-2.5 text-[14px]">
                        {dados.etapas.map((e, i) => (
                          <div key={e.etapa} className="flex justify-between">
                            <span className="text-slate-600">{ETAPA[e.etapa]?.nome ?? e.etapa}</span>
                            <span className={`font-semibold tabular-nums ${i === dados.etapas.length - 1 ? 'text-blue-700' : ''}`}>+{num(e.pontos)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 pt-3.5 border-t border-slate-200 flex justify-between items-baseline">
                        <span className="text-[14px] font-semibold">Total</span>
                        <span className="text-[28px] font-bold tracking-[-0.02em] tabular-nums">{num(totalExtrato)} <span className="text-[14px] font-medium text-slate-600">pts</span></span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {secoes.map((s, i) => s.render(i % 2 === 1))}

      {/* CHAMADA FINAL e rodapé */}
      <section className={`${MARINHO} text-white ${vis('cadastro') ? 'pt-20 @3xl:pt-28' : 'pt-10'} ${previa ? 'pb-10' : 'pb-28 @3xl:pb-10'}`} aria-labelledby={vis('cadastro') ? 'cadastro-titulo' : undefined}>
        {vis('cadastro') && (
          <div className={`${WRAP} flex flex-wrap justify-between items-center gap-10`}>
            <div className="max-w-[620px]">
              <h2 id="cadastro-titulo" className="m-0 text-[clamp(34px,4.2cqi,56px)] leading-[1.05] tracking-[-0.035em] font-semibold">{c.cadastro.titulo}</h2>
              {c.cadastro.texto && <p className={`mt-[18px] text-[18px] ${TEXTO_ESCURO_APOIO}`}>{c.cadastro.texto}</p>}
            </div>
            <div className="flex flex-col @lg:flex-row @lg:flex-wrap gap-3 w-full @lg:w-auto">
              <button type="button" onClick={onParticipar} className={BTN_AZUL}>{c.cadastro.botao}</button>
              {whats && (
                <a href={whats} target="_blank" rel="noopener noreferrer" className={`${BTN_CONTORNO_ESCURO} no-underline`}>
                  <MessageCircle size={18} aria-hidden /> Falar no WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
        <div className={`${WRAP} ${vis('cadastro') ? 'mt-20 @3xl:mt-24' : ''}`}>
          <div className={`pt-7 border-t border-[#1E2C48] flex justify-between flex-wrap gap-4 text-[14px] ${TEXTO_ESCURO_APOIO}`}>
            <span>{LP_EMPRESA.nome}</span>
            <span>Já tem senha?{' '}
              <button type="button" onClick={onEntrar} className={`text-white underline underline-offset-2 rounded ${FOCO}`}>Entrar</button>
            </span>
          </div>
        </div>
      </section>

      {/* Celular: chamada fixa no rodapé da tela */}
      {!previa && (
        <div className="@3xl:hidden fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-200 shadow-[0_-8px_24px_rgba(10,20,40,0.08)]">
          <button type="button" onClick={onParticipar} className={`${BTN} w-full h-[52px] bg-blue-700 text-white`}>{c.abertura.botao_participar}</button>
        </div>
      )}
    </div>
  );
}
