-- 0259 — Storefront API v1: which pieces each website shows, chosen in Sol
-- (Eddy, 2026-12-16: "the pieces with photos should be chosen in Sol";
-- request from the Tocoloro website session, T-1). Eddy's Jewelers has
-- ~3,400 public pieces and only a handful with photos.
--
-- 1. storefront_sites.pieces: 'all' (every public piece — what a site showed
--    before) | 'with_photos' (only public pieces with at least one photo that
--    is not deleted). Default 'all': nothing changes until the owner picks.
--    The list is also SITE_PIECES in src/lib/storefront/pieces.ts — change both.
-- 2. storefront_site_has_piece(pieces, item id): the ONE definition of "this
--    piece is in the site's set". Every read and sell path of the API and
--    every ping trigger use it. An unknown value is false (fails closed).
-- 3. The API honors it for the CALLING site:
--    - storefront_items_page(p_site_id, …)   new overload (GET /items,
--      updated_since included, and GET /items/{sku});
--    - storefront_sold_item(p_site_id, …)    the sold / reserved stub of
--      GET /items/{sku}, only for a piece in the set (else 404);
--    - storefront_quote(p_site_id, …)        new overload: outside the set =
--      listed in `unavailable`;
--    - storefront_reserve (same signature)   outside the set = item_unavailable
--      (POST /checkout answers 409 item_unavailable).
--    The OLD overloads of storefront_items_page / storefront_quote stay for
--    the app deployed before this patch (it does not send a site) and FAIL
--    CLOSED: they answer nothing / refuse when any live site of the shop shows
--    less than 'all'. Drop them in the next storefront patch once the app
--    that sends p_site_id is live everywhere.
-- 4. A change of `pieces` sends shop.changed to THAT site (row trigger, like
--    the style, 0256; caught → WARNING) and moves storefront_sites.updated_at
--    (the guard of 0253), which GET /shop reports in updated_at.
-- 5. Pings (0255's statement-level triggers, the same one-statement /
--    one-subtransaction / set-based rules): a site is told only about pieces
--    of its set. A photo statement that makes a piece enter a 'with_photos'
--    site's set sends item.available, one that makes it leave sends
--    item.unavailable { state: 'removed' }; otherwise item.changed as before.
--    A piece entering also shows in updated_since (changed_at moves with the
--    photo's created_at / deleted_at).
-- 6. storefront_site_piece_counts(tenant): how many public pieces each choice
--    shows (Settings → Online store → Websites).
-- Every new function: service_role only or none (rule 53). No new table, no
-- policy touched.
--
-- Rollback: DROP TRIGGER trg_storefront_site_pieces_events ON
-- storefront_sites; DROP FUNCTION storefront_site_pieces_events(),
-- storefront_items_page(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC,
-- TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER), storefront_quote(UUID, UUID,
-- TEXT[], TEXT, TEXT), storefront_sold_item(UUID, UUID, TEXT),
-- storefront_site_piece_counts(UUID); re-run 0253's storefront_items_page /
-- storefront_quote / storefront_reserve and 0255's
-- storefront_inventory_events / storefront_item_part_events; DROP FUNCTION
-- storefront_site_has_piece(TEXT, UUID); ALTER TABLE storefront_sites DROP
-- CONSTRAINT storefront_sites_pieces, DROP COLUMN pieces.
-- ============================================================================

-- 1. The column -------------------------------------------------------------------
ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS pieces TEXT NOT NULL DEFAULT 'all';
-- Also SITE_PIECES in src/lib/storefront/pieces.ts — change both.
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_pieces;
ALTER TABLE public.storefront_sites ADD CONSTRAINT storefront_sites_pieces
  CHECK (pieces IN ('all', 'with_photos'));

-- 2. The set ----------------------------------------------------------------------
-- Whether a piece is in a site's set. Listing (public_catalog_items) is NOT
-- part of it — callers read the public view or storefront_item_listed. A photo
-- counts while it is not deleted (as public_catalog_photos shows it).
CREATE OR REPLACE FUNCTION public.storefront_site_has_piece(p_pieces TEXT, p_item_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_pieces
    WHEN 'all' THEN true
    WHEN 'with_photos' THEN EXISTS (SELECT 1 FROM inventory_item_photos ph
                                     WHERE ph.item_id = p_item_id AND ph.deleted_at IS NULL)
    ELSE false END
$$;

-- 3. Reads ------------------------------------------------------------------------
-- 0253's page, for the calling site: its body plus the site's set. A site that
-- is not a live site of this shop gets nothing.
CREATE OR REPLACE FUNCTION public.storefront_items_page(
  p_site_id UUID, p_tenant_id UUID, p_sku TEXT, p_category TEXT, p_metal TEXT, p_words TEXT,
  p_min NUMERIC, p_max NUMERIC, p_since TIMESTAMPTZ, p_after_at TIMESTAMPTZ, p_after_sku TEXT, p_limit INTEGER)
RETURNS TABLE (
  o_id UUID, o_sku TEXT, o_description TEXT, o_online_description TEXT, o_category TEXT, o_brand TEXT,
  o_model TEXT, o_metal TEXT, o_karat TEXT, o_weight_grams NUMERIC, o_weight_dwt NUMERIC, o_list_price NUMERIC,
  o_condition TEXT, o_tiktok_url TEXT, o_instagram_url TEXT, o_created_at TIMESTAMPTZ, o_changed_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT x.* FROM (
    SELECT p.id, p.sku, p.description, NULLIF(btrim(p.online_description), ''), p.category::TEXT, p.brand,
           p.model, p.metal::TEXT, p.karat, p.weight_grams, p.weight_dwt, p.list_price,
           p.condition::TEXT, p.tiktok_url, p.instagram_url, p.created_at,
           GREATEST(
             p.updated_at,
             (SELECT max(GREATEST(ph.created_at, COALESCE(ph.deleted_at, ph.created_at)))
                FROM inventory_item_photos ph WHERE ph.item_id = p.id),
             (SELECT max(GREATEST(st.created_at, COALESCE(st.deleted_at, st.created_at)))
                FROM inventory_item_stones st WHERE st.item_id = p.id)
           ) AS changed_at
      FROM public_catalog_items p
      JOIN storefront_sites s ON s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL
     WHERE p.tenant_id = p_tenant_id
       AND storefront_site_has_piece(s.pieces, p.id)
       AND (p_sku IS NULL OR p.sku = p_sku)
       AND (p_category IS NULL OR p.category::TEXT = p_category)
       AND (p_metal IS NULL OR p.metal::TEXT = p_metal)
       AND (p_words IS NULL
            OR p.description ILIKE '%' || p_words || '%' OR p.brand ILIKE '%' || p_words || '%'
            OR p.model ILIKE '%' || p_words || '%' OR p.sku ILIKE '%' || p_words || '%'
            OR p.serial_number ILIKE '%' || p_words || '%')
       AND (p_min IS NULL OR p.list_price >= p_min)
       AND (p_max IS NULL OR p.list_price <= p_max)
  ) AS x (id, sku, description, online_description, category, brand, model, metal, karat, weight_grams,
          weight_dwt, list_price, condition, tiktok_url, instagram_url, created_at, changed_at)
  WHERE (p_since IS NULL OR x.changed_at >= p_since)
    AND (p_after_at IS NULL OR x.changed_at < p_after_at OR (x.changed_at = p_after_at AND x.sku > p_after_sku))
  ORDER BY x.changed_at DESC, x.sku ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 201)
$$;

-- The OLD page (0253, no site): its body, answering nothing while any live
-- site of the shop shows less than every public piece.
CREATE OR REPLACE FUNCTION public.storefront_items_page(
  p_tenant_id UUID, p_sku TEXT, p_category TEXT, p_metal TEXT, p_words TEXT,
  p_min NUMERIC, p_max NUMERIC, p_since TIMESTAMPTZ, p_after_at TIMESTAMPTZ, p_after_sku TEXT, p_limit INTEGER)
RETURNS TABLE (
  o_id UUID, o_sku TEXT, o_description TEXT, o_online_description TEXT, o_category TEXT, o_brand TEXT,
  o_model TEXT, o_metal TEXT, o_karat TEXT, o_weight_grams NUMERIC, o_weight_dwt NUMERIC, o_list_price NUMERIC,
  o_condition TEXT, o_tiktok_url TEXT, o_instagram_url TEXT, o_created_at TIMESTAMPTZ, o_changed_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT x.* FROM (
    SELECT p.id, p.sku, p.description, NULLIF(btrim(p.online_description), ''), p.category::TEXT, p.brand,
           p.model, p.metal::TEXT, p.karat, p.weight_grams, p.weight_dwt, p.list_price,
           p.condition::TEXT, p.tiktok_url, p.instagram_url, p.created_at,
           GREATEST(
             p.updated_at,
             (SELECT max(GREATEST(ph.created_at, COALESCE(ph.deleted_at, ph.created_at)))
                FROM inventory_item_photos ph WHERE ph.item_id = p.id),
             (SELECT max(GREATEST(st.created_at, COALESCE(st.deleted_at, st.created_at)))
                FROM inventory_item_stones st WHERE st.item_id = p.id)
           ) AS changed_at
      FROM public_catalog_items p
     WHERE p.tenant_id = p_tenant_id
       AND NOT EXISTS (SELECT 1 FROM storefront_sites ws
                        WHERE ws.tenant_id = p_tenant_id AND ws.deleted_at IS NULL AND ws.pieces <> 'all')
       AND (p_sku IS NULL OR p.sku = p_sku)
       AND (p_category IS NULL OR p.category::TEXT = p_category)
       AND (p_metal IS NULL OR p.metal::TEXT = p_metal)
       AND (p_words IS NULL
            OR p.description ILIKE '%' || p_words || '%' OR p.brand ILIKE '%' || p_words || '%'
            OR p.model ILIKE '%' || p_words || '%' OR p.sku ILIKE '%' || p_words || '%'
            OR p.serial_number ILIKE '%' || p_words || '%')
       AND (p_min IS NULL OR p.list_price >= p_min)
       AND (p_max IS NULL OR p.list_price <= p_max)
  ) AS x (id, sku, description, online_description, category, brand, model, metal, karat, weight_grams,
          weight_dwt, list_price, condition, tiktok_url, instagram_url, created_at, changed_at)
  WHERE (p_since IS NULL OR x.changed_at >= p_since)
    AND (p_after_at IS NULL OR x.changed_at < p_after_at OR (x.changed_at = p_after_at AND x.sku > p_after_sku))
  ORDER BY x.changed_at DESC, x.sku ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 201)
$$;

-- GET /items/{sku} of a piece no longer for sale: public_sold_items (the
-- view is the gate) for a piece in the calling site's set; nothing for a
-- piece the site never showed (404).
CREATE OR REPLACE FUNCTION public.storefront_sold_item(p_site_id UUID, p_tenant_id UUID, p_sku TEXT)
RETURNS TABLE (o_sku TEXT, o_description TEXT, o_category TEXT, o_metal TEXT, o_karat TEXT, o_sold BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT v.sku, v.description, v.category::TEXT, v.metal::TEXT, v.karat, v.sold
    FROM public_sold_items v
    JOIN storefront_sites s ON s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL
    JOIN inventory_items i ON i.tenant_id = v.tenant_id AND i.sku = v.sku AND i.deleted_at IS NULL
   WHERE v.tenant_id = p_tenant_id AND v.sku = p_sku
     AND storefront_site_has_piece(s.pieces, i.id)
   LIMIT 1
$$;

-- 4. Quote --------------------------------------------------------------------------
-- 0253's quote, for the calling site: a piece outside its set is listed in
-- `unavailable` like a piece that is not for sale.
CREATE OR REPLACE FUNCTION public.storefront_quote(
  p_site_id UUID, p_tenant_id UUID, p_skus TEXT[], p_fulfillment TEXT, p_ship_state TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pieces TEXT;
  v_skus   TEXT[];
  v_ids    UUID[];
  v_prices NUMERIC[];
  v_found  TEXT[];
  v_q      RECORD;
  v_lines  JSONB;
BEGIN
  SELECT s.pieces INTO v_pieces FROM storefront_sites s
   WHERE s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'storefront_site_gone' USING ERRCODE = 'P0001';
  END IF;
  IF p_fulfillment IS NULL OR p_fulfillment NOT IN ('pickup', 'ship') THEN
    RAISE EXCEPTION 'fulfillment_off' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT btrim(s) ORDER BY btrim(s)) INTO v_skus
    FROM unnest(p_skus) s WHERE s IS NOT NULL AND btrim(s) <> '';
  IF COALESCE(cardinality(v_skus), 0) = 0 OR cardinality(v_skus) > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(i.id ORDER BY i.id), array_agg(i.list_price ORDER BY i.id), array_agg(i.sku ORDER BY i.id)
    INTO v_ids, v_prices, v_found
    FROM public_catalog_items pci
    JOIN inventory_items i ON i.id = pci.id
   WHERE pci.tenant_id = p_tenant_id AND pci.sku = ANY (v_skus)
     AND storefront_site_has_piece(v_pieces, i.id)
     AND NOT (i.consignment_min_price IS NOT NULL AND ROUND(i.list_price, 2) < i.consignment_min_price);

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('lines', '[]'::jsonb, 'unavailable', to_jsonb(v_skus),
      'subtotal', 0, 'tax', 0, 'shipping', 0, 'total', 0, 'breakdown', NULL, 'exempt', NULL);
  END IF;

  SELECT * INTO v_q FROM online_order_quote(p_tenant_id, v_prices, p_fulfillment, p_ship_state);

  SELECT jsonb_agg(jsonb_build_object(
           'sku', i.sku, 'description', i.description, 'price', ROUND(i.list_price, 2),
           -- Per line only where the shop's tax lines split it (as the reserve stores it).
           'tax', CASE WHEN v_q.o_breakdown IS NOT NULL THEN v_q.o_line_tax[n.ord] END)
         ORDER BY n.ord)
    INTO v_lines
    FROM unnest(v_ids) WITH ORDINALITY AS n(id, ord)
    JOIN inventory_items i ON i.id = n.id;

  RETURN jsonb_build_object(
    'lines', v_lines,
    'unavailable', to_jsonb(ARRAY(SELECT s FROM unnest(v_skus) s WHERE NOT (s = ANY (v_found)) ORDER BY s)),
    'subtotal', v_q.o_subtotal, 'tax', v_q.o_tax, 'shipping', v_q.o_ship, 'total', v_q.o_total,
    'breakdown', v_q.o_breakdown, 'exempt', v_q.o_exempt);
END;
$$;

-- The OLD quote (0253, no site): refused while any live site of the shop
-- shows less than every public piece (fails closed), else 0253's body.
CREATE OR REPLACE FUNCTION public.storefront_quote(p_tenant_id UUID, p_skus TEXT[], p_fulfillment TEXT, p_ship_state TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_skus   TEXT[];
  v_ids    UUID[];
  v_prices NUMERIC[];
  v_found  TEXT[];
  v_q      RECORD;
  v_lines  JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM storefront_sites ws
              WHERE ws.tenant_id = p_tenant_id AND ws.deleted_at IS NULL AND ws.pieces <> 'all') THEN
    RAISE EXCEPTION 'storefront_site_pieces_need_site' USING ERRCODE = 'P0001';
  END IF;
  IF p_fulfillment IS NULL OR p_fulfillment NOT IN ('pickup', 'ship') THEN
    RAISE EXCEPTION 'fulfillment_off' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT btrim(s) ORDER BY btrim(s)) INTO v_skus
    FROM unnest(p_skus) s WHERE s IS NOT NULL AND btrim(s) <> '';
  IF COALESCE(cardinality(v_skus), 0) = 0 OR cardinality(v_skus) > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(i.id ORDER BY i.id), array_agg(i.list_price ORDER BY i.id), array_agg(i.sku ORDER BY i.id)
    INTO v_ids, v_prices, v_found
    FROM public_catalog_items pci
    JOIN inventory_items i ON i.id = pci.id
   WHERE pci.tenant_id = p_tenant_id AND pci.sku = ANY (v_skus)
     AND NOT (i.consignment_min_price IS NOT NULL AND ROUND(i.list_price, 2) < i.consignment_min_price);

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('lines', '[]'::jsonb, 'unavailable', to_jsonb(v_skus),
      'subtotal', 0, 'tax', 0, 'shipping', 0, 'total', 0, 'breakdown', NULL, 'exempt', NULL);
  END IF;

  SELECT * INTO v_q FROM online_order_quote(p_tenant_id, v_prices, p_fulfillment, p_ship_state);

  SELECT jsonb_agg(jsonb_build_object(
           'sku', i.sku, 'description', i.description, 'price', ROUND(i.list_price, 2),
           'tax', CASE WHEN v_q.o_breakdown IS NOT NULL THEN v_q.o_line_tax[n.ord] END)
         ORDER BY n.ord)
    INTO v_lines
    FROM unnest(v_ids) WITH ORDINALITY AS n(id, ord)
    JOIN inventory_items i ON i.id = n.id;

  RETURN jsonb_build_object(
    'lines', v_lines,
    'unavailable', to_jsonb(ARRAY(SELECT s FROM unnest(v_skus) s WHERE NOT (s = ANY (v_found)) ORDER BY s)),
    'subtotal', v_q.o_subtotal, 'tax', v_q.o_tax, 'shipping', v_q.o_ship, 'total', v_q.o_total,
    'breakdown', v_q.o_breakdown, 'exempt', v_q.o_exempt);
END;
$$;

-- 5. Reserve ------------------------------------------------------------------------
-- 0253's reserve (same signature): a sku outside the site's set =
-- item_unavailable, before anything is reserved.
CREATE OR REPLACE FUNCTION public.storefront_reserve(
  p_site_id UUID, p_tenant_id UUID, p_skus TEXT[], p_zelle BOOLEAN, p_token TEXT,
  p_name TEXT, p_email TEXT, p_phone TEXT, p_language TEXT, p_fulfillment TEXT,
  p_ship_line1 TEXT, p_ship_line2 TEXT, p_ship_city TEXT, p_ship_state TEXT, p_ship_postal TEXT)
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_total NUMERIC, o_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pieces TEXT;
  v_skus   TEXT[];
  v_ids    UUID[];
  v_row    RECORD;
BEGIN
  SELECT s.pieces INTO v_pieces FROM storefront_sites s
   WHERE s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'storefront_site_gone' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT btrim(s)) INTO v_skus FROM unnest(p_skus) s WHERE s IS NOT NULL AND btrim(s) <> '';
  IF COALESCE(cardinality(v_skus), 0) = 0 OR cardinality(v_skus) > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(i.id) INTO v_ids
    FROM inventory_items i
   WHERE i.tenant_id = p_tenant_id AND i.sku = ANY (v_skus) AND i.deleted_at IS NULL;
  IF COALESCE(cardinality(v_ids), 0) <> cardinality(v_skus) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_ids) AS u(id) WHERE NOT storefront_site_has_piece(v_pieces, u.id)) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;

  IF p_zelle THEN
    SELECT * INTO v_row FROM online_order_reserve_zelle(
      p_tenant_id, v_ids, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
      p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);
  ELSE
    SELECT * INTO v_row FROM online_order_reserve(
      p_tenant_id, v_ids, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
      p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);
  END IF;

  PERFORM set_config('app.storefront_reserve', 'on', true);
  UPDATE online_orders SET source = 'site', storefront_site_id = p_site_id
   WHERE id = v_row.o_order_id AND tenant_id = p_tenant_id;
  PERFORM set_config('app.storefront_reserve', 'off', true);

  RETURN QUERY SELECT v_row.o_order_id, v_row.o_order_number, v_row.o_total, v_row.o_expires_at;
