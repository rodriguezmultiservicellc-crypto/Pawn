-- ───────────────────────────────────────────────────────────────────────────
-- 0170 — Live sale: the winner pays by Zelle, or the hold becomes a layaway
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0169.
--
-- Eddy, 2026-12-01: "I always want to send the winner a message how to pay
-- with Zelle or put the item in layaway — some items can be put on layaway."
-- Decisions (Eddy): a per-item "Layaway OK" switch; the Live sale screen
-- records the Zelle payment and turns a hold into a layaway.
--
--   1. settings.zelle_recipient / zelle_name — the shop's Zelle (email or
--      phone, and the name Zelle shows). Blank = no Zelle offered.
--   2. inventory_items.layaway_allowed (default FALSE).
--   3. online_orders.payment_choice ('zelle' | NULL) and layaway_id (the
--      layaway a hold was turned into).
--   4. online_order_settle() — what happens once an online order is PAID,
--      taken out of online_order_paid() unchanged so card (webhook) and Zelle
--      (clerk) write the sale the same way: customer match / create, sale +
--      lines + shipping line, pieces sold, the tender, sale_complete, order
--      paid. One writer, two tenders.
--      online_order_paid(): same signature, same checks, same results; its
--      tail is now PERFORM online_order_settle(…, 'card', …). Its live
--      prosrc was compared to patches/0152 on 2026-12-01: equal.
--   5. live_order_choose_zelle()  buyer: the pay page's "Zelle" — same as
--      live_order_checkout (contact, pickup / shipping, priced with tax) and
--      marks the order payment_choice = 'zelle'. No Stripe session.
--   6. live_order_zelle_received() clerk: the Zelle money arrived → the sale,
--      tender 'transfer' (Zelle is a bank transfer; the note says Zelle and
--      the reference). Not drawer cash (rule 24: only cash counts there).
--   7. live_order_to_layaway()     clerk: every piece layaway_allowed, no card
--      payment open → the hold is released and the SAME transaction opens
--      the layaway through layaway_create() (held prices, shop tax), so the
--      piece never sits in stock in between.
--
-- RLS: no policy added or changed. New columns are covered by the existing
-- policies of their tables; the new functions are service_role only (the app
-- checks the role first).
--
-- Rollback
--   re-apply online_order_paid from patches/0152;
--   DROP FUNCTION live_order_to_layaway(...), live_order_zelle_received(...),
--     live_order_choose_zelle(...), online_order_settle(...);
--   the columns may stay.
-- ───────────────────────────────────────────────────────────────────────────

-- ── 1-3. Columns ──────────────────────────────────────────────────────────
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS zelle_recipient TEXT
    CHECK (zelle_recipient IS NULL OR length(btrim(zelle_recipient)) BETWEEN 3 AND 120),
  ADD COLUMN IF NOT EXISTS zelle_name TEXT
    CHECK (zelle_name IS NULL OR length(btrim(zelle_name)) BETWEEN 1 AND 80);
COMMENT ON COLUMN settings.zelle_recipient IS
  'The shop''s Zelle: the email or US phone buyers send to (patches/0170). NULL = Zelle not offered.';
COMMENT ON COLUMN settings.zelle_name IS
  'The name Zelle shows for zelle_recipient, so the buyer knows it is the shop.';

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS layaway_allowed BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN inventory_items.layaway_allowed IS
  'The shop allows this piece on layaway from a live sale (patches/0170, Eddy: "some items can be put on layaway").';

ALTER TABLE online_orders
  ADD COLUMN IF NOT EXISTS payment_choice TEXT CHECK (payment_choice IS NULL OR payment_choice = 'zelle'),
  ADD COLUMN IF NOT EXISTS layaway_id UUID REFERENCES layaways(id);
COMMENT ON COLUMN online_orders.payment_choice IS
  'zelle = the buyer chose Zelle on the live pay page and the shop waits for the transfer (patches/0170).';
COMMENT ON COLUMN online_orders.layaway_id IS
  'The layaway this live hold was turned into (live_order_to_layaway, patches/0170).';

