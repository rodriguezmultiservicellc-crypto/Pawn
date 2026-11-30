-- 0142 — Texting consent + per-ticket stop for automatic messages
-- (Eddy, 2026-11-30). The day after the Twilio test credentials went in, the
-- morning reminder jobs texted two real xPawn customers and a test repair
-- ticket that had been "ready" for four weeks. "We need a control per
-- transaction — repair, pawn or layaway — and track in that screen the texts
-- that were sent. Do we check if the customer agreed to receive texts?"
-- (We did not: every customer defaulted to SMS.)
--
-- 1. TEXT CONSENT on the customer. customers.text_consent is
--    'not_asked' | 'yes' | 'no' with when / how / who. EVERY customer starts
--    at 'not_asked' (imported ones too). No text (SMS or WhatsApp) goes to
--    a customer who is not 'yes' — dispatchMessage enforces it.
--    * The columns are written ONLY by customer_text_consent_set() (guard
--      trigger + transaction-local flag app.text_consent_write) and by the
--      phone-change reset below. The append-only customer_text_consent_events
--      keeps every answer: consent is tied to the number it was given for
--      (phone_digits).
--    * A new phone number = the answer no longer applies: the trigger puts
--      the customer back to 'not_asked' and writes a 'phone_changed' event.
--    * A STOP reply (Twilio error 21610 on a send) records 'no', source
--      'stop_reply', actor NULL.
--
-- 2. AUTOMATIC-MESSAGE HOLDS per transaction. auto_message_holds: one row
--    per stop on a loan, a repair ticket or a layaway (exactly one). While a
--    hold is open (released_at IS NULL) no AUTOMATIC message about that
--    transaction is sent (reminders, ready notices, lifecycle). A clerk can
--    still send one by hand. Turning it back on stamps released_*; rows are
--    never deleted. Written only by auto_message_hold_set().
--
-- No transaction row is touched (loans.updated_at is the retention clock for
-- imported loans, rule 22). RLS: enabled on the two new tables with NO
-- policy — service-role reads after the role check. No existing policy is
-- added or changed (rule 1).

-- ── 1. Consent ────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.text_consent AS ENUM ('not_asked', 'yes', 'no');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS text_consent        public.text_consent NOT NULL DEFAULT 'not_asked',
  ADD COLUMN IF NOT EXISTS text_consent_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS text_consent_source TEXT,
  ADD COLUMN IF NOT EXISTS text_consent_by     UUID REFERENCES auth.users(id);

CREATE TABLE IF NOT EXISTS public.customer_text_consent_events (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  customer_id   UUID NOT NULL REFERENCES public.customers(id),
  consent       public.text_consent NOT NULL,
  -- signed / verbal / online: how the customer answered the clerk.
  -- stop_reply: replied STOP (Twilio 21610). phone_changed: automatic reset.
  source        TEXT NOT NULL CHECK (source IN ('signed', 'verbal', 'online', 'stop_reply', 'phone_changed')),
  phone_digits  TEXT,
  note          TEXT CHECK (note IS NULL OR length(note) <= 500),
  created_by    UUID REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((consent = 'not_asked') = (source = 'phone_changed'))
);
CREATE INDEX IF NOT EXISTS idx_text_consent_events_customer
  ON public.customer_text_consent_events (customer_id, created_at DESC);
ALTER TABLE public.customer_text_consent_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.customer_text_consent_events_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'customer_text_consent_events is append-only';
END $$;
DROP TRIGGER IF EXISTS trg_text_consent_events_append_only ON public.customer_text_consent_events;
CREATE TRIGGER trg_text_consent_events_append_only
  BEFORE UPDATE OR DELETE ON public.customer_text_consent_events
  FOR EACH ROW EXECUTE FUNCTION public.customer_text_consent_events_append_only();

