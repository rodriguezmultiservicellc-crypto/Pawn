-- 0185 — Pay together (several layaways of one customer, patches/0163) on the
-- card reader (Eddy, 2026-12-02: "when you choose multiple layaways to pay,
-- the credit card machine doesn't work").
--
--   * layaway_add_payments() takes the PaymentIntent (p_stripe_pi) and writes
--     it on every payment of the visit — ONE card charge for the whole
--     tender, like the counter's one tender. Same body otherwise.
--   * reader_charges (0184) gets a third kind, 'layaway_group_payment': the
--     request is the lines [{layaway_id, amount}] of one customer
--     (customer_id); booked = the visit's payment_group_id.
--
-- No RLS policy is added or changed (rule 1).

-- ── layaway_add_payments with the PaymentIntent ──────────────────────────────
DROP FUNCTION IF EXISTS public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.layaway_add_payments(
  p_tenant_id   UUID,
  p_user_id     UUID,
  p_customer_id UUID,
  p_method      payment_method,
  p_card_status card_present_status,
  p_lines       JSONB,          -- [{ "layaway_id": uuid, "amount": number }, …]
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

  -- Every layaway is this customer's, in this shop.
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

  -- In layaway order, so the locks are always taken in the same order.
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

  RETURN jsonb_build_object('group_id', v_group, 'payments', v_out);
END;
$$;

REVOKE ALL ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT, TEXT) TO service_role;

-- ── reader_charges: one customer's layaways on one card charge ──────────────
ALTER TABLE public.reader_charges
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id),
  ADD COLUMN IF NOT EXISTS booked_payment_group_id UUID;

ALTER TABLE public.reader_charges DROP CONSTRAINT IF EXISTS reader_charges_kind_check;
ALTER TABLE public.reader_charges ADD CONSTRAINT reader_charges_kind_check
  CHECK (kind IN ('loan_payment', 'layaway_payment', 'layaway_group_payment'));

ALTER TABLE public.reader_charges DROP CONSTRAINT IF EXISTS reader_charges_target;
ALTER TABLE public.reader_charges ADD CONSTRAINT reader_charges_target CHECK (
  (kind = 'loan_payment'          AND loan_id IS NOT NULL AND layaway_id IS NULL AND customer_id IS NULL) OR
  (kind = 'layaway_payment'       AND layaway_id IS NOT NULL AND loan_id IS NULL AND customer_id IS NULL) OR
  (kind = 'layaway_group_payment' AND customer_id IS NOT NULL AND loan_id IS NULL AND layaway_id IS NULL)
);

ALTER TABLE public.reader_charges DROP CONSTRAINT IF EXISTS reader_charges_booked;
ALTER TABLE public.reader_charges ADD CONSTRAINT reader_charges_booked CHECK (
  status <> 'booked' OR booked_loan_event_id IS NOT NULL OR booked_layaway_payment_id IS NOT NULL
  OR booked_payment_group_id IS NOT NULL
);

CREATE OR REPLACE FUNCTION public.reader_charges_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_at := now();
  -- The money and what it is for never change after the charge started.
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.loan_id IS DISTINCT FROM OLD.loan_id OR NEW.layaway_id IS DISTINCT FROM OLD.layaway_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.request IS DISTINCT FROM OLD.request
     OR NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'reader_charge_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A finished charge stays finished (booked / canceled). not_booked may
  -- still become booked once staff record the payment.
  IF OLD.status IN ('booked', 'canceled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'reader_charge_finished' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reader_charges_touch() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
