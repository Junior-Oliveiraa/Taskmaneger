import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Building2, Camera, Check, ChevronRight, Gift, Loader2, LogOut, MapPin, MessageCircle, ReceiptText, Trophy, Users, X } from 'lucide-react';
import { dataHoraBr } from '../../lib/gamResgate';
import { nomeProprio } from '../../lib/gamCorretor';
import { supabaseParceiros as sb } from '../../lib/supabaseParceiros';
import { reduzirImagem } from '../../lib/imagem';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import type { LpConteudo } from '../../lib/gamLp';
import CampanhasCorretor, { MinhasRevisoes, PedirRevisao } from './CampanhasCorretor';
import ResgateCorretor, { type InfoRetirada, type MeuResgate } from './ResgateCorretor';
import {
  APOIO, AZUL, BTN, BTN_CONTORNO, BTN_PRETO, CAIXA, CINZA, DISPLAY, ERRO, FOCO, FONTE, LINHA, LINK_SUBLINHADO, OK,
  PRETO, ROTULO, SUAVE, TEXTO, WRAP,
} from './estiloLp';

// Área do corretor no Programa de Parceiros, na mesma linha visual da LP
// pública (estiloLp): faixa preta com o logo e as abas, conteúdo em fundo
// cinza-claro com caixas brancas de cantos retos, títulos em Outfit e rótulos
// azuis em maiúsculas. Entrar não muda o visual da página.
// Tudo vem de funções do banco que já aplicam as regras (o corretor só vê o que
// é dele e o que a visibilidade libera; nunca vê valores em reais).

export interface ParticipanteArea {
  nome: string;
  papel: 'corretor' | 'gerente' | 'dono';
  imobiliaria: string | null;
}

type Aba = 'inicio' | 'campanhas' | 'rankings' | 'loja' | 'extrato' | 'equipe';

interface Saldo { periodo_id: string; nome: string; inicio: string; fim_acumulo: string; prazo: string; troca: number }
interface MeuRanking { id: string; nome: string; tipo: string; inicio: string; fim: string; nivel: string; posicao: number | null; pontos: number }
interface LinhaRanking { posicao: number; nome: string; imobiliaria: string | null; pontos: number; vendas: number; propostas: number; eu: boolean; foto: string | null }
interface Premio {
  id: string; nome: string; descricao: string | null; foto_url: string; pontos: number; estoque: number | null;
  variacao_rotulo: string | null; variacoes: string[] | null;
}
type Resgate = MeuResgate;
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
  pedido: { texto: 'Pedido recebido', cls: 'text-amber-700' },
  aprovado: { texto: 'Aprovado, em separação', cls: 'text-[#0056B3]' },
  pronto: { texto: 'Pronto para retirada na sede', cls: 'text-emerald-700' },
  entregue: { texto: 'Entregue', cls: 'text-emerald-700' },
  confirmado: { texto: 'Retirado', cls: 'text-emerald-700' },
  recusado: { texto: 'Recusado, pontos devolvidos', cls: 'text-[#6B7280]' },
  cancelado: { texto: 'Cancelado, pontos devolvidos', cls: 'text-[#6B7280]' },
};

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
const pts = (n: number) => Number(n).toLocaleString('pt-BR');
const sinal = (n: number) => (n > 0 ? `+${pts(n)}` : pts(n));
function diasAte(d: string) {
  const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
  return Math.round((new Date(`${d}T12:00:00`).getTime() - hoje.getTime()) / 86400000);
}

/** Linha de lista com hover suave. */
const LINHA_LISTA = `border-t ${LINHA} first:border-t-0 transition-colors hover:bg-[#FAFAFA]`;
/** Botão compacto (dentro de caixas e listas). */
const BTN_PEQ_PRETO = `${BTN} h-10 px-4 bg-[#0A0A0A] text-white hover:bg-[#0A0A0A]/80`;
const BTN_PEQ_CONTORNO = `${BTN} h-10 px-4 border border-[#0A0A0A] text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white`;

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

export function Carregando() {
  return <div className="py-14 flex justify-center"><Loader2 size={22} className="text-[#0056B3] animate-spin" aria-label="Carregando" /></div>;
}
export function Falha({ texto }: { texto: string }) {
  return <p role="alert" className={ERRO}>{texto}</p>;
}

/** Estado vazio: ícone em quadro, título em Outfit e texto de apoio. */
export function Vazio({ icone: Icone, titulo, texto }: { icone: LucideIcon; titulo: string; texto?: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-14">
      <span className={`size-12 inline-flex items-center justify-center border ${LINHA} ${CINZA}`}>
        <Icone size={20} strokeWidth={1.5} className="text-[#0056B3]" aria-hidden />
      </span>
      <p className={`mt-4 m-0 ${DISPLAY} text-[20px] ${TEXTO}`}>{titulo}</p>
      {texto && <p className={`mt-1.5 m-0 text-[14px] leading-relaxed max-w-[44ch] ${APOIO}`}>{texto}</p>}
    </div>
  );
}

