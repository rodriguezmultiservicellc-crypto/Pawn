-- 0276 — Sales channels C2: Shopify (Eddy, 2026-12-16; plan
-- docs/superpowers/plans/2026-12-16-shopify-woocommerce.md; rule 73). C1
-- (patches/0275) built the shared layer; this adds what the Shopify adapter
-- needs in the database. No RLS policy is added or changed: every table here
-- keeps RLS on with NO policy (service role after the app's check).
--
-- 1. sales_channels: the token's clock (tokens themselves stay in the Vault —
--    kinds shopify_access_token / shopify_refresh_token), a refresh lease so
--    two servers never refresh the same token at once (Shopify rotates the
--    refresh token), the Online Store publication the products are published
--    to, the scopes the shop granted, and the nightly check's report.
--    One Shopify store is connected to ONE Sol shop at a time (unique index
--    on the domain while not disconnected): a webhook names its shop by
--    domain, so two Sol shops on one Shopify store would be ambiguous.
--
-- 2. channel_listings: one remote product per listing of a channel (unique),
--    so link-by-SKU can never point two pieces at one Shopify product.
--
-- 3. channel_outbox_claim also answers the quantity LAST SENT
--    (pushed_quantity): Shopify's inventorySetQuantities compares it before
--    it writes (compare-and-swap, `changeFromQuantity`) — a count changed on
--    Shopify (an order Sol has not received yet) is never overwritten upward.
--
-- 4. channel_orders: channel_cancelled_at / channel_refunded_at — Shopify
--    said the order was cancelled / refunded. Nothing is undone by itself
--    (rule 73: staff run the Sol return); the order list shows it.
--
-- 5. channel_event_apply(): every non-order webhook (orders/cancelled,
--    refunds/create, products/delete, app/uninstalled, the privacy topics)
--    is stored raw in channel_events (UNIQUE per channel + delivery id, so a
--    repeat does nothing) and its one database effect applied.
--
-- 6. channel_listings_link(): "Link existing products by SKU" — a Shopify
--    product whose SKU is a Sol piece the public view shows becomes that
--    piece's listing (live, remote ids, Shopify's count as the last sent
--    quantity), then an upsert is queued: Sol is the master, its text, price
--    and count replace Shopify's. Never guessed: exact SKU only, one variant.
--
-- 7. channel_outbox_queue(): the nightly check queues a quantity push for a
--    listing whose Shopify count is not what Sol sent.

-- ── 1. sales_channels ─────────────────────────────────────────────────────
ALTER TABLE public.sales_channels
  ADD COLUMN IF NOT EXISTS token_expires_at          timestamptz,
  ADD COLUMN IF NOT EXISTS refresh_expires_at        timestamptz,
  ADD COLUMN IF NOT EXISTS token_refresh_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS publication_ref           text
    CHECK (publication_ref IS NULL OR char_length(publication_ref) <= 255),
  ADD COLUMN IF NOT EXISTS granted_scopes            text
    CHECK (granted_scopes IS NULL OR char_length(granted_scopes) <= 1000),
  ADD COLUMN IF NOT EXISTS reconciled_at             timestamptz,
  ADD COLUMN IF NOT EXISTS reconcile_report          jsonb;

