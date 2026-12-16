-- 0275 — Sales channels, the shared layer (C1): Shopify and WooCommerce
-- (Eddy, 2026-12-16; plan docs/superpowers/plans/2026-12-16-shopify-woocommerce.md,
-- design PLAN-2026-12-15-rfid-and-sales-channels.md PART 2). NO network here:
-- the connect flow and the Shopify / WooCommerce calls are C2 / C3.
--
-- Sol is the master. A channel is a mirror with a cash register: stock,
-- price, text and photos go OUT; a paid order comes back IN and becomes a Sol
-- sale; the channel took the money in the shop's own account.
--
-- 1. sales.channel gains 'shopify' | 'woocommerce'. Like 'online', a channel
--    sale is never drawer money (loadDrawerCash counts channel = 'counter'
--    only, rule 24).
--
-- 2. Tables — all RLS on, NO policy (service role after the app's check):
--    sales_channels       one connection per shop and kind. Tokens live in
--                         the Vault, never here.
--    channel_listings     one Sol piece on one channel (staff ticked it on:
--                         `enabled`); `status` is what the channel holds.
--    channel_outbox       work to send (upsert_product | set_quantity |
--                         end_listing); ONE waiting row per listing and kind.
--    channel_events       every order webhook taken in (raw body), UNIQUE per
--                         channel + remote event id: the same delivery twice
--                         is ignored.
--    channel_orders       one remote order, totals AS THE CHANNEL REPORTED
--    channel_order_items  them, and what became of it.
--
-- 3. ONE hook for "left available": a STATEMENT-level trigger on
--    inventory_items (rule 69's discipline: set-based, one BEGIN … EXCEPTION
--    per statement, never blocks the write) queues set_quantity for every
--    live / pending listing of a piece whose sellability changed — sold,
--    layaway, buy hold, reserved by Sol's own store or a live sale,
--    transferred, deleted, hidden, unpriced — and upsert_product when a
--    listed field changed. Every path that sells or holds a piece is covered
--    without touching it. The quantity is worked out when the row is CLAIMED
--    (`channel_outbox_claim`), never stored: a stale number is never sent.
--
-- 4. ONE function for an incoming order: `channel_order_ingest()` records the
--    event + order + lines, then `channel_order_try_book()` locks the pieces
--    (id order, like sale_create), re-checks each is available, still in the
--    public view, listed on that channel, above its consignment floor (order
--    discount share included), the customer not banned and the reported
--    totals adding up — then books the sale the way online_order_settle does
--    (sale_create needs an open register and computes its own tax; a channel
--    sale has no register and keeps the tax the channel COLLECTED): sales
--    row channel = kind, lines + a Shipping line, one 'other' payment of the
--    shop's "Shopify" / "WooCommerce" payment type, pieces sold, then
--    sale_complete (consignment accrual + market data as at the counter).
--    Anything wrong → the order is Needs attention and NO sale. The booking
--    runs in a sub-block: a refusal from any trigger rolls the whole sale
--    back (never half) and lands as 'sale_refused'.
--
-- 5. The add-on code 'channel' (billing_addon_prices) for the per-channel
--    price (decision 4; same writer, syncShopAddons).

-- ── 1. sales.channel ──────────────────────────────────────────────────────
ALTER TABLE public.sales DROP CONSTRAINT IF EXISTS sales_channel_check;
ALTER TABLE public.sales ADD CONSTRAINT sales_channel_check
  CHECK (channel = ANY (ARRAY['counter'::text, 'online'::text, 'shopify'::text, 'woocommerce'::text]));

-- ── 2. Tables ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sales_channels (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  kind                      text NOT NULL CHECK (kind IN ('shopify', 'woocommerce')),
  shop_domain               text CHECK (shop_domain IS NULL OR char_length(shop_domain) BETWEEN 3 AND 255),
  status                    text NOT NULL DEFAULT 'disconnected'
                            CHECK (status IN ('connected', 'error', 'disconnected')),
  location_ref              text CHECK (location_ref IS NULL OR char_length(location_ref) <= 255),
  -- Decision 5: staff tick each piece; the automatic setting exists, OFF.
  publish_new_automatically boolean NOT NULL DEFAULT false,
  connected_at              timestamptz,
  connected_by              uuid REFERENCES auth.users(id),
  disconnected_at           timestamptz,
  disconnected_by           uuid REFERENCES auth.users(id),
  last_ok_at                timestamptz,
  last_error                text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  last_error_at             timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, kind),
  UNIQUE (id, tenant_id)
);

