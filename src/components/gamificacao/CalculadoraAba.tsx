import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import ControleSegmentado from '../ControleSegmentado';
import {
  calcularPremiacao, mediasPorVersao, metaDoMes, metaEmVendas, validarTaxas,
  type Estrategia, type ItemCatalogo, type ResultadoCalculadora, type TaxaConversao,
} from '../../lib/gamCalculadora';
import { fetchMetasComercial, type MetasComercial } from '../../lib/comercialMetas';
import { usePermissoes } from '../../lib/permissoes';
import type { GamificacaoAba } from '../../lib/gamificacao';
import { BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CampoNumero, CARTAO, Carregando, FOCO, formaChevron, PONTA_CHEVRON } from './ui';

// Aba Calculadora de premiação do menu Gamificação, em cinco passos (barra em
// chevron): 1. meta e verba, 2. funil de conversão, 3. pontuação, 4. premiação,
// 5. revisão ("a conta fecha?"). Simulação: só a taxa de conversão de cada
// empreendimento é salva (gam_conversao_empreendimento).
// O VGV médio por venda vem das Tabelas de Vendas (unidades disponíveis, por
// versão); quem não tem acesso ao Comercial não lê a tabela e informa o VGV à
// mão. A meta padrão é a de VGV do Dashboard Comercial (aba Metas) convertida
// em vendas; usar outra mostra um alerta. O catálogo vem de gam_premios.
// Cálculo em src/lib/gamCalculadora.ts.

interface Versao { id: string; nome: string; vgv: number }
interface Empreendimento { id: string; nome: string; versoes: Versao[] }

const PAGINA = 1000;