END;
$$;

-- 6. Counts for Settings ----------------------------------------------------------
-- How many public pieces each choice shows right now.
CREATE OR REPLACE FUNCTION public.storefront_site_piece_counts(p_tenant_id UUID)
RETURNS TABLE (o_all BIGINT, o_with_photos BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*), count(*) FILTER (WHERE storefront_site_has_piece('with_photos', p.id))
    FROM public_catalog_items p
   WHERE p.tenant_id = p_tenant_id
$$;

-- 7. The setting changed: shop.changed to THAT site -----------------------------------
CREATE OR REPLACE FUNCTION public.storefront_site_pieces_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM storefront_enqueue(NEW.tenant_id, 'shop.changed', 'shop', '{}'::JSONB, NEW.id);
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_site_pieces_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_site_pieces_events ON public.storefront_sites;
CREATE TRIGGER trg_storefront_site_pieces_events
  AFTER UPDATE OF pieces ON public.storefront_sites
  FOR EACH ROW
  WHEN (OLD.pieces IS DISTINCT FROM NEW.pieces)
  EXECUTE FUNCTION public.storefront_site_pieces_events();

-- 8. Pings only about pieces of the site's set ----------------------------------------
-- 0255's body; every ping now also needs storefront_site_has_piece for its
-- site. A piece's photos do not change in an inventory_items statement, so its
-- set membership before and after is the same here. A hard DELETE still tells
-- every site (its photos may be gone with it; an extra "removed" is harmless).
CREATE OR REPLACE FUNCTION public.storefront_inventory_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    -- Cheapest gate first: no live site with a webhook anywhere = nothing to do.
    IF NOT EXISTS (SELECT 1 FROM storefront_sites WHERE deleted_at IS NULL AND webhook_url IS NOT NULL) THEN
      RETURN NULL;
    END IF;

    IF TG_OP = 'INSERT' THEN
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, n.sku)
             n.tenant_id, s.id, 'item.available', 'sku:' || n.sku, 'sku:' || n.sku, jsonb_build_object('sku', n.sku)
        FROM sf_new n
        JOIN storefront_sites s ON s.tenant_id = n.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE n.sku IS NOT NULL AND storefront_item_listed(n) AND storefront_tenant_listed(n.tenant_id)
         AND storefront_site_has_piece(s.pieces, n.id)
       ORDER BY s.id, n.sku
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;

    ELSIF TG_OP = 'DELETE' THEN
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, o.sku)
             o.tenant_id, s.id, 'item.unavailable', 'sku:' || o.sku, 'sku:' || o.sku,
             jsonb_build_object('sku', o.sku, 'state', 'removed')
        FROM sf_old o
        JOIN storefront_sites s ON s.tenant_id = o.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE o.sku IS NOT NULL AND storefront_item_listed(o) AND storefront_tenant_listed(o.tenant_id)
       ORDER BY s.id, o.sku
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;

    ELSE
      WITH shops AS (
        -- The shops of this statement that have a live site with a webhook AND are on the website.
        SELECT t.tenant_id
          FROM (SELECT DISTINCT n.tenant_id FROM sf_new n) t
         WHERE EXISTS (SELECT 1 FROM storefront_sites s
                        WHERE s.tenant_id = t.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL)
           AND storefront_tenant_listed(t.tenant_id)
      ), pairs AS (
        SELECT n.tenant_id, n.id AS item_id, o.sku AS old_sku, n.sku AS new_sku,
               storefront_item_listed(o) AS was_listed, storefront_item_listed(n) AS is_listed,
               n.deleted_at AS n_deleted_at, n.status AS n_status, n.reserved_order_id AS n_reserved,
               (n.description, n.online_description, n.category, n.brand, n.model, n.metal, n.karat,
                n.weight_grams, n.weight_dwt, n.list_price, n.condition, n.tiktok_url, n.instagram_url)
                 IS DISTINCT FROM
               (o.description, o.online_description, o.category, o.brand, o.model, o.metal, o.karat,
                o.weight_grams, o.weight_dwt, o.list_price, o.condition, o.tiktok_url, o.instagram_url) AS fields_changed
          FROM sf_new n
          JOIN sf_old o ON o.id = n.id
         WHERE n.tenant_id IN (SELECT tenant_id FROM shops)
      ), pings AS (
        SELECT p.tenant_id, p.item_id, 'item.unavailable'::TEXT AS type, p.old_sku AS sku,
               jsonb_build_object('sku', p.old_sku, 'state', CASE
                 WHEN p.new_sku IS DISTINCT FROM p.old_sku OR p.n_deleted_at IS NOT NULL THEN 'removed'
                 WHEN p.n_status = 'sold' THEN 'sold'
                 WHEN p.n_status = 'available' AND p.n_reserved IS NOT NULL THEN 'reserved'
                 ELSE 'removed' END) AS data,
               1 AS ord
          FROM pairs p
         WHERE p.was_listed AND (NOT p.is_listed OR p.new_sku IS DISTINCT FROM p.old_sku)
        UNION ALL
        SELECT p.tenant_id, p.item_id, 'item.available', p.new_sku, jsonb_build_object('sku', p.new_sku), 3
          FROM pairs p
         WHERE p.is_listed AND (NOT p.was_listed OR p.new_sku IS DISTINCT FROM p.old_sku)
        UNION ALL
        SELECT p.tenant_id, p.item_id, 'item.changed', p.new_sku, jsonb_build_object('sku', p.new_sku), 2
          FROM pairs p
         WHERE p.is_listed AND p.was_listed AND p.new_sku IS NOT DISTINCT FROM p.old_sku AND p.fields_changed
      )
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, g.sku)
             g.tenant_id, s.id, g.type, 'sku:' || g.sku, 'sku:' || g.sku, g.data
        FROM pings g
        JOIN storefront_sites s ON s.tenant_id = g.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE g.sku IS NOT NULL AND storefront_site_has_piece(s.pieces, g.item_id)
       ORDER BY s.id, g.sku, g.ord DESC
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_inventory_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;