CREATE TABLE IF NOT EXISTS public.channel_listings (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  channel_id               uuid NOT NULL,
  inventory_item_id        uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  enabled                  boolean NOT NULL DEFAULT true,
  status                   text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'live', 'ended', 'error')),
  remote_product_id        text CHECK (remote_product_id IS NULL OR char_length(remote_product_id) <= 255),
  remote_variant_id        text CHECK (remote_variant_id IS NULL OR char_length(remote_variant_id) <= 255),
  remote_inventory_item_id text CHECK (remote_inventory_item_id IS NULL OR char_length(remote_inventory_item_id) <= 255),
  pushed_hash              text CHECK (pushed_hash IS NULL OR char_length(pushed_hash) <= 128),
  pushed_quantity          integer CHECK (pushed_quantity IS NULL OR pushed_quantity >= 0),
  last_pushed_at           timestamptz,
  last_error               text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  last_error_at            timestamptz,
  published_at             timestamptz NOT NULL DEFAULT now(),
  published_by             uuid REFERENCES auth.users(id),
  removed_at               timestamptz,
  removed_by               uuid REFERENCES auth.users(id),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (channel_id, tenant_id) REFERENCES public.sales_channels(id, tenant_id) ON DELETE CASCADE,
  UNIQUE (channel_id, inventory_item_id),
  CHECK (enabled = (removed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS channel_listings_item ON public.channel_listings (inventory_item_id);
CREATE INDEX IF NOT EXISTS channel_listings_working ON public.channel_listings (tenant_id)
  WHERE status IN ('pending', 'live');

CREATE TABLE IF NOT EXISTS public.channel_outbox (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  channel_id     uuid NOT NULL REFERENCES public.sales_channels(id) ON DELETE CASCADE,
  listing_id     uuid NOT NULL REFERENCES public.channel_listings(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('upsert_product', 'set_quantity', 'end_listing')),
  -- Requests actually sent (a wait or a skip is not a try).
  attempts       integer NOT NULL DEFAULT 0,
  next_try_at    timestamptz NOT NULL DEFAULT now(),
  claimed_at     timestamptz,
  claimed_until  timestamptz,
  -- A newer change folded into this row: if it came after the claim, the
  -- row is sent again instead of being marked done.
  requeued_at    timestamptz,
  first_tried_at timestamptz,
  done_at        timestamptz,
  failed_at      timestamptz,
  last_error     text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS channel_outbox_waiting ON public.channel_outbox (listing_id, kind)
  WHERE done_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS channel_outbox_due ON public.channel_outbox (next_try_at)
  WHERE done_at IS NULL AND failed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.channel_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  channel_id      uuid NOT NULL,
  remote_event_id text NOT NULL CHECK (char_length(remote_event_id) BETWEEN 1 AND 255),
  topic           text NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 100),
  -- The body as delivered (its signature was checked before it got here).
  raw_body        text NOT NULL CHECK (char_length(raw_body) <= 1000000),
  received_at     timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz,
  outcome         text CHECK (outcome IN ('sale_created', 'needs_attention', 'duplicate_order')),
  FOREIGN KEY (channel_id, tenant_id) REFERENCES public.sales_channels(id, tenant_id) ON DELETE CASCADE,
  UNIQUE (channel_id, remote_event_id)
);

CREATE TABLE IF NOT EXISTS public.channel_orders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  channel_id          uuid NOT NULL,
  event_id            uuid REFERENCES public.channel_events(id) ON DELETE SET NULL,
  remote_order_id     text NOT NULL CHECK (char_length(remote_order_id) BETWEEN 1 AND 255),
  remote_order_number text CHECK (remote_order_number IS NULL OR char_length(remote_order_number) <= 80),
  remote_created_at   timestamptz,
  contact_name        text CHECK (contact_name IS NULL OR char_length(contact_name) <= 200),
  contact_email       text CHECK (contact_email IS NULL OR char_length(contact_email) <= 320),
  contact_phone       text CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 40),
  currency            text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  -- As the channel reported them (money, rule 11). Sol never recomputes.
  items_total         numeric(18,4) NOT NULL CHECK (items_total >= 0),
  discount_total      numeric(18,4) NOT NULL CHECK (discount_total >= 0),
  shipping_total      numeric(18,4) NOT NULL CHECK (shipping_total >= 0),
  tax_total           numeric(18,4) NOT NULL CHECK (tax_total >= 0),
  total               numeric(18,4) NOT NULL CHECK (total >= 0),
  status              text NOT NULL DEFAULT 'new'
                      CHECK (status IN ('new', 'sale_created', 'needs_attention', 'ignored')),
  attention_reason    text CHECK (attention_reason IS NULL OR attention_reason IN (
                        'not_available', 'not_published', 'not_listed', 'unlinked_line', 'quantity',
                        'duplicate_piece', 'below_consignment_floor', 'banned_customer',
                        'totals_mismatch', 'currency', 'zero_total', 'sale_refused')),
  attention_detail    jsonb,
  sale_id             uuid REFERENCES public.sales(id),
  customer_id         uuid REFERENCES public.customers(id),
  resolved_at         timestamptz,
  resolved_by         uuid REFERENCES auth.users(id),
  resolved_note       text CHECK (resolved_note IS NULL OR char_length(resolved_note) <= 500),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (channel_id, tenant_id) REFERENCES public.sales_channels(id, tenant_id) ON DELETE CASCADE,
  UNIQUE (channel_id, remote_order_id),
  CHECK ((status = 'sale_created') = (sale_id IS NOT NULL)),
  CHECK ((status = 'needs_attention') = (attention_reason IS NOT NULL) OR status = 'ignored')
);
CREATE INDEX IF NOT EXISTS channel_orders_tenant ON public.channel_orders (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.channel_order_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id          uuid NOT NULL REFERENCES public.channel_orders(id) ON DELETE CASCADE,
  position          integer NOT NULL CHECK (position >= 0),
  remote_line_id    text CHECK (remote_line_id IS NULL OR char_length(remote_line_id) <= 255),
  sku               text CHECK (sku IS NULL OR char_length(sku) <= 100),
  title             text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
  quantity          integer NOT NULL CHECK (quantity > 0),
  unit_price        numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  line_discount     numeric(18,4) NOT NULL CHECK (line_discount >= 0),
  -- NULL = the channel did not say this line's tax.
  tax               numeric(18,4) CHECK (tax IS NULL OR tax >= 0),
  inventory_item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  UNIQUE (order_id, position)
);

DROP TRIGGER IF EXISTS trg_sales_channels_updated_at ON public.sales_channels;
CREATE TRIGGER trg_sales_channels_updated_at BEFORE UPDATE ON public.sales_channels
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
DROP TRIGGER IF EXISTS trg_channel_listings_updated_at ON public.channel_listings;
CREATE TRIGGER trg_channel_listings_updated_at BEFORE UPDATE ON public.channel_listings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
DROP TRIGGER IF EXISTS trg_channel_orders_updated_at ON public.channel_orders;
CREATE TRIGGER trg_channel_orders_updated_at BEFORE UPDATE ON public.channel_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.sales_channels      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_listings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_outbox      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_order_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_channels, public.channel_listings, public.channel_outbox,
              public.channel_events, public.channel_orders, public.channel_order_items
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.sales_channels, public.channel_listings, public.channel_outbox,
             public.channel_events, public.channel_orders, public.channel_order_items
  TO service_role;

