// =============================================================================
// Sucesso do Cliente — retorno do Brevo (fase 3)
// -----------------------------------------------------------------------------
// Webhook de e-mail transacional do Brevo: entregue, aberto, clicado, falha,
// descadastro e spam. O endereço leva um segredo (?t=...) guardado em
// sc_segredos.webhook_token; o Orbit mostra o endereço completo na aba Envios
// para colar no painel do Brevo. Grava pela função sc_evento_email.
// Deploy: npx supabase functions deploy sc-brevo-webhook --no-verify-jwt
// =============================================================================

// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0";

// @ts-ignore
const env = (k: string) => Deno.env.get(k) || '';

/** Comparação em tempo constante. */
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));

  const t = new URL(req.url).searchParams.get('t') ?? '';
  const { data: seg } = await db.from('sc_segredos').select('webhook_token').eq('id', 'default').single();
  if (!t || !seg?.webhook_token || !iguais(t, seg.webhook_token)) return new Response('unauthorized', { status: 401 });

  const corpo = await req.json().catch(() => null);
  const eventos = Array.isArray(corpo) ? corpo : corpo ? [corpo] : [];
  for (const ev of eventos) {
    const id = ev?.['message-id'] ?? ev?.message_id;
    const evento = ev?.event;
    if (typeof id !== 'string' || typeof evento !== 'string') continue;
    const em = typeof ev.ts_event === 'number' ? new Date(ev.ts_event * 1000)
      : typeof ev.ts_epoch === 'number' ? new Date(ev.ts_epoch)
      : new Date();
    const { error } = await db.rpc('sc_evento_email', {
      p_provedor_id: id,
      p_evento: evento,
      p_em: em.toISOString(),
      p_detalhe: typeof ev.reason === 'string' ? ev.reason : null,
    });
    if (error) return new Response(error.message, { status: 500 });
  }
  return new Response('ok');
});
