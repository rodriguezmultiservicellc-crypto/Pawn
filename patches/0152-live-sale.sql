-- ───────────────────────────────────────────────────────────────────────────
-- 0152 — Live Sale (TikTok live): hold a piece by the buyer's username, the
--        buyer pays later through a link
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0151.
--
-- Eddy, 2026-11-30 (sol-jewelry-suite-plan.md §3): on a TikTok live the clerk
-- scans the piece, types only the buyer's TikTok username and presses Hold.
-- The piece leaves stock at once (one of a kind never sells twice); the buyer
-- gets a link, fills in name / email / address there and pays by card.
-- Decisions (Eddy, 2026-11-30): an unpaid hold goes back to stock after
-- settings.live_hold_hours (default 48); shipping = the online store's rate.
--
-- A live hold IS an online order (source = 'live'), so everything after the
-- payment — the sale, the tax kept by tax line, the fulfillment queue, the
-- messages — is the online store's, unchanged:
--
--   1. [BUG] A counter sale could sell a piece an online checkout had
--      reserved: sale_create / layaway_create check only status. Trigger
--      inventory_reserved_guard refuses any status change of a reserved piece
--      unless the same update clears the reservation (online_order_paid
--      does). Refusal: inventory_reserved.
--   2. online_orders: source ('store' | 'live'), live_handle, created_by.
--      A live hold has no contact / fulfillment until the buyer fills the pay
--      page, so those three are NULL-able for live only, and required before
--      a Checkout session can be attached.
--   3. settings.live_hold_hours (1-168, default 48).
--   4. online_order_quote() — the ONE place an online order is priced (tax
--      via sales_tax_quote, rule 20; shipping; total). online_order_reserve
--      now calls it (same result as 0098) and so does live_order_checkout.
--   5. live_order_hold      clerk: hold one piece for @handle (a second piece
--                           for the same buyer joins their open hold)
--      live_order_checkout  buyer: contact + fulfillment → priced, ready to pay
--      live_order_detach_session  forget an abandoned Checkout session
--                           (the hold stays; the buyer may try again)
--   6. online_order_paid: the sale note says "Live sale LS-… (@handle)".
--
-- Function bodies replaced here are the LIVE definitions (prosrc compared to
-- patches/0098 on 2026-11-30: equal) with only the changes marked "0152".
-- Signatures unchanged → grants kept.
-- RLS: no policy added or changed. New columns are covered by the existing
-- online_orders policies (staff SELECT only; writes through functions).
--
-- Rollback
--   DROP TRIGGER trg_inventory_reserved_guard ON inventory_items;
--   DROP FUNCTION inventory_reserved_guard(), live_order_hold(...),
--     live_order_checkout(...), live_order_detach_session(...);
--   re-apply online_order_reserve + online_order_paid from patches/0098;
--   DROP FUNCTION online_order_quote(...);
--   (columns may stay; dropping them needs every live row gone first.)
-- ───────────────────────────────────────────────────────────────────────────

-- ── 1. A reserved piece cannot change status behind its order ─────────────
CREATE OR REPLACE FUNCTION inventory_reserved_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.reserved_order_id IS NOT NULL
     AND NEW.reserved_order_id IS NOT DISTINCT FROM OLD.reserved_order_id
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'inventory_reserved' USING ERRCODE = 'P0001',
      DETAIL = 'Held for an online order or a live sale; release the order first.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_reserved_guard ON inventory_items;
CREATE TRIGGER trg_inventory_reserved_guard
BEFORE UPDATE OF status ON inventory_items
FOR EACH ROW EXECUTE FUNCTION inventory_reserved_guard();

-- ── 2. online_orders: live holds ──────────────────────────────────────────
ALTER TABLE online_orders
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'store'
    CHECK (source IN ('store', 'live')),
  ADD COLUMN IF NOT EXISTS live_handle TEXT
    CHECK (live_handle IS NULL OR live_handle ~ '^[a-z0-9._]{2,24}$'),
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id);