-- Photos / stones of listed pieces, per site. For a site that shows every
-- piece, nothing changes (item.changed). A photo statement may move a piece
-- into or out of a 'with_photos' site's set: v_had = the pieces that had a
-- photo (not deleted) BEFORE the statement, worked out from the transition
-- tables (before = the rows the statement did not touch + sf_old). Then per
-- (site, piece): in before and after = item.changed; only after =
-- item.available; only before = item.unavailable { state: 'removed' }.
-- Still one statement, one subtransaction, one set-based insert.
CREATE OR REPLACE FUNCTION public.storefront_item_part_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_items  UUID[] := '{}';
  v_photos BOOLEAN := TG_TABLE_NAME = 'inventory_item_photos';
  v_had    UUID[] := '{}';
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM storefront_sites WHERE deleted_at IS NULL AND webhook_url IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_items || COALESCE(array_agg(DISTINCT n.item_id), '{}') INTO v_items FROM sf_new n;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      SELECT v_items || COALESCE(array_agg(DISTINCT o.item_id), '{}') INTO v_items FROM sf_old o;
    END IF;
    IF cardinality(v_items) = 0 THEN
      RETURN NULL;
    END IF;

    -- Only needed when a site shows less than every piece.
    IF v_photos AND EXISTS (SELECT 1 FROM storefront_sites
                             WHERE deleted_at IS NULL AND webhook_url IS NOT NULL AND pieces <> 'all') THEN
      IF TG_OP = 'INSERT' THEN
        SELECT COALESCE(array_agg(DISTINCT ph.item_id), '{}') INTO v_had
          FROM inventory_item_photos ph
         WHERE ph.item_id = ANY (v_items) AND ph.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM sf_new n WHERE n.id = ph.id);
      ELSIF TG_OP = 'UPDATE' THEN
        SELECT COALESCE(array_agg(DISTINCT b.item_id), '{}') INTO v_had
          FROM (SELECT ph.item_id FROM inventory_item_photos ph
                 WHERE ph.item_id = ANY (v_items) AND ph.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM sf_new n WHERE n.id = ph.id)
                UNION ALL
                SELECT o.item_id FROM sf_old o WHERE o.deleted_at IS NULL) b;
      ELSE
        SELECT COALESCE(array_agg(DISTINCT b.item_id), '{}') INTO v_had
          FROM (SELECT ph.item_id FROM inventory_item_photos ph
                 WHERE ph.item_id = ANY (v_items) AND ph.deleted_at IS NULL
                UNION ALL
                SELECT o.item_id FROM sf_old o WHERE o.deleted_at IS NULL) b;
      END IF;
    END IF;

    INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
    SELECT DISTINCT ON (m.site_id, m.sku)
           m.tenant_id, m.site_id,
           CASE WHEN m.now_in AND m.was_in THEN 'item.changed'
                WHEN m.now_in THEN 'item.available'
                ELSE 'item.unavailable' END,
           'sku:' || m.sku, 'sku:' || m.sku,
           CASE WHEN m.now_in THEN jsonb_build_object('sku', m.sku)
                ELSE jsonb_build_object('sku', m.sku, 'state', 'removed') END
      FROM (
        SELECT i.tenant_id, s.id AS site_id, i.sku,
               storefront_site_has_piece(s.pieces, i.id) AS now_in,
               CASE WHEN v_photos AND s.pieces = 'with_photos' THEN i.id = ANY (v_had)
                    ELSE storefront_site_has_piece(s.pieces, i.id) END AS was_in
          FROM inventory_items i
          JOIN storefront_sites s ON s.tenant_id = i.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
         WHERE i.id = ANY (v_items) AND i.sku IS NOT NULL
           AND storefront_item_listed(i) AND storefront_tenant_listed(i.tenant_id)
      ) m
     WHERE m.now_in OR m.was_in
     ORDER BY m.site_id, m.sku
    ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
    DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_item_part_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_site_has_piece(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_items_page(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sold_item(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_quote(UUID, UUID, TEXT[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_site_piece_counts(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_site_pieces_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_inventory_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_item_part_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_items_page(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_sold_item(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_quote(UUID, UUID, TEXT[], TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_site_piece_counts(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