async function carregarEmpreendimentos(): Promise<Empreendimento[]> {
  const unidades: { project_id: string; versao_id: string | null; valor_tabela: number }[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await supabase.from('sienge_tabela_vendas')
      .select('project_id, versao_id, valor_tabela').eq('situacao', 'disponivel')
      .order('id').range(de, de + PAGINA - 1);
    if (error) throw error;
    unidades.push(...(data ?? []) as any[]);
    if (!data || data.length < PAGINA) break;
  }
  const [pr, ds, vs] = await Promise.all([
    supabase.from('projects').select('id, name, terceiros'),
    supabase.from('sienge_project_display').select('project_id, hidden, sort_order'),
    supabase.from('sienge_tabela_vendas_versoes').select('id, project_id, nome, principal, sort_order'),
  ]);
  const erro = pr.error || ds.error || vs.error;
  if (erro) throw erro;
  const medias = mediasPorVersao(unidades);
  const display = new Map(((ds.data ?? []) as any[]).map(d => [d.project_id, d]));
  return ((pr.data ?? []) as any[])
    .filter(p => !p.terceiros && !display.get(p.id)?.hidden)
    .map(p => ({
      id: p.id as string,
      nome: p.name as string,
      ordem: display.get(p.id)?.sort_order ?? 999,
      versoes: ((vs.data ?? []) as any[])
        .filter(v => v.project_id === p.id && medias.has(v.id))
        .sort((a, b) => Number(b.principal) - Number(a.principal) || (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map(v => ({ id: v.id, nome: v.nome, vgv: medias.get(v.id)!.media })),
    }))
    .filter(p => p.versoes.length > 0)
    .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
    .map(({ ordem, ...p }) => p);
}

/** Taxa de conversão salva de cada empreendimento (gam_conversao_empreendimento). */
async function carregarConversoes(): Promise<Map<string, TaxaConversao>> {
  const { data, error } = await supabase.from('gam_conversao_empreendimento')
    .select('project_id, visita_proposta, proposta_venda');
  if (error) throw error;
  return new Map(((data ?? []) as any[]).map(c => [c.project_id, { vp: Number(c.visita_proposta), ps: Number(c.proposta_venda) }]));
}

const ESTRATEGIAS: { id: Estrategia; label: string; texto: string }[] = [
  { id: 'visitas', label: 'Puxar visitas', texto: 'Metade da verba de pontos vai para visitas.' },
  { id: 'equilibrio', label: 'Equilibrado', texto: 'Cada etapa recebe um terço, na proporção da chance de virar venda.' },
  { id: 'venda', label: 'Premiar a venda', texto: 'Metade da verba de pontos vai para a venda fechada.' },
];

const PASSOS = ['Meta e verba', 'Funil', 'Pontuação', 'Revisão'] as const;

const n = (s: string) => Number(String(s).replace(',', '.')) || 0;
const reais = (v: number, casas = 0) =>
  (v < -0.004 ? '− ' : '') + 'R$ ' + Math.abs(Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const dec = (v: number) => (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const pct = (v: number) => dec(v * 100) + '%';
const pctTxt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const vendas = (k: number) => `${k} ${k === 1 ? 'venda' : 'vendas'}`;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesBr = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const hoje = new Date();
const MES_ATUAL = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;

/** Meta de VGV do Dashboard Comercial ligada ao empreendimento do Orbit. */
function metaDoEmpreendimento(metas: MetasComercial | null, projectId: string | null) {
  const e = metas?.empreendimentos.find(x => x.project_id === projectId);
  return e ? metaDoMes(metas!.valores.get(e.nome), MES_ATUAL) : null;
}

const ROTULO = 'flex flex-col gap-1 text-caption text-zinc-400 flex-[1_1_160px]';
/** Campo que ocupa a largura do card (passo 1). */
const ROTULO_LINHA = 'flex-1 min-w-0 flex flex-col gap-1 text-caption text-zinc-400';
/** Faixa de título do card com altura fixa: com ou sem controle à direita, alinha. */
const CAB_CARD = 'flex items-center justify-between gap-3 min-h-8';

/** Quadro de linhas rótulo/valor usado nos resumos. */
function Resumo({ linhas }: { linhas: [string, string][] }) {
  return (
    <dl className="flex flex-col rounded-xl border border-zinc-900 divide-y divide-zinc-900 text-body">
      {linhas.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 px-4 py-2.5">
          <dt className="text-zinc-400">{k}</dt>
          <dd className="text-zinc-100 font-medium text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
const TH = `${CAB_TABELA} py-2 px-2 text-right first:text-left first:pl-0 last:pr-0`;
const TD = 'py-2.5 px-2 text-right first:text-left first:pl-0 last:pr-0 border-b border-zinc-900';
const AVISO_AMBAR = 'rounded-xl px-4 py-3 bg-amber-500/10 text-body text-amber-200';
const AVISO_AZUL = 'rounded-xl px-4 py-3 bg-blue-500/10 text-body text-blue-200';

/** Etapa do funil: barra com nome e número, cada vez mais estreita. */
const ETAPA = 'flex items-center justify-between gap-3 h-14 px-4 rounded-xl border bg-blue-500/10 border-blue-500/20';

/** Unidade ao lado de um número de pontos ("135 pts"), mais discreta que o número. */
function Pts() {
  return <span className="ml-1 text-caption font-normal text-zinc-500">pts</span>;
}

/** Passagem entre duas etapas do funil, com a taxa de conversão editável. */
function PassoFunil({ valor, onValor, texto, step }: {
  valor: string; onValor: (v: string) => void; texto: string; step: number;
}) {
  return (
    <label className="flex items-center gap-2 py-1 text-caption text-zinc-400">
      <ArrowDown size={14} className="text-zinc-500" aria-hidden />
      <CampoNumero
        className="w-24" classeInput="text-right" min={0} max={100} step={step}
        valor={valor} onValor={onValor} aria-label={`% ${texto}`}
      />
      <span>% {texto}</span>
    </label>
  );
}

/**
 * Funil por pontos (passo 3): o funil da meta (passo 2) com os pontos da
 * estratégia escolhida em cada etapa — quantidade × pontos = total do mês.
 */
function FunilPontos({ res, nome }: { res: ResultadoCalculadora; nome: string }) {
  const [base, setBase] = useState<'meta' | 'venda'>('meta');
  // Por uma venda: as visitas e propostas que, na taxa do funil, levam a uma
  // venda (podem ser fracionadas — é média).
  const porPt = (pts: number, totalPts: number) => (pts > 0 ? totalPts / pts : 0);
  const qtds = base === 'meta'
    ? { visita: res.necessarias, proposta: res.propostas, venda: res.metaVendas }
    : {
      visita: porPt(res.pontos.visita, res.vendaCompleta.visitas),
      proposta: porPt(res.pontos.proposta, res.vendaCompleta.propostas),
      venda: 1,
    };
  const etapas = [
    { nome: 'Visitas', qtd: qtds.visita, pts: res.pontos.visita, largura: 'w-full' },
    { nome: 'Propostas', qtd: qtds.proposta, pts: res.pontos.proposta, largura: 'w-[85%]' },
    { nome: 'Vendas', qtd: qtds.venda, pts: res.pontos.venda, largura: 'w-[70%]' },
  ];
  const total = etapas.reduce((s, e) => s + e.qtd * e.pts, 0);
  return (
    <section aria-label="Funil por pontos" className={`${CARTAO} p-4 flex flex-col gap-3`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex flex-col">
          <h3 className="text-heading font-semibold text-zinc-100">Funil por pontos</h3>
          <span className="text-caption text-zinc-500">
            {nome}, {base === 'meta' ? 'por mês na meta' : 'média para fechar uma venda'}
          </span>
        </span>
        <ControleSegmentado
          ariaLabel="Base do funil por pontos"
          opcoes={[{ id: 'meta', label: 'Meta do mês' }, { id: 'venda', label: 'Uma venda' }]}
          valor={base}
          onChange={id => setBase(id as 'meta' | 'venda')}
        />
      </header>
      <ol className="m-0 p-0 list-none flex flex-col items-center gap-1.5">
        {etapas.map((e, i) => (
          <li key={e.nome} className={`${e.largura} flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
            i === etapas.length - 1 ? 'bg-blue-500/20 border-blue-400/40' : 'bg-blue-500/10 border-blue-500/20'}`}>
            <span className="flex flex-col">
              <span className="text-body text-zinc-200">{e.nome}</span>
              <span className="text-caption text-zinc-500 tabular-nums">
                {res.invalido ? '—' : `${dec(e.qtd)} × ${dec(e.pts)} pts`}
              </span>
            </span>
            <span className="flex flex-col items-end">
              <span className="text-heading font-semibold text-zinc-50 tabular-nums">
                {res.invalido ? '—' : dec(e.qtd * e.pts)}{!res.invalido && <Pts />}
              </span>
              <span className="text-caption text-blue-300 tabular-nums">{res.invalido ? '' : reais(e.qtd * e.pts * res.valorPonto)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-auto flex items-baseline justify-between gap-3 border-t border-zinc-800 pt-3 text-body text-zinc-400">
        {base === 'meta' ? 'Total no mês' : 'Total por venda'}
        <span className="text-right">
          <span className="font-semibold text-zinc-50 tabular-nums">{res.invalido ? '—' : dec(total)}</span>
          {!res.invalido && <Pts />}
          {!res.invalido && <span className="ml-2 text-blue-300 tabular-nums">{reais(total * res.valorPonto)}</span>}
        </span>
      </p>
    </section>
  );
}

type Alerta = 'atencao' | 'erro' | null;

/**
 * Linha do tempo em chevron, no mesmo desenho do ciclo de Campanhas
 * (formaChevron em ui.tsx). Dá para pular para qualquer passo; o atual fica
 * mais largo e em azul, os já vistos com ✓ e um ponto marca pendência.
 */
function BarraPassos({ atual, vistos, alertas, onIr }: {
  atual: number; vistos: Set<number>; alertas: Alerta[]; onIr: (i: number) => void;
}) {
  return (
    <nav aria-label="Passos da calculadora" className="overflow-x-auto no-scrollbar">
      <ol className="flex min-w-[640px] rounded-md overflow-hidden">
        {PASSOS.map((nome, i) => {
          const ativo = i === atual;
          const visto = vistos.has(i) && !ativo;
          const alerta = alertas[i];
          return (
            <li
              key={nome}
              style={{ clipPath: formaChevron(i, PASSOS.length), marginLeft: i === 0 ? 0 : -(PONTA_CHEVRON - 3) }}
              className={`min-w-0 transition-[flex-grow] ${ativo ? 'flex-[1.5]' : 'flex-1'}`}
            >
              <button
                type="button"
                aria-current={ativo ? 'step' : undefined}
                onClick={() => onIr(i)}
                className={`w-full h-8 [@media(pointer:coarse)]:h-10 flex items-center justify-center gap-1.5 text-caption transition-colors ${FOCO} ${
                  i === 0 ? 'pl-3' : 'pl-5'} ${i === PASSOS.length - 1 ? 'pr-3' : 'pr-5'} ${
                  ativo ? 'bg-blue-500/25 text-zinc-50 font-medium'
                    : visto ? 'bg-blue-500/10 text-blue-200 hover:bg-blue-500/15'
                    : 'bg-[#1a1a1d] text-zinc-500 hover:text-zinc-300 hover:bg-[#202024]'}`}
              >
                {visto && <Check size={12} strokeWidth={2.5} aria-hidden className="shrink-0" />}
                <span className="truncate">{i + 1}. {nome}</span>
                {visto && <span className="sr-only"> (visto)</span>}
                {alerta && (
                  <span
                    role="img"
                    className={`size-1.5 shrink-0 rounded-full ${alerta === 'erro' ? 'bg-red-400' : 'bg-amber-400'}`}
                    aria-label={alerta === 'erro' ? 'Com problema' : 'Com aviso'}
                  />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Divisão da verba (passo 3): barra com as fatias pontos / premiação /
 * reserva e, para cada uma, quanto é em reais por venda e no mês da meta.
 */
function DivisaoVerba({ res }: { res: ResultadoCalculadora }) {
  const porVenda = res.verbaPorVenda;
  const fatias = [
    { nome: 'Pontos', fr: res.fracaoPontos, cor: 'bg-blue-500', extra: res.valorPonto > 0 ? `${dec(Math.round(porVenda * res.fracaoPontos / res.valorPonto))} pts por venda` : '' },
    { nome: 'Premiação', fr: res.fracaoExtra, cor: 'bg-emerald-500', extra: '' },
    { nome: 'Reserva', fr: res.reserva, cor: 'bg-zinc-600', extra: '' },
  ];
  // Lê como uma conta: verba total do mês › cada fatia em % e em reais.
  const Seta = () => (
    <li aria-hidden className="shrink-0 self-center text-zinc-600 max-lg:self-start max-lg:ml-6">
      <ArrowRight size={18} className="max-lg:rotate-90" />
    </li>
  );
  return (
    <ol aria-label="Divisão da verba do mês" className="m-0 p-0 list-none flex flex-col lg:flex-row gap-2 lg:items-stretch">
      <li className="flex-1 flex flex-col gap-1 rounded-xl border border-zinc-600/60 bg-zinc-800/60 p-4">
        <span className="text-caption text-zinc-400">Verba total do mês</span>
        <span className="text-title font-semibold text-zinc-50 tabular-nums">{reais(porVenda * res.metaVendas)}</span>
        <span className="text-caption text-zinc-500">{reais(porVenda, 2)} por venda · {vendas(res.metaVendas)}</span>
      </li>
      {fatias.map(x => (
        <Fragment key={x.nome}>
          <Seta />
          <li className="flex-1 flex flex-col gap-1 rounded-xl border border-zinc-700/60 bg-zinc-900/40 p-4">
            <span className="flex items-center gap-2 text-caption text-zinc-400">
              <span className={`inline-block size-2 rounded-full ${x.cor}`} aria-hidden />
              {Math.round(x.fr * 100)}% · {x.nome}
            </span>
            <span className="text-title font-semibold text-zinc-50 tabular-nums">{reais(porVenda * x.fr * res.metaVendas)}</span>
            <span className="text-caption text-zinc-500">
              {reais(porVenda * x.fr, 2)} por venda{x.extra && ` · ${x.extra}`}
            </span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

/** Card de uma estratégia de pontuação (passo 3), escolhível. */
function CardEstrategia({ est, res, ativo, onEscolher }: {
  est: (typeof ESTRATEGIAS)[number]; res: ResultadoCalculadora; ativo: boolean; onEscolher: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onEscolher}
      className={`${CARTAO} p-4 flex flex-col gap-3 text-left transition-colors ${FOCO} ${
        ativo ? '!border-blue-500/60 !bg-blue-500/[0.06]' : 'hover:!border-zinc-700'
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-heading font-semibold text-zinc-100">{est.label}</span>
        {ativo && <span className="inline-flex items-center gap-1 text-caption text-blue-300"><Check size={14} aria-hidden /> Escolhida</span>}
      </span>
      <span className="text-body text-zinc-400">{est.texto}</span>
      <span className="grid grid-cols-3 gap-2">
        {([['Visita', 'cada uma gera', res.pontos.visita], ['Proposta', 'cada uma gera', res.pontos.proposta], ['Venda', 'cada uma gera', res.pontos.venda]] as const).map(([nome, gera, pts]) => (
          <span key={nome} className="flex flex-col [&:not(:first-child)]:border-l [&:not(:first-child)]:border-zinc-800 [&:not(:first-child)]:pl-3">
            <span className="text-body font-semibold text-zinc-100">{nome}</span>
            <span className="text-caption text-zinc-500">{gera}</span>
            <span className="text-title font-semibold text-zinc-50">{res.invalido ? '—' : dec(pts)}{!res.invalido && <Pts />}</span>
            <span className="text-caption text-blue-300">{reais(pts * res.valorPonto, 2)}</span>
          </span>
        ))}
      </span>
      <span className="text-body text-zinc-300">
        Uma venda completa rende cerca de{' '}
        <span className="font-semibold text-zinc-100">
          {res.invalido ? '—' : `${dec(Math.round(res.pontosPorVenda))} pts`}
        </span>
        {!res.invalido && (
          <span className="text-blue-300"> ({reais(res.pontosPorVenda * res.valorPonto, 2)})</span>
        )}
      </span>
      {!res.invalido && (
        <span className="text-caption text-zinc-500">
          Nas visitas {reais(res.vendaCompleta.visitas * res.valorPonto)} · nas propostas{' '}
          {reais(res.vendaCompleta.propostas * res.valorPonto)} · na venda {reais(res.vendaCompleta.venda * res.valorPonto)}
        </span>
      )}
    </button>
  );
}

type Campos = {
  meta: string; vp: string; ps: string; verba: string; verbaTotal: string; vgv: string; pontos: string; metaVisitas: string;
};

/** Valores que a calculadora entrega para a campanha (botão "Usar na campanha"). */
export interface ValoresCalculadora { visita: number; proposta: number; venda: number; valorMeta: number }

/**
 * onIr: abre outra aba da Gamificação (o link para Configurações › Valor do ponto).
 * projetoFixo: empreendimento já escolhido fora (editor de campanha); esconde o filtro.
 * onUsar: mostra o botão que devolve os pontos por etapa e o valor da premiação.
 */
export default function CalculadoraAba({ onIr, projetoFixo, onUsar }: {
  onIr?: (aba: GamificacaoAba) => void;
  projetoFixo?: string;
  onUsar?: (v: ValoresCalculadora) => void;
} = {}) {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const [carregando, setCarregando] = useState(true);
  const [passo, setPasso] = useState(0);
  const [vistos, setVistos] = useState<Set<number>>(new Set([0]));
  const [conversoes, setConversoes] = useState<Map<string, TaxaConversao>>(new Map());
  /** A tabela das taxas ainda não existe (migração pendente). */
  const [semTaxas, setSemTaxas] = useState(false);
  const [erroTaxa, setErroTaxa] = useState('');
  const [salvandoTaxa, setSalvandoTaxa] = useState(false);
  const [avisoTaxa, setAvisoTaxa] = useState('');
  const [semTabela, setSemTabela] = useState(false);
  const [empreendimentos, setEmpreendimentos] = useState<Empreendimento[]>([]);
  const [catalogo, setCatalogo] = useState<ItemCatalogo[]>([]);
  const [metas, setMetas] = useState<MetasComercial | null>(null);
  const [empId, setEmpId] = useState<string | null>(null);
  const [versaoId, setVersaoId] = useState<string | null>(null);
  const [estrategia, setEstrategia] = useState<Estrategia>('visitas');
  const [modoVerba, setModoVerba] = useState<'pct' | 'total'>('pct');
  const [f, setF] = useState<Campos>({
    meta: '2', vp: '', ps: '', verba: '0.1', verbaTotal: '', vgv: '', pontos: '60', metaVisitas: '25',
  });
  /** Valor do ponto que o programa pratica hoje (catálogo), para comparar. */
  const [valorPontoPrograma, setValorPontoPrograma] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const [emps, pr, mt, cv, pn] = await Promise.all([
        carregarEmpreendimentos().catch(() => null),
        supabase.from('gam_premios').select('nome, valor_reais, pontos').order('ordem').order('pontos'),
        // Sem acesso ao Comercial: sem meta padrão e sem alerta.
        fetchMetasComercial().catch(() => null),
        // Tabela ainda não criada (migração pendente): faixa padrão para todos.
        carregarConversoes().catch(() => null),
        supabase.rpc('gam_painel_premios'),
      ]);
      setMetas(mt);
      setSemTaxas(!cv);
      if (cv) setConversoes(cv);
      const cat = ((pr.data ?? []) as any[])
        .map(p => ({ nome: p.nome, custo: Number(p.valor_reais) || 0, pontosHoje: p.pontos }))
        .filter(p => p.custo > 0)
        .sort((a, b) => a.custo - b.custo);
      setCatalogo(cat);
      // Valor do ponto da configuração do programa (gam_config.valor_ponto, via
      // gam_painel_premios): fixo e igual para todos os empreendimentos.
      setValorPontoPrograma(Number(((pn.data ?? []) as any[])[0]?.valor_ponto) || null);
      // Com empreendimento fixo, só ele; sem tabela de vendas dele, VGV manual.
      const lista = projetoFixo ? (emps ?? []).filter(e => e.id === projetoFixo) : emps ?? [];
      if (lista.length === 0) setSemTabela(true);
      else {
        setEmpreendimentos(lista);
        escolher(lista[0], lista[0].versoes[0], mt, cv ?? new Map());
      }
      setCarregando(false);
    })();
  }, []);

  /**
   * Troca empreendimento/versão: a meta volta para a do Dashboard Comercial
   * e o funil para a taxa de conversão salva do empreendimento (vazio se não
   * houver: não existe taxa padrão).
   */
  function escolher(e: Empreendimento, v: Versao, m: MetasComercial | null = metas, cv = conversoes) {
    const mudouEmp = e.id !== empId;
    setEmpId(e.id);
    setVersaoId(v.id);
    setErroTaxa('');
    setAvisoTaxa('');
    const oficial = metaDoEmpreendimento(m, e.id);
    const taxa = cv.get(e.id);
    setF(x => ({
      ...x,
      vgv: String(v.vgv),
      meta: oficial ? String(metaEmVendas(oficial.valor, v.vgv).vendas) : x.meta,
      ...(mudouEmp ? { vp: taxa ? String(taxa.vp) : '', ps: taxa ? String(taxa.ps) : '' } : {}),
    }));
  }

  /** Salva as taxas do funil como a taxa de conversão do empreendimento. */
  async function salvarTaxa() {
    if (!empId) return;
    const taxa = { vp: n(f.vp), ps: n(f.ps) };
    const erro = validarTaxas(taxa);
    if (erro) { setErroTaxa(erro); return; }
    setErroTaxa('');
    setSalvandoTaxa(true);
    const { error } = await supabase.from('gam_conversao_empreendimento').upsert({
      project_id: empId, visita_proposta: taxa.vp, proposta_venda: taxa.ps,
    });
    setSalvandoTaxa(false);
    if (error) { setErroTaxa(error.message); return; }
    setConversoes(m => new Map(m).set(empId, taxa));
    setAvisoTaxa('Taxa de conversão salva.');
  }

  const emp = empreendimentos.find(e => e.id === empId) ?? null;
  // Versões só aparecem quando a média muda entre elas (ex.: Rivage).
  const versoesDistintas = emp && new Set(emp.versoes.map(v => v.vgv)).size > 1 ? emp.versoes : [];

  // Valor do ponto usado: o dos prêmios ativos ou o especificado (único para
  // todos os empreendimentos). Zero = ainda não definido (cálculo inválido).
  const valorPontoUsado = valorPontoPrograma ?? 0;

  // Um resultado por estratégia: o passo 3 compara as três lado a lado.
  const porEstrategia = useMemo(() => {
    const base = {
      meta: n(f.meta), visitaProposta: n(f.vp), propostaVenda: n(f.ps),
      verbaPct: n(f.verba), verbaTotal: modoVerba === 'total' ? n(f.verbaTotal) : null,
      vgv: n(f.vgv), valorPonto: valorPontoUsado, pctPontos: n(f.pontos), pctMetaVisitas: n(f.metaVisitas),
      faixas: [], catalogo,
    };
    return Object.fromEntries(ESTRATEGIAS.map(e => [e.id, calcularPremiacao({ ...base, estrategia: e.id })])) as Record<Estrategia, ResultadoCalculadora>;
  }, [f, modoVerba, catalogo, valorPontoUsado]);
  const r = porEstrategia[estrategia];

  if (carregando) return <Carregando />;

  const set = (k: keyof Campos) => (v: string) => setF(x => ({ ...x, [k]: v }));
  const ir = (i: number) => { setPasso(i); setVistos(s => new Set(s).add(i)); };

  const oficial = emp ? metaDoEmpreendimento(metas, emp.id) : null;
  const metaOficial = oficial ? metaEmVendas(oficial.valor, n(f.vgv)) : null;
  // Compara já com a meta inteira que o cálculo usa (2,5 e 3 dão a mesma conta).
  const metaDiferente = !!metaOficial && metaOficial.vendas > 0 && r.metaVendas !== metaOficial.vendas;
  const oficialFracionada = !!metaOficial && metaOficial.vendas - metaOficial.exata > 0.000001;
  // O funil só depende da meta e das taxas (não do valor do ponto nem da verba).
  const funilOk = r.metaVendas > 0 && r.conversao > 0;
  const taxaSalva = emp ? conversoes.get(emp.id) ?? null : null;
  const taxaAlterada = !!taxaSalva && (Math.abs(n(f.vp) - taxaSalva.vp) > 0.004 || Math.abs(n(f.ps) - taxaSalva.ps) > 0.004);
  const podeSalvarTaxa = !!emp && podeEditar && !semTaxas && (!taxaSalva || taxaAlterada);
  const verbaMes = r.funil.find(l => l.nome === 'Verba de premiação')?.meta ?? 0;
  const vgvMeta = r.funil.find(l => l.nome === 'VGV')?.meta ?? 0;
  const estAtual = ESTRATEGIAS.find(e => e.id === estrategia)!;

  // Passo 3: a mesma regra (estratégia, % de verba, valor do ponto) aplicada a
  // cada empreendimento, com o VGV médio e a taxa de conversão salva dele.
  const pctVerbaEfetivo = vgvMeta > 0 ? verbaMes / vgvMeta * 100 : n(f.verba);
  const comparativo = empreendimentos.map(e => {
    const atual = e.id === empId;
    // O selecionado usa as taxas do funil; os outros, a taxa salva. Sem taxa
    // salva, usa as do funil (marcado na tabela).
    const taxaE = conversoes.get(e.id);
    const taxa = atual || !taxaE ? { vp: n(f.vp), ps: n(f.ps) } : taxaE;
    const vgvE = atual ? n(f.vgv) : e.versoes[0].vgv;
    const res = calcularPremiacao({
      meta: 1, visitaProposta: taxa.vp, propostaVenda: taxa.ps,
      verbaPct: pctVerbaEfetivo, vgv: vgvE, valorPonto: valorPontoUsado,
      pctPontos: n(f.pontos), pctMetaVisitas: n(f.metaVisitas), estrategia, faixas: [], catalogo: [],
    });
    return { id: e.id, nome: e.nome, vgv: vgvE, atual, res, taxa, semTaxa: !taxaE };
  });

  const alertas: Alerta[] = [
    metaDiferente || r.metaVendas < 1 || verbaMes <= 0 ? 'atencao' : null,
    emp && (!taxaSalva || taxaAlterada) ? 'atencao' : null,
    valorPontoUsado <= 0 ? 'atencao' : null,
    !r.invalido && !r.fecha ? 'erro' : null,
  ];

  // ── Passo 1: meta e verba ─────────────────────────────────────────────────
  const passoMetaVerba = (
    // Os dois cards têm a mesma estrutura (título, campo, quadro de 4 linhas,
    // aviso) para ficarem alinhados lado a lado.
    <div className="grid gap-4 xl:grid-cols-2 items-stretch">
      <section aria-label="Meta" className={`${CARTAO} p-4 flex flex-col gap-4`}>
        <header className={CAB_CARD}><h2 className="text-heading font-semibold text-zinc-100">Meta do mês</h2></header>
        <label className={ROTULO_LINHA}>
          Vendas por mês
          <CampoNumero min={1} step={1} valor={f.meta} onValor={set('meta')} />
        </label>
        <Resumo linhas={[
          [`Meta do Dashboard${oficial ? ` (${mesBr(oficial.mes)})` : ''}`,
            !metas ? 'Sem acesso às metas' : oficial ? `${reais(oficial.valor)} de VGV` : 'Sem meta definida'],
          ['Em vendas no VGV médio', metaOficial ? metaOficial.exata.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—'],
          ['Meta usada no cálculo', vendas(r.metaVendas)],
          ['VGV da meta', reais(vgvMeta)],
        ]} />
        {metaDiferente && oficial && metaOficial ? (
          <div role="alert" className={`${AVISO_AMBAR} flex flex-wrap items-center gap-3`}>
            <span className="flex-[1_1_280px]">
              Meta diferente da definida no Dashboard Comercial. A meta de {mesBr(oficial.mes)} é {reais(oficial.valor)} de VGV,
              {' '}{vendas(metaOficial.vendas)} neste VGV médio; o cálculo está usando {r.metaVendas}.
            </span>
            <button type="button" className={BOTAO} onClick={() => setF(x => ({ ...x, meta: String(metaOficial.vendas) }))}>
              Usar a meta do Dashboard
            </button>
          </div>
        ) : oficial && metaOficial && oficialFracionada ? (
          <p role="status" className={AVISO_AZUL}>
            A meta do Dashboard Comercial em {mesBr(oficial.mes)} é {reais(oficial.valor)} de VGV, o que dá{' '}
            {metaOficial.exata.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} vendas no VGV médio. Como não se vende
            fração de unidade, o cálculo usa {vendas(metaOficial.vendas)} ({reais(metaOficial.vendas * n(f.vgv))} de VGV).
          </p>
        ) : null}
        {r.metaArredondada && (
          <p role="status" className={AVISO_AZUL}>
            Não se vende fração de unidade: a meta de {dec(n(f.meta))} foi arredondada para {vendas(r.metaVendas)}.
          </p>
        )}
      </section>

      <section aria-label="Verba" className={`${CARTAO} p-4 flex flex-col gap-4`}>
        <header className={CAB_CARD}>
          <h2 className="text-heading font-semibold text-zinc-100">Verba de premiação</h2>
          <ControleSegmentado
            ariaLabel="Como definir a verba"
            opcoes={[{ id: 'pct', label: '% do VGV da meta' }, { id: 'total', label: 'Valor especificado' }]}
            valor={modoVerba}
            onChange={id => setModoVerba(id as 'pct' | 'total')}
          />
        </header>
        <div className="flex gap-3">
          {modoVerba === 'pct' ? (
            <label className={ROTULO_LINHA}>Verba (% do VGV da meta)<CampoNumero min={0} step={0.01} valor={f.verba} onValor={set('verba')} /></label>
          ) : (
            <label className={ROTULO_LINHA}>Verba total do mês (R$)<CampoNumero min={0} step={500} valor={f.verbaTotal} onValor={set('verbaTotal')} /></label>
          )}
          {semTabela && (
            <label className={ROTULO_LINHA}>VGV médio por venda (R$)<CampoNumero min={0} step={1000} valor={f.vgv} onValor={set('vgv')} /></label>
          )}
        </div>
        <Resumo linhas={[
          ['VGV médio por venda', reais(n(f.vgv))],
          ['Verba total do mês', reais(verbaMes)],
          ['Verba por venda', reais(r.metaVendas ? verbaMes / r.metaVendas : 0)],
          ['% do VGV da meta', `${pctTxt(vgvMeta ? verbaMes / vgvMeta * 100 : 0)}%`],
        ]} />
        {modoVerba === 'total' && n(f.verbaTotal) <= 0 && (
          <p className="text-body text-amber-300">Informe a verba total do mês.</p>
        )}
      </section>
    </div>
  );

  // ── Passo 2: funil ────────────────────────────────────────────────────────
  const passoFunil = (
    <section aria-label="Conversão" className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h2 className="text-heading font-semibold text-zinc-100">Conversão</h2></header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start">
        <figure aria-label="Funil da meta por mês" className="m-0 flex flex-col items-center gap-1">
          <div className={`${ETAPA} w-full`}>
            <span className="text-body text-zinc-300">Visitas</span>
            <span className="text-title font-semibold text-zinc-50">{funilOk ? r.necessarias : '—'}</span>
          </div>
          <PassoFunil valor={f.vp} onValor={set('vp')} texto="das visitas viram proposta" step={0.5} />
          <div className={`${ETAPA} w-[78%]`}>
            <span className="text-body text-zinc-300">Propostas</span>
            <span className="text-title font-semibold text-zinc-50">{funilOk ? r.propostas : '—'}</span>
          </div>
          <PassoFunil valor={f.ps} onValor={set('ps')} texto="das propostas viram venda" step={1} />
          <div className={`${ETAPA} w-[56%] !bg-blue-500/20 !border-blue-400/40`}>
            <span className="text-body text-zinc-200">Vendas <span className="text-caption text-zinc-400">(meta)</span></span>
            <span className="text-title font-semibold text-zinc-50">{r.metaVendas}</span>
          </div>
          <figcaption className="mt-2 text-caption text-zinc-500 text-center">
            Por mês. Visitas e propostas sobem sempre para o inteiro. A meta se altera no passo 1.
          </figcaption>
        </figure>

        <div className="flex flex-col gap-4">
          <dl className="m-0 grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2 rounded-xl border border-blue-500/20 bg-blue-500/10 p-4">
              <dt className="text-caption text-zinc-400">Visitas que viram venda</dt>
              <dd className="m-0 text-display font-semibold text-zinc-50 tabular-nums">{funilOk ? pct(r.conversao) : '—'}</dd>
            </div>
            <div className="flex flex-col gap-2 rounded-xl border border-zinc-700/60 bg-zinc-800/40 p-4">
              <dt className="text-caption text-zinc-400">Taxa salva de {emp?.nome ?? 'empreendimento'}</dt>
              {taxaSalva ? (
                <dd className="m-0 flex flex-col gap-1">
                  <span className="text-display font-semibold text-zinc-50 tabular-nums">
                    {pctTxt(taxaSalva.vp)}%<span className="mx-1.5 text-zinc-500">·</span>{pctTxt(taxaSalva.ps)}%
                  </span>
                  <span className="text-caption text-zinc-500">visita › proposta · proposta › venda</span>
                </dd>
              ) : (
                <dd className="m-0 text-body text-zinc-400">Não configurada</dd>
              )}
            </div>
          </dl>
          {emp && !taxaSalva && (
            <p role="status" className={AVISO_AMBAR}>
              A taxa de conversão de {emp.nome} ainda não foi configurada. Informe as duas taxas no funil
              {semTaxas ? '; o cadastro das taxas ainda não está disponível neste ambiente.'
                : podeEditar ? ' e salve.' : '. Peça a quem edita a Gamificação para salvar.'}
            </p>
          )}
          {emp && taxaAlterada && taxaSalva && (
            <div role="status" className={`${AVISO_AZUL} flex flex-wrap items-center gap-3`}>
              <span className="flex-[1_1_240px]">
                As taxas do funil são diferentes da salva para {emp.nome} ({pctTxt(taxaSalva.vp)}% e {pctTxt(taxaSalva.ps)}%).
              </span>
              <button type="button" className={BOTAO} onClick={() => setF(x => ({ ...x, vp: String(taxaSalva.vp), ps: String(taxaSalva.ps) }))}>
                Voltar à salva
              </button>
            </div>
          )}
          {podeSalvarTaxa && (
            <button type="button" className={`${BOTAO_PRIMARIO} self-start`} disabled={salvandoTaxa} onClick={salvarTaxa}>
              {salvandoTaxa ? 'Salvando…' : `Salvar como taxa de ${emp!.nome}`}
            </button>
          )}
          {erroTaxa && <p role="alert" className="text-body text-red-300">{erroTaxa}</p>}
          {avisoTaxa && !taxaAlterada && <p role="status" className="text-caption text-emerald-400">{avisoTaxa}</p>}
        </div>
      </div>
    </section>
  );

  // ── Passo 3: pontuação ────────────────────────────────────────────────────
  const passoPontuacao = (
    <div className="flex flex-col gap-4">
      <section aria-label="Divisão da verba" className={`${CARTAO} p-4 flex flex-col gap-3`}>
        <header className={`${CAB_CARD} flex-wrap`}>
          <h2 className="text-heading font-semibold text-zinc-100">Divisão da verba</h2>
          <span className="text-caption text-zinc-400">
            Ponto a <span className="font-semibold text-zinc-100">{valorPontoPrograma != null ? reais(valorPontoPrograma, 2) : '—'}</span>,
            igual para todo o programa ·{' '}
            {onIr ? (
              <button type="button" className={`rounded text-blue-300 hover:text-blue-200 underline-offset-2 hover:underline ${FOCO}`} onClick={() => onIr('valor_ponto')}>
                alterar em Configurações › Valor do ponto
              </button>
            ) : 'altera em Configurações › Valor do ponto'}
          </span>
        </header>
        <div className="flex flex-wrap items-end gap-4">
          <label className={`${ROTULO} !flex-[0_0_180px]`}>% da verba em pontos<CampoNumero min={0} max={100} valor={f.pontos} onValor={set('pontos')} /></label>
          <label className={`${ROTULO} !flex-[0_0_180px]`}>% em premiação<CampoNumero min={0} max={100} valor={f.metaVisitas} onValor={set('metaVisitas')} /></label>
          <span className="pb-1.5 text-body text-zinc-400">Reserva {Math.round(r.reserva * 100)}%</span>
        </div>
        <DivisaoVerba res={r} />
        <p className="text-body text-zinc-300">
          {r.invalido ? 'Defina meta, funil, verba e valor do ponto para ver quanto custa uma venda completa.' : (
            <>
              Uma venda completa (com as visitas e propostas que ela pede) consome a parte de pontos de uma venda:{' '}
              <span className="font-semibold text-zinc-100">{reais(r.verbaPorVenda * r.fracaoPontos, 2)}</span>, ou{' '}
              <span className="font-semibold text-zinc-100">{dec(Math.round(r.pontosPorVenda))} pts</span> a {reais(r.valorPonto, 2)}.
              Mudar a estratégia abaixo só muda em que etapa esses pontos são pagos, não o total.
            </>
          )}
        </p>
        {valorPontoPrograma == null && (
          <p role="status" className={AVISO_AMBAR}>Não foi possível ler o valor do ponto da configuração do programa.</p>
        )}
      </section>
      <div className="grid gap-4 lg:grid-cols-3 2xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.15fr)]">
        {ESTRATEGIAS.map(e => (
          <CardEstrategia key={e.id} est={e} res={porEstrategia[e.id]} ativo={e.id === estrategia} onEscolher={() => setEstrategia(e.id)} />
        ))}
        <div className="lg:col-span-3 2xl:col-span-1 flex flex-col">
          <FunilPontos res={r} nome={estAtual.label} />
        </div>
      </div>
      {comparativo.length > 1 && (
        <section aria-label="Mesma regra nos outros empreendimentos" className={`${CARTAO} p-4 flex flex-col gap-3`}>
          <header><h2 className="text-heading font-semibold text-zinc-100">Mesma regra nos outros empreendimentos</h2></header>
          <p className="text-body text-zinc-400">
            {estAtual.label}, {pctTxt(pctVerbaEfetivo)}% do VGV de verba e {reais(valorPontoUsado, 2)} por ponto. Cada empreendimento usa o
            próprio VGV médio e a sua taxa de conversão salva; o selecionado e os que ainda não têm taxa usam as do funil (passo 2).
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-body border-collapse">
              <thead><tr>
                <th className={TH}>Empreendimento</th><th className={TH}>VGV médio</th><th className={TH}>Conversão</th><th className={TH}>Visita</th>
                <th className={TH}>Proposta</th><th className={TH}>Venda</th><th className={TH}>Venda completa</th>
              </tr></thead>
              <tbody>
                {comparativo.map(c => (
                  <tr key={c.id} className={c.atual ? 'bg-blue-500/[0.06]' : ''}>
                    <td className={`${TD} ${c.atual ? 'font-semibold text-zinc-100' : 'text-zinc-200'}`}>{c.nome}{c.semTaxa && !c.atual && <span className="ml-2 text-caption font-normal text-amber-300">sem taxa</span>}</td>
                    <td className={`${TD} text-zinc-400`}>{reais(c.vgv)}</td>
                    <td className={`${TD} text-zinc-400`}>{c.taxa.vp && c.taxa.ps ? `${pctTxt(c.taxa.vp)}% e ${pctTxt(c.taxa.ps)}%` : '—'}</td>
                    <td className={TD}>{c.res.pontos.visita}<Pts /></td>
                    <td className={TD}>{c.res.pontos.proposta}<Pts /></td>
                    <td className={TD}>{c.res.pontos.venda}<Pts /></td>
                    <td className={`${TD} font-semibold text-blue-300`}>{dec(Math.round(c.res.pontosPorVenda))}<Pts /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-caption text-zinc-500">Pontos por etapa. Venda completa = as visitas e propostas que uma venda pede em média, mais a venda.</p>
        </section>
      )}
    </div>
  );

  // ── Passo 4: revisão ──────────────────────────────────────────────────────
  const resumo: { passo: number; itens: [string, string][] }[] = [
    { passo: 0, itens: [
      ['Empreendimento', emp ? emp.nome : '—'],
      ['Meta', `${vendas(r.metaVendas)} (${reais(vgvMeta)} de VGV)`],
      ['Verba do mês', `${reais(verbaMes)}${modoVerba === 'pct' ? ` (${pctTxt(n(f.verba))}% do VGV)` : ''}`],
    ] },
    { passo: 1, itens: [
      ['Funil', `${r.necessarias} visitas → ${r.propostas} propostas → ${vendas(r.metaVendas)}`],
      ['Conversão', `${pctTxt(n(f.vp))}% e ${pctTxt(n(f.ps))}% (${pct(r.conversao)} das visitas)`],
    ] },
    { passo: 2, itens: [
      ['Estratégia', estAtual.label],
      ['Pontos', `visita ${r.pontos.visita} pts, proposta ${r.pontos.proposta} pts, venda ${r.pontos.venda} pts`],
      ['Valor do ponto', reais(r.valorPonto, 2)],
    ] },
  ];
  const passoRevisao = (
    <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-stretch">
      <section aria-label="Resumo" className={`${CARTAO} p-4 flex flex-col gap-3`}>
        <header><h2 className="text-heading font-semibold text-zinc-100">Resumo</h2></header>
        <dl className="flex flex-col divide-y divide-zinc-900 text-body">
          {resumo.map(g => g.itens.map(([k, v], j) => (
            <div key={k} className="flex items-baseline justify-between gap-3 py-2.5">
              <dt className="text-zinc-400 shrink-0">{k}</dt>
              <dd className="flex items-baseline gap-3 text-right text-zinc-100">
                <span>{v}</span>
                {j === 0 && (
                  <button type="button" onClick={() => ir(g.passo)} className={`text-caption text-blue-300 hover:text-blue-200 rounded ${FOCO}`}>
                    Alterar
                  </button>
                )}
              </dd>
            </div>
          )))}
        </dl>
      </section>

      <section aria-label="A conta fecha?" className={`${CARTAO} p-4 flex flex-col gap-3`}>
        <header><h2 className="text-heading font-semibold text-zinc-100">A conta fecha?</h2></header>
        <div className={`flex flex-col gap-0.5 rounded-xl px-4 py-3 ${r.invalido ? 'bg-zinc-500/10 text-zinc-300' : r.fecha ? 'bg-emerald-500/10 text-emerald-300' : 'bg-red-500/10 text-red-300'}`}>
          <span className="text-body font-semibold">
            {r.invalido ? 'Sem dados para calcular'
              : r.fecha ? `Sim: o incentivo se paga com ${pct(r.equilibrioConversao)} das visitas virando venda`
              : `Não: exigiria ${pct(r.equilibrioConversao)} das visitas virando venda`}
          </span>
          {!r.invalido && (
            <span className="text-body text-zinc-200">
              A taxa informada é {pct(r.conversao)}. Nas {r.necessarias} visitas da meta, o equilíbrio está em {dec(Math.ceil(r.equilibrioVendas * 10) / 10)} vendas.
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-body border-collapse">
            <thead><tr><th className={TH}>Se fechar</th><th className={TH}>Verba gerada</th><th className={TH}>Pontos</th><th className={TH}>Premiação</th><th className={TH}>Saldo</th></tr></thead>
            <tbody>
              {r.resultados.map(l => (
                <tr key={l.vendas}>
                  <td className={`${TD} ${l.ehMeta ? 'font-semibold text-zinc-100' : 'text-zinc-200'}`}>
                    {vendas(l.vendas)}{l.ehMeta ? ' (meta)' : ''}
                  </td>
                  <td className={TD}>{reais(l.verba)}</td>
                  <td className={TD}>{reais(l.pontos)}</td>
                  <td className={TD}>{reais(l.extra)}</td>
                  <td className={`${TD} font-semibold ${l.saldo >= -0.5 ? 'text-emerald-400' : 'text-red-300'}`}>{reais(l.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-caption text-zinc-500">
          Considera as visitas da meta, as propostas na taxa informada e a premiação do mês inteira. A verba entra por venda fechada;
          o saldo negativo é o que sairia sem venda que o cubra.
        </p>
      </section>
    </div>
  );

  const conteudo = [passoMetaVerba, passoFunil, passoPontuacao, passoRevisao][passo];

  return (
    <div className="flex flex-col gap-4 tabular-nums">
      {/* Filtro do empreendimento: vale para todos os passos, fora dos cards. */}
      {empreendimentos.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {!projetoFixo && <div className="max-w-full overflow-x-auto no-scrollbar">
            <ControleSegmentado
              ariaLabel="Empreendimento"
              opcoes={empreendimentos.map(e => ({ id: e.id, label: e.nome }))}
              valor={empId}
              onChange={id => { const e = empreendimentos.find(x => x.id === id)!; escolher(e, e.versoes[0]); }}
            />
          </div>}
          {versoesDistintas.length > 0 && (
            <span className="flex items-center gap-2 text-caption text-zinc-500">
              Tabela
              <ControleSegmentado
                ariaLabel="Versão da tabela"
                opcoes={versoesDistintas.map(v => ({ id: v.id, label: v.nome }))}
                valor={versaoId}
                onChange={id => escolher(emp!, versoesDistintas.find(v => v.id === id)!)}
              />
            </span>
          )}
          {emp && (
            <span className="ml-auto text-body text-zinc-400">
              VGV médio por venda: <span className="font-semibold text-zinc-100">{reais(n(f.vgv))}</span>
            </span>
          )}
        </div>
      )}
      {semTabela && (
        <p className="text-body text-amber-300">Sem acesso à Tabela de Vendas. Informe o VGV médio por venda no passo 1.</p>
      )}

      <BarraPassos atual={passo} vistos={vistos} alertas={alertas} onIr={ir} />

      {r.invalido && passo >= 3 && (
        <p className="text-body text-amber-300">Faltam dados: confira meta, verba e VGV no passo 1, as conversões no passo 2 e o valor do ponto no passo 3.</p>
      )}

      <div aria-live="polite">{conteudo}</div>

      <div className="flex items-center justify-between gap-3">
        {passo > 0 ? (
          <button type="button" className={BOTAO} onClick={() => ir(passo - 1)}>
            <ArrowLeft size={14} aria-hidden /> {PASSOS[passo - 1]}
          </button>
        ) : <span />}
        <span className="flex flex-wrap items-center justify-end gap-2">
          {onUsar && (
            <button
              type="button" className={passo === PASSOS.length - 1 ? BOTAO_PRIMARIO : BOTAO} disabled={r.invalido}
              title={r.invalido ? 'Complete meta, funil, verba e valor do ponto' : undefined}
              onClick={() => onUsar({
                visita: r.pontos.visita, proposta: r.pontos.proposta, venda: r.pontos.venda,
                valorMeta: Math.round(r.verbaPorVenda * r.fracaoExtra * r.metaVendas * 100) / 100,
              })}
            >
              <Check size={14} aria-hidden /> Usar na campanha
            </button>
          )}
          {passo < PASSOS.length - 1 && (
            <button type="button" className={BOTAO_PRIMARIO} onClick={() => ir(passo + 1)}>
              Avançar: {PASSOS[passo + 1]} <ArrowRight size={14} aria-hidden />
            </button>
          )}
        </span>
      </div>

      <p className="text-caption text-zinc-500">
        VGV: média do valor de tabela das unidades disponíveis em cada Tabela de Vendas. Simulação: só a taxa de conversão de cada empreendimento é salva.
      </p>
    </div>
  );
}