-- ── 4. online_order_settle — the paid order becomes a sale ────────────────
-- The caller has locked the order and checked it may be paid, and that its
-- pieces are still this order's (or, card only, not taken since). Body = the
-- tail of online_order_paid (0152) with the tender as parameters.
CREATE OR REPLACE FUNCTION online_order_settle(
  p_tenant_id    UUID,
  p_order_id     UUID,
  p_method       payment_method,
  p_pi           TEXT,
  p_extra_note   TEXT,
  p_user_id      UUID
)
RETURNS TABLE (o_sale_id UUID, o_customer_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_o        online_orders%ROWTYPE;
  v_ids      UUID[];
  v_customer UUID;
  v_first    TEXT;
  v_last     TEXT;
  v_phone    TEXT;
  v_sale     UUID;
  v_note     TEXT;
BEGIN
  SELECT * INTO v_o FROM online_orders WHERE id = p_order_id AND tenant_id = p_tenant_id;

  v_note := CASE WHEN v_o.source = 'live'
                 THEN 'Live sale ' || v_o.order_number || ' (@' || v_o.live_handle || ')'
                 ELSE 'Online order ' || v_o.order_number END;

  SELECT array_agg(inventory_item_id ORDER BY inventory_item_id) INTO v_ids
    FROM online_order_items WHERE order_id = p_order_id;

  -- Guest checkout: match an existing customer by email, then phone;
  -- otherwise create one in this shop.
  v_phone := NULLIF(regexp_replace(COALESCE(v_o.contact_phone, ''), '\D', '', 'g'), '');
  SELECT c.id INTO v_customer FROM customers c
   WHERE c.tenant_id = p_tenant_id AND c.deleted_at IS NULL AND lower(c.email) = v_o.contact_email
   ORDER BY c.created_at LIMIT 1;
  IF v_customer IS NULL AND v_phone IS NOT NULL THEN
    SELECT c.id INTO v_customer FROM customers c
     WHERE c.tenant_id = p_tenant_id AND c.deleted_at IS NULL
       AND regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g') = v_phone
     ORDER BY c.created_at LIMIT 1;
  END IF;
  IF v_customer IS NULL THEN
    v_first := split_part(btrim(v_o.contact_name), ' ', 1);
    v_last  := NULLIF(btrim(substr(btrim(v_o.contact_name), length(v_first) + 1)), '');
    INSERT INTO customers (tenant_id, first_name, last_name, email, phone, language, comm_preference)
    VALUES (p_tenant_id, v_first, COALESCE(v_last, '-'), v_o.contact_email, v_o.contact_phone,
            v_o.language, 'email')
    RETURNING id INTO v_customer;
  END IF;

  INSERT INTO sales (
    tenant_id, register_session_id, sale_kind, status, channel, customer_id,
    subtotal, tax_amount, tax_rate, discount_amount, total, paid_total, returned_total,
    notes, is_locked,
    tax_breakdown, tax_exempt, tax_exempt_reason
  ) VALUES (
    p_tenant_id, NULL, 'retail', 'open', 'online', v_customer,
    v_o.subtotal + v_o.shipping_amount, v_o.tax_amount, v_o.tax_rate, 0, v_o.total, 0, 0,
    v_note, FALSE,
    v_o.tax_breakdown, v_o.tax_exempt_reason IS NOT NULL, v_o.tax_exempt_reason
  )
  RETURNING id INTO v_sale;

  -- The consignment floor trigger checks each line here.
  INSERT INTO sale_items (sale_id, tenant_id, inventory_item_id, description, quantity,
                          unit_price, line_discount, line_total, position, returned_qty, tax_amount)
  SELECT v_sale, p_tenant_id, oi.inventory_item_id, oi.description, 1,
         oi.unit_price, 0, oi.unit_price, oi.position, 0, oi.tax_amount
    FROM online_order_items oi WHERE oi.order_id = p_order_id;
  IF v_o.shipping_amount > 0 THEN
    INSERT INTO sale_items (sale_id, tenant_id, inventory_item_id, description, quantity,
                            unit_price, line_discount, line_total, position, returned_qty, tax_amount)
    VALUES (v_sale, p_tenant_id, NULL, 'Shipping', 1, v_o.shipping_amount, 0, v_o.shipping_amount, 1000, 0,
            CASE WHEN v_o.tax_breakdown IS NOT NULL THEN 0 END);
  END IF;

  UPDATE inventory_items SET status = 'sold', reserved_order_id = NULL
   WHERE id = ANY (v_ids);

  INSERT INTO sale_payments (sale_id, tenant_id, amount, payment_method, card_present_status,
                             stripe_payment_intent_id, notes, performed_by)
  VALUES (v_sale, p_tenant_id, v_o.total, p_method,
          CASE WHEN p_method = 'card' THEN 'succeeded'::card_present_status
               ELSE 'not_used'::card_present_status END,
          p_pi,
          v_note || COALESCE(' · ' || NULLIF(btrim(COALESCE(p_extra_note, '')), ''), ''),
          p_user_id);
  UPDATE sales SET paid_total = v_o.total WHERE id = v_sale;

  -- Completion: consignment accrual + market data triggers, same as the counter.
  PERFORM sale_complete(p_tenant_id, v_sale, NULL);

  UPDATE online_orders
     SET status = 'paid', paid_at = NOW(), sale_id = v_sale, customer_id = v_customer,
         stripe_payment_intent_id = COALESCE(p_pi, stripe_payment_intent_id), released_at = NULL
   WHERE id = p_order_id;

  RETURN QUERY SELECT v_sale, v_customer;
END;
$$;

-- ── online_order_paid (same signature; grants kept) ────────────────────────
CREATE OR REPLACE FUNCTION public.online_order_paid(p_tenant_id uuid, p_order_id uuid, p_session_id text, p_pi text, p_amount_cents bigint)
 RETURNS TABLE(o_reason text, o_sale_id uuid, o_customer_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_o        online_orders%ROWTYPE;
  v_ids      UUID[];
  v_n        INTEGER;
  v_customer UUID;
  v_sale     UUID;
BEGIN
  SELECT * INTO v_o FROM online_orders
   WHERE id = p_order_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_o.stripe_session_id IS DISTINCT FROM p_session_id THEN
    RAISE EXCEPTION 'session_mismatch' USING ERRCODE = 'P0001';
  END IF;
  IF v_o.status NOT IN ('pending_payment', 'expired', 'cancelled') THEN
    RETURN QUERY SELECT 'duplicate'::text, v_o.sale_id, v_o.customer_id;
    RETURN;
  END IF;
  IF p_amount_cents <> ROUND(v_o.total * 100)::bigint THEN
    UPDATE online_orders SET status = 'needs_refund', refund_reason = 'amount_mismatch',
           stripe_payment_intent_id = p_pi
     WHERE id = p_order_id;
    UPDATE inventory_items SET reserved_order_id = NULL WHERE reserved_order_id = p_order_id;
    RETURN QUERY SELECT 'amount_mismatch'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  SELECT array_agg(inventory_item_id ORDER BY inventory_item_id) INTO v_ids
    FROM online_order_items WHERE order_id = p_order_id;
  v_n := array_length(v_ids, 1);

  -- The pieces must still be ours to sell: available and reserved for this
  -- order — or, if the reservation lapsed, not taken by anyone else since.
  PERFORM 1 FROM inventory_items WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
  IF (SELECT COUNT(*) FROM inventory_items
       WHERE id = ANY (v_ids) AND tenant_id = p_tenant_id AND deleted_at IS NULL
         AND status = 'available'
         AND (reserved_order_id = p_order_id OR reserved_order_id IS NULL)) <> v_n THEN
    UPDATE online_orders SET status = 'needs_refund', refund_reason = 'items_gone',
           stripe_payment_intent_id = p_pi, paid_at = NOW()
     WHERE id = p_order_id;
    UPDATE inventory_items SET reserved_order_id = NULL WHERE reserved_order_id = p_order_id;
    RETURN QUERY SELECT 'needs_refund'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- 0170: the sale is written by online_order_settle (same steps as 0152).
  SELECT s.o_sale_id, s.o_customer_id INTO v_sale, v_customer
    FROM online_order_settle(p_tenant_id, p_order_id, 'card', p_pi, NULL, NULL) s;

  RETURN QUERY SELECT 'applied'::text, v_sale, v_customer;
END;
$function$;

-- ── 5. live_order_choose_zelle — the buyer's "Zelle" ──────────────────────
-- Same arguments and refusals as live_order_checkout, plus zelle_off.
CREATE OR REPLACE FUNCTION live_order_choose_zelle(
  p_tenant_id   UUID,
  p_token       TEXT,
  p_name        TEXT,
  p_email       TEXT,
  p_phone       TEXT,
  p_language    TEXT,
  p_fulfillment TEXT,
  p_ship_line1  TEXT DEFAULT NULL,
  p_ship_line2  TEXT DEFAULT NULL,
  p_ship_city   TEXT DEFAULT NULL,
  p_ship_state  TEXT DEFAULT NULL,
  p_ship_postal TEXT DEFAULT NULL
)
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_total NUMERIC)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_q RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM settings WHERE tenant_id = p_tenant_id AND zelle_recipient IS NOT NULL) THEN
    RAISE EXCEPTION 'zelle_off' USING ERRCODE = 'P0001';
  END IF;
  -- Contact, pickup / shipping, re-check of the pieces and the price with
  -- tax: exactly what Pay by card does (live_order_checkout).
  SELECT * INTO v_q FROM live_order_checkout(
    p_tenant_id, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
    p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);
  UPDATE online_orders SET payment_choice = 'zelle' WHERE id = v_q.o_order_id;
  RETURN QUERY SELECT v_q.o_order_id, v_q.o_order_number, v_q.o_total;
