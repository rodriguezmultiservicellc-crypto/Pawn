-- 0196 — The shop's payment types, and split payments (Eddy, 2026-12-04:
-- "we need to build the split payment system and more tender types").
--
-- 1. payment_types: the shop's own list (Settings > Payment types). A type is
--    a NAME riding on a base payment_method (transfer, check, card, other,
--    cash). Every sum in the program reads the base method, so a new type
--    needs nothing taught: Zelle IS 'transfer' to the drawer (rule 24).
--    Zelle, Cash App and Venmo are seeded for every shop and for every shop
--    created later (trigger on tenants). RLS on with NO policy: read and
--    written with the service role after the guard
--    (src/lib/pos/payment-types-server.ts).
--
-- 2. sale_payments, layaway_payments and repair_ticket_events carry
--    payment_type_id + payment_reference (a check number, a Zelle
--    confirmation). A type must be this shop's and ride on the row's method
--    (trigger); both are written once (a wrong one is voided, never edited).
--
-- 3. A payment made of several tenders is booked in ONE transaction:
--      sale_add_tenders(tenant, sale, user, lines)       New sale
--      layaway_add_tenders(tenant, layaway, user, lines) a layaway payment
--    Each line goes through the SAME function as a single payment
--    (sale_add_payment / sale_add_external_card_payment /
--    layaway_add_payment), so every balance, lock and refusal rule is the
--    one already there; any refusal books nothing. The lines are the
--    APPLIED amounts (cash change is counter information, never stored);
--    the screen and the server both plan them with planSplit
--    (src/lib/pos/split-payment.ts).
--    The type, reference and card slip of a line reach the inner function's
--    INSERT through transaction-local settings (app.tender_*), read by the
--    BEFORE INSERT trigger tender_tag() — the inner functions are not
--    rewritten, and nothing else ever sets those settings.
--
-- 4. A card on a layaway now says how it was taken (card_entry on its
--    sale_payments row): 'external' for the card machine (with its slip),
--    'reader' for the card reader. Before, a layaway card never had one, so
--    the register close's Card line never counted it (drawer-cash.ts counts
--    a card only with card_entry). layaway_add_payments (Pay together on the
--    reader) marks its reader card the same way.

