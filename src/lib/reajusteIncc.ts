// Reajuste INCC-DI automático: a sugestão do mês e a decisão de cada tabela.
// A regra mora no banco (migrações 20261212160000, 20261212170000 e 20261212180000); aqui só
// os tipos, as chamadas e a formatação usadas pela página /reajuste/<id>.
import { supabase } from './supabase';

export const REAJUSTE_BASE_PATH = '/reajuste';

export type StatusSolicitacao = 'aberta' | 'encerrada' | 'rejeitada';
export type StatusItem = 'pendente' | 'aprovada' | 'dispensada' | 'rejeitada' | 'expirada';

export interface ColunaSimulada {
  key: string;
  label: string;
  antes: number | null;
  depois: number | null;
}

export interface ItemReajuste {
  id: string;
  versao_id: string;
  versao: string;
  versoes_do_projeto: number;
  projeto: string;
  status: StatusItem;
  decidido_por: string | null;
  decidido_em: string | null;
  revisao_id: string | null;
  unidades: number;
  // colunas: as que recebem o índice; calculadas: regras de cálculo da tabela
  // (sinal, parcelas, valor do m²…) refeitas sobre o valor reajustado.
  exemplo: { unidade: string; situacao: string; colunas: ColunaSimulada[]; calculadas: ColunaSimulada[] | null } | null;
}

export interface SolicitacaoReajuste {
  id: string;
  mes: string;
  mes_br: string;
  indice_competencia: string;
  indice_mes_br: string;
  percentual: number;
  fonte: string | null;
  teste: boolean;
  status: StatusSolicitacao;
  criada_em: string;
  encerrada_em: string | null;
  rejeitada_por: string | null;
  pode_decidir: boolean;
  // Avisos: um por dia nos 7 primeiros dias; depois só no dia escolhido em
  // "Adiar aviso" (até o último dia do mês). Datas em yyyy-mm-dd (Brasília).
  agenda?: {
    hoje: string;
    avisar_em: string | null;
    avisar_motivo: 'lembrete' | 'agendado' | null;
    janela_fim: string | null;
    limite: string;
    adiada_por: string | null;
    adiada_em: string | null;
  };
  itens: ItemReajuste[];
}

// ─── Aprovadores (painel Reajuste da Tabela de Vendas, só administrador) ───

export interface AprovadorReajuste { user_id: string; nome: string; ativo: boolean; teste: boolean; tem_telefone: boolean }
export interface UsuarioCandidato { id: string; nome: string; tem_telefone: boolean }

export async function carregarAprovadores() {
  const { data, error } = await supabase.rpc('reajuste_aprovadores_painel');
  if (error) throw new Error(error.message);
  return data as { aprovadores: AprovadorReajuste[]; usuarios: UsuarioCandidato[] };
}

export async function salvarAprovador(userId: string, ativo: boolean, teste: boolean) {
  const { error } = await supabase.rpc('reajuste_aprovador_salvar', { p_user: userId, p_ativo: ativo, p_teste: teste });
  if (error) throw new Error(error.message);
}

export async function removerAprovador(userId: string) {
  const { error } = await supabase.rpc('reajuste_aprovador_remover', { p_user: userId });
  if (error) throw new Error(error.message);
}

export async function adiarAviso(id: string, data: string) {
  const { error } = await supabase.rpc('reajuste_adiar', { p_id: id, p_data: data });
  if (error) throw new Error(error.message);
}

/** yyyy-mm-dd → "qua., 20/01" */
export function diaBR(iso: string | null | undefined): string {
  if (!iso) return '';
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12)).toLocaleDateString('pt-BR', {
    timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit',
  });
}

/** yyyy-mm-dd + n dias */
export function somaDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

export async function carregarSolicitacao(id: string): Promise<SolicitacaoReajuste> {
  const { data, error } = await supabase.rpc('reajuste_detalhe', { p_id: id });
  if (error) throw new Error(error.message);
  const s = data as SolicitacaoReajuste;
  return { ...s, percentual: Number(s.percentual) };
}

export async function decidirTabelas(id: string, itens: string[], acao: 'aprovar' | 'dispensar') {
  const { data, error } = await supabase.rpc('reajuste_decidir', { p_id: id, p_itens: itens, p_acao: acao });
  if (error) throw new Error(error.message);
  return data as { decididas: number; ja_decididas: number };
}

export async function rejeitarSolicitacao(id: string) {
  const { error } = await supabase.rpc('reajuste_rejeitar', { p_id: id });
  if (error) throw new Error(error.message);
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const moeda = (v: number | null | undefined) => (v == null ? '—' : BRL.format(v));

/** 0,19% — duas casas, ou mais se o índice tiver. */
export function percentualBR(v: number): string {
  const casas = Math.max(2, Math.min(4, (String(v).split('.')[1] ?? '').length));
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
}

export function dataHoraBR(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export const ROTULO_STATUS: Record<StatusItem, string> = {
  pendente: 'Pendente',
  aprovada: 'Reajustada',
  dispensada: 'Dispensada',
  rejeitada: 'Rejeitada',
  expirada: 'Expirada',
};

export const ROTULO_SITUACAO: Record<string, string> = {
  disponivel: 'disponível',
  vendida: 'vendida',
  permuta: 'permuta',
  bloqueada: 'bloqueada',
  reservado: 'reservada',
};
