// Conteúdo da LP do Programa de Parceiros (etapa 5). Fica no banco (gam_lp,
// rascunho e publicado); aqui só o formato, o padrão e as regras de exibição.
// Sem dependências do app interno: a página pública também usa.

export type BlocoId = 'abertura' | 'vantagens' | 'produtos' | 'campanhas' | 'cadastro';

export interface LpSlide { id: string; imagem: string | null; titulo: string; texto: string; botao: string; link: string; visivel: boolean; inicio: string | null; fim: string | null }
export interface LpVantagem { id: string; titulo: string; texto: string; imagem: string | null; visivel: boolean }
export interface LpProduto {
  id: string; nome: string; resumo: string; foto: string | null; botao: string; link: string; visivel: boolean;
  /** Ficha como no site institucional (texto livre; vazio = não mostra). Ex.: "Lançamento", "Jatiúca", "2 a 3 quartos", "52 a 91 m²". */
  situacao?: string; bairro?: string; quartos?: string; area?: string;
}
export interface LpPergunta { id: string; pergunta: string; resposta: string; visivel: boolean }

export interface LpConteudo {
  blocos: { id: BlocoId; visivel: boolean }[];
  abertura: { titulo: string; texto: string; botao_participar: string; botao_entrar: string; nota: string; slides: LpSlide[] };
  vantagens: { titulo: string; texto: string; itens: LpVantagem[] };
  produtos: { titulo: string; texto: string; itens: LpProduto[] };
  campanhas: { titulo: string; texto: string; titulo_premios: string };
  cadastro: { titulo: string; texto: string; botao: string; regulamento: string; faq: LpPergunta[] };
  contato: { whatsapp: string; texto_sem_cadastro: string; texto_suporte: string };
  area: { boas_vindas: string; texto_loja: string; texto_rankings: string };
}

/** Dados vivos que a página pública mostra junto com o conteúdo. */
export interface LpDados {
  conteudo: LpConteudo | null;
  campanhas: {
    id: string; nome: string; descricao: string | null; capa_url: string | null; inicio: string; fim: string;
    /** Pontos por empreendimento na campanha (não há ponto padrão). */
    pontos?: { empreendimento: string; visita: number; proposta: number; venda: number }[];
    /** Público da campanha: autonomos, corretores, imobiliarias. */
    classificacoes?: string[];
    /** Limite do bônus de metas por participante (null = sem limite). */
    bonus_teto?: number | null;
    metas?: { etapa: string; quantidade: number; janela: string; bonus: number }[];
    /** Prêmio de cada posição: do catálogo (nome e foto) ou em pontos (nome null). */
    premios?: { tipo: string; posicao: number; nome: string | null; foto_url: string | null; pontos: number | null }[];
  }[];
  premios:{ id: string; nome: string; descricao: string | null; foto_url: string; pontos: number; valor_estimado: number | null }[];
  /** Maior ponto de cada etapa entre as campanhas no ar (a LP mostra "até +N"). */
  etapas: { etapa: string; pontos: number }[];
}

export const BLOCO_LABEL: Record<BlocoId, string> = {
  abertura: 'Abertura e slides',
  vantagens: 'Vantagens',
  produtos: 'Empreendimentos',
  campanhas: 'Campanhas e prêmios',
  cadastro: 'Cadastro, regulamento e dúvidas',
};

// Ordem do design da LP: abertura, como pontuar/prêmios/campanhas, vantagens, produtos, cadastro.
const BLOCOS: BlocoId[] = ['abertura', 'campanhas', 'vantagens', 'produtos', 'cadastro'];

export const LP_PADRAO: LpConteudo = {
  blocos: BLOCOS.map(id => ({ id, visivel: true })),
  abertura: { titulo: '', texto: '', botao_participar: 'Quero participar', botao_entrar: 'Entrar', nota: '', slides: [] },
  vantagens: { titulo: '', texto: '', itens: [] },
  produtos: { titulo: '', texto: '', itens: [] },
  campanhas: { titulo: '', texto: '', titulo_premios: 'Prêmios da loja' },
  cadastro: { titulo: '', texto: '', botao: 'Criar minha senha', regulamento: '', faq: [] },
  contato: { whatsapp: '', texto_sem_cadastro: '', texto_suporte: '' },
  area: { boas_vindas: '', texto_loja: '', texto_rankings: '' },
};

/**
 * Completa um conteúdo vindo do banco com o padrão (campos novos ou ausentes)
 * e garante os cinco blocos, uma vez cada, na ordem salva.
 */
export function mesclarLp(c: Partial<LpConteudo> | null | undefined): LpConteudo {
  const x = (c ?? {}) as Partial<LpConteudo>;
  const vistos = new Set<BlocoId>();
  const blocos = (Array.isArray(x.blocos) ? x.blocos : [])
    .filter(b => BLOCOS.includes(b?.id) && !vistos.has(b.id) && (vistos.add(b.id), true))
    .map(b => ({ id: b.id, visivel: b.visivel !== false }));
  for (const id of BLOCOS) if (!vistos.has(id)) blocos.push({ id, visivel: true });
  return {
    blocos,
    abertura: { ...LP_PADRAO.abertura, ...x.abertura, slides: x.abertura?.slides ?? [] },
    vantagens: { ...LP_PADRAO.vantagens, ...x.vantagens, itens: x.vantagens?.itens ?? [] },
    produtos: { ...LP_PADRAO.produtos, ...x.produtos, itens: x.produtos?.itens ?? [] },
    campanhas: { ...LP_PADRAO.campanhas, ...x.campanhas },
    cadastro: { ...LP_PADRAO.cadastro, ...x.cadastro, faq: x.cadastro?.faq ?? [] },
    contato: { ...LP_PADRAO.contato, ...x.contato },
    area: { ...LP_PADRAO.area, ...x.area },
  };
}

/** Slide aparece se estiver visível, tiver imagem e estiver dentro do período (datas AAAA-MM-DD). */
export function slideNoAr(s: LpSlide, hoje: string): boolean {
  if (!s.visivel || !s.imagem) return false;
  if (s.inicio && hoje < s.inicio) return false;
  if (s.fim && hoje > s.fim) return false;
  return true;
}

/** Link do WhatsApp (só dígitos com DDI). */
export function linkWhatsapp(numero: string, texto?: string): string | null {
  const n = numero.replace(/\D/g, '');
  if (n.length < 10) return null;
  return `https://wa.me/${n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

/** Identificador curto para itens novos das listas. */
export function novoId(prefixo: string): string {
  return `${prefixo}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Move um item da lista uma posição para cima (-1) ou para baixo (+1). */
export function mover<T>(lista: T[], i: number, delta: -1 | 1): T[] {
  const j = i + delta;
  if (j < 0 || j >= lista.length) return lista;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}
