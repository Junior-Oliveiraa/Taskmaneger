// Visitas à obra (fase 4, item 19): situação, presença por cliente e regras de data.
export type StatusVisita = 'agendada' | 'confirmada' | 'realizada' | 'cancelada' | 'faltou';
export const STATUS_VISITA: { id: StatusVisita; label: string }[] = [
  { id: 'agendada', label: 'Agendada' },
  { id: 'confirmada', label: 'Confirmada' },
  { id: 'realizada', label: 'Realizada' },
  { id: 'cancelada', label: 'Cancelada' },
  { id: 'faltou', label: 'Faltou' },
];
export const rotuloStatusVisita = (s: string) => STATUS_VISITA.find(x => x.id === s)?.label ?? s;

export type Presenca = 'pendente' | 'presente' | 'ausente';
export const PRESENCAS: { id: Presenca; label: string }[] = [
  { id: 'pendente', label: 'A confirmar' },
  { id: 'presente', label: 'Presente' },
  { id: 'ausente', label: 'Ausente' },
];

/** Presença sugerida ao marcar um cliente: numa visita realizada, ele esteve lá. */
export const presencaPadrao = (status: StatusVisita): Presenca => (status === 'realizada' ? 'presente' : 'pendente');

/** Mesma regra do banco: visita futura não pode estar realizada nem como falta. */
export function erroDataVisita(status: StatusVisita, data: string, hoje: string): string | null {
  if (!data) return 'Informe a data da visita.';
  if ((status === 'realizada' || status === 'faltou') && data > hoje) return 'Uma visita futura não pode estar como realizada ou faltou.';
  return null;
}

/** "2 de 3 presentes" (ou "3 clientes" enquanto a visita não aconteceu). */
export function resumoPresenca(status: StatusVisita, pessoas: { presenca: Presenca }[]): string {
  const n = pessoas.length;
  if (status === 'agendada' || status === 'confirmada' || status === 'cancelada') return `${n} ${n === 1 ? 'cliente' : 'clientes'}`;
  const p = pessoas.filter(x => x.presenca === 'presente').length;
  return `${p} de ${n} ${p === 1 && n === 1 ? 'presente' : 'presentes'}`;
}

/** Só visita realizada gera convite, e só para quem esteve presente (regra do banco). */
export const geraConvite = (status: StatusVisita, presenca: Presenca) => status === 'realizada' && presenca === 'presente';

export interface FotoVisita { id: string; visita_id: string; nome: string; caminho: string; tamanho: number; tipo: string; criado_em: string }
