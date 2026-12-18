-- 0310 — Text campaigns paid from a prepaid text credit (Eddy, 2026-12-17:
-- "credit balance like luna azul" → "text campaign lets build", the plan's
-- recommendations D1-D8; plan docs/superpowers/plans/2026-12-17-text-campaigns.md).
--
--   text_credit_entries        the store's credit LEDGER: top-ups (Stripe
--                              Checkout on Sol's platform account), one
--                              charge per text Twilio took, and Sol's
--                              adjustments (superadmin, reason). Append-only.
--                              The balance is SUM(amount) — never a column.
--   text_campaigns             one campaign: words EN (+ ES), parts per text,
--                              status, the rate per part frozen at start.
--   text_campaign_recipients   one row per PHONE of the campaign (two
--                              customers sharing a phone get one text),
--                              phone frozen when the list was built.
--   texting_setups.marketing_* the store's MARKETING registration: a second
--                              Messaging Service + a MARKETING A2P campaign +
--                              its own number (a Messaging Service holds one
--                              campaign, a number one service). Campaign texts
--                              go out ONLY from it, ONLY once carriers
--                              VERIFIED it (text_campaign_registration_ok).
--   tenants.text_credit_low_*  the store's low-balance line and when its
--                              owners were last told.
--
-- Every write is a SECURITY DEFINER function (service role, after the app's
-- permission check): RLS on, NO policy, on the three new tables. Money is
-- numeric(18,4); a text is charged parts × the rate frozen on its campaign,
-- the moment Twilio took it (or the send's answer was lost — it may have
-- gone). Quiet hours: texts are claimed only 9:00-19:59 in the SHOP's
-- timezone. A text refused before it left is never charged.
--
-- Rollback: DROP FUNCTION the text_credit_* / text_campaign_* functions;
-- DROP TABLE text_campaign_recipients, text_credit_entries, text_campaigns;
-- ALTER TABLE message_log DROP COLUMN related_campaign_id; the tenants and
-- texting_setups columns; restore texting_setups_guard from 0307.

-- ── The rate (platform) ─────────────────────────────────────────────────
INSERT INTO public.platform_settings (key, value)
VALUES ('text_credit', jsonb_build_object('rate_per_part', '0.0200', 'low_balance_default', '5.0000'))
ON CONFLICT (key) DO NOTHING;

-- Sol's price for one SMS part. Refuses a value that is not a sane price.
CREATE OR REPLACE FUNCTION public.text_credit_rate()
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw text;
  v numeric;
BEGIN
  SELECT value->>'rate_per_part' INTO v_raw FROM platform_settings WHERE key = 'text_credit';
  IF v_raw IS NULL OR v_raw !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
    RAISE EXCEPTION 'text_credit_rate_not_set' USING ERRCODE = 'P0001';
  END IF;
  v := v_raw::numeric(18,4);
  IF v < 0.001 OR v > 1 THEN
    RAISE EXCEPTION 'text_credit_rate_not_set' USING ERRCODE = 'P0001';
  END IF;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.text_credit_rate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_rate() TO service_role;

-- ── tenants: the low-balance line ───────────────────────────────────────
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS text_credit_low_threshold   numeric(18,4)
    CHECK (text_credit_low_threshold IS NULL OR (text_credit_low_threshold >= 0 AND text_credit_low_threshold <= 10000)),
  ADD COLUMN IF NOT EXISTS text_credit_low_notified_at timestamptz;

-- ── texting_setups: the marketing registration ──────────────────────────
ALTER TABLE public.texting_setups
  ADD COLUMN IF NOT EXISTS marketing_review            jsonb
    CHECK (marketing_review IS NULL OR (jsonb_typeof(marketing_review) = 'object' AND pg_column_size(marketing_review) <= 16000)),
  ADD COLUMN IF NOT EXISTS marketing_submitted_at      timestamptz,
  ADD COLUMN IF NOT EXISTS marketing_submitted_by      uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS marketing_status            text NOT NULL DEFAULT 'none'
    CHECK (marketing_status IN ('none', 'running', 'waiting_review', 'approved', 'failed')),
  ADD COLUMN IF NOT EXISTS marketing_steps_done        text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS marketing_lease_until       timestamptz,
  ADD COLUMN IF NOT EXISTS marketing_service_sid       text CHECK (marketing_service_sid IS NULL OR marketing_service_sid ~ '^MG[0-9a-f]{32}$'),
  ADD COLUMN IF NOT EXISTS marketing_campaign_sid      text CHECK (marketing_campaign_sid IS NULL OR marketing_campaign_sid ~ '^QE[0-9a-f]{32}$'),
  ADD COLUMN IF NOT EXISTS marketing_number_sid        text CHECK (marketing_number_sid IS NULL OR marketing_number_sid ~ '^PN[0-9a-f]{32}$'),
  ADD COLUMN IF NOT EXISTS marketing_number            text CHECK (marketing_number IS NULL OR marketing_number ~ '^\+1[2-9][0-9]{9}$'),
  ADD COLUMN IF NOT EXISTS marketing_campaign_status   text CHECK (marketing_campaign_status IS NULL OR length(marketing_campaign_status) <= 40),
  ADD COLUMN IF NOT EXISTS marketing_reviewed_at       timestamptz,
  ADD COLUMN IF NOT EXISTS marketing_last_error        text CHECK (marketing_last_error IS NULL OR length(marketing_last_error) <= 1000),
  ADD COLUMN IF NOT EXISTS marketing_last_error_at     timestamptz;

