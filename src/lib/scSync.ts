// Sincronização com o CV (fase 4, item 23): clientes sem contato e duplicados.
import type { PessoaSc } from './sucessoCliente';

export interface ExecucaoSync {
  id: string;
  iniciado_em: string;
  concluido_em: string | null;
  status: 'em_andamento' | 'ok' | 'erro' | null;
  erro: string | null;
  origem: 'manual' | 'agendada' | 'venda' | null;
  estatisticas: Record<string, number> | null;
}

export const ROTULO_ORIGEM: Record<string, string> = { manual: 'Manual', agendada: 'Semanal', venda: 'Por venda' };
export const ROTULO_STATUS_SYNC: Record<string, string> = { ok: 'Concluída', erro: 'Falhou', em_andamento: 'Em andamento' };

/** Duração em texto curto ("2 min 5 s"); vazio se a execução não terminou. */
export function duracaoSync(e: Pick<ExecucaoSync, 'iniciado_em' | 'concluido_em'>): string {
  if (!e.concluido_em) return '';
  const s = Math.max(0, Math.round((Date.parse(e.concluido_em) - Date.parse(e.iniciado_em)) / 1000));
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}

type Contato = Pick<PessoaSc, 'email_cv' | 'email_manual' | 'celular_cv' | 'celular_manual' | 'telefone_cv'>;
const vazio = (v: string | null | undefined) => !v || !v.trim();

/** Sem nenhum meio de contato (e-mail, celular ou telefone), contando o que foi corrigido no Orbit. */
export const semContato = (p: Contato) =>
  vazio(p.email_manual) && vazio(p.email_cv) && vazio(p.celular_manual) && vazio(p.celular_cv) && vazio(p.telefone_cv);

export interface GrupoDuplicado { motivo: string; idpessoas: number[] }

/** Junta os grupos que repetem as mesmas pessoas (ex.: mesmo e-mail e mesmo celular) numa linha só, somando os motivos. */
export function agruparDuplicados(grupos: GrupoDuplicado[]): GrupoDuplicado[] {
  const por = new Map<string, GrupoDuplicado>();
  for (const g of grupos) {
    const chave = [...g.idpessoas].sort((a, b) => a - b).join(',');
    const atual = por.get(chave);
    if (!atual) por.set(chave, { motivo: g.motivo, idpessoas: [...g.idpessoas].sort((a, b) => a - b) });
    else if (!atual.motivo.split(' + ').includes(g.motivo)) atual.motivo += ` + ${g.motivo}`;
  }
  return [...por.values()];
}
