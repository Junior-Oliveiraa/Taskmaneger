import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, FileSpreadsheet, FileText, Loader2, MessageSquareQuote } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { BOTAO, CAB_TABELA, CAIXA, CARD, CAMPO, Carregando, LINHA, LINK, Lista, Vazio } from '../gamificacao/ui';
import { hojeBrasilia } from '../../lib/sucessoCliente';
import type { Escala, Sentimento } from '../../lib/scPesquisa';
import {
  DIMENSOES, PERIODOS, ROTULO_FASE, datasDoPeriodo, montarPainel, tabelaComparativo, tabelaRespostas,
  type DimComparativo, type FiltrosPainel, type LinhaRelatorio, type Metricas, type Periodo,
} from '../../lib/scPainel';
import { CHAVE_PAINEL, baixarCsv, baixarExcel, baixarPdf, carregarPainel, carregarRelatorio } from '../../lib/scPainelApi';

// Painel (fase 5): NPS, CSAT, CES, taxa de resposta e tratativas, com evolução
// mensal, distribuição das notas e comparativos por empreendimento, pesquisa e
// fase da jornada. Tudo respeita os filtros, inclusive os arquivos.
// verDados = false (perfil Diretoria): só números agregados — sem comentários
// nem a planilha de respostas, que têm dados pessoais.

// Leitura da nota: escala divergente (negativa · neutra · positiva), validada no
// fundo escuro; sempre com legenda e números escritos ao lado (nunca só cor).
const COR: Record<Sentimento, string> = { negativo: '#ef4444', neutro: '#71717a', positivo: '#10b981' };
const COR_LINHA = '#3b82f6';
const ROTULO_LEITURA: Record<Sentimento, string> = { negativo: 'Detratores', neutro: 'Neutros', positivo: 'Promotores' };

const num = (v: number | null, sufixo = '') => (v == null ? '—' : `${v.toLocaleString('pt-BR')}${sufixo}`);
const POUCAS = 5;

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

  const filtros: FiltrosPainel = useMemo(() => {
    const d = periodo === 'personalizado' ? { de: deManual || null, ate: ateManual || null } : datasDoPeriodo(periodo, hojeBrasilia());
    return { ...d, empreendimentos: emp ? [Number(emp)] : [], pesquisas: pesquisa ? [pesquisa] : [], fases: fase ? [fase] : [] };
  }, [periodo, deManual, ateManual, emp, pesquisa, fase]);

  const q = useQuery({ queryKey: [...CHAVE_PAINEL, filtros], queryFn: () => carregarPainel(filtros), staleTime: 60_000 });
  const rel = useQuery({ queryKey: [...CHAVE_PAINEL, 'relatorio', filtros], queryFn: () => carregarRelatorio(filtros), enabled: verDados, staleTime: 60_000 });
  const painel = useMemo(() => (q.data ? montarPainel(q.data) : null), [q.data]);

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
      <div className="flex flex-wrap items-center gap-2">
        <Lista<Periodo> ariaLabel="Período" valor={periodo} onChange={setPeriodo} className="min-w-[170px]"
          opcoes={PERIODOS.map(p => ({ value: p.id, label: p.label }))} />
        {periodo === 'personalizado' && (
          <>
            <input type="date" className={CAMPO} value={deManual} onChange={e => setDeManual(e.target.value)} aria-label="De" />
            <input type="date" className={CAMPO} value={ateManual} onChange={e => setAteManual(e.target.value)} aria-label="Até" />
          </>
        )}
        <Lista<string> ariaLabel="Empreendimento" valor={emp} onChange={setEmp} className="min-w-[190px]"
          opcoes={[{ value: '', label: 'Todos os empreendimentos' }, ...(opcoes?.empreendimentos ?? []).map(e => ({ value: String(e.id), label: e.nome }))]} />
        <Lista<string> ariaLabel="Pesquisa" valor={pesquisa} onChange={setPesquisa} className="min-w-[170px]"
          opcoes={[{ value: '', label: 'Todas as pesquisas' }, ...(opcoes?.pesquisas ?? []).map(p => ({ value: p.id, label: p.nome }))]} />
        <Lista<string> ariaLabel="Fase da jornada" valor={fase} onChange={setFase} className="min-w-[150px]"
          opcoes={[{ value: '', label: 'Todas as fases' }, ...['compra', 'obra', 'vistoria', 'entregue'].map(f => ({ value: f, label: ROTULO_FASE[f] }))]} />
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={BOTAO} disabled={!painel || !!gerando}
            onClick={() => gerar('xlsx', () => baixarExcel(painel!, q.data!, filtros, verDados ? rel.data ?? [] : null))}>
            {icone('xlsx', FileSpreadsheet)} Excel
          </button>
          <button type="button" className={BOTAO} disabled={!painel || !!gerando} onClick={() => gerar('pdf', () => baixarPdf(painel!, q.data!, filtros))}>
            {icone('pdf', FileText)} PDF
          </button>
          <button type="button" className={BOTAO} disabled={!painel || !!gerando}
            onClick={() => gerar('csv', () => baixarCsv(`sucesso-do-cliente-por-${dim}`, tabelaComparativo(painel!, dim)))}>
            {icone('csv', Download)} CSV
          </button>
          {verDados && (
            <button type="button" className={BOTAO} disabled={!rel.data || !!gerando}
              onClick={() => gerar('resp', () => baixarCsv('sucesso-do-cliente-respostas', tabelaRespostas(rel.data!)))}>
              {icone('resp', Download)} Respostas (CSV)
            </button>
          )}
        </div>
      </div>
      {erroArquivo && <p role="alert" className="text-body text-red-300">{erroArquivo}</p>}

      {q.isLoading ? <Carregando texto="Calculando indicadores…" /> : q.error ? (
        <p className="text-body text-red-300">{(q.error as Error).message}</p>
      ) : !painel || (painel.geral.respostas === 0 && painel.geral.enviados === 0) ? (
        <div className={CARD}>
          <Vazio icone={BarChart3} titulo="Nenhuma resposta neste período"
            texto="Os indicadores aparecem quando houver pesquisas respondidas por clientes. Respostas de teste não entram." />
        </div>
      ) : (
        <>
          <Indicadores m={painel.geral} />
          <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
            <EvolucaoNps mensal={painel.mensal} />
            <Distribuicao dist={q.data!.distribuicao} />
          </div>
          <Comparativo linhas={painel.comparativos[dim]} dim={dim} onDim={setDim} />
          {verDados && <Comentarios linhas={rel.data ?? []} carregando={rel.isLoading} />}
          <p className="text-caption text-zinc-500 max-w-[100ch]">
            NPS = % de promotores (9 e 10) − % de detratores (0 a 6). CSAT = % de notas 4 e 5. CES = média de 1 a 7 (quanto maior, mais fácil).
            Respostas contam pela data da resposta; a taxa de resposta, pelos convites do período; tratativas, pela abertura. A fase da jornada é a
            da unidade quando o convite saiu. Respostas de teste nunca entram.
          </p>
        </>
      )}
    </div>
  );
}