-- Guard + phone-change reset. BEFORE INSERT: a new customer is 'not_asked'
-- unless the writer function is running. BEFORE UPDATE: consent columns
-- change only through the function; a different phone number resets them.
CREATE OR REPLACE FUNCTION public.customers_text_consent_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_writer BOOLEAN := coalesce(current_setting('app.text_consent_write', true), '') = 'on';
  v_old TEXT;
  v_new TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_writer AND (NEW.text_consent <> 'not_asked' OR NEW.text_consent_at IS NOT NULL
        OR NEW.text_consent_source IS NOT NULL OR NEW.text_consent_by IS NOT NULL) THEN
      RAISE EXCEPTION 'text_consent_write_refused';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_writer AND (
       NEW.text_consent IS DISTINCT FROM OLD.text_consent
    OR NEW.text_consent_at IS DISTINCT FROM OLD.text_consent_at
    OR NEW.text_consent_source IS DISTINCT FROM OLD.text_consent_source
    OR NEW.text_consent_by IS DISTINCT FROM OLD.text_consent_by) THEN
    RAISE EXCEPTION 'text_consent_write_refused';
  END IF;

  v_old := nullif(regexp_replace(coalesce(OLD.phone, ''), '\D', '', 'g'), '');
  v_new := nullif(regexp_replace(coalesce(NEW.phone, ''), '\D', '', 'g'), '');
  IF v_old IS DISTINCT FROM v_new AND NEW.text_consent <> 'not_asked' THEN
    NEW.text_consent        := 'not_asked';
    NEW.text_consent_at     := now();
    NEW.text_consent_source := 'phone_changed';
    NEW.text_consent_by     := NULL;
    INSERT INTO public.customer_text_consent_events
      (tenant_id, customer_id, consent, source, phone_digits)
    VALUES (NEW.tenant_id, NEW.id, 'not_asked', 'phone_changed', v_new);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_customers_text_consent_guard ON public.customers;
CREATE TRIGGER trg_customers_text_consent_guard
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_text_consent_guard();

CREATE OR REPLACE FUNCTION public.customer_text_consent_set(
  p_tenant_id   UUID,
  p_customer_id UUID,
  p_consent     public.text_consent,
  p_source      TEXT,
  p_note        TEXT,
  p_actor       UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c RECORD;
  v_id UUID;
  v_digits TEXT;
BEGIN
  IF p_consent NOT IN ('yes', 'no') THEN RAISE EXCEPTION 'text_consent_invalid'; END IF;
  IF p_source NOT IN ('signed', 'verbal', 'online', 'stop_reply') THEN RAISE EXCEPTION 'text_consent_invalid'; END IF;
  IF p_source = 'stop_reply' AND p_consent <> 'no' THEN RAISE EXCEPTION 'text_consent_invalid'; END IF;

  SELECT id, phone INTO c FROM customers
   WHERE id = p_customer_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;
  v_digits := nullif(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), '');
  IF p_consent = 'yes' AND v_digits IS NULL THEN RAISE EXCEPTION 'text_consent_no_phone'; END IF;

  INSERT INTO customer_text_consent_events
    (tenant_id, customer_id, consent, source, phone_digits, note, created_by)
  VALUES (p_tenant_id, p_customer_id, p_consent, p_source, v_digits,
          nullif(btrim(coalesce(p_note, '')), ''), p_actor)
  RETURNING id INTO v_id;

  PERFORM set_config('app.text_consent_write', 'on', true);
  UPDATE customers SET
    text_consent        = p_consent,
    text_consent_at     = now(),
    text_consent_source = p_source,
    text_consent_by     = p_actor
  WHERE id = p_customer_id;
  PERFORM set_config('app.text_consent_write', 'off', true);
  RETURN v_id;
END $$;