-- A Shopify domain is the shop's *.myshopify.com host, lower case.
ALTER TABLE public.sales_channels DROP CONSTRAINT IF EXISTS sales_channels_shopify_domain;
ALTER TABLE public.sales_channels ADD CONSTRAINT sales_channels_shopify_domain
  CHECK (kind <> 'shopify' OR shop_domain IS NULL
         OR shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$');

CREATE UNIQUE INDEX IF NOT EXISTS sales_channels_domain_live
  ON public.sales_channels (kind, shop_domain)
  WHERE status <> 'disconnected' AND shop_domain IS NOT NULL;

-- ── 2. channel_listings ───────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS channel_listings_remote_product
  ON public.channel_listings (channel_id, remote_product_id)
  WHERE remote_product_id IS NOT NULL;

-- ── 3. channel_outbox_claim answers pushed_quantity ───────────────────────
DROP FUNCTION IF EXISTS public.channel_outbox_claim(integer, uuid);
CREATE FUNCTION public.channel_outbox_claim(p_limit integer, p_tenant_id uuid DEFAULT NULL)
RETURNS TABLE(
  o_id uuid, o_tenant_id uuid, o_channel_id uuid, o_channel_kind text, o_channel_status text,
  o_listing_id uuid, o_kind text, o_attempts integer, o_item_id uuid, o_enabled boolean,
  o_listing_status text, o_remote_product_id text, o_remote_variant_id text,
  o_remote_inventory_item_id text, o_pushed_hash text, o_quantity integer,
  o_pushed_quantity integer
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
              THEN 1 ELSE 0 END,
         l.pushed_quantity
    FROM claimed c
    JOIN channel_listings l ON l.id = c.listing_id
    JOIN sales_channels s ON s.id = c.channel_id
    JOIN inventory_items i ON i.id = l.inventory_item_id
$$;
REVOKE ALL ON FUNCTION public.channel_outbox_claim(integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_outbox_claim(integer, uuid) TO service_role;

-- ── 4. channel_orders: what Shopify said afterwards ───────────────────────
ALTER TABLE public.channel_orders
  ADD COLUMN IF NOT EXISTS channel_cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS channel_refunded_at  timestamptz;

ALTER TABLE public.channel_events DROP CONSTRAINT IF EXISTS channel_events_outcome_check;
ALTER TABLE public.channel_events ADD CONSTRAINT channel_events_outcome_check
  CHECK (outcome IN ('sale_created', 'needs_attention', 'duplicate_order', 'recorded'));

-- ── 5. Every other webhook ────────────────────────────────────────────────
-- p_effect: 'order_cancelled' | 'order_refunded' (p_ref = the remote order
-- id), 'product_deleted' (p_ref = the remote product id), 'none' (stored
-- only: app/uninstalled — the app does the rest —, privacy requests, …).
-- Answers whether this delivery was new (a repeat changes nothing).
CREATE OR REPLACE FUNCTION public.channel_event_apply(
  p_tenant_id uuid, p_channel_id uuid, p_remote_event_id text, p_topic text, p_raw_body text,
  p_effect text, p_ref text
) RETURNS TABLE(o_new boolean, o_affected integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_event uuid;
  v_ref   text := NULLIF(btrim(COALESCE(p_ref, '')), '');
  v_n     integer := 0;
BEGIN
  IF p_effect NOT IN ('order_cancelled', 'order_refunded', 'product_deleted', 'none') THEN
    RAISE EXCEPTION 'bad_effect' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM sales_channels WHERE id = p_channel_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'channel_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO channel_events (tenant_id, channel_id, remote_event_id, topic, raw_body, processed_at, outcome)
  VALUES (p_tenant_id, p_channel_id, btrim(p_remote_event_id), btrim(p_topic), p_raw_body, now(), 'recorded')
  ON CONFLICT (channel_id, remote_event_id) DO NOTHING
  RETURNING id INTO v_event;
  IF v_event IS NULL THEN
    RETURN QUERY SELECT false, 0;
    RETURN;
  END IF;

  IF p_effect = 'order_cancelled' AND v_ref IS NOT NULL THEN
    UPDATE channel_orders SET channel_cancelled_at = COALESCE(channel_cancelled_at, now())
     WHERE channel_id = p_channel_id AND tenant_id = p_tenant_id AND remote_order_id = v_ref;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  ELSIF p_effect = 'order_refunded' AND v_ref IS NOT NULL THEN
    UPDATE channel_orders SET channel_refunded_at = COALESCE(channel_refunded_at, now())
     WHERE channel_id = p_channel_id AND tenant_id = p_tenant_id AND remote_order_id = v_ref;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  ELSIF p_effect = 'product_deleted' AND v_ref IS NOT NULL THEN
    -- Deleted on Shopify: the listing is over (staff publish again to make a
    -- new product); pending work for it is dropped.
    UPDATE channel_outbox b SET done_at = now(), claimed_until = NULL, last_error = 'deleted_on_channel'
      FROM channel_listings l
     WHERE b.listing_id = l.id AND l.channel_id = p_channel_id AND l.remote_product_id = v_ref
       AND b.done_at IS NULL AND b.failed_at IS NULL;
    UPDATE channel_listings SET
           enabled = false, removed_at = COALESCE(removed_at, now()), status = 'ended',
           remote_product_id = NULL, remote_variant_id = NULL, remote_inventory_item_id = NULL,
           pushed_hash = NULL, pushed_quantity = NULL,
           last_error = 'deleted_on_channel', last_error_at = now()
     WHERE channel_id = p_channel_id AND tenant_id = p_tenant_id AND remote_product_id = v_ref;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN QUERY SELECT true, v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_event_apply(uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_event_apply(uuid, uuid, text, text, text, text, text) TO service_role;

-- ── 6. Link existing products by SKU ──────────────────────────────────────
-- p_links: [{ sku, product_id, variant_id, inventory_item_id, quantity }]
-- (from the shop's Shopify catalog, one-variant products only — the app
-- leaves the rest out and lists them). Answers per SKU what happened:
-- linked | already | not_for_sale | not_found | taken (that Shopify product
-- is already another piece's listing).
CREATE OR REPLACE FUNCTION public.channel_listings_link(
  p_tenant_id uuid, p_channel_id uuid, p_links jsonb, p_user_id uuid
) RETURNS TABLE(o_sku text, o_result text, o_item_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  r        record;
  v_item   inventory_items%ROWTYPE;
  v_ok     boolean;
  v_l      channel_listings%ROWTYPE;
  v_lid    uuid;
BEGIN
  PERFORM 1 FROM sales_channels
   WHERE id = p_channel_id AND tenant_id = p_tenant_id AND status <> 'disconnected';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'channel_not_connected' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_links) IS DISTINCT FROM 'array' OR jsonb_array_length(p_links) > 500 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN
    SELECT NULLIF(btrim(e ->> 'sku'), '') AS sku,
           NULLIF(btrim(e ->> 'product_id'), '') AS product_id,
           NULLIF(btrim(e ->> 'variant_id'), '') AS variant_id,
           NULLIF(btrim(e ->> 'inventory_item_id'), '') AS inv_id,
           CASE WHEN (e ->> 'quantity') ~ '^-?\d{1,9}$' THEN (e ->> 'quantity')::int END AS qty
      FROM jsonb_array_elements(p_links) e
  LOOP
    IF r.sku IS NULL OR r.product_id IS NULL OR r.variant_id IS NULL OR r.inv_id IS NULL THEN
      CONTINUE;
    END IF;
    SELECT * INTO v_item FROM inventory_items i
     WHERE i.tenant_id = p_tenant_id AND i.sku = r.sku AND i.deleted_at IS NULL
     LIMIT 1;
    IF NOT FOUND THEN
      RETURN QUERY SELECT r.sku, 'not_found'::text, NULL::uuid;
      CONTINUE;
    END IF;
    v_ok := storefront_item_listed(v_item) AND storefront_tenant_listed(p_tenant_id);
    IF NOT v_ok THEN
      RETURN QUERY SELECT r.sku, 'not_for_sale'::text, v_item.id;
      CONTINUE;
    END IF;
    PERFORM 1 FROM channel_listings
     WHERE channel_id = p_channel_id AND remote_product_id = r.product_id AND inventory_item_id <> v_item.id;
    IF FOUND THEN
      RETURN QUERY SELECT r.sku, 'taken'::text, v_item.id;
      CONTINUE;
    END IF;
    SELECT * INTO v_l FROM channel_listings WHERE channel_id = p_channel_id AND inventory_item_id = v_item.id;
    IF FOUND AND v_l.enabled AND v_l.remote_product_id IS NOT NULL THEN
      RETURN QUERY SELECT r.sku, 'already'::text, v_item.id;
      CONTINUE;
    END IF;

    INSERT INTO channel_listings AS l (tenant_id, channel_id, inventory_item_id, status,
                                      remote_product_id, remote_variant_id, remote_inventory_item_id,
                                      pushed_quantity, published_by)
    VALUES (p_tenant_id, p_channel_id, v_item.id, 'live', r.product_id, r.variant_id, r.inv_id,
            CASE WHEN r.qty >= 0 THEN r.qty END, p_user_id)
    ON CONFLICT (channel_id, inventory_item_id) DO UPDATE
       SET enabled = true, removed_at = NULL, removed_by = NULL, status = 'live',
           remote_product_id = EXCLUDED.remote_product_id, remote_variant_id = EXCLUDED.remote_variant_id,
           remote_inventory_item_id = EXCLUDED.remote_inventory_item_id,
           pushed_quantity = EXCLUDED.pushed_quantity, pushed_hash = NULL,
           published_at = now(), published_by = EXCLUDED.published_by,
           last_error = NULL, last_error_at = NULL
    RETURNING l.id INTO v_lid;

    -- Sol is the master: its text, price, photos and count go out now.
    INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
    VALUES (p_tenant_id, p_channel_id, v_lid, 'upsert_product')
    ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
    DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now();

    RETURN QUERY SELECT r.sku, 'linked'::text, v_item.id;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_listings_link(uuid, uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_listings_link(uuid, uuid, jsonb, uuid) TO service_role;

-- ── 7. The nightly check queues a push ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.channel_outbox_queue(
  p_tenant_id uuid, p_channel_id uuid, p_listing_ids uuid[], p_kind text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_n integer := 0;
BEGIN
  IF p_kind NOT IN ('upsert_product', 'set_quantity') THEN
    RAISE EXCEPTION 'bad_kind' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(array_length(p_listing_ids, 1), 0) > 500 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;
  WITH q AS (
    INSERT INTO channel_outbox AS x (tenant_id, channel_id, listing_id, kind)
    SELECT l.tenant_id, l.channel_id, l.id, p_kind FROM channel_listings l
      JOIN sales_channels s ON s.id = l.channel_id AND s.status <> 'disconnected'
     WHERE l.tenant_id = p_tenant_id AND l.channel_id = p_channel_id
       AND l.id = ANY (COALESCE(p_listing_ids, '{}')) AND l.status = 'live'
       AND l.remote_product_id IS NOT NULL
    ON CONFLICT (listing_id, kind) WHERE done_at IS NULL AND failed_at IS NULL
    DO UPDATE SET next_try_at = LEAST(x.next_try_at, now()), requeued_at = now()
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_n FROM q;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.channel_outbox_queue(uuid, uuid, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_outbox_queue(uuid, uuid, uuid[], text) TO service_role;

NOTIFY pgrst, 'reload schema';
