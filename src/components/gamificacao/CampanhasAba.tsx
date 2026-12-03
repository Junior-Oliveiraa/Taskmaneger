import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, House, Info, Loader2, Megaphone, Plus, RefreshCw, Trash, User, Users, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { nomeProprio } from '../../lib/gamCorretor';
import { usePermissoes } from '../../lib/permissoes';
import {
  avaliarCampanha, CICLO, diasAte, FASE, passoDoCiclo,
  type EtapaId, type Meta, type PremioPos, type Prontidao, type SecaoId,
} from '../../lib/gamCampanha';
import ConfirmModal from '../ConfirmModal';
import CampanhaEditor, { Campanha, Tipo } from './CampanhaEditor';
import ControleSegmentado from '../ControleSegmentado';
import { TIPO_LABEL } from './RankingsAba';
import { Aviso as AvisoUi, BOTAO, BOTAO_PRIMARIO, CARD, CARTAO, FOCO, formaChevron, PONTA_CHEVRON, useDestaque, Vazio } from './ui';
import type { FocoGamificacao } from '../../lib/gamificacao';

// Aba Campanhas e regras do menu Gamificação (etapa 4b). Fases, bônus,
// classificação e ganhadores são do banco; aqui só se cadastra, acompanha e
// dispara as ações (ativar, resultado prévio, publicar ganhadores). Rascunhos
// mostram a prontidão (lib/gamCampanha) e abrem direto no editor.

export { FASE };

interface Linha { posicao: number; nome: string; imobiliaria: string | null; pontos: number; vendas: number; propostas: number }
interface Ganhador { tipo: Tipo; posicao: number; pontos: number; pontos_premio: number | null; participante_id: string | null; gam_premios: { nome: string } | null; gam_participantes: { nome: string } | null; gam_imobiliarias: { nome: string } | null }
interface Contestacao {
  id: string; mensagem: string; resposta: string | null; situacao: 'aberta' | 'respondida' | 'aprovada' | 'reprovada'; criado_em: string;
  campanha_id: string | null; gam_participantes: { nome: string } | null; gam_campanhas: { nome: string } | null;
}
type Filtro = 'ativas' | 'apuracao' | 'rascunhos' | 'encerradas';
/** Onde a campanha aberta deve rolar e destacar (vindo de uma pendência). */
type FocoDetalhe = 'acao' | 'contestacoes';
type Tela = { modo: 'lista' } | { modo: 'editar'; id: string | null; secao?: SecaoId | null } | { modo: 'ver'; id: string; foco?: FocoDetalhe };

/** Ação que a campanha espera da equipe na fase atual. */
const ACAO_FASE: Record<string, string> = { apuracao: 'Publicar o resultado prévio', aguardando_publicacao: 'Publicar os ganhadores' };

/** Pendências da campanha para a equipe resolver (faixa do cartão e contador do filtro). */
function pendenciasCampanha(c: Campanha, contestacoesAbertas: number): string[] {
  const p: string[] = [];
  if (ACAO_FASE[c.fase_campanha]) p.push(ACAO_FASE[c.fase_campanha]);
  if (contestacoesAbertas) p.push(contestacoesAbertas === 1 ? '1 contestação aguardando resposta' : `${contestacoesAbertas} contestações aguardando resposta`);
  return p;
}

/** Onde resolver primeiro: com contestação aberta, os ganhadores só saem depois de respondê-las. */
function focoDaCampanha(c: Campanha, contestacoesAbertas: number): FocoDetalhe {
  return ACAO_FASE[c.fase_campanha] && !(c.fase_campanha === 'aguardando_publicacao' && contestacoesAbertas) ? 'acao' : 'contestacoes';
}

const FILTRO_FASES: Record<Filtro, string[]> = {
  ativas: ['agendada', 'ativa'],
  apuracao: ['apuracao', 'contestacao', 'aguardando_publicacao'],
  rascunhos: ['rascunho'],
  encerradas: ['encerrada'],
};
const FILTRO_LABEL: Record<Filtro, string> = { ativas: 'Ativas', apuracao: 'Em apuração', rascunhos: 'Rascunhos', encerradas: 'Encerradas' };
const FILTRO_VAZIO: Record<Filtro, [string, string]> = {
  ativas: ['Nenhuma campanha ativa', 'Campanhas ativadas aparecem aqui até o fim do período.'],
  apuracao: ['Nada em apuração', 'Depois do fim, a campanha passa por resultado prévio e contestação antes dos ganhadores.'],
  rascunhos: ['Nenhum rascunho', 'Crie uma campanha com público, regras de bônus, prêmios e regulamento.'],
  encerradas: ['Nenhuma campanha encerrada', 'Resultados e ganhadores ficam guardados aqui.'],
};

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
const dataCurta = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const cartao = CARTAO;
const botao = BOTAO;
const um = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);
const emDias = (n: number) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);

/** Linha de prazo ao lado da fase: o que vem a seguir e quando. */
function prazoDaFase(c: Campanha): { texto: string; alerta: boolean } | null {
  switch (c.fase_campanha) {
    case 'rascunho': {
      if (!c.inicio) return null;
      const d = diasAte(c.inicio);
      return d < 0 ? { texto: `Início previsto em ${dataCurta(c.inicio)} já passou`, alerta: true } : { texto: `Início previsto ${emDias(d)}`, alerta: d <= 7 };
    }
    case 'agendada': return { texto: `Começa ${emDias(diasAte(c.inicio))}`, alerta: false };
    case 'ativa': { const d = diasAte(c.fim); return { texto: `Termina ${emDias(d)}`, alerta: d <= 7 }; }
    // Apuração e publicação: a ação aparece na faixa de pendências do cartão.
    case 'contestacao': return c.contestacao_ate ? { texto: `Contestação até ${dataCurta(c.contestacao_ate)}`, alerta: false } : null;
    case 'encerrada': return c.ganhadores_em ? { texto: `Ganhadores publicados em ${dataCurta(c.ganhadores_em)}`, alerta: false } : null;
    default: return null;
  }
}

