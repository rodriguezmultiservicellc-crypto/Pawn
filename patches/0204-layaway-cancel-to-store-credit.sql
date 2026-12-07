-- 0204 — Cancel a layaway and put what the customer paid, less a fee, on
-- their STORE CREDIT (Eddy, 2026-12-07: a customer defaulted on a layaway;
-- "cancel and put the money that customer gave in their customer account").
--
-- layaway_cancel_to_credit(), one transaction:
--   paid   = what the layaway has been paid
--   fee    = what the shop keeps (0 … paid; the screen pre-fills the
--            layaway's cancellation_fee_pct, the clerk may change it)
--   credit = paid − fee, ALL of it on the customer's store credit — no cash
--            leaves the drawer
-- The layaway gets a NEGATIVE 'store_credit' layaway_payments row (−credit)
-- — not a drawer tender, so the register close never counts it (rule 24) —
-- and the ledger gets an 'issue_layaway' store_credit_events row (+credit,
-- source 'layaway' / the layaway id): the balance moves by the ledger
-- trigger, never written directly (rule 19). The layaway is cancelled and its
-- sale voided + locked exactly like a plain cancellation (voided_at left
-- empty, as the cash cancel does); pieces go back in stock when asked.
--
-- Refused: store credit off (store_credit_disabled), no customer
-- (store_credit_no_customer), not active (layaway_not_active), fee outside
-- 0 … paid (move_bad_fee). A negative 'store_credit' layaway row is written
-- ONLY here (guard, flag app.layaway_to_credit).

-- ── 1. The ledger learns the new kind ───────────────────────────────────────
ALTER TABLE public.store_credit_events DROP CONSTRAINT IF EXISTS store_credit_events_kind_check;
ALTER TABLE public.store_credit_events ADD CONSTRAINT store_credit_events_kind_check
  CHECK (kind = ANY (ARRAY['issue_return','issue_buy','issue_manual','redeem_pos',
                           'redeem_undo','clawback','adjust_manual',
                           'merge_in','merge_out','issue_layaway']));

ALTER TABLE public.store_credit_events DROP CONSTRAINT IF EXISTS store_credit_events_sign_matches_kind;
ALTER TABLE public.store_credit_events ADD CONSTRAINT store_credit_events_sign_matches_kind
  CHECK (
    (kind = ANY (ARRAY['issue_return','issue_buy','issue_manual','redeem_undo','merge_in','issue_layaway']) AND amount_delta > 0)
    OR (kind = ANY (ARRAY['redeem_pos','clawback','merge_out']) AND amount_delta < 0)
    OR (kind = 'adjust_manual' AND amount_delta <> 0)
  );

-- One credit per cancelled layaway, ever.
DROP INDEX IF EXISTS public.store_credit_events_idempotency;
CREATE UNIQUE INDEX store_credit_events_idempotency
  ON public.store_credit_events (customer_id, source_kind, source_id, kind)
  WHERE source_kind IS NOT NULL
    AND source_id IS NOT NULL
    AND kind IN ('issue_return', 'issue_buy', 'clawback', 'redeem_undo', 'issue_layaway');

-- ── 2. Guard: a 'store_credit' layaway row only from the function ──────────
CREATE OR REPLACE FUNCTION public.layaway_store_credit_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.payment_method = 'store_credit'
     AND COALESCE(current_setting('app.layaway_to_credit', true), '') <> 'on' THEN
    RAISE EXCEPTION 'layaway_store_credit_only_by_cancel' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_layaway_payments_store_credit_guard ON public.layaway_payments;
CREATE TRIGGER trg_layaway_payments_store_credit_guard
BEFORE INSERT ON public.layaway_payments
FOR EACH ROW EXECUTE FUNCTION public.layaway_store_credit_guard();

-- ── 3. layaway_cancel_to_credit ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_cancel_to_credit(
  p_tenant_id  UUID,
  p_user_id    UUID,
  p_layaway_id UUID,
  p_fee        NUMERIC,
  p_reason     TEXT,
  p_restock    BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lay     layaways%ROWTYPE;
  v_paid    NUMERIC(18,4);
  v_fee     NUMERIC(18,4) := ROUND(COALESCE(p_fee, 0), 2);
  v_credit  NUMERIC(18,4);
  v_no      TEXT;
  v_pay_id  UUID;
  v_ev_id   UUID;
  v_balance NUMERIC(18,4);
BEGIN
  SELECT * INTO v_lay FROM layaways
   WHERE id = p_layaway_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF v_lay.id IS NULL THEN
    RAISE EXCEPTION 'layaway_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_lay.status <> 'active' THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;
  IF v_lay.customer_id IS NULL THEN
    RAISE EXCEPTION 'store_credit_no_customer' USING ERRCODE = 'P0001';
  END IF;
  IF NOT COALESCE((SELECT store_credit_enabled FROM settings WHERE tenant_id = p_tenant_id), FALSE) THEN
    RAISE EXCEPTION 'store_credit_disabled' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM sales WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id FOR UPDATE;
  PERFORM 1 FROM customers WHERE id = v_lay.customer_id AND tenant_id = p_tenant_id FOR UPDATE;

  v_paid := ROUND(v_lay.paid_total, 2);
  IF v_fee < 0 OR v_fee > v_paid THEN
    RAISE EXCEPTION 'move_bad_fee' USING ERRCODE = 'P0001';
  END IF;
  v_credit := v_paid - v_fee;

  SELECT COALESCE(NULLIF(v_lay.layaway_number, ''), s.sale_number, '') INTO v_no
    FROM sales s WHERE s.id = v_lay.sale_id;

  IF v_credit > 0 THEN
    PERFORM set_config('app.layaway_to_credit', 'on', true);
    INSERT INTO layaway_payments (
      layaway_id, tenant_id, amount, payment_method, card_present_status, notes, performed_by
    ) VALUES (
      v_lay.id, p_tenant_id, -v_credit, 'store_credit', 'not_used',
      'cancellation_to_store_credit (fee withheld: ' || to_char(v_fee, 'FM999999990.00') || ')', p_user_id
    )
    RETURNING id INTO v_pay_id;
    PERFORM set_config('app.layaway_to_credit', 'off', true);

    INSERT INTO store_credit_events (
      tenant_id, customer_id, kind, amount_delta, source_kind, source_id, reason, performed_by
    ) VALUES (
      p_tenant_id, v_lay.customer_id, 'issue_layaway', v_credit, 'layaway', v_lay.id,
      'Layaway ' || v_no || ' cancelled', p_user_id
    )
    RETURNING id INTO v_ev_id;
  END IF;

  UPDATE layaways
     SET status = 'cancelled', cancelled_at = NOW(), updated_by = p_user_id
   WHERE id = v_lay.id;
  UPDATE sales
     SET status = 'voided', is_locked = TRUE, updated_by = p_user_id
   WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id;

  IF COALESCE(p_restock, FALSE) THEN
    UPDATE inventory_items i
       SET status = 'available', updated_by = p_user_id
      FROM sale_items si
     WHERE si.sale_id = v_lay.sale_id AND si.deleted_at IS NULL
       AND i.id = si.inventory_item_id AND i.tenant_id = p_tenant_id
       AND i.status IN ('held', 'sold');
  END IF;

  SELECT store_credit_balance INTO v_balance FROM customers WHERE id = v_lay.customer_id;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_cancel', 'layaways', v_lay.id,
          jsonb_build_object('reason', btrim(COALESCE(p_reason, '')), 'restock_items', COALESCE(p_restock, FALSE),
                             'customer_id', v_lay.customer_id,
                             'paid_total', v_paid, 'fee', v_fee, 'refund', 0,
                             'to_store_credit', v_credit, 'store_credit_event_id', v_ev_id,
                             'layaway_payment_id', v_pay_id, 'store_credit_balance_after', v_balance));

  RETURN jsonb_build_object('paid', v_paid, 'fee', v_fee, 'credit', v_credit,
                            'customer_id', v_lay.customer_id, 'balance', v_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.layaway_cancel_to_credit(UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_cancel_to_credit(UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.layaway_store_credit_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
