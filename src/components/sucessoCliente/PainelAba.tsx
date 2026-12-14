import React, { useEffect, useId, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Angry, BarChart3, Download, FileSpreadsheet, FileText, Loader2, Meh, MessageSquareQuote, RotateCcw, Smile, type LucideIcon } from 'lucide-react';
import { useModoFicticios, useMostrarFicticios } from './Ficticios';
import { Filtro, LimparFiltros } from './Filtros';
import { useEmpreendimentosSc } from './dados';
import ControleSegmentado from '../ControleSegmentado';
import { BOTAO, CAB_TABELA, CAIXA, CARD, CAMPO, Carregando, EASE, FOCO, LINHA, LINK, Lista, Vazio } from './kit';
import { hojeBrasilia } from '../../lib/sucessoCliente';
import { AURORA, COR_SENTIMENTO, DEGRADE_SENTIMENTO } from './cores';
import type { Escala, Sentimento } from '../../lib/scPesquisa';
import {
  DIMENSOES, PERIODOS, ROTULO_FASE, datasDoPeriodo, montarPainel, nomeArquivoPainel, tabelaComparativo, tabelaRespostas, textoNoPrazo,
  type DimComparativo, type FiltrosPainel, type LinhaRelatorio, type Metricas, type Periodo,
} from '../../lib/scPainel';
import { CHAVE_PAINEL, baixarCsv, baixarExcel, baixarPdf, carregarPainel, carregarRelatorio } from '../../lib/scPainelApi';

// Painel (fase 5): NPS, CSAT, CES, taxa de resposta e tratativas, com evolução
// mensal, distribuição das notas e comparativos por empreendimento, pesquisa e
// fase da jornada. Tudo respeita os filtros, inclusive os arquivos.
// Começa pela satisfação do período: a Fila de prioridades foi para a aba
// Tratativas e a Saúde dos clientes para a aba Clientes.
// verDados = false (perfil Diretoria): só números agregados — sem comentários
// nem a planilha de respostas, que têm dados pessoais.