// Linha do tempo do ciclo em chevrons (setas encaixadas; forma em ui.tsx).
// Diferente da barra do período: aqui são fases discretas, não tempo corrido.
const PONTA = PONTA_CHEVRON;

function CicloChevron({ passo, encerrada }: { passo: number; encerrada: boolean }) {
  return (
    <ol aria-label="Ciclo da campanha" className="flex rounded-md overflow-hidden">
      {CICLO.map((nome, i) => {
        const feito = i < passo || (encerrada && i === passo);
        const atual = i === passo && !encerrada;
        return (
          <li
            key={nome}
            aria-current={i === passo ? 'step' : undefined}
            style={{ clipPath: formaChevron(i, CICLO.length), marginLeft: i === 0 ? 0 : -(PONTA - 3) }}
            className={`min-w-0 h-8 flex items-center justify-center gap-1.5 text-caption transition-colors ${
              i === 0 ? 'pl-3' : 'pl-5'} ${i === CICLO.length - 1 ? 'pr-3' : 'pr-5'} ${
              atual ? 'flex-[1.5] bg-blue-500/25 text-zinc-50 font-medium'
                : feito ? 'flex-1 bg-blue-500/10 text-blue-200'
                : 'flex-1 bg-[#1a1a1d] text-zinc-500'}`}
          >
            {feito && <Check size={12} strokeWidth={2.5} aria-hidden className="shrink-0" />}
            <span className="truncate">{nome}</span>
            {feito && <span className="sr-only"> (concluída)</span>}
          </li>
        );
      })}
    </ol>
  );
}

const TIPO_ICONE: Record<Tipo, typeof User> = { autonomos: User, corretores: Users, imobiliarias: House };

/** Quanto do período já passou (hoje conta como dia corrido). */
function tempoDecorrido(c: Campanha): { pct: number; texto: string; cor: string; alerta: boolean } {
  if (!c.inicio || !c.fim) return { pct: 0, texto: 'Sem período', cor: 'bg-zinc-600', alerta: false };
  const total = diasAte(c.fim) - diasAte(c.inicio) + 1;
  const corridos = Math.min(total, Math.max(0, 1 - diasAte(c.inicio)));
  const faltam = total - corridos;
  const pct = total > 0 ? (corridos / total) * 100 : 0;
  const naoComecou = corridos === 0;
  const terminou = faltam === 0;
  // Só alerta em campanha valendo: rascunho ainda não pontua.
  const valendo = !!c.ativada_em && !naoComecou && !terminou;
  const alerta = valendo && (faltam <= 7 || faltam / total <= 0.15);
  const texto = naoComecou
    ? `Começa ${emDias(diasAte(c.inicio))} · ${total} dias`
    : terminou ? `Período encerrado · ${total} dias`
    : `${faltam === 1 ? 'Falta 1 dia' : `Faltam ${faltam} dias`} · ${Math.round(pct)}% decorrido`;
  const cor = !c.ativada_em || terminou ? 'bg-zinc-500' : alerta ? 'bg-amber-400' : 'bg-blue-500';
  return { pct, texto, cor, alerta };
}

