// Sucesso do Cliente — jornadas (linha do tempo de pesquisas por empreendimento).
// Regras puras usadas pela aba Jornada; as mesmas valem no banco
// (sc_salvar_jornada e sc_candidatos_interno em
// supabase/migrations/20261213260000_sucesso_cliente_jornadas.sql).
import type { Gatilho } from './scPesquisa';

export type GatilhoJornada = Exclude<Gatilho, 'manual'>;

export interface EtapaJornada {
  pesquisa_id: string;
  gatilho: GatilhoJornada;
  prazo_dias: number;
}

export interface Jornada {
  id: string;
  nome: string;
  ativa: boolean;
  ativada_em: string | null;
  empreendimentos: number[];
  etapas: EtapaJornada[];
}

/** Rascunho do editor (id nulo = nova). */
export interface RascunhoJornada {
  id: string | null;
  nome: string;
  empreendimentos: number[];
  etapas: EtapaJornada[];
}

/** As fases da linha do tempo, na ordem, com o fato de onde o prazo conta. */
export const FASES_JORNADA: { gatilho: GatilhoJornada; nome: string; fato: string; prazoPadrao: number }[] = [
  { gatilho: 'contrato', nome: 'Compra', fato: 'o contrato', prazoPadrao: 7 },
  { gatilho: 'obra', nome: 'Obra', fato: 'a compra', prazoPadrao: 90 },
  { gatilho: 'vistoria', nome: 'Vistoria', fato: 'a vistoria', prazoPadrao: 3 },
  { gatilho: 'chaves', nome: 'Entrega das chaves', fato: 'a entrega', prazoPadrao: 7 },
  { gatilho: 'pos_entrega', nome: 'Pós-entrega', fato: 'a entrega', prazoPadrao: 90 },
  { gatilho: 'um_ano', nome: '1 ano', fato: 'a entrega', prazoPadrao: 365 },
];

export const LIMITE_ETAPAS = 40;

export function limitesPrazo(g: GatilhoJornada): { min: number; max: number } {
  return g === 'obra' ? { min: 30, max: 365 } : { min: 0, max: 730 };
}

/** "7 dias após o contrato"; obra: "A cada 90 dias e após visita à obra". */
export function frasePrazo(g: GatilhoJornada, dias: number): string {
  const d = dias === 1 ? '1 dia' : `${dias} dias`;
  if (g === 'obra') return `A cada ${d} e após visita à obra`;
  const fato = FASES_JORNADA.find(f => f.gatilho === g)!.fato;
  if (dias === 0) return `No dia d${fato}`;
  return `${d} após ${fato}`;
}

/** Etapas da fase, por prazo. */
export function etapasDaFase(etapas: EtapaJornada[], g: GatilhoJornada): EtapaJornada[] {
  return etapas.filter(e => e.gatilho === g).sort((a, b) => a.prazo_dias - b.prazo_dias);
}

/** Primeiro problema do rascunho (mesmas regras do banco), ou null. */
export function validarJornada(r: RascunhoJornada, outras: Jornada[], nomeEmp: (id: number) => string): string | null {
  const nome = r.nome.trim();
  if (!nome || nome.length > 80) return 'Dê um nome à jornada (até 80 caracteres).';
  if (!r.empreendimentos.length) return 'Escolha pelo menos um empreendimento.';
  for (const id of r.empreendimentos) {
    const dona = outras.find(j => j.id !== r.id && j.empreendimentos.includes(id));
    if (dona) return `${nomeEmp(id)} já está na jornada ${dona.nome}. Tire-o de lá antes.`;
  }
  if (r.etapas.length > LIMITE_ETAPAS) return `Use no máximo ${LIMITE_ETAPAS} pesquisas na jornada.`;
  const vistas = new Set<string>();
  for (const e of r.etapas) {
    const chave = `${e.pesquisa_id}/${e.gatilho}`;
    if (vistas.has(chave)) return 'A mesma pesquisa aparece duas vezes na mesma fase.';
    vistas.add(chave);
    const { min, max } = limitesPrazo(e.gatilho);
    if (!Number.isInteger(e.prazo_dias) || e.prazo_dias < min || e.prazo_dias > max) {
      return e.gatilho === 'obra' ? 'Na obra, o ciclo vai de 30 a 365 dias.' : 'Prazo de 0 a 730 dias.';
    }
  }
  return null;
}

/** Empreendimentos sem jornada ativa: seguem o "Quando" de cada pesquisa. */
export function semJornadaAtiva(todos: number[], jornadas: Jornada[]): number[] {
  const tomados = new Set(jornadas.filter(j => j.ativa).flatMap(j => j.empreendimentos));
  return todos.filter(id => !tomados.has(id));
}

/** Rascunho igual ao salvo? (para o botão Salvar e o aviso ao sair). */
export function mesmoConteudo(r: RascunhoJornada, j: Jornada | undefined): boolean {
  if (!j) return false;
  const emp = (l: number[]) => [...l].sort((a, b) => a - b).join();
  const eta = (l: EtapaJornada[]) => l.map(e => `${e.gatilho}/${e.pesquisa_id}/${e.prazo_dias}`).sort().join();
  return r.nome.trim() === j.nome && emp(r.empreendimentos) === emp(j.empreendimentos) && eta(r.etapas) === eta(j.etapas);
}
