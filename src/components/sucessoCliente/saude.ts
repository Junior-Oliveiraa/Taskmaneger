// Saúde de todos os clientes (fase 5): junta as consultas que o módulo já faz e
// calcula no navegador. Só para quem tem a permissão da seção (dados pessoais).
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CHAVE_SC, CHAVE_INSPECOES, carregarCombinados, carregarInspecoes } from '../../lib/sucessoClienteApi';
import { carregarResumoRespostas } from '../../lib/scTratativaApi';
import { semFicticios } from '../../lib/scFicticios';
import { hojeBrasilia } from '../../lib/sucessoCliente';
import { saudePorCliente, type SaudeCliente } from '../../lib/scSaude';
import { useBaseSc, useEmpreendimentosSc, useTratativasSc } from './dados';
import { useModoFicticios } from './Ficticios';

/** null enquanto carrega (nenhuma nota é mostrada com dado pela metade). */
export function useSaudeClientes(): Map<number, SaudeCliente> | null {
  const ficticios = useModoFicticios();
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const tratativas = useTratativasSc();
  const respostas = useQuery({ queryKey: [...CHAVE_SC, 'resumo-respostas'], queryFn: carregarResumoRespostas, staleTime: 60_000 });
  const combinados = useQuery({ queryKey: [...CHAVE_SC, 'combinados'], queryFn: carregarCombinados, staleTime: 60_000 });
  const inspecoes = useQuery({ queryKey: CHAVE_INSPECOES, queryFn: carregarInspecoes, staleTime: 60_000 });

  return useMemo(() => {
    if (!base.data || !emps.data || !tratativas.data || !respostas.data || !combinados.data || !inspecoes.data) return null;
    return saudePorCliente({
      hoje: hojeBrasilia(), agora: Date.now(),
      respostas: semFicticios(respostas.data, ficticios, r => [r.idpessoa_cv, r.idreserva_cv]),
      tratativas: tratativas.data,
      combinados: combinados.data,
      vinculos: base.data.vinculos,
      reservas: base.data.reservas,
      previstaPorEmp: new Map(emps.data.map(e => [e.idempreendimento_cv, e.data_prevista_entrega])),
      inspecoes: semFicticios(inspecoes.data, ficticios, i => [i.idreserva_cv]),
    });
  }, [base.data, emps.data, tratativas.data, respostas.data, combinados.data, inspecoes.data, ficticios]);
}