-- ── 1. payment_types ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.payment_types (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  base          payment_method NOT NULL
                CHECK (base IN ('cash', 'card', 'check', 'transfer', 'other')),
  ask_reference boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT true,
  position      integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_types_tenant_name
  ON public.payment_types (tenant_id, lower(btrim(name)));
ALTER TABLE public.payment_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_types FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_types TO service_role;

CREATE OR REPLACE FUNCTION public.payment_types_seed(p_tenant uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO payment_types (tenant_id, name, base, ask_reference, position)
  SELECT p_tenant, d.name, 'transfer', true, d.pos
    FROM (VALUES ('Zelle', 1), ('Cash App', 2), ('Venmo', 3)) AS d(name, pos)
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.payment_types_seed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payment_types_seed(uuid) TO service_role;

SELECT public.payment_types_seed(t.id) FROM public.tenants t;

CREATE OR REPLACE FUNCTION public.tenants_seed_payment_types()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM payment_types_seed(NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tenants_seed_payment_types ON public.tenants;
CREATE TRIGGER trg_tenants_seed_payment_types
  AFTER INSERT ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenants_seed_payment_types();

-- ── 2. Type + reference on payment rows ─────────────────────────────────────
ALTER TABLE public.sale_payments
  ADD COLUMN IF NOT EXISTS payment_type_id uuid REFERENCES public.payment_types(id),
  ADD COLUMN IF NOT EXISTS payment_reference text;
ALTER TABLE public.layaway_payments
  ADD COLUMN IF NOT EXISTS payment_type_id uuid REFERENCES public.payment_types(id),
  ADD COLUMN IF NOT EXISTS payment_reference text;
ALTER TABLE public.repair_ticket_events
  ADD COLUMN IF NOT EXISTS payment_type_id uuid REFERENCES public.payment_types(id),
  ADD COLUMN IF NOT EXISTS payment_reference text;

ALTER TABLE public.sale_payments DROP CONSTRAINT IF EXISTS sale_payments_reference_len;
ALTER TABLE public.sale_payments ADD CONSTRAINT sale_payments_reference_len
  CHECK (payment_reference IS NULL OR length(payment_reference) BETWEEN 1 AND 80);
ALTER TABLE public.layaway_payments DROP CONSTRAINT IF EXISTS layaway_payments_reference_len;
ALTER TABLE public.layaway_payments ADD CONSTRAINT layaway_payments_reference_len
  CHECK (payment_reference IS NULL OR length(payment_reference) BETWEEN 1 AND 80);
ALTER TABLE public.repair_ticket_events DROP CONSTRAINT IF EXISTS repair_ticket_events_reference_len;
ALTER TABLE public.repair_ticket_events ADD CONSTRAINT repair_ticket_events_reference_len
  CHECK (payment_reference IS NULL OR length(payment_reference) BETWEEN 1 AND 80);

-- Fills a line's type / reference / card slip from the transaction-local
-- settings sale_add_tenders / layaway_add_tenders set, then checks the type.
CREATE OR REPLACE FUNCTION public.tender_tag()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type  text := NULLIF(current_setting('app.tender_type_id', true), '');
  v_ref   text := NULLIF(current_setting('app.tender_reference', true), '');
  v_entry text := NULLIF(current_setting('app.tender_card_entry', true), '');
  v_base  payment_method;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_type_id IS NULL AND v_type IS NOT NULL THEN
      NEW.payment_type_id := v_type::uuid;
    END IF;
    IF NEW.payment_reference IS NULL AND v_ref IS NOT NULL THEN
      NEW.payment_reference := v_ref;
    END IF;
    -- Nested: only sale_payments has the card columns (an AND is not
    -- guaranteed to stop before reading NEW.card_entry on another table).
    IF TG_TABLE_NAME = 'sale_payments' AND v_entry IS NOT NULL THEN
      IF NEW.payment_method = 'card' AND NEW.card_entry IS NULL THEN
        NEW.card_entry := v_entry;
        IF v_entry = 'external' THEN
          NEW.card_last4     := NULLIF(current_setting('app.tender_card_last4', true), '');
          NEW.card_brand     := NULLIF(current_setting('app.tender_card_brand', true), '');
          NEW.card_auth_code := NULLIF(current_setting('app.tender_card_auth', true), '');
        END IF;
      END IF;
    END IF;
  ELSE
    IF NEW.payment_type_id IS DISTINCT FROM OLD.payment_type_id
       OR NEW.payment_reference IS DISTINCT FROM OLD.payment_reference THEN
      RAISE EXCEPTION 'payment_type_locked' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF NEW.payment_type_id IS NOT NULL AND TG_OP = 'INSERT' THEN
    SELECT pt.base INTO v_base FROM payment_types pt
     WHERE pt.id = NEW.payment_type_id AND pt.tenant_id = NEW.tenant_id;
    IF NOT FOUND OR v_base IS DISTINCT FROM NEW.payment_method THEN
      RAISE EXCEPTION 'payment_type_mismatch' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sale_payments_tender_tag ON public.sale_payments;
CREATE TRIGGER trg_sale_payments_tender_tag
  BEFORE INSERT OR UPDATE ON public.sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.tender_tag();
DROP TRIGGER IF EXISTS trg_layaway_payments_tender_tag ON public.layaway_payments;
CREATE TRIGGER trg_layaway_payments_tender_tag
  BEFORE INSERT OR UPDATE ON public.layaway_payments
  FOR EACH ROW EXECUTE FUNCTION public.tender_tag();
DROP TRIGGER IF EXISTS trg_repair_events_tender_tag ON public.repair_ticket_events;
CREATE TRIGGER trg_repair_events_tender_tag
  BEFORE INSERT OR UPDATE ON public.repair_ticket_events
  FOR EACH ROW EXECUTE FUNCTION public.tender_tag();

-- One line's settings (NULL clears them). Transaction-local.
CREATE OR REPLACE FUNCTION public.tender_set(p_line jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.tender_type_id',    COALESCE(p_line ->> 'type_id', ''), true);
  PERFORM set_config('app.tender_reference',  COALESCE(NULLIF(btrim(p_line ->> 'reference'), ''), ''), true);
  PERFORM set_config('app.tender_card_entry', COALESCE(p_line ->> 'card_entry', ''), true);
  PERFORM set_config('app.tender_card_last4', COALESCE(p_line ->> 'last4', ''), true);
  PERFORM set_config('app.tender_card_brand', COALESCE(p_line ->> 'brand', ''), true);
  PERFORM set_config('app.tender_card_auth',  COALESCE(p_line ->> 'auth_code', ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.tender_set(jsonb) FROM PUBLIC, anon, authenticated;

-- A line: what it pays with and that its type is this shop's, active, and
-- rides on its method.
CREATE OR REPLACE FUNCTION public.tender_check(p_tenant uuid, p_line jsonb)
RETURNS payment_method
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_method payment_method;
BEGIN
  BEGIN
    v_method := (p_line ->> 'method')::payment_method;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'bad_method' USING ERRCODE = 'P0001';
  END;
  IF v_method NOT IN ('cash', 'card', 'check', 'transfer', 'other') THEN
    RAISE EXCEPTION 'bad_method' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE((p_line ->> 'amount')::numeric, 0) <= 0 THEN
    RAISE EXCEPTION 'bad_amount' USING ERRCODE = 'P0001';
  END IF;
  IF NULLIF(p_line ->> 'type_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payment_types pt
     WHERE pt.id = (p_line ->> 'type_id')::uuid AND pt.tenant_id = p_tenant
       AND pt.is_active AND pt.base = v_method
  ) THEN
    RAISE EXCEPTION 'payment_type_mismatch' USING ERRCODE = 'P0001';
  END IF;
  IF length(btrim(COALESCE(p_line ->> 'reference', ''))) > 80 THEN
    RAISE EXCEPTION 'reference_too_long' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_method;
END;
$$;
REVOKE ALL ON FUNCTION public.tender_check(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ── 3a. New sale: several tenders at once ───────────────────────────────────
-- p_lines: [{ method, amount, type_id?, reference?,
--             last4?, brand?, auth_code? (card = the card machine) }, …]
-- The card READER is never a line: it takes what is left, after.
CREATE OR REPLACE FUNCTION public.sale_add_tenders(
  p_tenant_id uuid, p_sale_id uuid, p_user_id uuid, p_lines jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_line   jsonb;
  v_method payment_method;
  v_r      RECORD;
  v_ids    jsonb := '[]'::jsonb;
  v_paid   numeric;
  v_bal    numeric;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'no_tenders' USING ERRCODE = 'P0001';
  END IF;
  FOR v_line IN SELECT x FROM jsonb_array_elements(p_lines) x LOOP
    v_method := tender_check(p_tenant_id, v_line);
    IF v_method = 'card' THEN
      PERFORM tender_set(v_line - 'last4' - 'brand' - 'auth_code');
      SELECT * INTO v_r FROM sale_add_external_card_payment(
        p_tenant_id, p_sale_id, p_user_id, (v_line ->> 'amount')::numeric,
        v_line ->> 'last4', v_line ->> 'brand', NULLIF(v_line ->> 'auth_code', ''), NULL);
      v_paid := v_r.o_paid_total; v_bal := v_r.o_balance;
    ELSE
      PERFORM tender_set(v_line);
      SELECT * INTO v_r FROM sale_add_payment(
        p_tenant_id, p_sale_id, p_user_id, (v_line ->> 'amount')::numeric,
        v_method, NULL, NULL, NULL);
      v_paid := v_r.o_paid_total; v_bal := v_r.o_balance;
    END IF;
    v_ids := v_ids || to_jsonb(v_r.o_payment_id);
    PERFORM tender_set(NULL);
  END LOOP;
  RETURN jsonb_build_object('payment_ids', v_ids, 'paid_total', v_paid, 'balance', v_bal);
END;
$$;
REVOKE ALL ON FUNCTION public.sale_add_tenders(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sale_add_tenders(uuid, uuid, uuid, jsonb) TO service_role;

-- ── 3b. A layaway payment: one or several tenders ───────────────────────────
-- p_lines as above, plus for the card READER (booked after the charge
-- succeeded, reader-charges-server.ts): { method: 'card', card_entry:
-- 'reader', stripe_pi }. Several lines share one payment_group_id (one
-- receipt for the visit, rule 46).
CREATE OR REPLACE FUNCTION public.layaway_add_tenders(
  p_tenant_id uuid, p_layaway_id uuid, p_user_id uuid, p_lines jsonb, p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_line   jsonb;
  v_method payment_method;
  v_r      RECORD;
  v_group  uuid := CASE WHEN jsonb_array_length(p_lines) > 1 THEN gen_random_uuid() END;
  v_out    jsonb := '[]'::jsonb;
  v_status card_present_status;
  v_entry  text;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'no_tenders' USING ERRCODE = 'P0001';
  END IF;
  FOR v_line IN SELECT x FROM jsonb_array_elements(p_lines) x LOOP
    v_method := tender_check(p_tenant_id, v_line);
    v_entry := NULL;
    v_status := 'not_used';
    IF v_method = 'card' THEN
      IF v_line ->> 'card_entry' = 'reader' THEN
        IF NULLIF(v_line ->> 'stripe_pi', '') IS NULL THEN
          RAISE EXCEPTION 'reader_needs_payment_intent' USING ERRCODE = 'P0001';
        END IF;
        v_entry := 'reader';
      ELSE
        -- The card machine: its slip is required (as on a sale, 0085).
        IF COALESCE(v_line ->> 'last4', '') !~ '^[0-9]{4}$' THEN
          RAISE EXCEPTION 'card_slip_required' USING ERRCODE = 'P0001';
        END IF;
        v_entry := 'external';
      END IF;
      v_status := 'succeeded';
    END IF;
    PERFORM tender_set(v_line || jsonb_build_object('card_entry', COALESCE(v_entry, '')));
    SELECT * INTO v_r FROM layaway_add_payment(
      p_tenant_id, p_layaway_id, p_user_id, (v_line ->> 'amount')::numeric,
      v_method, v_status, NULLIF(v_line ->> 'stripe_pi', ''), NULL, p_notes);
    PERFORM tender_set(NULL);
    IF v_group IS NOT NULL THEN
      UPDATE layaway_payments SET payment_group_id = v_group WHERE id = v_r.o_payment_id;
    END IF;
    v_out := v_out || jsonb_build_object(
      'payment_id', v_r.o_payment_id, 'amount', ROUND((v_line ->> 'amount')::numeric, 2),
      'paid_total', v_r.o_paid_total, 'balance', v_r.o_balance, 'completed', v_r.o_completed);
  END LOOP;
  RETURN jsonb_build_object('group_id', v_group, 'payments', v_out);
END;
$$;
REVOKE ALL ON FUNCTION public.layaway_add_tenders(uuid, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_add_tenders(uuid, uuid, uuid, jsonb, text) TO service_role;

-- ── 4. Pay together on the reader marks its card 'reader' ───────────────────
CREATE OR REPLACE FUNCTION public.layaway_add_payments(
  p_tenant_id   UUID,
  p_user_id     UUID,
  p_customer_id UUID,
  p_method      payment_method,
  p_card_status card_present_status,
  p_lines       JSONB,
  p_notes       TEXT DEFAULT NULL,
  p_stripe_pi   TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_group   UUID := gen_random_uuid();
  v_line    JSONB;
  v_lay_id  UUID;
  v_r       RECORD;
  v_out     JSONB := '[]'::jsonb;
  v_n       INT;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'no_layaways' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(DISTINCT x ->> 'layaway_id') INTO v_n
    FROM jsonb_array_elements(p_lines) x;
  IF v_n <> jsonb_array_length(p_lines) THEN
    RAISE EXCEPTION 'duplicate_layaway' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) x
     WHERE NOT EXISTS (
       SELECT 1 FROM layaways l
        WHERE l.id = (x ->> 'layaway_id')::uuid
          AND l.tenant_id = p_tenant_id
          AND l.customer_id = p_customer_id
          AND l.deleted_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'layaway_not_this_customer' USING ERRCODE = 'P0001';
  END IF;

  -- 0196: a card with a PaymentIntent here is the reader's (Pay together on
  -- the reader); the register close counts it as Card.
  PERFORM tender_set(CASE WHEN p_method = 'card' AND p_stripe_pi IS NOT NULL
                          THEN jsonb_build_object('card_entry', 'reader') END);

  FOR v_line IN
    SELECT x FROM jsonb_array_elements(p_lines) x ORDER BY (x ->> 'layaway_id')
  LOOP
    v_lay_id := (v_line ->> 'layaway_id')::uuid;
    SELECT * INTO v_r FROM layaway_add_payment(
      p_tenant_id, v_lay_id, p_user_id, (v_line ->> 'amount')::numeric,
      p_method, p_card_status, p_stripe_pi, NULL, p_notes);

    UPDATE layaway_payments SET payment_group_id = v_group WHERE id = v_r.o_payment_id;

    v_out := v_out || jsonb_build_object(
      'layaway_id', v_lay_id,
      'payment_id', v_r.o_payment_id,
      'amount', ROUND((v_line ->> 'amount')::numeric, 2),
      'paid_total', v_r.o_paid_total,
      'balance', v_r.o_balance,
      'completed', v_r.o_completed);
  END LOOP;
  PERFORM tender_set(NULL);

  RETURN jsonb_build_object('group_id', v_group, 'payments', v_out);
END;
$$;
REVOKE ALL ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT, TEXT) TO service_role;
