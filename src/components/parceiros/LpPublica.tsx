import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BedDouble, ChevronDown, ChevronLeft, ChevronRight, Coins, MapPin, Maximize, MessageCircle } from 'lucide-react';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import { linkWhatsapp, mesclarLp, slideNoAr, type LpDados } from '../../lib/gamLp';
import {
  APOIO, BTN, BTN_AZUL, BTN_CONTORNO, BTN_CONTORNO_CLARO, BTN_PRETO, DISPLAY, FOCO, FONTE, H2, LINHA, LINK_SUBLINHADO,
  PRETO, ROTULO, SECAO, TEXTO, WRAP,
} from './estiloLp';

// Página pública do Programa de Parceiros (etapa 5), na linha visual do site
// institucional da Uchôa: preto #0A0A0A, cinza-claro #F5F5F5, azul #0056B3 de
// destaque, cantos retos, títulos em Outfit e texto em Inter, rótulos curtos em
// maiúsculas espaçadas e abertura com foto em tela cheia. Diferente do Orbit de
// propósito; o login e a área do corretor seguem a mesma linha.
// O conteúdo vem do banco (gam_lp_publica); no Orbit, a mesma página serve de
// prévia, por isso tudo responde ao tamanho do contêiner (@container, cqi) e
// não ao da janela. Os tokens visuais ficam em estiloLp, compartilhados com o
// login e a área do corretor.

const ETAPA: Record<string, { nome: string; apoio: string }> = {
  visita: { nome: 'Visita cadastrada', apoio: 'pontos por visita registrada' },
  em_analise: { nome: 'Proposta em análise', apoio: 'pontos por proposta enviada' },
  venda: { nome: 'Venda', apoio: 'pontos por venda concluída' },
};

// Metas e prêmios das campanhas, no mesmo texto da área do corretor.
const ETAPA_QTD: Record<string, [string, string]> = { visita: ['visita', 'visitas'], em_analise: ['proposta', 'propostas'], venda: ['venda', 'vendas'] };
const JANELA: Record<string, string> = { semana: 'na semana', mes: 'no mês', campanha: 'durante a campanha' };
const PUBLICO: Record<string, string> = { autonomos: 'Autônomos', corretores: 'Corretores de imobiliárias', imobiliarias: 'Imobiliárias' };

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

type CampanhaLp = LpDados['campanhas'][number];

