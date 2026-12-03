import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Coins, Loader2, Medal } from 'lucide-react';
import { nomeProprio } from '../../lib/gamCorretor';
import { supabaseParceiros as sb } from '../../lib/supabaseParceiros';
import {
  APOIO, AZUL, BTN, BTN_CONTORNO, BTN_PRETO, CAIXA, CINZA, DISPLAY, ERRO, FOCO, LINHA, OK, PRETO, ROTULO, SELO, SUAVE, TEXTO,
} from './estiloLp';

// Campanhas na área do corretor (etapa 4b) e o pedido de revisão
// (contestação), usado também no extrato. Mesma linha visual da LP pública
// (estiloLp). Tudo vem de funções do banco que já filtram o público, a
// visibilidade e a autorização de nome (LGPD).

type Tipo = 'autonomos' | 'corretores' | 'imobiliarias';
interface Meta { etapa: string; quantidade: number; janela: string; bonus: number; feito: number | null }
interface CampanhaC {
  id: string; nome: string; descricao: string | null; capa_url: string | null; inicio: string; fim: string;
  fase: string; contestacao_ate: string | null; regulamento: string | null; aceito: boolean;
  /** false: campanha de outro público, mostrada só para consulta (mostrar_a_todos). */
  participa: boolean;
  /** Público da campanha (todas as classificações, mesmo as que este perfil não vê). */
  publico: Tipo[];
  classificacoes: Tipo[]; empreendimentos: string[] | null;
  pontos: { nome: string; visita: number; proposta: number; venda: number }[];
  metas: Meta[]; bonus_teto: number | null;
  /** Prêmio do catálogo (com foto) ou em pontos (sem foto). */
  premios: { tipo: Tipo; posicao: number; nome: string; foto_url: string | null; pontos?: number | null }[];
  minha_posicao: { tipo: Tipo; posicao: number; pontos: number } | null;
  posicao_imobiliaria: { posicao: number; pontos: number } | null;
  ganhadores: { tipo: Tipo; posicao: number; nome: string; premio: string; eu: boolean }[] | null;
}
interface Linha { posicao: number; nome: string; imobiliaria: string | null; pontos: number; eu: boolean }
interface Contestacao { id: string; campanha: string | null; mensagem: string; resposta: string | null; situacao: string; criado_em: string }

