import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Coins, Loader2, Medal } from 'lucide-react';
import { nomeProprio } from '../../lib/gamCorretor';
import { supabaseParceiros as sb } from '../../lib/supabaseParceiros';
import { BOTAO, BOTAO_PRIMARIO, CARD, Lista } from '../gamificacao/ui';

// Campanhas na área do corretor (etapa 4b) e o pedido de revisão
// (contestação), usado também no extrato. Tudo vem de funções do banco que já
// filtram o público, a visibilidade e a autorização de nome (LGPD).

type Tipo = 'autonomos' | 'corretores' | 'imobiliarias';
interface Meta { etapa: string; quantidade: number; janela: string; bonus: number; feito: number | null }
interface CampanhaC {
  id: string; nome: string; descricao: string | null; capa_url: string | null; inicio: string; fim: string;
  fase: string; contestacao_ate: string | null; regulamento: string | null; aceito: boolean;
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
const ETAPA: Record<string, [string, string]> = { visita: ['visita', 'visitas'], em_analise: ['proposta', 'propostas'], venda: ['venda', 'vendas'] };
const JANELA: Record<string, string> = { semana: 'na semana', mes: 'no mês', campanha: 'durante a campanha' };
const FASE: Record<string, string> = {
  agendada: 'Começa em breve', ativa: 'Em andamento', apuracao: 'Em apuração', contestacao: 'Resultado prévio',
  aguardando_publicacao: 'Resultado em revisão', encerrada: 'Encerrada',
};

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
const pts = (n: number) => Number(n).toLocaleString('pt-BR');
const cartao = CARD;
const botaoPrimario = `${BOTAO_PRIMARIO} h-10`;

function Carregando() {
  return <div className="py-10 flex justify-center"><Loader2 size={24} className="text-blue-500 animate-spin" aria-label="Carregando" /></div>;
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

  if (erro) return <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-body text-red-300">{erro}</p>;
  if (!lista) return <Carregando />;

  const atual = lista.find(c => c.id === sel);
  if (atual) return <DetalheCampanha c={atual} onVoltar={() => setSel(null)} onMudou={carregar} />;

  if (lista.length === 0) {
    return <p className={`${cartao} px-4 py-4 text-body text-zinc-400`}>Nenhuma campanha para o seu perfil no momento. Fique de olho: novas campanhas aparecem aqui.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {lista.map(c => (
        <button key={c.id} type="button" onClick={() => { setSel(c.id); window.scrollTo({ top: 0 }); }} className={`${cartao} overflow-hidden text-left hover:border-zinc-700`}>
          {c.capa_url && <img src={c.capa_url} alt="" className="aspect-[16/7] w-full object-cover" loading="lazy" />}
          <div className="p-4 flex flex-col gap-1">
            <span className="text-caption text-blue-300">{FASE[c.fase] ?? c.fase} · até {dataBr(c.fim)}</span>
            <span className="text-heading font-semibold text-zinc-100">{c.nome}</span>
            {c.descricao && <span className="text-body text-zinc-400">{c.descricao}</span>}
            {c.minha_posicao && <span className="text-body text-zinc-200 pt-1">Sua posição: <b className="tabular-nums">{c.minha_posicao.posicao}º</b> · {pts(c.minha_posicao.pontos)} pts</span>}
          </div>
        </button>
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
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVoltar} className="self-start -ml-1 inline-flex items-center gap-1.5 text-body text-zinc-400 hover:text-zinc-200">
        <ArrowLeft size={16} aria-hidden /> Campanhas
      </button>

      <section className={`${cartao} overflow-hidden`}>
        {c.capa_url && <img src={c.capa_url} alt="" className="aspect-[16/7] w-full object-cover" />}
        <div className="p-4 flex flex-col gap-1">
          <span className="text-caption text-blue-300">{FASE[c.fase] ?? c.fase}{c.fase === 'contestacao' && c.contestacao_ate ? ` · revisão até ${dataBr(c.contestacao_ate)}` : ''}</span>
          <h2 className="text-title font-semibold text-zinc-100">{c.nome}</h2>
          <p className="text-body text-zinc-400">{dataBr(c.inicio)} a {dataBr(c.fim)}</p>
          {c.descricao && <p className="text-body text-zinc-300 pt-1">{c.descricao}</p>}
        </div>
      </section>

      {!c.aceito && (
        <section className="rounded-2xl border border-blue-500/30 bg-[#121214] p-4 flex flex-col gap-3">
          <h3 className="text-heading font-semibold text-zinc-100">Regulamento</h3>
          <div className="max-h-56 overflow-auto text-body text-zinc-300 whitespace-pre-wrap">{c.regulamento}</div>
          <button type="button" className={botaoPrimario} onClick={aceitar} disabled={aceitando}>
            {aceitando ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Li e aceito o regulamento
          </button>
        </section>
      )}

      {(c.minha_posicao || c.posicao_imobiliaria) && (
        <section className="grid grid-cols-2 gap-3">
          {c.minha_posicao && (
            <div className={`${cartao} p-4`}>
              <p className="text-caption text-zinc-500">Sua posição</p>
              <p className="text-title font-semibold text-zinc-100 tabular-nums">{c.minha_posicao.posicao}º</p>
              <p className="text-caption text-zinc-500 tabular-nums">{pts(c.minha_posicao.pontos)} pts</p>
            </div>
          )}
          {c.posicao_imobiliaria && (
            <div className={`${cartao} p-4`}>
              <p className="text-caption text-zinc-500">Sua imobiliária</p>
              <p className="text-title font-semibold text-zinc-100 tabular-nums">{c.posicao_imobiliaria.posicao}º</p>
              <p className="text-caption text-zinc-500 tabular-nums">{pts(c.posicao_imobiliaria.pontos)} pts</p>
            </div>
          )}
        </section>
      )}

      <section className={`${cartao} p-4 flex flex-col gap-3`}>
        <h3 className="text-heading font-semibold text-zinc-100">Como pontuar</h3>
        <ul className="flex flex-col gap-2 text-body text-zinc-300">
          <li>Visitas cadastradas, propostas em análise e vendas{c.empreendimentos ? ` em ${c.empreendimentos.join(', ')}` : ''} contam para esta campanha.</li>
          {(c.pontos ?? []).map(p => {
            const partes = ([['visita', p.visita], ['proposta', p.proposta], ['venda', p.venda]] as const)
              .filter(([, v]) => v > 0).map(([et, v]) => `${et} ${pts(v)} pts`);
            return partes.length ? <li key={p.nome}>Em <b className="text-zinc-100">{p.nome}</b>: {partes.join(', ')}.</li> : null;
          })}
          {c.metas.map((m, i) => {
            const [um, varios] = ETAPA[m.etapa] ?? [m.etapa, m.etapa];
            return (
              <li key={i} className="flex flex-col gap-1">
                <span>{m.quantidade} {m.quantidade === 1 ? um : varios} {JANELA[m.janela]} dão <b className="text-zinc-100">+{pts(m.bonus)} pts</b>.</span>
                {m.feito != null && (
                  <span className="flex items-center gap-2">
                    <span className="h-2 flex-1 rounded-full bg-zinc-800 overflow-hidden">
                      <span className="block h-full bg-blue-500" style={{ width: `${Math.min(100, (m.feito / m.quantidade) * 100)}%` }} />
                    </span>
                    <span className="text-caption text-zinc-400 tabular-nums">{Math.min(m.feito, m.quantidade)}/{m.quantidade}</span>
                  </span>
                )}
              </li>
            );
          })}
          {c.bonus_teto && <li className="text-zinc-400">Bônus limitado a {pts(c.bonus_teto)} pts por corretor nesta campanha.</li>}
        </ul>
      </section>

      {c.classificacoes.some(t => premiosDe(t).length > 0) && (
        <section className={`${cartao} p-4 flex flex-col gap-3`}>
          <h3 className="text-heading font-semibold text-zinc-100">Prêmios</h3>
          {c.classificacoes.filter(t => premiosDe(t).length).map(t => (
            <div key={t} className="flex flex-col gap-2">
              {c.classificacoes.length > 1 && <p className="text-caption text-zinc-500">{TIPO[t]}</p>}
              {premiosDe(t).map(p => (
                <div key={p.posicao} className="flex items-center gap-3">
                  {p.foto_url
                    ? <img src={p.foto_url} alt="" className="h-12 w-12 rounded-lg object-cover bg-zinc-900" />
                    : <span className="h-12 w-12 rounded-lg bg-zinc-900 border border-zinc-800 inline-flex items-center justify-center text-blue-300" aria-hidden><Coins size={18} /></span>}
                  <span className="text-body text-zinc-400 tabular-nums w-8">{p.posicao}º</span>
                  <span className="text-body text-zinc-100">{p.nome}</span>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {c.ganhadores && c.ganhadores.length > 0 && (
        <section className={`${cartao} p-4 flex flex-col gap-2`}>
          <h3 className="text-heading font-semibold text-zinc-100">Ganhadores</h3>
          {c.ganhadores.map(g => (
            <div key={`${g.tipo}-${g.posicao}`} className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${g.eu ? 'bg-blue-500/10' : ''}`}>
              <Medal size={18} className={g.posicao === 1 ? 'text-amber-400' : 'text-zinc-500'} />
              <span className="text-body text-zinc-400 tabular-nums w-8">{g.posicao}º</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body text-zinc-100">{g.nome}{g.eu ? ' (você)' : ''}</span>
                <span className="block text-caption text-zinc-500">{g.premio}{c.classificacoes.length > 1 ? ` · ${TIPO[g.tipo]}` : ''}</span>
              </span>
            </div>
          ))}
          {c.ganhadores.some(g => g.eu) && <p className="text-caption text-zinc-400">Parabéns! Acompanhe a entrega em Loja → Meus resgates.</p>}
        </section>
      )}

      {c.classificacoes.length > 0 && c.fase !== 'agendada' && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-heading font-semibold text-zinc-100">Classificação{c.fase === 'ativa' ? ' parcial' : ''}</h3>
            {c.classificacoes.length > 1 && (
              <Lista<Tipo> className="min-w-[180px]" valor={tipo ?? ''} onChange={setTipo} ariaLabel="Classificação"
                opcoes={c.classificacoes.map(t => ({ value: t, label: TIPO[t] }))} />
            )}
          </div>
          {linhas == null ? <Carregando /> : linhas.length === 0 ? (
            <p className={`${cartao} px-4 py-4 text-body text-zinc-400`}>Ninguém pontuou ainda.</p>
          ) : (
            <ul className={`${cartao} divide-y divide-zinc-900`}>
              {linhas.map(l => (
                <li key={l.posicao} className={`flex items-center gap-3 px-4 py-3 ${l.eu ? 'bg-blue-500/10' : ''}`}>
                  <span className="w-8 text-body text-zinc-500 tabular-nums">{l.posicao}º</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-body ${l.eu ? 'text-blue-200 font-medium' : 'text-zinc-100'}`}>{l.nome}{l.eu ? ' (você)' : ''}</span>
                    {l.imobiliaria && <span className="block truncate text-caption text-zinc-500">{nomeProprio(l.imobiliaria)}</span>}
                  </span>
                  <span className="text-body text-zinc-100 tabular-nums">{pts(l.pontos)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {c.fase !== 'agendada' && c.fase !== 'encerrada' && (
        contestar ? (
          <PedirRevisao campanhaId={c.id} onFechar={() => setContestar(false)} />
        ) : (
          <button type="button" onClick={() => setContestar(true)} className="self-start text-body text-blue-400 hover:text-blue-300">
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
    <form onSubmit={enviar} className={`${cartao} p-4 flex flex-col gap-3`}>
      <h3 className="text-heading font-semibold text-zinc-100">Pedir revisão</h3>
      <p className="text-body text-zinc-400">Conte o que faltou: cliente, empreendimento e data da visita, proposta ou venda.</p>
      <textarea
        className="min-h-[110px] rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 py-2 text-[16px] text-zinc-100 outline-none focus:border-zinc-600"
        maxLength={2000} value={texto} onChange={e => setTexto(e.target.value)}
      />
      {msg && <p role="status" className={`text-body ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</p>}
      <div className="flex gap-2">
        <button type="button" className={`${BOTAO} flex-1 h-10`} onClick={onFechar}>Fechar</button>
        <button type="submit" className={`${botaoPrimario} flex-1`} disabled={enviando || !texto.trim()}>
          {enviando && <Loader2 size={18} className="animate-spin" />} Enviar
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
    <section className="flex flex-col gap-2">
      <h3 className="text-heading font-semibold text-zinc-100">Meus pedidos de revisão</h3>
      <ul className={`${cartao} divide-y divide-zinc-900`}>
        {lista.map(k => (
          <li key={k.id} className="px-4 py-3 flex flex-col gap-1">
            <span className="text-caption text-zinc-500">{dataBr(k.criado_em)}{k.campanha ? ` · ${k.campanha}` : ''} · {({ aberta: 'Aguardando resposta', aprovada: 'Aprovado', reprovada: 'Reprovado' } as Record<string, string>)[k.situacao] ?? 'Respondido'}</span>
            <span className="text-body text-zinc-300 whitespace-pre-wrap">{k.mensagem}</span>
            {k.resposta && <span className="text-body text-zinc-100 border-l-2 border-blue-500/60 pl-3 whitespace-pre-wrap">{k.resposta}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
