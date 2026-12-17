-- 0302 — WhatsApp through Kapso, and the two-way texting add-on (rule 80;
-- Eddy, 2026-12-17: "use RMS's Kapso account, include it in the $29 add-on").
--
-- Sol sends WhatsApp the way Luna Azul does: through KAPSO (api.kapso.ai), on
-- RMS's Kapso account (one platform key, Vercel KAPSO_API_KEY). Each store
-- connects ITS OWN WhatsApp number with a Kapso setup link (Facebook login;
-- Meta bills the store for its WhatsApp messages). The messages a store STARTS
-- are templates kept in code (src/lib/whatsapp/templates.ts), submitted to
-- Meta for that store's account and sent only once APPROVED. Replaces the
-- Twilio WhatsApp path, which never went live.
--
--   whatsapp_connections  one per store: the Kapso customer, the setup link,
--                         the connected number (phone_number_id, WABA id),
--                         Kapso's webhook id, each template's approval status,
--                         `whatsapp_first`. The webhook's signing secret is
--                         in Vault (kind kapso_webhook_secret), never here.
--   whatsapp_sends        one per WhatsApp message Sol sent (Meta's id =
--                         wamid): its message_log row, delivery status, the
--                         error, and what to send INSTEAD if WhatsApp reports
--                         it failed (`fallback`, claimed once by
--                         `fallback_sent_at`).
--   text_inbox_messages   + channel 'sms' | 'whatsapp' and wamid: a customer's
--                         WhatsApp message lands in the same Text inbox
--                         (rule 77). twilio_sid is for SMS only now.
--   text_inbox_threads / text_inbox_outgoing  return the channel and read
--                         WhatsApp sends too.
--   billing_addon_prices  + code 'two_way_texting' ($29 a month, Eddy): billed
--                         while the store has the Text inbox on OR WhatsApp
--                         connected (one item, quantity 1). No price row is
--                         inserted: the price is saved on Admin > Add-ons
--                         billing; blank = not billed.
--
-- Both new tables: RLS on, NO policy (service role after the check).
--
-- Rollback: DROP TABLE whatsapp_sends, whatsapp_connections; put back 0296's
-- text_inbox_* functions and guard, drop text_inbox_messages.channel / wamid
-- (after deleting the whatsapp rows) and its constraints; put back 0300's
-- billing_addon_prices CHECK.

-- ── The connection ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.whatsapp_connections (
  tenant_id              uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  status                 text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'disconnected')),
  kapso_customer_id      text CHECK (kapso_customer_id IS NULL OR length(kapso_customer_id) BETWEEN 1 AND 100),
  setup_link_id          text CHECK (setup_link_id IS NULL OR length(setup_link_id) <= 100),
  setup_link_url         text CHECK (setup_link_url IS NULL OR setup_link_url ~ '^https://' AND length(setup_link_url) <= 1000),
  setup_link_expires_at  timestamptz,
  phone_number_id        text CHECK (phone_number_id IS NULL OR phone_number_id ~ '^\d{5,30}$'),
  business_account_id    text CHECK (business_account_id IS NULL OR business_account_id ~ '^\d{5,30}$'),
  display_phone_number   text CHECK (display_phone_number IS NULL OR length(display_phone_number) <= 40),
  verified_name          text CHECK (verified_name IS NULL OR length(verified_name) <= 200),
  connected_at           timestamptz,
  webhook_id             text CHECK (webhook_id IS NULL OR length(webhook_id) <= 100),
  templates              jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(templates) = 'object'),
  templates_checked_at   timestamptz,
  -- Customers who prefer TEXT get WhatsApp first (a text when WhatsApp cannot reach them).
  whatsapp_first         boolean NOT NULL DEFAULT true,
  last_error             text CHECK (last_error IS NULL OR length(last_error) <= 2000),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_connections_connected CHECK (status <> 'connected' OR (phone_number_id IS NOT NULL AND business_account_id IS NOT NULL))
);
-- One store per connected WhatsApp number.
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_connections_number
  ON public.whatsapp_connections (phone_number_id) WHERE phone_number_id IS NOT NULL AND status = 'connected';
ALTER TABLE public.whatsapp_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whatsapp_connections FROM anon, authenticated;

-- ── What Sol sent on WhatsApp ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.whatsapp_sends (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  wamid             text NOT NULL CHECK (length(wamid) BETWEEN 5 AND 300),
  message_log_id    uuid REFERENCES public.message_log(id) ON DELETE SET NULL,
  phone_key         text NOT NULL CHECK (phone_key ~ '^\d{10}$'),
  template_name     text CHECK (template_name IS NULL OR template_name ~ '^[a-z0-9_]{1,100}$'),
  status            text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'read', 'failed')),
  error_code        integer,
  error_text        text CHECK (error_text IS NULL OR length(error_text) <= 1000),
  -- dispatchMessage's arguments to send it another way (a text, else email). NULL = none.
  fallback          jsonb CHECK (fallback IS NULL OR jsonb_typeof(fallback) = 'object'),
  fallback_sent_at  timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_sends_wamid UNIQUE (tenant_id, wamid)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_sends_phone ON public.whatsapp_sends (tenant_id, phone_key, created_at DESC);
