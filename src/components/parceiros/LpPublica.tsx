import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BedDouble, ChevronDown, ChevronLeft, ChevronRight, MapPin, Maximize, MessageCircle } from 'lucide-react';
import '@fontsource-variable/outfit';
import '@fontsource-variable/inter';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import { linkWhatsapp, mesclarLp, slideNoAr, type LpDados } from '../../lib/gamLp';

// Página pública do Programa de Parceiros (etapa 5), na linha visual do site
// institucional da Uchôa: preto #0A0A0A, cinza-claro #F5F5F5, azul #0056B3 de
// destaque, cantos retos, títulos em Outfit e texto em Inter, rótulos curtos em
// maiúsculas espaçadas e abertura com foto em tela cheia. Diferente do Orbit de
// propósito: é a vitrine para quem não tem login.
// O conteúdo vem do banco (gam_lp_publica); no Orbit, a mesma página serve de
// prévia, por isso tudo responde ao tamanho do contêiner (@container, cqi) e
// não ao da janela.

const PRETO = 'bg-[#0A0A0A]';
const TEXTO = 'text-[#0A0A0A]';
const APOIO = 'text-[#4B5563]';
const LINHA = 'border-[#E5E7EB]';
const DISPLAY = "font-['Outfit_Variable',ui-sans-serif,sans-serif]";
const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0056B3] focus-visible:ring-offset-2';
const BTN = `inline-flex items-center justify-center gap-2.5 text-[12px] tracking-[0.2em] uppercase font-medium transition-colors duration-300 no-underline ${FOCO}`;
const BTN_AZUL = `${BTN} h-14 px-8 bg-[#0056B3] text-white hover:bg-[#004494]`;
const BTN_CONTORNO_CLARO = `${BTN} h-14 px-8 border border-white/50 text-white hover:bg-white hover:text-[#0A0A0A]`;
const BTN_PRETO = `${BTN} h-12 px-6 bg-[#0A0A0A] text-white hover:bg-[#0A0A0A]/80`;
const BTN_CONTORNO = `${BTN} h-12 px-6 border border-[#0A0A0A] text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white`;
const LINK_SUBLINHADO = `inline-flex items-center gap-2 pb-1 border-b border-[#0A0A0A] text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] hover:border-[#0056B3] transition-colors ${FOCO}`;
const ROTULO = 'block m-0 mb-1 text-[12px] tracking-[0.2em] uppercase font-semibold text-[#0056B3]';
const H2 = `m-0 text-balance ${DISPLAY} font-normal text-[36px] @3xl:text-[48px] leading-[1.15] ${TEXTO}`;
const WRAP = 'max-w-[1400px] mx-auto px-6 @3xl:px-12';
const SECAO = 'py-14 @3xl:py-20 scroll-mt-4';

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

