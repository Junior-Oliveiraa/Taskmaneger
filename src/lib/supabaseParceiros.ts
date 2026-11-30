import { createClient } from '@supabase/supabase-js';

// Cliente do Programa de Parceiros (/programadeparceiros). Mesmo projeto do
// Orbit, mas a sessão fica guardada em outra chave: o login do corretor não
// derruba nem substitui o da equipe aberto no mesmo navegador, e vice-versa.
// A página do corretor importa SÓ este cliente (nunca src/lib/supabase).

const url = (import.meta as any).env.VITE_SUPABASE_URL;
const anonKey = (import.meta as any).env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) throw new Error('Missing Supabase environment variables');

export const supabaseParceiros = createClient(url, anonKey, {
  auth: { storageKey: 'orbit-parceiros-auth' },
});

/** Chama a edge function gam-corretor (pública; valida tudo no servidor). */
export async function chamarGamCorretor(action: string, payload: unknown): Promise<{ ok: true } | { ok: false; codigo?: string; erro: string }> {
  try {
    const res = await fetch(`${url}/functions/v1/gam-corretor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ action, payload }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true };
    return { ok: false, codigo: body?.codigo, erro: body?.error || `Erro ${res.status}` };
  } catch {
    return { ok: false, erro: 'Sem conexão. Confira a internet e tente de novo.' };
  }
}
