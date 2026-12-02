-- ───────────────────────────────────────────────────────────────────────────
-- 0172 — Website orders may be paid by Zelle too (Eddy, 2026-12-01: "allow
--        online sales take zelle")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0171.
--
-- 0170 gave Zelle to live-sale holds. A website (cart) order was card only:
-- online_order_reserve holds the pieces for online_reservation_minutes
-- (30-120) while Stripe runs — too short for a bank transfer.
--
--   1. settings.zelle_hold_hours (1-168, default 24): how long a website
--      order paid by Zelle keeps its pieces before they go back to stock.
--   2. online_order_reserve_zelle() — the cart's "Zelle": exactly
--      online_order_reserve (same checks, same price with tax / shipping),
--      then payment_choice = 'zelle' and the hold runs zelle_hold_hours.
--      No Stripe session is ever attached to it.
--   3. online_order_zelle_received() — the clerk saw the transfer: ANY
--      unpaid online order (website or live) with the buyer's details →
--      online_order_settle(…, 'transfer', …, 'Zelle <ref>'). Same body as
--      0170's live_order_zelle_received without the source filter; that
--      function is now a wrapper (live holds only) so code already deployed
--      keeps working.
--
-- RLS: no policy added or changed. Functions are service_role only.
--
-- Rollback
--   re-apply live_order_zelle_received from patches/0170;
--   DROP FUNCTION online_order_zelle_received(UUID, UUID, UUID, TEXT),
--     online_order_reserve_zelle(...);  (the column may stay)
-- ───────────────────────────────────────────────────────────────────────────

ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS zelle_hold_hours INTEGER NOT NULL DEFAULT 24
    CHECK (zelle_hold_hours BETWEEN 1 AND 168);
COMMENT ON COLUMN settings.zelle_hold_hours IS
  'How long a website order paid by Zelle holds its pieces waiting for the transfer (patches/0172).';

-- ── 2. online_order_reserve_zelle ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION online_order_reserve_zelle(
  p_tenant_id   UUID,
  p_item_ids    UUID[],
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
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_total NUMERIC, o_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hours INTEGER;
  v_r     RECORD;
  v_exp   TIMESTAMPTZ;
BEGIN
  SELECT zelle_hold_hours INTO v_hours
    FROM settings WHERE tenant_id = p_tenant_id AND zelle_recipient IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'zelle_off' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_r FROM online_order_reserve(
    p_tenant_id, p_item_ids, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
    p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);

  v_exp := NOW() + make_interval(hours => v_hours);
  UPDATE online_orders SET payment_choice = 'zelle', expires_at = v_exp WHERE id = v_r.o_order_id;

  RETURN QUERY SELECT v_r.o_order_id, v_r.o_order_number, v_r.o_total, v_exp;
END;
$$;

-- ── 3. online_order_zelle_received — any online order ─────────────────────
CREATE OR REPLACE FUNCTION online_order_zelle_received(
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
   WHERE id = p_order_id AND tenant_id = p_tenant_id FOR UPDATE;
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

-- 0170's live-only entry point, kept for code already deployed: live holds only.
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
BEGIN
  IF NOT EXISTS (SELECT 1 FROM online_orders WHERE id = p_order_id AND tenant_id = p_tenant_id AND source = 'live') THEN
    RAISE EXCEPTION 'order_not_pending' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY SELECT * FROM online_order_zelle_received(p_tenant_id, p_user_id, p_order_id, p_reference);
END;
$$;

REVOKE ALL ON FUNCTION online_order_reserve_zelle(UUID, UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION online_order_zelle_received(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION online_order_reserve_zelle(UUID, UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION online_order_zelle_received(UUID, UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
