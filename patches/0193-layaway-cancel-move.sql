-- 0193 — Cancel a layaway and MOVE its payments to another layaway of the
-- same customer, keeping a cancellation fee (Eddy, 2026-12-03).
--
-- layaway_cancel_move(), one transaction:
--   paid   = what the cancelled layaway (FROM) has been paid
--   fee    = what the shop keeps (0 … paid; the screen pre-fills the
--            layaway's cancellation_fee_pct, the clerk may change it)
--   moved  = paid − fee, up to what the other layaway (TO) still owes
--   refund = whatever is left after that, handed back in CASH exactly as a
--            plain cancellation does (a negative cash layaway_payments row —
--            the drawer counts it, rule 24)
-- FROM gets a NEGATIVE 'layaway_credit' row (−moved) pointing at TO; TO gets
-- the moved money through layaway_add_payment() (rule 46 — the ONE way to
-- book a layaway payment: sale_payments, totals, completion when paid off)
-- as a 'layaway_credit' payment pointing back at FROM. 'layaway_credit' is
-- no drawer tender: no cash moved. FROM is cancelled and its sale voided and
-- locked, like a plain cancellation; its pieces go back in stock when asked.
--
-- A moved payment is never voided like a counter payment (rule 47): undoing
-- a move is not "the customer took their money back". The guard trigger
-- refuses a reversal of one, and any 'layaway_credit' row written outside
-- layaway_cancel_move() (flag app.layaway_move).

-- ── 1. Which layaway the money moved to / from ───────────────────────────────
ALTER TABLE public.layaway_payments
  ADD COLUMN IF NOT EXISTS moved_layaway_id UUID REFERENCES public.layaways(id);

-- ── 2. Guard ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_credit_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.payment_method <> 'layaway_credit' THEN
    RETURN NEW;
  END IF;
  -- (nested: sale_payments has no reverses_payment_id, and plpgsql does not
  -- short-circuit a field of NEW)
  IF TG_TABLE_NAME = 'layaway_payments' THEN
    IF NEW.reverses_payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'payment_moved_not_voidable' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF COALESCE(current_setting('app.layaway_move', true), '') <> 'on' THEN
    RAISE EXCEPTION 'layaway_credit_only_by_move' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_layaway_payments_credit_guard ON public.layaway_payments;
CREATE TRIGGER trg_layaway_payments_credit_guard
BEFORE INSERT ON public.layaway_payments
FOR EACH ROW EXECUTE FUNCTION public.layaway_credit_guard();

DROP TRIGGER IF EXISTS trg_sale_payments_credit_guard ON public.sale_payments;
CREATE TRIGGER trg_sale_payments_credit_guard
BEFORE INSERT ON public.sale_payments
FOR EACH ROW EXECUTE FUNCTION public.layaway_credit_guard();

-- ── 3. layaway_cancel_move ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_cancel_move(
  p_tenant_id UUID,
  p_user_id   UUID,
  p_from_id   UUID,
  p_to_id     UUID,
  p_fee       NUMERIC,
  p_reason    TEXT,
  p_restock   BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from    layaways%ROWTYPE;
  v_to      layaways%ROWTYPE;
  v_paid    NUMERIC(18,4);
  v_fee     NUMERIC(18,4) := ROUND(COALESCE(p_fee, 0), 2);
  v_owed    NUMERIC(18,4);
  v_moved   NUMERIC(18,4);
  v_refund  NUMERIC(18,4);
  v_out_id  UUID;
  v_in_id   UUID;
  v_done    BOOLEAN := FALSE;
  v_from_no TEXT;
  v_to_no   TEXT;
  r         RECORD;
BEGIN
  IF p_from_id = p_to_id THEN
    RAISE EXCEPTION 'move_same_layaway' USING ERRCODE = 'P0001';
  END IF;

  -- Lock both, always in the same order (no deadlock with a second move).
  FOR r IN SELECT id FROM layaways
            WHERE id IN (p_from_id, p_to_id) AND tenant_id = p_tenant_id AND deleted_at IS NULL
            ORDER BY id FOR UPDATE
  LOOP NULL; END LOOP;

  SELECT * INTO v_from FROM layaways WHERE id = p_from_id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  SELECT * INTO v_to   FROM layaways WHERE id = p_to_id   AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN
    RAISE EXCEPTION 'layaway_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_from.status <> 'active' OR v_to.status <> 'active' THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;
  IF v_from.customer_id IS NULL OR v_from.customer_id IS DISTINCT FROM v_to.customer_id THEN
    RAISE EXCEPTION 'move_other_customer' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM sales WHERE id IN (v_from.sale_id, v_to.sale_id) AND tenant_id = p_tenant_id ORDER BY id FOR UPDATE;

  v_paid := ROUND(v_from.paid_total, 2);
  IF v_fee < 0 OR v_fee > v_paid THEN
    RAISE EXCEPTION 'move_bad_fee' USING ERRCODE = 'P0001';
  END IF;
  v_owed   := GREATEST(0, ROUND(v_to.total_due, 2) - v_to.paid_total);
  v_moved  := LEAST(v_paid - v_fee, v_owed);
  v_refund := v_paid - v_fee - v_moved;

  SELECT COALESCE(sale_number, '') INTO v_from_no FROM sales WHERE id = v_from.sale_id;
  SELECT COALESCE(sale_number, '') INTO v_to_no   FROM sales WHERE id = v_to.sale_id;
  v_from_no := COALESCE(NULLIF(v_from.layaway_number, ''), v_from_no);
  v_to_no   := COALESCE(NULLIF(v_to.layaway_number, ''), v_to_no);

  IF v_moved > 0 THEN
    PERFORM set_config('app.layaway_move', 'on', true);

    INSERT INTO layaway_payments (
      layaway_id, tenant_id, amount, payment_method, card_present_status,
      notes, performed_by, moved_layaway_id
    ) VALUES (
      v_from.id, p_tenant_id, -v_moved, 'layaway_credit', 'not_used',
      'moved_to ' || v_to_no, p_user_id, v_to.id
    )
    RETURNING id INTO v_out_id;

    SELECT o_payment_id, o_completed INTO v_in_id, v_done
      FROM layaway_add_payment(p_tenant_id, v_to.id, p_user_id, v_moved, 'layaway_credit',
                               'not_used', NULL, NULL, 'moved_from ' || v_from_no);
    UPDATE layaway_payments SET moved_layaway_id = v_from.id WHERE id = v_in_id;

    PERFORM set_config('app.layaway_move', 'off', true);
  END IF;

  IF v_refund > 0 THEN
    INSERT INTO layaway_payments (
      layaway_id, tenant_id, amount, payment_method, card_present_status, notes, performed_by
    ) VALUES (
      v_from.id, p_tenant_id, -v_refund, 'cash', 'not_used',
      'cancellation_refund (fee withheld: ' || to_char(v_fee, 'FM999999990.00') || ')', p_user_id
    );
  END IF;

  UPDATE layaways
     SET status = 'cancelled', cancelled_at = NOW(), updated_by = p_user_id
   WHERE id = v_from.id;
  UPDATE sales
     SET status = 'voided', is_locked = TRUE, updated_by = p_user_id
   WHERE id = v_from.sale_id AND tenant_id = p_tenant_id;

  IF COALESCE(p_restock, FALSE) THEN
    UPDATE inventory_items i
       SET status = 'available', updated_by = p_user_id
      FROM sale_items si
     WHERE si.sale_id = v_from.sale_id AND si.deleted_at IS NULL
       AND i.id = si.inventory_item_id AND i.tenant_id = p_tenant_id
       AND i.status IN ('held', 'sold');
  END IF;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_cancel', 'layaways', v_from.id,
          jsonb_build_object('reason', btrim(COALESCE(p_reason, '')), 'restock_items', COALESCE(p_restock, FALSE),
                             'paid_total', v_paid, 'fee', v_fee, 'moved', v_moved, 'refund', v_refund,
                             'moved_to_layaway_id', v_to.id, 'moved_out_payment_id', v_out_id,
                             'moved_in_payment_id', v_in_id, 'to_completed', v_done));

  RETURN jsonb_build_object('paid', v_paid, 'fee', v_fee, 'moved', v_moved, 'refund', v_refund,
                            'to_layaway_id', v_to.id, 'to_completed', v_done);
END;
$$;

REVOKE ALL ON FUNCTION public.layaway_cancel_move(UUID, UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_cancel_move(UUID, UUID, UUID, UUID, NUMERIC, TEXT, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.layaway_credit_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
