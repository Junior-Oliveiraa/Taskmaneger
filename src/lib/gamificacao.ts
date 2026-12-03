// Menu Gamificação (programa de prêmios dos corretores). Especificação completa
// em docs/gamificacao.md.
//
// Acesso pelo módulo 'gamificacao' da matriz de Perfis e acessos (migração
// 20261128130000: master começa com editar, os demais sem acesso).

import type { Permissoes } from './permissoes';
import { supabase } from './supabase';

export type GamificacaoAba =
  | 'painel'
  | 'campanhas'
  | 'kanban_periodos'
  | 'valor_ponto'
  | 'participantes'
  | 'visibilidade'
  | 'premios'
  | 'resgates'
  | 'notificacoes'
  | 'lp'
  | 'auditoria';

/**
 * Ponto exato de uma pendência do Painel. A aba aberta rola até ele e o
 * destaca por alguns segundos (useDestaque, em gamificacao/ui).
 */
export type FocoGamificacao =
  | 'kanban_pendentes'
  | 'resgates_andamento'
  | 'contestacoes'
  | 'campanhas_acao';

export const ABAS_GAMIFICACAO: { id: GamificacaoAba; label: string; descricao: string }[] = [
  { id: 'painel',          label: 'Painel',               descricao: 'Ativações, etapas pontuadas, pontos em aberto, pendências e os destaques do mês.' },
  { id: 'campanhas',       label: 'Campanhas',   descricao: 'Campanhas com público, empreendimentos, bônus, prêmios por posição e regulamento; resultado, contestações, ganhadores e simulador com o equivalente em reais.' },
  { id: 'kanban_periodos', label: 'Kanban e períodos',    descricao: 'Pontos por etapa do kanban, lançamento do programa, períodos de resgate e etapas alcançadas.' },
  { id: 'valor_ponto',     label: 'Valor do ponto',       descricao: 'Quanto vale um ponto em reais, igual para todo o programa e todos os empreendimentos. Os pontos dos prêmios seguem esse valor.' },
  { id: 'participantes',   label: 'Participantes',        descricao: 'Corretores, gerentes e donos de imobiliária vindos do CV: acesso, papel e bloqueios.' },
  { id: 'visibilidade',    label: 'Rankings e visibilidade', descricao: 'Rankings com datas próprias (podem cobrir vários períodos) e o que cada perfil vê em cada tipo de ranking.' },
  { id: 'premios',         label: 'Prêmios e resgates',   descricao: 'Catálogo de prêmios com foto e valor em reais (só a equipe vê), aprovações e entregas dos resgates.' },
  { id: 'resgates',        label: 'Resgates na sede',     descricao: 'Quem responde pelos resgates (recebe o aviso e conversa com o corretor), endereço e horário da sede para a retirada e o prazo padrão para o prêmio ficar pronto.' },
  { id: 'notificacoes',    label: 'Notificações',         descricao: 'Criar avisos para os corretores e escolher quem recebe.' },
  { id: 'lp',              label: 'Administrar a LP',     descricao: 'Textos, imagens, slides, vantagens, produtos e dúvidas da página do Programa de Parceiros, com prévia e publicação. Não é a LP da Tabela de Vendas.' },
  { id: 'auditoria',       label: 'Auditoria',            descricao: 'Quem alterou o quê e quando, com o antes e o depois. Só master e administrador.' },
];

/** Quem pode abrir o menu Gamificação: módulo 'gamificacao' com ver ou editar. */
export function podeVerGamificacao(p: Pick<Permissoes, 'pode'>): boolean {
  return p.pode('gamificacao');
}

/** Corretor da base do CV (Programa de Parceiros), para as listas dos formulários do Comercial. */
export interface CorretorCv { id: string; nome: string; imobiliaria: string }

/**
 * Lista usada nos formulários de visita e proposta. Lê pela função
 * gam_corretores_cv (código, nome e imobiliária; sem CPF), porque a equipe do
 * Comercial não tem acesso ao módulo Gamificação. O card guarda o código do
 * corretor escolhido daqui, e é por ele que a visita/proposta pontua.
 */
export async function fetchCorretoresCv(): Promise<CorretorCv[]> {
  const { data, error } = await supabase.rpc('gam_corretores_cv');
  if (error) throw error;
  return (data ?? []) as CorretorCv[];
}


export { reduzirImagem } from './imagem';

// Abrir um resgate a partir da caixa de entrada ou do sino: guarda o id até a
// aba Prêmios e resgates montar e consumir (mesmo esquema dos títulos do Sienge).
let resgateParaAbrir: string | null = null;
export const EVENTO_ABRIR_RESGATE = 'orbit:abrir-resgate';
export function solicitarAberturaResgate(id: string) {
  resgateParaAbrir = id;
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_RESGATE));
}
export function consumirAberturaResgate(): string | null {
  const id = resgateParaAbrir;
  resgateParaAbrir = null;
  return id;
}
export function haResgateParaAbrir(): boolean {
  return resgateParaAbrir != null;
}