-- ── 3. "Left available": the ONE hook ─────────────────────────────────────
-- What the channels may sell: the public view's predicate (rule 69's
-- storefront_item_listed + storefront_tenant_listed), so a pledged, held,
-- hidden, unpriced or firearm piece is never published.
CREATE OR REPLACE FUNCTION public.channel_inventory_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  BEGIN
    -- Cheapest gate first: no listing being worked on anywhere = nothing to do.
    IF NOT EXISTS (SELECT 1 FROM channel_listings WHERE status IN ('pending', 'live')) THEN
      RETURN NULL;
    END IF;

    WITH pairs AS (
      SELECT n.id AS item_id,
             (storefront_item_listed(o) AND storefront_tenant_listed(o.tenant_id))
               IS DISTINCT FROM
             (storefront_item_listed(n) AND storefront_tenant_listed(n.tenant_id)) AS sell_changed,
             (n.sku, n.description, n.online_description, n.category, n.brand, n.model, n.metal, n.karat,
              n.weight_grams, n.list_price, n.condition)
               IS DISTINCT FROM
             (o.sku, o.description, o.online_description, o.category, o.brand, o.model, o.metal, o.karat,
              o.weight_grams, o.list_price, o.condition) AS fields_changed
        FROM ch_new n
        JOIN ch_old o ON o.id = n.id
    ), work AS (
      SELECT l.tenant_id, l.channel_id, l.id AS listing_id, 'set_quantity'::text AS kind
        FROM pairs p
        JOIN channel_listings l ON l.inventory_item_id = p.item_id AND l.status IN ('pending', 'live')
        JOIN sales_channels c ON c.id = l.channel_id AND c.status <> 'disconnected'
       WHERE p.sell_changed
      UNION ALL
      SELECT l.tenant_id, l.channel_id, l.id, 'upsert_product'
        FROM pairs p
        JOIN channel_listings l ON l.inventory_item_id = p.item_id AND l.status = 'live' AND l.enabled
        JOIN sales_channels c ON c.id = l.channel_id AND c.status <> 'disconnected'
       WHERE p.fields_changed
    )
    INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
    SELECT DISTINCT tenant_id, channel_id, listing_id, kind FROM work
    ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
    DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'channel_inventory_events: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_inventory_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_channel_inventory_upd ON public.inventory_items;
CREATE TRIGGER trg_channel_inventory_upd
  AFTER UPDATE ON public.inventory_items
  REFERENCING OLD TABLE AS ch_old NEW TABLE AS ch_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.channel_inventory_events();

