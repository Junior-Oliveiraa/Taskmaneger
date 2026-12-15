import { LpCorretorImovel, LpCorretorPlanta, LpCorretorPublicColuna, LpCorretorPublicRegra, LpCorretorPublicUnidade, SiengeColunaTipo, SiengeVendaSituacao } from '../types';

export const LP_CORRETOR_BASE_PATH = '/tabela';
// Rota da página de validação. Separada de /tabela de propósito: ela serve a
// tabela ao vivo, inclusive valores ainda não publicados, então o endereço é o
// token — e não pode ser deduzível a partir do slug público.
export const LP_VALIDACAO_BASE_PATH = '/validacao';
export const REGRA_PREFIX = 'regra:';

/** Endereço público completo de uma LP, para copiar/compartilhar. */
export function lpCorretorUrl(slug: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${LP_CORRETOR_BASE_PATH}/${slug}`;
}

/** Endereço da página de validação — o token é o segredo, trate como senha. */
export function lpValidacaoUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${LP_VALIDACAO_BASE_PATH}/${token}`;
}

// ─── Tema da página pública ───────────────────────────────────────────────
// Chave própria, separada do `orbit:theme` do app interno: quem abre a LP é o
// corretor ou o cliente dele, e a preferência de um não deve mexer na do outro
// nem depender de sessão. O escuro segue como padrão — é o visual da marca e o
// que a página sempre teve.

export type LpTema = 'escuro' | 'claro';

export const LP_TEMA_STORAGE_KEY = 'orbit:lp-tema';

export function temaLpSalvo(): LpTema {
  try {
    return localStorage.getItem(LP_TEMA_STORAGE_KEY) === 'claro' ? 'claro' : 'escuro';
  } catch {
    // Safari em navegação privada bloqueia o localStorage; o padrão resolve.
    return 'escuro';
  }
}

/**
 * Aplica o tema no <html>. A classe `dark` é a mesma chave que o index.css usa
 * (`:root:not(.dark)` carrega o tema claro), então trocá-la reescreve a paleta
 * inteira da página sem nenhum estilo paralelo.
 */
export function aplicarTemaLp(tema: LpTema): void {
  const root = document.documentElement;
  root.classList.toggle('dark', tema === 'escuro');
  root.style.colorScheme = tema === 'escuro' ? 'dark' : 'light';
}

/** Slug default a partir do nome do empreendimento (editável no painel). */
export function slugifyLpSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Monta o link de reserva no CVCRM. `{unidade}` é o placeholder; um template
 * sem ele funciona como link único do empreendimento.
 */
export function buildReservaUrl(template: string | null, unidade: string): string | null {
  const t = template?.trim();
  if (!t) return null;
  return t.replace(/\{unidade\}/gi, encodeURIComponent(unidade));
}

// Colunas reais e calculadas compartilham a mesma sequência visual (mesmo
// critério de mergeColunasRegras na tabela interna), então a LP espelha a
// ordem configurada lá.
export interface LpColunaEntry {
  id: string;
  label: string;
  tipo: SiengeColunaTipo | 'calculada';
  read: (u: LpCorretorPublicUnidade) => number | string | undefined;
}

export function mergeLpColunas(colunas: LpCorretorPublicColuna[], regras: LpCorretorPublicRegra[]): LpColunaEntry[] {
  const entries: { sortOrder: number; isColuna: boolean; entry: LpColunaEntry }[] = [
    ...colunas.map(c => ({
      sortOrder: c.sortOrder,
      isColuna: true,
      entry: { id: c.key, label: c.label, tipo: c.tipo, read: (u: LpCorretorPublicUnidade) => u.camposExtra[c.key] },
    })),
    ...regras.map(r => ({
      sortOrder: r.sortOrder,
      isColuna: false,
      entry: { id: `${REGRA_PREFIX}${r.id}`, label: r.titulo, tipo: 'calculada' as const, read: (u: LpCorretorPublicUnidade) => u.calculados[r.id] },
    })),
  ];
  entries.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.isColuna === b.isColuna ? 0 : a.isColuna ? -1 : 1;
  });
  return entries.map(e => e.entry);
}

