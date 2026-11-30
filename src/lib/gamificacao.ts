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
  | 'calculadora'
  | 'notificacoes'
  | 'lp'
  | 'auditoria';

export const ABAS_GAMIFICACAO: { id: GamificacaoAba; label: string; descricao: string }[] = [
  { id: 'painel',          label: 'Painel',               descricao: 'Ativações, etapas pontuadas, pontos em aberto, pendências e os destaques do mês.' },
  { id: 'campanhas',       label: 'Campanhas',   descricao: 'Campanhas com público, empreendimentos, bônus, prêmios por posição e regulamento; resultado, contestações, ganhadores e simulador com o equivalente em reais.' },
  { id: 'kanban_periodos', label: 'Kanban e períodos',    descricao: 'Pontos por etapa do kanban, lançamento do programa, períodos de resgate e etapas alcançadas.' },
  { id: 'valor_ponto',     label: 'Valor do ponto',       descricao: 'Quanto vale um ponto em reais, igual para todo o programa e todos os empreendimentos. Os pontos dos prêmios seguem esse valor.' },
  { id: 'participantes',   label: 'Participantes',        descricao: 'Corretores, gerentes e donos de imobiliária vindos do CV: acesso, papel e bloqueios.' },
  { id: 'visibilidade',    label: 'Rankings e visibilidade', descricao: 'Rankings com datas próprias (podem cobrir vários períodos) e o que cada perfil vê em cada tipo de ranking.' },
  { id: 'premios',         label: 'Prêmios e resgates',   descricao: 'Catálogo de prêmios com foto e valor em reais (só a equipe vê), aprovações e entregas dos resgates.' },
  { id: 'calculadora',     label: 'Calculadora de premiação', descricao: 'Qual premiação faz a meta acontecer? Informe a meta e a conversão; visitas, propostas, pontuação e os prêmios são calculados a partir do VGV.' },
  { id: 'notificacoes',    label: 'Notificações',         descricao: 'Criar avisos para os corretores e escolher quem recebe.' },
  { id: 'lp',              label: 'Administrar a LP',     descricao: 'Textos, imagens, slides, vantagens, produtos e dúvidas da página do Programa de Parceiros, com prévia e publicação. Não é a LP da Tabela de Vendas.' },
  { id: 'auditoria',       label: 'Auditoria',            descricao: 'Quem alterou o quê e quando, com o antes e o depois. Só master e administrador.' },
];

/** Quem pode abrir o menu Gamificação: módulo 'gamificacao' com ver ou editar. */
export function podeVerGamificacao(p: Pick<Permissoes, 'pode'>): boolean {
  return p.pode('gamificacao');
}

/** Corretor da base do CV (Programa de Parceiros), para as listas dos formulários do Comercial. */
export interface CorretorCv { nome: string; imobiliaria: string }

/**
 * Lista usada nos formulários de visita e proposta. Lê pela função
 * gam_corretores_cv (só nome e imobiliária), porque a equipe do Comercial não
 * tem acesso ao módulo Gamificação. O corretor escolhido daqui é o que pontua.
 */
export async function fetchCorretoresCv(): Promise<CorretorCv[]> {
  const { data, error } = await supabase.rpc('gam_corretores_cv');
  if (error) throw error;
  return (data ?? []) as CorretorCv[];
}


export { reduzirImagem } from './imagem';
