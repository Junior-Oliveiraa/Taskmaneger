import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Calculator, Check, ChevronDown, ImagePlus, Info, Loader2, Lock, Minus, Plus, Trash, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { nomeProprio } from '../../lib/gamCorretor';
import { reduzirImagem } from '../../lib/gamificacao';
import { REGULAMENTO_CAMPANHA } from '../../lib/gamRegulamento';
import {
  avaliarCampanha, metasDesproporcionais, FASE,
  type EtapaId, type Janela, type Meta, type Nivel, type PremioPos, type Saldo, type SecaoId, type Tipo,
} from '../../lib/gamCampanha';
import ConfirmModal from '../ConfirmModal';
import SeletorData from '../comercial/SeletorData';
import { ETAPA_LABEL } from './KanbanPeriodosAba';
import CalculadoraAba from './CalculadoraAba';
import ControleSegmentado from '../ControleSegmentado';
import { TIPO_LABEL } from './RankingsAba';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, CampoNumero, CARD, FOCO, LINK, Lista } from './ui';

// Cadastro e revisão de uma campanha (etapa 4b). Seções em acordeão com o
// status de cada uma; "Ativar campanha" só libera sem bloqueios (ver
// lib/gamCampanha). As regras (público, empreendimentos, pontuação, metas, teto)
// travam ao ativar; o banco recusa a alteração. Textos, imagem, prêmios e
// prorrogação do fim continuam editáveis.

export type { Tipo };

export interface Campanha {
  id: string;
  nome: string;
  descricao: string | null;
  capa_url: string | null;
  inicio: string;
  fim: string;
  classificacoes: Tipo[];
  /** Aparece na área do corretor também para quem não está no público (só consulta). */
  mostrar_a_todos: boolean;
  imobiliarias: string[] | null;
  empreendimentos: string[] | null;
  pesos_saldo: Saldo;
  bonus_teto: number | null;
  contestacao_dias: number;
  regulamento: string | null;
  ativada_em: string | null;
  resultado_previo_em: string | null;
  contestacao_ate: string | null;
  ganhadores_em: string | null;
  fase_campanha: string;
}

const TIPOS: Tipo[] = ['autonomos', 'corretores', 'imobiliarias'];
const ETAPAS = Object.keys(ETAPA_LABEL) as EtapaId[];
const SALDO_LABEL: Record<Saldo, string> = { ambos: 'Ranking e troca', ranking: 'Só ranking', troca: 'Só troca' };
const JANELA_LABEL: Record<Janela, string> = { semana: 'na semana', mes: 'no mês', campanha: 'na campanha' };
const ETAPA_PLURAL: Record<EtapaId, string> = { visita: 'visitas', em_analise: 'propostas', venda: 'vendas' };
/** Opções especiais da lista de prêmio por posição. */
const PREMIO_PONTOS = '__pontos';
const PREMIO_NOVO = '__novo';

const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataCurta = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const num = (n: number) => n.toLocaleString('pt-BR');

const NIVEL: Record<Nivel, { tag: string; cor: string }> = {
  ok: { tag: 'Pronto', cor: 'text-zinc-400' },
  bloqueio: { tag: 'Bloqueia ativação', cor: 'text-red-300' },
  recomendado: { tag: 'Recomendado', cor: 'text-zinc-400' },
};

/** Círculo de status da seção: marcado quando pronta; o ícone muda conforme a situação. Discreto: véu leve + contorno. */
function CaixaStatus({ nivel }: { nivel: Nivel | 'travado' }) {
  const estilo = {
    ok: { cls: 'bg-blue-500/15 border-blue-500/40 text-blue-300', Icone: Check },
    bloqueio: { cls: 'bg-red-500/10 border-red-400/35 text-red-300', Icone: X },
    recomendado: { cls: 'border-zinc-700 text-zinc-500', Icone: Minus },
    travado: { cls: 'border-zinc-800 text-zinc-600', Icone: Lock },
  }[nivel];
  return (
    <span aria-hidden className={`size-4 shrink-0 inline-flex items-center justify-center rounded-full border transition-colors ${estilo.cls}`}>
      <estilo.Icone size={nivel === 'travado' ? 9 : 10} strokeWidth={nivel === 'travado' ? 2.25 : 3} />
    </span>
  );
}
const SECOES: { id: SecaoId; titulo: string; regra?: boolean }[] = [
  { id: 'info', titulo: 'Informações' },
  { id: 'publico', titulo: 'Público', regra: true },
  { id: 'empreendimentos', titulo: 'Empreendimentos', regra: true },
  { id: 'regras', titulo: 'Pontuação' },
  { id: 'regulamento', titulo: 'Regulamento' },
];

const ADICIONAR = `self-start inline-flex items-center gap-1 rounded text-body font-medium text-blue-400 hover:text-blue-300 transition-colors ${FOCO}`;
const REMOVER = `size-8 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-[#1f1f23] transition-colors ${FOCO}`;
const MARCA = 'inline-flex items-center gap-2 text-body text-zinc-300';
const CHECK = 'h-4 w-4 accent-blue-600';

/** Pontuação de um empreendimento na campanha (gam_campanha_pontos). */
interface PontosEmp { project_id: string; visita: number; proposta: number; venda: number; valor_meta: number | null }

