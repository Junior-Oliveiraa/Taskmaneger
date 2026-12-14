// Sucesso do Cliente — fase 5: leitura do painel e do relatório, e os arquivos
// (Excel, CSV e PDF) que respeitam os filtros da tela.
import { supabase } from './supabase';
import { CHAVE_SC } from './sucessoClienteApi';
import {
  AVISO_FICTICIOS, COLUNAS_METRICAS, descreverFiltros, nomeArquivoPainel, paraCsv, tabelaComparativo, tabelaMensal, tabelaRespostas, valoresMetricas,
  type Celula, type DadosPainel, type FiltrosPainel, type LinhaRelatorio, type Painel,
} from './scPainel';

export const CHAVE_PAINEL = [...CHAVE_SC, 'painel'] as const;

const paraRpc = (f: FiltrosPainel) => ({
  de: f.de, ate: f.ate, empreendimentos: f.empreendimentos, pesquisas: f.pesquisas, fases: f.fases,
  ficticios: !!f.ficticios,
});

/** Só números agregados: liberado também para quem tem apenas os Indicadores (Diretoria). */
export async function carregarPainel(f: FiltrosPainel): Promise<DadosPainel> {
  const { data, error } = await supabase.rpc('sc_painel', { p: paraRpc(f) });
  if (error) throw new Error(error.message);
  return data as DadosPainel;
}

/** Respostas linha a linha, com cliente e comentários (módulo Clientes e pesquisas). */
export async function carregarRelatorio(f: FiltrosPainel): Promise<LinhaRelatorio[]> {
  const { data, error } = await supabase.rpc('sc_relatorio_respostas', { p: paraRpc(f) });
  if (error) throw new Error(error.message);
  return (data ?? []) as LinhaRelatorio[];
}

// ── Arquivos ─────────────────────────────────────────────────────────────────

function baixar(conteudo: BlobPart, tipo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const hojeArquivo = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

export function baixarCsv(nome: string, t: { cabecalho: string[]; linhas: Celula[][] }) {
  baixar(paraCsv(t.cabecalho, t.linhas), 'text/csv;charset=utf-8', `${nome}-${hojeArquivo()}.csv`);
}

function linhasResumo(p: Painel): Celula[][] {
  return COLUNAS_METRICAS.map((c, i) => [c, valoresMetricas(p.geral)[i]]);
}

/** Planilha com o resumo, os comparativos e, para quem pode, as respostas. */
export async function baixarExcel(p: Painel, dados: DadosPainel, f: FiltrosPainel, respostas: LinhaRelatorio[] | null) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const filtros = descreverFiltros(f, dados.opcoes).map(t => [t]);
  const resumo = XLSX.utils.aoa_to_sheet([
    ['Sucesso do Cliente — indicadores'], ...filtros, [`Gerado em ${new Date(dados.gerado_em).toLocaleString('pt-BR')}`], [],
    ['Indicador', 'Valor'], ...linhasResumo(p),
  ]);
  resumo['!cols'] = [{ wch: 28 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, resumo, 'Resumo');
  const folha = (nome: string, t: { cabecalho: string[]; linhas: Celula[][] }) => {
    const s = XLSX.utils.aoa_to_sheet([t.cabecalho, ...t.linhas]);
    s['!cols'] = t.cabecalho.map((c, i) => ({ wch: i === 0 ? 28 : Math.max(10, c.length + 2) }));
    XLSX.utils.book_append_sheet(wb, s, nome);
  };
  folha('Por mês', tabelaMensal(p));
  folha('Por empreendimento', tabelaComparativo(p, 'emp'));
  folha('Por pesquisa', tabelaComparativo(p, 'pesquisa'));
  folha('Por fase', tabelaComparativo(p, 'fase'));
  if (respostas) folha('Respostas', tabelaRespostas(respostas));
  XLSX.writeFile(wb, `${nomeArquivoPainel('sucesso-do-cliente', f)}-${hojeArquivo()}.xlsx`);
}

/** PDF do painel: só números (pode ser repassado à diretoria). */
export async function baixarPdf(p: Painel, dados: DadosPainel, f: FiltrosPainel) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const M = 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Sucesso do Cliente — indicadores', M, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90);
  const linhasFiltro = [...descreverFiltros(f, dados.opcoes), `Gerado em ${new Date(dados.gerado_em).toLocaleString('pt-BR')}`];
  linhasFiltro.forEach((t, i) => {
    // O aviso de dados fictícios sai em vermelho, para não passar despercebido.
    if (t === AVISO_FICTICIOS) doc.setTextColor(185, 28, 28);
    else doc.setTextColor(90);
    doc.text(t, M, 23 + i * 4.5);
  });
  doc.setTextColor(0);
  let y = 23 + linhasFiltro.length * 4.5 + 3;

  const estilo = {
    styles: { fontSize: 8, cellPadding: 1.6 },
    headStyles: { fillColor: [30, 41, 59] as [number, number, number], textColor: 255, fontStyle: 'bold' as const },
    margin: { left: M, right: M },
  };
  const fmt = (v: Celula) => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('pt-BR') : v);
  const tabela = (titulo: string, t: { cabecalho: string[]; linhas: Celula[][] }) => {
    if (y > 180) { doc.addPage(); y = 16; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(titulo, M, y);
    doc.setFont('helvetica', 'normal');
    autoTable(doc, { ...estilo, startY: y + 2, head: [t.cabecalho], body: t.linhas.map(l => l.map(fmt)) });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
  };
  tabela('Resumo', { cabecalho: COLUNAS_METRICAS, linhas: [valoresMetricas(p.geral)] });
  tabela('Por mês', tabelaMensal(p));
  tabela('Por empreendimento', tabelaComparativo(p, 'emp'));
  tabela('Por pesquisa', tabelaComparativo(p, 'pesquisa'));
  tabela('Por fase da jornada', tabelaComparativo(p, 'fase'));
  doc.setFontSize(8);
  doc.setTextColor(110);
  doc.text('NPS = % de promotores (9–10) − % de detratores (0–6). CSAT = % de notas 4–5. CES = média de 1 a 7. '
    + 'Taxa de resposta pelos convites do período. Respostas de teste não entram.', M, Math.min(y, 200));
  doc.save(`${nomeArquivoPainel('sucesso-do-cliente', f)}-${hojeArquivo()}.pdf`);
}
