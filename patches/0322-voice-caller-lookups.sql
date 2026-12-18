-- 0322 — AI phone answering, more lookups (Eddy, 2026-12-18):
--   * "look up by caller's phone": the caller's own open repairs and open
--     layaways (NEVER pawns);
--   * a layaway's balance, ONLY while it is open; a number that is not an
--     open layaway is never described — the AI asks for the right number or
--     looks for the open layaway under the caller's full name.
--   * Pawn tickets are private: never given on the phone (the prompt says so;
--     no lookup exists).
--
-- Two read-only helpers the voice functions use after Retell's signature and
-- the store's own agent are checked (service role only). A customer = this
-- store's, not deleted, not merged into another.

-- Customers whose phone or alternate phone is this 10-digit key.
CREATE OR REPLACE FUNCTION public.voice_customers_by_phone(p_tenant uuid, p_phone_key text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT c.id FROM customers c
   WHERE c.tenant_id = p_tenant
     AND c.deleted_at IS NULL
     AND c.merged_into_id IS NULL
     AND p_phone_key ~ '^[0-9]{10}$'
     AND (text_phone_key(c.phone) = p_phone_key OR text_phone_key(c.phone_alt) = p_phone_key)
   LIMIT 10;
$$;
REVOKE ALL ON FUNCTION public.voice_customers_by_phone(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.voice_customers_by_phone(uuid, text) TO service_role;

-- Customers whose full name ("first last") is exactly the spoken name, case,
-- accents and extra spaces ignored. Mirrors voiceName() in
-- src/lib/voice/caller-lookup.ts — change both.
CREATE OR REPLACE FUNCTION public.voice_name_key(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT btrim(regexp_replace(
    translate(lower(coalesce(p, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
    '[^a-z0-9]+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.voice_customers_by_name(p_tenant uuid, p_name text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT c.id FROM customers c
   WHERE c.tenant_id = p_tenant
     AND c.deleted_at IS NULL
     AND c.merged_into_id IS NULL
     AND length(voice_name_key(p_name)) >= 5
     AND position(' ' IN voice_name_key(p_name)) > 0
     AND voice_name_key(c.first_name || ' ' || c.last_name) = voice_name_key(p_name)
   LIMIT 10;
$$;
REVOKE ALL ON FUNCTION public.voice_customers_by_name(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.voice_customers_by_name(uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