// Leitura da nota: escala divergente (negativa · neutra · positiva), validada no
// fundo escuro; sempre com legenda e números escritos ao lado (nunca só cor).
// Cores em cores.ts (aurora): detrator em vermelho bordô, o resto frio e
// apagado. Todos com ≥3:1 sobre o card claro e o escuro (marcas gráficas).
const COR: Record<Sentimento, string> = COR_SENTIMENTO;
// Linha do NPS: azul neon #3B76FF nos dois temas, pedido do usuário (variável --sc-linha da .aurora em index.css).
const COR_LINHA = `var(--sc-linha, ${AURORA.azul})`;
/** Véu discreto do card de destaque (receita do KpiCard: radial ~10% no canto, borda ~30%). */
const VEU_NPS: React.CSSProperties = {
  backgroundImage: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${COR_LINHA} 10%, transparent), transparent 70%)`,
  borderColor: `color-mix(in srgb, ${COR_LINHA} 28%, transparent)`,
};
/** Exportações num grupo só: botões encostados, uma borda, divisórias finas. */
const BOTAO_GRUPO =
  `inline-flex items-center gap-1.5 h-8 [@media(pointer:coarse)]:h-10 px-3 border-l border-white/10 first:border-l-0 ` +
  `text-body font-medium text-zinc-200 hover:bg-[#1f1f23] transition disabled:opacity-50 disabled:pointer-events-none ${EASE} ${FOCO}`;
// Linhas dos gráficos pelas variáveis do tema (claro e escuro), nunca hex fixo.
const GRADE = 'var(--t-border)';
const EIXO = 'var(--t-border-strong)';
const ZERO = 'var(--color-zinc-600)';
const FUNDO_CARD = 'var(--t-card)';
// Rótulos dos gráficos: 12 px reais (escala 12/14/24/32), o desenho acompanha a largura.
const FONTE_GRAFICO = 12;

/** Largura real do contêiner, para desenhar o SVG em pixels (sem esticar o texto). */
function useLargura<T extends HTMLElement>(inicial: number) {
  // Ref de callback: o contêiner pode aparecer depois (alternar tabela/gráfico, escala sem dados).
  const [el, setEl] = useState<T | null>(null);
  const [largura, setLargura] = useState(inicial);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setLargura(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, largura] as const;
}
const ROTULO_LEITURA: Record<Sentimento, string> = { negativo: 'Detratores', neutro: 'Neutros', positivo: 'Promotores' };

const num = (v: number | null, sufixo = '') => (v == null ? '—' : `${v.toLocaleString('pt-BR')}${sufixo}`);
// Abaixo disso o indicador é só um sinal: avisa para ler com cuidado.
const POUCAS = 10;
const textoResp = (n: number) => `${n} ${n === 1 ? 'resposta' : 'respostas'}${n < POUCAS ? ` · poucas respostas (${n} de ${POUCAS}), leia com cuidado` : ''}`;

function sentimentoDaNota(escala: Escala, nota: number): Sentimento {
  if (escala === 'nps') return nota >= 9 ? 'positivo' : nota >= 7 ? 'neutro' : 'negativo';
  if (escala === 'csat') return nota >= 4 ? 'positivo' : nota === 3 ? 'neutro' : 'negativo';
  return nota >= 5 ? 'positivo' : nota === 4 ? 'neutro' : 'negativo';
}

export default function PainelAba({ verDados }: { verDados: boolean }) {
  const [periodo, setPeriodo] = useState<Periodo>('12m');
  const [deManual, setDeManual] = useState('');
  const [ateManual, setAteManual] = useState('');
  const [emp, setEmp] = useState('');
  const [pesquisa, setPesquisa] = useState('');
  const [fase, setFase] = useState('');
  const [dim, setDim] = useState<DimComparativo>('emp');
  const [gerando, setGerando] = useState<string | null>(null);
  const [erroArquivo, setErroArquivo] = useState('');

  const ficticios = useMostrarFicticios();
  const soFicticios = useModoFicticios() === 'so';
  // Os empreendimentos fictícios têm id negativo; "Só fictícios" sem empreendimento
  // escolhido = todos os fictícios (o servidor filtra por eles).
  const empsSc = useEmpreendimentosSc();
  const empsFicticios = useMemo(
    () => (empsSc.data ?? []).filter(e => e.idempreendimento_cv < 0).map(e => e.idempreendimento_cv),
    [empsSc.data],
  );
  const filtros: FiltrosPainel = useMemo(() => {
    const d = periodo === 'personalizado' ? { de: deManual || null, ate: ateManual || null } : datasDoPeriodo(periodo, hojeBrasilia());
    const empreendimentos = emp ? [Number(emp)] : soFicticios ? (empsFicticios.length ? empsFicticios : [-1]) : [];
    return { ...d, empreendimentos, pesquisas: pesquisa ? [pesquisa] : [], fases: fase ? [fase] : [], ficticios };
  }, [periodo, deManual, ateManual, emp, pesquisa, fase, ficticios, soFicticios, empsFicticios]);

  // Ao trocar um filtro, os números anteriores ficam na tela (esmaecidos) até os novos chegarem.
  const q = useQuery({ queryKey: [...CHAVE_PAINEL, filtros], queryFn: () => carregarPainel(filtros), staleTime: 60_000, placeholderData: keepPreviousData });
  const rel = useQuery({
    queryKey: [...CHAVE_PAINEL, 'relatorio', filtros], queryFn: () => carregarRelatorio(filtros), enabled: verDados, staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const painel = useMemo(() => (q.data ? montarPainel(q.data) : null), [q.data]);
  const atualizando = q.isPlaceholderData && q.isFetching;
  const filtroAtivo = periodo !== '12m' || !!emp || !!pesquisa || !!fase || !!deManual || !!ateManual;
  const limpar = () => { setPeriodo('12m'); setDeManual(''); setAteManual(''); setEmp(''); setPesquisa(''); setFase(''); };
  const datasInvertidas = periodo === 'personalizado' && !!deManual && !!ateManual && deManual > ateManual;

  async function gerar(qual: string, fn: () => Promise<void> | void) {
    setGerando(qual);
    setErroArquivo('');
    try { await fn(); } catch (e) { setErroArquivo((e as Error).message); }
    setGerando(null);
  }

  const opcoes = q.data?.opcoes;
  const icone = (qual: string, I: typeof Download) => (gerando === qual ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <I size={14} aria-hidden />);

  return (
    <div className="flex flex-col gap-4">
      {/* Sem aviso no modo "só fictícios" (o usuário sabe que está em teste). */}
      {ficticios && !soFicticios && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-body text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          {soFicticios ? 'Mostrando só dados fictícios de teste; os dados reais estão desativados.' : 'Inclui dados fictícios de demonstração.'}
          {' '}Os números e os arquivos baixados não são reais.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Filtro rotulo="Período">
        <Lista<Periodo> ariaLabel="Período" valor={periodo} onChange={setPeriodo} className="min-w-[170px]"
          opcoes={PERIODOS.map(p => ({ value: p.id, label: p.label }))} />
        </Filtro>
        {periodo === 'personalizado' && (
          <>
            <Filtro rotulo="De">
              <input type="date" className={CAMPO} value={deManual} max={ateManual || undefined} onChange={e => setDeManual(e.target.value)}
                aria-label="De" aria-invalid={datasInvertidas || undefined} aria-describedby={datasInvertidas ? 'painel-datas-erro' : undefined} />
            </Filtro>
            <Filtro rotulo="Até">
              <input type="date" className={CAMPO} value={ateManual} min={deManual || undefined} onChange={e => setAteManual(e.target.value)}
                aria-label="Até" aria-invalid={datasInvertidas || undefined} aria-describedby={datasInvertidas ? 'painel-datas-erro' : undefined} />
            </Filtro>
          </>
        )}
        <Filtro rotulo="Empreendimento">
        <Lista<string> ariaLabel="Empreendimento" valor={emp} onChange={setEmp} className="min-w-[190px]" placeholder="Todos os empreendimentos"
          opcoes={[{ value: '', label: 'Todos os empreendimentos' }, ...(opcoes?.empreendimentos ?? []).filter(e => !soFicticios || e.id < 0).map(e => ({ value: String(e.id), label: e.nome }))]} />
        </Filtro>
        <Filtro rotulo="Pesquisa">
        <Lista<string> ariaLabel="Pesquisa" valor={pesquisa} onChange={setPesquisa} className="min-w-[170px]" placeholder="Todas as pesquisas"
          opcoes={[{ value: '', label: 'Todas as pesquisas' }, ...(opcoes?.pesquisas ?? []).map(p => ({ value: p.id, label: p.nome }))]} />
        </Filtro>
        <Filtro rotulo="Fase da jornada">
        <Lista<string> ariaLabel="Fase da jornada" valor={fase} onChange={setFase} className="min-w-[150px]" placeholder="Todas as fases"
          opcoes={[{ value: '', label: 'Todas as fases' }, ...['compra', 'obra', 'vistoria', 'entregue'].map(f => ({ value: f, label: ROTULO_FASE[f] }))]} />
        </Filtro>
        <LimparFiltros ativo={filtroAtivo} onLimpar={limpar} />
        {atualizando && (
          <span role="status" className="self-end h-8 inline-flex items-center gap-1.5 text-caption text-zinc-400">
            <Loader2 size={14} className="animate-spin" aria-hidden /> Atualizando…
          </span>
        )}
        <div role="group" aria-label="Baixar" className="ml-auto self-end flex flex-wrap rounded-lg border border-white/10 overflow-hidden">
          <button type="button" className={BOTAO_GRUPO} disabled={!painel || !!gerando}
            onClick={() => gerar('xlsx', () => baixarExcel(painel!, q.data!, filtros, verDados ? rel.data ?? [] : null))}>
            {icone('xlsx', FileSpreadsheet)} Excel
          </button>
          <button type="button" className={BOTAO_GRUPO} disabled={!painel || !!gerando} onClick={() => gerar('pdf', () => baixarPdf(painel!, q.data!, filtros))}>
            {icone('pdf', FileText)} PDF
          </button>
          <button type="button" className={BOTAO_GRUPO} disabled={!painel || !!gerando}
            onClick={() => gerar('csv', () => baixarCsv(nomeArquivoPainel(`sucesso-do-cliente-por-${dim}`, filtros), tabelaComparativo(painel!, dim)))}>
            {icone('csv', Download)} CSV
          </button>
          {verDados && (
            <button type="button" className={BOTAO_GRUPO} disabled={!rel.data || !!gerando}
              title={rel.error ? 'As respostas não carregaram. Use “Tentar de novo” em O que os clientes disseram.' : undefined}
              onClick={() => gerar('resp', () => baixarCsv(nomeArquivoPainel('sucesso-do-cliente-respostas', filtros), tabelaRespostas(rel.data!)))}>
              {icone('resp', Download)} Respostas (CSV)
            </button>
          )}
        </div>
      </div>
      {datasInvertidas && (
        <p id="painel-datas-erro" role="alert" className="text-body text-red-300">A data “De” está depois da data “Até”. Troque uma das duas.</p>
      )}
      {erroArquivo && <p role="alert" className="text-body text-red-300">Não foi possível gerar o arquivo: {erroArquivo}</p>}

      {q.isLoading ? <div role="status"><Carregando texto="Calculando indicadores…" /></div> : q.error && !q.data ? (
        <div role="alert" className={CARD}>
          <Vazio icone={AlertTriangle} titulo="Não foi possível calcular os indicadores"
            texto="Verifique a conexão e tente de novo. Se continuar, avise quem cuida do Orbit com o detalhe abaixo."
            acao={
              <div className="flex flex-col items-center gap-3">
                <button type="button" className={BOTAO} onClick={() => q.refetch()}><RotateCcw size={14} aria-hidden /> Tentar de novo</button>
                <details className="text-caption text-zinc-500 max-w-[60ch]">
                  <summary className="cursor-pointer">Detalhe técnico</summary>
                  <p className="mt-1 break-words">{(q.error as Error).message}</p>
                </details>
              </div>
            } />
        </div>
      ) : !painel || (painel.geral.respostas === 0 && painel.geral.enviados === 0) ? (
        <div className={CARD}>
          {filtroAtivo ? (
            <Vazio icone={BarChart3} titulo="Nenhuma resposta com esses filtros"
              texto="Tente outro período, empreendimento, pesquisa ou fase da jornada."
              acao={<button type="button" className={BOTAO} onClick={limpar}>Limpar filtros</button>} />
          ) : (
            <Vazio icone={BarChart3} titulo="Nenhuma resposta neste período"
              texto="Os indicadores aparecem quando houver pesquisas respondidas por clientes. Respostas de teste não entram." />
          )}
        </div>
      ) : (
        // Três blocos com subtítulo discreto: dão ritmo à página e estrutura ao leitor de tela.
        <div aria-busy={atualizando} className={`flex flex-col gap-8 pt-2 transition-opacity ${atualizando ? 'opacity-60' : ''}`}>
          <Grupo titulo="Satisfação no período">
            <Indicadores m={painel.geral} />
            <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
              <EvolucaoNps mensal={painel.mensal} />
              <Distribuicao dist={q.data!.distribuicao} />
            </div>
          </Grupo>
          <Grupo titulo="Onde está melhor e pior">
            <Comparativo linhas={painel.comparativos[dim]} dim={dim} onDim={setDim} />
          </Grupo>
          {verDados && (
            <Grupo titulo="O que os clientes disseram">
              <Comentarios linhas={rel.data ?? []} carregando={rel.isLoading} erro={rel.error && !rel.data ? rel.error as Error : null}
                onTentar={() => rel.refetch()} />
            </Grupo>
          )}
          <p className="text-caption text-zinc-500 max-w-[100ch]">
            NPS = % de promotores (9 e 10) − % de detratores (0 a 6). CSAT = % de notas 4 e 5. CES = média de 1 a 7 (quanto maior, mais fácil).
            Respostas contam pela data da resposta; a taxa de resposta, pelos convites do período; tratativas, pela abertura. A fase da jornada é a
            da unidade quando o convite saiu. Respostas de teste nunca entram.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Blocos da página ─────────────────────────────────────────────────────────

/** Bloco com subtítulo discreto (14 px, cor secundária, sem negrito). */
function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-body text-zinc-400">{titulo}</h2>
      {children}
    </section>
  );
}

// ── Indicadores (KPI row) ────────────────────────────────────────────────────

function Bloco({ titulo, children, nota, className = '' }: { titulo: string; children: React.ReactNode; nota?: React.ReactNode; className?: string }) {
  return (
    <section aria-label={titulo} className={`${CARD} p-4 flex flex-col gap-2 min-w-0 ${className}`}>
      <h3 className="text-body font-medium text-zinc-300">{titulo}</h3>
      {children}
      {nota && <div className="mt-auto text-caption text-zinc-400">{nota}</div>}
    </section>
  );
}

/** Rosto de cada leitura na barra alta do NPS: com raiva, sério e feliz. */
const ROSTO: Record<Sentimento, LucideIcon> = { negativo: Angry, neutro: Meh, positivo: Smile };
/** Tinta do rosto e do número dentro da barra (o verde pede tinta escura no tema escuro; --sc-positivo-tinta). */
const TINTA: Record<Sentimento, string> = { negativo: '#ffffff', neutro: '#ffffff', positivo: 'var(--sc-positivo-tinta, #06302a)' };

function BarraLeitura({ m, fina, alta }: { m: Metricas; fina?: boolean; alta?: boolean }) {
  if (!m.npsN) return null;
  const partes: [Sentimento, number][] = [['negativo', m.detratores], ['neutro', m.neutros], ['positivo', m.promotores]];
  if (alta) {
    // Barra do card de NPS: mais alta, com o rosto e o percentual dentro de cada parte
    // (só o rosto quando a parte é estreita; nada abaixo de 6%). O texto abaixo da barra repete os números.
    const pct: Record<Sentimento, number | null> = { negativo: m.detratoresPct, neutro: m.neutrosPct, positivo: m.promotoresPct };
    return (
      <div className="flex w-full gap-[2px] h-7" role="img"
        aria-label={`Detratores ${m.detratoresPct}%, neutros ${m.neutrosPct}%, promotores ${m.promotoresPct}%`}>
        {partes.filter(([, n]) => n > 0).map(([s, n]) => {
          const Rosto = ROSTO[s];
          const p = pct[s] ?? 0;
          return (
            <span key={s} className="h-full min-w-0 overflow-hidden rounded-[3px] first:rounded-l-full last:rounded-r-full inline-flex items-center justify-center gap-1 px-1.5 text-caption font-medium tabular-nums"
              style={{ flexGrow: n, background: COR[s], color: TINTA[s] }}>
              {p >= 6 && <Rosto size={16} strokeWidth={2.25} className="shrink-0" aria-hidden />}
              {p >= 12 && <span className="truncate">{p}%</span>}
            </span>
          );
        })}
      </div>
    );
  }
  return (
    <div className={`flex w-full gap-[2px] ${fina ? 'h-1.5' : alta ? 'h-3.5' : 'h-2.5'}`} role="img"
      aria-label={`Detratores ${m.detratoresPct}%, neutros ${m.neutrosPct}%, promotores ${m.promotoresPct}%`}>
      {partes.filter(([, n]) => n > 0).map(([s, n]) => (
        <span key={s} className="h-full rounded-[2px] first:rounded-l-full last:rounded-r-full" style={{ flexGrow: n, background: COR[s] }} />
      ))}
    </div>
  );
}

function Legenda() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-zinc-400">
      {(['negativo', 'neutro', 'positivo'] as Sentimento[]).map(s => (
        <span key={s} className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full" style={{ background: COR[s] }} />{ROTULO_LEITURA[s]}</span>
      ))}
    </div>
  );
}

function Indicadores({ m }: { m: Metricas }) {
  return (
    // O NPS é o indicador principal: ocupa duas colunas (a linha inteira até xl).
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {/* Card de destaque: véu discreto e a barra de leitura como gráfico do card, ao lado do número. */}
      <section aria-label="NPS" className={`${CARD} sm:col-span-2 p-4 flex flex-col gap-3 min-w-0`} style={VEU_NPS}>
        <h3 className="text-body font-medium text-zinc-300">NPS</h3>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-6">
          <span className="text-metric font-semibold tabular-nums text-zinc-50 leading-none">{num(m.nps)}</span>
          {!!m.npsN && (
            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              <BarraLeitura m={m} alta />
              <span className="text-caption text-zinc-400 tabular-nums">
                {m.detratoresPct}% detratores · {m.neutrosPct}% neutros · {m.promotoresPct}% promotores
              </span>
            </div>
          )}
        </div>
        <div className="mt-auto text-caption text-zinc-400">{m.npsN ? textoResp(m.npsN) : 'Sem respostas NPS'}</div>
      </section>
      <Bloco titulo="CSAT" nota={m.csatN ? `% de notas 4 e 5 · ${textoResp(m.csatN)}` : 'Sem respostas CSAT'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.csat, '%')}</span>
      </Bloco>
      <Bloco titulo="CES" nota={m.cesN ? `média de 1 a 7 · ${textoResp(m.cesN)}` : 'Sem respostas CES'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.ces)}</span>
      </Bloco>
      <Bloco titulo="Taxa de resposta" nota={m.enviados ? `${m.respondidos} de ${m.enviados} convites` : 'Sem convites no período'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.taxa, '%')}</span>
      </Bloco>
      <Bloco titulo="Tratativas"
        nota={m.tratativas ? [`${m.tratativas} abertas no período`, textoNoPrazo(m),
          m.horasMedias != null && `${m.horasMedias} h em média`].filter(Boolean).join(' · ') : 'Nenhuma no período'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{m.pendentes}</span>
        <span className={`text-caption ${m.vencidas ? 'text-amber-300' : 'text-zinc-500'}`}>
          pendentes{m.vencidas ? ` · ${m.vencidas} com prazo vencido` : ''}
        </span>
      </Bloco>
    </div>
  );
}

// ── Evolução do NPS (linha, uma série) ───────────────────────────────────────

function EvolucaoNps({ mensal }: { mensal: { mes: string; rotulo: string; m: Metricas }[] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const [tabela, setTabela] = useState(false);
  const [caixa, W] = useLargura<HTMLDivElement>(640);
  const H = 220, E = 40, D = 12, T = 12, B = 26;
  const n = mensal.length;
  const x = (i: number) => (n <= 1 ? E + (W - E - D) / 2 : E + (i * (W - E - D)) / (n - 1));
  const y = (v: number) => T + ((100 - v) / 200) * (H - T - B);
  // Um rótulo de mês a cada ~56 px, para não encavalar em telas estreitas.
  const passo = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - E - D) / 56))));

  // Segmentos contínuos (mês sem NPS interrompe a linha).
  const segmentos: [number, number][][] = [];
  let atual: [number, number][] = [];
  mensal.forEach((l, i) => {
    if (l.m.nps == null) { if (atual.length) segmentos.push(atual); atual = []; return; }
    atual.push([x(i), y(l.m.nps)]);
  });
  if (atual.length) segmentos.push(atual);
  const linha = (pts: [number, number][]) => pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  // Área sob a linha até a base do gráfico, num degradê azul bem leve.
  const base = H - B;
  const area = (pts: [number, number][]) =>
    pts.length < 2 ? '' : `${linha(pts)}L${pts[pts.length - 1][0].toFixed(1)},${base}L${pts[0][0].toFixed(1)},${base}Z`;
  const idDegrade = `nps-area-${useId().replace(/:/g, '')}`;
  // Valor do último mês com NPS, escrito na ponta da linha.
  const ultimo = (() => {
    for (let i = n - 1; i >= 0; i--) if (mensal[i].m.nps != null) return i;
    return -1;
  })();
  const f = foco != null ? mensal[foco] : null;

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3 min-w-0`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-body font-medium text-zinc-300">NPS por mês</h3>
        <button type="button" className={LINK} onClick={() => setTabela(t => !t)}>{tabela ? 'Ver gráfico' : 'Ver tabela'}</button>
      </div>
      {n === 0 ? <p className="text-caption text-zinc-500">Sem dados no período.</p> : tabela ? (
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead><tr className={CAB_TABELA}><th className="px-3 py-2 font-medium">Mês</th><th className="px-3 py-2 font-medium text-right">NPS</th>
              <th className="px-3 py-2 font-medium text-right">Respostas NPS</th><th className="px-3 py-2 font-medium text-right">Taxa de resposta</th></tr></thead>
            <tbody>
              {mensal.map(l => (
                <tr key={l.mes} className={LINHA}>
                  <td className="px-3 py-2 text-zinc-300">{l.rotulo}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-200">{num(l.m.nps)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{l.m.npsN}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{num(l.m.taxa, '%')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={caixa} className="relative">
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="img" aria-label="NPS por mês (use Ver tabela para os números)"
            onMouseLeave={() => setFoco(null)}>
            <defs>
              <linearGradient id={idDegrade} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: COR_LINHA }} stopOpacity={0.18} />
                <stop offset="100%" style={{ stopColor: COR_LINHA }} stopOpacity={0} />
              </linearGradient>
            </defs>
            {/* Grade tracejada e discreta; o zero (fronteira entre NPS negativo e positivo) contínuo. */}
            {[-100, -50, 0, 50, 100].map(v => (
              <g key={v}>
                <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke={v === 0 ? ZERO : GRADE} strokeWidth={1}
                  strokeDasharray={v === 0 ? undefined : '2 4'} />
                <text x={E - 6} y={y(v) + 4} textAnchor="end" className="fill-zinc-500 tabular-nums" fontSize={FONTE_GRAFICO}>{v}</text>
              </g>
            ))}
            {mensal.map((l, i) => (i % passo === 0 || i === n - 1) && (
              <text key={l.mes} x={x(i)} y={H - 6} textAnchor="middle" className="fill-zinc-500" fontSize={FONTE_GRAFICO}>{l.rotulo}</text>
            ))}
            {f && <line x1={x(foco!)} x2={x(foco!)} y1={T} y2={H - B} stroke={EIXO} strokeWidth={1} />}
            {segmentos.map((s, i) => <path key={`a${i}`} d={area(s)} fill={`url(#${idDegrade})`} />)}
            {segmentos.map((s, i) => <path key={i} d={linha(s)} fill="none" style={{ stroke: COR_LINHA }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {mensal.map((l, i) => l.m.nps != null && (
              <circle key={l.mes} cx={x(i)} cy={y(l.m.nps)} r={foco === i ? 5 : 4} style={{ fill: COR_LINHA }} stroke={FUNDO_CARD} strokeWidth={2} />
            ))}
            {ultimo >= 0 && foco == null && (
              <text x={x(ultimo) + (x(ultimo) > W / 2 ? -8 : 8)} y={Math.max(T + 2, y(mensal[ultimo].m.nps!) - 10)} textAnchor={x(ultimo) > W / 2 ? 'end' : 'start'}
                className="fill-zinc-200 tabular-nums" fontSize={FONTE_GRAFICO}
                stroke={FUNDO_CARD} strokeWidth={3} paintOrder="stroke">
                {num(mensal[ultimo].m.nps)}
              </text>
            )}
            {mensal.map((l, i) => (
              <rect key={l.mes} x={x(i) - (W - E - D) / Math.max(1, n - 1) / 2} y={T} width={(W - E - D) / Math.max(1, n - 1)} height={H - T - B}
                fill="transparent" onMouseEnter={() => setFoco(i)} />
            ))}
          </svg>
          {f && (
            <div className={`${CAIXA} pointer-events-none absolute top-0 px-2.5 py-1.5 text-caption shadow-lg`}
              style={{ left: `${(x(foco!) / W) * 100}%`, transform: `translateX(${foco! > n / 2 ? '-105%' : '5%'})` }}>
              <div className="text-zinc-200 font-medium">{f.rotulo}</div>
              <div className="text-zinc-300 tabular-nums">NPS {num(f.m.nps)}</div>
              <div className="text-zinc-500 tabular-nums">{f.m.npsN} respostas NPS · taxa {num(f.m.taxa, '%')}</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ── Distribuição das notas (colunas) ─────────────────────────────────────────

function Distribuicao({ dist }: { dist: Record<Escala, { nota: number; qtd: number }[]> }) {
  const [escala, setEscala] = useState<Escala>('nps');
  const [foco, setFoco] = useState<number | null>(null);
  const dados = dist[escala] ?? [];
  const total = dados.reduce((s, d) => s + d.qtd, 0);
  const max = Math.max(1, ...dados.map(d => d.qtd));
  const [caixa, W] = useLargura<HTMLDivElement>(400);
  const H = 200, B = 22, T = 8;
  const larg = W / Math.max(1, dados.length);
  const f = foco != null ? dados[foco] : null;
  const idColuna = `dist-${useId().replace(/:/g, '')}`;

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3 min-w-0`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-medium text-zinc-300">Distribuição das notas</h3>
        <ControleSegmentado<Escala> ariaLabel="Escala" valor={escala} onChange={setEscala}
          opcoes={[{ id: 'nps', label: 'NPS' }, { id: 'csat', label: 'CSAT' }, { id: 'ces', label: 'CES' }]} />
      </div>
      {total === 0 ? <p className="text-caption text-zinc-500">Sem respostas nesta escala.</p> : (
        <>
          <div ref={caixa} className="relative">
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="img"
              aria-label={`Notas ${escala.toUpperCase()}: ${dados.map(d => `${d.nota}: ${d.qtd}`).join(', ')}`} onMouseLeave={() => setFoco(null)}>
              <defs>
                {(Object.keys(DEGRADE_SENTIMENTO) as Sentimento[]).map(k => (
                  <linearGradient key={k} id={`${idColuna}-${k}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" style={{ stopColor: DEGRADE_SENTIMENTO[k][0] }} />
                    <stop offset="100%" style={{ stopColor: DEGRADE_SENTIMENTO[k][1] }} />
                  </linearGradient>
                ))}
              </defs>
              <line x1={0} x2={W} y1={H - B} y2={H - B} stroke={EIXO} strokeWidth={1} />
              {dados.map((d, i) => {
                const h = (d.qtd / max) * (H - B - T);
                const s = sentimentoDaNota(escala, d.nota);
                // Colunas finas e centradas (até 28 px), com espaço entre elas.
                const lb = Math.min(28, larg * 0.6);
                const x0 = i * larg + (larg - lb) / 2;
                const r = Math.min(4, h, lb / 2);
                return (
                  <g key={d.nota} onMouseEnter={() => setFoco(i)}>
                    <rect x={i * larg} y={T} width={larg} height={H - B - T} fill="transparent" />
                    {d.qtd > 0 && (
                      <path fill={`url(#${idColuna}-${s})`} opacity={foco == null || foco === i ? 1 : 0.55}
                        d={`M${x0},${H - B} V${H - B - h + r} q0,-${r} ${r},-${r} H${x0 + lb - r} q${r},0 ${r},${r} V${H - B} Z`} />
                    )}
                    <text x={i * larg + larg / 2} y={H - 6} textAnchor="middle" className="fill-zinc-500 tabular-nums" fontSize={FONTE_GRAFICO}>{d.nota}</text>
                  </g>
                );
              })}
            </svg>
            {f && (
              <div className={`${CAIXA} pointer-events-none absolute top-0 px-2.5 py-1.5 text-caption shadow-lg`}
                style={{ left: `${((foco! + 0.5) * larg / W) * 100}%`, transform: `translateX(${foco! > dados.length / 2 ? '-105%' : '5%'})` }}>
                <div className="text-zinc-200 font-medium">Nota {f.nota}</div>
                <div className="text-zinc-400 tabular-nums">{f.qtd} {f.qtd === 1 ? 'resposta' : 'respostas'} · {Math.round((f.qtd / total) * 100)}%</div>
              </div>
            )}
          </div>
          <Legenda />
        </>
      )}
    </section>
  );
}