END;
$$;

-- ── 6. live_order_zelle_received — the clerk saw the Zelle ────────────────
-- Refusals: order_not_pending, buyer_info_missing (the buyer has not filled
-- the pay page: no total with tax yet), checkout_in_progress (a card payment
-- is open), item_unavailable.
CREATE OR REPLACE FUNCTION live_order_zelle_received(
  p_tenant_id UUID,
  p_user_id   UUID,
  p_order_id  UUID,
  p_reference TEXT
)
RETURNS TABLE (o_sale_id UUID, o_customer_id UUID, o_total NUMERIC)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_o   online_orders%ROWTYPE;
  v_ids UUID[];
  v_s   RECORD;
BEGIN
  SELECT * INTO v_o FROM online_orders
   WHERE id = p_order_id AND tenant_id = p_tenant_id AND source = 'live' FOR UPDATE;
  IF NOT FOUND OR v_o.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'order_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_o.contact_name IS NULL OR v_o.contact_email IS NULL OR v_o.fulfillment IS NULL THEN
    RAISE EXCEPTION 'buyer_info_missing' USING ERRCODE = 'P0001';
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

  SELECT * INTO v_s FROM online_order_settle(
    p_tenant_id, p_order_id, 'transfer', NULL,
    'Zelle' || COALESCE(' ' || NULLIF(btrim(COALESCE(p_reference, '')), ''), ''),
    p_user_id);

  RETURN QUERY SELECT v_s.o_sale_id, v_s.o_customer_id, v_o.total;
