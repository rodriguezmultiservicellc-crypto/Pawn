-- 0296 — two-way texting: the shop's text inbox (Eddy, 2026-12-17).
--
-- A customer's text to the shop's own Twilio number is POSTed by Twilio to
-- /api/twilio/inbound/<tenant id> (signed with the shop's auth token) and kept
-- here. A conversation is a PHONE NUMBER (phone_key = its last 10 digits), not
-- a customer. Replies are message_log rows (kind 'inbox_reply', patches/0295)
-- sent through dispatchInboxReply.
--
--   text_inbox_messages   one incoming text. Written once by the webhook
--                         (UNIQUE tenant + Twilio message id: a repeated
--                         delivery writes nothing); only read_at / read_by
--                         change after (guard trigger); no delete.
--   settings.text_inbox_* the switch, and what Twilio's webhook pointed at
--                         before Sol took it (put back when switched off).
--   text_inbox_threads()  / text_inbox_outgoing() / text_inbox_customers():
--                         reads for the inbox (service role, after the
--                         permission check 'customers.text_inbox').
-- RLS on, NO policy on the table. Not copied by tenant_copy_setup (its settings
-- list is explicit). Exported with the store's data (it is the store's).
--
-- Rollback: DROP FUNCTION text_inbox_threads, text_inbox_outgoing,
-- text_inbox_customers, text_phone_key; DROP TABLE text_inbox_messages;
-- drop the settings columns and the two customers indexes.

CREATE OR REPLACE FUNCTION public.text_phone_key(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) BETWEEN 10 AND 15
      THEN right(regexp_replace(p, '\D', '', 'g'), 10)
  END
$$;
-- Used in index expressions on customers, which every staff writer touches:
-- it keeps its default EXECUTE (like inventory_same_item_key, rule 62).

