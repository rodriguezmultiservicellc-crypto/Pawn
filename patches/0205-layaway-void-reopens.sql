-- 0205 — Voiding the payment that PAID OFF a layaway reopens it (Eddy,
-- 2026-12-07: "the customer later changed their mind and I wanted to cancel
-- the payment and open the layaway again and I couldn't").
--
-- layaway_payment_void() used to refuse anything on a layaway no longer
-- active. Now a COMPLETED layaway may have a payment voided too, and the
-- void undoes the completion in the same transaction (the reverse of
-- sale_complete()):
--   layaway   completed → active, completed_at cleared, balance back
--   sale      completed → open, unlocked, completed_at cleared (it was only
--             locked by completion; the lock trigger refuses completed_at
--             while locked, so the lock comes off first)
--   pieces    sold → held (they are the customer's layaway again)
--   market data  the sale's points leave (trigger below), and come back when
--             it is paid off again
-- Refused (the clerk returns the sale instead): a consigned piece already
-- accrued to its consignor (layaway_reopen_consignment), a firearm
-- (layaway_reopen_firearm — the gun log decides), loyalty points already
-- earned on the sale (layaway_reopen_loyalty). A cancelled layaway is still
-- refused (layaway_not_active).

-- ── 1. Market data leaves when a sale leaves 'completed' for 'open' ────────
CREATE OR REPLACE FUNCTION public.market_data_sale_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v RECORD;
BEGIN
  -- Imported (Lightspeed) history: no item facts, never a data point.
  IF NEW.legacy_ref IS NOT NULL THEN RETURN NEW; END IF;

  -- Undone: voided, every item came back, or a paid-off layaway reopened
  -- (patches/0205).
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status
     AND (NEW.status IN ('voided', 'fully_returned')
          OR (OLD.status = 'completed' AND NEW.status = 'open')) THEN
    DELETE FROM public.market_data_points
     WHERE source_table = 'sales'
       AND source_row_id IN (SELECT id FROM public.sale_items WHERE sale_id = NEW.id);
    RETURN NEW;
  END IF;

  IF NEW.status <> 'completed' OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.sale_kind NOT IN ('retail', 'layaway') THEN RETURN NEW; END IF;

  FOR v IN
    SELECT si.id,
           CASE WHEN si.quantity IS NULL OR si.quantity <= 0 THEN si.unit_price
                ELSE ROUND(COALESCE(si.line_total, si.unit_price * si.quantity) / si.quantity, 4)
           END AS amount,
           si.description AS line_description,
           ii.description AS inv_description,
           ii.category, ii.metal, ii.karat, ii.weight_grams, ii.list_price
      FROM public.sale_items si
      LEFT JOIN public.inventory_items ii ON ii.id = si.inventory_item_id
     WHERE si.sale_id = NEW.id AND si.deleted_at IS NULL
  LOOP
    PERFORM public.write_market_data_point(
      NEW.tenant_id, 'sales', v.id, 'sale', v.amount,
      COALESCE(NEW.completed_at, NEW.created_at)::date,
      v.category, COALESCE(v.inv_description, v.line_description),
      v.metal, v.karat, v.weight_grams, v.list_price);
  END LOOP;
  RETURN NEW;
END;
$function$;

-- ── 2. layaway_payment_void: a completed layaway reopens ───────────────────
CREATE OR REPLACE FUNCTION public.layaway_payment_void(p_tenant_id uuid, p_payment_id uuid, p_user_id uuid, p_reason text)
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
                             'reopened', v_reopen));

  RETURN jsonb_build_object('layaway_id', v_lay.id, 'reversal_id', v_id, 'amount', v_pay.amount,
                            'paid_total', v_lay.paid_total, 'balance', v_lay.balance_remaining,
                            'reopened', v_reopen);
END;
$function$;

REVOKE ALL ON FUNCTION public.layaway_payment_void(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_payment_void(uuid, uuid, uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