ALTER TABLE online_orders
  ALTER COLUMN contact_name  DROP NOT NULL,
  ALTER COLUMN contact_email DROP NOT NULL,
  ALTER COLUMN fulfillment   DROP NOT NULL;

ALTER TABLE online_orders
  ADD CONSTRAINT online_orders_live_handle_source
    CHECK ((source = 'live') = (live_handle IS NOT NULL)),
  -- A store order always has its contact; a live hold gets it on the pay page.
  ADD CONSTRAINT online_orders_contact_required
    CHECK (source = 'live' OR (contact_name IS NOT NULL AND contact_email IS NOT NULL AND fulfillment IS NOT NULL)),
  -- Nobody pays without a contact and a way to get the piece.
  ADD CONSTRAINT online_orders_contact_before_payment
    CHECK (stripe_session_id IS NULL
           OR (contact_name IS NOT NULL AND contact_email IS NOT NULL AND fulfillment IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_online_orders_live_open
  ON online_orders (tenant_id, live_handle) WHERE source = 'live' AND status = 'pending_payment';

COMMENT ON COLUMN online_orders.source IS
  'store = checkout on the website; live = held by a clerk during a live sale (TikTok), paid later by link (patches/0152).';
COMMENT ON COLUMN online_orders.live_handle IS
  'The buyer''s TikTok username, lower case, without @. Live holds only.';

-- ── 3. settings.live_hold_hours ───────────────────────────────────────────
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS live_hold_hours INTEGER NOT NULL DEFAULT 48
    CHECK (live_hold_hours BETWEEN 1 AND 168);
COMMENT ON COLUMN settings.live_hold_hours IS
  'How long a live-sale hold waits for the buyer to pay before the piece goes back to stock (Eddy, 2026-11-30: default 48).';

-- ── 4. online_order_quote — the one pricing of an online order ────────────
-- p_prices: one price per piece, in the order the caller keeps the pieces
-- (o_line_tax follows that order). Same rules as 0098: tax for pickup and for
-- shipping inside the shop's state (sales_tax_quote), else 'export'; the flat
-- shipping rate unless the subtotal reaches ship_free_over.
CREATE OR REPLACE FUNCTION online_order_quote(
  p_tenant_id   UUID,
  p_prices      NUMERIC[],
  p_fulfillment TEXT,
  p_ship_state  TEXT
)
RETURNS TABLE (o_subtotal NUMERIC, o_rate NUMERIC, o_tax NUMERIC, o_line_tax NUMERIC[],
               o_breakdown JSONB, o_exempt TEXT, o_ship NUMERIC, o_total NUMERIC)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_set        settings%ROWTYPE;
  v_shop_state TEXT;
  v_prices     NUMERIC[];
  v_subtotal   NUMERIC(18,4);
  v_rate       NUMERIC(6,4) := 0;
  v_tax        NUMERIC(18,4) := 0;
  v_line_tax   NUMERIC[];
  v_breakdown  JSONB;
  v_exempt     TEXT;
  v_ship       NUMERIC(18,4) := 0;
BEGIN
  SELECT * INTO v_set FROM settings WHERE tenant_id = p_tenant_id;
  SELECT array_agg(ROUND(x, 2) ORDER BY n) INTO v_prices FROM unnest(p_prices) WITH ORDINALITY AS u(x, n);
  SELECT COALESCE(SUM(x), 0) INTO v_subtotal FROM unnest(v_prices) x;

  SELECT upper(btrim(COALESCE(state, ''))) INTO v_shop_state FROM tenants WHERE id = p_tenant_id;
  IF p_fulfillment = 'pickup' OR upper(btrim(COALESCE(p_ship_state, ''))) = v_shop_state THEN
    v_rate := v_set.default_tax_rate;
  ELSE
    v_exempt := 'export';
  END IF;
  IF v_rate > 0 THEN
    SELECT q.o_tax, q.o_line_tax, NULLIF(q.o_breakdown, '[]'::jsonb)
      INTO v_tax, v_line_tax, v_breakdown
      FROM sales_tax_quote(
             p_tenant_id,
             (SELECT array_agg(1::numeric) FROM unnest(v_prices)),
             v_prices
           ) q;
  END IF;

  IF p_fulfillment = 'ship' AND NOT (v_set.ship_free_over IS NOT NULL AND v_subtotal >= v_set.ship_free_over) THEN
    v_ship := ROUND(v_set.ship_flat_rate, 2);
  END IF;

  RETURN QUERY SELECT v_subtotal, v_rate, v_tax, v_line_tax, v_breakdown, v_exempt, v_ship,
                      v_subtotal + v_tax + v_ship;
END;
$$;

-- ── online_order_reserve (same signature; grants kept) ────────────────────
CREATE OR REPLACE FUNCTION public.online_order_reserve(p_tenant_id uuid, p_item_ids uuid[], p_token text, p_name text, p_email text, p_phone text, p_language text, p_fulfillment text, p_ship_line1 text DEFAULT NULL::text, p_ship_line2 text DEFAULT NULL::text, p_ship_city text DEFAULT NULL::text, p_ship_state text DEFAULT NULL::text, p_ship_postal text DEFAULT NULL::text)
 RETURNS TABLE(o_order_id uuid, o_order_number text, o_total numeric, o_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_set       settings%ROWTYPE;
  v_ids       UUID[];
  v_n         INTEGER;
  v_subtotal  NUMERIC(18,4);
  v_rate      NUMERIC(6,4) := 0;
  v_tax       NUMERIC(18,4);
  v_ship      NUMERIC(18,4) := 0;
  v_total     NUMERIC(18,4);
  v_email     TEXT := lower(btrim(COALESCE(p_email, '')));
  v_phone     TEXT := NULLIF(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), '');
  v_order_id  UUID;
  v_number    TEXT;
  v_expires   TIMESTAMPTZ;
  v_line_tax  NUMERIC[];
  v_breakdown JSONB;
  v_exempt    TEXT;
BEGIN
  SELECT * INTO v_set FROM settings WHERE tenant_id = p_tenant_id;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public_store_settings ps WHERE ps.tenant_id = p_tenant_id AND ps.checkout_enabled
  ) THEN
    RAISE EXCEPTION 'checkout_off' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_ids FROM unnest(p_item_ids) x WHERE x IS NOT NULL;
  v_n := COALESCE(array_length(v_ids, 1), 0);
  IF v_n = 0 OR v_n > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  IF p_fulfillment = 'pickup' AND NOT v_set.online_pickup_enabled
     OR p_fulfillment = 'ship' AND NOT v_set.online_ship_enabled
     OR p_fulfillment NOT IN ('pickup', 'ship') THEN
    RAISE EXCEPTION 'fulfillment_off' USING ERRCODE = 'P0001';
  END IF;

  -- A banned customer matched by email or phone cannot check out.
  IF EXISTS (
    SELECT 1 FROM customers c
     WHERE c.tenant_id = p_tenant_id AND c.deleted_at IS NULL AND c.is_banned
       AND (lower(c.email) = v_email
            OR (v_phone IS NOT NULL AND regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g') = v_phone))
  ) THEN
    RAISE EXCEPTION 'cannot_checkout' USING ERRCODE = 'P0001';
  END IF;

  -- One shopper cannot tie up the case with open checkouts.
  IF (SELECT COUNT(*) FROM online_orders
       WHERE tenant_id = p_tenant_id AND status = 'pending_payment'
         AND lower(contact_email) = v_email AND expires_at > NOW()) >= 2 THEN
    RAISE EXCEPTION 'too_many_pending' USING ERRCODE = 'P0001';
  END IF;

  -- Lock the pieces, then re-check them against the public view: the page
  -- is not trusted. Reserved, sold, held, hidden or unpriced → refused.
  PERFORM 1 FROM inventory_items
   WHERE id = ANY (v_ids) AND tenant_id = p_tenant_id
   ORDER BY id FOR UPDATE;
  IF (SELECT COUNT(*) FROM public_catalog_items pci
       WHERE pci.id = ANY (v_ids) AND pci.tenant_id = p_tenant_id) <> v_n THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;
  -- The consignment floor is a contract; a listed price under it never sells.
  IF EXISTS (SELECT 1 FROM inventory_items i
              WHERE i.id = ANY (v_ids) AND i.consignment_min_price IS NOT NULL
                AND ROUND(i.list_price, 2) < i.consignment_min_price) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;

  -- 0152: priced by online_order_quote (the same rules 0098 had inline).
  -- v_ids is in id order — the order the pieces are quoted in.
  SELECT q.o_subtotal, q.o_rate, q.o_tax, q.o_line_tax, q.o_breakdown, q.o_exempt, q.o_ship, q.o_total
    INTO v_subtotal, v_rate, v_tax, v_line_tax, v_breakdown, v_exempt, v_ship, v_total
    FROM online_order_quote(
           p_tenant_id,
           (SELECT array_agg(i.list_price ORDER BY i.id) FROM inventory_items i WHERE i.id = ANY (v_ids)),
           p_fulfillment,
           p_ship_state
         ) q;

  IF v_total > v_set.online_order_max THEN
    RAISE EXCEPTION 'order_over_limit' USING ERRCODE = 'P0001';
  END IF;

  v_number  := 'WO-' || lpad(next_tenant_counter(p_tenant_id, 'online_order')::text, 6, '0');
  v_expires := NOW() + make_interval(mins => v_set.online_reservation_minutes);

  INSERT INTO online_orders (
    tenant_id, order_number, public_token, contact_name, contact_email, contact_phone,
    language, fulfillment, ship_line1, ship_line2, ship_city, ship_state, ship_postal,
    signature_required, subtotal, tax_rate, tax_amount, shipping_amount, total, expires_at,
    tax_breakdown, tax_exempt_reason
  ) VALUES (
    p_tenant_id, v_number, p_token, btrim(p_name), v_email, NULLIF(btrim(COALESCE(p_phone, '')), ''),
    CASE WHEN p_language = 'es' THEN 'es' ELSE 'en' END, p_fulfillment,
    CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_line1), '') END,
    CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(COALESCE(p_ship_line2, '')), '') END,
    CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_city), '') END,
    CASE WHEN p_fulfillment = 'ship' THEN upper(NULLIF(btrim(p_ship_state), '')) END,
    CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_postal), '') END,
    p_fulfillment = 'ship' AND v_set.ship_signature_over IS NOT NULL AND v_total >= v_set.ship_signature_over,
    v_subtotal, v_rate, v_tax, v_ship, v_total, v_expires,
    v_breakdown, v_exempt
  )
  RETURNING id INTO v_order_id;

  INSERT INTO online_order_items (tenant_id, order_id, inventory_item_id, sku, description, unit_price, position, tax_amount)
  SELECT p_tenant_id, v_order_id, i.id, i.sku, i.description, ROUND(i.list_price, 2),
         array_position(v_ids, i.id) - 1,
         CASE WHEN v_breakdown IS NOT NULL THEN v_line_tax[array_position(v_ids, i.id)] END
    FROM inventory_items i WHERE i.id = ANY (v_ids);

  UPDATE inventory_items SET reserved_order_id = v_order_id WHERE id = ANY (v_ids);

  RETURN QUERY SELECT v_order_id, v_number, v_total, v_expires;