export default function CampanhaEditor({ campanha, secaoInicial, onVoltar, onSalvo, onAtivado }: {
  campanha: Campanha | null;
  secaoInicial?: SecaoId | null;
  onVoltar: () => void;
  onSalvo: (id: string, msg: string, secao: SecaoId | null) => void;
  onAtivado: (id: string, msg: string) => void;
}) {
  const travada = !!campanha?.ativada_em;
  const premiosTravados = !!campanha?.ganhadores_em;

  const [c, setC] = useState<Omit<Campanha, 'id' | 'ativada_em' | 'resultado_previo_em' | 'contestacao_ate' | 'ganhadores_em' | 'fase_campanha'>>(() => ({
    nome: campanha?.nome ?? '',
    descricao: campanha?.descricao ?? '',
    capa_url: campanha?.capa_url ?? null,
    inicio: campanha?.inicio ?? '',
    fim: campanha?.fim ?? '',
    classificacoes: campanha?.classificacoes ?? ['corretores'],
    mostrar_a_todos: campanha?.mostrar_a_todos ?? false,
    imobiliarias: campanha?.imobiliarias ?? null,
    empreendimentos: campanha?.empreendimentos ?? null,
    pesos_saldo: campanha?.pesos_saldo ?? 'ambos',
    bonus_teto: campanha?.bonus_teto ?? null,
    contestacao_dias: campanha?.contestacao_dias ?? 5,
    // Campanha nova começa com o modelo de regulamento.
    regulamento: campanha ? (campanha.regulamento ?? '') : REGULAMENTO_CAMPANHA,
  }));
  const [metas, setMetas] = useState<Meta[]>([]);
  const [premiosPos, setPremiosPos] = useState<PremioPos[]>([]);
  /** Cadastro rápido de prêmio pela posição. */
  const [novoPremio, setNovoPremio] = useState<{ tipo: Tipo; posicao: number; nome: string; descricao: string; valor: number; foto: Blob | null; previa: string } | null>(null);
  const [erroNovo, setErroNovo] = useState('');
  const [salvandoNovo, setSalvandoNovo] = useState(false);
  const [pontosEmp, setPontosEmp] = useState<PontosEmp[]>([]);
  /** Empreendimentos com pontos já gravados. Em campanha ativa, só os sem pontos podem ser preenchidos (uma vez). */
  const [pontosGravados, setPontosGravados] = useState<Set<string>>(new Set());
  /** Aba do empreendimento na Pontuação e se a calculadora está aberta nela. */
  const [abaEmp, setAbaEmp] = useState<string | null>(null);
  const [calcAberta, setCalcAberta] = useState(false);

  const [empreendimentos, setEmpreendimentos] = useState<{ id: string; nome: string }[]>([]);
  const [imobs, setImobs] = useState<{ id: string; nome: string }[]>([]);
  const [premios, setPremios] = useState<{ id: string; nome: string; valor_reais: number; ativo: boolean }[]>([]);
  /** R$ por ponto (gam_config): converte o bônus das metas em reais. */
  const [valorPonto, setValorPonto] = useState(0.25);
  /** Custo em R$ de um prêmio de posição: valor do catálogo ou pontos × valor do ponto. */
  const custoPos = (p: PremioPos) => (p.pontos ? p.pontos * valorPonto : premios.find(x => x.id === p.premio_id)?.valor_reais ?? 0);

  const [capa, setCapa] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState(campanha?.capa_url ?? '');
  const [buscaImob, setBuscaImob] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [confirmarAtivar, setConfirmarAtivar] = useState(false);
  const [erro, setErro] = useState('');
  const [aberta, setAberta] = useState<SecaoId | null | undefined>(secaoInicial ?? undefined);
  const inputCapa = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const [emp, im, pr, et, mt, pp, pe] = await Promise.all([
        supabase.rpc('gam_empreendimentos'),
        supabase.from('gam_imobiliarias').select('id, nome').eq('no_cv', true).order('nome'),
        supabase.from('gam_premios').select('id, nome, valor_reais, ativo').in('forma', ['campanha', 'ambos']).order('ordem'),
        supabase.from('gam_config').select('valor_ponto').eq('id', 'default').maybeSingle(),
        campanha ? supabase.from('gam_campanha_metas').select('etapa, quantidade, janela, bonus, saldo').eq('campanha_id', campanha.id) : Promise.resolve({ data: [], error: null }),
        campanha ? supabase.from('gam_campanha_premios').select('tipo, posicao, premio_id, pontos').eq('campanha_id', campanha.id).order('posicao') : Promise.resolve({ data: [], error: null }),
        campanha ? supabase.from('gam_campanha_pontos').select('project_id, visita, proposta, venda, valor_meta').eq('campanha_id', campanha.id) : Promise.resolve({ data: [], error: null }),
      ]);
      const e = [emp, im, pr, et, mt, pp, pe].find(r => r.error)?.error;
      if (e) setErro(e.message);
      setEmpreendimentos((emp.data ?? []) as any);
      setImobs((im.data ?? []) as any);
      setPremios((pr.data ?? []) as any);
      setValorPonto(Number((et.data as any)?.valor_ponto) || 0.25);
      setMetas((mt.data ?? []) as Meta[]);
      setPremiosPos((pp.data ?? []) as PremioPos[]);
      setPontosEmp(((pe.data ?? []) as any[]).map(x => ({ ...x, valor_meta: x.valor_meta == null ? null : Number(x.valor_meta) })));
      setPontosGravados(new Set(((pe.data ?? []) as any[]).map(x => x.project_id as string)));
      setCarregando(false);
    })();
  }, [campanha]);

  useEffect(() => () => { if (previa.startsWith('blob:')) URL.revokeObjectURL(previa); }, [previa]);

  const empsDaCampanha = c.empreendimentos ? empreendimentos.filter(e => c.empreendimentos!.includes(e.id)) : empreendimentos;

  // Não há ponto padrão: fora do que a campanha define, a etapa não pontua.
  // Para a prontidão e as metas, vale o maior ponto da etapa entre os empreendimentos.
  const etapas = useMemo(() => {
    const m = { visita: 0, em_analise: 0, venda: 0 } as Record<EtapaId, number>;
    for (const x of pontosEmp) {
      if (!empsDaCampanha.some(e => e.id === x.project_id)) continue;
      m.visita = Math.max(m.visita, x.visita); m.em_analise = Math.max(m.em_analise, x.proposta); m.venda = Math.max(m.venda, x.venda);
    }
    return m;
  }, [pontosEmp, empsDaCampanha]);
  // Saldo do valor da meta: soma do valor da meta dos empreendimentos, menos as
  // metas de frequência (um corretor batendo cada uma uma vez) e os prêmios por posição.
  const saldoMeta = useMemo(() => {
    const total = empsDaCampanha.reduce((t, e) => t + (pontosEmp.find(x => x.project_id === e.id)?.valor_meta ?? 0), 0);
    const ptsMetas = metas.reduce((t, m) => t + (m.bonus || 0), 0);
    const premiosV = premiosPos.filter(p => c.classificacoes.includes(p.tipo)).reduce((t, p) => t + custoPos(p), 0);
    const metasV = ptsMetas * valorPonto;
    return { total, ptsMetas, metas: metasV, premios: premiosV, saldo: total - metasV - premiosV };
  }, [empsDaCampanha, pontosEmp, metas, premiosPos, premios, c.classificacoes, valorPonto]); // eslint-disable-line react-hooks/exhaustive-deps
  const prontidao = useMemo(() => avaliarCampanha({ ...c, capa_url: previa || null, metas, premiosPos, etapas, saldoMeta }),
    [c, previa, metas, premiosPos, etapas, saldoMeta]);
  const desprop = useMemo(() => new Set(metasDesproporcionais(metas).map(([menor]) => menor)), [metas]);

  // Abre a primeira seção com bloqueio (ou Informações, se nova) ao carregar.
  useEffect(() => {
    if (carregando || aberta !== undefined) return;
    setAberta(!campanha ? 'info' : travada ? null : prontidao.pendencias.find(p => p.nivel === 'bloqueio')?.secao ?? null);
  }, [carregando, aberta, campanha, travada, prontidao]);

  async function escolherCapa(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const blob = await reduzirImagem(f, 1920);
      setCapa(blob);
      setPrevia(URL.createObjectURL(blob));
    } catch { setErro('Não foi possível ler esta imagem.'); }
  }

  function alternarLista(atual: string[] | null, id: string): string[] {
    const s = new Set(atual ?? []);
    if (s.has(id)) s.delete(id); else s.add(id);
    return [...s];
  }

  // Os itens obrigatórios que faltam só aparecem dentro das seções depois de
  // uma tentativa de salvar (antes disso, o editor fica limpo).
  const [tentouSalvar, setTentouSalvar] = useState(false);

  /** Grava a campanha e devolve o id (ou null se não deu). */
  async function gravar(): Promise<string | null> {
    setErro('');
    if (!c.nome.trim()) { setErro('Informe o nome da campanha.'); setAberta('info'); return null; }
    if (!c.inicio || !c.fim || c.fim < c.inicio) { setErro('Confira as datas: o fim não pode ser antes do início.'); setAberta('info'); return null; }
    if (c.classificacoes.length === 0) { setErro('Escolha ao menos uma classificação.'); setAberta('publico'); return null; }
    if (c.imobiliarias && c.imobiliarias.length === 0) { setErro('Escolha as imobiliárias ou marque "Todas".'); setAberta('publico'); return null; }
    if (c.empreendimentos && c.empreendimentos.length === 0) { setErro('Escolha os empreendimentos ou marque "Todos".'); setAberta('empreendimentos'); return null; }
    if (metas.some(m => !(m.quantidade > 0) || !(m.bonus > 0))) { setErro('Cada meta precisa de quantidade e bônus maiores que zero.'); setAberta('regras'); return null; }
    const pps = premiosPos.filter(p => c.classificacoes.includes(p.tipo));
    if (pps.some(p => !p.premio_id && !((p.pontos ?? 0) > 0))) { setErro('Escolha o prêmio (ou os pontos) de cada posição.'); setAberta('regras'); return null; }

    setSalvando(true);
    let capa_url = c.capa_url;
    if (capa) {
      const caminho = `campanhas/${crypto.randomUUID()}.${capa.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await supabase.storage.from('gam-premios').upload(caminho, capa, { contentType: capa.type, cacheControl: '31536000' });
      if (up.error) { setErro(`Não foi possível enviar a imagem: ${up.error.message}`); setSalvando(false); return null; }
      capa_url = supabase.storage.from('gam-premios').getPublicUrl(caminho).data.publicUrl;
    }

    const textos = { nome: c.nome.trim(), descricao: c.descricao?.trim() || null, capa_url, fim: c.fim, regulamento: c.regulamento?.trim() || null, mostrar_a_todos: c.mostrar_a_todos };
    const regras = {
      inicio: c.inicio, classificacoes: c.classificacoes, imobiliarias: c.imobiliarias, empreendimentos: c.empreendimentos,
      bonus_teto: null,
    };
    const dados = travada
      ? { ...textos, ...(campanha?.resultado_previo_em ? {} : { contestacao_dias: c.contestacao_dias }) }
      : { ...textos, ...regras, contestacao_dias: c.contestacao_dias };

    let id = campanha?.id;
    const r = id
      ? await supabase.from('gam_campanhas').update(dados).eq('id', id)
      : await supabase.from('gam_campanhas').insert(dados).select('id').single();
    if (r.error) { setErro(r.error.message); setSalvando(false); return null; }
    if (!id) id = (r.data as any).id as string;

    // Regras (só em rascunho) e prêmios (até publicar ganhadores): troca tudo.
    const passos: (() => PromiseLike<{ error: { message: string } | null }>)[] = [];
    if (!travada) {
      passos.push(() => supabase.from('gam_campanha_metas').delete().eq('campanha_id', id!));
      if (metas.length) passos.push(() => supabase.from('gam_campanha_metas').insert(metas.map(m => ({ ...m, campanha_id: id }))));
      const pts = pontosEmp.filter(x => empsDaCampanha.some(e => e.id === x.project_id) && (x.visita > 0 || x.proposta > 0 || x.venda > 0 || (x.valor_meta ?? 0) > 0));
      passos.push(() => supabase.from('gam_campanha_pontos').delete().eq('campanha_id', id!));
      if (pts.length) passos.push(() => supabase.from('gam_campanha_pontos').insert(pts.map(x => ({ ...x, campanha_id: id }))));
    }
    let novosPontos = 0;
    if (travada && !premiosTravados) {
      const novos = pontosEmp.filter(x => !pontosGravados.has(x.project_id) && empsDaCampanha.some(e => e.id === x.project_id)
        && (x.visita > 0 || x.proposta > 0 || x.venda > 0));
      novosPontos = novos.length;
      if (novos.length) passos.push(() => supabase.from('gam_campanha_pontos').insert(novos.map(x => ({ ...x, campanha_id: id }))));
    }
    if (!premiosTravados) {
      passos.push(() => supabase.from('gam_campanha_premios').delete().eq('campanha_id', id!));
      if (pps.length) passos.push(() => supabase.from('gam_campanha_premios').insert(pps.map(p => ({
        tipo: p.tipo, posicao: p.posicao, campanha_id: id,
        premio_id: p.pontos ? null : p.premio_id, pontos: p.pontos ? p.pontos : null,
      }))));
    }
    for (const p of passos) {
      const { error } = await p();
      if (error) { setErro(error.message); setSalvando(false); return null; }
    }
    // Pontos novos numa campanha ativa: as etapas do período passam a pontuar.
    if (novosPontos) {
      const { error } = await supabase.rpc('gam_campanha_reprocessar', { p_campanha: id });
      if (error) { setErro(error.message); setSalvando(false); return null; }
    }
    setSalvando(false);
    return id;
  }

  async function salvar() {
    setTentouSalvar(true);
    const id = await gravar();
    if (id) onSalvo(id, `"${c.nome.trim()}" salva.`, aberta ?? null);
  }

  async function ativar() {
    setConfirmarAtivar(false);
    const id = await gravar();
    if (!id) return;
    setSalvando(true);
    const { data, error } = await supabase.rpc('gam_campanha_ativar', { p_campanha: id });
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    onAtivado(id, `Campanha ativada. ${data ?? 0} lançamento(s) com as etapas que já existiam no período.`);
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const imobsFiltradas = imobs.filter(i => !buscaImob || i.nome.toLowerCase().includes(buscaImob.toLowerCase()));
  const pendSecao = (s: SecaoId) => prontidao.pendencias.filter(p => p.secao === s);
  const fase = campanha ? FASE[campanha.fase_campanha]?.texto : 'Rascunho';
  const custo = (t: Tipo) => premiosPos.filter(p => p.tipo === t).reduce((s, p) => s + custoPos(p), 0);
  const mudarPos = (t: Tipo, posicao: number, mudanca: Partial<PremioPos>) =>
    setPremiosPos(ls => ls.map(x => (x.tipo === t && x.posicao === posicao ? { ...x, ...mudanca } : x)));

  /** Cadastra um prêmio "Só prêmio" (sem troca) pelo editor e já o escolhe na posição. */
  async function cadastrarPremio() {
    const n = novoPremio!;
    if (!n.nome.trim() || !n.descricao.trim() || !(n.valor > 0) || !n.foto) { setErroNovo('Informe nome, descrição, valor e foto do prêmio.'); return; }
    setErroNovo('');
    setSalvandoNovo(true);
    const caminho = `premios/${crypto.randomUUID()}.${n.foto.type === 'image/webp' ? 'webp' : 'jpg'}`;
    const up = await supabase.storage.from('gam-premios').upload(caminho, n.foto, { contentType: n.foto.type, cacheControl: '31536000' });
    if (up.error) { setErroNovo(`Não foi possível enviar a foto: ${up.error.message}`); setSalvandoNovo(false); return; }
    const foto_url = supabase.storage.from('gam-premios').getPublicUrl(caminho).data.publicUrl;
    const r = await supabase.from('gam_premios')
      .insert({ nome: n.nome.trim(), descricao: n.descricao.trim(), valor_reais: n.valor, foto_url, forma: 'campanha', ativo: true, ordem: premios.length + 1 })
      .select('id, nome, valor_reais, ativo').single();
    setSalvandoNovo(false);
    if (r.error) { setErroNovo(r.error.message); return; }
    const novo = r.data as { id: string; nome: string; valor_reais: number; ativo: boolean };
    setPremios(ls => [...ls, novo]);
    mudarPos(n.tipo, n.posicao, { premio_id: novo.id, pontos: null });
    setNovoPremio(null);
  }

  const pontosDe = (id: string) => pontosEmp.find(x => x.project_id === id) ?? null;
  const mudarPontos = (id: string, mudanca: Partial<Omit<PontosEmp, 'project_id'>>) => setPontosEmp(ls => {
    const atual = ls.find(x => x.project_id === id) ?? { project_id: id, visita: 0, proposta: 0, venda: 0, valor_meta: null };
    return [...ls.filter(x => x.project_id !== id), { ...atual, ...mudanca }];
  });
  const empAba = empsDaCampanha.find(e => e.id === abaEmp) ?? empsDaCampanha[0] ?? null;

  const resumo: Record<SecaoId, string> = {
    info: [c.inicio && c.fim ? `${dataCurta(c.inicio)} a ${dataCurta(c.fim)}` : 'Sem período', previa ? 'com imagem de capa' : 'sem imagem de capa'].join(' · '),
    publico: c.classificacoes.length
      ? c.classificacoes.map(t => TIPO_LABEL[t]).join(', ') + (c.imobiliarias && c.classificacoes.some(t => t !== 'autonomos') ? ` · ${c.imobiliarias.length} imobiliária(s)` : '')
        + (c.mostrar_a_todos ? ' · visível a todos' : '')
      : 'Ninguém',
    empreendimentos: c.empreendimentos === null ? 'Todos' : empsDaCampanha.map(e => e.nome).join(', ') || 'Nenhum',
    regras: pendSecao('regras').filter(p => p.nivel === 'bloqueio').map(p => p.titulo.replace(/\.$/, '')).join(' · ')
      || [
        `${empsDaCampanha.filter(e => pontosDe(e.id)).length} de ${empsDaCampanha.length} empreendimento(s) com pontuação`,
        metas.length ? `${metas.length} meta(s) de frequência` : '',
        c.classificacoes.filter(t => premiosPos.some(p => p.tipo === t))
          .map(t => `${TIPO_LABEL[t]}: ${premiosPos.filter(p => p.tipo === t).length} posição(ões)`).join(' · ') || 'Nenhum prêmio por posição',
      ].filter(Boolean).join(' · '),
    regulamento: pendSecao('regulamento')[0]?.titulo.replace(/\.$/, '') ?? `${(c.regulamento ?? '').trim().split(/\s+/).length} palavras`,
  };

  const mudarMeta = (i: number, mudanca: Partial<Meta>) => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, ...mudanca } : x)));
  const saldoBox = (
    <div className={`${CAIXA} px-3 py-2.5 flex flex-col gap-1 text-caption text-zinc-400`} aria-live="polite">
      <div className="flex flex-wrap justify-between gap-2">
        <span>Valor da meta{empsDaCampanha.length > 1 ? ` (soma de ${empsDaCampanha.length} empreendimentos)` : ''}</span>
        <span className="tabular-nums text-zinc-200">{reais(saldoMeta.total)}</span>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <span>Metas de frequência ({num(saldoMeta.ptsMetas)} pts × {reais(valorPonto)}, um corretor batendo cada meta uma vez)</span>
        <span className="tabular-nums text-zinc-200">− {reais(saldoMeta.metas)}</span>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <span>Prêmios por posição</span>
        <span className="tabular-nums text-zinc-200">− {reais(saldoMeta.premios)}</span>
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t border-zinc-900 pt-1">
        <span className="text-zinc-300">Saldo para premiar</span>
        <span className={`tabular-nums font-medium ${saldoMeta.saldo < 0 ? 'text-red-300' : 'text-zinc-100'}`}>{reais(saldoMeta.saldo)}</span>
      </div>
      {saldoMeta.total <= 0 && <p className="text-red-300">Informe o valor da meta (ou use a calculadora) em cada empreendimento para poder premiar.</p>}
      {saldoMeta.total > 0 && saldoMeta.saldo < 0 && <p className="text-amber-300">Metas e prêmios passam do valor da meta. Reduza o bônus, troque os prêmios ou aumente o valor da meta.</p>}
    </div>
  );
  const metasFrequencia = (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-body font-medium text-zinc-200">Metas de frequência</span>
        <span className="text-caption text-zinc-500">Valem para todos os empreendimentos da campanha</span>
      </div>
      {metas.length === 0 ? (
        <p className="text-caption text-zinc-500">Nenhuma meta. Ex.: 3 visitas na semana valem +30 pts.</p>
      ) : (
        <ul className={`${CAIXA} m-0 p-0 list-none divide-y divide-zinc-900`}>
          {metas.map((m, i) => (
            <li key={i} className="flex flex-col gap-1.5 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-body text-zinc-400">
                <CampoNumero className="w-20" min={1} disabled={travada} aria-label="Quantidade" valor={String(m.quantidade)}
                  onValor={v => mudarMeta(i, { quantidade: Math.max(1, Math.floor(Number(v) || 1)) })} />
                <Lista<EtapaId> className="w-36" disabled={travada} valor={m.etapa} ariaLabel="Etapa" onChange={etapa => mudarMeta(i, { etapa })}
                  opcoes={ETAPAS.map(et => ({ value: et, label: ETAPA_PLURAL[et] }))} />
                <Lista<Janela> className="w-44" disabled={travada} valor={m.janela} ariaLabel="Período" onChange={janela => mudarMeta(i, { janela })}
                  opcoes={(Object.keys(JANELA_LABEL) as Janela[]).map(jn => ({ value: jn, label: JANELA_LABEL[jn] }))} />
                <span>valem +</span>
                <CampoNumero className="w-24" min={1} step={10} disabled={travada} aria-label="Bônus em pontos" valor={String(m.bonus)}
                  classeInput={desprop.has(m) ? '!border-red-400/70' : ''}
                  onValor={v => mudarMeta(i, { bonus: Math.max(1, Math.floor(Number(v) || 1)) })} />
                <span>pts em</span>
                <Lista<Saldo> className="w-40" disabled={travada} valor={m.saldo} ariaLabel="Vai para" onChange={saldo => mudarMeta(i, { saldo })}
                  opcoes={(Object.keys(SALDO_LABEL) as Saldo[]).map(sd => ({ value: sd, label: SALDO_LABEL[sd].toLowerCase() }))} />
                <span className="text-caption text-zinc-500 tabular-nums">= {reais((m.bonus || 0) * valorPonto)} por corretor</span>
                {!travada && (
                  <button type="button" className={`${REMOVER} ml-auto`} onClick={() => setMetas(ls => ls.filter((_, j) => j !== i))} aria-label="Remover meta">
                    <Trash size={14} />
                  </button>
                )}
              </div>
              {desprop.has(m) && <p className="text-caption text-red-300">Pedir menos dá mais bônus que outra meta da mesma etapa. A etapa ou o bônus estão certos?</p>}
              {!(etapas[m.etapa] > 0) && <p className="text-caption text-red-300">{ETAPA_LABEL[m.etapa]} não pontua, então esta meta nunca é atingida.</p>}
            </li>
          ))}
        </ul>
      )}
      {metas.length > 0 && saldoBox}
      {!travada && (
        <button type="button" className={ADICIONAR} onClick={() => setMetas(ls => [...ls, { etapa: 'visita', quantidade: 3, janela: 'semana', bonus: 30, saldo: 'ambos' }])}>
          <Plus size={14} /> Adicionar meta de frequência
        </button>
      )}
    </div>
  );

  const conteudo: Record<SecaoId, React.ReactNode> = {
    info: (
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="sm:col-span-3 flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Nome</span>
          <input className={CAMPO} value={c.nome} onChange={e => setC({ ...c, nome: e.target.value })} />
        </label>
        <label className="sm:col-span-3 flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Resumo (aparece para o corretor)</span>
          <textarea className={`${AREA_TEXTO} min-h-[88px]`} value={c.descricao ?? ''} onChange={e => setC({ ...c, descricao: e.target.value })} />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Início</span>
          <SeletorData value={c.inicio} disabled={travada} onChange={v => setC({ ...c, inicio: v })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Fim{travada ? ' (só prorrogar)' : ''}</span>
          <SeletorData value={c.fim} min={travada ? campanha!.fim : c.inicio || undefined}
            disabled={!!campanha?.resultado_previo_em} onChange={v => setC({ ...c, fim: v })} />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Contestação (dias)</span>
          <input type="number" min={0} max={60} className={`${CAMPO} tabular-nums`} value={c.contestacao_dias}
            disabled={!!campanha?.resultado_previo_em} onChange={e => setC({ ...c, contestacao_dias: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
        </label>
        <div className="sm:col-span-3">
          <CapaCampanha previa={previa} onEscolher={() => inputCapa.current?.click()} />
        </div>
        <input ref={inputCapa} type="file" accept="image/*" className="hidden" onChange={escolherCapa} />
      </div>
    ),
    publico: (
      <div className="flex flex-col gap-3">
        <p className="text-caption text-zinc-400">Cada classificação marcada tem a própria lista de prêmios. Corretores de imobiliárias participam se a classificação de corretores ou a de imobiliárias estiver marcada.</p>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {TIPOS.map(t => (
            <label key={t} className={MARCA}>
              <input type="checkbox" className={CHECK} disabled={travada} checked={c.classificacoes.includes(t)}
                onChange={() => setC({ ...c, classificacoes: c.classificacoes.includes(t) ? c.classificacoes.filter(x => x !== t) : [...c.classificacoes, t] })} />
              {TIPO_LABEL[t]}
            </label>
          ))}
        </div>
        {c.classificacoes.some(t => t !== 'autonomos') && (
          <div className="flex flex-col gap-2 pt-1">
            <label className={MARCA}>
              <input type="checkbox" className={CHECK} disabled={travada}
                checked={c.imobiliarias === null} onChange={e => setC({ ...c, imobiliarias: e.target.checked ? null : [] })} />
              Todas as imobiliárias
            </label>
            {c.imobiliarias !== null && (
              <div className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-[#121214] p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input className={`${CAMPO} w-full max-w-xs`} placeholder="Buscar imobiliária" value={buscaImob} onChange={e => setBuscaImob(e.target.value)} />
                  <span className="text-caption text-zinc-500">{c.imobiliarias.length} escolhida(s)</span>
                </div>
                <div className="max-h-48 overflow-auto grid gap-1 sm:grid-cols-2 xl:grid-cols-3 scrollbar-minimal">
                  {imobsFiltradas.map(i => (
                    <label key={i.id} className={MARCA}>
                      <input type="checkbox" className={CHECK} disabled={travada}
                        checked={c.imobiliarias!.includes(i.id)} onChange={() => setC({ ...c, imobiliarias: alternarLista(c.imobiliarias, i.id) })} />
                      <span className="truncate">{nomeProprio(i.nome)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {/* Não é regra: continua editável com a campanha ativa. */}
        <div className="flex flex-col gap-1 pt-3 border-t border-zinc-900">
          <label className={MARCA}>
            <input type="checkbox" className={CHECK} checked={c.mostrar_a_todos}
              onChange={e => setC({ ...c, mostrar_a_todos: e.target.checked })} />
            Mostrar também para quem não participa
          </label>
          <p className="text-caption text-zinc-500 pl-6">Os demais corretores veem a campanha, as regras e a classificação, sem participar. Pode mudar a qualquer momento.</p>
        </div>
      </div>
    ),
    empreendimentos: (
      <div className="flex flex-col gap-3">
        <p className="text-caption text-zinc-400">Só pontos de etapas destes empreendimentos contam na campanha.</p>
        <label className={MARCA}>
          <input type="checkbox" className={CHECK} disabled={travada}
            checked={c.empreendimentos === null} onChange={e => setC({ ...c, empreendimentos: e.target.checked ? null : [] })} />
          Todos os empreendimentos
        </label>
        {c.empreendimentos !== null && (
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
            {empreendimentos.map(e => (
              <label key={e.id} className={MARCA}>
                <input type="checkbox" className={CHECK} disabled={travada}
                  checked={c.empreendimentos!.includes(e.id)} onChange={() => setC({ ...c, empreendimentos: alternarLista(c.empreendimentos, e.id) })} />
                {e.nome}
              </label>
            ))}
          </div>
        )}
      </div>
    ),
    regras: (
      <div className="flex flex-col gap-6">
        {empsDaCampanha.length === 0 ? (
          <p className="text-body text-zinc-500">Escolha os empreendimentos da campanha para definir a pontuação de cada um.</p>
        ) : empAba && (() => {
          const pt = pontosDe(empAba.id);
          const ptsTravados = travada && (premiosTravados || pontosGravados.has(empAba.id));
          const campoPts = (k: 'visita' | 'proposta' | 'venda', rotulo: string) => (
            <label className="flex flex-col gap-1.5">
              <span className="text-caption text-zinc-400">{rotulo}</span>
              <span className="flex items-center gap-1.5">
                <CampoNumero className="w-28" min={0} step={1} disabled={ptsTravados} aria-label={`${rotulo} em ${empAba.nome}`}
                  valor={pt?.[k] ? String(pt[k]) : ''} placeholder="0"
                  onValor={v => mudarPontos(empAba.id, { [k]: Math.max(0, Math.floor(Number(v) || 0)) })} />
                <span className="text-caption text-zinc-500">pts</span>
              </span>
            </label>
          );
          return (
            <div className="flex flex-col gap-5">
              <div className="max-w-full overflow-x-auto no-scrollbar">
                <ControleSegmentado
                  ariaLabel="Empreendimento"
                  opcoes={empsDaCampanha.map(e => ({ id: e.id, label: e.nome }))}
                  valor={empAba.id}
                  onChange={id => { setAbaEmp(id); setCalcAberta(false); }}
                />
              </div>

              <div className="flex flex-col gap-2">
                <h3 className="text-heading font-semibold text-zinc-100">Pontuação</h3>
                <div className="flex flex-wrap items-end gap-4">
                  {campoPts('visita', 'Visitas')}
                  {campoPts('proposta', 'Propostas')}
                  {campoPts('venda', 'Vendas')}
                  {!ptsTravados && (
                    <button type="button" className={calcAberta ? BOTAO : BOTAO_PRIMARIO} aria-expanded={calcAberta} onClick={() => setCalcAberta(v => !v)}>
                      <Calculator size={14} aria-hidden /> {calcAberta ? 'Fechar calculadora' : 'Calcular'}
                    </button>
                  )}
                </div>
                {travada && !ptsTravados && (
                  <p className="text-caption text-amber-300">
                    {empAba.nome} ainda não tem pontos nesta campanha: preencha uma vez (ou use a calculadora) e salve. Depois de salvo, trava.
                  </p>
                )}
                <p className="text-caption text-zinc-500">
                  Durante a campanha, cada etapa em {empAba.nome} vale estes pontos. Não há ponto padrão: em branco ou 0, a etapa não pontua
                  neste empreendimento, e fora de campanha nada pontua.
                </p>
              </div>

              <div className="flex flex-col gap-4">
                <h3 className="text-heading font-semibold text-zinc-100">Metas</h3>
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-caption text-zinc-400">Valor da meta (R$)</span>
                    <CampoNumero className="w-40" min={0} step={50} disabled={ptsTravados} aria-label={`Valor da meta em ${empAba.nome}`}
                      valor={pt?.valor_meta == null ? '' : String(pt.valor_meta)} placeholder="0"
                      onValor={v => mudarPontos(empAba.id, { valor_meta: v === '' ? null : Math.max(0, Number(v) || 0) })} />
                  </label>
                  <p className="text-caption text-zinc-500">Verba para premiar quem alcança a meta em {empAba.nome}. A calculadora sugere a fatia de premiação do mês.</p>
                </div>
                {metasFrequencia}
              </div>

              {calcAberta && !ptsTravados && (
                <div className="rounded-xl border border-zinc-800 bg-[#0c0c0e] p-4">
                  <CalculadoraAba
                    key={empAba.id}
                    projetoFixo={empAba.id}
                    onUsar={v => {
                      mudarPontos(empAba.id, { visita: v.visita, proposta: v.proposta, venda: v.venda, valor_meta: v.valorMeta });
                      setCalcAberta(false);
                    }}
                  />
                </div>
              )}
            </div>
          );
        })()}


      <div className="flex flex-col gap-4 border-t border-zinc-900 pt-5">
        <h3 className="text-heading font-semibold text-zinc-100">Prêmios por posição</h3>
        <p className="text-caption text-zinc-400">
          Um prêmio do catálogo (ou cadastre um novo aqui) ou pontos de troca para o ganhador. Não consomem pontos do ganhador. Ao publicar os ganhadores,
          o prêmio entra em Resgates para aprovar e entregar e os pontos caem no saldo de troca. Na classificação de imobiliárias, quem recebe é o dono.
        </p>
        {saldoBox}
        {c.classificacoes.map(t => {
          const lista = premiosPos.filter(p => p.tipo === t).sort((a, b) => a.posicao - b.posicao);
          return (
            <div key={t} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-heading font-semibold text-zinc-100">{TIPO_LABEL[t]}</span>
                {lista.length > 0 && <span className="text-caption text-zinc-500">Custo {reais(custo(t))}</span>}
              </div>
              {lista.map(p => (
                <div key={p.posicao} className="flex flex-wrap items-center gap-2">
                  <span className="w-10 text-body text-zinc-400 tabular-nums">{p.posicao}º</span>
                  <Lista className="min-w-[240px]" disabled={premiosTravados} valor={p.pontos != null ? PREMIO_PONTOS : (p.premio_id ?? '')}
                    ariaLabel={`Prêmio do ${p.posicao}º lugar`} placeholder="Prêmio…"
                    onChange={v => {
                      if (v === PREMIO_NOVO) { setErroNovo(''); setNovoPremio({ tipo: t, posicao: p.posicao, nome: '', descricao: '', valor: 0, foto: null, previa: '' }); }
                      else if (v === PREMIO_PONTOS) mudarPos(t, p.posicao, { premio_id: null, pontos: p.pontos ?? 100 });
                      else mudarPos(t, p.posicao, { premio_id: v, pontos: null });
                    }}
                    opcoes={[
                      { value: PREMIO_NOVO, label: '+ Cadastrar novo prêmio…' },
                      { value: PREMIO_PONTOS, label: 'Pontos para o ganhador' },
                      ...premios.map(pr => ({ value: pr.id, label: `${pr.nome}${pr.ativo ? '' : ' (inativo)'} · ${reais(pr.valor_reais)}` })),
                    ]} />
                  {!premiosTravados && !(novoPremio && novoPremio.tipo === t && novoPremio.posicao === p.posicao) && (
                    <button type="button" className={BOTAO} onClick={() => { setErroNovo(''); setNovoPremio({ tipo: t, posicao: p.posicao, nome: '', descricao: '', valor: 0, foto: null, previa: '' }); }}>
                      <Plus size={14} aria-hidden /> Novo prêmio
                    </button>
                  )}
                  {p.pontos != null && (
                    <>
                      <CampoNumero className="w-28" min={1} step={10} disabled={premiosTravados} aria-label={`Pontos do ${p.posicao}º lugar`}
                        valor={String(p.pontos)} onValor={v => mudarPos(t, p.posicao, { pontos: Math.max(1, Math.floor(Number(v) || 1)) })} />
                      <span className="text-caption text-zinc-500 tabular-nums">pts de troca = {reais(p.pontos * valorPonto)}</span>
                    </>
                  )}
                  {!premiosTravados && p.posicao === lista.length && (
                    <button type="button" className={REMOVER} onClick={() => setPremiosPos(ls => ls.filter(x => !(x.tipo === t && x.posicao === p.posicao)))} aria-label="Remover posição"><Trash size={14} /></button>
                  )}
                </div>
              ))}
              {novoPremio && novoPremio.tipo === t && (
                <div className={`${CAIXA} p-3 flex flex-col gap-3`}>
                  <span className="text-body font-medium text-zinc-200">Novo prêmio para o {novoPremio.posicao}º lugar</span>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1.5 flex-[1_1_200px]">
                      <span className="text-caption text-zinc-400">Nome</span>
                      <input className={CAMPO} value={novoPremio.nome} onChange={e => setNovoPremio({ ...novoPremio, nome: e.target.value })} placeholder="Ex.: Viagem para Maragogi" />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-caption text-zinc-400">Valor (R$)</span>
                      <CampoNumero className="w-36" min={0} step={50} valor={novoPremio.valor ? String(novoPremio.valor) : ''} placeholder="0"
                        onValor={v => setNovoPremio({ ...novoPremio, valor: Math.max(0, Number(v) || 0) })} />
                    </label>
                    <label className={`${BOTAO} cursor-pointer`}>
                      {novoPremio.previa ? <img src={novoPremio.previa} alt="" className="size-5 rounded object-cover" /> : <ImagePlus size={14} aria-hidden />}
                      {novoPremio.foto ? 'Trocar foto' : 'Foto'}
                      <input type="file" accept="image/*" className="sr-only" onChange={async e => {
                        const arq = e.target.files?.[0]; e.target.value = '';
                        if (!arq) return;
                        try {
                          const foto = await reduzirImagem(arq, 1200);
                          setNovoPremio(n => n && ({ ...n, foto, previa: URL.createObjectURL(foto) }));
                        } catch { setErroNovo('Não foi possível ler esta imagem.'); }
                      }} />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-caption text-zinc-400">Descrição (aparece para o corretor)</span>
                    <textarea
                      className="min-h-[72px] rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-body text-zinc-200 outline-none focus:border-zinc-600"
                      value={novoPremio.descricao} onChange={e => setNovoPremio({ ...novoPremio, descricao: e.target.value })}
                      placeholder="Ex.: 3 diárias para 2 pessoas com aéreo e café da manhã. Data a combinar até 6 meses após a campanha."
                    />
                  </label>
                  {erroNovo && <p className="text-caption text-red-300">{erroNovo}</p>}
                  <p className="text-caption text-zinc-500">Entra no catálogo como "Só prêmio" (sem troca na loja). Fica em Prêmios e resgates para editar depois.</p>
                  <div className="flex gap-2">
                    <button type="button" className={BOTAO_PRIMARIO} onClick={cadastrarPremio} disabled={salvandoNovo}>
                      {salvandoNovo && <Loader2 size={14} className="animate-spin" aria-hidden />} Cadastrar e usar
                    </button>
                    <button type="button" className={BOTAO} onClick={() => setNovoPremio(null)}>Cancelar</button>
                  </div>
                </div>
              )}
              {!premiosTravados && (
                <button type="button" className={ADICIONAR} onClick={() => setPremiosPos(ls => [...ls, { tipo: t, posicao: lista.length + 1, premio_id: null, pontos: null }])}>
                  <Plus size={14} /> {lista.length + 1}º lugar
                </button>
              )}
            </div>
          );
        })}
      </div>
      </div>
    ),
    regulamento: (
      <label className="flex flex-col gap-1.5">
        <span className="text-caption text-zinc-400">O corretor aceita ao abrir a campanha pela primeira vez. Preencha os trechos entre [colchetes] e apague as opções que não se aplicam. Com prêmio por posição, valide com o jurídico (Lei 5.768/71).</span>
        <textarea className={`${AREA_TEXTO} min-h-[200px]`} value={c.regulamento ?? ''} onChange={e => setC({ ...c, regulamento: e.target.value })}
          placeholder="Quem participa, como pontua, critérios de desempate, prêmios e prazos." />
      </label>
    ),
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <button type="button" onClick={onVoltar} className={LINK}><ArrowLeft size={16} aria-hidden /> Campanhas</button>
          <h2 className="mt-1 text-heading font-semibold text-zinc-100 truncate">
            {c.nome.trim() || 'Nova campanha'}
            <span className="ml-3 align-middle text-caption font-medium text-zinc-500">{fase}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {salvando && <Loader2 size={14} className="animate-spin text-zinc-500" aria-label="Salvando" />}
          {erro ? <span role="alert" className="text-body text-red-400">{erro}</span>
            : !travada && (
              <span id="motivo-ativar" className="text-caption text-zinc-400">
                {prontidao.bloqueios ? `Resolva ${prontidao.bloqueios} bloqueio${prontidao.bloqueios > 1 ? 's' : ''} para ativar` : 'Pronta para ativar'}
              </span>
            )}
          <button type="button" className={BOTAO} onClick={salvar} disabled={salvando}>{travada ? 'Salvar' : 'Salvar rascunho'}</button>
          {!travada && (
            <button type="button" className={BOTAO_PRIMARIO} disabled={salvando || prontidao.bloqueios > 0} aria-describedby="motivo-ativar" onClick={() => setConfirmarAtivar(true)}>
              Ativar campanha
            </button>
          )}
        </div>
      </header>

      {travada && (
        <p className={`${CARD} px-4 py-3 text-body text-zinc-300`}>
          Campanha ativada: público, empreendimentos, pontos e bônus estão travados. Ainda dá para mudar textos, imagem, regulamento{premiosTravados ? '' : ', prêmios'} e prorrogar o fim.
        </p>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div className={`${CARD} flex-[999_1_640px] min-w-0 overflow-hidden`}>
          {SECOES.map(s => {
            const aberto = aberta === s.id;
            const situacao = travada && s.regra ? 'travado' : prontidao.secoes[s.id];
            const nivel = situacao === 'travado' ? null : NIVEL[situacao];
            const pend = tentouSalvar ? pendSecao(s.id).filter(p => p.nivel === 'bloqueio') : [];
            return (
              <div key={s.id} className="border-b border-zinc-900 last:border-0">
                <button
                  type="button" aria-expanded={aberto} aria-controls={`secao-${s.id}`}
                  onClick={() => setAberta(aberto ? null : s.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-[#161619] transition-colors ${FOCO}`}
                >
                  <CaixaStatus nivel={situacao} />
                  <span className="w-36 shrink-0 text-heading font-semibold text-zinc-100">
                    {s.titulo}<span className="sr-only">: {nivel ? nivel.tag : 'Travado'}</span>
                  </span>
                  <span className="flex-1 min-w-0 truncate text-body text-zinc-400">{resumo[s.id]}</span>
                  <span aria-hidden className={`hidden sm:inline text-caption font-medium ${nivel ? nivel.cor : 'text-zinc-500'}`}>{nivel ? nivel.tag : 'Travado'}</span>
                  <ChevronDown size={16} aria-hidden className={`shrink-0 text-zinc-500 transition-transform ${aberto ? 'rotate-180' : ''}`} />
                </button>
                {aberto && (
                  <div id={`secao-${s.id}`} className="flex flex-col gap-4 px-4 pb-5 pt-1">
                    {pend.length > 0 && !(travada && s.regra) && (
                      <ul className="flex flex-col gap-1.5">
                        {pend.map(p => (
                          <li key={p.titulo} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-body ${p.nivel === 'bloqueio' ? 'border-red-500/30 bg-red-500/5' : 'border-zinc-800 bg-[#0c0c0e]'}`}>
                            {p.nivel === 'bloqueio'
                              ? <AlertCircle size={16} aria-hidden className="mt-0.5 shrink-0 text-red-400" />
                              : <Info size={16} aria-hidden className="mt-0.5 shrink-0 text-zinc-500" />}
                            <span><span className="font-medium text-zinc-100">{p.titulo}</span> <span className="text-zinc-400">{p.detalhe}</span></span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {conteudo[s.id]}
                  </div>
                )}
              </div>
            );
          })}
        </div>

      </div>

      <ConfirmModal
        isOpen={confirmarAtivar}
        title="Ativar campanha"
        message="A campanha é salva e ativada. As regras travam (público, empreendimentos, pontuação, metas e teto) e os pontos já lançados no período recebem os bônus. Não dá para voltar a rascunho."
        confirmText="Ativar"
        onConfirm={ativar}
        onCancel={() => setConfirmarAtivar(false)}
      />
    </div>
  );
}

// Capa = banner da hero do site: 16:9, com textos e logos na faixa central.
// Em espaços mais baixos (cards 16:7, faixas largas) as bordas de cima e de
// baixo são cortadas; a sobreposição mostra o que pode sumir.
const CAPA_MARGEM = 20; // % da altura, em cima e embaixo
const CAPA_LARGURA_MIN = 1280;

function CapaCampanha({ previa, onEscolher }: { previa: string; onEscolher: () => void }) {
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => { setDim(null); }, [previa]);
  const proporcao = dim ? dim.w / dim.h : null;
  const fora169 = proporcao != null && Math.abs(proporcao - 16 / 9) > 0.04;
  const pequena = dim != null && dim.w < CAPA_LARGURA_MIN;
  const orientacao = `16:9, de preferência 1920 × 1080 px. Deixe textos e logos na faixa central: as margens de cima e de baixo (${CAPA_MARGEM}% cada) podem ser cortadas em espaços menores.`;

  if (!previa) {
    return (
      <button type="button" onClick={onEscolher}
        className={`w-full aspect-video max-h-56 rounded-lg border border-dashed border-zinc-700 bg-[#121214] text-zinc-400 hover:border-zinc-500 hover:text-zinc-200 transition-colors flex flex-col items-center justify-center gap-2 px-6 text-center ${FOCO}`}>
        <span className="inline-flex items-center gap-2 text-body font-medium"><ImagePlus size={16} aria-hidden /> Adicionar imagem de capa</span>
        <span className="text-caption text-zinc-500 max-w-[52ch]">Banner da hero do site. {orientacao}</span>
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative w-full aspect-video overflow-hidden rounded-lg border border-zinc-800 bg-[#121214]">
        <img src={previa} alt="Prévia da capa" className="absolute inset-0 h-full w-full object-cover"
          onLoad={e => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        {/* Margens que podem ser cortadas */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 bg-black/55 border-b border-dashed border-white/70 flex items-start justify-end p-2" style={{ height: `${CAPA_MARGEM}%` }}>
          <span className="rounded bg-black/70 px-1.5 py-0.5 text-caption text-zinc-200">Pode ser cortada</span>
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 border-t border-dashed border-white/70 flex items-end justify-end p-2" style={{ height: `${CAPA_MARGEM}%` }}>
          <span className="rounded bg-black/70 px-1.5 py-0.5 text-caption text-zinc-200">Pode ser cortada</span>
        </div>
        <span aria-hidden className="pointer-events-none absolute left-2 rounded bg-black/70 px-1.5 py-0.5 text-caption text-zinc-100" style={{ top: `calc(${CAPA_MARGEM}% + 8px)` }}>Área segura</span>
        <button type="button" onClick={onEscolher} className={`absolute right-2 rounded-lg bg-black/70 px-3 h-8 text-body font-medium text-zinc-100 hover:bg-black/85 transition-colors ${FOCO}`} style={{ top: `calc(${CAPA_MARGEM}% + 8px)` }}>
          Trocar imagem
        </button>
      </div>
      <p className="text-caption text-zinc-500">{orientacao}</p>
      {dim && (fora169 || pequena) && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-body text-zinc-300">
          <AlertCircle size={16} aria-hidden className="mt-0.5 shrink-0 text-amber-400" />
          <span>
            {fora169 && <>Esta imagem tem {dim.w} × {dim.h} px ({proporcao!.toFixed(2).replace('.', ',')}:1), fora de 16:9: as bordas serão cortadas como mostra a prévia. </>}
            {pequena && <>Largura de {dim.w} px: na hero pode ficar sem nitidez; use ao menos {CAPA_LARGURA_MIN} px.</>}
          </span>
        </p>
      )}
    </div>
  );
}