-- ── 2. Holds ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.auto_message_holds (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  loan_id           UUID REFERENCES public.loans(id),
  repair_ticket_id  UUID REFERENCES public.repair_tickets(id),
  layaway_id        UUID REFERENCES public.layaways(id),
  reason            TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  held_by           UUID REFERENCES auth.users(id),
  held_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_by       UUID REFERENCES auth.users(id),
  released_at       TIMESTAMPTZ,
  CHECK (num_nonnulls(loan_id, repair_ticket_id, layaway_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_auto_message_holds_open
  ON public.auto_message_holds (coalesce(loan_id, repair_ticket_id, layaway_id))
  WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_auto_message_holds_tenant
  ON public.auto_message_holds (tenant_id) WHERE released_at IS NULL;
ALTER TABLE public.auto_message_holds ENABLE ROW LEVEL SECURITY;

-- Never deleted; an update may only release an open hold, once.
CREATE OR REPLACE FUNCTION public.auto_message_holds_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'auto_message_holds rows are never deleted'; END IF;
  IF OLD.released_at IS NOT NULL
     OR NEW.released_at IS NULL
     OR (NEW.id, NEW.tenant_id, NEW.loan_id, NEW.repair_ticket_id, NEW.layaway_id,
         NEW.reason, NEW.held_by, NEW.held_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.loan_id, OLD.repair_ticket_id, OLD.layaway_id,
         OLD.reason, OLD.held_by, OLD.held_at) THEN
    RAISE EXCEPTION 'auto_message_holds: only an open hold may be released';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_auto_message_holds_guard ON public.auto_message_holds;
CREATE TRIGGER trg_auto_message_holds_guard
  BEFORE UPDATE OR DELETE ON public.auto_message_holds
  FOR EACH ROW EXECUTE FUNCTION public.auto_message_holds_guard();

-- p_kind: 'loan' | 'repair' | 'layaway'. p_on = TRUE stops automatic
-- messages (no-op when already stopped), FALSE turns them back on.
CREATE OR REPLACE FUNCTION public.auto_message_hold_set(
  p_tenant_id UUID,
  p_kind      TEXT,
  p_target_id UUID,
  p_on        BOOLEAN,
  p_reason    TEXT,
  p_actor     UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ok BOOLEAN;
  v_id UUID;
BEGIN
  IF p_kind = 'loan' THEN
    SELECT TRUE INTO v_ok FROM loans WHERE id = p_target_id AND tenant_id = p_tenant_id;
  ELSIF p_kind = 'repair' THEN
    SELECT TRUE INTO v_ok FROM repair_tickets WHERE id = p_target_id AND tenant_id = p_tenant_id;
  ELSIF p_kind = 'layaway' THEN
    SELECT TRUE INTO v_ok FROM layaways WHERE id = p_target_id AND tenant_id = p_tenant_id;
  ELSE
    RAISE EXCEPTION 'hold_kind_invalid';
  END IF;
  IF v_ok IS NULL THEN RAISE EXCEPTION 'hold_target_not_found'; END IF;

  SELECT id INTO v_id FROM auto_message_holds
   WHERE tenant_id = p_tenant_id AND released_at IS NULL
     AND coalesce(loan_id, repair_ticket_id, layaway_id) = p_target_id
   FOR UPDATE;

  IF p_on THEN
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    INSERT INTO auto_message_holds (tenant_id, loan_id, repair_ticket_id, layaway_id, reason, held_by)
    VALUES (p_tenant_id,
            CASE WHEN p_kind = 'loan' THEN p_target_id END,
            CASE WHEN p_kind = 'repair' THEN p_target_id END,
            CASE WHEN p_kind = 'layaway' THEN p_target_id END,
            nullif(btrim(coalesce(p_reason, '')), ''), p_actor)
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;

  IF v_id IS NULL THEN RETURN NULL; END IF;
  UPDATE auto_message_holds SET released_at = now(), released_by = p_actor WHERE id = v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.customer_text_consent_set(UUID, UUID, public.text_consent, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_message_hold_set(UUID, TEXT, UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_text_consent_set(UUID, UUID, public.text_consent, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.auto_message_hold_set(UUID, TEXT, UUID, BOOLEAN, TEXT, UUID) TO service_role;
