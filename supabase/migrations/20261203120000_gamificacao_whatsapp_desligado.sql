-- =============================================================================
-- Gamificação — WhatsApp desligado
-- -----------------------------------------------------------------------------
-- No Orbit, por ora, só ficam ativos os avisos de WhatsApp de proposta/alçada,
-- que não envolvem corretor. A 20261202120000 passou a enfileirar avisos do
-- Programa de Parceiros (gam_corretor para o corretor e gam_equipe para o
-- responsável pelos resgates, inclusive os de pontos perto de expirar da rotina
-- diária). Aqui gam_whatsapp vira uma função que não faz nada: nenhum desses
-- avisos entra na fila. As notificações dentro do Orbit continuam.
--
-- Reativar: recriar gam_whatsapp como em 20261202120000.
-- =============================================================================

create or replace function public.gam_whatsapp(p_kind text, p_ref uuid, p_user text, p_phone text, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Desligado: avisos de WhatsApp do Programa de Parceiros não estão ativos.
  return;
end;
$$;
revoke all on function public.gam_whatsapp(text, uuid, text, text, text) from public, anon, authenticated;