ALTER TABLE public.texting_setups DROP CONSTRAINT IF EXISTS texting_setups_marketing_submitted;
ALTER TABLE public.texting_setups ADD CONSTRAINT texting_setups_marketing_submitted
  CHECK ((marketing_submitted_at IS NULL) = (marketing_submitted_by IS NULL)
     AND (marketing_status = 'none' OR marketing_submitted_at IS NOT NULL));

-- The guard (0307's, plus: every marketing result written once, the
-- marketing review frozen once submitted, and a marketing registration only
-- on an approved setup).
CREATE OR REPLACE FUNCTION public.texting_setups_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_col text;
  v_old text;
  v_new text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'texting_setup_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'texting_setup_frozen' USING ERRCODE = 'P0001';
  END IF;

  FOREACH v_col IN ARRAY ARRAY['subaccount_sid', 'api_key_sid', 'address_sid', 'customer_profile_sid',
    'business_info_sid', 'rep1_sid', 'rep2_sid', 'address_document_sid', 'trust_product_sid',
    'messaging_profile_sid', 'brand_registration_sid', 'messaging_service_sid', 'campaign_sid',
    'phone_number_sid', 'phone_number', 'number_previous',
    'sending_switched_at', 'sending_switched_by', 'sending_previous',
    'marketing_service_sid', 'marketing_campaign_sid', 'marketing_number_sid', 'marketing_number'] LOOP
    EXECUTE format('SELECT ($1).%1$I::text, ($2).%1$I::text', v_col) INTO v_old, v_new USING OLD, NEW;
    IF v_old IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      RAISE EXCEPTION 'texting_setup_result_frozen:%', v_col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NOT NULL
     AND (NEW.review IS DISTINCT FROM OLD.review OR NEW.number_mode IS DISTINCT FROM OLD.number_mode) THEN
    RAISE EXCEPTION 'texting_setup_review_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
     AND (NEW.subaccount_sid IS NOT NULL OR NEW.status NOT IN ('draft', 'cancelled')) THEN
    RAISE EXCEPTION 'texting_setup_submit_frozen' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND NEW.subaccount_sid IS NOT NULL THEN
    RAISE EXCEPTION 'texting_setup_cancel_too_late' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.sending_switched_at IS NOT NULL AND OLD.sending_switched_at IS NULL AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_switch_not_approved' USING ERRCODE = 'P0001';
  END IF;

  -- Marketing: frozen once submitted (submission is written once), and only
  -- on a store whose own registration is approved.
  IF OLD.marketing_submitted_at IS NOT NULL
     AND (NEW.marketing_submitted_at IS DISTINCT FROM OLD.marketing_submitted_at
          OR NEW.marketing_submitted_by IS DISTINCT FROM OLD.marketing_submitted_by
          OR NEW.marketing_review IS DISTINCT FROM OLD.marketing_review) THEN
    RAISE EXCEPTION 'texting_marketing_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.marketing_submitted_at IS NOT NULL AND OLD.marketing_submitted_at IS NULL AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_marketing_not_approved' USING ERRCODE = 'P0001';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_setups_guard() FROM PUBLIC, anon, authenticated;

