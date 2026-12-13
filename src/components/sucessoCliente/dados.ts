// Consultas compartilhadas pelas abas do Sucesso do Cliente (React Query).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CHAVE_SC, carregarBase, carregarEmpreendimentos } from '../../lib/sucessoClienteApi';
import { CHAVE_TRATATIVAS, carregarResponsaveis, carregarTratativas } from '../../lib/scTratativaApi';

export function useBaseSc() {
  return useQuery({ queryKey: [...CHAVE_SC, 'base'], queryFn: carregarBase, staleTime: 60_000 });
}

export function useEmpreendimentosSc() {
  return useQuery({ queryKey: [...CHAVE_SC, 'empreendimentos'], queryFn: carregarEmpreendimentos, staleTime: 60_000 });
}

/** Tratativas (fase 4): a mesma consulta na aba, no perfil e no contador da aba. */
export function useTratativasSc(enabled = true) {
  return useQuery({ queryKey: CHAVE_TRATATIVAS, queryFn: carregarTratativas, staleTime: 30_000, enabled });
}

/** Quem tem acesso à seção (responsáveis e avisados) e o nome de cada um. */
export function useResponsaveisSc() {
  const q = useQuery({ queryKey: [...CHAVE_SC, 'responsaveis'], queryFn: carregarResponsaveis, staleTime: 5 * 60_000 });
  const nomes = new Map((q.data ?? []).map(u => [u.id, u.nome]));
  return { ...q, nome: (id: string | null) => (id ? nomes.get(id) ?? 'usuário sem acesso' : 'Sem responsável') };
}

/** Depois de gravar: recarrega tudo da seção (base, pendências, empreendimentos). */
export function useRecarregarSc() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: CHAVE_SC });
}