const TIPO: Record<Tipo, string> = { autonomos: 'Autônomos', corretores: 'Corretores de imobiliárias', imobiliarias: 'Imobiliárias' };
const PUBLICO: Record<Tipo, string> = { autonomos: 'corretores autônomos', corretores: 'corretores de imobiliárias', imobiliarias: 'imobiliárias' };
/** "corretores autônomos", "a e b", "a, b e c". */
const listaPublico = (ts: Tipo[]) => {
  const n = ts.map(t => PUBLICO[t]);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}` : n[0] ?? '';
};
const ETAPA: Record<string, [string, string]> = { visita: ['visita', 'visitas'], em_analise: ['proposta', 'propostas'], venda: ['venda', 'vendas'] };
const JANELA: Record<string, string> = { semana: 'na semana', mes: 'no mês', campanha: 'durante a campanha' };
const FASE: Record<string, string> = {
  agendada: 'Começa em breve', ativa: 'Em andamento', apuracao: 'Em apuração', contestacao: 'Resultado prévio',
  aguardando_publicacao: 'Resultado em revisão', encerrada: 'Encerrada',
};

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
const pts = (n: number) => Number(n).toLocaleString('pt-BR');
const TITULO_SECAO = `m-0 ${DISPLAY} font-normal text-[22px] @3xl:text-[26px] leading-tight ${TEXTO}`;
const LINHA_LISTA = `border-t ${LINHA} first:border-t-0`;

function Carregando() {
  return <div className="py-14 flex justify-center"><Loader2 size={22} className="text-[#0056B3] animate-spin" aria-label="Carregando" /></div>;
}

/** Selo de fase: preto quando em andamento, contorno nas demais. */
function SeloFase({ fase, extra }: { fase: string; extra?: string }) {
  const ativa = fase === 'ativa';
  return (
    <span className={`${SELO} ${ativa ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'border-[#0A0A0A] text-[#0A0A0A]'}`}>
      {FASE[fase] ?? fase}{extra ?? ''}
    </span>
  );
}

export default function CampanhasCorretor() {
  const [lista, setLista] = useState<CampanhaC[] | null>(null);
  const [erro, setErro] = useState('');
  const [sel, setSel] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const { data, error } = await sb.rpc('gam_minhas_campanhas');
    if (error) setErro(error.message); else { setErro(''); setLista((data ?? []) as CampanhaC[]); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro) return <p role="alert" className={ERRO}>{erro}</p>;
  if (!lista) return <Carregando />;

  const atual = lista.find(c => c.id === sel);
  if (atual) return <DetalheCampanha c={atual} onVoltar={() => setSel(null)} onMudou={carregar} />;

  if (lista.length === 0) {
    return (
      <div className={`${CAIXA} px-6 py-10`}>
        <span className={ROTULO}>Campanhas</span>
        <p className={`m-0 text-[15px] leading-relaxed ${APOIO}`}>Nenhuma campanha para o seu perfil no momento. Fique de olho: novas campanhas aparecem aqui.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {lista.map(c => (
        <article key={c.id} className={`flex flex-wrap ${CAIXA} overflow-hidden`}>
          {c.capa_url && (
            <img src={c.capa_url} alt="" loading="lazy" className="flex-[1_1_380px] min-w-0 w-full h-[220px] @3xl:h-auto @3xl:min-h-[280px] object-cover bg-[#E5E7EB]" />
          )}
          <div className="flex-[1_1_440px] min-w-0 p-6 @3xl:p-10 flex flex-col gap-4">
            <div className="flex flex-wrap gap-3 items-center">
              <SeloFase fase={c.fase} />
              <span className={`text-[12px] font-light ${APOIO}`}>{dataBr(c.inicio)} a {dataBr(c.fim)}</span>
            </div>
            <h3 className={`m-0 ${DISPLAY} font-normal text-[26px] @3xl:text-[34px] leading-tight ${TEXTO}`}>{c.nome}</h3>
            {c.descricao && <p className={`m-0 text-[14px] leading-relaxed ${APOIO}`}>{c.descricao}</p>}
            {c.participa === false && (
              <p className={`m-0 text-[13px] ${APOIO}`}>Campanha para {listaPublico(c.publico)}. Você acompanha, sem participar.</p>
            )}
            {c.minha_posicao && (
              <p className={`m-0 text-[14px] ${TEXTO}`}>
                Sua posição: <span className={`${DISPLAY} text-[22px] font-semibold tabular-nums`}>{c.minha_posicao.posicao}º</span>
                <span className={`ml-2 font-light tabular-nums ${APOIO}`}>{pts(c.minha_posicao.pontos)} pts</span>
              </p>
            )}
            <button type="button" onClick={() => { setSel(c.id); window.scrollTo({ top: 0 }); }} className={`${BTN_PRETO} self-start mt-2`}>
              Ver regras e ranking <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function DetalheCampanha({ c, onVoltar, onMudou }: { c: CampanhaC; onVoltar: () => void; onMudou: () => Promise<void> }) {
  const [tipo, setTipo] = useState<Tipo | null>(c.classificacoes[0] ?? null);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [aceitando, setAceitando] = useState(false);
  const [contestar, setContestar] = useState(false);

  useEffect(() => {
    if (!tipo || c.fase === 'agendada') { setLinhas([]); return; }
    setLinhas(null);
    sb.rpc('gam_campanha_classificacao', { p_campanha: c.id, p_tipo: tipo }).then(({ data, error }) => setLinhas(error ? [] : (data ?? []) as Linha[]));
  }, [c.id, c.fase, tipo]);

  async function aceitar() {
    setAceitando(true);
    await sb.rpc('gam_aceitar_regulamento', { p_campanha: c.id });
    await onMudou();
    setAceitando(false);
  }

  const premiosDe = (t: Tipo) => c.premios.filter(p => p.tipo === t);

  return (
    <div className="flex flex-col gap-6">
      <button type="button" onClick={onVoltar} className={`self-start inline-flex items-center gap-2 text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] transition-colors ${FOCO}`}>
        <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Campanhas
      </button>

      <section className={`flex flex-wrap ${CAIXA} overflow-hidden`}>
        {c.capa_url && <img src={c.capa_url} alt="" className="flex-[1_1_380px] min-w-0 w-full h-[220px] @3xl:h-auto @3xl:min-h-[300px] object-cover bg-[#E5E7EB]" />}
        <div className="flex-[1_1_440px] min-w-0 p-6 @3xl:p-10 flex flex-col gap-4">
          <div className="flex flex-wrap gap-3 items-center">
            <SeloFase fase={c.fase} extra={c.fase === 'contestacao' && c.contestacao_ate ? ` · revisão até ${dataBr(c.contestacao_ate)}` : ''} />
            <span className={`text-[12px] font-light ${APOIO}`}>{dataBr(c.inicio)} a {dataBr(c.fim)}</span>
          </div>
          <h2 className={`m-0 ${DISPLAY} font-normal text-[30px] @3xl:text-[42px] leading-tight ${TEXTO}`}>{c.nome}</h2>
          {c.descricao && <p className={`m-0 text-[15px] leading-relaxed ${APOIO}`}>{c.descricao}</p>}
        </div>
      </section>

      {c.participa === false ? (
        <section className={`${CAIXA} border-l-4 !border-l-[#0056B3] p-6 flex flex-col gap-2`}>
          <span className={ROTULO}>Só para consulta</span>
          <p className={`m-0 text-[15px] leading-relaxed ${TEXTO}`}>
            Esta campanha é para {listaPublico(c.publico)}. Você pode acompanhar as regras e a classificação, mas não participa dela.
          </p>
        </section>
      ) : !c.aceito && (
        <section className={`bg-white border-2 border-[#0056B3] p-6 flex flex-col gap-4`}>
          <div>
            <span className={ROTULO}>Antes de participar</span>
            <h3 className={TITULO_SECAO}>Regulamento</h3>
          </div>
          <div className={`max-h-56 overflow-auto text-[14px] leading-relaxed whitespace-pre-wrap ${APOIO}`}>{c.regulamento}</div>
          <button type="button" className={`${BTN} h-12 px-6 bg-[#0056B3] text-white hover:bg-[#004494] self-start`} onClick={aceitar} disabled={aceitando}>
            {aceitando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} Li e aceito o regulamento
          </button>
        </section>
      )}

      {(c.minha_posicao || c.posicao_imobiliaria) && (
        <section className="grid grid-cols-2 gap-4">
          {c.minha_posicao && (
            <div className={`${PRETO} text-white p-6`}>
              <p className="m-0 text-[12px] tracking-[0.2em] uppercase font-semibold text-white/60">Sua posição</p>
              <p className={`mt-5 m-0 ${DISPLAY} text-[44px] leading-none font-semibold tabular-nums`}>{c.minha_posicao.posicao}º</p>
              <p className="mt-2 m-0 text-[13px] font-light text-white/70 tabular-nums">{pts(c.minha_posicao.pontos)} pts</p>
            </div>
          )}
          {c.posicao_imobiliaria && (
            <div className={`${CAIXA} p-6`}>
              <p className={`m-0 text-[12px] tracking-[0.2em] uppercase font-semibold ${AZUL}`}>Sua imobiliária</p>
              <p className={`mt-5 m-0 ${DISPLAY} text-[44px] leading-none font-semibold tabular-nums ${TEXTO}`}>{c.posicao_imobiliaria.posicao}º</p>
              <p className={`mt-2 m-0 text-[13px] font-light tabular-nums ${APOIO}`}>{pts(c.posicao_imobiliaria.pontos)} pts</p>
            </div>
          )}
        </section>
      )}

      <section className={`${CAIXA} p-6 @3xl:p-8 flex flex-col gap-5`}>
        <div>
          <span className={ROTULO}>Regras</span>
          <h3 className={TITULO_SECAO}>Como pontuar</h3>
        </div>
        <p className={`m-0 text-[14px] leading-relaxed ${APOIO}`}>
          Visitas cadastradas, propostas em análise e vendas{c.empreendimentos ? ` em ${c.empreendimentos.join(', ')}` : ''} contam para esta campanha.
        </p>
        {(c.pontos ?? []).length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left border-collapse">
              <caption className="sr-only">Pontos por etapa em {c.nome}</caption>
              <thead>
                <tr className={`text-[11px] tracking-[0.15em] uppercase ${APOIO} border-b ${LINHA}`}>
                  <th scope="col" className="py-2.5 pr-4 font-semibold">Empreendimento</th>
                  <th scope="col" className="py-2.5 pr-4 font-semibold text-right">Visita</th>
                  <th scope="col" className="py-2.5 pr-4 font-semibold text-right">Proposta</th>
                  <th scope="col" className="py-2.5 font-semibold text-right">Venda</th>
                </tr>
              </thead>
              <tbody>
                {c.pontos.map(p => (
                  <tr key={p.nome} className={`border-b ${LINHA} last:border-0`}>
                    <th scope="row" className={`py-2.5 pr-4 font-medium ${TEXTO}`}>{p.nome}</th>
                    {[p.visita, p.proposta, p.venda].map((v, i) => (
                      <td key={i} className={`py-2.5 ${i < 2 ? 'pr-4' : ''} text-right tabular-nums font-semibold ${v > 0 ? AZUL : SUAVE}`}>{v > 0 ? `+${pts(v)}` : '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {c.metas.length > 0 && (
          <ul className={`m-0 p-0 list-none flex flex-col border-t ${LINHA}`}>
            {c.metas.map((m, i) => {
              const [um, varios] = ETAPA[m.etapa] ?? [m.etapa, m.etapa];
              return (
                <li key={i} className={`py-4 border-b ${LINHA} flex flex-col gap-2`}>
                  <span className={`text-[14px] ${TEXTO}`}>
                    {m.quantidade} {m.quantidade === 1 ? um : varios} {JANELA[m.janela]} dão <span className={`font-semibold ${AZUL}`}>+{pts(m.bonus)} pts</span>.
                  </span>
                  {m.feito != null && (
                    <span className="flex items-center gap-3">
                      <span className="h-1.5 flex-1 bg-[#E5E7EB] overflow-hidden">
                        <span className="block h-full bg-[#0056B3]" style={{ width: `${Math.min(100, (m.feito / m.quantidade) * 100)}%` }} />
                      </span>
                      <span className={`text-[12px] font-semibold tabular-nums ${APOIO}`}>{Math.min(m.feito, m.quantidade)}/{m.quantidade}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {c.bonus_teto && <p className={`m-0 text-[13px] font-light ${APOIO}`}>Bônus limitado a {pts(c.bonus_teto)} pts por corretor nesta campanha.</p>}
      </section>

      {c.classificacoes.some(t => premiosDe(t).length > 0) && (
        <section className={`${CAIXA} p-6 @3xl:p-8 flex flex-col gap-5`}>
          <div>
            <span className={ROTULO}>Premiação</span>
            <h3 className={TITULO_SECAO}>Prêmios</h3>
          </div>
          {c.classificacoes.filter(t => premiosDe(t).length).map(t => (
            <div key={t} className="flex flex-col">
              {c.classificacoes.length > 1 && <p className={`m-0 mb-2 text-[11px] tracking-[0.15em] uppercase font-semibold ${APOIO}`}>{TIPO[t]}</p>}
              {premiosDe(t).map(p => (
                <div key={p.posicao} className={`flex items-center gap-4 py-3 border-t ${LINHA}`}>
                  <span className={`w-10 ${DISPLAY} text-[22px] font-semibold tabular-nums ${TEXTO}`}>{p.posicao}º</span>
                  {p.foto_url
                    ? <img src={p.foto_url} alt="" className="size-14 object-cover bg-[#E5E7EB]" />
                    : <span className={`size-14 ${CINZA} border ${LINHA} inline-flex items-center justify-center ${AZUL}`} aria-hidden><Coins size={20} strokeWidth={1.5} /></span>}
                  <span className={`text-[15px] ${TEXTO}`}>{p.nome}</span>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {c.ganhadores && c.ganhadores.length > 0 && (
        <section className={`${CAIXA} p-6 @3xl:p-8 flex flex-col gap-4`}>
          <div>
            <span className={ROTULO}>Resultado</span>
            <h3 className={TITULO_SECAO}>Ganhadores</h3>
          </div>
          <div className="flex flex-col">
            {c.ganhadores.map(g => (
              <div key={`${g.tipo}-${g.posicao}`} className={`flex items-center gap-3 px-2 py-3 border-t ${LINHA} ${g.eu ? 'bg-[#0056B3]/[0.06]' : ''}`}>
                <Medal size={18} strokeWidth={1.5} className={g.posicao === 1 ? 'text-amber-500' : SUAVE} aria-hidden />
                <span className={`w-8 text-[14px] tabular-nums ${SUAVE}`}>{g.posicao}º</span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[15px] ${g.eu ? `font-semibold ${AZUL}` : TEXTO}`}>{g.nome}{g.eu ? ' (você)' : ''}</span>
                  <span className={`block text-[12px] font-light ${APOIO}`}>{g.premio}{c.classificacoes.length > 1 ? ` · ${TIPO[g.tipo]}` : ''}</span>
                </span>
              </div>
            ))}
          </div>
          {c.ganhadores.some(g => g.eu) && <p className={`m-0 text-[13px] ${AZUL}`}>Parabéns! Acompanhe a entrega em Loja → Meus resgates.</p>}
        </section>
      )}

      {c.classificacoes.length > 0 && c.fase !== 'agendada' && (
        <section className={`${CAIXA} flex flex-col`}>
          <header className={`flex flex-wrap items-end justify-between gap-4 px-6 py-5 border-b ${LINHA}`}>
            <div>
              <span className={ROTULO}>{c.fase === 'ativa' ? 'Parcial' : 'Final'}</span>
              <h3 className={TITULO_SECAO}>Classificação</h3>
            </div>
            {c.classificacoes.length > 1 && (
              <div role="radiogroup" aria-label="Classificação" className="flex flex-wrap gap-2">
                {c.classificacoes.map(t => (
                  <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => setTipo(t)}
                    className={`${BTN} h-9 px-4 border ${tipo === t ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'border-[#D1D5DB] text-[#0A0A0A] hover:border-[#0A0A0A]'}`}>
                    {TIPO[t]}
                  </button>
                ))}
              </div>
            )}
          </header>
          {linhas == null ? <Carregando /> : linhas.length === 0 ? (
            <p className={`m-0 px-6 py-8 text-[14px] ${APOIO}`}>Ninguém pontuou ainda.</p>
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col">
              {linhas.map(l => (
                <li key={l.posicao} className={`flex items-center gap-3 px-6 min-h-14 py-2.5 ${LINHA_LISTA} ${l.eu ? 'bg-[#0056B3]/[0.06]' : ''}`}>
                  <span className={`w-9 text-[14px] tabular-nums ${SUAVE}`}>{l.posicao}º</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[15px] ${l.eu ? `font-semibold ${AZUL}` : TEXTO}`}>{l.nome}{l.eu ? ' (você)' : ''}</span>
                    {l.imobiliaria && <span className={`block truncate text-[12px] font-light ${APOIO}`}>{nomeProprio(l.imobiliaria)}</span>}
                  </span>
                  <span className={`text-[15px] font-semibold tabular-nums ${TEXTO}`}>{pts(l.pontos)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {c.participa !== false && c.fase !== 'agendada' && c.fase !== 'encerrada' && (
        contestar ? (
          <PedirRevisao campanhaId={c.id} onFechar={() => setContestar(false)} />
        ) : (
          <button type="button" onClick={() => setContestar(true)}
            className={`self-start inline-flex items-center gap-2 pb-1 border-b border-[#0A0A0A] text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] hover:border-[#0056B3] transition-colors ${FOCO}`}>
            Algum ponto ficou de fora? Peça uma revisão
          </button>
        )
      )}
    </div>
  );
}

/** Formulário de pedido de revisão (contestação). */
export function PedirRevisao({ campanhaId, onFechar }: { campanhaId?: string; onFechar: () => void }) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    setEnviando(true);
    const { error } = await sb.rpc('gam_contestar', { p_mensagem: texto.trim(), p_campanha: campanhaId ?? null, p_lancamento: null });
    setEnviando(false);
    if (error) setMsg({ ok: false, texto: error.message });
    else { setMsg({ ok: true, texto: 'Pedido enviado. A Uchôa vai conferir e responder aqui na sua área.' }); setTexto(''); }
  }

  return (
    <form onSubmit={enviar} className={`${CAIXA} p-6 flex flex-col gap-4`}>
      <div>
        <span className={ROTULO}>Revisão</span>
        <h3 className={TITULO_SECAO}>Pedir revisão</h3>
        <p className={`mt-2 m-0 text-[14px] leading-relaxed ${APOIO}`}>Conte o que faltou: cliente, empreendimento e data da visita, proposta ou venda.</p>
      </div>
      <textarea
        aria-label="O que faltou"
        className={`min-h-[120px] bg-white border border-[#D1D5DB] px-4 py-3 text-[16px] ${TEXTO} outline-none focus:border-[#0056B3] transition-colors`}
        maxLength={2000} value={texto} onChange={e => setTexto(e.target.value)}
      />
      {msg && <p role="status" className={msg.ok ? OK : ERRO}>{msg.texto}</p>}
      <div className="flex gap-3">
        <button type="button" className={`${BTN_CONTORNO} flex-1`} onClick={onFechar}>Fechar</button>
        <button type="submit" className={`${BTN_PRETO} flex-1`} disabled={enviando || !texto.trim()}>
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Enviar
        </button>
      </div>
    </form>
  );
}

/** Pedidos de revisão do corretor, com a resposta da Uchôa. */
export function MinhasRevisoes() {
  const [lista, setLista] = useState<Contestacao[] | null>(null);
  useEffect(() => {
    sb.rpc('gam_minhas_contestacoes').then(({ data }) => setLista((data ?? []) as Contestacao[]));
  }, []);
  if (!lista || lista.length === 0) return null;
  return (
    <section className={`${CAIXA} flex flex-col`}>
      <header className={`px-6 py-5 border-b ${LINHA}`}>
        <span className={ROTULO}>Atendimento</span>
        <h3 className={TITULO_SECAO}>Meus pedidos de revisão</h3>
      </header>
      <ul className="m-0 p-0 list-none flex flex-col">
        {lista.map(k => (
          <li key={k.id} className={`px-6 py-4 flex flex-col gap-2 ${LINHA_LISTA}`}>
            <span className={`text-[11px] tracking-[0.15em] uppercase font-semibold ${APOIO}`}>
              {dataBr(k.criado_em)}{k.campanha ? ` · ${k.campanha}` : ''} · {({ aberta: 'Aguardando resposta', aprovada: 'Aprovado', reprovada: 'Reprovado' } as Record<string, string>)[k.situacao] ?? 'Respondido'}
            </span>
            <span className={`text-[14px] leading-relaxed whitespace-pre-wrap ${TEXTO}`}>{k.mensagem}</span>
            {k.resposta && <span className={`text-[14px] leading-relaxed whitespace-pre-wrap border-l-2 border-[#0056B3] pl-4 ${APOIO}`}>{k.resposta}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
