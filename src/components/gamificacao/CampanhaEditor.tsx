import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, ChevronDown, ImagePlus, Info, Loader2, Lock, Minus, Plus, Trash, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { nomeProprio } from '../../lib/gamCorretor';
import { reduzirImagem } from '../../lib/gamificacao';
import {
  avaliarCampanha, metasDesproporcionais, simular, FASE,
  type EtapaId, type Janela, type Meta, type Nivel, type Peso, type PremioPos, type Saldo, type SecaoId, type Tipo,
} from '../../lib/gamCampanha';
import ConfirmModal from '../ConfirmModal';
import { ETAPA_LABEL } from './KanbanPeriodosAba';
import { TIPO_LABEL } from './RankingsAba';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAMPO, CARD, FOCO, LINK } from './ui';

// Cadastro e revisão de uma campanha (etapa 4b). Seções em acordeão com o
// status de cada uma; "Ativar campanha" só libera sem bloqueios (ver
// lib/gamCampanha). As regras (público, empreendimentos, pesos, metas, teto)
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
  { id: 'regras', titulo: 'Pontos e bônus', regra: true },
  { id: 'premios', titulo: 'Prêmios' },
  { id: 'regulamento', titulo: 'Regulamento' },
];

const MINI = `size-8 [@media(pointer:coarse)]:size-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-[#1f1f23] hover:text-zinc-100 transition-colors disabled:opacity-40 disabled:pointer-events-none ${FOCO}`;
const ADICIONAR = `self-start inline-flex items-center gap-1 rounded text-body font-medium text-blue-400 hover:text-blue-300 transition-colors ${FOCO}`;
const REMOVER = `size-8 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-[#1f1f23] transition-colors ${FOCO}`;
const MARCA = 'inline-flex items-center gap-2 text-body text-zinc-300';
const CHECK = 'h-4 w-4 accent-blue-600';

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
    imobiliarias: campanha?.imobiliarias ?? null,
    empreendimentos: campanha?.empreendimentos ?? null,
    pesos_saldo: campanha?.pesos_saldo ?? 'ambos',
    bonus_teto: campanha?.bonus_teto ?? null,
    contestacao_dias: campanha?.contestacao_dias ?? 5,
    regulamento: campanha?.regulamento ?? '',
  }));
  const [pesos, setPesos] = useState<Peso[]>([]);
  const [metas, setMetas] = useState<Meta[]>([]);
  const [premiosPos, setPremiosPos] = useState<PremioPos[]>([]);

  const [empreendimentos, setEmpreendimentos] = useState<{ id: string; nome: string }[]>([]);
  const [imobs, setImobs] = useState<{ id: string; nome: string }[]>([]);
  const [premios, setPremios] = useState<{ id: string; nome: string; valor_reais: number; ativo: boolean }[]>([]);
  const [etapas, setEtapas] = useState<Record<EtapaId, number>>({ visita: 0, em_analise: 0, venda: 0 });
  const [valorPonto, setValorPonto] = useState<number | null>(null);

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
      const [emp, im, pr, et, pn, ps, mt, pp] = await Promise.all([
        supabase.rpc('gam_empreendimentos'),
        supabase.from('gam_imobiliarias').select('id, nome').eq('no_cv', true).order('nome'),
        supabase.from('gam_premios').select('id, nome, valor_reais, ativo').in('forma', ['campanha', 'ambos']).order('ordem'),
        supabase.from('gam_etapas_pontuacao').select('etapa, pontos, ativa'),
        supabase.rpc('gam_painel_premios'),
        campanha ? supabase.from('gam_campanha_pesos').select('project_id, peso').eq('campanha_id', campanha.id) : Promise.resolve({ data: [], error: null }),
        campanha ? supabase.from('gam_campanha_metas').select('etapa, quantidade, janela, bonus, saldo').eq('campanha_id', campanha.id) : Promise.resolve({ data: [], error: null }),
        campanha ? supabase.from('gam_campanha_premios').select('tipo, posicao, premio_id').eq('campanha_id', campanha.id).order('posicao') : Promise.resolve({ data: [], error: null }),
      ]);
      const e = [emp, im, pr, et, pn, ps, mt, pp].find(r => r.error)?.error;
      if (e) setErro(e.message);
      setEmpreendimentos((emp.data ?? []) as any);
      setImobs((im.data ?? []) as any);
      setPremios((pr.data ?? []) as any);
      const mapa = { visita: 0, em_analise: 0, venda: 0 } as Record<EtapaId, number>;
      // Etapa desligada não pontua (vale 0), como no banco.
      ((et.data ?? []) as any[]).forEach(x => { mapa[x.etapa as EtapaId] = x.ativa ? x.pontos : 0; });
      setEtapas(mapa);
      setValorPonto(((pn.data ?? []) as any[])[0]?.valor_ponto ?? null);
      setPesos(((ps.data ?? []) as any[]).map(x => ({ ...x, peso: Number(x.peso) })));
      setMetas((mt.data ?? []) as Meta[]);
      setPremiosPos((pp.data ?? []) as PremioPos[]);
      setCarregando(false);
    })();
  }, [campanha]);

  useEffect(() => () => { if (previa.startsWith('blob:')) URL.revokeObjectURL(previa); }, [previa]);

  const nomeEmp = useMemo(() => new Map(empreendimentos.map(e => [e.id, e.nome])), [empreendimentos]);
  const empsDaCampanha = c.empreendimentos ? empreendimentos.filter(e => c.empreendimentos!.includes(e.id)) : empreendimentos;

  const prontidao = useMemo(() => avaliarCampanha({ ...c, capa_url: previa || null, pesos, metas, premiosPos, etapas }),
    [c, previa, pesos, metas, premiosPos, etapas]);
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

  /** Grava a campanha e devolve o id (ou null se não deu). */
  async function gravar(): Promise<string | null> {
    setErro('');
    if (!c.nome.trim()) { setErro('Informe o nome da campanha.'); setAberta('info'); return null; }
    if (!c.inicio || !c.fim || c.fim < c.inicio) { setErro('Confira as datas: o fim não pode ser antes do início.'); setAberta('info'); return null; }
    if (c.classificacoes.length === 0) { setErro('Escolha ao menos uma classificação.'); setAberta('publico'); return null; }
    if (c.imobiliarias && c.imobiliarias.length === 0) { setErro('Escolha as imobiliárias ou marque "Todas".'); setAberta('publico'); return null; }
    if (c.empreendimentos && c.empreendimentos.length === 0) { setErro('Escolha os empreendimentos ou marque "Todos".'); setAberta('empreendimentos'); return null; }
    if (pesos.some(p => !p.project_id || !(p.peso > 1))) { setErro('Cada peso precisa de um empreendimento e de um valor maior que 1.'); setAberta('regras'); return null; }
    if (new Set(pesos.map(p => p.project_id)).size !== pesos.length) { setErro('Há empreendimento repetido nos pesos.'); setAberta('regras'); return null; }
    if (metas.some(m => !(m.quantidade > 0) || !(m.bonus > 0))) { setErro('Cada meta precisa de quantidade e bônus maiores que zero.'); setAberta('regras'); return null; }
    const pps = premiosPos.filter(p => c.classificacoes.includes(p.tipo));
    if (pps.some(p => !p.premio_id)) { setErro('Escolha o prêmio de cada posição.'); setAberta('premios'); return null; }

    setSalvando(true);
    let capa_url = c.capa_url;
    if (capa) {
      const caminho = `campanhas/${crypto.randomUUID()}.${capa.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await supabase.storage.from('gam-premios').upload(caminho, capa, { contentType: capa.type, cacheControl: '31536000' });
      if (up.error) { setErro(`Não foi possível enviar a imagem: ${up.error.message}`); setSalvando(false); return null; }
      capa_url = supabase.storage.from('gam-premios').getPublicUrl(caminho).data.publicUrl;
    }

    const textos = { nome: c.nome.trim(), descricao: c.descricao?.trim() || null, capa_url, fim: c.fim, regulamento: c.regulamento?.trim() || null };
    const regras = {
      inicio: c.inicio, classificacoes: c.classificacoes, imobiliarias: c.imobiliarias, empreendimentos: c.empreendimentos,
      pesos_saldo: c.pesos_saldo, bonus_teto: c.bonus_teto,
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
      passos.push(() => supabase.from('gam_campanha_pesos').delete().eq('campanha_id', id!));
      if (pesos.length) passos.push(() => supabase.from('gam_campanha_pesos').insert(pesos.map(p => ({ ...p, campanha_id: id }))));
      passos.push(() => supabase.from('gam_campanha_metas').delete().eq('campanha_id', id!));
      if (metas.length) passos.push(() => supabase.from('gam_campanha_metas').insert(metas.map(m => ({ ...m, campanha_id: id }))));
    }
    if (!premiosTravados) {
      passos.push(() => supabase.from('gam_campanha_premios').delete().eq('campanha_id', id!));
      if (pps.length) passos.push(() => supabase.from('gam_campanha_premios').insert(pps.map(p => ({ ...p, campanha_id: id }))));
    }
    for (const p of passos) {
      const { error } = await p();
      if (error) { setErro(error.message); setSalvando(false); return null; }
    }
    setSalvando(false);
    return id;
  }

  async function salvar() {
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
    onAtivado(id, `Campanha ativada. ${data ?? 0} bônus lançado(s) com os pontos que já existiam.`);
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const imobsFiltradas = imobs.filter(i => !buscaImob || i.nome.toLowerCase().includes(buscaImob.toLowerCase()));
  const pendSecao = (s: SecaoId) => prontidao.pendencias.filter(p => p.secao === s);
  const fase = campanha ? FASE[campanha.fase_campanha]?.texto : 'Rascunho';
  const custo = (t: Tipo) => premiosPos.filter(p => p.tipo === t).reduce((s, p) => s + (premios.find(x => x.id === p.premio_id)?.valor_reais ?? 0), 0);

  const resumo: Record<SecaoId, string> = {
    info: [c.inicio && c.fim ? `${dataCurta(c.inicio)} a ${dataCurta(c.fim)}` : 'Sem período', previa ? 'com imagem de capa' : 'sem imagem de capa'].join(' · '),
    publico: c.classificacoes.length
      ? c.classificacoes.map(t => TIPO_LABEL[t]).join(', ') + (c.imobiliarias && c.classificacoes.some(t => t !== 'autonomos') ? ` · ${c.imobiliarias.length} imobiliária(s)` : '')
      : 'Ninguém',
    empreendimentos: c.empreendimentos === null ? 'Todos' : empsDaCampanha.map(e => e.nome).join(', ') || 'Nenhum',
    regras: pendSecao('regras').filter(p => p.nivel === 'bloqueio').map(p => p.titulo.replace(/\.$/, '')).join(' · ')
      || [metas.length ? `${metas.length} meta(s)` : 'Sem metas', pesos.length ? `${pesos.length} peso(s)` : '', c.bonus_teto ? `teto ${num(c.bonus_teto)}` : ''].filter(Boolean).join(' · '),
    premios: c.classificacoes.filter(t => premiosPos.some(p => p.tipo === t))
      .map(t => `${TIPO_LABEL[t]}: ${premiosPos.filter(p => p.tipo === t).length} posição(ões)`).join(' · ') || 'Nenhum prêmio por posição',
    regulamento: pendSecao('regulamento')[0]?.titulo.replace(/\.$/, '') ?? `${(c.regulamento ?? '').trim().split(/\s+/).length} palavras`,
  };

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
        <label className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Início</span>
          <input type="date" className={CAMPO} value={c.inicio} disabled={travada} onChange={e => setC({ ...c, inicio: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Fim{travada ? ' (só prorrogar)' : ''}</span>
          <input type="date" className={CAMPO} value={c.fim} min={travada ? campanha!.fim : undefined}
            disabled={!!campanha?.resultado_previo_em} onChange={e => setC({ ...c, fim: e.target.value })} />
        </label>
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
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h3 className="text-heading font-semibold text-zinc-100">Metas de frequência</h3>
          {metas.length === 0 && <p className="text-caption text-zinc-500">Nenhuma meta. Ex.: 3 visitas na semana dão +30 pontos.</p>}
          {metas.map((m, i) => (
            <div key={i} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <input type="number" min={1} className={`${CAMPO} w-20 tabular-nums`} disabled={travada} value={m.quantidade} aria-label="Quantidade"
                  onChange={e => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, quantidade: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))} />
                <select className={CAMPO} disabled={travada} value={m.etapa} aria-label="Etapa" onChange={e => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, etapa: e.target.value as EtapaId } : x)))}>
                  {ETAPAS.map(et => <option key={et} value={et}>{ETAPA_LABEL[et]}</option>)}
                </select>
                <select className={CAMPO} disabled={travada} value={m.janela} aria-label="Janela" onChange={e => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, janela: e.target.value as Janela } : x)))}>
                  {(Object.keys(JANELA_LABEL) as Janela[]).map(jn => <option key={jn} value={jn}>{JANELA_LABEL[jn]}</option>)}
                </select>
                <span className="text-body text-zinc-400">dão +</span>
                <input type="number" min={1} className={`${CAMPO} w-24 tabular-nums ${desprop.has(m) ? '!border-red-400/70' : ''}`} disabled={travada} value={m.bonus} aria-label="Bônus em pontos"
                  onChange={e => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, bonus: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))} />
                <span className="text-body text-zinc-400">pts para</span>
                <select className={CAMPO} disabled={travada} value={m.saldo} aria-label="Saldo" onChange={e => setMetas(ls => ls.map((x, j) => (j === i ? { ...x, saldo: e.target.value as Saldo } : x)))}>
                  {(Object.keys(SALDO_LABEL) as Saldo[]).map(s => <option key={s} value={s}>{SALDO_LABEL[s].toLowerCase()}</option>)}
                </select>
                {!travada && <button type="button" className={REMOVER} onClick={() => setMetas(ls => ls.filter((_, j) => j !== i))} aria-label="Remover meta"><Trash size={14} /></button>}
              </div>
              {desprop.has(m) && <p className="text-caption text-red-300">Pedir menos dá mais bônus que outra meta da mesma etapa. A etapa ou o bônus estão certos?</p>}
              {!(etapas[m.etapa] > 0) && <p className="text-caption text-red-300">{ETAPA_LABEL[m.etapa]} não pontua, então esta meta nunca é atingida.</p>}
            </div>
          ))}
          {!travada && <button type="button" className={ADICIONAR} onClick={() => setMetas(ls => [...ls, { etapa: 'visita', quantidade: 3, janela: 'semana', bonus: 30, saldo: 'ambos' }])}><Plus size={14} /> Adicionar meta</button>}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-heading font-semibold text-zinc-100">Peso por empreendimento</h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body text-zinc-400">O extra vai para</span>
            <select className={CAMPO} disabled={travada} value={c.pesos_saldo} onChange={e => setC({ ...c, pesos_saldo: e.target.value as Saldo })}>
              {(Object.keys(SALDO_LABEL) as Saldo[]).map(s => <option key={s} value={s}>{SALDO_LABEL[s].toLowerCase()}</option>)}
            </select>
          </div>
          {pesos.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select className={CAMPO} disabled={travada} value={p.project_id} aria-label="Empreendimento" onChange={e => setPesos(ls => ls.map((x, j) => (j === i ? { ...x, project_id: e.target.value } : x)))}>
                <option value="">Empreendimento…</option>
                {empsDaCampanha.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </select>
              <span className="text-body text-zinc-400">vale</span>
              <input type="number" min={1.1} max={10} step={0.1} className={`${CAMPO} w-24 tabular-nums`} disabled={travada} aria-label="Peso"
                value={p.peso} onChange={e => setPesos(ls => ls.map((x, j) => (j === i ? { ...x, peso: Number(e.target.value) } : x)))} />
              <span className="text-body text-zinc-400">x</span>
              {!travada && <button type="button" className={REMOVER} onClick={() => setPesos(ls => ls.filter((_, j) => j !== i))} aria-label="Remover peso"><Trash size={14} /></button>}
            </div>
          ))}
          {!travada && <button type="button" className={ADICIONAR} onClick={() => setPesos(ls => [...ls, { project_id: '', peso: 2 }])}><Plus size={14} /> Adicionar peso</button>}
        </div>

        <label className="flex flex-wrap items-center gap-3">
          <span className="text-body text-zinc-400">Teto de bônus por corretor na campanha</span>
          <input type="number" min={1} className={`${CAMPO} w-28 tabular-nums`} disabled={travada} placeholder="Sem teto"
            value={c.bonus_teto ?? ''} onChange={e => setC({ ...c, bonus_teto: e.target.value === '' ? null : Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
        </label>
      </div>
    ),
    premios: (
      <div className="flex flex-col gap-4">
        <p className="text-caption text-zinc-400">Não consomem pontos. Ao publicar os ganhadores, entram em Resgates para aprovar e entregar. Na classificação de imobiliárias, quem recebe é o dono.</p>
        {premios.length === 0 && <p className="text-body text-zinc-500">Cadastre prêmios com forma "Só campanha" ou "Troca e campanha" em Prêmios e resgates.</p>}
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
                  <select className={`${CAMPO} min-w-[240px]`} disabled={premiosTravados} value={p.premio_id} aria-label={`Prêmio do ${p.posicao}º lugar`}
                    onChange={e => setPremiosPos(ls => ls.map(x => (x.tipo === t && x.posicao === p.posicao ? { ...x, premio_id: e.target.value } : x)))}>
                    <option value="">Prêmio…</option>
                    {premios.map(pr => <option key={pr.id} value={pr.id}>{pr.nome}{pr.ativo ? '' : ' (inativo)'} · {reais(pr.valor_reais)}</option>)}
                  </select>
                  {!premiosTravados && p.posicao === lista.length && (
                    <button type="button" className={REMOVER} onClick={() => setPremiosPos(ls => ls.filter(x => !(x.tipo === t && x.posicao === p.posicao)))} aria-label="Remover posição"><Trash size={14} /></button>
                  )}
                </div>
              ))}
              {!premiosTravados && premios.length > 0 && (
                <button type="button" className={ADICIONAR} onClick={() => setPremiosPos(ls => [...ls, { tipo: t, posicao: lista.length + 1, premio_id: '' }])}>
                  <Plus size={14} /> {lista.length + 1}º lugar
                </button>
              )}
            </div>
          );
        })}
      </div>
    ),
    regulamento: (
      <label className="flex flex-col gap-1.5">
        <span className="text-caption text-zinc-400">O corretor aceita ao abrir a campanha pela primeira vez. Com prêmio por posição, valide com o jurídico (Lei 5.768/71).</span>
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
            const pend = pendSecao(s.id);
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

        <Simulador etapas={etapas} valorPonto={valorPonto} pesos={pesos.filter(p => p.project_id)} metas={metas} nomeEmp={nomeEmp} teto={c.bonus_teto} />
      </div>

      <ConfirmModal
        isOpen={confirmarAtivar}
        title="Ativar campanha"
        message="A campanha é salva e ativada. As regras travam (público, empreendimentos, pesos, metas e teto) e os pontos já lançados no período recebem os bônus. Não dá para voltar a rascunho."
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

// Simulação para o administrador: não grava nada. Supõe que tudo cai numa
// mesma janela de cada meta e num mesmo empreendimento.
function Simulador({ etapas, valorPonto, pesos, metas, nomeEmp, teto }: {
  etapas: Record<EtapaId, number>;
  valorPonto: number | null;
  pesos: Peso[];
  metas: Meta[];
  nomeEmp: Map<string, string>;
  teto: number | null;
}) {
  const [qtd, setQtd] = useState<Record<EtapaId, number>>({ visita: 0, em_analise: 0, venda: 0 });
  const [emp, setEmp] = useState('');
  const peso = pesos.find(p => p.project_id === emp)?.peso ?? 1;
  const r = simular({ qtd, etapas, peso, metas, teto });
  const mudar = (et: EtapaId, n: number) => setQtd(q => ({ ...q, [et]: Math.max(0, Math.floor(n || 0)) }));
  const algumaQtd = ETAPAS.some(et => qtd[et] > 0);

  return (
    <aside aria-labelledby="titulo-simulador" className={`${CARD} flex-[1_1_300px] p-4 flex flex-col gap-4 lg:sticky lg:top-4`}>
      <div>
        <h2 id="titulo-simulador" className="text-heading font-semibold text-zinc-100">Simulador</h2>
        <p className="mt-0.5 text-caption text-zinc-400">O que um corretor ganha com estas regras. Não grava nada.</p>
      </div>

      {pesos.length > 0 && (
        <label className="flex flex-col gap-1.5">
          <span className="text-caption text-zinc-400">Empreendimento</span>
          <select className={CAMPO} value={emp} onChange={e => setEmp(e.target.value)}>
            <option value="">Sem peso</option>
            {pesos.map(p => <option key={p.project_id} value={p.project_id}>{nomeEmp.get(p.project_id) ?? p.project_id} · {p.peso}x</option>)}
          </select>
        </label>
      )}

      <div className="flex flex-col gap-2">
        {ETAPAS.map(et => (
          <div key={et} className="flex items-center gap-2">
            <span className="flex-1 min-w-0 text-body text-zinc-300">
              {ETAPA_LABEL[et]}
              <span className={`block text-caption ${etapas[et] > 0 ? 'text-zinc-500' : 'text-red-300'}`}>{etapas[et] > 0 ? `${num(etapas[et])} pts cada` : 'não pontua'}</span>
            </span>
            <button type="button" className={MINI} onClick={() => mudar(et, qtd[et] - 1)} disabled={qtd[et] === 0} aria-label={`Diminuir ${ETAPA_LABEL[et]}`}><Minus size={14} /></button>
            <input type="number" min={0} className={`${CAMPO} w-14 px-1 text-center tabular-nums`} value={qtd[et]} aria-label={ETAPA_LABEL[et]} onChange={e => mudar(et, Number(e.target.value))} />
            <button type="button" className={MINI} onClick={() => mudar(et, qtd[et] + 1)} aria-label={`Aumentar ${ETAPA_LABEL[et]}`}><Plus size={14} /></button>
          </div>
        ))}
      </div>

      <div aria-live="polite" className="border-t border-zinc-900 pt-4">
        <p className="flex items-baseline gap-2">
          <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(r.total)}</span>
          <span className="text-body text-zinc-400">pontos</span>
        </p>
        <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-body">
          <dt className="text-zinc-400">Pontos das etapas</dt>
          <dd className={`text-right tabular-nums ${algumaQtd && r.base === 0 ? 'text-red-300' : 'text-zinc-200'}`}>{num(r.base)}</dd>
          {pesos.length > 0 && <><dt className="text-zinc-400">Bônus do peso</dt><dd className="text-right tabular-nums text-zinc-200">{num(r.bonusPeso)}</dd></>}
          <dt className="text-zinc-400">Bônus de metas</dt>
          <dd className="text-right tabular-nums text-zinc-200">{num(r.bonusMetas)}</dd>
          {teto != null && r.bonusPeso + r.bonusMetas > teto && <><dt className="text-zinc-400">Teto aplicado</dt><dd className="text-right tabular-nums text-zinc-200">{num(teto)}</dd></>}
          <dt className="text-zinc-400">Equivale a</dt>
          <dd className="text-right tabular-nums text-zinc-200">{valorPonto == null ? 'Sem prêmios ativos' : reais(r.total * valorPonto)}</dd>
        </dl>
      </div>
    </aside>
  );
}
