import { useCallback, useEffect, useRef, useState } from 'react';
/** O suficiente de um cliente Supabase para chamar as funções do resgate. */
export interface ClienteRpc {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

// Resgate de prêmio no Programa de Parceiros (migração 20261202120000).
// Retirada sempre na sede. Usado na aba Prêmios e resgates do Orbit e na área
// do corretor, cada um com o seu cliente Supabase.

export type SituacaoResgate = 'pedido' | 'aprovado' | 'pronto' | 'entregue' | 'confirmado' | 'recusado' | 'cancelado';

export const SITUACAO_RESGATE: Record<SituacaoResgate, string> = {
  pedido: 'Pedido recebido',
  aprovado: 'Aprovado, em separação',
  pronto: 'Pronto para retirada',
  entregue: 'Entregue',
  confirmado: 'Retirado',
  recusado: 'Recusado',
  cancelado: 'Cancelado',
};

export const RESGATE_ABERTO: SituacaoResgate[] = ['pedido', 'aprovado', 'pronto'];

export interface DatasResgate {
  situacao: SituacaoResgate;
  pedido_em: string;
  aprovado_em?: string | null;
  pronto_em?: string | null;
  entregue_em?: string | null;
  confirmado_em?: string | null;
  recusado_em?: string | null;
  cancelado_em?: string | null;
  prazo_previsto?: string | null;
  retirada_em?: string | null;
}

export interface PassoResgate { id: string; titulo: string; data: string | null; feito: boolean; atual: boolean; nota?: string }

const dataBr = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
export const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Linha do tempo: Pedido → Aprovado → Pronto para retirada → Retirado (ou o encerramento). */
export function passosResgate(r: DatasResgate): PassoResgate[] {
  if (r.situacao === 'recusado' || r.situacao === 'cancelado') {
    return [
      { id: 'pedido', titulo: 'Pedido', data: r.pedido_em, feito: true, atual: false },
      ...(r.aprovado_em ? [{ id: 'aprovado', titulo: 'Aprovado', data: r.aprovado_em, feito: true, atual: false }] : []),
      {
        id: r.situacao, titulo: r.situacao === 'recusado' ? 'Recusado' : 'Cancelado',
        data: r.recusado_em ?? r.cancelado_em ?? null, feito: true, atual: true, nota: 'Pontos devolvidos',
      },
    ];
  }
  const ordem: SituacaoResgate[] = ['pedido', 'aprovado', 'pronto', 'confirmado'];
  const sit = r.situacao === 'entregue' ? 'confirmado' : r.situacao;
  const idx = ordem.indexOf(sit);
  return [
    { id: 'pedido', titulo: 'Pedido', data: r.pedido_em, feito: true, atual: idx === 0 },
    {
      id: 'aprovado', titulo: 'Aprovado', data: r.aprovado_em ?? null, feito: idx >= 1, atual: idx === 1,
      nota: idx < 1 ? 'A Uchôa confere o pedido' : undefined,
    },
    {
      id: 'pronto', titulo: 'Pronto para retirada', data: r.pronto_em ?? null, feito: idx >= 2, atual: idx === 2,
      nota: idx < 2 && r.prazo_previsto ? `Previsão: ${dataBr(r.prazo_previsto)}`
        : idx === 2 && r.retirada_em ? `Retirada combinada: ${dataHoraBr(r.retirada_em)}` : undefined,
    },
    { id: 'confirmado', titulo: 'Retirado na sede', data: r.confirmado_em ?? r.entregue_em ?? null, feito: idx >= 3, atual: idx === 3 },
  ];
}

export interface MensagemResgate { id: string; autor: 'corretor' | 'equipe' | 'sistema'; autor_nome: string | null; texto: string; criado_em: string }

/**
 * Conversa do resgate (gam_resgate_conversa / gam_resgate_enviar). Atualiza a
 * cada 10 s enquanto aberta: o corretor não tem acesso ao Realtime da tabela.
 */
export function useConversaResgate(sb: ClienteRpc, resgateId: string | null, aoMudar?: () => void) {
  const [mensagens, setMensagens] = useState<MensagemResgate[] | null>(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const ultimo = useRef(0);
  const aoMudarRef = useRef(aoMudar);
  aoMudarRef.current = aoMudar;

  const carregar = useCallback(async () => {
    if (!resgateId) return;
    const { data, error } = await sb.rpc('gam_resgate_conversa', { p_resgate: resgateId });
    if (error) { setErro(error.message); return; }
    setErro('');
    const lista = (data ?? []) as MensagemResgate[];
    if (ultimo.current && lista.length !== ultimo.current) aoMudarRef.current?.();
    ultimo.current = lista.length;
    setMensagens(lista);
  }, [sb, resgateId]);

  useEffect(() => {
    setMensagens(null);
    ultimo.current = 0;
    if (!resgateId) return;
    carregar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') carregar(); }, 10_000);
    return () => clearInterval(t);
  }, [resgateId, carregar]);

  const enviar = useCallback(async (texto: string): Promise<boolean> => {
    if (!resgateId || !texto.trim()) return false;
    setEnviando(true);
    const { error } = await sb.rpc('gam_resgate_enviar', { p_resgate: resgateId, p_texto: texto.trim() });
    setEnviando(false);
    if (error) { setErro(error.message); return false; }
    await carregar();
    return true;
  }, [sb, resgateId, carregar]);

  return { mensagens, erro, enviando, enviar, recarregar: carregar };
}
