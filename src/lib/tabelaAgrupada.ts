// Regras da tabela agrupada usadas tanto pela tela da Tabela de Vendas (Orbit)
// quanto pela página do corretor. As colunas são criadas em cada
// empreendimento; na agrupada, as de mesmo nome viram uma só.
//
// normalizarRotulo e ehColunaArea espelham lp_norm_rotulo e lp_eh_coluna_area
// no banco (migration 20261201215041): o painel grava 'rotulo:<nome>' e a
// função do banco compara com o nome normalizado de cada coluna, então os dois
// lados precisam produzir o mesmo texto.

export const ROTULO_PREFIX = 'rotulo:';

/** "  Área   Privativa " → "area privativa". */
export function normalizarRotulo(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Tira o "(15%)" que o banco acrescenta ao título das regras: "Sinal (15%)" → "Sinal". */
export function semPercentual(label: string): string {
  return label.replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*%\s*\)\s*$/, '').trim();
}

interface ColunaBase {
  key: string;
  label: string;
  tipo: string;
  sortOrder: number;
}

/**
 * Coluna de área de um empreendimento. A do tipo 'area' é a certa; sem ela, a
 * numérica cujo nome diz área — Green Park e Vivenda guardam o "m²" como
 * número comum. Moeda e texto ficam de fora, senão "Valor m²" passaria.
 */
export function ehColunaArea(c: Pick<ColunaBase, 'key' | 'label' | 'tipo'>): boolean {
  return c.tipo === 'area' || (c.tipo === 'numero' && /área|area|metragem|m²|m2/i.test(`${c.label} ${c.key}`));
}

export function colunaAreaDe<C extends ColunaBase>(colunas: C[]): C | null {
  return colunas.find(c => c.tipo === 'area') || colunas.find(c => ehColunaArea(c)) || null;
}

export interface ColunaUnificada {
  /** 'rotulo:<nome normalizado>' — o que o painel da agrupada grava. */
  id: string;
  /** Nome como foi escrito no primeiro empreendimento que tem a coluna. */
  label: string;
  tipo: string;
  /** Key da coluna em cada empreendimento que a tem. */
  chaves: Map<string, string>;
}

/**
 * Colunas extras da agrupada: as de todos os empreendimentos, juntadas por
 * nome. A de área fica de fora (ela tem coluna própria, "Área"). A ordem
 * segue a dos empreendimentos e, dentro de cada um, a ordem das colunas dele.
 */
export function colunasUnificadas<C extends ColunaBase>(membros: { projectId: string; colunas: C[] }[]): ColunaUnificada[] {
  const porRotulo = new Map<string, ColunaUnificada>();
  for (const m of membros) {
    const area = colunaAreaDe(m.colunas);
    for (const c of [...m.colunas].sort((a, b) => a.sortOrder - b.sortOrder)) {
      if (area && c.key === area.key) continue;
      const rotulo = normalizarRotulo(c.label);
      if (!rotulo) continue;
      const id = `${ROTULO_PREFIX}${rotulo}`;
      const existente = porRotulo.get(id);
      if (existente) {
        if (!existente.chaves.has(m.projectId)) existente.chaves.set(m.projectId, c.key);
      } else {
        porRotulo.set(id, { id, label: c.label.trim(), tipo: c.tipo, chaves: new Map([[m.projectId, c.key]]) });
      }
    }
  }
  return [...porRotulo.values()];
}
