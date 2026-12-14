import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CHAVE_SC, carregarBase } from '../../lib/sucessoClienteApi';
import { baseSemFicticios } from '../../lib/scFicticios';
import { MODO_DADOS } from './Ficticios';
import { filtrarClientes, hojeBrasilia, montarClientes, nomeUnidade } from '../../lib/sucessoCliente';

// Clientes na busca global (Ctrl+K): por nome, unidade, e-mail e celular — a mesma
// regra da lista de Clientes (filtrarClientes). Só carrega a base quando a busca
// está aberta, tem ao menos 2 caracteres e a pessoa tem acesso aos dados de clientes.
// Mostra os mesmos dados do módulo (MODO_DADOS em Ficticios.tsx).

export interface ClienteBusca { id: number; titulo: string; subtitulo: string }

export const MIN_BUSCA_CLIENTE = 2;
const LIMITE = 6;

export function useBuscaClientes(termo: string, permitido: boolean, aberta: boolean): ClienteBusca[] {
  const t = termo.trim();
  const ativo = permitido && aberta && t.length >= MIN_BUSCA_CLIENTE;
  const base = useQuery({ queryKey: [...CHAVE_SC, 'base'], queryFn: carregarBase, staleTime: 60_000, enabled: ativo });
  const clientes = useMemo(() => {
    if (!base.data) return [];
    // Mesmos dados do módulo (MODO_DADOS): em teste, só os fictícios.
    const b = baseSemFicticios(base.data, MODO_DADOS);
    return montarClientes(b.pessoas, b.reservas, b.vinculos, hojeBrasilia());
  }, [base.data]);

  return useMemo(() => {
    if (!ativo) return [];
    return filtrarClientes(clientes, { busca: t, soTitulares: false }).slice(0, LIMITE).map(c => ({
      id: c.pessoa.idpessoa_cv,
      titulo: c.pessoa.nome,
      subtitulo: c.unidades.slice(0, 2).map(u => `${u.reserva.empreendimento} · ${nomeUnidade(u.reserva)}`).join(' | ')
        + (c.unidades.length > 2 ? ` (+${c.unidades.length - 2})` : ''),
    }));
  }, [ativo, clientes, t]);
}