/** Caixa com cabeçalho (rótulo + título à esquerda, ação à direita). */
export function Quadro({ titulo, rotulo, acao, children }: { titulo: string; rotulo?: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className={`flex flex-col ${CAIXA}`}>
      <header className={`flex items-end justify-between gap-4 px-5 @3xl:px-6 py-5 border-b ${LINHA} flex-wrap`}>
        <div className="min-w-0">
          {rotulo && <span className={ROTULO}>{rotulo}</span>}
          <h2 className={`m-0 ${DISPLAY} font-normal text-[22px] @3xl:text-[26px] leading-tight ${TEXTO}`}>{titulo}</h2>
        </div>
        {acao}
      </header>
      {children}
    </section>
  );
}

/** Indicador: rótulo azul em maiúsculas, número grande em Outfit, nota de apoio. */
function Indicador({ titulo, valor, nota, destaque }: { titulo: string; valor: React.ReactNode; nota?: React.ReactNode; destaque?: boolean }) {
  return (
    <section aria-label={titulo} className={`h-full flex flex-col p-6 border ${destaque ? `${PRETO} border-[#0A0A0A] text-white` : `bg-white ${LINHA} ${TEXTO}`}`}>
      <h2 className={`m-0 text-[12px] tracking-[0.2em] uppercase font-semibold ${destaque ? 'text-white/60' : AZUL}`}>{titulo}</h2>
      <span className={`mt-6 ${DISPLAY} text-[44px] leading-none font-semibold tabular-nums`}>{valor}</span>
      {nota && <div className={`mt-3 text-[13px] font-light ${destaque ? 'text-white/70' : APOIO}`}>{nota}</div>}
    </section>
  );
}

/** Seletor em botões retos (preto = selecionado), no lugar de listas suspensas. */
export function Seletor<T extends string>({ opcoes, valor, onChange, ariaLabel }: {
  opcoes: { id: T; label: string }[]; valor: T | null; onChange: (v: T) => void; ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {opcoes.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={valor === o.id} onClick={() => onChange(o.id)}
          className={`${BTN} h-9 px-4 border ${valor === o.id ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'border-[#D1D5DB] text-[#0A0A0A] hover:border-[#0A0A0A]'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ nome, url, destaque, tamanho = 'size-8' }: { nome: string; url?: string | null; destaque?: boolean; tamanho?: string }) {
  const ini = nome.replace(/\./g, '').trim().split(/\s+/).filter(Boolean);
  const txt = ini.length > 1 ? ini[0][0] + ini[ini.length - 1][0] : (ini[0]?.[0] ?? '?');
  if (url) return <img src={url} alt="" className={`${tamanho} shrink-0 rounded-full object-cover bg-[#E5E7EB]`} />;
  return (
    <span className={`${tamanho} shrink-0 rounded-full inline-flex items-center justify-center text-[11px] font-semibold uppercase ${destaque ? 'bg-[#0056B3] text-white' : `${CINZA} border ${LINHA} text-[#4B5563]`}`}>
      {txt}
    </span>
  );
}

/** Modal branco de cantos retos, sobre fundo escurecido. */
function Modal({ rotulo, onFechar, children }: { rotulo: string; onFechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4" onClick={onFechar}>
      <div role="dialog" aria-modal="true" aria-label={rotulo} className={`${CAIXA} ${TEXTO} w-full max-w-md shadow-xl flex flex-col max-h-[90dvh] overflow-auto`} onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>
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
  const irPara = (a: Aba) => { setAba(a); window.scrollTo({ top: 0 }); };

  return (
    <div className={`@container min-h-dvh ${CINZA} ${TEXTO} ${FONTE} flex flex-col`}>
      {/* Faixa preta fixa: logo, perfil, sair e as abas (como o cabeçalho da LP). */}
      <div className={`sticky top-0 z-30 ${PRETO} text-white`}>
        <div className={WRAP}>
          <header className="flex items-center justify-between gap-6 h-[68px] @3xl:h-[80px] border-b border-white/10">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 @3xl:h-11 w-auto shrink-0 brightness-0 invert" />
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setPerfilAberto(true)} className={`rounded-full ${FOCO} focus-visible:ring-offset-[#0A0A0A]`} aria-label="Meu perfil e foto" title="Meu perfil">
                <Avatar nome={participante.nome} url={perfil?.foto_path ? fotos[perfil.foto_path] : null} destaque tamanho="size-9" />
              </button>
              <button type="button" onClick={onSair} className={`${BTN} h-10 px-4 border border-white/50 text-white hover:bg-white hover:text-[#0A0A0A] focus-visible:ring-offset-[#0A0A0A]`} aria-label="Sair">
                <LogOut size={15} strokeWidth={1.5} aria-hidden /> <span className="hidden @lg:inline">Sair</span>
              </button>
            </div>
          </header>
          <nav role="tablist" aria-label="Área do corretor" className="flex items-center gap-7 @3xl:gap-9 overflow-x-auto no-scrollbar">
            {abas.map(a => (
              <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} onClick={() => irPara(a.id)}
                className={`py-4 text-[12px] tracking-[0.2em] uppercase font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-none focus-visible:text-white ${aba === a.id ? 'text-white border-[#0056B3]' : 'text-white/55 border-transparent hover:text-white'}`}>
                {a.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Saudação, na faixa preta, como a abertura da LP. */}
      <section className={`${PRETO} text-white border-t border-white/10`}>
        <div className={`${WRAP} pt-10 pb-12 @3xl:pt-14 @3xl:pb-16`}>
          <p className="m-0 mb-4 text-[12px] tracking-[0.3em] uppercase text-white/70">
            {dataExtenso.charAt(0).toUpperCase() + dataExtenso.slice(1)}
          </p>
          <h1 className={`m-0 ${DISPLAY} font-normal text-[40px] @3xl:text-[60px] leading-[1.06] truncate`}>Olá, {primeiroNome}</h1>
          <p className="mt-4 m-0 text-[16px] @3xl:text-[18px] font-light text-white/80">{PAPEL[participante.papel]} · {participante.imobiliaria ?? 'Autônomo'}</p>
        </div>
      </section>

      <main className={`flex-1 w-full ${WRAP} py-10 @3xl:py-14 flex flex-col gap-6`}>
        {aba === 'inicio' && <Inicio irPara={irPara} conteudo={conteudo} />}
        {aba === 'campanhas' && <CampanhasCorretor />}
        {aba === 'rankings' && <Rankings texto={conteudo.area.texto_rankings} />}
        {aba === 'loja' && <Loja texto={conteudo.area.texto_loja} />}
        {aba === 'extrato' && <Extrato />}
        {aba === 'equipe' && lider && <Equipe />}
      </main>

      <footer className={`${PRETO} text-white`}>
        <div className={`${WRAP} py-8 flex justify-between items-center flex-wrap gap-6`}>
          <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 w-auto brightness-0 invert opacity-80" />
          <span className="text-[12px] font-light text-white/40">© {new Date().getFullYear()} {LP_EMPRESA.nome}</span>
        </div>
      </footer>

      {perfilAberto && perfil && (
        <PerfilModal nome={participante.nome} perfil={perfil} fotoUrl={perfil.foto_path ? fotos[perfil.foto_path] ?? null : null}
          onFechar={() => setPerfilAberto(false)} onSalvo={carregarPerfil} />
      )}
    </div>
  );
}

/** Faixa de aviso clicável no Início (prêmio pronto, mensagem nova, pontos expirando). */
function Alerta({ children, onClick, urgente }: { children: React.ReactNode; onClick: () => void; urgente?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`w-full flex items-center justify-between gap-4 px-5 py-4 text-left border-l-4 transition-colors ${FOCO} ${urgente ? 'bg-amber-50 border-amber-500 hover:bg-amber-100' : 'bg-white border-[#0056B3] hover:bg-[#FAFAFA]'}`}>
      <span className={`text-[15px] ${TEXTO}`}>{children}</span>
      <ChevronRight size={16} strokeWidth={1.5} className="shrink-0 text-[#0056B3]" aria-hidden />
    </button>
  );
}

/** Texto de apoio que o Orbit configura para cada aba. */
function Intro({ texto }: { texto: string }) {
  if (!texto) return null;
  return <p className={`m-0 max-w-2xl text-[15px] leading-relaxed ${APOIO}`}>{texto}</p>;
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
  const resgAndamento = resgates.dados.filter(r => ['pedido', 'aprovado', 'pronto', 'entregue'].includes(r.situacao)).length;
  const prontos = resgates.dados.filter(r => r.situacao === 'pronto');
  const mensagensNovas = resgates.dados.reduce((s, r) => s + (r.nao_lidas ?? 0), 0);
  const diasPrazo = prazo ? diasAte(prazo.prazo) : null;
  const linkClaro = `inline-flex items-center gap-1 pb-0.5 border-b border-white/40 text-[11px] tracking-[0.2em] uppercase font-medium text-white hover:border-white ${FOCO}`;
  const link = `inline-flex items-center gap-1 pb-0.5 border-b border-[#0A0A0A] text-[11px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] hover:border-[#0056B3] transition-colors ${FOCO}`;

  return (
    <div className="flex flex-col gap-6">
      <Intro texto={conteudo.area.boas_vindas} />
      {(prontos.length > 0 || mensagensNovas > 0 || (diasPrazo != null && diasPrazo <= 15)) && (
        <div className="flex flex-col gap-2">
          {prontos.length > 0 && (
            <Alerta onClick={() => irPara('loja')}>
              {prontos.length === 1 ? `Seu prêmio ${prontos[0].premio_nome} está pronto para retirada na sede.` : `${prontos.length} prêmios prontos para retirada na sede.`}
            </Alerta>
          )}
          {mensagensNovas > 0 && (
            <Alerta onClick={() => irPara('loja')}>
              {mensagensNovas === 1 ? 'A Uchôa respondeu sobre o seu resgate.' : `${mensagensNovas} mensagens novas da Uchôa sobre os seus resgates.`}
            </Alerta>
          )}
          {prazo && diasPrazo != null && diasPrazo <= 15 && (
            <Alerta onClick={() => irPara('loja')} urgente={diasPrazo <= 7}>
              {pts(Number(prazo.troca))} pontos expiram {diasPrazo <= 0 ? 'hoje' : diasPrazo === 1 ? 'amanhã' : `em ${diasPrazo} dias`} ({dataBr(prazo.prazo)}). Escolha seu prêmio na loja.
            </Alerta>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 @xl:grid-cols-2 @5xl:grid-cols-4 gap-4">
        <Indicador titulo="Pontos para trocar" valor={pts(total)} destaque
          nota={<button type="button" onClick={() => irPara('loja')} className={linkClaro}>Ver prêmios <ChevronRight size={12} aria-hidden /></button>} />
        <Indicador titulo="Melhor posição" valor={melhor ? `${melhor.posicao}º` : '—'}
          nota={melhor ? melhor.nome : 'Nenhum ranking em andamento.'} />
        <Indicador titulo="Prazo de resgate" valor={prazo ? `${Math.max(0, diasAte(prazo.prazo))} dias` : '—'}
          nota={prazo ? `${pts(Number(prazo.troca))} pts de ${prazo.nome} até ${dataBr(prazo.prazo)}` : 'Sem pontos com prazo correndo.'} />
        <Indicador titulo="Resgates em andamento" valor={resgAndamento}
          nota={<button type="button" onClick={() => irPara('loja')} className={link}>Meus resgates <ChevronRight size={12} aria-hidden /></button>} />
      </div>

      <div className="grid grid-cols-1 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 items-start">
        <Predio premios={premios.dados} total={total} />
        <Quadro rotulo="Rankings" titulo="Minha posição">
          {emAndamento.length === 0 ? (
            <Vazio icone={Trophy} titulo="Nenhum ranking em andamento" texto="Quando um ranking do seu perfil começar, sua posição aparece aqui." />
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col">
              {emAndamento.map(r => (
                <li key={r.id} className={LINHA_LISTA}>
                  <button type="button" onClick={() => irPara('rankings')} className={`w-full flex items-center justify-between gap-3 px-5 @3xl:px-6 min-h-16 py-3 text-left ${FOCO} focus-visible:ring-inset`}>
                    <span className="min-w-0">
                      <span className={`block truncate text-[15px] font-medium ${TEXTO}`}>{r.nome}</span>
                      <span className={`block text-[12px] font-light ${APOIO}`}>{TIPO_RANKING[r.tipo]} · até {dataBr(r.fim)}</span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className={`block ${DISPLAY} text-[24px] leading-none font-semibold tabular-nums ${TEXTO}`}>{r.posicao ? `${r.posicao}º` : '—'}</span>
                      <span className={`block mt-1 text-[12px] font-light tabular-nums ${APOIO}`}>{pts(r.pontos)} pts</span>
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
    <Quadro rotulo="Prêmios" titulo="Seus prêmios"
      acao={proximo ? <span className={`text-[13px] font-light ${APOIO}`}>Faltam <span className={`font-semibold tabular-nums ${AZUL}`}>{pts(proximo.pontos - total)}</span> pts para {proximo.nome}</span> : undefined}>
      {andares.length === 0 ? (
        <Vazio icone={Building2} titulo="Prêmios em breve" texto="Quando a loja abrir, cada prêmio vira um andar que acende conforme seus pontos crescem." />
      ) : (
        <div className="p-5 @3xl:p-6">
          <div className={`mx-auto max-w-lg border border-b-0 ${LINHA} ${CINZA} p-2 flex flex-col gap-1.5`}>
            {andares.map(p => {
              const aceso = total >= p.pontos;
              return (
                <div key={p.id} className={`flex items-center gap-3 px-3 py-2.5 border transition-colors ${aceso ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : `bg-white ${LINHA}`}`}>
                  <span className="flex gap-1" aria-hidden>
                    {[0, 1, 2].map(j => <span key={j} className={`size-2 ${aceso ? 'bg-amber-300' : 'bg-[#E5E7EB]'}`} />)}
                  </span>
                  <img src={p.foto_url} alt="" className={`size-9 object-cover ${aceso ? '' : 'opacity-50 grayscale'}`} />
                  <span className={`min-w-0 flex-1 truncate text-[14px] ${aceso ? 'text-white' : SUAVE}`}>{p.nome}</span>
                  <span className={`text-[11px] tracking-[0.15em] uppercase font-semibold tabular-nums ${aceso ? 'text-amber-300' : SUAVE}`}>{aceso ? 'Disponível' : `${pts(p.pontos)} pts`}</span>
                </div>
              );
            })}
          </div>
          <div className="mx-auto max-w-lg h-2 bg-[#0A0A0A]" aria-hidden />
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
  if (lista.dados.length === 0) return <div className={CAIXA}><Vazio icone={Trophy} titulo="Nenhum ranking ainda" texto="Os rankings do seu perfil aparecem aqui quando começarem." /></div>;

  const atual = lista.dados.find(r => r.id === sel);
  const podio = (linhas ?? []).filter(l => l.posicao <= 3);

  return (
    <div className="flex flex-col gap-6">
      <Intro texto={texto} />
      {lista.dados.length > 1 && (
        <Seletor<string> ariaLabel="Ranking" opcoes={lista.dados.map(r => ({ id: r.id, label: r.nome }))} valor={sel} onChange={setSel} />
      )}
      <Quadro rotulo={atual ? `${dataBr(atual.inicio)} a ${dataBr(atual.fim)}` : undefined} titulo={atual ? `${atual.nome} · ${TIPO_RANKING[atual.tipo]}` : 'Ranking'}>
        {erro && <div className="p-5"><Falha texto={erro} /></div>}
        {linhas == null ? <Carregando /> : linhas.length === 0 ? (
          <Vazio icone={Trophy} titulo="Ninguém pontuou ainda" texto="Seja o primeiro: cadastre visitas com a Uchôa." />
        ) : (
          <>
            <div className={`grid grid-cols-3 items-end gap-2 @3xl:gap-4 px-5 @3xl:px-6 pt-8 border-b ${LINHA}`}>
              {[2, 1, 3].map(pos => {
                const l = podio.find(x => x.posicao === pos);
                const altura = pos === 1 ? 'h-24' : pos === 2 ? 'h-16' : 'h-12';
                return (
                  <div key={pos} className="flex flex-col items-center gap-2 min-w-0">
                    {l ? <Avatar nome={l.nome} url={l.foto ? fotos[l.foto] : null} destaque={l.eu} tamanho="size-12" /> : <span className="size-12" />}
                    <span className={`w-full truncate text-center text-[13px] ${l?.eu ? `font-semibold ${AZUL}` : TEXTO}`}>{l?.nome ?? ''}</span>
                    <div className={`w-full ${altura} flex flex-col items-center justify-center ${pos === 1 ? `${PRETO} text-white` : `${CINZA} border border-b-0 ${LINHA}`}`}>
                      <span className={`${DISPLAY} text-[22px] leading-none font-semibold`}>{pos}º</span>
                      {l && <span className={`mt-1 text-[12px] font-light tabular-nums ${pos === 1 ? 'text-white/70' : APOIO}`}>{pts(l.pontos)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <ul className="m-0 p-0 list-none flex flex-col">
              {linhas.map(l => (
                <li key={l.posicao} className={`flex items-center gap-3 px-5 @3xl:px-6 min-h-14 py-2.5 ${LINHA_LISTA} ${l.eu ? 'bg-[#0056B3]/[0.06] hover:bg-[#0056B3]/[0.08]' : ''}`}>
                  <span className={`w-9 text-[14px] tabular-nums ${SUAVE}`}>{l.posicao}º</span>
                  <Avatar nome={l.nome} url={l.foto ? fotos[l.foto] : null} destaque={l.eu} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[15px] ${l.eu ? `font-semibold ${AZUL}` : TEXTO}`}>{l.nome}{l.eu ? ' (você)' : ''}</span>
                    {l.imobiliaria && <span className={`block truncate text-[12px] font-light ${APOIO}`}>{nomeProprio(l.imobiliaria)}</span>}
                  </span>
                  <span className={`text-[15px] font-semibold tabular-nums ${TEXTO}`}>{pts(l.pontos)}</span>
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
  const info = useCarga<InfoRetirada>(() => sb.rpc('gam_resgate_info'));
  const [escolhido, setEscolhido] = useState<Premio | null>(null);
  const [variacao, setVariacao] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);

  const total = (saldos.dados ?? []).reduce((s, x) => s + Number(x.troca), 0);
  const infoRetirada = info.dados && !Array.isArray(info.dados) ? info.dados : null;

  async function resgatar() {
    if (!escolhido) return;
    setEnviando(true);
    const { data, error } = await sb.rpc('gam_resgatar', { p_premio: escolhido.id, p_variacao: variacao });
    setEnviando(false);
    setEscolhido(null);
    await Promise.all([premios.recarregar(), saldos.recarregar(), resgates.recarregar()]);
    if (error) { setMsg({ ok: false, texto: error.message }); return; }
    setMsg(null);
    // Abre o resgate recém-criado: previsão, código e conversa.
    if (typeof data === 'string') { setAbertoId(data); window.scrollTo({ top: 0 }); }
  }

  async function confirmar(id: string) {
    const { error } = await sb.rpc('gam_confirmar_recebimento', { p_resgate: id });
    if (error) setMsg({ ok: false, texto: error.message });
    await resgates.recarregar();
  }

  const erro = premios.erro || saldos.erro || resgates.erro;
  if (erro) return <Falha texto={erro} />;
  if (!premios.dados || !saldos.dados || !resgates.dados) return <Carregando />;

  const aberto = abertoId ? resgates.dados.find(r => r.id === abertoId) : null;
  if (aberto) {
    return (
      <ResgateCorretor resgate={aberto} info={infoRetirada}
        onVoltar={() => { setAbertoId(null); resgates.recarregar(); }}
        onMudou={async () => { await Promise.all([resgates.recarregar(), saldos.recarregar(), premios.recarregar()]); }} />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Intro texto={texto} />
      {msg && <p role="status" className={msg.ok ? OK : ERRO}>{msg.texto}</p>}
      <p className={`m-0 flex items-start gap-3 border-l-4 border-[#0056B3] bg-white px-5 py-4 text-[14px] ${TEXTO}`}>
        <MapPin size={18} strokeWidth={1.5} className="shrink-0 mt-0.5 text-[#0056B3]" aria-hidden />
        <span>
          Todos os prêmios são retirados na sede{infoRetirada ? `: ${infoRetirada.local}${infoRetirada.horario ? ` · ${infoRetirada.horario}` : ''}` : ' da Uchôa'}.
          {' '}<span className={APOIO}>Depois do pedido, acompanhe o andamento e converse com a equipe em Meus resgates.</span>
        </span>
      </p>

      <Quadro rotulo="Loja" titulo="Prêmios"
        acao={<span className={`text-[13px] font-light ${APOIO}`}>Seus pontos para trocar: <span className={`${DISPLAY} text-[20px] font-semibold tabular-nums ${TEXTO}`}>{pts(total)}</span></span>}>
        {premios.dados.length === 0 ? (
          <Vazio icone={Gift} titulo="Prêmios em breve" texto="Os prêmios ainda não foram publicados. Volte em breve." />
        ) : (
          <div className="p-5 @3xl:p-6 grid grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 gap-4 @3xl:gap-6">
            {premios.dados.map(p => {
              const esgotado = p.estoque === 0;
              const falta = Math.max(0, p.pontos - total);
              return (
                <div key={p.id} className={`bg-white border ${LINHA} flex flex-col group`}>
                  <div className="relative aspect-square overflow-hidden bg-[#E5E7EB]">
                    <img src={p.foto_url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                  </div>
                  <div className="px-4 pt-4 pb-5 flex-1 flex flex-col gap-1">
                    <p className={`m-0 ${DISPLAY} text-[17px] @3xl:text-[20px] ${TEXTO}`}>{p.nome}</p>
                    {p.descricao && <p className={`m-0 text-[13px] font-light leading-relaxed ${APOIO}`}>{p.descricao}</p>}
                    <p className={`mt-auto pt-3 m-0 text-[12px] tracking-[0.15em] uppercase font-semibold tabular-nums ${AZUL}`}>{pts(p.pontos)} pontos</p>
                    <p className={`m-0 text-[12px] font-light ${APOIO}`}>
                      {esgotado ? 'Esgotado' : p.estoque != null && p.estoque <= 5 ? `Últimas ${p.estoque} unidade(s)` : falta > 0 ? `Faltam ${pts(falta)} pts` : 'Disponível'}
                    </p>
                    {p.variacoes && <p className={`m-0 text-[12px] font-light ${APOIO}`}>{p.variacao_rotulo ?? 'Opções'}: {p.variacoes.join(' · ')}</p>}
                    <button type="button" className={`${BTN_PEQ_PRETO} mt-3 w-full`} disabled={esgotado || falta > 0} onClick={() => { setMsg(null); setVariacao(null); setEscolhido(p); }}>
                      Resgatar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Quadro>

      <Quadro rotulo="Andamento" titulo="Meus resgates">
        {resgates.dados.length === 0 ? (
          <Vazio icone={Gift} titulo="Nenhum resgate ainda" texto="Os prêmios que você resgatar aparecem aqui, com o andamento da entrega." />
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col">
            {resgates.dados.map(r => {
              const nota = r.situacao === 'pronto' && r.retirada_em ? `Retirada: ${dataHoraBr(r.retirada_em)}`
                : (r.situacao === 'pedido' || r.situacao === 'aprovado') && r.prazo_previsto ? `Previsão: ${dataBr(r.prazo_previsto)}` : null;
              return (
                <li key={r.id} className={`flex items-center gap-4 px-5 @3xl:px-6 min-h-16 py-3 ${LINHA_LISTA}`}>
                  <button type="button" onClick={() => { setAbertoId(r.id); window.scrollTo({ top: 0 }); }}
                    className={`flex-1 min-w-0 flex items-center gap-4 text-left ${FOCO}`} aria-label={`Abrir resgate de ${r.premio_nome}`}>
                    <img src={r.foto_url} alt="" className="size-12 object-cover bg-[#E5E7EB] shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15px] font-medium ${TEXTO}`}>{r.premio_nome}{r.variacao ? ` · ${r.variacao}` : ''}</span>
                      <span className={`block text-[11px] tracking-[0.15em] uppercase font-semibold ${SITUACAO[r.situacao]?.cls ?? APOIO}`}>{SITUACAO[r.situacao]?.texto ?? r.situacao}</span>
                      {nota && <span className={`block text-[13px] font-light ${APOIO}`}>{nota}</span>}
                      {r.motivo_recusa && <span className={`block text-[13px] font-light ${APOIO}`}>{r.motivo_recusa}</span>}
                    </span>
                    {r.nao_lidas > 0 && (
                      <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0056B3] text-white text-[11px] font-bold uppercase tracking-[0.1em]">
                        <MessageCircle size={12} aria-hidden /> {r.nao_lidas} nova{r.nao_lidas > 1 ? 's' : ''}
                      </span>
                    )}
                    <span className={`hidden @lg:block text-[12px] font-light tabular-nums text-right ${APOIO}`}>
                      {dataBr(r.pedido_em)}<br />{r.pontos > 0 ? `${pts(r.pontos)} pts` : 'Prêmio de campanha'}
                    </span>
                    <ChevronRight size={16} strokeWidth={1.5} className="shrink-0 text-[#9CA3AF]" aria-hidden />
                  </button>
                  {r.situacao === 'entregue' && (
                    <button type="button" onClick={() => confirmar(r.id)} className={BTN_PEQ_CONTORNO}><Check size={14} aria-hidden /> Recebi</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Quadro>

      {escolhido && (
        <Modal rotulo="Confirmar resgate" onFechar={() => !enviando && setEscolhido(null)}>
          <img src={escolhido.foto_url} alt="" className="aspect-[4/3] w-full object-cover" />
          <div className="p-6 flex flex-col gap-5">
            <div>
              <span className={ROTULO}>Confirmar resgate</span>
              <p className={`m-0 ${DISPLAY} text-[26px] leading-tight ${TEXTO}`}>{escolhido.nome}</p>
              <p className={`mt-3 m-0 text-[14px] leading-relaxed ${APOIO}`}>
                Serão usados {pts(escolhido.pontos)} dos seus {pts(total)} pontos de troca; você fica com {pts(total - escolhido.pontos)}. Sua posição no ranking não muda.
              </p>
            </div>
            {escolhido.variacoes && (
              <div className="flex flex-col gap-2">
                <span className={`text-[12px] tracking-[0.15em] uppercase font-semibold ${APOIO}`}>{escolhido.variacao_rotulo ?? 'Opção'}</span>
                <Seletor<string> ariaLabel={escolhido.variacao_rotulo ?? 'Opção'} valor={variacao} onChange={setVariacao}
                  opcoes={escolhido.variacoes.map(v => ({ id: v, label: v }))} />
              </div>
            )}
            <div className={`${CINZA} border ${LINHA} px-4 py-3 flex items-start gap-3`}>
              <MapPin size={16} strokeWidth={1.5} className="shrink-0 mt-0.5 text-[#0056B3]" aria-hidden />
              <p className={`m-0 text-[13px] leading-relaxed ${TEXTO}`}>
                Retirada na sede{infoRetirada ? `: ${infoRetirada.local}${infoRetirada.horario ? ` · ${infoRetirada.horario}` : ''}` : ''}.
                <span className={APOIO}> Previsão para ficar pronto: cerca de {infoRetirada?.prazo_dias ?? 10} dias. Você recebe o código de retirada e os avisos no WhatsApp.</span>
              </p>
            </div>
            <div className="flex gap-3">
              <button type="button" className={`${BTN_CONTORNO} flex-1`} onClick={() => setEscolhido(null)} disabled={enviando}>Cancelar</button>
              <button type="button" className={`${BTN_PRETO} flex-1`} onClick={resgatar} disabled={enviando || (!!escolhido.variacoes && !variacao)}>
                {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Confirmar
              </button>
            </div>
          </div>
        </Modal>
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
    <div className="flex flex-col gap-6">
      <Quadro rotulo="Pontos" titulo="Extrato"
        acao={<span className={`text-[13px] font-light max-w-sm ${APOIO}`}>Ranking conta para a posição; troca é o que você usa na loja.</span>}>
        {dados.length === 0 ? (
          <Vazio icone={ReceiptText} titulo="Nenhum ponto ainda" texto="Cadastre visitas com a Uchôa para começar a pontuar." />
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col">
            {dados.map(l => (
              <li key={l.id} className={`px-5 @3xl:px-6 min-h-16 py-3 flex items-center gap-4 ${LINHA_LISTA}`}>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[15px] font-medium ${TEXTO}`}>{l.origem === 'etapa' && l.etapa ? ETAPA[l.etapa] : ORIGEM[l.origem] ?? l.origem}</span>
                  <span className={`block text-[12px] font-light ${APOIO}`}>{[dataBr(l.ocorrido_em), l.empreendimento, l.cliente, l.descricao].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 text-right text-[13px] tabular-nums">
                  {l.pontos_ranking !== 0 && <span className={`block font-semibold ${l.pontos_ranking < 0 ? 'text-red-700' : AZUL}`}>{sinal(l.pontos_ranking)} ranking</span>}
                  {l.pontos_troca !== 0 && <span className={`block font-light ${l.pontos_troca < 0 ? 'text-red-700' : APOIO}`}>{sinal(l.pontos_troca)} troca</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Quadro>
      {revisao
        ? <PedirRevisao onFechar={() => setRevisao(false)} />
        : <button type="button" onClick={() => setRevisao(true)} className={`self-start ${LINK_SUBLINHADO}`}>Algum ponto ficou de fora? Peça uma revisão</button>}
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
  const colunas = 'grid-cols-[minmax(0,1fr)_auto] @2xl:grid-cols-[minmax(0,1fr)_80px_90px_80px_90px]';
  return (
    <Quadro rotulo="Imobiliária" titulo="Minha equipe"
      acao={<span className={`text-[13px] font-light ${APOIO}`}>{ativos} de {dados.length} ativaram · pontos no período atual</span>}>
      {dados.length === 0 ? (
        <Vazio icone={Users} titulo="Nenhum corretor na imobiliária" />
      ) : (
        <>
          <div aria-hidden className={`hidden @2xl:grid ${colunas} gap-4 px-5 @3xl:px-6 py-3 text-[11px] tracking-[0.15em] uppercase font-semibold ${APOIO} border-b ${LINHA}`}>
            <span>Corretor</span><span className="text-right">Visitas</span><span className="text-right">Propostas</span><span className="text-right">Vendas</span><span className="text-right">Pontos</span>
          </div>
          <ul className="m-0 p-0 list-none flex flex-col">
            {dados.map((m, i) => (
              <li key={i} className={`grid ${colunas} items-center gap-4 px-5 @3xl:px-6 min-h-14 py-2.5 ${LINHA_LISTA}`}>
                <span className="min-w-0">
                  <span className={`block truncate text-[15px] ${TEXTO}`}>{m.nome}</span>
                  <span className={`block text-[12px] font-light ${m.ativou ? APOIO : 'text-amber-700'}`}>
                    {m.ativou ? (m.papel === 'corretor' ? 'Corretor' : m.papel === 'gerente' ? 'Gerente' : 'Dono') : 'Ainda não ativou a conta'}
                  </span>
                </span>
                <span className={`hidden @2xl:block text-right text-[14px] tabular-nums ${APOIO}`}>{m.visitas}</span>
                <span className={`hidden @2xl:block text-right text-[14px] tabular-nums ${APOIO}`}>{m.propostas}</span>
                <span className={`hidden @2xl:block text-right text-[14px] tabular-nums ${APOIO}`}>{m.vendas}</span>
                <span className={`text-right text-[15px] font-semibold tabular-nums ${TEXTO}`}>{pts(m.pontos)}</span>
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

  const caixa = 'mt-0.5 size-4 shrink-0 accent-[#0056B3]';
  return (
    <Modal rotulo="Meu perfil" onFechar={onFechar}>
      <header className={`flex items-start justify-between gap-3 px-6 py-5 border-b ${LINHA}`}>
        <div>
          <span className={ROTULO}>Conta</span>
          <h2 className={`m-0 ${DISPLAY} font-normal text-[26px] leading-tight ${TEXTO}`}>Meu perfil</h2>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className={`size-9 inline-flex items-center justify-center ${APOIO} hover:text-[#0A0A0A] hover:bg-[#F5F5F5] ${FOCO}`}><X size={18} strokeWidth={1.5} /></button>
      </header>
      <div className="p-6 flex flex-col gap-6">
        <div className="flex items-center gap-5">
          <Avatar nome={nome} url={remover ? null : previa} destaque tamanho="size-20" />
          <div className="flex flex-col items-start gap-3">
            <button type="button" onClick={() => input.current?.click()} className={BTN_PEQ_CONTORNO}><Camera size={14} aria-hidden /> {previa && !remover ? 'Trocar foto' : 'Enviar foto'}</button>
            {(previa || perfil.foto_path) && !remover && (
              <button type="button" onClick={() => { setRemover(true); setArquivo(null); setPrevia(null); }} className={`text-[13px] underline underline-offset-2 ${APOIO} hover:text-[#0A0A0A] ${FOCO}`}>Remover foto</button>
            )}
          </div>
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={escolher} />
        </div>
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-3">
          <legend className={`mb-3 text-[12px] tracking-[0.15em] uppercase font-semibold ${APOIO}`}>Nos rankings e campanhas</legend>
          <label className={`flex items-start gap-3 text-[14px] ${TEXTO}`}>
            <input type="checkbox" className={caixa} checked={autNome} onChange={e => setAutNome(e.target.checked)} />
            Mostrar meu nome (sem autorização, aparecem só as iniciais).
          </label>
          <label className={`flex items-start gap-3 text-[14px] ${TEXTO}`}>
            <input type="checkbox" className={caixa} checked={autFoto} onChange={e => setAutFoto(e.target.checked)} />
            Mostrar minha foto para outros corretores.
          </label>
        </fieldset>
        {erro && <Falha texto={erro} />}
        <div className="flex gap-3">
          <button type="button" onClick={onFechar} className={`${BTN_CONTORNO} flex-1`}>Cancelar</button>
          <button type="button" onClick={salvar} disabled={salvando} className={`${BTN_PRETO} flex-1`}>
            {salvando && <Loader2 size={16} className="animate-spin" aria-hidden />} Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}