END;
$function$;

-- ── 5a. live_order_hold — the clerk's one button ──────────────────────────
-- Holds one piece for @handle at p_price (NULL = its list price). A buyer who
-- already has an open hold that is not in checkout gets the piece added to
-- it (one link, one shipping charge). Refusals: checkout_off,
-- bad_handle, item_unavailable, price_required, consignment_below_floor_price,
-- order_over_limit.
CREATE OR REPLACE FUNCTION live_order_hold(
  p_tenant_id UUID,
  p_user_id   UUID,
  p_handle    TEXT,
  p_item_id   UUID,
  p_price     NUMERIC,
  p_token     TEXT
)
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_joined BOOLEAN, o_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_set     settings%ROWTYPE;
  v_handle  TEXT := lower(regexp_replace(btrim(COALESCE(p_handle, '')), '^@+', ''));
  v_item    inventory_items%ROWTYPE;
  v_price   NUMERIC(18,4);
  v_order   online_orders%ROWTYPE;
  v_joined  BOOLEAN := FALSE;
  v_expires TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_set FROM settings WHERE tenant_id = p_tenant_id;
  -- The buyer pays on the shop's website: it must be able to take orders.
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public_store_settings ps WHERE ps.tenant_id = p_tenant_id AND ps.checkout_enabled
  ) THEN
    RAISE EXCEPTION 'checkout_off' USING ERRCODE = 'P0001';
  END IF;
  IF v_handle !~ '^[a-z0-9._]{2,24}$' THEN
    RAISE EXCEPTION 'bad_handle' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_item FROM inventory_items
   WHERE id = p_item_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR v_item.status <> 'available' OR v_item.reserved_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;

  v_price := ROUND(COALESCE(p_price, v_item.list_price), 2);
  IF v_price IS NULL OR v_price <= 0 THEN
    RAISE EXCEPTION 'price_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_item.consignment_min_price IS NOT NULL AND v_price < v_item.consignment_min_price THEN
    RAISE EXCEPTION 'consignment_below_floor_price' USING ERRCODE = 'P0001';
  END IF;

  v_expires := NOW() + make_interval(hours => v_set.live_hold_hours);

  -- The buyer's open hold, if the link has not been opened for payment yet.
  SELECT * INTO v_order FROM online_orders
   WHERE tenant_id = p_tenant_id AND source = 'live' AND live_handle = v_handle
     AND status = 'pending_payment' AND stripe_session_id IS NULL AND expires_at > NOW()
     AND (SELECT COUNT(*) FROM online_order_items oi WHERE oi.order_id = online_orders.id) < 10
   ORDER BY created_at DESC LIMIT 1
   FOR UPDATE;

  IF FOUND THEN
    v_joined := TRUE;
    IF v_order.subtotal + v_price > v_set.online_order_max THEN
      RAISE EXCEPTION 'order_over_limit' USING ERRCODE = 'P0001';
    END IF;
    -- Tax and shipping are figured on the pay page; until then total = pieces.
    UPDATE online_orders
       SET subtotal = subtotal + v_price, total = subtotal + v_price,
           tax_amount = 0, shipping_amount = 0, tax_breakdown = NULL, tax_exempt_reason = NULL,
           expires_at = GREATEST(expires_at, v_expires)
     WHERE id = v_order.id
     RETURNING * INTO v_order;
  ELSE
    IF v_price > v_set.online_order_max THEN
      RAISE EXCEPTION 'order_over_limit' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO online_orders (
      tenant_id, order_number, public_token, source, live_handle, created_by,
      subtotal, total, expires_at
    ) VALUES (
      p_tenant_id, 'LS-' || lpad(next_tenant_counter(p_tenant_id, 'live_sale')::text, 6, '0'),
      p_token, 'live', v_handle, p_user_id, v_price, v_price, v_expires
    )
    RETURNING * INTO v_order;
  END IF;

  INSERT INTO online_order_items (tenant_id, order_id, inventory_item_id, sku, description, unit_price, position)
  VALUES (p_tenant_id, v_order.id, v_item.id, v_item.sku, v_item.description, v_price,
          (SELECT COUNT(*) FROM online_order_items oi WHERE oi.order_id = v_order.id));

  UPDATE inventory_items SET reserved_order_id = v_order.id WHERE id = v_item.id;

  RETURN QUERY SELECT v_order.id, v_order.order_number, v_joined, v_order.expires_at;
