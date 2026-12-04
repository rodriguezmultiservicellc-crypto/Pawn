-- 0198 — Live sale → layaway with a down payment of several tenders, a
-- payment type or the card machine's slip (Eddy, 2026-12-04: "add split to
-- ... live sale too"). Builds on 0196-0197.
--
-- live_order_to_layaway_tenders = live_order_to_layaway (0170) with the down
-- payment as tenders: the same checks and hold release, then
-- layaway_create_tenders instead of layaway_create — one transaction, so a
-- refused tender puts the hold back as it was. live_order_to_layaway is not
-- changed (a plain single-method down payment keeps using it).

CREATE OR REPLACE FUNCTION public.live_order_to_layaway_tenders(
  p_tenant_id           UUID,
  p_user_id             UUID,
  p_register_session_id UUID,
  p_order_id            UUID,
  p_customer_id         UUID,
  p_schedule_kind       TEXT,
  p_first_payment_due   DATE,
  p_final_due_date      DATE,
  p_cancellation_fee    NUMERIC,
  p_down_lines          JSONB
)
RETURNS TABLE (o_sale_id UUID, o_layaway_id UUID, o_layaway_number TEXT, o_total NUMERIC, o_completed BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_o     online_orders%ROWTYPE;
  v_ids   UUID[];
  v_items JSONB;
  v_l     RECORD;
BEGIN
  SELECT * INTO v_o FROM online_orders
   WHERE id = p_order_id AND tenant_id = p_tenant_id AND source = 'live' FOR UPDATE;
  IF NOT FOUND OR v_o.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'order_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_o.stripe_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'checkout_in_progress' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(inventory_item_id ORDER BY inventory_item_id) INTO v_ids
    FROM online_order_items WHERE order_id = p_order_id;
  PERFORM 1 FROM inventory_items WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
  IF (SELECT COUNT(*) FROM inventory_items
       WHERE id = ANY (v_ids) AND tenant_id = p_tenant_id AND deleted_at IS NULL
         AND status = 'available' AND reserved_order_id = p_order_id)
     <> COALESCE(array_length(v_ids, 1), -1) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM inventory_items WHERE id = ANY (v_ids) AND NOT layaway_allowed) THEN
    RAISE EXCEPTION 'layaway_not_allowed' USING ERRCODE = 'P0001';
  END IF;

  -- The lines at the prices the pieces were HELD at, in the order's order.
  SELECT jsonb_agg(jsonb_build_object(
           'inventory_item_id', oi.inventory_item_id,
           'description', oi.description,
           'quantity', 1,
           'unit_price', oi.unit_price,
           'line_discount', 0) ORDER BY oi.position)
    INTO v_items
    FROM online_order_items oi WHERE oi.order_id = p_order_id;

  -- Release the hold, then open the layaway — one transaction, so a refusal
  -- below puts everything back as it was.
  UPDATE online_orders SET status = 'cancelled', released_at = NOW() WHERE id = p_order_id;
  UPDATE inventory_items SET reserved_order_id = NULL WHERE reserved_order_id = p_order_id;

  SELECT * INTO v_l FROM layaway_create_tenders(
    p_tenant_id, p_user_id, p_register_session_id, p_customer_id, 0, 0,
    'Live sale ' || v_o.order_number || ' (@' || v_o.live_handle || ')',
    v_items, p_schedule_kind,
    p_first_payment_due, p_final_due_date, p_cancellation_fee, 'shop', NULL, NULL, p_down_lines);

  UPDATE online_orders SET layaway_id = v_l.o_layaway_id, customer_id = p_customer_id WHERE id = p_order_id;

  RETURN QUERY SELECT v_l.o_sale_id, v_l.o_layaway_id, v_l.o_layaway_number, v_l.o_total, v_l.o_completed;
END;
$$;

REVOKE ALL ON FUNCTION public.live_order_to_layaway_tenders(UUID, UUID, UUID, UUID, UUID, TEXT, DATE, DATE, NUMERIC, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_order_to_layaway_tenders(UUID, UUID, UUID, UUID, UUID, TEXT, DATE, DATE, NUMERIC, JSONB) TO service_role;
