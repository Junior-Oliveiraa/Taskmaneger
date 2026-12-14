// Vistoria e entrega (fase 4, item 20): agendamento, checklist e itens reprovados com prazo.
// Nada aqui grava data_vistoria / data_chaves da unidade: isso é um botão manual na tela.
import { diasEntre } from './sucessoCliente';

export type TipoInspecao = 'vistoria' | 'entrega';
export const TIPOS_INSPECAO: { id: TipoInspecao; label: string }[] = [
  { id: 'vistoria', label: 'Vistoria' },
  { id: 'entrega', label: 'Entrega das chaves' },
];
export type StatusInspecao = 'agendada' | 'realizada' | 'cancelada';
export const STATUS_INSPECAO: { id: StatusInspecao; label: string }[] = [
  { id: 'agendada', label: 'Agendada' },
  { id: 'realizada', label: 'Realizada' },
  { id: 'cancelada', label: 'Cancelada' },
];
export type SituacaoItem = 'pendente' | 'aprovado' | 'reprovado';
export const SITUACOES_ITEM: { id: SituacaoItem; label: string }[] = [
  { id: 'pendente', label: 'A conferir' },
  { id: 'aprovado', label: 'Aprovado' },
  { id: 'reprovado', label: 'Reprovado' },
];

export interface ItemInspecao {
  id?: string;
  descricao: string;
  situacao: SituacaoItem;
  observacao: string | null;
  prazo_correcao: string | null;
  corrigido_em: string | null;
}

export interface InspecaoSc {
  id: string;
  idreserva_cv: number;
  tipo: TipoInspecao;
  status: StatusInspecao;
  data: string;
  horario: string | null;
  responsavel: string | null;
  observacao: string | null;
  sc_inspecao_itens: (ItemInspecao & { ordem: number })[];
}

const BASE = ['Pintura', 'Piso e revestimentos', 'Instalações elétricas', 'Instalações hidráulicas', 'Esquadrias e vidros', 'Louças e metais', 'Limpeza'];
export const CHECKLIST_PADRAO: Record<TipoInspecao, string[]> = {
  vistoria: BASE,
  entrega: [...BASE, 'Chaves e controles entregues', 'Leitura dos medidores'],
};
export const itensPadrao = (tipo: TipoInspecao): ItemInspecao[] =>
  CHECKLIST_PADRAO[tipo].map(descricao => ({ descricao, situacao: 'pendente', observacao: null, prazo_correcao: null, corrigido_em: null }));

/** Primeiro problema que o banco também recusaria; null se está tudo certo. */
export function erroInspecao(
  i: { status: StatusInspecao; data: string; itens: ItemInspecao[] }, hoje: string,
): string | null {
  if (!i.data) return 'Informe a data.';
  if (i.status === 'realizada' && i.data > hoje) return 'Uma data futura não pode estar como realizada.';
  for (const it of i.itens) {
    if (!it.descricao.trim()) return 'Todo item do checklist precisa de descrição.';
    if (it.situacao === 'reprovado' && !it.prazo_correcao) return `Informe o prazo de correção do item "${it.descricao.trim()}".`;
  }
  return null;
}

/** Item reprovado que ainda não foi corrigido. */
export const reprovadoEmAberto = (it: Pick<ItemInspecao, 'situacao' | 'corrigido_em'>) => it.situacao === 'reprovado' && !it.corrigido_em;

export type PrazoItem = 'vencido' | 'hoje' | 'no_prazo' | 'sem_prazo';
export function prazoDoItem(it: Pick<ItemInspecao, 'prazo_correcao'>, hoje: string): PrazoItem {
  if (!it.prazo_correcao) return 'sem_prazo';
  const d = diasEntre(hoje, it.prazo_correcao);
  return d < 0 ? 'vencido' : d === 0 ? 'hoje' : 'no_prazo';
}

export function resumoChecklist(itens: Pick<ItemInspecao, 'situacao' | 'corrigido_em'>[]): string {
  if (!itens.length) return 'Sem checklist';
  const n = (s: SituacaoItem) => itens.filter(i => i.situacao === s).length;
  const abertos = itens.filter(reprovadoEmAberto).length;
  return [
    n('aprovado') && `${n('aprovado')} ${n('aprovado') === 1 ? 'aprovado' : 'aprovados'}`,
    n('reprovado') && `${n('reprovado')} ${n('reprovado') === 1 ? 'reprovado' : 'reprovados'}${abertos < n('reprovado') ? ` (${abertos} em aberto)` : ''}`,
    n('pendente') && `${n('pendente')} a conferir`,
  ].filter(Boolean).join(' · ');
}