// ── Comparativo ──────────────────────────────────────────────────────────────

function Comparativo({ linhas, dim, onDim }: {
  linhas: { chave: string | null; nome: string; m: Metricas }[];
  dim: DimComparativo;
  onDim: (d: DimComparativo) => void;
}) {
  return (
    <section className={`${CARD} flex flex-col`}>
      {/* O subtítulo do bloco ("Onde está melhor e pior") faz o papel de título. */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <ControleSegmentado<DimComparativo> ariaLabel="Comparar por" valor={dim} onChange={onDim}
          opcoes={DIMENSOES.map(d => ({ id: d.id, label: d.label }))} />
        <Legenda />
      </div>
      <div className="overflow-x-auto border-t border-zinc-900">
        <table className="w-full text-body">
          <thead>
            <tr className={CAB_TABELA}>
              <th className="px-4 py-2.5 font-medium">{DIMENSOES.find(d => d.id === dim)!.coluna}</th>
              <th className="px-4 py-2.5 font-medium text-right">Respostas</th>
              <th className="px-4 py-2.5 font-medium text-right">NPS</th>
              <th className="px-4 py-2.5 font-medium min-w-[160px]">Leitura NPS</th>
              <th className="px-4 py-2.5 font-medium text-right">CSAT</th>
              <th className="px-4 py-2.5 font-medium text-right">CES</th>
              <th className="px-4 py-2.5 font-medium text-right">Taxa de resposta</th>
              <th className="px-4 py-2.5 font-medium text-right">Tratativas</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(l => (
              <tr key={l.chave ?? 'nulo'} className={LINHA}>
                <td className="px-4 py-2.5 text-zinc-200">{l.nome}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">
                  {l.m.respostas}{l.m.respostas > 0 && l.m.respostas < POUCAS && <span className="block text-caption text-zinc-500">poucas</span>}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-100 font-medium">{num(l.m.nps)}</td>
                <td className="px-4 py-2.5">
                  <BarraLeitura m={l.m} fina />
                  {!!l.m.npsN && <span className="text-caption text-zinc-500 tabular-nums">{l.m.detratoresPct}% · {l.m.neutrosPct}% · {l.m.promotoresPct}%</span>}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{num(l.m.csat, '%')}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{num(l.m.ces)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{num(l.m.taxa, '%')}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">
                  {l.m.tratativas}{l.m.vencidas > 0 && <span className="block text-caption text-amber-300">{l.m.vencidas} vencidas</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ── Comentários (só com acesso aos dados dos clientes) ───────────────────────

type FiltroLeitura = 'todas' | Sentimento;

function Comentarios({ linhas, carregando, erro, onTentar }: {
  linhas: LinhaRelatorio[]; carregando: boolean; erro: Error | null; onTentar: () => void;
}) {
  const [leitura, setLeitura] = useState<FiltroLeitura>('negativo');
  const [limite, setLimite] = useState(20);
  const com = linhas.filter(l => l.motivo && (leitura === 'todas' || l.sentimento === leitura));
  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      {/* O subtítulo do bloco ("O que os clientes disseram") faz o papel de título. */}
      <div className="flex flex-wrap items-center gap-3">
        <ControleSegmentado<FiltroLeitura> ariaLabel="Leitura da nota" valor={leitura} onChange={v => { setLeitura(v); setLimite(20); }}
          opcoes={[{ id: 'negativo', label: 'Negativas' }, { id: 'neutro', label: 'Neutras' }, { id: 'positivo', label: 'Positivas' }, { id: 'todas', label: 'Todas' }]} />
      </div>
      {carregando ? <div role="status"><Carregando /></div> : erro ? (
        // Falha nunca aparece como "nenhum comentário".
        <div role="alert">
          <Vazio icone={AlertTriangle} titulo="Não foi possível carregar os comentários"
            texto="Os indicadores acima continuam valendo. Tente de novo em instantes."
            acao={<button type="button" className={BOTAO} onClick={onTentar}><RotateCcw size={14} aria-hidden /> Tentar de novo</button>} />
        </div>
      ) : com.length === 0 ? (
        <Vazio icone={MessageSquareQuote} titulo="Nenhum comentário com esses filtros" />
      ) : (
        // Lista separada por linhas finas (sem caixa dentro do card): a fala do cliente em destaque, o resto em segundo plano.
        <ul className="flex flex-col divide-y divide-zinc-900">
          {com.slice(0, limite).map(l => (
            <li key={l.resposta_id} className="py-3 first:pt-1 last:pb-1 flex flex-col gap-1.5">
              <p className="text-body text-zinc-200 whitespace-pre-wrap max-w-[75ch]">“{l.motivo}”</p>
              <p className="text-caption text-zinc-500 inline-flex flex-wrap items-center gap-x-2">
                <span aria-hidden className="size-2 rounded-full" style={{ background: COR[l.sentimento] }} />
                <span className="tabular-nums">nota {l.nota} ({l.indicador.toUpperCase()})</span>
                <span>· {l.cliente ?? 'Cliente'} · {[l.empreendimento, l.unidade].filter(Boolean).join(' ')} · {l.pesquisa}</span>
                <span>· {new Date(l.respondido_em).toLocaleDateString('pt-BR')}</span>
                {l.tratativa && <span>· tratativa {l.tratativa === 'resolvida' ? 'resolvida' : l.tratativa === 'em_andamento' ? 'em andamento' : 'aberta'}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
      {com.length > limite && <button type="button" className={`${LINK} self-start`} onClick={() => setLimite(x => x + 20)}>Mostrar mais ({com.length - limite})</button>}
    </section>
  );
}