END;
$$;

-- ── 5b. live_order_checkout — the buyer's pay page ────────────────────────
-- Writes the buyer's contact and how they get the piece, prices the order
-- (online_order_quote) on the prices the pieces were HELD at, and keeps the
-- order alive at least 35 minutes for the Checkout session. The caller then
-- opens the session and attaches it (online_order_attach_session).
-- Refusals: order_not_pending, checkout_in_progress, checkout_off,
-- fulfillment_off, cannot_checkout, item_unavailable, order_over_limit.
CREATE OR REPLACE FUNCTION live_order_checkout(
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
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_total NUMERIC, o_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_set      settings%ROWTYPE;
  v_o        online_orders%ROWTYPE;
  v_email    TEXT := lower(btrim(COALESCE(p_email, '')));
  v_phone    TEXT := NULLIF(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), '');
  v_ids      UUID[];
  v_prices   NUMERIC[];
  v_q        RECORD;
BEGIN
  SELECT * INTO v_o FROM online_orders
   WHERE tenant_id = p_tenant_id AND public_token = p_token AND source = 'live'
   FOR UPDATE;
  IF NOT FOUND OR v_o.status <> 'pending_payment' OR v_o.expires_at <= NOW() THEN
    RAISE EXCEPTION 'order_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_o.stripe_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'checkout_in_progress' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_set FROM settings WHERE tenant_id = p_tenant_id;
  IF NOT EXISTS (
    SELECT 1 FROM public_store_settings ps WHERE ps.tenant_id = p_tenant_id AND ps.checkout_enabled
  ) THEN
    RAISE EXCEPTION 'checkout_off' USING ERRCODE = 'P0001';
  END IF;
  IF p_fulfillment = 'pickup' AND NOT v_set.online_pickup_enabled
     OR p_fulfillment = 'ship' AND NOT v_set.online_ship_enabled
     OR p_fulfillment IS NULL OR p_fulfillment NOT IN ('pickup', 'ship') THEN
    RAISE EXCEPTION 'fulfillment_off' USING ERRCODE = 'P0001';
  END IF;
  IF length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 120
     OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     OR (p_fulfillment = 'ship' AND (NULLIF(btrim(COALESCE(p_ship_line1, '')), '') IS NULL
          OR NULLIF(btrim(COALESCE(p_ship_city, '')), '') IS NULL
          OR NULLIF(btrim(COALESCE(p_ship_state, '')), '') IS NULL
          OR NULLIF(btrim(COALESCE(p_ship_postal, '')), '') IS NULL)) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM customers c
     WHERE c.tenant_id = p_tenant_id AND c.deleted_at IS NULL AND c.is_banned
       AND (lower(c.email) = v_email
            OR (v_phone IS NOT NULL AND regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g') = v_phone))
  ) THEN
    RAISE EXCEPTION 'cannot_checkout' USING ERRCODE = 'P0001';
  END IF;

  -- The pieces are still this order's.
  SELECT array_agg(inventory_item_id ORDER BY inventory_item_id),
         array_agg(unit_price ORDER BY inventory_item_id)
    INTO v_ids, v_prices
    FROM online_order_items WHERE order_id = v_o.id;
  PERFORM 1 FROM inventory_items WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
  IF (SELECT COUNT(*) FROM inventory_items
       WHERE id = ANY (v_ids) AND tenant_id = p_tenant_id AND deleted_at IS NULL
         AND status = 'available' AND reserved_order_id = v_o.id) <> COALESCE(array_length(v_ids, 1), -1) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_q FROM online_order_quote(p_tenant_id, v_prices, p_fulfillment, p_ship_state);
  IF v_q.o_total > v_set.online_order_max THEN
    RAISE EXCEPTION 'order_over_limit' USING ERRCODE = 'P0001';
  END IF;

  UPDATE online_orders SET
    contact_name  = btrim(p_name),
    contact_email = v_email,
    contact_phone = NULLIF(btrim(COALESCE(p_phone, '')), ''),
    language      = CASE WHEN p_language = 'es' THEN 'es' ELSE 'en' END,
    fulfillment   = p_fulfillment,
    ship_line1    = CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_line1), '') END,
    ship_line2    = CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(COALESCE(p_ship_line2, '')), '') END,
    ship_city     = CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_city), '') END,
    ship_state    = CASE WHEN p_fulfillment = 'ship' THEN upper(NULLIF(btrim(p_ship_state), '')) END,
    ship_postal   = CASE WHEN p_fulfillment = 'ship' THEN NULLIF(btrim(p_ship_postal), '') END,
    signature_required = p_fulfillment = 'ship' AND v_set.ship_signature_over IS NOT NULL
                         AND v_q.o_total >= v_set.ship_signature_over,
    subtotal      = v_q.o_subtotal,
    tax_rate      = v_q.o_rate,
    tax_amount    = v_q.o_tax,
    shipping_amount = v_q.o_ship,
    total         = v_q.o_total,
    tax_breakdown = v_q.o_breakdown,
    tax_exempt_reason = v_q.o_exempt,
    -- Stripe needs ≥ 30 minutes; the sweep adds 5 more of grace.
    expires_at    = GREATEST(expires_at, NOW() + INTERVAL '35 minutes')
  WHERE id = v_o.id
  RETURNING * INTO v_o;

  UPDATE online_order_items oi
     SET tax_amount = CASE WHEN v_q.o_breakdown IS NOT NULL
                           THEN v_q.o_line_tax[array_position(v_ids, oi.inventory_item_id)] END
   WHERE oi.order_id = v_o.id;

  RETURN QUERY SELECT v_o.id, v_o.order_number, v_o.total, v_o.expires_at;