// ── Indicadores (KPI row) ────────────────────────────────────────────────────

function Bloco({ titulo, children, nota }: { titulo: string; children: React.ReactNode; nota?: React.ReactNode }) {
  return (
    <section aria-label={titulo} className={`${CARD} p-4 flex flex-col gap-2 min-w-0`}>
      <h3 className="text-body font-medium text-zinc-300">{titulo}</h3>
      {children}
      {nota && <div className="mt-auto text-caption text-zinc-400">{nota}</div>}
    </section>
  );
}

function BarraLeitura({ m, fina }: { m: Metricas; fina?: boolean }) {
  if (!m.npsN) return null;
  const partes: [Sentimento, number][] = [['negativo', m.detratores], ['neutro', m.neutros], ['positivo', m.promotores]];
  return (
    <div className={`flex w-full gap-[2px] ${fina ? 'h-1.5' : 'h-2.5'}`} role="img"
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
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Bloco titulo="NPS" nota={m.npsN ? `${m.npsN} ${m.npsN === 1 ? 'resposta' : 'respostas'}${m.npsN < POUCAS ? ' · poucas respostas, leia com cuidado' : ''}` : 'Sem respostas NPS'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.nps)}</span>
        <BarraLeitura m={m} />
        {!!m.npsN && (
          <span className="text-caption text-zinc-400 tabular-nums">
            {m.detratoresPct}% detratores · {m.neutrosPct}% neutros · {m.promotoresPct}% promotores
          </span>
        )}
      </Bloco>
      <Bloco titulo="CSAT" nota={m.csatN ? `% de notas 4 e 5 · ${m.csatN} ${m.csatN === 1 ? 'resposta' : 'respostas'}` : 'Sem respostas CSAT'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.csat, '%')}</span>
      </Bloco>
      <Bloco titulo="CES" nota={m.cesN ? `média de 1 a 7 · ${m.cesN} ${m.cesN === 1 ? 'resposta' : 'respostas'}` : 'Sem respostas CES'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.ces)}</span>
      </Bloco>
      <Bloco titulo="Taxa de resposta" nota={m.enviados ? `${m.respondidos} de ${m.enviados} convites` : 'Sem convites no período'}>
        <span className="text-metric font-semibold tabular-nums text-zinc-50">{num(m.taxa, '%')}</span>
      </Bloco>
      <Bloco titulo="Tratativas"
        nota={m.tratativas ? [`${m.tratativas} abertas no período`, m.noPrazoPct != null && `${m.noPrazoPct}% resolvidas no prazo`,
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
  const W = 640, H = 220, E = 40, D = 12, T = 12, B = 26;
  const n = mensal.length;
  const x = (i: number) => (n <= 1 ? E + (W - E - D) / 2 : E + (i * (W - E - D)) / (n - 1));
  const y = (v: number) => T + ((100 - v) / 200) * (H - T - B);
  const passo = Math.max(1, Math.ceil(n / 12));

  // Segmentos contínuos (mês sem NPS interrompe a linha).
  const caminhos: string[] = [];
  let atual = '';
  mensal.forEach((l, i) => {
    if (l.m.nps == null) { if (atual) caminhos.push(atual); atual = ''; return; }
    atual += `${atual ? 'L' : 'M'}${x(i).toFixed(1)},${y(l.m.nps).toFixed(1)}`;
  });
  if (atual) caminhos.push(atual);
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
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="NPS por mês (use Ver tabela para os números)"
            onMouseLeave={() => setFoco(null)}>
            {[-100, -50, 0, 50, 100].map(v => (
              <g key={v}>
                <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#52525b' : '#27272a'} strokeWidth={1} />
                <text x={E - 6} y={y(v) + 4} textAnchor="end" className="fill-zinc-500" fontSize={11}>{v}</text>
              </g>
            ))}
            {mensal.map((l, i) => (i % passo === 0 || i === n - 1) && (
              <text key={l.mes} x={x(i)} y={H - 6} textAnchor="middle" className="fill-zinc-500" fontSize={11}>{l.rotulo}</text>
            ))}
            {f && <line x1={x(foco!)} x2={x(foco!)} y1={T} y2={H - B} stroke="#3f3f46" strokeWidth={1} />}
            {caminhos.map((d, i) => <path key={i} d={d} fill="none" stroke={COR_LINHA} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {mensal.map((l, i) => l.m.nps != null && (
              <circle key={l.mes} cx={x(i)} cy={y(l.m.nps)} r={foco === i ? 5 : 4} fill={COR_LINHA} stroke="#121214" strokeWidth={2} />
            ))}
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
  const W = 400, H = 200, B = 22, T = 8;
  const larg = W / Math.max(1, dados.length);
  const f = foco != null ? dados[foco] : null;

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3 min-w-0`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-medium text-zinc-300">Distribuição das notas</h3>
        <ControleSegmentado<Escala> ariaLabel="Escala" valor={escala} onChange={setEscala}
          opcoes={[{ id: 'nps', label: 'NPS' }, { id: 'csat', label: 'CSAT' }, { id: 'ces', label: 'CES' }]} />
      </div>
      {total === 0 ? <p className="text-caption text-zinc-500">Sem respostas nesta escala.</p> : (
        <>
          <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
              aria-label={`Notas ${escala.toUpperCase()}: ${dados.map(d => `${d.nota}: ${d.qtd}`).join(', ')}`} onMouseLeave={() => setFoco(null)}>
              <line x1={0} x2={W} y1={H - B} y2={H - B} stroke="#3f3f46" strokeWidth={1} />
              {dados.map((d, i) => {
                const h = (d.qtd / max) * (H - B - T);
                const s = sentimentoDaNota(escala, d.nota);
                return (
                  <g key={d.nota} onMouseEnter={() => setFoco(i)}>
                    <rect x={i * larg} y={T} width={larg} height={H - B - T} fill="transparent" />
                    {d.qtd > 0 && (
                      <path fill={COR[s]} opacity={foco == null || foco === i ? 1 : 0.55}
                        d={`M${i * larg + 2},${H - B} V${H - B - h + Math.min(4, h)} q0,-${Math.min(4, h)} ${Math.min(4, h)},-${Math.min(4, h)} H${(i + 1) * larg - 2 - Math.min(4, h)} q${Math.min(4, h)},0 ${Math.min(4, h)},${Math.min(4, h)} V${H - B} Z`} />
                    )}
                    <text x={i * larg + larg / 2} y={H - 6} textAnchor="middle" className="fill-zinc-500" fontSize={11}>{d.nota}</text>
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
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h3 className="text-body font-medium text-zinc-300">Comparativo</h3>
        <div className="flex flex-wrap items-center gap-4">
          <Legenda />
          <ControleSegmentado<DimComparativo> ariaLabel="Comparar por" valor={dim} onChange={onDim}
            opcoes={DIMENSOES.map(d => ({ id: d.id, label: d.label }))} />
        </div>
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

function Comentarios({ linhas, carregando }: { linhas: LinhaRelatorio[]; carregando: boolean }) {
  const [leitura, setLeitura] = useState<FiltroLeitura>('negativo');
  const [limite, setLimite] = useState(20);
  const com = linhas.filter(l => l.motivo && (leitura === 'todas' || l.sentimento === leitura));
  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-body font-medium text-zinc-300">O que os clientes disseram</h3>
        <ControleSegmentado<FiltroLeitura> ariaLabel="Leitura da nota" valor={leitura} onChange={v => { setLeitura(v); setLimite(20); }}
          opcoes={[{ id: 'negativo', label: 'Negativas' }, { id: 'neutro', label: 'Neutras' }, { id: 'positivo', label: 'Positivas' }, { id: 'todas', label: 'Todas' }]} />
      </div>
      {carregando ? <Carregando /> : com.length === 0 ? (
        <Vazio icone={MessageSquareQuote} titulo="Nenhum comentário com esses filtros" />
      ) : (
        <ul className="flex flex-col gap-2">
          {com.slice(0, limite).map(l => (
            <li key={l.resposta_id} className={`${CAIXA} px-3 py-2 flex flex-col gap-1`}>
              <p className="text-body text-zinc-200 whitespace-pre-wrap">“{l.motivo}”</p>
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