-- ── 4. Publish / remove (Inventory list bulk, item page) ──────────────────
-- Service role after the app's permission check ('integrations.channels').
CREATE OR REPLACE FUNCTION public.channel_listings_publish(
  p_tenant_id uuid, p_channel_id uuid, p_item_ids uuid[], p_user_id uuid
) RETURNS TABLE(o_published integer, o_already integer, o_skipped integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ids       uuid[];
  v_ok        uuid[];
  v_published integer := 0;
  v_already   integer := 0;
BEGIN
  PERFORM 1 FROM sales_channels
   WHERE id = p_channel_id AND tenant_id = p_tenant_id AND status <> 'disconnected';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'channel_not_connected' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(COALESCE(p_item_ids, '{}')) x WHERE x IS NOT NULL;
  IF v_ids IS NULL THEN
    RETURN QUERY SELECT 0, 0, 0;
    RETURN;
  END IF;
  IF array_length(v_ids, 1) > 500 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  -- Only what the public view would show (rule 69's predicate).
  SELECT array_agg(i.id) INTO v_ok FROM inventory_items i
   WHERE i.id = ANY (v_ids) AND i.tenant_id = p_tenant_id
     AND i.sku IS NOT NULL AND storefront_item_listed(i) AND storefront_tenant_listed(p_tenant_id);

  IF v_ok IS NOT NULL THEN
    WITH up AS (
      INSERT INTO channel_listings AS l (tenant_id, channel_id, inventory_item_id, published_by)
      SELECT p_tenant_id, p_channel_id, x, p_user_id FROM unnest(v_ok) x
      ON CONFLICT (channel_id, inventory_item_id) DO UPDATE
         SET enabled = true, removed_at = NULL, removed_by = NULL,
             published_at = now(), published_by = EXCLUDED.published_by,
             status = CASE WHEN l.status IN ('ended', 'error') THEN 'pending' ELSE l.status END
       WHERE NOT l.enabled OR l.status IN ('ended', 'error')
      RETURNING l.id
    ), q AS (
      INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
      SELECT p_tenant_id, p_channel_id, up.id, 'upsert_product' FROM up
      ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
      DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now()
      RETURNING 1
    )
    SELECT COUNT(*) INTO v_published FROM up;
    v_already := GREATEST(0, array_length(v_ok, 1) - v_published);
  END IF;

  RETURN QUERY SELECT v_published, v_already, array_length(v_ids, 1) - COALESCE(array_length(v_ok, 1), 0);
END;
$$;
REVOKE ALL ON FUNCTION public.channel_listings_publish(uuid, uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_listings_publish(uuid, uuid, uuid[], uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.channel_listings_remove(
  p_tenant_id uuid, p_channel_id uuid, p_item_ids uuid[], p_user_id uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_n integer := 0;
BEGIN
  IF COALESCE(array_length(p_item_ids, 1), 0) > 500 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;
  -- Removing is never refused for the channel's state: a disconnected
  -- channel's listings are only marked (nothing can be sent there).
  WITH off AS (
    UPDATE channel_listings l
       SET enabled = false, removed_at = now(), removed_by = p_user_id,
           -- Never created on the channel: nothing to end there.
           status = CASE WHEN l.remote_product_id IS NULL AND l.status = 'pending' THEN 'ended' ELSE l.status END
     WHERE l.tenant_id = p_tenant_id AND l.channel_id = p_channel_id
       AND l.inventory_item_id = ANY (COALESCE(p_item_ids, '{}')) AND l.enabled
    RETURNING l.id, l.status, l.remote_product_id
  ), q AS (
    INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
    SELECT p_tenant_id, p_channel_id, off.id, 'end_listing' FROM off
     WHERE off.remote_product_id IS NOT NULL
    ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
    DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now()
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_n FROM off;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_listings_remove(uuid, uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_listings_remove(uuid, uuid, uuid[], uuid) TO service_role;

-- ── 5. The outbox worker's two calls ──────────────────────────────────────
-- Claim due rows (lease 2 minutes, longer than a run). The quantity is
-- worked out NOW from the piece: 1 while the channel may sell it, else 0.
CREATE OR REPLACE FUNCTION public.channel_outbox_claim(p_limit integer, p_tenant_id uuid DEFAULT NULL)
RETURNS TABLE(
  o_id uuid, o_tenant_id uuid, o_channel_id uuid, o_channel_kind text, o_channel_status text,
  o_listing_id uuid, o_kind text, o_attempts integer, o_item_id uuid, o_enabled boolean,
  o_listing_status text, o_remote_product_id text, o_remote_variant_id text,
  o_remote_inventory_item_id text, o_pushed_hash text, o_quantity integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH due AS (
    SELECT b.id FROM channel_outbox b
     WHERE b.done_at IS NULL AND b.failed_at IS NULL AND b.next_try_at <= now()
       AND (b.claimed_until IS NULL OR b.claimed_until < now())
       AND (p_tenant_id IS NULL OR b.tenant_id = p_tenant_id)
     ORDER BY b.next_try_at, b.created_at
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200))
       FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE channel_outbox b SET claimed_at = now(), claimed_until = now() + interval '2 minutes'
      FROM due WHERE b.id = due.id
    RETURNING b.*
  )
  SELECT c.id, c.tenant_id, c.channel_id, s.kind, s.status, c.listing_id, c.kind, c.attempts,
         l.inventory_item_id, l.enabled, l.status, l.remote_product_id, l.remote_variant_id,
         l.remote_inventory_item_id, l.pushed_hash,
         CASE WHEN l.enabled AND storefront_item_listed(i) AND storefront_tenant_listed(i.tenant_id)
              THEN 1 ELSE 0 END
    FROM claimed c
    JOIN channel_listings l ON l.id = c.listing_id
    JOIN sales_channels s ON s.id = c.channel_id
    JOIN inventory_items i ON i.id = l.inventory_item_id
$$;
REVOKE ALL ON FUNCTION public.channel_outbox_claim(integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_outbox_claim(integer, uuid) TO service_role;

-- How one claimed row ended. p_result: 'sent' (the channel took it),
-- 'skipped' (nothing to send), 'ended' (nothing to send and the listing is
-- over), 'wait' (not sent, look again later — not a try), 'failed' (sent and
-- refused or no answer — a try). p_remote = the channel's ids after an
-- upsert. Gives up 24 h after the first try, 7 days after the row was made
-- whatever happened, or when p_give_up.
CREATE OR REPLACE FUNCTION public.channel_outbox_done(
  p_id uuid, p_result text, p_error text, p_retry_seconds integer, p_give_up boolean,
  p_remote jsonb, p_pushed_hash text, p_pushed_quantity integer
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_b   channel_outbox%ROWTYPE;
  v_err text := left(NULLIF(btrim(COALESCE(p_error, '')), ''), 500);
  v_out text;
BEGIN
  IF p_result NOT IN ('sent', 'skipped', 'ended', 'wait', 'failed') THEN
    RAISE EXCEPTION 'bad_result' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_b FROM channel_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_b.done_at IS NOT NULL OR v_b.failed_at IS NOT NULL THEN
    RETURN 'gone';
  END IF;

  IF p_result IN ('sent', 'skipped', 'ended') THEN
    IF p_result = 'sent' THEN
      UPDATE channel_listings SET
        status = CASE v_b.kind WHEN 'end_listing' THEN 'ended' WHEN 'upsert_product' THEN 'live' ELSE status END,
        remote_product_id = COALESCE(p_remote ->> 'product_id', remote_product_id),
        remote_variant_id = COALESCE(p_remote ->> 'variant_id', remote_variant_id),
        remote_inventory_item_id = COALESCE(p_remote ->> 'inventory_item_id', remote_inventory_item_id),
        pushed_hash = CASE WHEN v_b.kind = 'upsert_product' THEN p_pushed_hash ELSE pushed_hash END,
        pushed_quantity = CASE WHEN v_b.kind = 'end_listing' THEN 0 ELSE COALESCE(p_pushed_quantity, pushed_quantity) END,
        last_pushed_at = now(), last_error = NULL, last_error_at = NULL
       WHERE id = v_b.listing_id;
      UPDATE sales_channels SET last_ok_at = now() WHERE id = v_b.channel_id;
      -- Created while staff removed it (the upsert was already out): end it.
      IF v_b.kind = 'upsert_product' THEN
        INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
        SELECT l.tenant_id, l.channel_id, l.id, 'end_listing' FROM channel_listings l
         WHERE l.id = v_b.listing_id AND NOT l.enabled
        ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
        DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now();
      END IF;
    ELSIF p_result = 'ended' THEN
      UPDATE channel_listings SET status = 'ended' WHERE id = v_b.listing_id AND status IN ('pending', 'error');
    END IF;
    IF v_b.requeued_at IS NOT NULL AND v_b.claimed_at IS NOT NULL AND v_b.requeued_at > v_b.claimed_at THEN
      -- A newer change came while this one was out: send again (from the
      -- state of now), never mark done.
      UPDATE channel_outbox SET claimed_at = NULL, claimed_until = NULL, next_try_at = now(), last_error = NULL
       WHERE id = p_id;
      RETURN 'again';
    END IF;
    UPDATE channel_outbox SET done_at = now(), claimed_until = NULL, last_error = NULL WHERE id = p_id;
    RETURN 'done';
  END IF;

  IF p_result = 'failed' THEN
    v_b.attempts := v_b.attempts + 1;
    v_b.first_tried_at := COALESCE(v_b.first_tried_at, now());
  END IF;
  IF COALESCE(p_give_up, false)
     OR (v_b.first_tried_at IS NOT NULL AND v_b.first_tried_at < now() - interval '24 hours')
     OR v_b.created_at < now() - interval '7 days' THEN
    UPDATE channel_outbox SET attempts = v_b.attempts, first_tried_at = v_b.first_tried_at,
           failed_at = now(), claimed_until = NULL, last_error = COALESCE(v_err, 'given_up')
     WHERE id = p_id;
    UPDATE channel_listings SET status = CASE WHEN status = 'pending' THEN 'error' ELSE status END,
           last_error = COALESCE(v_err, 'given_up'), last_error_at = now()
     WHERE id = v_b.listing_id;
    v_out := 'failed';
  ELSE
    UPDATE channel_outbox SET attempts = v_b.attempts, first_tried_at = v_b.first_tried_at,
           claimed_at = NULL, claimed_until = NULL, last_error = v_err,
           next_try_at = now() + make_interval(secs => GREATEST(5, LEAST(COALESCE(p_retry_seconds, 60), 86400)))
     WHERE id = p_id;
    v_out := 'retry';
  END IF;
  IF p_result = 'failed' THEN
    UPDATE channel_listings SET last_error = COALESCE(v_err, 'failed'), last_error_at = now() WHERE id = v_b.listing_id;
    UPDATE sales_channels SET last_error = COALESCE(v_err, 'failed'), last_error_at = now() WHERE id = v_b.channel_id;
  END IF;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_outbox_done(uuid, text, text, integer, boolean, jsonb, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_outbox_done(uuid, text, text, integer, boolean, jsonb, text, integer) TO service_role;

-- ── 6. An order: book it, or Needs attention — never half ─────────────────
CREATE OR REPLACE FUNCTION public.channel_order_try_book(p_order_id uuid)
RETURNS TABLE(o_status text, o_sale_id uuid, o_reason text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_o        channel_orders%ROWTYPE;
  v_ch       sales_channels%ROWTYPE;
  v_label    text;
  v_problems jsonb := '[]'::jsonb;
  v_reason   text;
  v_ids      uuid[];
  v_lines    numeric(18,4);
  v_line_tax numeric(18,4);
  v_tax_ok   boolean;
  v_taxable  numeric(18,4);
  v_customer uuid;
  v_banned   boolean := false;
  v_phone    text;
  v_email    text;
  v_first    text;
  v_last     text;
  v_sale     uuid;
  v_type     uuid;
  v_note     text;
  r          record;
BEGIN
  SELECT * INTO v_o FROM channel_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_o.status = 'sale_created' THEN
    RETURN QUERY SELECT v_o.status, v_o.sale_id, NULL::text;
    RETURN;
  END IF;
  SELECT * INTO v_ch FROM sales_channels WHERE id = v_o.channel_id;
  v_label := CASE v_ch.kind WHEN 'shopify' THEN 'Shopify' ELSE 'WooCommerce' END;

  -- Lines → pieces by SKU (the shop's SKU is unique), then lock them in id order.
  UPDATE channel_order_items ci SET inventory_item_id = i.id
    FROM inventory_items i
   WHERE ci.order_id = p_order_id AND i.tenant_id = v_o.tenant_id
     AND ci.sku IS NOT NULL AND i.sku = ci.sku;
  UPDATE channel_order_items SET inventory_item_id = NULL
   WHERE order_id = p_order_id AND (sku IS NULL OR NOT EXISTS (
     SELECT 1 FROM inventory_items i WHERE i.tenant_id = v_o.tenant_id AND i.sku = channel_order_items.sku));
  SELECT array_agg(DISTINCT inventory_item_id ORDER BY inventory_item_id) INTO v_ids
    FROM channel_order_items WHERE order_id = p_order_id AND inventory_item_id IS NOT NULL;
  IF v_ids IS NOT NULL THEN
    PERFORM 1 FROM inventory_items WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
  END IF;

  -- Every check, every line: the list says all that is wrong, the first is the reason.
  IF v_o.currency <> 'USD' THEN
    v_problems := v_problems || jsonb_build_object('reason', 'currency', 'currency', v_o.currency);
  END IF;
  IF ROUND(v_o.total, 2) <= 0 THEN
    v_problems := v_problems || jsonb_build_object('reason', 'zero_total');
  END IF;
  SELECT COALESCE(SUM(ROUND(quantity * unit_price - line_discount, 2)), 0),
         COALESCE(SUM(tax), 0), bool_and(tax IS NOT NULL)
    INTO v_lines, v_line_tax, v_tax_ok
    FROM channel_order_items WHERE order_id = p_order_id;
  IF NOT EXISTS (SELECT 1 FROM channel_order_items WHERE order_id = p_order_id)
     OR EXISTS (SELECT 1 FROM channel_order_items WHERE order_id = p_order_id
                 AND quantity * unit_price - line_discount < 0)
     OR v_lines <> ROUND(v_o.items_total, 2)
     OR ROUND(v_o.items_total, 2) - ROUND(v_o.discount_total, 2) + ROUND(v_o.shipping_total, 2)
        + ROUND(v_o.tax_total, 2) <> ROUND(v_o.total, 2)
     OR v_o.discount_total > v_o.items_total THEN
    v_problems := v_problems || jsonb_build_object('reason', 'totals_mismatch', 'lines', v_lines,
      'items_total', v_o.items_total, 'discount', v_o.discount_total, 'shipping', v_o.shipping_total,
      'tax', v_o.tax_total, 'total', v_o.total);
  END IF;

  FOR r IN
    SELECT ci.position, ci.sku, ci.quantity, ci.unit_price, ci.line_discount, ci.inventory_item_id,
           i.status::text AS item_status, i.reserved_order_id, i.deleted_at, i.consignor_id,
           i.consignment_min_price,
           (i.id IS NOT NULL AND storefront_item_listed(i) AND storefront_tenant_listed(i.tenant_id)) AS listed,
           EXISTS (SELECT 1 FROM channel_listings l WHERE l.channel_id = v_o.channel_id
                    AND l.inventory_item_id = i.id AND l.enabled) AS on_channel,
           COUNT(*) OVER (PARTITION BY ci.inventory_item_id) AS same_piece,
           (SELECT s.sale_number FROM sale_items si JOIN sales s ON s.id = si.sale_id
             WHERE si.inventory_item_id = i.id AND si.deleted_at IS NULL AND s.deleted_at IS NULL
               AND s.status <> 'voided' ORDER BY s.created_at DESC LIMIT 1) AS sold_on,
           (SELECT COALESCE(s.completed_at, s.created_at) FROM sale_items si JOIN sales s ON s.id = si.sale_id
             WHERE si.inventory_item_id = i.id AND si.deleted_at IS NULL AND s.deleted_at IS NULL
               AND s.status <> 'voided' ORDER BY s.created_at DESC LIMIT 1) AS sold_at
      FROM channel_order_items ci
      LEFT JOIN inventory_items i ON i.id = ci.inventory_item_id
     WHERE ci.order_id = p_order_id
     ORDER BY ci.position
  LOOP
    IF r.inventory_item_id IS NULL THEN
      v_problems := v_problems || jsonb_build_object('reason', 'unlinked_line', 'position', r.position, 'sku', r.sku);
    ELSIF r.same_piece > 1 THEN
      v_problems := v_problems || jsonb_build_object('reason', 'duplicate_piece', 'position', r.position, 'sku', r.sku);
    ELSIF r.quantity <> 1 THEN
      v_problems := v_problems || jsonb_build_object('reason', 'quantity', 'position', r.position, 'sku', r.sku, 'quantity', r.quantity);
    ELSIF r.deleted_at IS NOT NULL OR r.item_status <> 'available' OR r.reserved_order_id IS NOT NULL THEN
      v_problems := v_problems || jsonb_build_object('reason', 'not_available', 'position', r.position, 'sku', r.sku,
        'status', CASE WHEN r.deleted_at IS NOT NULL THEN 'deleted'
                       WHEN r.reserved_order_id IS NOT NULL THEN 'reserved' ELSE r.item_status END,
        'sale_number', CASE WHEN r.item_status IN ('sold', 'held') THEN r.sold_on END,
        'sold_at', CASE WHEN r.item_status IN ('sold', 'held') THEN r.sold_at END);
    ELSIF NOT r.listed THEN
      v_problems := v_problems || jsonb_build_object('reason', 'not_published', 'position', r.position, 'sku', r.sku);
    ELSIF NOT r.on_channel THEN
      v_problems := v_problems || jsonb_build_object('reason', 'not_listed', 'position', r.position, 'sku', r.sku);
    ELSIF r.consignor_id IS NOT NULL AND r.consignment_min_price IS NOT NULL
          AND ROUND(r.unit_price - r.line_discount, 2)
              - (CASE WHEN v_o.items_total > 0
                      THEN ROUND(v_o.discount_total * ROUND(r.unit_price - r.line_discount, 2) / v_o.items_total, 2)
                      ELSE 0 END)
              < r.consignment_min_price THEN
      v_problems := v_problems || jsonb_build_object('reason', 'below_consignment_floor', 'position', r.position, 'sku', r.sku);
    END IF;
  END LOOP;

  -- The customer: by email, then phone (like online_order_settle). A banned
  -- one cannot be refused — the order is paid — so a manager looks at it.
  v_email := NULLIF(lower(btrim(COALESCE(v_o.contact_email, ''))), '');
  v_phone := NULLIF(regexp_replace(COALESCE(v_o.contact_phone, ''), '\D', '', 'g'), '');
  IF v_email IS NOT NULL THEN
    SELECT c.id, c.is_banned INTO v_customer, v_banned FROM customers c
     WHERE c.tenant_id = v_o.tenant_id AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
       AND lower(c.email) = v_email
     ORDER BY c.created_at LIMIT 1;
  END IF;
  IF v_customer IS NULL AND v_phone IS NOT NULL THEN
    SELECT c.id, c.is_banned INTO v_customer, v_banned FROM customers c
     WHERE c.tenant_id = v_o.tenant_id AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
       AND right(regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g'), 10) = right(v_phone, 10)
     ORDER BY c.created_at LIMIT 1;
  END IF;
  IF COALESCE(v_banned, false) THEN
    v_problems := v_problems || jsonb_build_object('reason', 'banned_customer', 'customer_id', v_customer);
  END IF;

  IF jsonb_array_length(v_problems) > 0 THEN
    v_reason := v_problems -> 0 ->> 'reason';
    UPDATE channel_orders SET status = 'needs_attention', attention_reason = v_reason,
           attention_detail = v_problems, customer_id = v_customer
     WHERE id = p_order_id;
    RETURN QUERY SELECT 'needs_attention'::text, NULL::uuid, v_reason;
    RETURN;
  END IF;

  -- Book it. Any refusal below rolls the whole sale back (sub-block).
  BEGIN
    IF v_customer IS NULL AND (v_email IS NOT NULL OR v_phone IS NOT NULL) THEN
      v_first := NULLIF(split_part(btrim(COALESCE(v_o.contact_name, '')), ' ', 1), '');
      v_last  := NULLIF(btrim(substr(btrim(COALESCE(v_o.contact_name, '')), length(COALESCE(v_first, '')) + 1)), '');
      INSERT INTO customers (tenant_id, first_name, last_name, email, phone, language, comm_preference)
      VALUES (v_o.tenant_id, COALESCE(v_first, split_part(COALESCE(v_email, v_label), '@', 1)), COALESCE(v_last, '-'),
              v_email, v_o.contact_phone, 'en',
              (CASE WHEN v_email IS NOT NULL THEN 'email' ELSE 'sms' END)::comm_preference)
      RETURNING id INTO v_customer;
    END IF;

    v_note := v_label || ' order ' || COALESCE(v_o.remote_order_number, v_o.remote_order_id);
    v_taxable := ROUND(v_o.items_total, 2) + ROUND(v_o.shipping_total, 2) - ROUND(v_o.discount_total, 2);

    INSERT INTO sales (
      tenant_id, register_session_id, sale_kind, status, channel, customer_id,
      subtotal, tax_amount, tax_rate, discount_amount, total, paid_total, returned_total,
      notes, is_locked, tax_exempt
    ) VALUES (
      v_o.tenant_id, NULL, 'retail', 'open', v_ch.kind, v_customer,
      ROUND(v_o.items_total, 2) + ROUND(v_o.shipping_total, 2), ROUND(v_o.tax_total, 2),
      CASE WHEN v_taxable > 0 THEN LEAST(ROUND(ROUND(v_o.tax_total, 2) / v_taxable, 4), 0.9999) ELSE 0 END,
      ROUND(v_o.discount_total, 2), ROUND(v_o.total, 2), 0, 0,
      v_note, FALSE, FALSE
    )
    RETURNING id INTO v_sale;

    -- The consignment floor trigger checks each line here. A line's own tax
    -- is kept only when the channel gave every line's and they add up to the
    -- order's tax (returns then refund a line's own tax; else a share).
    INSERT INTO sale_items (sale_id, tenant_id, inventory_item_id, description, quantity,
                            unit_price, line_discount, line_total, position, returned_qty, tax_amount)
    SELECT v_sale, v_o.tenant_id, ci.inventory_item_id, left(ci.title, 500), 1,
           ROUND(ci.unit_price, 2), ROUND(ci.line_discount, 2),
           ROUND(ci.unit_price - ci.line_discount, 2), ci.position, 0,
           CASE WHEN v_tax_ok AND ROUND(v_line_tax, 2) = ROUND(v_o.tax_total, 2) THEN ROUND(ci.tax, 2) END
      FROM channel_order_items ci WHERE ci.order_id = p_order_id
     ORDER BY ci.position;
    IF ROUND(v_o.shipping_total, 2) > 0 THEN
      INSERT INTO sale_items (sale_id, tenant_id, inventory_item_id, description, quantity,
                              unit_price, line_discount, line_total, position, returned_qty, tax_amount)
      VALUES (v_sale, v_o.tenant_id, NULL, 'Shipping', 1, ROUND(v_o.shipping_total, 2), 0,
              ROUND(v_o.shipping_total, 2), 1000, 0,
              CASE WHEN v_tax_ok AND ROUND(v_line_tax, 2) = ROUND(v_o.tax_total, 2) THEN 0 END);
    END IF;

    UPDATE inventory_items SET status = 'sold' WHERE id = ANY (v_ids) AND tenant_id = v_o.tenant_id;

    -- The shop's "Shopify" / "WooCommerce" payment type (base 'other', made
    -- OFF so it is never offered at the counter). Not drawer money: the
    -- sale's channel keeps it out of loadDrawerCash.
    SELECT pt.id INTO v_type FROM payment_types pt
     WHERE pt.tenant_id = v_o.tenant_id AND lower(btrim(pt.name)) = lower(v_label) AND pt.base = 'other'
     LIMIT 1;
    IF v_type IS NULL AND NOT EXISTS (SELECT 1 FROM payment_types pt
        WHERE pt.tenant_id = v_o.tenant_id AND lower(btrim(pt.name)) = lower(v_label)) THEN
      INSERT INTO payment_types (tenant_id, name, base, ask_reference, is_active, position)
      VALUES (v_o.tenant_id, v_label, 'other', false, false, 1000)
      RETURNING id INTO v_type;
    END IF;

    INSERT INTO sale_payments (sale_id, tenant_id, amount, payment_method, card_present_status,
                               notes, performed_by, payment_type_id, payment_reference)
    VALUES (v_sale, v_o.tenant_id, ROUND(v_o.total, 2), 'other', 'not_used',
            v_note, NULL, v_type, left(COALESCE(v_o.remote_order_number, v_o.remote_order_id), 80));
    UPDATE sales SET paid_total = ROUND(v_o.total, 2) WHERE id = v_sale;

    -- Completion: consignment accrual + market data, as at the counter.
    PERFORM sale_complete(v_o.tenant_id, v_sale, NULL);

    UPDATE channel_orders SET status = 'sale_created', sale_id = v_sale, customer_id = v_customer,
           attention_reason = NULL, attention_detail = NULL
     WHERE id = p_order_id;
  EXCEPTION WHEN OTHERS THEN
    UPDATE channel_orders SET status = 'needs_attention', attention_reason = 'sale_refused',
           attention_detail = jsonb_build_array(jsonb_build_object('reason', 'sale_refused', 'error', left(SQLERRM, 300))),
           customer_id = NULL
     WHERE id = p_order_id;
    RETURN QUERY SELECT 'needs_attention'::text, NULL::uuid, 'sale_refused'::text;
    RETURN;
  END;

  RETURN QUERY SELECT 'sale_created'::text, v_sale, NULL::text;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_order_try_book(uuid) FROM PUBLIC, anon, authenticated;

-- p_order (normalized by the adapter, src/lib/channels/ingest.ts):
-- { remote_order_id, number, created_at, currency, contact: {name, email, phone},
--   items_total, discount, shipping, tax, total,
--   lines: [{ remote_line_id, sku, title, quantity, unit_price, line_discount, tax }] }
-- Amounts are decimal strings. The same event twice → the first answer,
-- o_duplicate true; another event of an order already taken → the same.
CREATE OR REPLACE FUNCTION public.channel_order_ingest(
  p_tenant_id uuid, p_channel_id uuid, p_remote_event_id text, p_topic text, p_raw_body text, p_order jsonb
) RETURNS TABLE(o_order_id uuid, o_status text, o_sale_id uuid, o_reason text, o_duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_event  uuid;
  v_order  uuid;
  v_remote text := NULLIF(btrim(COALESCE(p_order ->> 'remote_order_id', '')), '');
  v_ex     channel_orders%ROWTYPE;
  v_res    record;
BEGIN
  PERFORM 1 FROM sales_channels WHERE id = p_channel_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'channel_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_remote IS NULL OR jsonb_typeof(p_order -> 'lines') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'bad_order' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_order -> 'lines') > 200 THEN
    RAISE EXCEPTION 'bad_order' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO channel_events (tenant_id, channel_id, remote_event_id, topic, raw_body)
  VALUES (p_tenant_id, p_channel_id, btrim(p_remote_event_id), btrim(p_topic), p_raw_body)
  ON CONFLICT (channel_id, remote_event_id) DO NOTHING
  RETURNING id INTO v_event;

  IF v_event IS NULL THEN
    -- The same delivery again: answer what the first one did.
    SELECT * INTO v_ex FROM channel_orders WHERE channel_id = p_channel_id AND remote_order_id = v_remote;
    RETURN QUERY SELECT v_ex.id, v_ex.status, v_ex.sale_id, v_ex.attention_reason, true;
    RETURN;
  END IF;

  INSERT INTO channel_orders (
    tenant_id, channel_id, event_id, remote_order_id, remote_order_number, remote_created_at,
    contact_name, contact_email, contact_phone, currency,
    items_total, discount_total, shipping_total, tax_total, total
  ) VALUES (
    p_tenant_id, p_channel_id, v_event, v_remote,
    left(NULLIF(btrim(COALESCE(p_order ->> 'number', '')), ''), 80),
    NULLIF(p_order ->> 'created_at', '')::timestamptz,
    left(NULLIF(btrim(COALESCE(p_order #>> '{contact,name}', '')), ''), 200),
    left(NULLIF(btrim(COALESCE(p_order #>> '{contact,email}', '')), ''), 320),
    left(NULLIF(btrim(COALESCE(p_order #>> '{contact,phone}', '')), ''), 40),
    upper(COALESCE(NULLIF(btrim(p_order ->> 'currency'), ''), 'USD')),
    (p_order ->> 'items_total')::numeric, (p_order ->> 'discount')::numeric,
    (p_order ->> 'shipping')::numeric, (p_order ->> 'tax')::numeric, (p_order ->> 'total')::numeric
  )
  ON CONFLICT (channel_id, remote_order_id) DO NOTHING
  RETURNING id INTO v_order;

  IF v_order IS NULL THEN
    -- Another event about an order already taken (orders/updated…): never a second sale.
    SELECT * INTO v_ex FROM channel_orders WHERE channel_id = p_channel_id AND remote_order_id = v_remote;
    UPDATE channel_events SET processed_at = now(), outcome = 'duplicate_order' WHERE id = v_event;
    RETURN QUERY SELECT v_ex.id, v_ex.status, v_ex.sale_id, v_ex.attention_reason, true;
    RETURN;
  END IF;

  INSERT INTO channel_order_items (tenant_id, order_id, position, remote_line_id, sku, title,
                                   quantity, unit_price, line_discount, tax)
  SELECT p_tenant_id, v_order, (e.ord - 1)::int,
         left(NULLIF(btrim(COALESCE(e.l ->> 'remote_line_id', '')), ''), 255),
         left(NULLIF(btrim(COALESCE(e.l ->> 'sku', '')), ''), 100),
         left(COALESCE(NULLIF(btrim(COALESCE(e.l ->> 'title', '')), ''), '(no title)'), 500),
         (e.l ->> 'quantity')::int, (e.l ->> 'unit_price')::numeric,
         COALESCE(NULLIF(e.l ->> 'line_discount', '')::numeric, 0),
         NULLIF(e.l ->> 'tax', '')::numeric
    FROM jsonb_array_elements(p_order -> 'lines') WITH ORDINALITY AS e(l, ord);

  SELECT * INTO v_res FROM channel_order_try_book(v_order);
  UPDATE channel_events SET processed_at = now(),
         outcome = CASE WHEN v_res.o_status = 'sale_created' THEN 'sale_created' ELSE 'needs_attention' END
   WHERE id = v_event;
  RETURN QUERY SELECT v_order, v_res.o_status, v_res.o_sale_id, v_res.o_reason, false;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_order_ingest(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_order_ingest(uuid, uuid, text, text, text, jsonb) TO service_role;

-- Needs attention → staff: "Try again" (after fixing what was wrong) or
-- "Mark handled" (refunded on the channel, or rung by hand).
CREATE OR REPLACE FUNCTION public.channel_order_retry(p_tenant_id uuid, p_order_id uuid)
RETURNS TABLE(o_status text, o_sale_id uuid, o_reason text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM 1 FROM channel_orders WHERE id = p_order_id AND tenant_id = p_tenant_id AND status = 'needs_attention';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_waiting' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY SELECT * FROM channel_order_try_book(p_order_id);
END;
$$;
REVOKE ALL ON FUNCTION public.channel_order_retry(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_order_retry(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.channel_order_resolve(p_tenant_id uuid, p_order_id uuid, p_user_id uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_note IS NULL OR char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = 'P0001';
  END IF;
  UPDATE channel_orders SET status = 'ignored', resolved_at = now(), resolved_by = p_user_id, resolved_note = v_note
   WHERE id = p_order_id AND tenant_id = p_tenant_id AND status = 'needs_attention';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_waiting' USING ERRCODE = 'P0001';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_order_resolve(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_order_resolve(uuid, uuid, uuid, text) TO service_role;

-- ── 7. The add-on code 'channel' ──────────────────────────────────────────
ALTER TABLE public.billing_addon_prices DROP CONSTRAINT IF EXISTS billing_addon_prices_code_check;
ALTER TABLE public.billing_addon_prices ADD CONSTRAINT billing_addon_prices_code_check
  CHECK (code = 'website' OR code = 'channel' OR code ~ '^style:[a-z0-9-]{1,40}$');

NOTIFY pgrst, 'reload schema';
