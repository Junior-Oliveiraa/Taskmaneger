import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, CalendarClock, Camera, Check, Gift, Loader2, LogOut, ReceiptText, Trophy, Users, Wallet, X } from 'lucide-react';
import { nomeProprio } from '../../lib/gamCorretor';
import { supabaseParceiros as sb } from '../../lib/supabaseParceiros';
import { reduzirImagem } from '../../lib/imagem';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import type { LpConteudo } from '../../lib/gamLp';
import CampanhasCorretor, { MinhasRevisoes, PedirRevisao } from './CampanhasCorretor';
import ControleSegmentado from '../ControleSegmentado';
import { BOTAO, BOTAO_PRIMARIO, CARD, FOCO, Indicador, Vazio } from '../gamificacao/ui';

// Área do corretor no Programa de Parceiros. Mesma estrutura visual do Orbit
// (Início, Minhas tarefas, Caixa de entrada): saudação, indicadores, cards com
// cabeçalho e linhas, abas com sublinhado. Tudo vem de funções do banco que já
// aplicam as regras (o corretor só vê o que é dele e o que a visibilidade
// libera; nunca vê valores em reais).

export interface ParticipanteArea {
  nome: string;
  papel: 'corretor' | 'gerente' | 'dono';
  imobiliaria: string | null;
}

type Aba = 'inicio' | 'campanhas' | 'rankings' | 'loja' | 'extrato' | 'equipe';

interface Saldo { periodo_id: string; nome: string; inicio: string; fim_acumulo: string; prazo: string; troca: number }
interface MeuRanking { id: string; nome: string; tipo: string; inicio: string; fim: string; nivel: string; posicao: number | null; pontos: number }
interface LinhaRanking { posicao: number; nome: string; imobiliaria: string | null; pontos: number; vendas: number; propostas: number; eu: boolean; foto: string | null }
interface Premio { id: string; nome: string; descricao: string | null; foto_url: string; pontos: number; estoque: number | null }
interface Resgate { id: string; premio_nome: string; foto_url: string; pontos: number; situacao: string; motivo_recusa: string | null; pedido_em: string }
interface Lancamento {
  id: number; ocorrido_em: string; origem: string; etapa: string | null; pontos_ranking: number; pontos_troca: number;
  descricao: string | null; empreendimento: string | null; cliente: string | null;
}
interface MembroEquipe { nome: string; papel: string; ativou: boolean; pontos: number; visitas: number; propostas: number; vendas: number }
interface Perfil { id: string; foto_path: string | null; autoriza_nome_ranking: boolean; autoriza_foto_ranking: boolean }

const PAPEL: Record<ParticipanteArea['papel'], string> = { corretor: 'Corretor', gerente: 'Gerente', dono: 'Dono da imobiliária' };
const TIPO_RANKING: Record<string, string> = { autonomos: 'Autônomos', corretores: 'Corretores de imobiliárias', imobiliarias: 'Imobiliárias' };
const ETAPA: Record<string, string> = { visita: 'Visita cadastrada', em_analise: 'Proposta em análise', venda: 'Venda' };
const ORIGEM: Record<string, string> = {
  bonus: 'Bônus', ajuste: 'Ajuste da Uchôa', resgate: 'Resgate', devolucao_resgate: 'Resgate devolvido', expiracao: 'Pontos expirados',
};
const SITUACAO: Record<string, { texto: string; cls: string }> = {
  pedido: { texto: 'Pedido recebido', cls: 'text-amber-400' },
  aprovado: { texto: 'Aprovado, em separação', cls: 'text-blue-300' },
  entregue: { texto: 'Entregue', cls: 'text-emerald-400' },
  confirmado: { texto: 'Recebido', cls: 'text-emerald-400' },
  recusado: { texto: 'Recusado, pontos devolvidos', cls: 'text-zinc-400' },
};

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
const pts = (n: number) => Number(n).toLocaleString('pt-BR');
const sinal = (n: number) => (n > 0 ? `+${pts(n)}` : pts(n));
function diasAte(d: string) {
  const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
  return Math.round((new Date(`${d}T12:00:00`).getTime() - hoje.getTime()) / 86400000);
}

