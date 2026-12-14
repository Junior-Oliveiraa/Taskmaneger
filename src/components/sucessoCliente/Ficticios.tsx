import React, { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { ModoFicticios } from '../../lib/scFicticios';

// Dados fictícios (ids negativos, nome "(fictício)"): ficam no banco para teste e
// para o script de reversão.
//
// MODO_DADOS decide o que o módulo inteiro mostra, sem botão na tela:
//   'reais' = só os clientes do CV · 'so' = só os fictícios · 'todos' = os dois.
// 2026-12-13: em teste, a pedido do usuário — só os fictícios. Para voltar aos
// dados reais, troque para 'reais' (o usuário pede quando quiser).
export const MODO_DADOS: ModoFicticios = 'so';

interface Ctx { modo: ModoFicticios }
const Contexto = createContext<Ctx>({ modo: MODO_DADOS });

export function ProvedorFicticios({ children }: { children: ReactNode }) {
  const valor = useMemo(() => ({ modo: MODO_DADOS }), []);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** O modo em uso: 'reais' | 'todos' | 'so'. Use nos filtros (semFicticios, baseSemFicticios). */
export const useModoFicticios = () => useContext(Contexto).modo;
/** Os fictícios entram na conta? (modo "todos" ou "so"); para as consultas do servidor. */
export const useMostrarFicticios = () => useContext(Contexto).modo !== 'reais';
/** Sem efeito com o modo fixo (mantido para o aviso da saúde da carteira, que só aparece no modo "todos"). */
export const useAlternarFicticios = () => () => {};

/** Sem seletor na tela: o modo é fixo (MODO_DADOS). */
export function ChaveFicticios() {
  return null;
}
