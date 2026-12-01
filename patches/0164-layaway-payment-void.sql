-- ───────────────────────────────────────────────────────────────────────────
-- 0164 — Void a layaway payment by a reversal row, never by an edit
--        (Eddy, 2026-12-01: "i need to void this payment" — two $1 test
--        payments paid together on L-000010 / L-000029)
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0163. No RLS policy touched.
--
-- layaway_payment_void() writes a NEGATIVE layaway_payments row that carries
-- reverses_payment_id = the payment it voids, the same method, and lowers the
-- layaway's and the sale's paid totals. Both rows stay, each on its own day
-- (rule 2). Like a cancellation refund, the reversal is NOT mirrored in
-- sale_payments: loadDrawerCash already counts a negative cash layaway row as
-- cash out of the drawer on the day it is written (rule 24) — a voided cash
-- payment is handed back that day.
--
-- Refused: a payment already voided, a reversal itself, an imported
-- (Lightspeed) payment, an online payment (refund it in Stripe), a payment
-- of a layaway that is no longer active (a paid-off layaway completed its
-- sale — return it instead). One reversal per payment (unique index).
--
-- layaway_payment_group_void() voids every payment of a "paid together"
-- visit (payment_group_id, patches/0163) in one transaction.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.layaway_payment_group_void(uuid, uuid, uuid, text);
--   DROP FUNCTION IF EXISTS public.layaway_payment_void(uuid, uuid, uuid, text);
--   DROP INDEX IF EXISTS public.layaway_payments_one_reversal;
--   ALTER TABLE public.layaway_payments DROP COLUMN IF EXISTS reverses_payment_id;
-- ============================================================================

ALTER TABLE public.layaway_payments
  ADD COLUMN IF NOT EXISTS reverses_payment_id UUID REFERENCES public.layaway_payments(id);

COMMENT ON COLUMN public.layaway_payments.reverses_payment_id IS
  'Set on the negative row that voids a payment (layaway_payment_void, patches/0164). One reversal per payment.';

CREATE UNIQUE INDEX IF NOT EXISTS layaway_payments_one_reversal
  ON public.layaway_payments (reverses_payment_id)
  WHERE reverses_payment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.layaway_payment_void(
  p_tenant_id  UUID,
  p_payment_id UUID,
  p_user_id    UUID,
  p_reason     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_pay    layaway_payments%ROWTYPE;
  v_lay    layaways%ROWTYPE;
  v_id     UUID;
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'void_reason_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pay FROM layaway_payments
   WHERE id = p_payment_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_pay.amount <= 0 OR v_pay.reverses_payment_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment_not_voidable' USING ERRCODE = 'P0001';
  END IF;
  IF v_pay.legacy_ref IS NOT NULL THEN
    RAISE EXCEPTION 'payment_imported' USING ERRCODE = 'P0001';
  END IF;
  IF v_pay.stripe_session_id IS NOT NULL OR v_pay.stripe_payment_intent_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment_online_refund_in_stripe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM layaway_payments WHERE reverses_payment_id = v_pay.id) THEN
    RAISE EXCEPTION 'payment_already_voided' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_lay FROM layaways
   WHERE id = v_pay.layaway_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND OR v_lay.status <> 'active' THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM sales WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id FOR UPDATE;

  INSERT INTO layaway_payments (
    layaway_id, tenant_id, amount, payment_method, card_present_status,
    notes, performed_by, reverses_payment_id
  ) VALUES (
    v_pay.layaway_id, p_tenant_id, -v_pay.amount, v_pay.payment_method, v_pay.card_present_status,
    'void: ' || v_reason, p_user_id, v_pay.id
  )
  RETURNING id INTO v_id;

  UPDATE layaways
     SET paid_total = paid_total - v_pay.amount,
         balance_remaining = GREATEST(0, ROUND(total_due, 2) - (paid_total - v_pay.amount)),
         updated_by = p_user_id
   WHERE id = v_lay.id
   RETURNING * INTO v_lay;

  UPDATE sales SET paid_total = paid_total - v_pay.amount, updated_by = p_user_id
   WHERE id = v_lay.sale_id;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_payment_void', 'layaway_payments', v_lay.id,
          jsonb_build_object('payment_id', v_pay.id, 'reversal_id', v_id, 'amount', v_pay.amount,
                             'payment_method', v_pay.payment_method, 'reason', v_reason,
                             'payment_group_id', v_pay.payment_group_id,
                             'paid_total', v_lay.paid_total, 'balance_remaining', v_lay.balance_remaining));

  RETURN jsonb_build_object('layaway_id', v_lay.id, 'reversal_id', v_id, 'amount', v_pay.amount,
                            'paid_total', v_lay.paid_total, 'balance', v_lay.balance_remaining);
END;
$$;

CREATE OR REPLACE FUNCTION public.layaway_payment_group_void(
  p_tenant_id UUID,
  p_group_id  UUID,
  p_user_id   UUID,
  p_reason    TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id  UUID;
  v_out JSONB := '[]'::jsonb;
BEGIN
  FOR v_id IN
    SELECT id FROM layaway_payments
     WHERE tenant_id = p_tenant_id AND payment_group_id = p_group_id
       AND deleted_at IS NULL AND amount > 0
       AND NOT EXISTS (SELECT 1 FROM layaway_payments r WHERE r.reverses_payment_id = layaway_payments.id)
     ORDER BY layaway_id
  LOOP
    v_out := v_out || layaway_payment_void(p_tenant_id, v_id, p_user_id, p_reason);
  END LOOP;
  IF jsonb_array_length(v_out) = 0 THEN
    RAISE EXCEPTION 'payment_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.layaway_payment_void(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.layaway_payment_group_void(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_payment_void(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.layaway_payment_group_void(UUID, UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
