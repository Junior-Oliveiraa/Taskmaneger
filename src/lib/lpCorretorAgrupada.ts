import { LpCorretorImovel, LpCorretorPlanta, LpCorretorPublicColuna, LpCorretorPublicData, LpCorretorPublicUnidade } from '../types';
import { LP_SITUACAO_LABELS, LpColunaEntry, mergeLpColunas, valorNumerico } from './lpCorretor';
import { colunaAreaDe, colunasUnificadas } from './tabelaAgrupada';

// Tabela Corretor agrupada: a RPC entrega cada empreendimento reunido inteiro,
// com a configuração da LP dele (ver migrations 20261201213610 e
// 20261201215041). Aqui eles viram uma tabela só — Empreendimento / Un. /
// Valor / Área / [colunas escolhidas no painel da agrupada] / Disponibilidade —
// sem perder o que é de cada um: as colunas, as plantas, o link de reserva e o
// material que, na página própria do empreendimento, fica no topo.

/** Chave sintética da área unificada: cada empreendimento guarda a sua com outro nome. */
export const AREA_KEY = '__area';

export interface MembroLp {
  projectId: string;
  nome: string;
  /** Colunas visíveis da LP do empreendimento — o card da unidade mostra todas. */
  entradas: LpColunaEntry[];
  plantas: LpCorretorPlanta[];
  cvcrmTemplate: string | null;
  /**
   * O material do topo da página do empreendimento (fotos, descrição, ficha,
   * book) no formato do cadastro de imóvel de terceiros, para o card expandido
   * usar o mesmo resumo que a tabela de terceiros já mostra.
   */
  resumo: LpCorretorImovel;
}

export interface TabelaAgrupada {
  /** Já ordenadas: empreendimentos na ordem do painel, unidades em ordem natural. */
  unidades: LpCorretorPublicUnidade[];
  membros: MembroLp[];
  membroDe: Map<string, MembroLp>;
  /** Null quando nenhum empreendimento tem coluna de área. */
  colunaArea: LpCorretorPublicColuna | null;
  /** Área, as colunas unificadas da linha e Disponibilidade, depois de Valor. */
  entradasLinha: LpColunaEntry[];
  /** Lê o empreendimento da unidade — vira os botões de filtro no lugar da tipologia. */
  entradaEmpreendimento: LpColunaEntry;
}

/** Mantido para quem já importava daqui. */
export function colunaAreaDoMembro(colunas: LpCorretorPublicColuna[]): LpCorretorPublicColuna | null {
  return colunaAreaDe(colunas);
}

export function montarTabelaAgrupada(data: LpCorretorPublicData): TabelaAgrupada {
  const membros: MembroLp[] = [];
  const membroDe = new Map<string, MembroLp>();
  const unidades: LpCorretorPublicUnidade[] = [];
  let temArea = false;

  for (const m of data.membros || []) {
    const nome = m.projeto.nome;
    const membro: MembroLp = {
      projectId: m.projeto.id,
      nome,
      entradas: mergeLpColunas(m.colunas, m.regras),
      plantas: m.config.plantas || [],
      cvcrmTemplate: m.config.cvcrmUrlTemplate,
      resumo: {
        id: m.projeto.id,
        nome,
        descricao: m.config.descricao,
        bookUrl: m.config.bookUrl,
        fotosUrl: null,
        imagens: m.config.imagens || [],
        fichaTecnica: m.config.fichaTecnica || [],
      },
    };
    membros.push(membro);

    const area = colunaAreaDe(m.colunas);
    if (area) temArea = true;
    const doMembro = m.unidades
      .map(u => {
        const valorArea = area ? valorNumerico(u, area.key) : 0;
        const unidade: LpCorretorPublicUnidade = {
          ...u,
          // O nome do empreendimento ocupa o lugar do imóvel de terceiros: é a
          // mesma coluna fixa à esquerda, o mesmo agrupamento e o mesmo PDF.
          imovel: nome,
          camposExtra: { ...u.camposExtra, [AREA_KEY]: valorArea > 0 ? valorArea : '' },
        };
        membroDe.set(u.id, membro);
        return unidade;
      })
      .sort((a, b) => a.unidade.localeCompare(b.unidade, 'pt-BR', { numeric: true }));
    unidades.push(...doMembro);
  }

  // Colunas de mesmo nome em empreendimentos diferentes são uma só; cada
  // unidade lê a key do próprio empreendimento, e quem não tem a coluna fica
  // com "—". Só entram na linha as marcadas como Linha no painel da agrupada.
  const naLinha = new Set(data.config.colunasLinha || []);
  const extras: LpColunaEntry[] = colunasUnificadas((data.membros || []).map(m => ({ projectId: m.projeto.id, colunas: m.colunas })))
    .filter(c => naLinha.has(c.id))
    .map(c => ({
      id: c.id,
      label: c.label,
      tipo: c.tipo as LpColunaEntry['tipo'],
      read: (u: LpCorretorPublicUnidade) => {
        const m = membroDe.get(u.id);
        const key = m ? c.chaves.get(m.projectId) : undefined;
        return key ? u.camposExtra[key] : undefined;
      },
    }));

  const entradaArea: LpColunaEntry = { id: AREA_KEY, label: 'Área', tipo: 'area', read: u => u.camposExtra[AREA_KEY] };
  const entradaDisponibilidade: LpColunaEntry = {
    id: '__disponibilidade',
    label: 'Disponibilidade',
    tipo: 'texto',
    read: u => LP_SITUACAO_LABELS[u.situacao],
  };

  return {
    unidades,
    membros,
    membroDe,
    colunaArea: temArea ? { key: AREA_KEY, label: 'Área', tipo: 'area', sortOrder: 0 } : null,
    entradasLinha: [entradaArea, ...extras, entradaDisponibilidade],
    entradaEmpreendimento: { id: '__empreendimento', label: 'Empreendimento', tipo: 'texto', read: u => u.imovel ?? undefined },
  };
}