ALTER TABLE public.whatsapp_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whatsapp_sends FROM anon, authenticated;

-- ── WhatsApp in the Text inbox ──────────────────────────────────────────
ALTER TABLE public.text_inbox_messages
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'sms',
  ADD COLUMN IF NOT EXISTS wamid text;
ALTER TABLE public.text_inbox_messages ALTER COLUMN twilio_sid DROP NOT NULL;
ALTER TABLE public.text_inbox_messages DROP CONSTRAINT IF EXISTS text_inbox_messages_channel;
ALTER TABLE public.text_inbox_messages ADD CONSTRAINT text_inbox_messages_channel CHECK (
  (channel = 'sms' AND twilio_sid IS NOT NULL AND wamid IS NULL)
  OR (channel = 'whatsapp' AND wamid IS NOT NULL AND twilio_sid IS NULL AND length(wamid) BETWEEN 5 AND 300)
);
ALTER TABLE public.text_inbox_messages DROP CONSTRAINT IF EXISTS text_inbox_messages_wamid;
ALTER TABLE public.text_inbox_messages ADD CONSTRAINT text_inbox_messages_wamid UNIQUE (tenant_id, wamid);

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
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.wamid IS DISTINCT FROM OLD.wamid THEN
    RAISE EXCEPTION 'text_inbox_message_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public.text_inbox_threads(uuid, integer);
CREATE FUNCTION public.text_inbox_threads(p_tenant uuid, p_limit integer DEFAULT 200)
RETURNS TABLE (
  phone_key text, from_number text, last_inbound_at timestamptz, last_inbound_body text,
  unread integer, last_opt_word text, last_outbound_at timestamptz, last_outbound_body text,
  last_inbound_channel text, last_outbound_channel text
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
           (array_agg(m.channel ORDER BY m.received_at DESC))[1] AS last_inbound_channel,
           count(*) FILTER (WHERE m.read_at IS NULL)::int AS unread,
           (array_agg(m.opt_word ORDER BY m.received_at DESC) FILTER (WHERE m.opt_word IN ('STOP', 'START')))[1] AS last_opt_word
      FROM text_inbox_messages m
     WHERE m.tenant_id = p_tenant
     GROUP BY m.phone_key
     ORDER BY max(m.received_at) DESC
     LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
  )
  SELECT i.phone_key, i.from_number, i.last_inbound_at, i.last_inbound_body, i.unread, i.last_opt_word,
         o.at, o.body, i.last_inbound_channel, o.channel
    FROM inb i
    LEFT JOIN LATERAL (
      SELECT coalesce(l.sent_at, l.created_at) AS at, l.body_rendered AS body, l.channel::text AS channel
        FROM message_log l
       WHERE l.tenant_id = p_tenant AND l.channel IN ('sms', 'whatsapp')
         AND l.created_at > now() - interval '180 days'
         AND text_phone_key(l.to_address) = i.phone_key
         AND l.status IN ('sent', 'delivered')
       ORDER BY l.created_at DESC
       LIMIT 1
    ) o ON true
   ORDER BY greatest(i.last_inbound_at, coalesce(o.at, i.last_inbound_at)) DESC
$$;

DROP FUNCTION IF EXISTS public.text_inbox_outgoing(uuid, text, integer);
CREATE FUNCTION public.text_inbox_outgoing(p_tenant uuid, p_key text, p_limit integer DEFAULT 200)
RETURNS TABLE (id uuid, kind text, status text, body text, at timestamptz, channel text)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT l.id, l.kind::text, l.status::text, l.body_rendered, coalesce(l.sent_at, l.created_at), l.channel::text
    FROM message_log l
   WHERE l.tenant_id = p_tenant AND l.channel IN ('sms', 'whatsapp')
     AND l.created_at > now() - interval '365 days'
     AND text_phone_key(l.to_address) = p_key
   ORDER BY l.created_at DESC
   LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
$$;

REVOKE ALL ON FUNCTION public.text_inbox_threads(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.text_inbox_outgoing(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_inbox_threads(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.text_inbox_outgoing(uuid, text, integer) TO service_role;

-- ── The two-way texting add-on ──────────────────────────────────────────
ALTER TABLE public.billing_addon_prices DROP CONSTRAINT IF EXISTS billing_addon_prices_code_check;
ALTER TABLE public.billing_addon_prices ADD CONSTRAINT billing_addon_prices_code_check
  CHECK (code = 'website' OR code = 'channel' OR code = 'extra_user' OR code = 'extra_location'
         OR code = 'two_way_texting' OR code ~ '^style:[a-z0-9-]{1,40}$');

NOTIFY pgrst, 'reload schema';
