-- ───────────────────────────────────────────────────────────────────────────
-- 0238 — Cancel a layaway with a CASH refund in ONE transaction
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0237. No table, no RLS policy
-- touched.
--
-- Found by the guide review (2026-12-14): the plain cancel was four separate
-- writes from the app (layaway cancelled → pieces back → refund row → sale
-- voided) with no error checks. A failure part way left a cancelled layaway
-- with no refund recorded, or a sale still open. The two other ways to cancel
-- (to store credit, 0204; move to another layaway, 0193) were already one
-- function each. This is the third: layaway_cancel_refund().
--
-- Same rules as the app code it replaces:
--   refund = paid − fee, fee 0 … paid (the action decides who may change the
--   fee from the layaway's terms: 'pos.layaway_cancel_fee');
--   the refund is a NEGATIVE cash layaway_payments row — the drawer counts it
--   as cash out on that day (rule 24);
--   layaway cancelled, sale voided + locked, voided_at left empty;
--   pieces back to 'available' when asked.
--
-- Rollback: DROP FUNCTION IF EXISTS public.layaway_cancel_refund(UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN);
-- ───────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.layaway_cancel_refund(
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
  v_refund  NUMERIC(18,4);
  v_pay_id  UUID;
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

  PERFORM 1 FROM sales WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id FOR UPDATE;

  v_paid := ROUND(v_lay.paid_total, 2);
  IF v_fee < 0 OR v_fee > v_paid THEN
    RAISE EXCEPTION 'move_bad_fee' USING ERRCODE = 'P0001';
  END IF;
  v_refund := v_paid - v_fee;

  IF v_refund > 0 THEN
    INSERT INTO layaway_payments (
      layaway_id, tenant_id, amount, payment_method, card_present_status, notes, performed_by
    ) VALUES (
      v_lay.id, p_tenant_id, -v_refund, 'cash', 'not_used',
      'cancellation_refund (fee withheld: ' || to_char(v_fee, 'FM999999990.00') || ')', p_user_id
    )
    RETURNING id INTO v_pay_id;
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

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_cancel', 'layaways', v_lay.id,
          jsonb_build_object('reason', btrim(COALESCE(p_reason, '')), 'restock_items', COALESCE(p_restock, FALSE),
                             'paid_total', v_paid, 'fee', v_fee, 'refund', v_refund,
                             'layaway_payment_id', v_pay_id));

  RETURN jsonb_build_object('paid', v_paid, 'fee', v_fee, 'refund', v_refund);
END;
$$;

REVOKE ALL ON FUNCTION public.layaway_cancel_refund(UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_cancel_refund(UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) TO service_role;

NOTIFY pgrst, 'reload schema';