function useCarga<T>(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const recarregar = useCallback(async () => {
    const { data, error } = await fn();
    if (error) setErro(error.message); else { setErro(''); setDados((data ?? []) as T); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { recarregar(); }, [recarregar]);
  return { dados, erro, recarregar };
}

/** Links temporários das fotos (bucket privado gam-fotos). */
export function useFotos(caminhos: (string | null | undefined)[]) {
  const chave = [...new Set(caminhos.filter(Boolean) as string[])].sort().join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!chave) return;
    sb.storage.from('gam-fotos').createSignedUrls(chave.split('|'), 3600).then(({ data }) => {
      const m: Record<string, string> = {};
      (data ?? []).forEach(d => { if (d.path && d.signedUrl) m[d.path] = d.signedUrl; });
      setUrls(m);
    });
  }, [chave]);
  return urls;
}

function Carregando() {
  return <div className="py-10 flex justify-center"><Loader2 size={20} className="text-zinc-400 animate-spin" aria-label="Carregando" /></div>;
}
function Falha({ texto }: { texto: string }) {
  return <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-body text-red-300">{texto}</p>;
}

/** Card com cabeçalho (título à esquerda, ação à direita), como Minhas tarefas. */
export function Quadro({ titulo, acao, children }: { titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className={`flex flex-col ${CARD}`}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900 flex-wrap">
        <h2 className="text-heading font-semibold text-zinc-100">{titulo}</h2>
        {acao}
      </header>
      {children}
    </section>
  );
}

export function Avatar({ nome, url, destaque, tamanho = 'size-8' }: { nome: string; url?: string | null; destaque?: boolean; tamanho?: string }) {
  const ini = nome.replace(/\./g, '').trim().split(/\s+/).filter(Boolean);
  const txt = ini.length > 1 ? ini[0][0] + ini[ini.length - 1][0] : (ini[0]?.[0] ?? '?');
  if (url) return <img src={url} alt="" className={`${tamanho} shrink-0 rounded-full object-cover bg-[#1f1f23]`} />;
  return (
    <span className={`${tamanho} shrink-0 rounded-full inline-flex items-center justify-center text-[10px] font-semibold uppercase ${destaque ? 'bg-blue-600 text-white' : 'bg-[#1f1f23] border border-white/10 text-zinc-300'}`}>
      {txt}
    </span>
  );
}