END;
$$;

-- ── 5c. live_order_detach_session — an abandoned Checkout session ─────────
-- Called only after Stripe says that session can no longer be paid (expired,
-- or expired by us). The hold stays until its own expiry.
CREATE OR REPLACE FUNCTION live_order_detach_session(
  p_tenant_id  UUID,
  p_order_id   UUID,
  p_session_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE online_orders SET stripe_session_id = NULL, stripe_account_id = NULL
   WHERE id = p_order_id AND tenant_id = p_tenant_id AND source = 'live'
     AND status = 'pending_payment' AND stripe_session_id = p_session_id;
  RETURN FOUND;
END;
$$;

-- ── 6. online_order_paid (same signature; grants kept) ────────────────────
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
  v_first    TEXT;
  v_last     TEXT;
  v_phone    TEXT;
  v_sale     UUID;
  v_note     TEXT;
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

  -- 0152: a live sale says so, with the buyer's TikTok name.
  v_note := CASE WHEN v_o.source = 'live'
                 THEN 'Live sale ' || v_o.order_number || ' (@' || v_o.live_handle || ')'
                 ELSE 'Online order ' || v_o.order_number END;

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
                             stripe_payment_intent_id, notes)
  VALUES (v_sale, p_tenant_id, v_o.total, 'card', 'succeeded', p_pi, v_note);
  UPDATE sales SET paid_total = v_o.total WHERE id = v_sale;

  -- Completion: consignment accrual + market data triggers, same as the counter.
  PERFORM sale_complete(p_tenant_id, v_sale, NULL);

  UPDATE online_orders
     SET status = 'paid', paid_at = NOW(), sale_id = v_sale, customer_id = v_customer,
         stripe_payment_intent_id = p_pi, released_at = NULL
   WHERE id = p_order_id;

  RETURN QUERY SELECT 'applied'::text, v_sale, v_customer;
END;
$function$;

-- ── Grants: service_role only (the app checks the role first) ─────────────
REVOKE ALL ON FUNCTION online_order_quote(UUID, NUMERIC[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_hold(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_checkout(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_order_detach_session(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION inventory_reserved_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION online_order_quote(UUID, NUMERIC[], TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_hold(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_checkout(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION live_order_detach_session(UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