/** Campanhas em cartões lado a lado, com abas Ativas / Em breve, andamento e prêmios recolhidos. */
function CampanhasLp({ campanhas, hoje, onEntrar }: { campanhas: CampanhaLp[]; hoje: string; onEntrar: () => void }) {
  const { ativas, breve } = useMemo(() => {
    const ord = [...campanhas].sort((a, b) => a.fim.localeCompare(b.fim));
    return { ativas: ord.filter(k => hoje >= k.inicio.slice(0, 10)), breve: ord.filter(k => hoje < k.inicio.slice(0, 10)) };
  }, [campanhas, hoje]);
  const [aba, setAba] = useState<'ativas' | 'breve'>(ativas.length ? 'ativas' : 'breve');
  const lista = aba === 'ativas' ? ativas : breve;
  const abas = [{ k: 'ativas' as const, rotulo: `Ativas (${ativas.length})` }, { k: 'breve' as const, rotulo: `Em breve (${breve.length})` }];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Cabecalho id="campanhas-titulo" rotulo="No ar" titulo="Campanhas" />
        <div role="tablist" aria-label="Filtrar campanhas" className={`flex border ${LINHA}`}>
          {abas.map(a => (
            <button key={a.k} type="button" role="tab" aria-selected={aba === a.k} onClick={() => setAba(a.k)}
              className={`px-4 py-2.5 text-[12px] uppercase tracking-[0.15em] transition-colors ${FOCO} ${aba === a.k ? 'bg-[#0A0A0A] text-white' : `bg-white ${APOIO} hover:bg-[#F5F5F5]`}`}>
              {a.rotulo}
            </button>
          ))}
        </div>
      </div>

      {lista.length === 0 ? (
        <p className={`mt-10 text-[14px] ${APOIO}`}>{aba === 'ativas' ? 'Nenhuma campanha ativa no momento.' : 'Nenhuma campanha agendada.'}</p>
      ) : (
        <div className="mt-10 grid grid-cols-1 @3xl:grid-cols-2 gap-6">
          {lista.map(k => {
            const ativa = hoje >= k.inicio.slice(0, 10);
            const restam = Math.max(0, diasEntre(hoje, k.fim));
            const total = Math.max(1, diasEntre(k.inicio, k.fim));
            const progresso = Math.min(100, Math.max(0, (diasEntre(k.inicio, hoje) / total) * 100));
            const urgente = ativa && restam <= 7;
            const faltam = diasEntre(hoje, k.inicio);
            const selo = !ativa
              ? `Começa em ${faltam} ${faltam === 1 ? 'dia' : 'dias'}`
              : restam <= 1 ? 'Último dia' : urgente ? `Últimos ${restam} dias` : `Termina em ${restam} dias`;
            const metas = k.metas ?? [];
            const premios = k.premios ?? [];
            const publicos = [...new Set(premios.map(p => p.tipo))];
            return (
              <article key={k.id} className={`flex flex-col overflow-hidden bg-white border ${LINHA} transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(0,0,0,0.08)]`}>
                <div className="relative aspect-[16/9] overflow-hidden bg-[#F4F4F4]">
                  {k.capa_url && <img src={k.capa_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                  <span className={`absolute left-4 top-4 inline-flex items-center gap-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] ${ativa ? 'bg-[#0A0A0A] text-white' : 'bg-white text-[#0A0A0A] border border-[#0A0A0A]'}`}>
                    {urgente && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}{selo}
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-5 p-6 @3xl:px-8 @3xl:py-7">
                  <div>
                    <p className={`m-0 text-[12px] font-light ${APOIO}`}>{dataBr(k.inicio)} – {dataBr(k.fim)}</p>
                    {ativa && (
                      <div className="mt-2 h-1 bg-[#E5E7EB]" role="progressbar" aria-label="Andamento da campanha" aria-valuenow={Math.round(progresso)} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full" style={{ width: `${progresso}%`, background: urgente ? '#F59E0B' : '#0056B3' }} />
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className={`m-0 mb-2 ${DISPLAY} font-normal text-[26px] leading-tight text-balance ${TEXTO}`}>{k.nome}</h3>
                    {k.descricao && <p className={`m-0 line-clamp-3 text-[14px] leading-relaxed ${APOIO}`}>{k.descricao}</p>}
                  </div>

                  {(k.pontos ?? []).length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13px] text-left border-collapse tabular-nums">
                        <caption className="sr-only">Pontos por etapa em {k.nome}</caption>
                        <thead>
                          <tr className={`text-[11px] tracking-[0.15em] uppercase ${APOIO}`}>
                            <th scope="col" className="pb-2 pr-4 font-medium">Empreendimento</th>
                            <th scope="col" className="pb-2 pr-4 font-medium text-right">Visita</th>
                            <th scope="col" className="pb-2 pr-4 font-medium text-right">Proposta</th>
                            <th scope="col" className="pb-2 font-medium text-right">Venda</th>
                          </tr>
                        </thead>
                        <tbody>
                          {k.pontos!.map(p => (
                            <tr key={p.empreendimento} className={`border-t ${LINHA}`}>
                              <th scope="row" className={`py-2.5 pr-4 font-normal ${TEXTO}`}>{p.empreendimento}</th>
                              {[p.visita, p.proposta, p.venda].map((v, i) => (
                                <td key={i} className={`py-2.5 ${i < 2 ? 'pr-4' : ''} text-right font-semibold ${v > 0 ? 'text-[#0056B3]' : 'text-[#9CA3AF]'}`}>{v > 0 ? `+${num(v)}` : '—'}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="mt-auto flex flex-col gap-4">
                    {(metas.length > 0 || premios.length > 0) && (
                      <details className={`group border-t ${LINHA} pt-4`}>
                        <summary className={`flex cursor-pointer list-none items-center justify-between text-[12px] font-semibold uppercase tracking-[0.2em] [&::-webkit-details-marker]:hidden ${TEXTO}`}>
                          Prêmios e bônus
                          <span className="text-xl leading-none transition-transform duration-200 group-open:rotate-45" aria-hidden>+</span>
                        </summary>
                        <div className="mt-4 flex flex-col gap-5">
                          {premios.length > 0 && (
                            <div>
                              <p className="m-0 mb-3 text-[12px] tracking-[0.2em] uppercase font-semibold text-[#0056B3]">Prêmios do ranking</p>
                              <div className="grid grid-cols-1 @xl:grid-cols-2 gap-6">
                                {publicos.map(t => (
                                  <div key={t} className="flex flex-col">
                                    {publicos.length > 1 && <p className={`m-0 mb-1 text-[11px] tracking-[0.15em] uppercase ${APOIO}`}>{PUBLICO[t] ?? t}</p>}
                                    {premios.filter(p => p.tipo === t).map(p => (
                                      <div key={p.posicao} className={`flex items-center gap-3 py-2.5 border-t ${LINHA} text-[14px] ${TEXTO}`}>
                                        <span className={`w-7 shrink-0 ${DISPLAY} text-[18px] font-semibold tabular-nums`}>{p.posicao}º</span>
                                        {p.foto_url
                                          ? <img src={p.foto_url} alt="" loading="lazy" className="size-10 shrink-0 object-cover bg-[#E5E7EB]" />
                                          : <span className={`size-10 shrink-0 bg-[#F5F5F5] border ${LINHA} inline-flex items-center justify-center text-[#0056B3]`} aria-hidden><Coins size={16} strokeWidth={1.5} /></span>}
                                        <span>{p.nome ?? `${num(p.pontos ?? 0)} pontos`}</span>
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {metas.length > 0 && (
                            <div className="bg-[#F5F5F5] p-4">
                              <p className="m-0 mb-2 text-[12px] tracking-[0.2em] uppercase font-semibold text-[#0056B3]">Bônus por meta</p>
                              <ul className="m-0 p-0 list-none">
                                {metas.map((m, i) => {
                                  const [um, varios] = ETAPA_QTD[m.etapa] ?? [m.etapa, m.etapa];
                                  return (
                                    <li key={i} className={`flex justify-between gap-4 py-2.5 text-[14px] ${TEXTO} ${i ? `border-t ${LINHA}` : ''}`}>
                                      <span>{m.quantidade} {m.quantidade === 1 ? um : varios} {JANELA[m.janela] ?? ''}</span>
                                      <span className="shrink-0 font-semibold tabular-nums text-[#0056B3]">+{num(m.bonus)} pts</span>
                                    </li>
                                  );
                                })}
                              </ul>
                              {k.bonus_teto != null && <p className={`m-0 mt-2 text-[12px] ${APOIO}`}>Bônus limitado a {num(k.bonus_teto)} pts por participante nesta campanha.</p>}
                            </div>
                          )}
                        </div>
                      </details>
                    )}
                    <button type="button" onClick={onEntrar} className={`${ativa ? BTN_PRETO : BTN_CONTORNO} self-start`}>
                      {ativa ? 'Ver regras e ranking' : 'Entrar para acompanhar'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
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
                    {/* A foto preenche o quadro, como na loja do painel. */}
                    <div className="relative aspect-square overflow-hidden bg-[#E5E7EB]">
                      <img src={p.foto_url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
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
            <div className={WRAP}><CampanhasLp campanhas={dados.campanhas} hoje={hoje} onEntrar={onEntrar} /></div>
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
    <div className={`@container bg-white ${TEXTO} ${FONTE} ${previa ? '' : 'min-h-dvh'}`}>
      {/* ABERTURA: foto em tela cheia (o cabeçalho fica sempre; o restante segue a visibilidade do bloco) */}
      <section className={`relative ${PRETO} text-white overflow-hidden`} aria-labelledby={vis('abertura') ? 'abertura-titulo' : undefined}>
        {comFoto && (
          <div className="absolute inset-0" aria-hidden>
            {slides.map((s, i) => (
              <img key={s.id} src={s.imagem!} alt="" loading={i === 0 ? 'eager' : 'lazy'}
                className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${i === slide ? 'opacity-100' : 'opacity-0'}`} />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/50" />
            {/* Legibilidade: escurece mais à esquerda, onde fica o texto. */}
            <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(90deg,rgba(0,0,0,.75)_0%,rgba(0,0,0,.45)_45%,rgba(0,0,0,.15)_75%,rgba(0,0,0,.35)_100%)]" />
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
              <div className="@4xl:grid @4xl:grid-cols-2 items-center gap-[64px]">
                <div className="min-w-0 max-w-[760px]">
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

                {/* Área do corretor no celular, inclinado, com brilho azul atrás, sombra de
                    contato embaixo e dois balões de vidro por cima. */}
                <div className="hidden @4xl:block relative w-[250px] justify-self-center -rotate-3">
                  <div aria-hidden className="absolute inset-y-[10%] -inset-x-[20%] bg-[radial-gradient(closest-side,rgba(11,92,214,.45),transparent)] blur-[30px] z-0" />
                  <div aria-hidden className="absolute left-[12%] right-[12%] bottom-[6px] h-[28px]bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,.55),transparent_70%)] blur-[6px] z-0" />
                  <img src="/parceiros/celular-loja.png" width={603} height={1378}
                    alt="Área do corretor no celular: pontos para trocar e loja de prêmios"
                    className="relative z-10 block w-full h-auto select-none drop-shadow-[0_30px_40px_rgba(0,0,0,.45)]" />
                  {[
                    { pos: 'top-[22%] -left-[150px]', rotulo: 'Pontos', texto: 'Acompanhe em tempo real' },
                    { pos: 'bottom-[16%] -right-[70px]', rotulo: 'Prêmios', texto: 'Troque direto no app' },
                  ].map(b => (
                    <div key={b.rotulo} aria-hidden
                      className={`absolute ${b.pos} z-20 rotate-3 whitespace-nowrap rounded-[16px] border border-white/35 bg-gradient-to-br from-white/20 to-white/5 backdrop-blur-[18px] backdrop-saturate-[1.8] px-[16px] py-[12px] text-white text-[12px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,.55),0_10px_30px_rgba(0,0,0,.35)]`}>
                      <span className="block text-[10px] tracking-[0.18em] uppercase font-semibold text-white/75">{b.rotulo}</span>
                      {b.texto}
                    </div>
                  ))}
                </div>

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
