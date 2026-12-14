// Fila de prioridades do Sucesso do Cliente (fase 4, item 17).
// Junta o que precisa de ação hoje: tratativas vencidas, detratores sem tratativa,
// entregas próximas e empreendimentos com venda e sem data de entrega (item 22).
// Função pura: quem chama decide o que mostrar (fictícios, permissão).
import { diasEntre } from './sucessoCliente';
import type { Sentimento } from './scPesquisa';
import { atrasada, type TratativaSc } from './scTratativa';

export type TipoFila = 'vencida' | 'plano' | 'detrator' | 'entrega' | 'sem_previsao';

export const ROTULO_FILA: Record<TipoFila, string> = {
  vencida: 'Tratativas vencidas',
  plano: 'Planos de ação vencidos',
  detrator: 'Detratores sem tratativa',
  entrega: 'Entregas próximas',
  sem_previsao: 'Sem data de entrega',
};

/** Ordem em que os grupos aparecem. */
export const ORDEM_FILA: TipoFila[] = ['vencida', 'plano', 'detrator', 'entrega', 'sem_previsao'];

/** Entregas a partir de hoje até este número de dias entram na fila. */
export const DIAS_ENTREGA_PROXIMA = 60;

export interface RespostaFila {
  id: string;
  idpessoa_cv: number | null;
  idreserva_cv?: number | null;
  indicador: string;
  nota: number;
  sentimento: Sentimento;
  respondido_em: string;
}

export interface EmpreendimentoFila {
  idempreendimento_cv: number;
  nome: string;
  data_prevista_entrega: string | null;
}

export interface ReservaFila {
  idempreendimento_cv: number;
  /** Reserva viva: sem distrato nem cancelamento. */
  ativa: boolean;
  data_chaves: string | null;
}

export interface ItemFila {
  chave: string;
  tipo: TipoFila;
  tratativa?: string;
  resposta?: string;
  idpessoa?: number | null;
  idempreendimento?: number | null;
  nome?: string;
  /** plano: dias de atraso · vencida: horas de atraso · detrator: dias desde a resposta · entrega: dias até a entrega (negativo = atrasada). */
  valor: number;
  /** entrega e sem_previsao: unidades vivas ainda sem chaves. */
  unidades?: number;
  nota?: number;
  indicador?: string;
}

export interface EntradaFila {
  tratativas: Pick<TratativaSc, 'id' | 'resposta_id' | 'status' | 'prazo' | 'idpessoa_cv' | 'idempreendimento_cv'>[];
  respostas: RespostaFila[];
  empreendimentos: EmpreendimentoFila[];
  reservas: ReservaFila[];
  planos?: { id: string; idpessoa_cv: number; status: string; prazo: string }[];
  /** yyyy-mm-dd de Brasília. */
  hoje: string;
  agora: number;
}

export function montarFila(e: EntradaFila): ItemFila[] {
  const out: ItemFila[] = [];

  for (const t of e.tratativas) {
    if (!atrasada(t, e.agora)) continue;
    out.push({
      chave: `v:${t.id}`, tipo: 'vencida', tratativa: t.id, idpessoa: t.idpessoa_cv, idempreendimento: t.idempreendimento_cv,
      valor: Math.floor((e.agora - Date.parse(t.prazo)) / 3_600_000),
    });
  }

  for (const p of e.planos ?? []) {
    if (p.status !== 'aberta' || p.prazo >= e.hoje) continue;
    out.push({ chave: `p:${p.id}`, tipo: 'plano', idpessoa: p.idpessoa_cv, valor: diasEntre(p.prazo, e.hoje) });
  }

  const comTratativa = new Set(e.tratativas.map(t => t.resposta_id));
  for (const r of e.respostas) {
    if (r.sentimento !== 'negativo' || comTratativa.has(r.id)) continue;
    out.push({
      chave: `d:${r.id}`, tipo: 'detrator', resposta: r.id, idpessoa: r.idpessoa_cv, nota: r.nota, indicador: r.indicador,
      valor: Math.max(0, diasEntre(r.respondido_em.slice(0, 10), e.hoje)),
    });
  }

  const sem = new Map<number, number>();
  const vivas = new Map<number, number>();
  for (const r of e.reservas) {
    if (!r.ativa) continue;
    vivas.set(r.idempreendimento_cv, (vivas.get(r.idempreendimento_cv) ?? 0) + 1);
    if (!r.data_chaves) sem.set(r.idempreendimento_cv, (sem.get(r.idempreendimento_cv) ?? 0) + 1);
  }
  for (const emp of e.empreendimentos) {
    const unidades = sem.get(emp.idempreendimento_cv) ?? 0;
    if (!emp.data_prevista_entrega) {
      if (vivas.get(emp.idempreendimento_cv)) {
        out.push({ chave: `s:${emp.idempreendimento_cv}`, tipo: 'sem_previsao', idempreendimento: emp.idempreendimento_cv, nome: emp.nome, valor: 0, unidades: vivas.get(emp.idempreendimento_cv) });
      }
      continue;
    }
    const dias = diasEntre(e.hoje, emp.data_prevista_entrega);
    if (unidades > 0 && dias <= DIAS_ENTREGA_PROXIMA) {
      out.push({ chave: `e:${emp.idempreendimento_cv}`, tipo: 'entrega', idempreendimento: emp.idempreendimento_cv, nome: emp.nome, valor: dias, unidades });
    }
  }

  const peso = (t: TipoFila) => ORDEM_FILA.indexOf(t);
  return out.sort((a, b) => {
    if (a.tipo !== b.tipo) return peso(a.tipo) - peso(b.tipo);
    // mais urgente primeiro: maior atraso, resposta mais antiga, entrega mais próxima
    if (a.tipo === 'entrega') return a.valor - b.valor;
    if (a.tipo === 'sem_previsao') return (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR');
    return b.valor - a.valor;
  });
}

export function contarFila(itens: ItemFila[]): Record<TipoFila, number> {
  const c: Record<TipoFila, number> = { vencida: 0, plano: 0, detrator: 0, entrega: 0, sem_previsao: 0 };
  for (const i of itens) c[i.tipo]++;
  return c;
}