CREATE TABLE IF NOT EXISTS public.text_inbox_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  phone_key    text NOT NULL CHECK (phone_key ~ '^\d{10}$'),
  from_number  text NOT NULL CHECK (length(from_number) BETWEEN 3 AND 40),
  to_number    text NOT NULL CHECK (length(to_number) BETWEEN 1 AND 40),
  body         text NOT NULL CHECK (length(body) <= 1600),
  media_count  integer NOT NULL DEFAULT 0 CHECK (media_count BETWEEN 0 AND 20),
  twilio_sid   text NOT NULL CHECK (twilio_sid ~ '^[A-Za-z0-9]{10,64}$'),
  -- The ONE customer of the shop with this phone when it arrived (NULL = none or several).
  customer_id  uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  opt_word     text CHECK (opt_word IS NULL OR opt_word IN ('STOP', 'START', 'HELP')),
  received_at  timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  read_by      uuid REFERENCES auth.users(id),
  CONSTRAINT text_inbox_messages_sid UNIQUE (tenant_id, twilio_sid),
  CONSTRAINT text_inbox_messages_read CHECK ((read_at IS NULL) = (read_by IS NULL) OR read_by IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_text_inbox_thread ON public.text_inbox_messages (tenant_id, phone_key, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_text_inbox_unread ON public.text_inbox_messages (tenant_id) WHERE read_at IS NULL;
ALTER TABLE public.text_inbox_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_inbox_messages FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.text_inbox_messages_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only with its store (the tenant cascade); never one message.
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'text_inbox_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.phone_key IS DISTINCT FROM OLD.phone_key
     OR NEW.from_number IS DISTINCT FROM OLD.from_number OR NEW.to_number IS DISTINCT FROM OLD.to_number
     OR NEW.body IS DISTINCT FROM OLD.body OR NEW.media_count IS DISTINCT FROM OLD.media_count
     OR NEW.twilio_sid IS DISTINCT FROM OLD.twilio_sid OR NEW.opt_word IS DISTINCT FROM OLD.opt_word
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'text_inbox_message_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_text_inbox_messages_guard ON public.text_inbox_messages;
CREATE TRIGGER trg_text_inbox_messages_guard
  BEFORE UPDATE OR DELETE ON public.text_inbox_messages
  FOR EACH ROW EXECUTE FUNCTION public.text_inbox_messages_guard();

-- Find a shop's customers by phone (the webhook, the inbox).
CREATE INDEX IF NOT EXISTS idx_customers_phone_key ON public.customers (tenant_id, public.text_phone_key(phone)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customers_phone_alt_key ON public.customers (tenant_id, public.text_phone_key(phone_alt)) WHERE deleted_at IS NULL AND phone_alt IS NOT NULL;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS text_inbox_enabled      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS text_inbox_target_kind  text CHECK (text_inbox_target_kind IS NULL OR text_inbox_target_kind IN ('number', 'service')),
  ADD COLUMN IF NOT EXISTS text_inbox_target_sid   text CHECK (text_inbox_target_sid IS NULL OR text_inbox_target_sid ~ '^[A-Za-z0-9]{10,64}$'),
  ADD COLUMN IF NOT EXISTS text_inbox_previous_url text CHECK (text_inbox_previous_url IS NULL OR length(text_inbox_previous_url) <= 1000);

-- The shop's customers (live, not merged away) with these phones.
CREATE OR REPLACE FUNCTION public.text_inbox_customers(p_tenant uuid, p_keys text[])
RETURNS TABLE (phone_key text, customer_id uuid, first_name text, last_name text, text_consent text, language text)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT k.key, c.id, c.first_name, c.last_name, c.text_consent::text, c.language
    FROM unnest(p_keys) AS k(key)
    JOIN customers c
      ON c.tenant_id = p_tenant AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
     AND (text_phone_key(c.phone) = k.key OR (c.phone_alt IS NOT NULL AND text_phone_key(c.phone_alt) = k.key))
$$;

-- One row per conversation, newest first.
CREATE OR REPLACE FUNCTION public.text_inbox_threads(p_tenant uuid, p_limit integer DEFAULT 200)
RETURNS TABLE (
  phone_key text, from_number text, last_inbound_at timestamptz, last_inbound_body text,
  unread integer, last_opt_word text, last_outbound_at timestamptz, last_outbound_body text
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH inb AS (
    SELECT m.phone_key,
           (array_agg(m.from_number ORDER BY m.received_at DESC))[1] AS from_number,
           max(m.received_at) AS last_inbound_at,
           (array_agg(m.body ORDER BY m.received_at DESC))[1] AS last_inbound_body,
           count(*) FILTER (WHERE m.read_at IS NULL)::int AS unread,
           (array_agg(m.opt_word ORDER BY m.received_at DESC) FILTER (WHERE m.opt_word IN ('STOP', 'START')))[1] AS last_opt_word
      FROM text_inbox_messages m
     WHERE m.tenant_id = p_tenant
     GROUP BY m.phone_key
     ORDER BY max(m.received_at) DESC
     LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
  )
  SELECT i.phone_key, i.from_number, i.last_inbound_at, i.last_inbound_body, i.unread, i.last_opt_word,
         o.at, o.body
    FROM inb i
    LEFT JOIN LATERAL (
      SELECT coalesce(l.sent_at, l.created_at) AS at, l.body_rendered AS body
        FROM message_log l
       WHERE l.tenant_id = p_tenant AND l.channel = 'sms'
         AND l.created_at > now() - interval '180 days'
         AND text_phone_key(l.to_address) = i.phone_key
         AND l.status IN ('sent', 'delivered')
       ORDER BY l.created_at DESC
       LIMIT 1
    ) o ON true
   ORDER BY greatest(i.last_inbound_at, coalesce(o.at, i.last_inbound_at)) DESC
$$;

-- What Sol texted to one number (replies AND reminders), newest first.
CREATE OR REPLACE FUNCTION public.text_inbox_outgoing(p_tenant uuid, p_key text, p_limit integer DEFAULT 200)
RETURNS TABLE (id uuid, kind text, status text, body text, at timestamptz)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT l.id, l.kind::text, l.status::text, l.body_rendered, coalesce(l.sent_at, l.created_at)
    FROM message_log l
   WHERE l.tenant_id = p_tenant AND l.channel = 'sms'
     AND l.created_at > now() - interval '365 days'
     AND text_phone_key(l.to_address) = p_key
   ORDER BY l.created_at DESC
   LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
$$;

REVOKE ALL ON FUNCTION public.text_inbox_customers(uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.text_inbox_threads(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.text_inbox_outgoing(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_inbox_customers(uuid, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.text_inbox_threads(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.text_inbox_outgoing(uuid, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
