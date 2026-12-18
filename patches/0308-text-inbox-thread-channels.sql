-- 0308 — Messages → All / Texts / WhatsApp tabs (Eddy, 2026-12-17: "WhatsApp
-- tab"). Which channels each conversation has had an incoming message on, for
-- the given phone keys — one row per (phone_key, channel). A conversation is
-- in the WhatsApp tab when the person wrote on WhatsApp, in Texts when they
-- texted. Service role only; the app checks 'customers.text_inbox' first.

CREATE INDEX IF NOT EXISTS text_inbox_messages_key_channel_idx
  ON public.text_inbox_messages (tenant_id, phone_key, channel);

CREATE OR REPLACE FUNCTION public.text_inbox_thread_channels(p_tenant UUID, p_keys TEXT[])
RETURNS TABLE (phone_key TEXT, channel TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT m.phone_key, m.channel
    FROM text_inbox_messages m
   WHERE m.tenant_id = p_tenant
     AND m.phone_key = ANY (p_keys);
$$;
REVOKE ALL ON FUNCTION public.text_inbox_thread_channels(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_inbox_thread_channels(UUID, TEXT[]) TO service_role;
