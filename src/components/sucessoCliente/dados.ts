// Consultas compartilhadas pelas abas do Sucesso do Cliente (React Query).
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CHAVE_SC, carregarBase, carregarEmpreendimentos, carregarPendencias, type BaseSc } from '../../lib/sucessoClienteApi';
import { baseSemFicticios, semFicticios } from '../../lib/scFicticios';
import type { TratativaSc } from '../../lib/scTratativa';
import { useModoFicticios } from './Ficticios';
import { CHAVE_TRATATIVAS, carregarResponsaveis, carregarTratativas } from '../../lib/scTratativaApi';

/** Base do CV; sem os registros fictícios, a não ser que "Mostrar dados fictícios" esteja ligado. */
export function useBaseSc() {
  const mostrar = useModoFicticios();
  const select = useCallback((b: BaseSc) => baseSemFicticios(b, mostrar), [mostrar]);
  return useQuery({ queryKey: [...CHAVE_SC, 'base'], queryFn: carregarBase, staleTime: 60_000, select });
}

export function useEmpreendimentosSc() {
  const mostrar = useModoFicticios();
  const select = useCallback((l: Awaited<ReturnType<typeof carregarEmpreendimentos>>) => semFicticios(l, mostrar, e => [e.idempreendimento_cv]), [mostrar]);
  return useQuery({ queryKey: [...CHAVE_SC, 'empreendimentos'], queryFn: carregarEmpreendimentos, staleTime: 60_000, select });
}

/** Pendências abertas (sem as de unidades fictícias, a não ser que se peça). */
export function usePendenciasSc(enabled = true) {
  const mostrar = useModoFicticios();
  const select = useCallback((l: Awaited<ReturnType<typeof carregarPendencias>>) => semFicticios(l, mostrar, p => [p.idreserva_cv]), [mostrar]);
  return useQuery({ queryKey: [...CHAVE_SC, 'pendencias'], queryFn: carregarPendencias, staleTime: 30_000, enabled, select });
}

/** Tratativas (fase 4): a mesma consulta na aba, no perfil e no contador da aba. */
export function useTratativasSc(enabled = true) {
  const mostrar = useModoFicticios();
  const select = useCallback((l: TratativaSc[]) => semFicticios(l, mostrar, t => [t.idpessoa_cv, t.idreserva_cv, t.idempreendimento_cv]), [mostrar]);
  return useQuery({ queryKey: CHAVE_TRATATIVAS, queryFn: carregarTratativas, staleTime: 30_000, enabled, select });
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
