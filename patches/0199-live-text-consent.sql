-- 0199 — Text a live hold's pay link through Twilio, only after the buyer's
-- yes is RECORDED (Eddy, 2026-12-04: "the text is not sending through
-- twilio" → chose "Twilio with a recorded yes").
--
-- A live buyer is a TikTok username: no customer record until they pay, so
-- the yes cannot live on customers.text_consent (rule 39). It is recorded on
-- the ORDER, for the ONE number the buyer gave, and it covers only that
-- order's pay link — never reminders or marketing. It is not copied to the
-- customer the order later becomes.
--
-- 1. live_text_consents: append-only. One row per "the buyer asked us to
--    text the pay link to this number" (who ticked it, when, the number).
--    Written by the service role after the pos.sell check
--    (textLivePayLinkAction); RLS on with NO policy (rule 1: no policy added).
-- 2. message_kind 'live_pay_link' — the message_log kind of that text.
-- 3. message_log.related_online_order_id — the order a message was about,
--    so the hold's texts can be listed.

-- ── 1. The recorded yes ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_text_consents (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id),
  online_order_id  UUID NOT NULL REFERENCES public.online_orders(id),
  -- E.164 digits without "+" (sharePhoneDigits): 8-15 digits.
  phone_digits     TEXT NOT NULL CHECK (phone_digits ~ '^[0-9]{8,15}$'),
  source           TEXT NOT NULL DEFAULT 'live_request' CHECK (source IN ('live_request')),
  created_by       UUID NOT NULL REFERENCES auth.users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_live_text_consents_order
  ON public.live_text_consents (online_order_id, created_at DESC);
ALTER TABLE public.live_text_consents ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.live_text_consents_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'live_text_consents is append-only';
END $$;
DROP TRIGGER IF EXISTS trg_live_text_consents_append_only ON public.live_text_consents;
CREATE TRIGGER trg_live_text_consents_append_only
  BEFORE UPDATE OR DELETE ON public.live_text_consents
  FOR EACH ROW EXECUTE FUNCTION public.live_text_consents_append_only();

-- The order must be this shop's LIVE order.
CREATE OR REPLACE FUNCTION public.live_text_consents_check()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.online_orders o
     WHERE o.id = NEW.online_order_id AND o.tenant_id = NEW.tenant_id AND o.source = 'live'
  ) THEN
    RAISE EXCEPTION 'live_text_consent_order_mismatch';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_live_text_consents_check ON public.live_text_consents;
CREATE TRIGGER trg_live_text_consents_check
  BEFORE INSERT ON public.live_text_consents
  FOR EACH ROW EXECUTE FUNCTION public.live_text_consents_check();

-- ── 2. The message kind ───────────────────────────────────────────────────
ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'live_pay_link';

-- ── 3. The order a message was about ──────────────────────────────────────
ALTER TABLE public.message_log
  ADD COLUMN IF NOT EXISTS related_online_order_id UUID REFERENCES public.online_orders(id);
CREATE INDEX IF NOT EXISTS idx_message_log_online_order
  ON public.message_log (related_online_order_id) WHERE related_online_order_id IS NOT NULL;