-- ── text_campaigns ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.text_campaigns (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name              text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  body_en           text NOT NULL CHECK (length(btrim(body_en)) BETWEEN 1 AND 600),
  body_es           text CHECK (body_es IS NULL OR length(btrim(body_es)) BETWEEN 1 AND 600),
  -- SMS parts of each text AS SENT (words + the store's STOP line), worked
  -- out by smsParts() (src/lib/campaigns/sms-parts.ts) when the draft is saved.
  parts_en          integer NOT NULL CHECK (parts_en BETWEEN 1 AND 10),
  parts_es          integer CHECK (parts_es IS NULL OR parts_es BETWEEN 1 AND 10),
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'queued', 'sending', 'paused', 'done', 'stopped')),
  paused_reason     text CHECK (paused_reason IS NULL OR paused_reason IN ('person', 'credit', 'registration')),
  -- Frozen at start: every text of the campaign is charged at it.
  rate_per_part     numeric(18,4) CHECK (rate_per_part IS NULL OR rate_per_part > 0),
  -- The filters the list was built from, kept for the record.
  audience          jsonb CHECK (audience IS NULL OR (jsonb_typeof(audience) = 'object' AND pg_column_size(audience) <= 8000)),
  audience_built_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES auth.users(id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES auth.users(id),
  started_at        timestamptz,
  started_by        uuid REFERENCES auth.users(id),
  finished_at       timestamptz,
  stopped_at        timestamptz,
  stopped_by        uuid REFERENCES auth.users(id),
  CONSTRAINT text_campaigns_es_parts CHECK ((body_es IS NULL) = (parts_es IS NULL)),
  CONSTRAINT text_campaigns_started CHECK (status = 'draft' OR (started_at IS NOT NULL AND rate_per_part IS NOT NULL)),
  CONSTRAINT text_campaigns_paused CHECK ((status = 'paused') = (paused_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_text_campaigns_tenant ON public.text_campaigns (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_text_campaigns_live ON public.text_campaigns (started_at) WHERE status IN ('queued', 'sending');
ALTER TABLE public.text_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_campaigns FROM anon, authenticated;

-- Words / list / parts change only while draft; the status, the rate and the
-- start / stop stamps only through the functions below; never deleted.
CREATE OR REPLACE FUNCTION public.text_campaigns_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'text_campaign_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.rate_per_part IS NOT NULL OR NEW.started_at IS NOT NULL THEN
      RAISE EXCEPTION 'text_campaign_starts_as_draft' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'text_campaign_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.body_en IS DISTINCT FROM OLD.body_en
     OR NEW.body_es IS DISTINCT FROM OLD.body_es OR NEW.parts_en IS DISTINCT FROM OLD.parts_en
     OR NEW.parts_es IS DISTINCT FROM OLD.parts_es OR NEW.audience IS DISTINCT FROM OLD.audience
     OR NEW.audience_built_at IS DISTINCT FROM OLD.audience_built_at) THEN
    RAISE EXCEPTION 'text_campaign_not_draft' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.rate_per_part IS DISTINCT FROM OLD.rate_per_part
      OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.started_by IS DISTINCT FROM OLD.started_by
      OR NEW.stopped_at IS DISTINCT FROM OLD.stopped_at OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
      OR NEW.paused_reason IS DISTINCT FROM OLD.paused_reason)
     AND coalesce(current_setting('app.text_campaign_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'text_campaign_status_by_function' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.rate_per_part IS NOT NULL AND NEW.rate_per_part IS DISTINCT FROM OLD.rate_per_part THEN
    RAISE EXCEPTION 'text_campaign_rate_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaigns_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_text_campaigns_guard ON public.text_campaigns;
CREATE TRIGGER trg_text_campaigns_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.text_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.text_campaigns_guard();

-- ── text_campaign_recipients ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.text_campaign_recipients (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  campaign_id     uuid NOT NULL REFERENCES public.text_campaigns(id) ON DELETE CASCADE,
  customer_id     uuid NOT NULL REFERENCES public.customers(id),
  phone           text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  phone_key       text NOT NULL CHECK (phone_key ~ '^[0-9]{10}$'),
  language        text NOT NULL CHECK (language IN ('en', 'es')),
  status          text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped', 'unknown')),
  -- 'skipped': why the text did not go (src/lib/campaigns/model.ts SKIP_REASONS AND this CHECK — change both).
  skip_reason     text CHECK (skip_reason IS NULL OR skip_reason IN (
                    'do_not_contact', 'banned', 'no_contact', 'no_marketing', 'no_text_consent', 'no_phone',
                    'phone_changed', 'customer_gone', 'opted_out', 'stopped')),
  lease_until     timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  message_log_id  uuid REFERENCES public.message_log(id) ON DELETE SET NULL,
  parts           integer CHECK (parts IS NULL OR parts BETWEEN 1 AND 20),
  charged         numeric(18,4) CHECK (charged IS NULL OR charged >= 0),
  error           text CHECK (error IS NULL OR length(error) <= 300),
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT text_campaign_recipients_one_phone UNIQUE (campaign_id, phone_key),
  CONSTRAINT text_campaign_recipients_skip CHECK ((status = 'skipped') = (skip_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_text_campaign_recipients_queue ON public.text_campaign_recipients (campaign_id, created_at, id) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS idx_text_campaign_recipients_sending ON public.text_campaign_recipients (tenant_id) WHERE status = 'sending';
CREATE INDEX IF NOT EXISTS idx_text_campaign_recipients_phone ON public.text_campaign_recipients (tenant_id, phone_key);
ALTER TABLE public.text_campaign_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_campaign_recipients FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.text_campaign_recipients_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(current_setting('app.text_campaign_write', true), '') <> 'on'
     AND NOT (TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id)) THEN
    RAISE EXCEPTION 'text_campaign_recipients_by_function' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_recipients_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_text_campaign_recipients_guard ON public.text_campaign_recipients;
CREATE TRIGGER trg_text_campaign_recipients_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.text_campaign_recipients
  FOR EACH ROW EXECUTE FUNCTION public.text_campaign_recipients_guard();

-- message_log: which campaign a text belongs to.
ALTER TABLE public.message_log
  ADD COLUMN IF NOT EXISTS related_campaign_id uuid REFERENCES public.text_campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_message_log_campaign ON public.message_log (related_campaign_id) WHERE related_campaign_id IS NOT NULL;

-- ── text_credit_entries (the ledger) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.text_credit_entries (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  kind                   text NOT NULL CHECK (kind IN ('topup', 'charge', 'adjustment')),
  amount                 numeric(18,4) NOT NULL CHECK (amount <> 0),
  campaign_id            uuid REFERENCES public.text_campaigns(id),
  recipient_id           uuid REFERENCES public.text_campaign_recipients(id),
  parts                  integer CHECK (parts IS NULL OR parts BETWEEN 1 AND 20),
  rate                   numeric(18,4) CHECK (rate IS NULL OR rate > 0),
  stripe_session_id      text CHECK (stripe_session_id IS NULL OR stripe_session_id ~ '^cs_[A-Za-z0-9_]{8,200}$'),
  stripe_payment_intent  text CHECK (stripe_payment_intent IS NULL OR stripe_payment_intent ~ '^pi_[A-Za-z0-9_]{8,200}$'),
  note                   text CHECK (note IS NULL OR length(note) <= 500),
  created_at             timestamptz NOT NULL DEFAULT now(),
  created_by             uuid REFERENCES auth.users(id),
  CONSTRAINT text_credit_entries_sign CHECK (
    (kind = 'topup' AND amount > 0 AND stripe_session_id IS NOT NULL)
    OR (kind = 'charge' AND amount < 0 AND recipient_id IS NOT NULL AND campaign_id IS NOT NULL AND parts IS NOT NULL AND rate IS NOT NULL)
    OR (kind = 'adjustment' AND note IS NOT NULL AND length(btrim(note)) >= 3 AND created_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_text_credit_session ON public.text_credit_entries (stripe_session_id) WHERE stripe_session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_text_credit_charge ON public.text_credit_entries (recipient_id) WHERE kind = 'charge';
CREATE INDEX IF NOT EXISTS idx_text_credit_tenant ON public.text_credit_entries (tenant_id, created_at DESC, id);
ALTER TABLE public.text_credit_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_credit_entries FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.text_credit_entries_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF coalesce(current_setting('app.text_credit_write', true), '') <> 'on' THEN
      RAISE EXCEPTION 'text_credit_by_function' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'text_credit_append_only' USING ERRCODE = 'P0001';
END;
$$;
REVOKE ALL ON FUNCTION public.text_credit_entries_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_text_credit_entries_guard ON public.text_credit_entries;
CREATE TRIGGER trg_text_credit_entries_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.text_credit_entries
  FOR EACH ROW EXECUTE FUNCTION public.text_credit_entries_guard();

-- ── Credit functions ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.text_credit_balance(p_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(sum(amount), 0)::numeric(18,4) FROM text_credit_entries WHERE tenant_id = p_tenant
$$;
REVOKE ALL ON FUNCTION public.text_credit_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_balance(uuid) TO service_role;

-- A paid Stripe Checkout session → credit, ONCE per session (the success
-- page and the webhook may both call it). Answers the entry id; true in
-- `created` only the first time.
CREATE OR REPLACE FUNCTION public.text_credit_topup(
  p_tenant uuid,
  p_amount numeric,
  p_session text,
  p_payment_intent text,
  p_actor uuid
) RETURNS TABLE (entry_id uuid, created boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_existing text_credit_entries%ROWTYPE;
  v_id uuid;
BEGIN
  IF p_amount IS NULL OR p_amount < 5 OR p_amount > 1000 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'text_credit_topup_amount' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('text_credit:' || p_tenant::text));
  SELECT * INTO v_existing FROM text_credit_entries WHERE stripe_session_id = p_session;
  IF FOUND THEN
    IF v_existing.tenant_id <> p_tenant OR v_existing.amount <> p_amount THEN
      RAISE EXCEPTION 'text_credit_topup_mismatch' USING ERRCODE = 'P0001';
    END IF;
    RETURN QUERY SELECT v_existing.id, false;
    RETURN;
  END IF;
  PERFORM set_config('app.text_credit_write', 'on', true);
  INSERT INTO text_credit_entries (tenant_id, kind, amount, stripe_session_id, stripe_payment_intent, created_by)
  VALUES (p_tenant, 'topup', p_amount, p_session, p_payment_intent, p_actor)
  RETURNING id INTO v_id;
  PERFORM set_config('app.text_credit_write', 'off', true);
  -- Topped up: the next time it runs low, the owners are told again.
  UPDATE tenants SET text_credit_low_notified_at = NULL WHERE id = p_tenant AND text_credit_low_notified_at IS NOT NULL;
  RETURN QUERY SELECT v_id, true;
END;
$$;
REVOKE ALL ON FUNCTION public.text_credit_topup(uuid, numeric, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_topup(uuid, numeric, text, text, uuid) TO service_role;

-- Sol's own entry (superadmin, reason required): credit given, or unused
-- credit refunded by hand. Never leaves the balance below zero.
CREATE OR REPLACE FUNCTION public.text_credit_adjust(
  p_tenant uuid,
  p_amount numeric,
  p_note text,
  p_actor uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_actor AND role = 'superadmin') THEN
    RAISE EXCEPTION 'text_credit_not_superadmin' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount = 0 OR abs(p_amount) > 10000 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'text_credit_adjust_amount' USING ERRCODE = 'P0001';
  END IF;
  IF p_note IS NULL OR length(btrim(p_note)) < 3 OR length(p_note) > 500 THEN
    RAISE EXCEPTION 'text_credit_adjust_note' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant) THEN
    RAISE EXCEPTION 'text_credit_no_tenant' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('text_credit:' || p_tenant::text));
  IF p_amount < 0 AND text_credit_balance(p_tenant) + p_amount < 0 THEN
    RAISE EXCEPTION 'text_credit_below_zero' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_credit_write', 'on', true);
  INSERT INTO text_credit_entries (tenant_id, kind, amount, note, created_by)
  VALUES (p_tenant, 'adjustment', p_amount, btrim(p_note), p_actor)
  RETURNING id INTO v_id;
  PERFORM set_config('app.text_credit_write', 'off', true);
  IF p_amount > 0 THEN
    UPDATE tenants SET text_credit_low_notified_at = NULL WHERE id = p_tenant AND text_credit_low_notified_at IS NOT NULL;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.text_credit_adjust(uuid, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_adjust(uuid, numeric, text, uuid) TO service_role;

-- ── Campaign functions ──────────────────────────────────────────────────

-- May this store send a campaign text now? Its MARKETING registration is
-- VERIFIED by the carriers, and the store sends from the subaccount that
-- holds it (sending switched, rule 17).
CREATE OR REPLACE FUNCTION public.text_campaign_registration_ok(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM texting_setups s
      JOIN settings st ON st.tenant_id = s.tenant_id
     WHERE s.tenant_id = p_tenant
       AND s.status = 'approved'
       AND s.sending_switched_at IS NOT NULL
       AND s.marketing_status = 'approved'
       AND upper(coalesce(s.marketing_campaign_status, '')) = 'VERIFIED'
       AND s.marketing_service_sid IS NOT NULL
       AND s.marketing_number IS NOT NULL
       AND st.twilio_account_sid = s.subaccount_sid)
$$;
REVOKE ALL ON FUNCTION public.text_campaign_registration_ok(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_registration_ok(uuid) TO service_role;

-- The list of a DRAFT campaign, replaced whole: p_rows = [{customer_id,
-- phone, language}] built by the app from the store's customers through
-- messageBlock() (src/lib/campaigns/audience-server.ts). Each customer must
-- be this store's, live; one row per phone (the first one wins). ≤ 5,000.
CREATE OR REPLACE FUNCTION public.text_campaign_set_audience(
  p_tenant uuid,
  p_campaign uuid,
  p_rows jsonb,
  p_filter jsonb,
  p_actor uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status text;
  v_n integer;
BEGIN
  SELECT status INTO v_status FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'text_campaign_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'text_campaign_not_draft' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 5000 THEN
    RAISE EXCEPTION 'text_campaign_audience_too_big' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.text_campaign_write', 'on', true);
  DELETE FROM text_campaign_recipients WHERE campaign_id = p_campaign;
  INSERT INTO text_campaign_recipients (tenant_id, campaign_id, customer_id, phone, phone_key, language)
  SELECT p_tenant, p_campaign, c.id, x.phone, text_phone_key(x.phone),
         CASE WHEN x.language = 'es' THEN 'es' ELSE 'en' END
    FROM ROWS FROM (jsonb_to_recordset(p_rows) AS (customer_id uuid, phone text, language text))
         WITH ORDINALITY AS x(customer_id, phone, language, n)
    JOIN customers c ON c.id = x.customer_id AND c.tenant_id = p_tenant
                    AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
   WHERE text_phone_key(x.phone) IS NOT NULL
   ORDER BY x.n
  ON CONFLICT (campaign_id, phone_key) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  UPDATE text_campaigns
     SET audience = p_filter, audience_built_at = now(), updated_by = p_actor
   WHERE id = p_campaign;
  PERFORM set_config('app.text_campaign_write', 'off', true);
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_set_audience(uuid, uuid, jsonb, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_set_audience(uuid, uuid, jsonb, jsonb, uuid) TO service_role;

-- A draft that was never started is deleted with its list (nothing was sent
-- or charged). Anything started stays for good.
CREATE OR REPLACE FUNCTION public.text_campaign_delete_draft(p_tenant uuid, p_campaign uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant AND status = 'draft' FOR UPDATE) THEN
    RAISE EXCEPTION 'text_campaign_not_draft' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_campaign_write', 'on', true);
  DELETE FROM text_campaign_recipients WHERE campaign_id = p_campaign;
  DELETE FROM text_campaigns WHERE id = p_campaign;
  PERFORM set_config('app.text_campaign_write', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_delete_draft(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_delete_draft(uuid, uuid) TO service_role;

-- What the campaign would cost: each text's parts (Spanish words for a
-- Spanish customer when written) × the rate now.
CREATE OR REPLACE FUNCTION public.text_campaign_quote(p_tenant uuid, p_campaign uuid)
RETURNS TABLE (recipients integer, parts integer, rate numeric, cost numeric, balance numeric, registration_ok boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  c text_campaigns%ROWTYPE;
  v_rate numeric;
  v_n integer;
  v_parts integer;
BEGIN
  SELECT * INTO c FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'text_campaign_not_found' USING ERRCODE = 'P0001';
  END IF;
  v_rate := coalesce(c.rate_per_part, text_credit_rate());
  SELECT count(*)::integer,
         coalesce(sum(CASE WHEN r.language = 'es' AND c.body_es IS NOT NULL THEN c.parts_es ELSE c.parts_en END), 0)::integer
    INTO v_n, v_parts
    FROM text_campaign_recipients r
   WHERE r.campaign_id = c.id AND r.status = 'queued';
  RETURN QUERY SELECT v_n, v_parts, v_rate, round(v_parts * v_rate, 4)::numeric(18,4),
                      text_credit_balance(p_tenant), text_campaign_registration_ok(p_tenant);
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_quote(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_quote(uuid, uuid) TO service_role;

-- Start: draft → queued. Refused without a verified marketing registration,
-- with no one on the list, with a list older than a day (build it again),
-- or when the balance does not cover the whole list. Freezes the rate.
-- Charges nothing — each text is charged when it goes.
CREATE OR REPLACE FUNCTION public.text_campaign_start(
  p_tenant uuid,
  p_campaign uuid,
  p_actor uuid,
  p_expect_cost numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c text_campaigns%ROWTYPE;
  q record;
BEGIN
  SELECT * INTO c FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'text_campaign_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF c.status <> 'draft' THEN
    RAISE EXCEPTION 'text_campaign_not_draft' USING ERRCODE = 'P0001';
  END IF;
  IF c.audience_built_at IS NULL OR c.audience_built_at < now() - interval '1 day' THEN
    RAISE EXCEPTION 'text_campaign_audience_stale' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('text_credit:' || p_tenant::text));
  SELECT * INTO q FROM text_campaign_quote(p_tenant, p_campaign);
  IF NOT q.registration_ok THEN
    RAISE EXCEPTION 'text_campaign_not_registered' USING ERRCODE = 'P0001';
  END IF;
  IF q.recipients = 0 THEN
    RAISE EXCEPTION 'text_campaign_no_recipients' USING ERRCODE = 'P0001';
  END IF;
  -- The page showed a cost: a different one now (rate changed, list rebuilt) is refused.
  IF p_expect_cost IS NULL OR q.cost <> p_expect_cost THEN
    RAISE EXCEPTION 'text_campaign_cost_changed' USING ERRCODE = 'P0001';
  END IF;
  -- Credit held by campaigns already running counts against the balance.
  IF q.balance - coalesce((
       SELECT sum(CASE WHEN r.language = 'es' AND x.body_es IS NOT NULL THEN x.parts_es ELSE x.parts_en END * x.rate_per_part)
         FROM text_campaign_recipients r
         JOIN text_campaigns x ON x.id = r.campaign_id
        WHERE r.tenant_id = p_tenant AND r.status IN ('queued', 'sending')
          AND x.status IN ('queued', 'sending', 'paused') AND x.id <> c.id), 0) < q.cost THEN
    RAISE EXCEPTION 'text_campaign_credit_short' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.text_campaign_write', 'on', true);
  UPDATE text_campaigns
     SET status = 'queued', rate_per_part = q.rate, started_at = now(), started_by = p_actor, updated_by = p_actor
   WHERE id = c.id;
  PERFORM set_config('app.text_campaign_write', 'off', true);
  RETURN jsonb_build_object('recipients', q.recipients, 'parts', q.parts, 'rate', q.rate, 'cost', q.cost);
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_start(uuid, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_start(uuid, uuid, uuid, numeric) TO service_role;

-- Done when nothing is queued or being sent.
CREATE OR REPLACE FUNCTION public.text_campaign_maybe_finish(p_campaign uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM text_campaign_recipients WHERE campaign_id = p_campaign AND status IN ('queued', 'sending')) THEN
    PERFORM set_config('app.text_campaign_write', 'on', true);
    UPDATE text_campaigns
       SET status = CASE WHEN status = 'stopped' THEN 'stopped' ELSE 'done' END,
           paused_reason = NULL,
           finished_at = coalesce(finished_at, now())
     WHERE id = p_campaign AND status IN ('queued', 'sending', 'paused', 'stopped') AND finished_at IS NULL;
    PERFORM set_config('app.text_campaign_write', 'off', true);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_maybe_finish(uuid) FROM PUBLIC, anon, authenticated;

-- The sender's queue. Claims up to p_limit texts across stores (at most
-- p_per_tenant per store per run), each claimed by ONE run (status
-- 'sending' + a lease). Only campaigns of stores whose registration is
-- still good (else paused 'registration'), inside 9:00-19:59 in the
-- store's timezone, and only as many texts as the store's balance covers
-- after what is already being sent (else the campaign pauses 'credit').
-- First: a text left 'sending' by a run that died is marked 'unknown' —
-- never sent again, never charged.
CREATE OR REPLACE FUNCTION public.text_campaign_claim(p_limit integer DEFAULT 40, p_per_tenant integer DEFAULT 20)
RETURNS TABLE (recipient_id uuid, tenant_id uuid, campaign_id uuid, customer_id uuid, phone text, language text, body text, parts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  c record;
  v_left integer := least(greatest(coalesce(p_limit, 40), 1), 200);
  v_taken jsonb := '{}'::jsonb;
  v_unit numeric;
  v_room numeric;
  v_take integer;
  v_n integer;
  v_died uuid[];
  v_id uuid;
BEGIN
  PERFORM set_config('app.text_campaign_write', 'on', true);

  WITH died AS (
    UPDATE text_campaign_recipients
       SET status = 'unknown', lease_until = NULL,
           error = 'The sending run stopped before Twilio''s answer was read: it may have gone out.'
     WHERE status = 'sending' AND lease_until < now()
    RETURNING campaign_id
  )
  SELECT array_agg(DISTINCT campaign_id) INTO v_died FROM died;
  IF v_died IS NOT NULL THEN
    FOREACH v_id IN ARRAY v_died LOOP
      PERFORM text_campaign_maybe_finish(v_id);
    END LOOP;
    PERFORM set_config('app.text_campaign_write', 'on', true);
  END IF;

  FOR c IN
    SELECT tc.id, tc.tenant_id, tc.status, tc.body_en, tc.body_es, tc.parts_en, tc.parts_es, tc.rate_per_part, t.timezone
      FROM text_campaigns tc
      JOIN tenants t ON t.id = tc.tenant_id
     WHERE tc.status IN ('queued', 'sending')
       AND t.is_active AND t.deleted_at IS NULL
     ORDER BY tc.started_at, tc.id
       FOR UPDATE OF tc SKIP LOCKED
  LOOP
    EXIT WHEN v_left <= 0;

    IF NOT text_campaign_registration_ok(c.tenant_id) THEN
      UPDATE text_campaigns SET status = 'paused', paused_reason = 'registration' WHERE id = c.id;
      CONTINUE;
    END IF;

    -- Quiet hours (a timezone Postgres does not know = never send).
    IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = c.timezone)
       OR extract(hour FROM now() AT TIME ZONE c.timezone) NOT BETWEEN 9 AND 19 THEN
      CONTINUE;
    END IF;

    v_unit := greatest(c.parts_en, coalesce(c.parts_es, 0)) * c.rate_per_part;
    SELECT text_credit_balance(c.tenant_id) - coalesce(sum(
             CASE WHEN r.language = 'es' AND x.body_es IS NOT NULL THEN x.parts_es ELSE x.parts_en END * x.rate_per_part), 0)
      INTO v_room
      FROM text_campaign_recipients r
      JOIN text_campaigns x ON x.id = r.campaign_id
     WHERE r.tenant_id = c.tenant_id AND r.status = 'sending';
    v_take := least(floor(v_room / v_unit)::integer, v_left,
                    greatest(coalesce(p_per_tenant, 20), 1) - coalesce((v_taken->>c.tenant_id::text)::integer, 0));

    IF v_take <= 0 THEN
      -- Out of credit (not merely this run's share of the store): pause once nothing is in flight.
      IF floor(v_room / v_unit) < 1
         AND NOT EXISTS (SELECT 1 FROM text_campaign_recipients WHERE campaign_id = c.id AND status = 'sending') THEN
        UPDATE text_campaigns SET status = 'paused', paused_reason = 'credit' WHERE id = c.id;
      END IF;
      CONTINUE;
    END IF;

    RETURN QUERY
      WITH picked AS (
        SELECT r.id
          FROM text_campaign_recipients r
         WHERE r.campaign_id = c.id AND r.status = 'queued'
         ORDER BY r.created_at, r.id
         LIMIT v_take
           FOR UPDATE SKIP LOCKED
      ), upd AS (
        UPDATE text_campaign_recipients r
           SET status = 'sending', lease_until = now() + interval '3 minutes', attempts = r.attempts + 1
          FROM picked
         WHERE r.id = picked.id
        RETURNING r.id, r.tenant_id, r.campaign_id, r.customer_id, r.phone, r.language
      )
      SELECT upd.id, upd.tenant_id, upd.campaign_id, upd.customer_id, upd.phone, upd.language,
             CASE WHEN upd.language = 'es' AND c.body_es IS NOT NULL THEN c.body_es ELSE c.body_en END,
             CASE WHEN upd.language = 'es' AND c.body_es IS NOT NULL THEN c.parts_es ELSE c.parts_en END
        FROM upd;
    GET DIAGNOSTICS v_n = ROW_COUNT;

    IF v_n > 0 THEN
      v_left := v_left - v_n;
      v_taken := jsonb_set(v_taken, ARRAY[c.tenant_id::text], to_jsonb(coalesce((v_taken->>c.tenant_id::text)::integer, 0) + v_n));
      IF c.status = 'queued' THEN
        UPDATE text_campaigns SET status = 'sending' WHERE id = c.id;
      END IF;
    ELSE
      PERFORM text_campaign_maybe_finish(c.id);
      PERFORM set_config('app.text_campaign_write', 'on', true);
    END IF;
  END LOOP;

  PERFORM set_config('app.text_campaign_write', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_claim(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_claim(integer, integer) TO service_role;

-- One claimed text's result, ONE transaction: the recipient row, and for a
-- text Twilio took ('sent') or whose answer was lost ('unknown') the charge
-- — parts × the campaign's frozen rate. Only a row still 'sending'.
CREATE OR REPLACE FUNCTION public.text_campaign_recipient_done(
  p_recipient uuid,
  p_status text,
  p_parts integer,
  p_message_log_id uuid,
  p_skip_reason text,
  p_error text
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r text_campaign_recipients%ROWTYPE;
  v_rate numeric;
  v_charge numeric := 0;
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped', 'unknown') THEN
    RAISE EXCEPTION 'text_campaign_bad_result' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM text_campaign_recipients WHERE id = p_recipient FOR UPDATE;
  IF NOT FOUND OR r.status <> 'sending' THEN
    RAISE EXCEPTION 'text_campaign_recipient_not_sending' USING ERRCODE = 'P0001';
  END IF;
  SELECT rate_per_part INTO v_rate FROM text_campaigns WHERE id = r.campaign_id;

  IF p_status IN ('sent', 'unknown') THEN
    IF p_parts IS NULL OR p_parts < 1 OR p_parts > 20 THEN
      RAISE EXCEPTION 'text_campaign_bad_parts' USING ERRCODE = 'P0001';
    END IF;
    v_charge := round(p_parts * v_rate, 4);
    PERFORM pg_advisory_xact_lock(hashtext('text_credit:' || r.tenant_id::text));
    PERFORM set_config('app.text_credit_write', 'on', true);
    INSERT INTO text_credit_entries (tenant_id, kind, amount, campaign_id, recipient_id, parts, rate)
    VALUES (r.tenant_id, 'charge', -v_charge, r.campaign_id, r.id, p_parts, v_rate);
    PERFORM set_config('app.text_credit_write', 'off', true);
  END IF;

  PERFORM set_config('app.text_campaign_write', 'on', true);
  UPDATE text_campaign_recipients
     SET status = p_status,
         skip_reason = CASE WHEN p_status = 'skipped' THEN p_skip_reason END,
         parts = CASE WHEN p_status IN ('sent', 'unknown') THEN p_parts END,
         charged = CASE WHEN p_status IN ('sent', 'unknown') THEN v_charge END,
         message_log_id = p_message_log_id,
         error = left(p_error, 300),
         sent_at = CASE WHEN p_status IN ('sent', 'unknown') THEN now() END,
         lease_until = NULL
   WHERE id = r.id;
  PERFORM text_campaign_maybe_finish(r.campaign_id);
  PERFORM set_config('app.text_campaign_write', 'off', true);
  RETURN v_charge;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_recipient_done(uuid, text, integer, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_recipient_done(uuid, text, integer, uuid, text, text) TO service_role;

-- Pause / resume / stop by a person. Stop skips what is still queued (a
-- text being sent right now finishes); a stopped campaign never restarts.
-- p_expect = the status the page showed (a stale page is refused).
CREATE OR REPLACE FUNCTION public.text_campaign_control(
  p_tenant uuid,
  p_campaign uuid,
  p_action text,
  p_expect text,
  p_actor uuid
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c text_campaigns%ROWTYPE;
BEGIN
  SELECT * INTO c FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'text_campaign_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF c.status IS DISTINCT FROM p_expect THEN
    RAISE EXCEPTION 'text_campaign_changed' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_campaign_write', 'on', true);
  IF p_action = 'pause' AND c.status IN ('queued', 'sending') THEN
    UPDATE text_campaigns SET status = 'paused', paused_reason = 'person', updated_by = p_actor WHERE id = c.id;
  ELSIF p_action = 'resume' AND c.status = 'paused' THEN
    IF NOT text_campaign_registration_ok(p_tenant) THEN
      RAISE EXCEPTION 'text_campaign_not_registered' USING ERRCODE = 'P0001';
    END IF;
    UPDATE text_campaigns SET status = 'queued', paused_reason = NULL, updated_by = p_actor WHERE id = c.id;
  ELSIF p_action = 'stop' AND c.status IN ('queued', 'sending', 'paused') THEN
    UPDATE text_campaign_recipients SET status = 'skipped', skip_reason = 'stopped'
     WHERE campaign_id = c.id AND status = 'queued';
    UPDATE text_campaigns SET status = 'stopped', paused_reason = NULL, stopped_at = now(), stopped_by = p_actor, updated_by = p_actor
     WHERE id = c.id;
    PERFORM text_campaign_maybe_finish(c.id);
  ELSE
    RAISE EXCEPTION 'text_campaign_bad_action' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_campaign_write', 'off', true);
  SELECT status INTO c.status FROM text_campaigns WHERE id = c.id;
  RETURN c.status;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_control(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_control(uuid, uuid, text, text, uuid) TO service_role;

-- Counts per campaign of one store (the list and the campaign page).
CREATE OR REPLACE FUNCTION public.text_campaign_counts(p_tenant uuid, p_campaigns uuid[])
RETURNS TABLE (campaign_id uuid, queued integer, sending integer, sent integer, failed integer, skipped integer, unknown integer, charged numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.campaign_id,
         count(*) FILTER (WHERE r.status = 'queued')::integer,
         count(*) FILTER (WHERE r.status = 'sending')::integer,
         count(*) FILTER (WHERE r.status = 'sent')::integer,
         count(*) FILTER (WHERE r.status = 'failed')::integer,
         count(*) FILTER (WHERE r.status = 'skipped')::integer,
         count(*) FILTER (WHERE r.status = 'unknown')::integer,
         coalesce(sum(r.charged), 0)::numeric(18,4)
    FROM text_campaign_recipients r
   WHERE r.tenant_id = p_tenant AND r.campaign_id = ANY (p_campaigns)
   GROUP BY r.campaign_id
$$;
REVOKE ALL ON FUNCTION public.text_campaign_counts(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_counts(uuid, uuid[]) TO service_role;

-- Every store's balance (Admin > Text credit).
CREATE OR REPLACE FUNCTION public.text_credit_balances()
RETURNS TABLE (tenant_id uuid, balance numeric, last_entry_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.tenant_id, sum(e.amount)::numeric(18,4), max(e.created_at)
    FROM text_credit_entries e
   GROUP BY e.tenant_id
$$;
REVOKE ALL ON FUNCTION public.text_credit_balances() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_balances() TO service_role;

NOTIFY pgrst, 'reload schema';