END;
$$;

-- ── 7. live_order_to_layaway — the hold becomes a layaway ─────────────────
-- Refusals: order_not_pending, checkout_in_progress, layaway_not_allowed,
-- item_unavailable, then everything layaway_create refuses (no_open_session,
-- customer_not_found, payment_exceeds_balance, …).
CREATE OR REPLACE FUNCTION live_order_to_layaway(
  p_tenant_id           UUID,
  p_user_id             UUID,
  p_register_session_id UUID,
  p_order_id            UUID,
  p_customer_id         UUID,
  p_schedule_kind       TEXT,
  p_down_payment        NUMERIC,
  p_down_method         payment_method,
  p_first_payment_due   DATE,
  p_final_due_date      DATE,
  p_cancellation_fee    NUMERIC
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

  SELECT * INTO v_l FROM layaway_create(
    p_tenant_id, p_user_id, p_register_session_id, p_customer_id, 0, 0,
    'Live sale ' || v_o.order_number || ' (@' || v_o.live_handle || ')',
    v_items, p_schedule_kind, p_down_payment, p_down_method,
    p_first_payment_due, p_final_due_date, p_cancellation_fee, 'shop', NULL, NULL);

  UPDATE online_orders SET layaway_id = v_l.o_layaway_id, customer_id = p_customer_id WHERE id = p_order_id;

  RETURN QUERY SELECT v_l.o_sale_id, v_l.o_layaway_id, v_l.o_layaway_number, v_l.o_total, v_l.o_completed;
END;
$$;

-- ── Grants: service_role only ─────────────────────────────────────────────
REVOKE ALL ON FUNCTION online_order_settle(UUID, UUID, payment_method, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_choose_zelle(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_zelle_received(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_to_layaway(UUID, UUID, UUID, UUID, UUID, TEXT, NUMERIC, payment_method, DATE, DATE, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION online_order_settle(UUID, UUID, payment_method, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_choose_zelle(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_zelle_received(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_to_layaway(UUID, UUID, UUID, UUID, UUID, TEXT, NUMERIC, payment_method, DATE, DATE, NUMERIC) TO service_role;

NOTIFY pgrst, 'reload schema';