export function formatMoeda(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Valor de célula já formatado conforme o tipo da coluna; '—' quando vazio. */
export function formatLpValor(tipo: LpColunaEntry['tipo'], value: number | string | undefined): string {
  if (value == null || value === '') return '—';
  if (tipo === 'texto') return String(value);
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!isFinite(n) || n === 0) return tipo === 'area' ? '—' : '—';
  if (tipo === 'area') return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²`;
  if (tipo === 'numero') return n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return formatMoeda(n);
}

// A RPC já entrega bloqueada e permuta como "vendida"; os rótulos permanecem
// completos porque o tipo é compartilhado com o app interno.
export const LP_SITUACAO_LABELS: Record<SiengeVendaSituacao, string> = {
  disponivel: 'Disponível',
  reservado: 'Reservado',
  vendida: 'Vendida',
  permuta: 'Permuta',
  bloqueada: 'Bloqueada',
};

const limpar = (lista: string[] | undefined) => (lista || []).map(s => s.trim().toLowerCase()).filter(Boolean);

/** Andar da unidade para uma dada terminação: o que sobra do número ao tirar
 *  a terminação do fim (ex.: '1601' menos '01' = '16'), sem zeros à esquerda —
 *  é o que permite comparar '3' com '03'. */
function andarPorTerminacao(alvo: string, terminacao: string): string {
  return alvo.slice(0, alvo.length - terminacao.length).replace(/^0+/, '') || '0';
}

/**
 * Plantas de uma unidade, em ordem de especificidade:
 *
 *   1. Plantas que listam a unidade explicitamente — planta própria. Ganham de
 *      tudo e, mais importante, **desligam as plantas por terminação** para essa
 *      unidade: a cobertura 1601 termina em '01' como a 101 e a 201, mas tem
 *      planta própria e não pode herdar a do tipo.
 *   2. Plantas por terminação (ex.: '01' pega 101, 201, 1101), aplicadas só a
 *      quem não tem planta própria. Se a planta também tem andares
 *      informados, só bate quando o andar da unidade está na lista — é o que
 *      separa duas plantas com a mesma terminação em andares diferentes; sem
 *      andar informado, a terminação sozinha decide, como antes.
 *   3. Plantas gerais (sem unidades e sem terminações) — o pavimento, que vale
 *      para o empreendimento inteiro, inclusive para as coberturas.
 *
 * Antes de todas elas vem a localização: o pavimento com a unidade marcada.
 * Ela fica fora da regra 1 de propósito — listar a unidade numa localização
 * não pode desligar a planta da unidade, que é justamente o segundo slide.
 * Localização sem unidade informada não aparece em lugar nenhum: um pavimento
 * com uma unidade marcada não serve a nenhuma outra.
 */
export function plantasDaUnidade(plantas: LpCorretorPlanta[], unidade: string): LpCorretorPlanta[] {
  const alvo = unidade.trim().toLowerCase();

  const localizacoes = plantas.filter(p => p.localizacao && limpar(p.unidades).includes(alvo));
  const comuns = plantas.filter(p => !p.localizacao);

  const proprias = comuns.filter(p => limpar(p.unidades).includes(alvo));
  const semLista = comuns.filter(p => limpar(p.unidades).length === 0);

  const porTerminacao = proprias.length > 0
    ? []
    : semLista.filter(p => {
        const andares = limpar(p.andares);
        return limpar(p.terminacoes).some(t => {
          if (!alvo.endsWith(t)) return false;
          return andares.length === 0 || andares.includes(andarPorTerminacao(alvo, t));
        });
      });

  const gerais = semLista.filter(p => limpar(p.terminacoes).length === 0);

  return [...localizacoes, ...proprias, ...porTerminacao, ...gerais];
}

/**
 * Unidade que o nome de um arquivo aponta, entre as unidades do empreendimento,
 * ou null. Casa pelos números do nome: 'PLANTA-303---TIPO-1-ID1.jpg' tem 303, 1
 * e 1, e só 303 é unidade; 'LJ-03.png' tem 03, que é o número de 'Loja 03'.
 * Vence o número mais longo que bata, e só quando ele aponta uma unidade só —
 * na dúvida o campo fica vazio para a pessoa preencher, em vez de ligar a
 * imagem à unidade errada.
 */
export function unidadeDoArquivo(nomeArquivo: string, unidades: string[]): string | null {
  const numeros = (nomeArquivo.replace(/\.[^.]+$/, '').match(/\d+/g) || [])
    .sort((a, b) => b.length - a.length);
  const semZeros = (s: string) => s.replace(/^0+/, '') || '0';
  const unicas = [...new Set(unidades.map(u => u.trim()).filter(Boolean))];
  for (const n of numeros) {
    const exatas = unicas.filter(u => u.replace(/\D/g, '') === n);
    if (exatas.length === 1) return exatas[0];
    if (exatas.length > 1) continue;
    const aproximadas = unicas.filter(u => /\d/.test(u) && semZeros(u.replace(/\D/g, '')) === semZeros(n));
    if (aproximadas.length === 1) return aproximadas[0];
  }
  return null;
}

/** Primeira coluna de área do empreendimento — base do filtro de metragem. */
export function colunaMetragem(colunas: LpCorretorPublicColuna[]): LpCorretorPublicColuna | null {
  return colunas.find(c => c.tipo === 'area') || null;
}

/** Valor numérico de uma coluna para a unidade; 0 quando ausente ou textual. */
export function valorNumerico(unidade: LpCorretorPublicUnidade, key: string): number {
  const v = unidade.camposExtra[key];
  if (typeof v === 'number') return v;
  const n = Number(String(v ?? '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}

/**
 * Faixa [min, max] exata de uma lista de números — sem arredondar para fora.
 * Arredondar anunciava metragem que não existe: a menor loja de 121,44 m²
 * aparecia como "121 m²" nas pontas do filtro, e o corretor procurava na tabela
 * uma unidade que nunca foi cadastrada. As pontas do slider são leitura de
 * catálogo tanto quanto controle, então precisam ser valores reais.
 */
export function faixaDe(valores: number[]): [number, number] {
  if (valores.length === 0) return [0, 0];
  return [Math.min(...valores), Math.max(...valores)];
}

/** Ordenação natural das unidades (101, 102, ..., 1001). */
export function sortUnidades(unidades: LpCorretorPublicUnidade[], agruparPorImovel = false): LpCorretorPublicUnidade[] {
  return [...unidades].sort((a, b) => {
    // Terceiros: as unidades de um mesmo imóvel formam um bloco. Ordenar só
    // pelo número intercalaria imóveis diferentes, e a coluna Imóvel viraria
    // uma coluna de nomes alternados em vez de um agrupamento.
    if (agruparPorImovel) {
      const ia = a.imovel?.trim() || '￿';
      const ib = b.imovel?.trim() || '￿';
      const porImovel = ia.localeCompare(ib, 'pt-BR', { numeric: true, sensitivity: 'base' });
      if (porImovel !== 0) return porImovel;
    }
    return a.unidade.localeCompare(b.unidade, 'pt-BR', { numeric: true });
  });
}

/**
 * Cadastro do imóvel a que a unidade pertence, ou null. O vínculo é o nome —
 * comparado sem caixa nem espaço sobrando, porque de um lado ele foi digitado
 * na tabela de vendas e do outro escolhido no painel.
 */
export function imovelDaUnidade(
  imoveis: LpCorretorImovel[],
  nome: string | null | undefined
): LpCorretorImovel | null {
  const alvo = (nome || '').trim().toLowerCase();
  if (!alvo) return null;
  return imoveis.find(im => im.nome.trim().toLowerCase() === alvo) || null;
}