export default function CampanhasAba({ foco }: { foco?: FocoGamificacao | null }) {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [campanhas, setCampanhas] = useState<Campanha[]>([]);
  const [contestacoes, setContestacoes] = useState<Contestacao[]>([]);
  const [prontidoes, setProntidoes] = useState<Record<string, Prontidao>>({});
  const [nomeEmp, setNomeEmp] = useState<Map<string, string>>(new Map());
  const [tela, setTela] = useState<Tela>({ modo: 'lista' });
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const [excluir, setExcluir] = useState<Campanha | null>(null);

  async function carregar() {
    const [c, k, emp] = await Promise.all([
      supabase.from('gam_campanhas').select('*, fase_campanha').order('inicio', { ascending: false }),
      supabase.from('gam_contestacoes')
        .select('id, mensagem, resposta, situacao, criado_em, campanha_id, gam_participantes(nome), gam_campanhas(nome)')
        .order('situacao').order('criado_em', { ascending: false }).limit(200),
      supabase.rpc('gam_empreendimentos'),
    ]);
    const erro = [c, k, emp].find(r => r.error)?.error;
    if (erro) setAviso(erro.message);
    const lista = (c.data ?? []) as Campanha[];
    setCampanhas(lista);
    setContestacoes(((k.data ?? []) as any[]).map(x => ({ ...x, gam_participantes: um(x.gam_participantes), gam_campanhas: um(x.gam_campanhas) })));
    setNomeEmp(new Map(((emp.data ?? []) as { id: string; nome: string }[]).map(e => [e.id, e.nome])));

    // Prontidão dos rascunhos: precisa das regras de cada um.
    const rascunhos = lista.filter(x => x.fase_campanha === 'rascunho');
    if (rascunhos.length) {
      const ids = rascunhos.map(x => x.id);
      const [mt, pp, pts] = await Promise.all([
        supabase.from('gam_campanha_metas').select('campanha_id, etapa, quantidade, janela, bonus, saldo').in('campanha_id', ids),
        supabase.from('gam_campanha_premios').select('campanha_id, tipo, posicao, premio_id, pontos').in('campanha_id', ids),
        supabase.from('gam_campanha_pontos').select('campanha_id, visita, proposta, venda').in('campanha_id', ids),
      ]);
      const de = <T,>(rows: any[] | null, id: string) => ((rows ?? []) as any[]).filter(r => r.campanha_id === id) as T[];
      setProntidoes(Object.fromEntries(rascunhos.map(r => [r.id, avaliarCampanha({
        ...r,
        metas: de<Meta>(mt.data, r.id),
        premiosPos: de<PremioPos>(pp.data, r.id),
        // Sem ponto padrão: vale o maior ponto da etapa entre os empreendimentos da campanha.
        etapas: de<{ visita: number; proposta: number; venda: number }>(pts.data, r.id).reduce(
          (m, x) => ({ visita: Math.max(m.visita, x.visita), em_analise: Math.max(m.em_analise, x.proposta), venda: Math.max(m.venda, x.venda) }),
          { visita: 0, em_analise: 0, venda: 0 } as Record<EtapaId, number>),
      })])));
    } else setProntidoes({});
    setCarregando(false);
  }

  useEffect(() => { carregar(); }, []);

  const contagem = useMemo(() => {
    const n = { ativas: 0, apuracao: 0, rascunhos: 0, encerradas: 0 } as Record<Filtro, number>;
    for (const c of campanhas) for (const f of Object.keys(FILTRO_FASES) as Filtro[]) if (FILTRO_FASES[f].includes(c.fase_campanha)) n[f]++;
    return n;
  }, [campanhas]);

  const abertasDe = (id: string) => contestacoes.filter(k => k.campanha_id === id && k.situacao === 'aberta').length;
  const filtroDe = (c: Campanha) => (Object.keys(FILTRO_FASES) as Filtro[]).find(f => FILTRO_FASES[f].includes(c.fase_campanha)) ?? 'ativas';
  /** Campanhas com algo para a equipe resolver, por filtro (selo no filtro). */
  const pendentesPorFiltro = useMemo(() => {
    const n = { ativas: 0, apuracao: 0, rascunhos: 0, encerradas: 0 } as Record<Filtro, number>;
    for (const c of campanhas) if (pendenciasCampanha(c, abertasDe(c.id)).length) n[filtroDe(c)]++;
    return n;
  }, [campanhas, contestacoes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Vindo de uma pendência do Painel: com uma campanha só, abre direto nela, no
  // ponto a resolver; com várias, filtra e destaca a primeira da lista.
  const focoAplicado = useRef(false);
  const [destacarLista, setDestacarLista] = useState<'cartao' | 'extrato' | null>(null);
  useEffect(() => {
    if (carregando || !foco || focoAplicado.current) return;
    focoAplicado.current = true;
    if (foco !== 'campanhas_acao' && foco !== 'contestacoes') return;
    const alvo = foco === 'campanhas_acao'
      ? campanhas.filter(c => ACAO_FASE[c.fase_campanha])
      : campanhas.filter(c => abertasDe(c.id) > 0);
    const extrato = foco === 'contestacoes' && contestacoes.some(k => !k.campanha_id && k.situacao === 'aberta');
    if (alvo.length === 1 && !extrato) {
      setTela({ modo: 'ver', id: alvo[0].id, foco: foco === 'contestacoes' ? 'contestacoes' : focoDaCampanha(alvo[0], abertasDe(alvo[0].id)) });
      return;
    }
    if (alvo.length) setFiltro(filtroDe(alvo[0]));
    setDestacarLista(alvo.length ? 'cartao' : extrato ? 'extrato' : null);
  }, [carregando]); // eslint-disable-line react-hooks/exhaustive-deps
  const refExtrato = useDestaque<HTMLDivElement>(destacarLista === 'extrato');

  async function confirmarExclusao() {
    const c = excluir!;
    setExcluir(null);
    const { error } = await supabase.from('gam_campanhas').delete().eq('id', c.id);
    setAviso(error ? error.message : `"${c.nome}" excluída.`);
    await carregar();
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const Aviso = <AvisoUi texto={aviso} onFechar={() => setAviso('')} />;
  const abrir = (c: Campanha, secao?: SecaoId, focoDet?: FocoDetalhe) =>
    setTela(c.fase_campanha === 'rascunho' && podeEditar ? { modo: 'editar', id: c.id, secao } : { modo: 'ver', id: c.id, foco: focoDet });

  if (tela.modo === 'editar') {
    return (
      <div className="flex flex-col gap-4">
        {Aviso}
        <CampanhaEditor
          key={tela.id ?? 'nova'}
          campanha={tela.id ? campanhas.find(c => c.id === tela.id) ?? null : null}
          secaoInicial={tela.secao}
          onVoltar={() => {
            const c = tela.id ? campanhas.find(x => x.id === tela.id) : null;
            setTela(c && c.fase_campanha !== 'rascunho' ? { modo: 'ver', id: c.id } : { modo: 'lista' });
          }}
          onSalvo={async (id, msg, secao) => { await carregar(); setAviso(msg); setTela({ modo: 'editar', id, secao }); }}
          onAtivado={async (id, msg) => { await carregar(); setAviso(msg); setTela({ modo: 'ver', id }); }}
        />
      </div>
    );
  }

  if (tela.modo === 'ver') {
    const c = campanhas.find(x => x.id === tela.id);
    if (!c) return <button type="button" onClick={() => setTela({ modo: 'lista' })} className="self-start text-body text-zinc-400 hover:text-zinc-200">← Campanhas</button>;
    return (
      <div className="flex flex-col gap-4">
        {Aviso}
        <Detalhe
          key={c.id}
          foco={tela.foco}
          campanha={c}
          nomeEmp={nomeEmp}
          podeEditar={podeEditar}
          contestacoes={contestacoes.filter(k => k.campanha_id === c.id)}
          onVoltar={() => setTela({ modo: 'lista' })}
          onEditar={() => setTela({ modo: 'editar', id: c.id })}
          onAviso={setAviso}
          onRecarregar={carregar}
        />
      </div>
    );
  }

  // Contestação de campanha fica só dentro da campanha. Aqui, só as do extrato
  // (sem campanha), e apenas se houver alguma.
  const doExtrato = contestacoes.filter(k => !k.campanha_id);
  const abertas = doExtrato.filter(k => k.situacao === 'aberta').length;
  // Abre sempre em Ativas, mesmo vazia; o usuário troca de filtro se quiser.
  const filtroAtual: Filtro = filtro ?? 'ativas';
  const visiveis = campanhas.filter(c => FILTRO_FASES[filtroAtual].includes(c.fase_campanha));
  const primeiraPendente = destacarLista === 'cartao'
    ? visiveis.find(c => pendenciasCampanha(c, abertasDe(c.id)).length)?.id ?? null
    : null;

  return (
    <div className="flex flex-col gap-5">
      {Aviso}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ControleSegmentado<Filtro>
          ariaLabel="Filtrar campanhas por situação"
          opcoes={(Object.keys(FILTRO_LABEL) as Filtro[]).map(f => ({ id: f, label: FILTRO_LABEL[f], contagem: contagem[f], alerta: pendentesPorFiltro[f] }))}
          valor={filtroAtual}
          onChange={setFiltro}
        />
        {podeEditar && (
          <button type="button" className={BOTAO_PRIMARIO} onClick={() => setTela({ modo: 'editar', id: null })}>
            <Plus size={14} aria-hidden /> Nova campanha
          </button>
        )}
      </div>

      {visiveis.length === 0 ? (
        <div className={CARD}>
          <Vazio icone={Megaphone} titulo={FILTRO_VAZIO[filtroAtual][0]} texto={campanhas.length === 0 ? FILTRO_VAZIO.rascunhos[1] : FILTRO_VAZIO[filtroAtual][1]} />
        </div>
      ) : (
        // Duas colunas só quando cada cartão tem ao menos 46rem: abaixo disso o
        // layout do cartão (capa ao lado das informações) se desfaria.
        <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,46rem),1fr))]">
          {visiveis.map(c => (
            <CartaoCampanha
              key={c.id}
              campanha={c}
              prontidao={prontidoes[c.id]}
              nomeEmp={nomeEmp}
              contestacoesAbertas={contestacoes.filter(k => k.campanha_id === c.id && k.situacao === 'aberta')}
              podeEditar={podeEditar}
              destacar={c.id === primeiraPendente}
              onAbrir={(secao, focoDet) => abrir(c, secao, focoDet)}
              onExcluir={() => setExcluir(c)}
            />
          ))}
        </div>
      )}

      {doExtrato.length > 0 && (
        <div ref={refExtrato} className="rounded-2xl">
          <Contestacoes
            titulo="Contestações do extrato"
            abertas={abertas}
            lista={doExtrato}
            podeEditar={podeEditar}
            onAviso={setAviso}
            onRecarregar={carregar}
          />
        </div>
      )}

      <ConfirmModal
        isOpen={!!excluir}
        title="Excluir campanha"
        message={excluir ? `Excluir o rascunho "${excluir.nome}"?` : ''}
        confirmText="Excluir"
        onConfirm={confirmarExclusao}
        onCancel={() => setExcluir(null)}
      />
    </div>
  );
}

