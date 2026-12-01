-- ───────────────────────────────────────────────────────────────────────────
-- 0163 — Pay several layaways of one customer at once
--        (Eddy, 2026-12-01: "the customer wants to make payments on multiple
--        at the same time")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0162. No RLS policy touched.
--
-- layaway_add_payments() takes one tender (method) and an amount per
-- layaway, all of ONE customer, and books each through the existing
-- layaway_add_payment() (patches/0076) — the same rows, totals and sale
-- completion as a single payment. It is ONE transaction: if any layaway
-- refuses (not active, more than its balance, someone else's), nothing is
-- paid. Every payment of the group carries the same
-- layaway_payments.payment_group_id (like loan_events.payment_group_id,
-- patches/0112), so the group can be found and printed together.
--
-- Drawer cash: unchanged — each payment is a sale_payments row like any
-- layaway payment (rule 24).
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.layaway_add_payments(uuid, uuid, uuid, payment_method, card_present_status, jsonb, text);
--   ALTER TABLE public.layaway_payments DROP COLUMN IF EXISTS payment_group_id;
-- ============================================================================

ALTER TABLE public.layaway_payments
  ADD COLUMN IF NOT EXISTS payment_group_id UUID;

COMMENT ON COLUMN public.layaway_payments.payment_group_id IS
  'Same UUID on every payment taken together for several layaways of one customer (layaway_add_payments, patches/0163). NULL = paid alone.';

CREATE INDEX IF NOT EXISTS layaway_payments_group
  ON public.layaway_payments (tenant_id, payment_group_id)
  WHERE payment_group_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.layaway_add_payments(
  p_tenant_id   UUID,
  p_user_id     UUID,
  p_customer_id UUID,
  p_method      payment_method,
  p_card_status card_present_status,
  p_lines       JSONB,          -- [{ "layaway_id": uuid, "amount": number }, …]
  p_notes       TEXT DEFAULT NULL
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
      p_method, p_card_status, NULL, NULL, p_notes);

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

REVOKE ALL ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_add_payments(UUID, UUID, UUID, payment_method, card_present_status, JSONB, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
