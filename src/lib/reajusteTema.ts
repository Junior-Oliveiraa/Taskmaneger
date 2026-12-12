// Página /reajuste/<id>: tema (escuro por padrão, com escolha própria de quem
// abre o link) e abertura a partir das notificações do Orbit. Arquivo à parte,
// sem o cliente Supabase, para main.tsx usar antes do render sem pesar o bundle.

/** Abre a página da sugestão de reajuste numa aba nova (notificação reajuste_incc). */
export function abrirReajuste(solicitacaoId: string): void {
  window.open(`/reajuste/${encodeURIComponent(solicitacaoId)}`, '_blank', 'noopener');
}

export const REAJUSTE_TEMA_STORAGE_KEY = 'orbit:reajuste-tema';
export type TemaReajuste = 'escuro' | 'claro';

export function temaReajusteSalvo(): TemaReajuste {
  try {
    return localStorage.getItem(REAJUSTE_TEMA_STORAGE_KEY) === 'claro' ? 'claro' : 'escuro';
  } catch {
    return 'escuro';
  }
}