/**
 * Cartão da campanha. Na lista, com ação e prontidão; com `detalhe` (tela da
 * campanha aberta), as mesmas informações com banner menor e sem a ação.
 */
function CartaoCampanha({ campanha: c, prontidao: p, nomeEmp, contestacoesAbertas, podeEditar, onAbrir, onExcluir, detalhe, destacar = false }: {
  campanha: Campanha; prontidao?: Prontidao; nomeEmp: Map<string, string>; contestacoesAbertas: Contestacao[]; podeEditar: boolean;
  onAbrir: (secao?: SecaoId, foco?: FocoDetalhe) => void; onExcluir: () => void; detalhe?: { aceites: number };
  /** Rola até o cartão e o destaca (pendência aberta pelo Painel). */
  destacar?: boolean;
}) {
  const nAbertas = contestacoesAbertas.length;
  const pend = pendenciasCampanha(c, nAbertas);
  const refCartao = useDestaque<HTMLElement>(destacar);
  const rascunho = c.fase_campanha === 'rascunho';
  const prazo = prazoDaFase(c);
  const passo = passoDoCiclo(c.fase_campanha);
  const fase = FASE[c.fase_campanha];
  const empreendimentos = c.empreendimentos === null ? 'Todos' : c.empreendimentos.map(id => nomeEmp.get(id) ?? id).join(', ') || 'Nenhum';
  const tempo = tempoDecorrido(c);
  const acaoTexto = rascunho ? (podeEditar ? 'Revisar e ativar' : 'Ver rascunho') : 'Abrir campanha';
  const barras = p ? [
    ...Array(p.prontos).fill('bg-blue-500'),
    ...Array(p.bloqueios).fill('bg-red-400'),
    ...Array(p.recomendacoes).fill('bg-zinc-700'),
  ] : [];

  return (
    <article ref={refCartao} aria-labelledby={`campanha-${c.id}`} className={`${CARD} @container overflow-hidden flex flex-col ${pend.length ? '!border-amber-500/30' : ''}`}>
      {/* Pendências da equipe: contador + o que fazer + atalho para o ponto exato. */}
      {pend.length > 0 && (
        <div role="status" className="flex items-center gap-3 px-5 py-2.5 border-b border-amber-500/20 bg-amber-500/[0.07]">
          <span className="shrink-0 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-caption font-semibold tabular-nums text-amber-200"
            aria-label={`${pend.length} pendência${pend.length > 1 ? 's' : ''}`}>
            {pend.length}
          </span>
          <span className="flex-1 min-w-0 text-body font-medium text-amber-200">{pend.join(' · ')}</span>
          {!detalhe && (
            <button type="button" onClick={() => onAbrir(undefined, focoDaCampanha(c, nAbertas))}
              className={`shrink-0 rounded text-body font-medium text-amber-300 hover:text-amber-100 transition-colors ${FOCO}`}>
              Resolver
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col @min-[36rem]:flex-row gap-6 p-5">
        {c.capa_url && (detalhe ? (
          <img src={c.capa_url} alt="" className="w-full @min-[36rem]:w-52 aspect-video self-start shrink-0 rounded-lg border border-zinc-900 object-cover" />
        ) : (
          <button type="button" onClick={() => onAbrir()} tabIndex={-1} aria-hidden className="w-full aspect-video @min-[36rem]:aspect-auto @min-[36rem]:w-[19.5rem] @min-[36rem]:min-h-[176px] self-stretch shrink-0 overflow-hidden rounded-lg border border-zinc-900">
            <img src={c.capa_url} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`rounded-md border border-white/10 px-2 py-0.5 text-caption font-medium ${fase?.cls ?? 'text-zinc-400'}`}>{fase?.texto ?? c.fase_campanha}</span>
              {prazo && <span className={`text-caption font-medium ${prazo.alerta ? 'text-amber-400' : 'text-zinc-400'}`}>{prazo.texto}</span>}            </div>
            <h3 id={`campanha-${c.id}`} className="mt-2.5 text-heading font-semibold text-zinc-100">
              {detalhe ? c.nome : (
                <button type="button" onClick={() => onAbrir()} className={`rounded text-left hover:text-white hover:underline underline-offset-4 decoration-zinc-600 ${FOCO}`}>{c.nome}</button>
              )}
            </h3>
            {c.descricao && <p className={`mt-0.5 text-body text-zinc-400 ${detalhe ? '' : 'line-clamp-2'}`}>{c.descricao}</p>}
          </div>
          <dl className="grid gap-x-6 gap-y-4 @min-[40rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <dt className="text-caption text-zinc-500">Público</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {c.classificacoes.length === 0 && <span className="text-body text-zinc-500">Ninguém</span>}
                {c.classificacoes.map(t => {
                  const Icone = TIPO_ICONE[t];
                  return (
                    <span key={t} className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-1 text-caption font-medium text-blue-200">
                      <Icone size={12} strokeWidth={1.75} aria-hidden /> {TIPO_LABEL[t]}
                    </span>
                  );
                })}
                {c.imobiliarias !== null && c.classificacoes.some(t => t !== 'autonomos') && (
                  <span className="inline-flex items-center rounded-md border border-white/10 bg-[#1f1f23] px-2 py-1 text-caption font-medium text-zinc-300">
                    {c.imobiliarias.length} imobiliária{c.imobiliarias.length === 1 ? '' : 's'} selecionada{c.imobiliarias.length === 1 ? '' : 's'}
                  </span>
                )}
              </dd>
            </div>
            <div className="min-w-0"><dt className="text-caption text-zinc-500">Empreendimentos</dt><dd className="mt-0.5 text-body text-zinc-200 truncate" title={empreendimentos}>{empreendimentos}</dd></div>
            {detalhe && c.ativada_em && (
              <div className="min-w-0"><dt className="text-caption text-zinc-500">Regulamento</dt><dd className="mt-0.5 text-body text-zinc-200 tabular-nums">{detalhe.aceites} corretor{detalhe.aceites === 1 ? '' : 'es'} aceitou{detalhe.aceites === 1 ? '' : 'ram'}</dd></div>
            )}
          </dl>
        </div>
      </div>

      {/* Período (com o tempo decorrido), prontidão e ação sempre abaixo, na largura toda do cartão. */}
      <div className="px-5 pb-5 flex flex-col gap-4">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-body text-zinc-400">
                Período <span className="ml-1.5 font-medium text-zinc-100 tabular-nums">{dataCurta(c.inicio)} a {dataCurta(c.fim)}</span>
              </span>
              <span className={`text-body font-medium tabular-nums ${tempo.alerta ? 'text-amber-400' : 'text-zinc-300'}`}>{tempo.texto}</span>
            </div>
            <div role="progressbar" aria-label="Tempo decorrido da campanha" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(tempo.pct)} aria-valuetext={tempo.texto}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div className={`h-full rounded-full transition-[width] ${tempo.cor}`} style={{ width: `${tempo.pct}%` }} />
            </div>
          </div>
          {rascunho && p && (
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-body text-zinc-400">Prontidão</span>
                <span className="text-heading font-semibold tabular-nums text-zinc-100">{p.prontos}<span className="text-body font-normal text-zinc-500"> de {p.total}</span></span>
              </div>
              <div role="img" aria-label={`${p.prontos} itens prontos, ${p.bloqueios} bloqueios, ${p.recomendacoes} recomendações`}
                className="mt-2 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${p.total}, minmax(0, 1fr))` }}>
                {barras.map((cls, i) => <span key={i} className={`h-1 rounded-full ${cls}`} />)}
              </div>
              <p className="mt-2 text-caption text-zinc-400">
                {p.bloqueios ? `${p.bloqueios} bloqueio${p.bloqueios > 1 ? 's' : ''}` : 'Pronta para ativar'}
                {p.recomendacoes ? ` · ${p.recomendacoes} recomendaç${p.recomendacoes > 1 ? 'ões' : 'ão'}` : ''}
              </p>
            </div>
          )}
          {!detalhe && <div className="flex items-center gap-2">
            <button type="button" className={`${BOTAO} flex-1`} onClick={() => onAbrir()}>{acaoTexto}</button>
            {rascunho && podeEditar && (
              <button type="button" className={`size-8 [@media(pointer:coarse)]:size-10 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-[#1f1f23] transition-colors ${FOCO}`}
                onClick={onExcluir} aria-label={`Excluir rascunho ${c.nome}`}>
                <Trash size={14} aria-hidden />
              </button>
            )}
          </div>}
      </div>

      {/* Rodapé colado embaixo: cartões lado a lado ficam com a mesma altura. */}
      <div className="mt-auto">
      {rascunho && p && p.pendencias.length > 0 && (
        <ul className="border-t border-zinc-900">
          {p.pendencias.map(x => (
            <li key={x.titulo} className="flex items-center gap-3 px-5 py-2.5 border-b border-zinc-900/70 last:border-0">
              {x.nivel === 'bloqueio'
                ? <AlertCircle size={16} aria-label="Bloqueia ativação" className="shrink-0 text-red-400" />
                : <Info size={16} aria-label="Recomendado" className="shrink-0 text-zinc-500" />}
              <span className="flex-1 min-w-0 text-body"><span className="font-medium text-zinc-100">{x.titulo}</span> <span className="text-zinc-400">{x.detalhe}</span></span>
              {podeEditar && (
                <button type="button" onClick={() => onAbrir(x.secao)} className={`shrink-0 rounded text-body font-medium text-blue-400 hover:text-blue-300 transition-colors ${FOCO}`}>{x.acao}</button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="border-t border-zinc-900 px-5 py-3">
        <CicloChevron passo={passo} encerrada={c.fase_campanha === 'encerrada'} />
      </div>
      </div>
    </article>
  );
}


function Detalhe({ campanha: c, nomeEmp, podeEditar, contestacoes, onVoltar, onEditar, onAviso, onRecarregar, foco }: {
  campanha: Campanha; nomeEmp: Map<string, string>; podeEditar: boolean; contestacoes: Contestacao[];
  onVoltar: () => void; onEditar: () => void; onAviso: (m: string) => void; onRecarregar: () => Promise<void>;
  /** Rola e destaca o botão da ação da fase ou as contestações. */
  foco?: FocoDetalhe;
}) {
  const refAcao = useDestaque<HTMLButtonElement>(foco === 'acao');
  const refContestacoes = useDestaque<HTMLDivElement>(foco === 'contestacoes');
  const [tipo, setTipo] = useState<Tipo>(c.classificacoes[0]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [ganhadores, setGanhadores] = useState<Ganhador[]>([]);
  const [aceites, setAceites] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState<null | { titulo: string; texto: string; rpc: string; ok: (n: any) => string }>(null);
  useEffect(() => {
    if (!c.classificacoes.includes(tipo)) setTipo(c.classificacoes[0]);
  }, [c, tipo]);

  useEffect(() => {
    if (c.fase_campanha === 'rascunho') { setLinhas([]); return; }
    setLinhas(null);
    supabase.rpc('gam_campanha_classificacao', { p_campanha: c.id, p_tipo: tipo }).then(({ data, error }) => {
      if (error) { onAviso(error.message); setLinhas([]); } else setLinhas((data ?? []) as Linha[]);
    });
  }, [c, tipo, onAviso]);

  useEffect(() => {
    (async () => {
      const [g, a] = await Promise.all([
        supabase.from('gam_campanha_ganhadores')
          .select('tipo, posicao, pontos, pontos_premio, participante_id, gam_premios(nome), gam_participantes(nome), gam_imobiliarias(nome)')
          .eq('campanha_id', c.id).order('tipo').order('posicao'),
        supabase.from('gam_campanha_aceites').select('participante_id', { count: 'exact', head: true }).eq('campanha_id', c.id),
      ]);
      setGanhadores(((g.data ?? []) as any[]).map(x => ({ ...x, gam_premios: um(x.gam_premios), gam_participantes: um(x.gam_participantes), gam_imobiliarias: um(x.gam_imobiliarias) })));
      setAceites(a.count ?? 0);
    })();
  }, [c]);

  async function executar() {
    const acao = confirmar!;
    setConfirmar(null);
    setOcupado(true);
    const { data, error } = await supabase.rpc(acao.rpc, { p_campanha: c.id });
    setOcupado(false);
    onAviso(error ? error.message : acao.ok(data));
    await onRecarregar();
  }

  const fase = c.fase_campanha;
  const abertas = contestacoes.filter(k => k.situacao === 'aberta').length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onVoltar} className="text-body text-zinc-400 hover:text-zinc-200">← Campanhas</button>
        {podeEditar && (
          <div className="flex flex-wrap items-center gap-2">
            {ocupado && <Loader2 size={14} className="animate-spin text-zinc-500" />}
            <button type="button" className={botao} onClick={onEditar}>Editar</button>
            {c.ativada_em && fase !== 'encerrada' && (
              <button type="button" className={botao} disabled={ocupado} title="Reaplica as regras aos pontos do período (sem duplicar)" onClick={() => setConfirmar({
                titulo: 'Reprocessar bônus', texto: 'Reaplica as regras aos pontos do período. Bônus já lançados não se repetem.',
                rpc: 'gam_campanha_reprocessar', ok: n => `${n ?? 0} bônus novo(s).`,
              })}><RefreshCw size={14} /> Reprocessar</button>
            )}
            {fase === 'apuracao' && (
              <button ref={refAcao} type="button" className={botao} disabled={ocupado} onClick={() => setConfirmar({
                titulo: 'Publicar resultado prévio',
                texto: c.contestacao_dias > 0
                  ? `Os corretores veem a classificação e têm ${c.contestacao_dias} dia(s) para contestar. Depois do prazo, publique os ganhadores.`
                  : 'Sem prazo de contestação: os ganhadores já podem ser publicados em seguida.',
                rpc: 'gam_campanha_resultado_previo', ok: () => 'Resultado prévio publicado.',
              })}>Publicar resultado prévio</button>
            )}
            {fase === 'aguardando_publicacao' && (
              <button ref={refAcao} type="button" className={botao} disabled={ocupado || abertas > 0} title={abertas ? 'Responda as contestações antes' : undefined} onClick={() => setConfirmar({
                titulo: 'Publicar ganhadores',
                texto: 'Os ganhadores ficam oficiais e os prêmios entram em Resgates para aprovar e entregar. Não dá para desfazer.',
                rpc: 'gam_campanha_publicar_ganhadores', ok: n => `${n ?? 0} ganhador(es) publicado(s). Os prêmios estão em Prêmios e resgates.`,
              })}>Publicar ganhadores</button>
            )}
          </div>
        )}
      </div>

      <CartaoCampanha
        campanha={c}
        nomeEmp={nomeEmp}
        contestacoesAbertas={contestacoes.filter(k => k.situacao === 'aberta')}
        podeEditar={podeEditar}
        onAbrir={() => {}}
        onExcluir={() => {}}
        detalhe={{ aceites }}
      />

      {ganhadores.length > 0 && (
        <section className={`${cartao} p-4 flex flex-col gap-2`}>
          <h3 className="text-heading font-semibold text-zinc-100">Ganhadores</h3>
          <table className="w-full text-body">
            <tbody>
              {ganhadores.map(g => (
                <tr key={`${g.tipo}-${g.posicao}`} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                  <td className="py-1.5 pr-4 text-zinc-500">{TIPO_LABEL[g.tipo]}</td>
                  <td className="py-1.5 pr-4 text-zinc-400 tabular-nums">{g.posicao}º</td>
                  <td className="py-1.5 pr-4 text-zinc-100">
                    {g.tipo === 'imobiliarias' ? nomeProprio(g.gam_imobiliarias?.nome) : g.gam_participantes?.nome}
                    {g.tipo === 'imobiliarias' && <span className="text-caption text-zinc-500"> · recebe: {g.gam_participantes?.nome ?? 'sem dono no CV (entregar manualmente)'}</span>}
                  </td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-zinc-300">{Number(g.pontos).toLocaleString('pt-BR')} pts</td>
                  <td className="py-1.5 text-zinc-300">{g.gam_premios?.nome ?? (g.pontos_premio ? `${g.pontos_premio.toLocaleString('pt-BR')} pontos de troca` : '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {fase !== 'rascunho' && (
        <section className={`${cartao} p-4 flex flex-col gap-3`}>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-heading font-semibold text-zinc-100">Classificação{fase === 'ativa' || fase === 'agendada' ? ' parcial' : ''}</h3>
            {c.classificacoes.length > 1 && (
              <ControleSegmentado<Tipo> ariaLabel="Classificação" opcoes={c.classificacoes.map(t => ({ id: t, label: TIPO_LABEL[t] }))} valor={tipo} onChange={setTipo} />
            )}
          </header>
          {linhas == null ? (
            <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={14} className="animate-spin" /> Calculando…</div>
          ) : linhas.length === 0 ? (
            <p className="text-body text-zinc-500">Ninguém pontuou nesta campanha ainda.</p>
          ) : (
            <table className="w-full text-body">
              <thead>
                <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                  <th className="py-1.5 pr-4 font-medium w-12">#</th>
                  <th className="py-1.5 pr-4 font-medium">{tipo === 'imobiliarias' ? 'Imobiliária' : 'Corretor'}</th>
                  <th className="py-1.5 pr-4 font-medium text-right">Pontos</th>
                  <th className="py-1.5 pr-4 font-medium text-right">Vendas</th>
                  <th className="py-1.5 font-medium text-right">Propostas</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map(l => (
                  <tr key={l.posicao} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                    <td className="py-1.5 pr-4 text-zinc-500 tabular-nums">{l.posicao}º</td>
                    <td className="py-1.5 pr-4 text-zinc-200">{tipo === 'imobiliarias' ? nomeProprio(l.nome) : l.nome}{l.imobiliaria && <span className="text-caption text-zinc-500"> · {nomeProprio(l.imobiliaria)}</span>}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums text-zinc-100">{Number(l.pontos).toLocaleString('pt-BR')}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums text-zinc-400">{l.vendas}</td>
                    <td className="py-1.5 text-right tabular-nums text-zinc-400">{l.propostas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {c.ativada_em && (
        <div ref={refContestacoes} className="rounded-2xl">
          <Contestacoes titulo="Contestações desta campanha" abertas={abertas} lista={contestacoes} podeEditar={podeEditar} onAviso={onAviso} onRecarregar={onRecarregar} />
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirmar}
        title={confirmar?.titulo ?? ''}
        message={confirmar?.texto ?? ''}
        confirmText="Confirmar"
        onConfirm={executar}
        onCancel={() => setConfirmar(null)}
      />
    </div>
  );
}

const SITUACAO_CONTESTACAO: Record<string, { texto: string; cls: string }> = {
  aberta: { texto: 'Aguardando resposta', cls: 'text-amber-400' },
  aprovada: { texto: 'Aprovada', cls: 'text-emerald-400' },
  reprovada: { texto: 'Reprovada', cls: 'text-red-300' },
  respondida: { texto: 'Respondida', cls: 'text-zinc-500' },
};
// Botões chapados da decisão (mesmo padrão da aprovação de tarefas).
const BOTAO_DECISAO = `inline-flex items-center justify-center gap-1.5 h-8 [@media(pointer:coarse)]:h-10 px-3 rounded-lg border text-body font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none ${FOCO}`;

function Contestacoes({ titulo, abertas, lista, podeEditar, onAviso, onRecarregar }: {
  titulo: string; abertas?: number; lista: Contestacao[]; podeEditar: boolean; onAviso: (m: string) => void; onRecarregar: () => Promise<void>;
}) {
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState<string | null>(null);

  async function decidir(k: Contestacao, aprovar: boolean) {
    const texto = (respostas[k.id] ?? '').trim();
    if (!aprovar && !texto) return;
    setEnviando(k.id);
    const { error } = await supabase.rpc('gam_contestacao_decidir', { p_contestacao: k.id, p_aprovar: aprovar, p_resposta: texto || null });
    setEnviando(null);
    if (error) onAviso(error.message);
    else { onAviso(aprovar ? 'Contestação aprovada. O corretor vê a resposta na área dele.' : 'Contestação reprovada. O corretor vê a justificativa na área dele.'); setRespostas(r => ({ ...r, [k.id]: '' })); }
    await onRecarregar();
  }

  // Sem nenhuma contestação: só uma linha discreta, sem card.
  if (lista.length === 0) {
    return (
      <section className="flex flex-wrap items-baseline justify-between gap-2 border-t border-zinc-900 pt-4">
        <h3 className="text-heading font-semibold text-zinc-100">{titulo} <span className="font-normal text-zinc-500">0 em aberto</span></h3>
        <span className="text-caption text-zinc-400">Pedidos de revisão dos corretores aparecem aqui.</span>
      </section>
    );
  }

  return (
    <section className={`${cartao} p-4 flex flex-col gap-3`}>
      <header>
        <h3 className="text-heading font-semibold text-zinc-100">
          {titulo}{abertas !== undefined && <span className={`font-normal ${abertas ? 'text-amber-400' : 'text-zinc-500'}`}> {abertas} em aberto</span>}
        </h3>
        <p className="text-body text-zinc-400">O corretor pede revisão pela área dele. Ao aprovar, corrija o card no Kanban se faltar ponto; para reprovar, escreva a justificativa.</p>
      </header>
      {lista.length === 0 ? (
        <p className="text-body text-zinc-500">Nenhuma contestação.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-900">
          {lista.map(k => (
            <li key={k.id} className="py-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-body text-zinc-100">{k.gam_participantes?.nome ?? '—'}
                  <span className="text-caption text-zinc-500"> · {dataBr(k.criado_em)}{k.gam_campanhas ? ` · ${k.gam_campanhas.nome}` : ''}</span>
                </span>
                <span className={`text-caption font-medium ${SITUACAO_CONTESTACAO[k.situacao]?.cls ?? 'text-zinc-500'}`}>{SITUACAO_CONTESTACAO[k.situacao]?.texto ?? k.situacao}</span>
              </div>
              <p className="text-body text-zinc-300 whitespace-pre-wrap">{k.mensagem}</p>
              {k.resposta && <p className={`text-body text-zinc-400 border-l-2 pl-3 whitespace-pre-wrap ${k.situacao === 'aprovada' ? 'border-emerald-500/50' : k.situacao === 'reprovada' ? 'border-red-500/50' : 'border-zinc-700'}`}>{k.resposta}</p>}
              {podeEditar && k.situacao === 'aberta' && (() => {
                const texto = (respostas[k.id] ?? '').trim();
                const ocupado = enviando === k.id;
                return (
                  <div className="flex flex-col gap-2">
                    <textarea
                      className="min-h-[64px] rounded-lg border border-zinc-800 bg-[#0c0c0e] px-3 py-2 text-body text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
                      aria-label={`Mensagem ao corretor ${k.gam_participantes?.nome ?? ''}`}
                      placeholder="Mensagem ao corretor (opcional para aprovar, obrigatória para reprovar)"
                      value={respostas[k.id] ?? ''}
                      onChange={e => setRespostas(r => ({ ...r, [k.id]: e.target.value }))}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" disabled={ocupado} onClick={() => decidir(k, true)}
                        className={`${BOTAO_DECISAO} border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15`}>
                        {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />} Aprovar
                      </button>
                      <button type="button" disabled={ocupado || !texto} aria-describedby={texto ? undefined : `motivo-reprovar-${k.id}`} onClick={() => decidir(k, false)}
                        className={`${BOTAO_DECISAO} border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/15`}>
                        <X size={14} aria-hidden /> Reprovar
                      </button>
                      {!texto && <span id={`motivo-reprovar-${k.id}`} className="text-caption text-zinc-500">Para reprovar, escreva a justificativa.</span>}
                    </div>
                  </div>
                );
              })()}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