/** Rótulo azul em maiúsculas + título em Outfit, como nas seções do site. */
function Cabecalho({ id, rotulo, titulo, className = '' }: { id: string; rotulo: string; titulo: string; className?: string }) {
  return (
    <div className={className}>
      <span className={ROTULO}>{rotulo}</span>
      <h2 id={id} className={H2}>{titulo}</h2>
    </div>
  );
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
  const atual = slides[slide];
  const passar = (d: number) => setSlide(i => (i + d + slides.length) % slides.length);

  const nav = [
    vis('campanhas') && dados.etapas.length > 0 && { id: 'como', label: 'Como pontuar' },
    vis('campanhas') && dados.premios.length > 0 && { id: 'premios', label: 'Prêmios' },
    vis('campanhas') && dados.campanhas.length > 0 && { id: 'campanhas', label: 'Campanhas' },
    vis('cadastro') && (faq.length > 0 || c.cadastro.regulamento) && { id: 'duvidas', label: 'Dúvidas' },
  ].filter(Boolean) as { id: string; label: string }[];

  // Cada bloco vira uma ou mais seções; o fundo alterna branco e cinza-claro na
  // ordem em que aparecem, para continuar certo quando a ordem muda no Orbit.
  type Secao = { key: string; render: (cinza: boolean) => React.ReactNode };
  const fundo = (cinza: boolean) => (cinza ? 'bg-[#F5F5F5]' : 'bg-white');
  const secoesDo: Record<string, Secao[]> = {
    abertura: [],
    vantagens: vantagens.length === 0 ? [] : [{
      key: 'vantagens',
      render: cinza => (
        <section key="vantagens" id="vantagens" aria-labelledby="vantagens-titulo" className={`${SECAO} ${fundo(cinza)}`}>
          <div className={`${WRAP} flex flex-wrap gap-10 @3xl:gap-16 items-center`}>
            {fotoVantagens && (
              <img src={fotoVantagens} alt="" loading="lazy"
                className="flex-[1_1_460px] min-w-0 w-full h-[320px] @3xl:h-[560px] object-cover bg-[#E5E7EB]" />
            )}
            <div className="flex-[1_1_440px] min-w-0">
              <Cabecalho id="vantagens-titulo" rotulo="Vantagens" titulo={c.vantagens.titulo} />
              {c.vantagens.texto && <p className={`mt-5 max-w-md text-[14px] leading-relaxed ${APOIO}`}>{c.vantagens.texto}</p>}
              <ol className={`mt-10 p-0 list-none flex flex-col border-b ${LINHA}`}>
                {vantagens.map((v, i) => (
                  <li key={v.id} className={`flex gap-6 py-6 border-t ${LINHA}`}>
                    <span className="text-[12px] tracking-[0.2em] font-semibold tabular-nums text-[#0056B3] pt-1.5">{String(i + 1).padStart(2, '0')}</span>
                    <div>
                      <p className={`m-0 ${DISPLAY} text-[22px] ${TEXTO}`}>{v.titulo}</p>
                      {v.texto && <p className={`mt-1.5 text-[14px] leading-relaxed ${APOIO}`}>{v.texto}</p>}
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
        <section key="produtos" id="produtos" aria-labelledby="produtos-titulo" className={`${SECAO} ${fundo(cinza)}`}>
          <div className={`${WRAP} grid grid-cols-1 @5xl:grid-cols-12 gap-12 @5xl:gap-16`}>
            <div className="@5xl:col-span-4 flex flex-col justify-center">
              <Cabecalho id="produtos-titulo" rotulo="Empreendimentos" titulo={c.produtos.titulo} />
              {c.produtos.texto && <p className={`mt-5 text-[14px] font-light leading-relaxed ${APOIO}`}>{c.produtos.texto}</p>}
            </div>
            <div className="@5xl:col-span-8 grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-6">
              {produtos.map(p => {
                const corpo = (
                  <>
                    <div className="relative overflow-hidden h-[400px] mb-5 bg-[#E5E7EB]">
                      {p.foto && <img src={p.foto} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                      {p.situacao?.trim() && (
                        <span className="absolute top-4 left-4 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] border border-white text-white transition-colors duration-300 group-hover:bg-[#0A0A0A] group-hover:border-[#0A0A0A]">{p.situacao}</span>
                      )}
                      <div className="absolute bottom-4 inset-x-4">
                        <h3 className={`m-0 ${DISPLAY} font-normal text-[24px] text-white`}>{p.nome}</h3>
                        {p.bairro?.trim() && (
                          <p className="m-0 mt-1 flex items-center gap-1 text-[12px] font-light text-white/80">
                            <MapPin size={12} aria-hidden /> {p.bairro}
                          </p>
                        )}
                      </div>
                    </div>
                    {(p.quartos?.trim() || p.area?.trim()) && (
                      <div className={`mb-3 px-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] font-light ${APOIO}`}>
                        {p.quartos?.trim() && <span className="inline-flex items-center gap-1.5"><BedDouble size={14} className="opacity-70" aria-hidden />{p.quartos}</span>}
                        {p.area?.trim() && <span className="inline-flex items-center gap-1.5"><Maximize size={14} className="opacity-70" aria-hidden />{p.area}</span>}
                      </div>
                    )}
                    {p.resumo && <p className={`m-0 mb-3 px-1 text-[13px] font-light leading-relaxed ${APOIO}`}>{p.resumo}</p>}
                    {p.link && (
                      <span className={`mt-auto px-1 inline-flex items-center gap-1.5 text-[12px] font-medium ${TEXTO} group-hover:text-[#4B5563] transition-colors`}>
                        {p.botao || 'Ver detalhes'} <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
                      </span>
                    )}
                  </>
                );
                return p.link ? (
                  <a key={p.id} href={p.link} target="_blank" rel="noopener noreferrer" className={`group flex flex-col no-underline ${FOCO}`}>{corpo}</a>
                ) : <div key={p.id} className="group flex flex-col">{corpo}</div>;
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
          <section key="como" id="como" aria-labelledby="como-titulo" className={`${SECAO} ${fundo(cinza)}`}>
            <div className={WRAP}>
              <div className="flex flex-wrap justify-between items-end gap-6">
                <Cabecalho id="como-titulo" rotulo="Como pontuar" titulo={c.campanhas.titulo} className="max-w-[640px]" />
                {c.campanhas.texto && <p className={`m-0 max-w-md text-[14px] leading-relaxed ${APOIO}`}>{c.campanhas.texto}</p>}
              </div>
              <div className={`mt-12 grid grid-cols-1 @3xl:grid-cols-3 border ${LINHA}`}>
                {dados.etapas.map((e, i) => {
                  const ultima = i === dados.etapas.length - 1;
                  const info = ETAPA[e.etapa] ?? { nome: e.etapa, apoio: 'pontos' };
                  return (
                    <div key={e.etapa} className={`p-8 @3xl:p-10 ${i > 0 ? `border-t @3xl:border-t-0 @3xl:border-l ${LINHA}` : ''} ${ultima ? `${PRETO} text-white` : `bg-white ${TEXTO}`}`}>
                      <p className={`m-0 text-[12px] tracking-[0.2em] uppercase font-semibold ${ultima ? 'text-white/60' : 'text-[#0056B3]'}`}>{String(i + 1).padStart(2, '0')} · {info.nome}</p>
                      {/* Sem ponto padrão: o maior ponto da etapa entre as campanhas no ar. */}
                      <p className={`mt-8 ${DISPLAY} text-[clamp(52px,5.4cqi,72px)] leading-none font-semibold tabular-nums`}>
                        <span className="text-[16px] font-light align-middle mr-2">até</span>+{num(e.pontos)}
                      </p>
                      <p className={`mt-3 text-[13px] font-light ${ultima ? 'text-white/70' : APOIO}`}>{info.apoio}</p>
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
          <section key="premios" id="premios" aria-labelledby="premios-titulo" className={`${SECAO} ${fundo(cinza)}`}>
            <div className={WRAP}>
              <div className="flex flex-wrap justify-between items-end gap-6">
                <Cabecalho id="premios-titulo" rotulo="Prêmios" titulo={c.campanhas.titulo_premios} />
                <button type="button" onClick={onEntrar} className={LINK_SUBLINHADO}>Ver loja completa</button>
              </div>
              <div className="mt-12 grid grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 gap-4 @3xl:gap-6">
                {dados.premios.map(p => (
                  <div key={p.id} className={`bg-white border ${LINHA} flex flex-col group`}>
                    {/* Foto inteira, sem corte: se a proporção não for quadrada,
                        a sobra é preenchida pela própria foto desfocada. */}
                    <div className="relative aspect-square overflow-hidden bg-[#E5E7EB]">
                      <img src={p.foto_url} alt="" aria-hidden loading="lazy" className="absolute inset-0 h-full w-full object-cover scale-125 blur-2xl opacity-80" />
                      <img src={p.foto_url} alt="" loading="lazy" className="relative h-full w-full object-contain transition-transform duration-700 group-hover:scale-105" />
                    </div>
                    <div className="px-4 pt-4 pb-5 @3xl:px-6 @3xl:pt-5 @3xl:pb-6">
                      <p className={`m-0 ${DISPLAY} text-[17px] @3xl:text-[20px] ${TEXTO}`}>{p.nome}</p>
                      <p className="mt-2 text-[12px] tracking-[0.15em] uppercase font-semibold tabular-nums text-[#0056B3]">{num(p.pontos)} pontos</p>
                      {p.valor_estimado != null && <p className={`mt-1 text-[12px] font-light ${APOIO}`}>Valor estimado: {reais(Number(p.valor_estimado))}</p>}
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
          <section key="campanhas" id="campanhas" aria-labelledby="campanhas-titulo" className={`${SECAO} ${fundo(cinza)}`}>
            <div className={WRAP}>
              <Cabecalho id="campanhas-titulo" rotulo="No ar" titulo="Campanhas" />
              <div className="mt-12 flex flex-col gap-6">
                {dados.campanhas.map(k => {
                  const ativa = hoje >= k.inicio.slice(0, 10);
                  const selo = ativa ? `Em andamento · termina ${emDias(diasEntre(hoje, k.fim))}` : `Começa ${emDias(diasEntre(hoje, k.inicio))}`;
                  return (
                    <article key={k.id} className={`flex flex-wrap bg-white border ${LINHA} overflow-hidden`}>
                      {k.capa_url && (
                        <img src={k.capa_url} alt="" loading="lazy" className="flex-[1_1_380px] min-w-0 w-full h-[220px] @3xl:h-auto @3xl:min-h-[300px] object-cover bg-[#E5E7EB]" />
                      )}
                      <div className="flex-[1_1_440px] min-w-0 p-6 @3xl:p-10 flex flex-col gap-4">
                        <div className="flex flex-wrap gap-3 items-center">
                          <span className={`inline-flex items-center px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] border ${ativa ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'border-[#0A0A0A] text-[#0A0A0A]'}`}>{selo}</span>
                          <span className={`text-[12px] font-light ${APOIO}`}>{dataBr(k.inicio)} a {dataBr(k.fim)}</span>
                        </div>
                        <h3 className={`m-0 ${DISPLAY} font-normal text-[26px] @3xl:text-[34px] leading-tight ${TEXTO}`}>{k.nome}</h3>
                        {k.descricao && <p className={`m-0 text-[14px] leading-relaxed ${APOIO}`}>{k.descricao}</p>}
                        {(k.pontos ?? []).length > 0 && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-[13px] text-left border-collapse">
                              <caption className="sr-only">Pontos por etapa em {k.nome}</caption>
                              <thead>
                                <tr className={`text-[11px] tracking-[0.15em] uppercase ${APOIO} border-b ${LINHA}`}>
                                  <th scope="col" className="py-2.5 pr-4 font-semibold">Empreendimento</th>
                                  <th scope="col" className="py-2.5 pr-4 font-semibold text-right">Visita</th>
                                  <th scope="col" className="py-2.5 pr-4 font-semibold text-right">Proposta</th>
                                  <th scope="col" className="py-2.5 font-semibold text-right">Venda</th>
                                </tr>
                              </thead>
                              <tbody>
                                {k.pontos!.map(p => (
                                  <tr key={p.empreendimento} className={`border-b ${LINHA} last:border-0`}>
                                    <th scope="row" className={`py-2.5 pr-4 font-medium ${TEXTO}`}>{p.empreendimento}</th>
                                    {[p.visita, p.proposta, p.venda].map((v, i) => (
                                      <td key={i} className={`py-2.5 ${i < 2 ? 'pr-4' : ''} text-right tabular-nums font-semibold ${v > 0 ? 'text-[#0056B3]' : 'text-[#9CA3AF]'}`}>{v > 0 ? `+${num(v)}` : '—'}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        <button type="button" onClick={onEntrar} className={`${ativa ? BTN_PRETO : BTN_CONTORNO} self-start mt-2`}>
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
        <section key="duvidas" id="duvidas" aria-labelledby="duvidas-titulo" className={`${SECAO} ${fundo(cinza)}`}>
          <div className={`${WRAP} flex flex-wrap gap-8 @3xl:gap-16`}>
            <Cabecalho id="duvidas-titulo" rotulo="Atendimento" titulo="Dúvidas" className="flex-[1_1_300px]" />
            <div className={`flex-[2_1_560px] min-w-0 border-b ${LINHA}`}>
              {[...faq.map(f => ({ id: f.id, p: f.pergunta, r: f.resposta })),
                ...(c.cadastro.regulamento ? [{ id: 'regulamento', p: 'Regulamento do programa', r: c.cadastro.regulamento }] : [])]
                .map((f, i) => (
                  <details key={f.id} open={i === 0} className={`group border-t ${LINHA} py-6`}>
                    <summary className={`flex justify-between items-center gap-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden ${DISPLAY} text-[18px] @3xl:text-[22px] ${TEXTO} ${FOCO}`}>
                      {f.p}
                      <ChevronDown size={20} strokeWidth={1.5} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <p className={`mt-3 text-[14px] leading-relaxed ${APOIO} whitespace-pre-wrap`}>{f.r}</p>
                  </details>
                ))}
            </div>
          </div>
        </section>
      ),
    }],
  };

  const secoes = c.blocos.filter(b => b.visivel).flatMap(b => secoesDo[b.id] ?? []);
  const comFoto = vis('abertura') && slides.length > 0;

  return (
    <div className={`@container bg-white ${TEXTO} font-['Inter_Variable',ui-sans-serif,sans-serif] antialiased ${previa ? '' : 'min-h-dvh'}`}>
      {/* ABERTURA: foto em tela cheia (o cabeçalho fica sempre; o restante segue a visibilidade do bloco) */}
      <section className={`relative ${PRETO} text-white overflow-hidden`} aria-labelledby={vis('abertura') ? 'abertura-titulo' : undefined}>
        {comFoto && (
          <div className="absolute inset-0" aria-hidden>
            {slides.map((s, i) => (
              <img key={s.id} src={s.imagem!} alt="" loading={i === 0 ? 'eager' : 'lazy'}
                className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${i === slide ? 'opacity-100' : 'opacity-0'}`} />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/50" />
          </div>
        )}

        <div className={`relative z-10 ${WRAP} flex flex-col ${vis('abertura') ? (previa ? 'min-h-[680px] @3xl:min-h-[760px]' : 'min-h-[100svh]') : ''}`}>
          <header className="flex items-center justify-between gap-6 h-[76px] @3xl:h-[92px] border-b border-white/10">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-10 @3xl:h-12 w-auto shrink-0 brightness-0 invert" />
            <div className="flex items-center gap-10">
              {nav.length > 0 && (
                <nav aria-label="Seções" className="hidden @4xl:flex gap-8 text-[12px] tracking-[0.2em] uppercase font-medium">
                  {nav.map(n => (
                    <a key={n.id} href={`#${n.id}`} onClick={e => irPara(e, n.id)} className={`text-white hover:text-white/70 transition-colors no-underline ${FOCO}`}>{n.label}</a>
                  ))}
                </nav>
              )}
              <button type="button" onClick={onEntrar} className={`${BTN} h-11 px-5 border border-white/50 text-white hover:bg-white hover:text-[#0A0A0A]`}>
                {c.abertura.botao_entrar || 'Entrar'}
              </button>
            </div>
          </header>

          {vis('abertura') && (
            <div className="flex-1 flex flex-col justify-end pt-16 pb-10 @3xl:pb-14">
              <div className="flex flex-wrap items-end justify-between gap-10">
                <div className="flex-[1_1_520px] min-w-0 max-w-[760px]">
                  <p className="m-0 mb-4 text-[12px] tracking-[0.3em] uppercase text-white/80">Programa de Parceiros Uchôa</p>
                  <h1 id="abertura-titulo" className={`m-0 text-balance ${DISPLAY} font-normal text-[clamp(36px,4.6cqi,72px)] leading-[1.06]`}>{c.abertura.titulo}</h1>
                  {c.abertura.texto && <p className="mt-5 @3xl:mt-6 max-w-[560px] text-[17px] @3xl:text-[21px] font-light leading-[1.5] text-white/90">{c.abertura.texto}</p>}
                  <div className="flex flex-col @lg:flex-row @lg:flex-wrap gap-3 mt-8 @3xl:mt-10">
                    <button type="button" onClick={onParticipar} className={BTN_AZUL}>
                      {c.abertura.botao_participar} <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
                    </button>
                    {whats && (
                      <a href={whats} target="_blank" rel="noopener noreferrer" className={BTN_CONTORNO_CLARO}>Ainda não tenho cadastro</a>
                    )}
                  </div>
                  {c.abertura.nota && <p className="mt-4 text-[13px] font-light leading-normal text-white/70">{c.abertura.nota}</p>}
                </div>

                {dados.etapas.length > 0 && (
                  <div className={`hidden @4xl:block w-[320px] shrink-0 bg-white ${TEXTO} p-6 shadow-xl`}>
                    <div className="flex justify-between items-baseline">
                      <p className="m-0 text-[12px] tracking-[0.2em] uppercase font-semibold text-[#0056B3]">Seu extrato</p>
                      <p className={`m-0 text-[12px] font-light ${APOIO}`}>exemplo</p>
                    </div>
                    <div className="mt-4 flex flex-col gap-2.5 text-[13px]">
                      {dados.etapas.map((e, i) => (
                        <div key={e.etapa} className="flex justify-between">
                          <span className={`font-light ${APOIO}`}>{ETAPA[e.etapa]?.nome ?? e.etapa}</span>
                          <span className={`font-semibold tabular-nums ${i === dados.etapas.length - 1 ? 'text-[#0056B3]' : ''}`}>+{num(e.pontos)}</span>
                        </div>
                      ))}
                    </div>
                    <div className={`mt-4 pt-4 border-t ${LINHA} flex justify-between items-baseline`}>
                      <span className="text-[12px] tracking-[0.2em] uppercase font-semibold">Total</span>
                      <span className={`${DISPLAY} text-[32px] font-semibold tabular-nums`}>{num(totalExtrato)} <span className={`text-[13px] font-light ${APOIO}`}>pts</span></span>
                    </div>
                  </div>
                )}
              </div>

              {comFoto && (atual?.titulo || (atual?.botao && atual?.link) || slides.length > 1) && (
                <div className="mt-10 @3xl:mt-14 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
                    {atual?.titulo && <span className="text-[12px] tracking-[0.3em] uppercase text-white/80">{atual.titulo}</span>}
                    {atual?.botao && atual?.link && (
                      <a href={atual.link} target="_blank" rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1.5 pb-0.5 border-b border-white/50 text-[12px] tracking-[0.2em] uppercase font-medium text-white hover:border-white no-underline ${FOCO}`}>
                        {atual.botao} <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
                      </a>
                    )}
                  </div>
                  {slides.length > 1 && (
                    <div className="flex items-center gap-5">
                      <div className="hidden @lg:flex items-center gap-3" role="tablist" aria-label="Imagens">
                        {slides.map((s, i) => (
                          <button key={s.id} type="button" role="tab" aria-selected={i === slide} aria-label={`Imagem ${i + 1}${s.titulo ? `: ${s.titulo}` : ''}`}
                            onClick={() => setSlide(i)}
                            className={`h-[2px] transition-all ${FOCO} ${i === slide ? 'w-12 bg-white' : 'w-8 bg-white/40 hover:bg-white/70'}`} />
                        ))}
                      </div>
                      <div className="flex gap-3">
                        <button type="button" onClick={() => passar(-1)} aria-label="Imagem anterior"
                          className={`size-12 @3xl:size-14 border border-white/30 flex items-center justify-center text-white hover:bg-white hover:text-[#0A0A0A] transition-colors ${FOCO}`}>
                          <ChevronLeft size={22} strokeWidth={1} aria-hidden />
                        </button>
                        <button type="button" onClick={() => passar(1)} aria-label="Próxima imagem"
                          className={`size-12 @3xl:size-14 border border-white/30 flex items-center justify-center text-white hover:bg-white hover:text-[#0A0A0A] transition-colors ${FOCO}`}>
                          <ChevronRight size={22} strokeWidth={1} aria-hidden />
                        </button>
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
      <section className={`${PRETO} text-white ${vis('cadastro') ? 'pt-16 @3xl:pt-24' : 'pt-12'} ${previa ? 'pb-12' : 'pb-28 @3xl:pb-12'}`} aria-labelledby={vis('cadastro') ? 'cadastro-titulo' : undefined}>
        {vis('cadastro') && (
          <div className={`${WRAP} flex flex-wrap justify-between items-end gap-10`}>
            <div className="max-w-[680px]">
              <span className="block mb-1 text-[12px] tracking-[0.2em] uppercase font-semibold text-white/60">Participe</span>
              <h2 id="cadastro-titulo" className={`m-0 text-balance ${DISPLAY} font-normal text-[clamp(36px,4.4cqi,60px)] leading-[1.08]`}>{c.cadastro.titulo}</h2>
              {c.cadastro.texto && <p className="mt-5 text-[16px] font-light text-white/70">{c.cadastro.texto}</p>}
            </div>
            <div className="flex flex-col @lg:flex-row @lg:flex-wrap gap-3 w-full @lg:w-auto">
              <button type="button" onClick={onParticipar} className={BTN_AZUL}>{c.cadastro.botao}</button>
              {whats && (
                <a href={whats} target="_blank" rel="noopener noreferrer" className={BTN_CONTORNO_CLARO}>
                  <MessageCircle size={16} strokeWidth={1.5} aria-hidden /> Falar no WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
        <div className={`${WRAP} ${vis('cadastro') ? 'mt-16 @3xl:mt-24' : ''}`}>
          <div className="pt-8 border-t border-white/10 flex justify-between items-center flex-wrap gap-6">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 w-auto brightness-0 invert opacity-80" />
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-[12px] font-light text-white/40">
              <span>© {new Date().getFullYear()} {LP_EMPRESA.nome}</span>
              <span>Já tem senha?{' '}
                <button type="button" onClick={onEntrar} className={`text-white/80 hover:text-white underline underline-offset-2 ${FOCO}`}>Entrar</button>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Celular: chamada fixa no rodapé da tela */}
      {!previa && (
        <div className={`@3xl:hidden fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-white border-t ${LINHA}`}>
          <button type="button" onClick={onParticipar} className={`${BTN_AZUL} w-full h-[52px]`}>{c.abertura.botao_participar}</button>
        </div>
      )}
    </div>
  );
}