export default function AreaCorretor({ participante, conteudo, onSair }: { participante: ParticipanteArea; conteudo: LpConteudo; onSair: () => void }) {
  const [aba, setAba] = useState<Aba>('inicio');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [perfilAberto, setPerfilAberto] = useState(false);
  const lider = participante.imobiliaria != null && (participante.papel === 'gerente' || participante.papel === 'dono');
  const primeiroNome = participante.nome.trim().split(/\s+/)[0];
  const fotos = useFotos([perfil?.foto_path]);

  const carregarPerfil = useCallback(async () => {
    const { data } = await sb.from('gam_participantes').select('id, foto_path, autoriza_nome_ranking, autoriza_foto_ranking').maybeSingle();
    if (data) setPerfil(data as Perfil);
  }, []);
  useEffect(() => { carregarPerfil(); }, [carregarPerfil]);

  const abas: { id: Aba; label: string }[] = [
    { id: 'inicio', label: 'Início' },
    { id: 'campanhas', label: 'Campanhas' },
    { id: 'rankings', label: 'Rankings' },
    { id: 'loja', label: 'Loja' },
    { id: 'extrato', label: 'Extrato' },
    ...(lider ? [{ id: 'equipe' as Aba, label: 'Minha equipe' }] : []),
  ];
  const dataExtenso = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="min-h-dvh bg-[#08080a] text-zinc-200 flex flex-col">
      <div className="sticky top-0 z-30 bg-[#08080a]/95 backdrop-blur border-b border-zinc-900">
        <div className="max-w-5xl mx-auto px-5 h-14 flex items-center justify-between gap-3">
          <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-8 w-auto" />
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPerfilAberto(true)} className={`rounded-full ${FOCO}`} aria-label="Meu perfil e foto" title="Meu perfil">
              <Avatar nome={participante.nome} url={perfil?.foto_path ? fotos[perfil.foto_path] : null} destaque />
            </button>
            <button type="button" onClick={onSair} className={`size-8 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`} aria-label="Sair" title="Sair">
              <LogOut size={16} aria-hidden />
            </button>
          </div>
        </div>
        {/* Abas com sublinhado contínuo, como no Orbit. */}
        <div role="tablist" aria-label="Área do corretor" className="max-w-5xl mx-auto px-5 flex items-center gap-5 overflow-x-auto no-scrollbar">
          {abas.map(a => (
            <button key={a.id} type="button" role="tab" aria-selected={aba === a.id}
              onClick={() => { setAba(a.id); window.scrollTo({ top: 0 }); }}
              className={`pb-2.5 pt-1 text-body font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${FOCO} ${aba === a.id ? 'text-zinc-100 border-blue-500' : 'text-zinc-500 border-transparent hover:text-zinc-300'}`}>
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <main className="flex-1 w-full max-w-5xl mx-auto px-5 py-6 flex flex-col gap-5">
        <header className="min-w-0">
          <p className="text-caption text-zinc-400">{dataExtenso.charAt(0).toUpperCase() + dataExtenso.slice(1)}</p>
          <h1 className="mt-0.5 text-title font-semibold text-zinc-100 truncate">Olá, {primeiroNome}</h1>
          <p className="text-body text-zinc-400">{PAPEL[participante.papel]} · {participante.imobiliaria ?? 'Autônomo'}</p>
        </header>

        {aba === 'inicio' && <Inicio irPara={setAba} conteudo={conteudo} />}
        {aba === 'campanhas' && <CampanhasCorretor />}
        {aba === 'rankings' && <Rankings texto={conteudo.area.texto_rankings} />}
        {aba === 'loja' && <Loja texto={conteudo.area.texto_loja} />}
        {aba === 'extrato' && <Extrato />}
        {aba === 'equipe' && lider && <Equipe />}
      </main>

      {perfilAberto && perfil && (
        <PerfilModal nome={participante.nome} perfil={perfil} fotoUrl={perfil.foto_path ? fotos[perfil.foto_path] ?? null : null}
          onFechar={() => setPerfilAberto(false)} onSalvo={carregarPerfil} />
      )}
    </div>
  );
}

// ── Início ───────────────────────────────────────────────────────────────────

function Inicio({ irPara, conteudo }: { irPara: (a: Aba) => void; conteudo: LpConteudo }) {
  const saldos = useCarga<Saldo[]>(() => sb.rpc('gam_meus_saldos'));
  const rankings = useCarga<MeuRanking[]>(() => sb.rpc('gam_meus_rankings'));
  const premios = useCarga<Premio[]>(() => sb.rpc('gam_loja'));
  const resgates = useCarga<Resgate[]>(() => sb.rpc('gam_meus_resgates'));

  const erro = saldos.erro || rankings.erro || premios.erro || resgates.erro;
  if (erro) return <Falha texto={erro} />;
  if (!saldos.dados || !rankings.dados || !premios.dados || !resgates.dados) return <Carregando />;

  const total = saldos.dados.reduce((s, x) => s + Number(x.troca), 0);
  const emAndamento = rankings.dados.filter(r => diasAte(r.fim) >= 0);
  const melhor = emAndamento.filter(r => r.posicao).sort((a, b) => (a.posicao ?? 999) - (b.posicao ?? 999))[0];
  const prazo = saldos.dados.filter(s => Number(s.troca) > 0).sort((a, b) => a.prazo.localeCompare(b.prazo))[0];
  const resgAndamento = resgates.dados.filter(r => ['pedido', 'aprovado', 'entregue'].includes(r.situacao)).length;
  const link = `rounded text-caption font-medium text-zinc-400 hover:text-zinc-100 transition-colors ${FOCO}`;

  return (
    <div className="flex flex-col gap-5">
      {conteudo.area.boas_vindas && <p className="-mt-3 text-body text-zinc-400">{conteudo.area.boas_vindas}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Indicador icone={Wallet} titulo="Pontos para trocar" valor={pts(total)} destaque={total > 0}
          nota={<button type="button" onClick={() => irPara('loja')} className={link}>Ver prêmios →</button>} />
        <Indicador icone={Trophy} titulo="Melhor posição" valor={melhor ? `${melhor.posicao}º` : '—'}
          nota={melhor ? melhor.nome : 'Nenhum ranking em andamento.'} />
        <Indicador icone={CalendarClock} titulo="Prazo de resgate" valor={prazo ? `${Math.max(0, diasAte(prazo.prazo))} dias` : '—'}
          nota={prazo ? `${pts(Number(prazo.troca))} pts de ${prazo.nome} até ${dataBr(prazo.prazo)}` : 'Sem pontos com prazo correndo.'} />
        <Indicador icone={Gift} titulo="Resgates em andamento" valor={resgAndamento}
          nota={<button type="button" onClick={() => irPara('loja')} className={link}>Meus resgates →</button>} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 items-start">
        <Predio premios={premios.dados} total={total} />
        <Quadro titulo="Minha posição">
          {emAndamento.length === 0 ? (
            <Vazio icone={Trophy} titulo="Nenhum ranking em andamento" texto="Quando um ranking do seu perfil começar, sua posição aparece aqui." />
          ) : (
            <ul className="flex flex-col divide-y divide-zinc-900">
              {emAndamento.map(r => (
                <li key={r.id}>
                  <button type="button" onClick={() => irPara('rankings')} className={`w-full flex items-center justify-between gap-3 px-4 min-h-12 py-2 text-left hover:bg-[#161619] transition-colors ${FOCO}`}>
                    <span className="min-w-0">
                      <span className="block truncate text-body text-zinc-100">{r.nome}</span>
                      <span className="block text-caption text-zinc-500">{TIPO_RANKING[r.tipo]} · até {dataBr(r.fim)}</span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-body font-semibold text-zinc-100 tabular-nums">{r.posicao ? `${r.posicao}º` : '—'}</span>
                      <span className="block text-caption text-zinc-500 tabular-nums">{pts(r.pontos)} pts</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Quadro>
      </div>
    </div>
  );
}

/** Prédio de prêmios: cada prêmio é um andar que acende quando o saldo alcança. */
function Predio({ premios, total }: { premios: Premio[]; total: number }) {
  const andares = [...premios].sort((a, b) => b.pontos - a.pontos);
  const proximo = [...premios].sort((a, b) => a.pontos - b.pontos).find(p => p.pontos > total);
  return (
    <Quadro titulo="Seus prêmios" acao={proximo ? <span className="text-caption text-zinc-400">Faltam <span className="text-zinc-200 tabular-nums">{pts(proximo.pontos - total)}</span> pts para {proximo.nome}</span> : undefined}>
      {andares.length === 0 ? (
        <Vazio icone={Building2} titulo="Prêmios em breve" texto="Quando a loja abrir, cada prêmio vira um andar que acende conforme seus pontos crescem." />
      ) : (
        <div className="p-4">
          <div className="mx-auto max-w-md rounded-t-xl border border-zinc-800 border-b-0 bg-[#0c0c0e] p-2 flex flex-col gap-1.5">
            {andares.map(p => {
              const aceso = total >= p.pontos;
              return (
                <div key={p.id} className={`flex items-center gap-3 rounded-lg px-3 py-2 border transition-colors ${aceso ? 'border-blue-500/30 bg-blue-500/10' : 'border-zinc-900 bg-[#121214]'}`}>
                  <span className="flex gap-1" aria-hidden>
                    {[0, 1, 2].map(j => <span key={j} className={`size-2 rounded-[2px] ${aceso ? 'bg-amber-300' : 'bg-zinc-800'}`} />)}
                  </span>
                  <img src={p.foto_url} alt="" className={`size-8 rounded-md object-cover ${aceso ? '' : 'opacity-50 grayscale'}`} />
                  <span className={`min-w-0 flex-1 truncate text-body ${aceso ? 'text-zinc-100' : 'text-zinc-500'}`}>{p.nome}</span>
                  <span className={`text-caption tabular-nums ${aceso ? 'text-blue-300' : 'text-zinc-500'}`}>{aceso ? 'Disponível' : `${pts(p.pontos)} pts`}</span>
                </div>
              );
            })}
          </div>
          <div className="mx-auto max-w-md h-2 rounded-b-md bg-zinc-800" aria-hidden />
        </div>
      )}
    </Quadro>
  );
}

// ── Rankings ─────────────────────────────────────────────────────────────────

function Rankings({ texto }: { texto: string }) {
  const lista = useCarga<MeuRanking[]>(() => sb.rpc('gam_meus_rankings'));
  const [sel, setSel] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<LinhaRanking[] | null>(null);
  const [erro, setErro] = useState('');
  const fotos = useFotos((linhas ?? []).map(l => l.foto));

  useEffect(() => {
    if (!sel && lista.dados?.length) setSel(lista.dados[0].id);
  }, [lista.dados, sel]);

  useEffect(() => {
    if (!sel) return;
    setLinhas(null);
    sb.rpc('gam_ranking', { p_ranking: sel }).then(({ data, error }) => {
      if (error) { setErro(error.message); setLinhas([]); } else { setErro(''); setLinhas((data ?? []) as LinhaRanking[]); }
    });
  }, [sel]);

  if (lista.erro) return <Falha texto={lista.erro} />;
  if (!lista.dados) return <Carregando />;
  if (lista.dados.length === 0) return <div className={CARD}><Vazio icone={Trophy} titulo="Nenhum ranking ainda" texto="Os rankings do seu perfil aparecem aqui quando começarem." /></div>;

  const atual = lista.dados.find(r => r.id === sel);
  const podio = (linhas ?? []).filter(l => l.posicao <= 3);
  const seletor = lista.dados.length <= 3
    ? <ControleSegmentado<string> ariaLabel="Ranking" opcoes={lista.dados.map(r => ({ id: r.id, label: r.nome }))} valor={sel} onChange={setSel} />
    : (
      <select className="h-8 rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 text-body text-zinc-100 [color-scheme:dark]"
        value={sel ?? ''} onChange={e => setSel(e.target.value)} aria-label="Ranking">
        {lista.dados.map(r => <option key={r.id} value={r.id}>{r.nome}</option>)}
      </select>
    );

  return (
    <div className="flex flex-col gap-3">
      {texto && <p className="-mt-3 text-body text-zinc-400">{texto}</p>}
      <Quadro titulo={atual ? `${TIPO_RANKING[atual.tipo]} · ${dataBr(atual.inicio)} a ${dataBr(atual.fim)}` : 'Ranking'} acao={seletor}>
        {erro && <div className="p-4"><Falha texto={erro} /></div>}
        {linhas == null ? <Carregando /> : linhas.length === 0 ? (
          <Vazio icone={Trophy} titulo="Ninguém pontuou ainda" texto="Seja o primeiro: cadastre visitas com a Uchôa." />
        ) : (
          <>
            <div className="grid grid-cols-3 items-end gap-2 px-4 pt-5 border-b border-zinc-900">
              {[2, 1, 3].map(pos => {
                const l = podio.find(x => x.posicao === pos);
                const altura = pos === 1 ? 'h-20' : pos === 2 ? 'h-14' : 'h-10';
                return (
                  <div key={pos} className="flex flex-col items-center gap-1.5 min-w-0">
                    {l ? <Avatar nome={l.nome} url={l.foto ? fotos[l.foto] : null} destaque={l.eu} tamanho="size-10" /> : <span className="size-10" />}
                    <span className={`w-full truncate text-center text-caption ${l?.eu ? 'text-blue-300' : 'text-zinc-300'}`}>{l?.nome ?? ''}</span>
                    <div className={`w-full ${altura} rounded-t-lg border border-b-0 ${pos === 1 ? 'border-amber-400/30 bg-amber-400/5' : 'border-zinc-900 bg-[#0c0c0e]'} flex flex-col items-center justify-center`}>
                      <span className="text-body font-semibold text-zinc-100">{pos}º</span>
                      {l && <span className="text-caption text-zinc-500 tabular-nums">{pts(l.pontos)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <ul className="flex flex-col divide-y divide-zinc-900">
              {linhas.map(l => (
                <li key={l.posicao} className={`flex items-center gap-3 px-4 min-h-12 py-2 transition-colors ${l.eu ? 'bg-blue-500/10' : 'hover:bg-[#161619]'}`}>
                  <span className="w-8 text-body text-zinc-500 tabular-nums">{l.posicao}º</span>
                  <Avatar nome={l.nome} url={l.foto ? fotos[l.foto] : null} destaque={l.eu} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-body ${l.eu ? 'text-zinc-50 font-medium' : 'text-zinc-100'}`}>{l.nome}{l.eu ? ' (você)' : ''}</span>
                    {l.imobiliaria && <span className="block truncate text-caption text-zinc-500">{nomeProprio(l.imobiliaria)}</span>}
                  </span>
                  <span className="text-body text-zinc-100 tabular-nums">{pts(l.pontos)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Quadro>
    </div>
  );
}

// ── Loja ─────────────────────────────────────────────────────────────────────

function Loja({ texto }: { texto: string }) {
  const premios = useCarga<Premio[]>(() => sb.rpc('gam_loja'));
  const saldos = useCarga<Saldo[]>(() => sb.rpc('gam_meus_saldos'));
  const resgates = useCarga<Resgate[]>(() => sb.rpc('gam_meus_resgates'));
  const [escolhido, setEscolhido] = useState<Premio | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const total = (saldos.dados ?? []).reduce((s, x) => s + Number(x.troca), 0);

  async function resgatar() {
    if (!escolhido) return;
    setEnviando(true);
    const { error } = await sb.rpc('gam_resgatar', { p_premio: escolhido.id });
    setEnviando(false);
    setMsg(error ? { ok: false, texto: error.message } : { ok: true, texto: `Pedido de "${escolhido.nome}" enviado. Acompanhe em Meus resgates.` });
    setEscolhido(null);
    await Promise.all([premios.recarregar(), saldos.recarregar(), resgates.recarregar()]);
  }

  async function confirmar(id: string) {
    const { error } = await sb.rpc('gam_confirmar_recebimento', { p_resgate: id });
    if (error) setMsg({ ok: false, texto: error.message });
    await resgates.recarregar();
  }

  const erro = premios.erro || saldos.erro || resgates.erro;
  if (erro) return <Falha texto={erro} />;
  if (!premios.dados || !saldos.dados || !resgates.dados) return <Carregando />;

  return (
    <div className="flex flex-col gap-3">
      {texto && <p className="-mt-3 text-body text-zinc-400">{texto}</p>}
      {msg && (
        <p role="status" className={`rounded-lg border px-3 py-2.5 text-body ${msg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>{msg.texto}</p>
      )}

      <Quadro titulo="Prêmios" acao={<span className="text-caption text-zinc-400">Seus pontos para trocar: <span className="text-zinc-100 font-medium tabular-nums">{pts(total)}</span></span>}>
        {premios.dados.length === 0 ? (
          <Vazio icone={Gift} titulo="Prêmios em breve" texto="Os prêmios ainda não foram publicados. Volte em breve." />
        ) : (
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {premios.dados.map(p => {
              const esgotado = p.estoque === 0;
              const falta = Math.max(0, p.pontos - total);
              return (
                <div key={p.id} className="rounded-xl border border-zinc-900 bg-[#0c0c0e] overflow-hidden flex flex-col">
                  <img src={p.foto_url} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  <div className="p-3 flex-1 flex flex-col gap-1">
                    <p className="text-body font-medium text-zinc-100">{p.nome}</p>
                    {p.descricao && <p className="text-caption text-zinc-500">{p.descricao}</p>}
                    <p className="mt-auto pt-2 text-body font-semibold text-blue-300 tabular-nums">{pts(p.pontos)} pts</p>
                    <p className="text-caption text-zinc-500">
                      {esgotado ? 'Esgotado' : p.estoque != null && p.estoque <= 5 ? `Últimas ${p.estoque} unidade(s)` : falta > 0 ? `Faltam ${pts(falta)} pts` : 'Disponível'}
                    </p>
                    <button type="button" className={`${BOTAO_PRIMARIO} mt-2 w-full`} disabled={esgotado || falta > 0} onClick={() => { setMsg(null); setEscolhido(p); }}>
                      Resgatar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Quadro>

      <Quadro titulo="Meus resgates">
        {resgates.dados.length === 0 ? (
          <Vazio icone={Gift} titulo="Nenhum resgate ainda" texto="Os prêmios que você resgatar aparecem aqui, com o andamento da entrega." />
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-900">
            {resgates.dados.map(r => (
              <li key={r.id} className="flex items-center gap-3 px-4 min-h-14 py-2 hover:bg-[#161619] transition-colors">
                <img src={r.foto_url} alt="" className="size-10 rounded-lg object-cover bg-[#1f1f23] shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-zinc-100">{r.premio_nome}</span>
                  <span className={`block text-caption ${SITUACAO[r.situacao]?.cls ?? 'text-zinc-400'}`}>{SITUACAO[r.situacao]?.texto ?? r.situacao}</span>
                  {r.motivo_recusa && <span className="block text-caption text-zinc-500">{r.motivo_recusa}</span>}
                </span>
                <span className="hidden sm:block text-caption text-zinc-500 tabular-nums text-right">
                  {dataBr(r.pedido_em)}<br />{r.pontos > 0 ? `${pts(r.pontos)} pts` : 'Prêmio de campanha'}
                </span>
                {r.situacao === 'entregue' && (
                  <button type="button" onClick={() => confirmar(r.id)} className={BOTAO}><Check size={14} aria-hidden /> Recebi</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Quadro>

      {escolhido && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => !enviando && setEscolhido(null)}>
          <div role="dialog" aria-modal="true" aria-label="Confirmar resgate" className={`${CARD} w-full max-w-md p-5 flex flex-col gap-4`} onClick={e => e.stopPropagation()}>
            <img src={escolhido.foto_url} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" />
            <div>
              <p className="text-heading font-semibold text-zinc-100">{escolhido.nome}</p>
              <p className="text-body text-zinc-400">
                Serão usados {pts(escolhido.pontos)} dos seus {pts(total)} pontos de troca. Sua posição no ranking não muda. A Uchôa confirma o pedido e combina a entrega com você.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className={`${BOTAO} flex-1 h-10`} onClick={() => setEscolhido(null)} disabled={enviando}>Cancelar</button>
              <button type="button" className={`${BOTAO_PRIMARIO} flex-1 h-10`} onClick={resgatar} disabled={enviando}>
                {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Extrato ──────────────────────────────────────────────────────────────────

function Extrato() {
  const { dados, erro } = useCarga<Lancamento[]>(() => sb.rpc('gam_meu_extrato'));
  const [revisao, setRevisao] = useState(false);
  if (erro) return <Falha texto={erro} />;
  if (!dados) return <Carregando />;

  return (
    <div className="flex flex-col gap-3">
      <Quadro titulo="Extrato" acao={<span className="text-caption text-zinc-400">Ranking conta para a posição; troca é o que você usa na loja.</span>}>
        {dados.length === 0 ? (
          <Vazio icone={ReceiptText} titulo="Nenhum ponto ainda" texto="Cadastre visitas com a Uchôa para começar a pontuar." />
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-900">
            {dados.map(l => (
              <li key={l.id} className="px-4 min-h-12 py-2 flex items-center gap-3 hover:bg-[#161619] transition-colors">
                <span className="min-w-0 flex-1">
                  <span className="block text-body text-zinc-100">{l.origem === 'etapa' && l.etapa ? ETAPA[l.etapa] : ORIGEM[l.origem] ?? l.origem}</span>
                  <span className="block text-caption text-zinc-500">{[dataBr(l.ocorrido_em), l.empreendimento, l.cliente, l.descricao].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 text-right text-caption tabular-nums">
                  {l.pontos_ranking !== 0 && <span className={`block ${l.pontos_ranking < 0 ? 'text-red-400' : 'text-zinc-200'}`}>{sinal(l.pontos_ranking)} ranking</span>}
                  {l.pontos_troca !== 0 && <span className={`block ${l.pontos_troca < 0 ? 'text-red-400' : 'text-zinc-400'}`}>{sinal(l.pontos_troca)} troca</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Quadro>
      {revisao
        ? <PedirRevisao onFechar={() => setRevisao(false)} />
        : <button type="button" onClick={() => setRevisao(true)} className={`self-start ${BOTAO}`}>Algum ponto ficou de fora? Peça uma revisão</button>}
      <MinhasRevisoes />
    </div>
  );
}

// ── Equipe (gerente e dono) ──────────────────────────────────────────────────

function Equipe() {
  const { dados, erro } = useCarga<MembroEquipe[]>(() => sb.rpc('gam_minha_equipe'));
  if (erro) return <Falha texto={erro} />;
  if (!dados) return <Carregando />;

  const ativos = dados.filter(m => m.ativou).length;
  const colunas = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_80px_80px_80px_90px]';
  return (
    <Quadro titulo="Minha equipe" acao={<span className="text-caption text-zinc-400">{ativos} de {dados.length} ativaram · pontos no período atual</span>}>
      {dados.length === 0 ? (
        <Vazio icone={Users} titulo="Nenhum corretor na imobiliária" />
      ) : (
        <>
          <div aria-hidden className={`hidden sm:grid ${colunas} gap-4 px-4 py-2 text-caption font-medium text-zinc-500 border-b border-zinc-900`}>
            <span>Corretor</span><span className="text-right">Visitas</span><span className="text-right">Propostas</span><span className="text-right">Vendas</span><span className="text-right">Pontos</span>
          </div>
          <ul className="flex flex-col divide-y divide-zinc-900">
            {dados.map((m, i) => (
              <li key={i} className={`grid ${colunas} items-center gap-4 px-4 min-h-12 py-2 hover:bg-[#161619] transition-colors`}>
                <span className="min-w-0">
                  <span className="block truncate text-body text-zinc-100">{m.nome}</span>
                  <span className="block text-caption text-zinc-500">
                    {m.ativou ? (m.papel === 'corretor' ? 'Corretor' : m.papel === 'gerente' ? 'Gerente' : 'Dono') : 'Ainda não ativou a conta'}
                  </span>
                </span>
                <span className="hidden sm:block text-right text-body text-zinc-400 tabular-nums">{m.visitas}</span>
                <span className="hidden sm:block text-right text-body text-zinc-400 tabular-nums">{m.propostas}</span>
                <span className="hidden sm:block text-right text-body text-zinc-400 tabular-nums">{m.vendas}</span>
                <span className="text-right text-body text-zinc-100 tabular-nums">{pts(m.pontos)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Quadro>
  );
}

// ── Perfil: foto e autorizações (LGPD) ───────────────────────────────────────

function PerfilModal({ nome, perfil, fotoUrl, onFechar, onSalvo }: {
  nome: string; perfil: Perfil; fotoUrl: string | null; onFechar: () => void; onSalvo: () => Promise<void>;
}) {
  const [autNome, setAutNome] = useState(perfil.autoriza_nome_ranking);
  const [autFoto, setAutFoto] = useState(perfil.autoriza_foto_ranking);
  const [arquivo, setArquivo] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState<string | null>(fotoUrl);
  const [remover, setRemover] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFechar]);

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const blob = await reduzirImagem(f, 600);
      setArquivo(blob); setPrevia(URL.createObjectURL(blob)); setRemover(false); setErro('');
    } catch { setErro('Não foi possível ler esta imagem.'); }
  }

  async function salvar() {
    setSalvando(true);
    setErro('');
    let caminho: string | null = null;
    if (arquivo) {
      caminho = `${perfil.id}/${crypto.randomUUID()}.${arquivo.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await sb.storage.from('gam-fotos').upload(caminho, arquivo, { contentType: arquivo.type });
      if (up.error) { setErro(`Não foi possível enviar a foto: ${up.error.message}`); setSalvando(false); return; }
    }
    const { error } = await sb.rpc('gam_atualizar_perfil', {
      p_autoriza_nome: autNome, p_autoriza_foto: autFoto, p_foto_path: caminho, p_remover_foto: remover,
    });
    if (error) { setErro(error.message); setSalvando(false); return; }
    if ((caminho || remover) && perfil.foto_path) await sb.storage.from('gam-fotos').remove([perfil.foto_path]);
    await onSalvo();
    onFechar();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onFechar}>
      <div role="dialog" aria-modal="true" aria-label="Meu perfil" className={`${CARD} w-full max-w-md flex flex-col`} onClick={e => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900">
          <h2 className="text-heading font-semibold text-zinc-100">Meu perfil</h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className={`size-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}><X size={16} /></button>
        </header>
        <div className="p-4 flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <Avatar nome={nome} url={remover ? null : previa} destaque tamanho="size-16" />
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => input.current?.click()} className={BOTAO}><Camera size={14} aria-hidden /> {previa && !remover ? 'Trocar foto' : 'Enviar foto'}</button>
              {(previa || perfil.foto_path) && !remover && (
                <button type="button" onClick={() => { setRemover(true); setArquivo(null); setPrevia(null); }} className={`self-start rounded text-caption text-zinc-400 hover:text-zinc-100 ${FOCO}`}>Remover foto</button>
              )}
            </div>
            <input ref={input} type="file" accept="image/*" className="hidden" onChange={escolher} />
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-body text-zinc-400">Nos rankings e campanhas</legend>
            <label className="flex items-start gap-3 text-body text-zinc-300">
              <input type="checkbox" className="mt-0.5 size-4 accent-blue-600" checked={autNome} onChange={e => setAutNome(e.target.checked)} />
              Mostrar meu nome (sem autorização, aparecem só as iniciais).
            </label>
            <label className="flex items-start gap-3 text-body text-zinc-300">
              <input type="checkbox" className="mt-0.5 size-4 accent-blue-600" checked={autFoto} onChange={e => setAutFoto(e.target.checked)} />
              Mostrar minha foto para outros corretores.
            </label>
          </fieldset>
          {erro && <Falha texto={erro} />}
          <div className="flex gap-2">
            <button type="button" onClick={onFechar} className={`${BOTAO} flex-1 h-10`}>Cancelar</button>
            <button type="button" onClick={salvar} disabled={salvando} className={`${BOTAO_PRIMARIO} flex-1 h-10`}>
              {salvando && <Loader2 size={16} className="animate-spin" aria-hidden />} Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
