-- ───────────────────────────────────────────────────────────────────────────
-- 0239 — A layaway payment taken on the CARD READER can be voided
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0238. No table, no RLS policy
-- touched.
--
-- Found by the guide review; Eddy, 2026-12-14: fix it. A reader payment
-- carries a PaymentIntent, and layaway_payment_void() (0164 / 0205) refused
-- anything with a Stripe id as "online: refund it in Stripe". A wrong amount
-- on the reader could only be refunded in Stripe, with nothing reversed on the
-- layaway.
--
-- Now: ONLINE (stripe_session_id) is still refused. A READER payment
-- (stripe_payment_intent_id, no session) is voided once the app has refunded
-- the card and passes the Stripe refund's id (p_card_refund); without it the
-- function refuses 'payment_reader_needs_refund'. p_check_only runs every
-- refusal and writes nothing — the app calls it BEFORE refunding the card, so
-- a card is never refunded for a payment that cannot be voided.
-- Everything else (the reversal row, the totals, the reopen of a paid-off
-- layaway) is unchanged; the reversal's note and the audit row carry the
-- refund id.
--
-- The 4-argument function is dropped: with both, a call by name is ambiguous.
-- layaway_payment_group_void() calls it with four arguments and keeps working
-- (a visit that holds a reader payment is voided one payment at a time by the
-- app, each with its own refund).
--
-- Rollback: re-run the function from patches/0205.
-- ───────────────────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.layaway_payment_void(uuid, uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.layaway_payment_void(
  p_tenant_id   uuid,
  p_payment_id  uuid,
  p_user_id     uuid,
  p_reason      text,
  p_card_refund text DEFAULT NULL,
  p_check_only  boolean DEFAULT FALSE
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pay     layaway_payments%ROWTYPE;
  v_lay     layaways%ROWTYPE;
  v_sale    sales%ROWTYPE;
  v_id      UUID;
  v_reason  TEXT := btrim(COALESCE(p_reason, ''));
  v_reopen  BOOLEAN := FALSE;
  v_reader  BOOLEAN := FALSE;
  v_refund  TEXT := NULLIF(btrim(COALESCE(p_card_refund, '')), '');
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
  -- Paid online (a Checkout session): refund it in Stripe, as before.
  IF v_pay.stripe_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment_online_refund_in_stripe' USING ERRCODE = 'P0001';
  END IF;
  -- Taken on the card READER (a PaymentIntent, no session): voidable, but
  -- only once the app has refunded the card and passes that refund's id.
  v_reader := v_pay.stripe_payment_intent_id IS NOT NULL;
  IF v_reader AND v_refund IS NULL AND NOT COALESCE(p_check_only, FALSE) THEN
    RAISE EXCEPTION 'payment_reader_needs_refund' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM layaway_payments WHERE reverses_payment_id = v_pay.id) THEN
    RAISE EXCEPTION 'payment_already_voided' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_lay FROM layaways
   WHERE id = v_pay.layaway_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND OR v_lay.status NOT IN ('active', 'completed') THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_sale FROM sales WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id FOR UPDATE;

  IF v_lay.status = 'completed' THEN
    -- What completion set off that a void cannot simply take back.
    IF EXISTS (SELECT 1 FROM consignment_payables WHERE sale_id = v_sale.id AND kind = 'accrual') THEN
      RAISE EXCEPTION 'layaway_reopen_consignment' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM sale_items si JOIN inventory_items i ON i.id = si.inventory_item_id
                WHERE si.sale_id = v_sale.id AND si.deleted_at IS NULL AND i.is_firearm) THEN
      RAISE EXCEPTION 'layaway_reopen_firearm' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM loyalty_events WHERE source_id = v_sale.id AND kind = 'earn_sale') THEN
      RAISE EXCEPTION 'layaway_reopen_loyalty' USING ERRCODE = 'P0001';
    END IF;
    IF v_sale.status <> 'completed' THEN
      RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
    END IF;
    v_reopen := TRUE;
  END IF;

  -- Every refusal is above this line. The app asks first (p_check_only) so a
  -- card is never refunded for a payment that cannot be voided.
  IF COALESCE(p_check_only, FALSE) THEN
    RETURN jsonb_build_object('check', TRUE, 'reader', v_reader, 'amount', v_pay.amount,
                              'payment_intent', v_pay.stripe_payment_intent_id,
                              'layaway_id', v_lay.id, 'reopens', v_reopen);
  END IF;

  INSERT INTO layaway_payments (
    layaway_id, tenant_id, amount, payment_method, card_present_status,
    notes, performed_by, reverses_payment_id
  ) VALUES (
    v_pay.layaway_id, p_tenant_id, -v_pay.amount, v_pay.payment_method, v_pay.card_present_status,
    'void: ' || v_reason || CASE WHEN v_refund IS NOT NULL THEN ' (card refunded: ' || v_refund || ')' ELSE '' END,
    p_user_id, v_pay.id
  )
  RETURNING id INTO v_id;

  UPDATE layaways
     SET paid_total = paid_total - v_pay.amount,
         balance_remaining = GREATEST(0, ROUND(total_due, 2) - (paid_total - v_pay.amount)),
         status = 'active',
         completed_at = CASE WHEN v_reopen THEN NULL ELSE completed_at END,
         updated_by = p_user_id
   WHERE id = v_lay.id
   RETURNING * INTO v_lay;

  IF v_reopen THEN
    -- Unlock first: the lock trigger refuses completed_at while locked.
    UPDATE sales SET is_locked = FALSE, updated_by = p_user_id WHERE id = v_sale.id;
    UPDATE sales
       SET status = 'open', completed_at = NULL,
           paid_total = paid_total - v_pay.amount, updated_by = p_user_id
     WHERE id = v_sale.id;
    UPDATE inventory_items i
       SET status = 'held', updated_by = p_user_id
      FROM sale_items si
     WHERE si.sale_id = v_sale.id AND si.deleted_at IS NULL
       AND si.inventory_item_id = i.id
       AND i.tenant_id = p_tenant_id AND i.status = 'sold';
  ELSE
    UPDATE sales SET paid_total = paid_total - v_pay.amount, updated_by = p_user_id
     WHERE id = v_sale.id;
  END IF;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_payment_void', 'layaway_payments', v_lay.id,
          jsonb_build_object('payment_id', v_pay.id, 'reversal_id', v_id, 'amount', v_pay.amount,
                             'payment_method', v_pay.payment_method, 'reason', v_reason,
                             'payment_group_id', v_pay.payment_group_id,
                             'paid_total', v_lay.paid_total, 'balance_remaining', v_lay.balance_remaining,
                             'reopened', v_reopen, 'stripe_refund_id', v_refund));

  RETURN jsonb_build_object('layaway_id', v_lay.id, 'reversal_id', v_id, 'amount', v_pay.amount,
                            'paid_total', v_lay.paid_total, 'balance', v_lay.balance_remaining,
                            'reopened', v_reopen);
END;
$function$;

REVOKE ALL ON FUNCTION public.layaway_payment_void(uuid, uuid, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_payment_void(uuid, uuid, uuid, text, text, boolean) TO service_role;

NOTIFY pgrst, 'reload schema';
