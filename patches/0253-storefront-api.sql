-- 0253 — Storefront API v1, phase A: tokens, reads, quote, checkout, cancel
-- (Eddy, 2026-12-15; contract agreed with the Tocoloro website session; plan
-- docs/superpowers/plans/2026-12-16-storefront-api-v1.md).
--
-- A shop's own website reads Sol's public catalog and hands checkout to Sol
-- through /api/storefront/v1, server to server. Sol stays the master: the
-- price is online_order_quote(), the reserve online_order_reserve() /
-- online_order_reserve_zelle(), the sale online_order_settle() — this patch
-- adds a second door into them, nothing else.
--
-- 1. storefront_sites — a shop's website: hosts, order / product page
--    templates. Soft-deleted only; tenant never changes.
-- 2. storefront_tokens — the SHA-256 of each API token (never the token),
--    its last 4 characters, revoked once, never edited, never deleted.
-- 3. storefront_idempotency — POST /checkout answers by Idempotency-Key, 24 h.
-- 4. storefront_rate_windows — requests per token per bucket per minute.
--    1-4: RLS on, NO policy, nothing granted to a sign-in. The service role
--    reads and writes them after the token check (API) or requireOwner
--    (Settings → Online store → Websites).
-- 5. online_orders.source gains 'site' + storefront_site_id — written ONLY by
--    storefront_reserve() (guard, flag app.storefront_reserve), never changed.
-- 6. Functions, service_role only: storefront_authenticate,
--    storefront_items_page, storefront_quote, storefront_reserve,
--    storefront_idem_claim / _finish / _release; and the two CHECK helpers.
--
-- Rollback (only while no online_orders row has source 'site'): DROP the
-- nine storefront_* functions; DROP TRIGGER trg_online_orders_site_guard ON
-- online_orders; DROP FUNCTION online_orders_site_guard; ALTER TABLE
-- online_orders DROP CONSTRAINT online_orders_site_source, DROP COLUMN
-- storefront_site_id; restore online_orders_source_check to
-- CHECK (source IN ('store', 'live')); DROP TABLE storefront_rate_windows,
-- storefront_idempotency, storefront_tokens, storefront_sites (their
-- triggers and guard functions go with DROP FUNCTION storefront_sites_guard,
-- storefront_tokens_guard).
-- ============================================================================

-- CHECK helpers ---------------------------------------------------------------
-- Also cleanSiteInput() in src/lib/storefront/sites.ts — change both.
CREATE OR REPLACE FUNCTION public.storefront_hosts_ok(p_hosts TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(cardinality(p_hosts), 0) BETWEEN 1 AND 5
     AND NOT EXISTS (SELECT 1 FROM unnest(p_hosts) h
                      WHERE h IS NULL OR h !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')
     AND (SELECT count(DISTINCT h) FROM unnest(p_hosts) h) = cardinality(p_hosts)
$$;

-- https://<one of the hosts>/…, the placeholder exactly once, ≤ 300 characters.
CREATE OR REPLACE FUNCTION public.storefront_template_ok(p_template TEXT, p_hosts TEXT[], p_placeholder TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_template IS NOT NULL
     AND length(p_template) <= 300
     AND p_template ~ '^https://[a-z0-9.-]+/'
     AND substring(p_template FROM '^https://([a-z0-9.-]+)/') = ANY (p_hosts)
     AND position('#' IN p_template) = 0
     AND (length(p_template) - length(replace(p_template, p_placeholder, ''))) = length(p_placeholder)
$$;

-- 1. Sites ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_sites (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES public.tenants(id),
  name                  TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  hosts                 TEXT[] NOT NULL CHECK (public.storefront_hosts_ok(hosts)),
  order_page_template   TEXT NOT NULL,
  product_page_template TEXT,
  created_by            UUID NOT NULL REFERENCES auth.users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at            TIMESTAMPTZ,
  deleted_by            UUID REFERENCES auth.users(id),
  CONSTRAINT storefront_sites_order_template CHECK (public.storefront_template_ok(order_page_template, hosts, '{token}')),
  CONSTRAINT storefront_sites_product_template CHECK (
    product_page_template IS NULL OR public.storefront_template_ok(product_page_template, hosts, '{sku}')),
  CONSTRAINT storefront_sites_deleted CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_storefront_sites_tenant
  ON public.storefront_sites (tenant_id, created_at) WHERE deleted_at IS NULL;
ALTER TABLE public.storefront_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_sites FROM anon, authenticated;

-- Never hard-deleted; deleted once (stamped here) and then frozen; its shop
-- and author never change.
CREATE OR REPLACE FUNCTION public.storefront_sites_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'storefront_site_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL OR NEW.deleted_by IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_site_bad_start' USING ERRCODE = 'P0001';
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'storefront_site_deleted' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.deleted_by IS NOT NULL THEN
    NEW.deleted_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_sites_guard ON public.storefront_sites;
CREATE TRIGGER trg_storefront_sites_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.storefront_sites
  FOR EACH ROW EXECUTE FUNCTION public.storefront_sites_guard();

-- 2. Tokens -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  site_id      UUID NOT NULL REFERENCES public.storefront_sites(id),
  -- SHA-256 (hex) of the whole token "sf_live_…". The token itself is never stored.
  token_hash   TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_hint   TEXT NOT NULL CHECK (token_hint ~ '^[A-Za-z0-9_-]{4}$'),
  created_by   UUID NOT NULL REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  revoked_by   UUID REFERENCES auth.users(id),
  CONSTRAINT storefront_tokens_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_storefront_tokens_site ON public.storefront_tokens (site_id, created_at);
ALTER TABLE public.storefront_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_tokens FROM anon, authenticated;

-- Written once. The only changes: last_used_at moving forward, and revoked
-- once (revoked_by; the moment is stamped here). Never deleted.
CREATE OR REPLACE FUNCTION public.storefront_tokens_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'storefront_token_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL OR NEW.last_used_at IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_token_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storefront_sites s
                    WHERE s.id = NEW.site_id AND s.tenant_id = NEW.tenant_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'storefront_token_wrong_site' USING ERRCODE = 'P0001';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.site_id <> OLD.site_id
     OR NEW.token_hash <> OLD.token_hash OR NEW.token_hint <> OLD.token_hint
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (NEW.last_used_at IS DISTINCT FROM OLD.last_used_at
         AND (NEW.last_used_at IS NULL OR (OLD.last_used_at IS NOT NULL AND NEW.last_used_at < OLD.last_used_at))) THEN
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by THEN
      RAISE EXCEPTION 'storefront_token_revoked' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.revoked_by IS NOT NULL THEN
    NEW.revoked_at := now();
  ELSIF NEW.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_tokens_guard ON public.storefront_tokens;
CREATE TRIGGER trg_storefront_tokens_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.storefront_tokens
  FOR EACH ROW EXECUTE FUNCTION public.storefront_tokens_guard();

-- 3. Idempotency ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_idempotency (
  site_id         UUID NOT NULL REFERENCES public.storefront_sites(id),
  idem_key        TEXT NOT NULL CHECK (idem_key ~ '^[A-Za-z0-9_-]{8,100}$'),
  request_hash    TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  -- The order token made BEFORE the reserve: tells a dead first try (no order) from a live one.
  order_token     TEXT NOT NULL CHECK (length(order_token) BETWEEN 32 AND 100),
  state           TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done')),
  response_status INTEGER,
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, idem_key),
  CONSTRAINT storefront_idempotency_done CHECK (
    (state = 'done') = (response_status IS NOT NULL AND response_body IS NOT NULL))
);
ALTER TABLE public.storefront_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_idempotency FROM anon, authenticated;

-- 4. Rate windows -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_rate_windows (
  token_id     UUID NOT NULL REFERENCES public.storefront_tokens(id),
  bucket       TEXT NOT NULL CHECK (bucket IN ('read', 'write')),
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER NOT NULL CHECK (hits >= 1),
  PRIMARY KEY (token_id, bucket, window_start)
);
ALTER TABLE public.storefront_rate_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_rate_windows FROM anon, authenticated;

-- 5. Online orders from a website -----------------------------------------------
ALTER TABLE public.online_orders
  ADD COLUMN IF NOT EXISTS storefront_site_id UUID REFERENCES public.storefront_sites(id);
ALTER TABLE public.online_orders DROP CONSTRAINT IF EXISTS online_orders_source_check;
ALTER TABLE public.online_orders
  ADD CONSTRAINT online_orders_source_check CHECK (source IN ('store', 'live', 'site'));
ALTER TABLE public.online_orders DROP CONSTRAINT IF EXISTS online_orders_site_source;
ALTER TABLE public.online_orders
  ADD CONSTRAINT online_orders_site_source CHECK ((source = 'site') = (storefront_site_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_online_orders_site
  ON public.online_orders (storefront_site_id) WHERE storefront_site_id IS NOT NULL;

-- 'site' is written ONLY by storefront_reserve(): never inserted directly,
-- never changed afterwards, always to a live site of the order's own shop.
CREATE OR REPLACE FUNCTION public.online_orders_site_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.source = 'site' OR NEW.storefront_site_id IS NOT NULL THEN
      RAISE EXCEPTION 'online_order_source_frozen' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.source IS NOT DISTINCT FROM OLD.source
     AND NEW.storefront_site_id IS NOT DISTINCT FROM OLD.storefront_site_id THEN
    RETURN NEW;
  END IF;
  IF OLD.source = 'store' AND OLD.storefront_site_id IS NULL
     AND NEW.source = 'site' AND NEW.storefront_site_id IS NOT NULL
     AND current_setting('app.storefront_reserve', true) = 'on'
     AND EXISTS (SELECT 1 FROM storefront_sites s
                  WHERE s.id = NEW.storefront_site_id AND s.tenant_id = NEW.tenant_id AND s.deleted_at IS NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'online_order_source_frozen' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS trg_online_orders_site_guard ON public.online_orders;
CREATE TRIGGER trg_online_orders_site_guard
  BEFORE INSERT OR UPDATE OF source, storefront_site_id ON public.online_orders
  FOR EACH ROW EXECUTE FUNCTION public.online_orders_site_guard();

-- 6. Functions --------------------------------------------------------------------

-- The token check and the rate limit in one call. No row = unknown, revoked,
-- its site deleted, or its shop inactive / deleted. p_limit comes from
-- STOREFRONT_LIMITS (src/lib/storefront/validation.ts).
CREATE OR REPLACE FUNCTION public.storefront_authenticate(p_token_hash TEXT, p_bucket TEXT, p_limit INTEGER)
RETURNS TABLE (o_token_id UUID, o_site_id UUID, o_tenant_id UUID, o_allowed BOOLEAN, o_retry_after INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tok    storefront_tokens%ROWTYPE;
  v_window TIMESTAMPTZ := date_trunc('minute', now());
  v_hits   INTEGER;
BEGIN
  IF p_bucket NOT IN ('read', 'write') OR p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'storefront_bad_bucket' USING ERRCODE = 'P0001';
  END IF;
  SELECT k.* INTO v_tok
    FROM storefront_tokens k
    JOIN storefront_sites s ON s.id = k.site_id AND s.deleted_at IS NULL
    JOIN tenants t ON t.id = k.tenant_id AND t.is_active AND t.deleted_at IS NULL
   WHERE k.token_hash = p_token_hash AND k.revoked_at IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO storefront_rate_windows (token_id, bucket, window_start, hits)
  VALUES (v_tok.id, p_bucket, v_window, 1)
  ON CONFLICT (token_id, bucket, window_start) DO UPDATE SET hits = storefront_rate_windows.hits + 1
  RETURNING hits INTO v_hits;
  DELETE FROM storefront_rate_windows WHERE token_id = v_tok.id AND window_start < v_window - interval '5 minutes';

  IF v_tok.last_used_at IS NULL OR v_tok.last_used_at < now() - interval '1 minute' THEN
    UPDATE storefront_tokens SET last_used_at = now() WHERE id = v_tok.id;
  END IF;

  RETURN QUERY SELECT v_tok.id, v_tok.site_id, v_tok.tenant_id, v_hits <= p_limit,
    CASE WHEN v_hits <= p_limit THEN 0
         ELSE GREATEST(1, ceil(extract(epoch FROM (v_window + interval '1 minute' - now())))::INTEGER) END;
END;
$$;

-- One page of the shop's public catalog (the view IS the gate), newest
-- change first. changed_at = the piece's updated_at or the last time one of
-- its photos / stones was added or removed, so polling updated_since sees
-- photo changes. p_words: catalogSearchLiteral() output (ILIKE-escaped), the
-- store's own search. p_sku: one piece. Keyset: (p_after_at, p_after_sku).
-- serial_number is searched (like the store) and never returned.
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

-- The quote for skus: what online_order_reserve() would accept (in the
-- public catalog AND not under its consignment floor), priced by
-- online_order_quote() in id order — the order the reserve uses, so the
-- per-line tax split is the same. Reserves nothing.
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

-- The website's reserve: skus → pieces, then online_order_reserve() (card)
-- or online_order_reserve_zelle() UNCHANGED, then the order is marked as the
-- site's in the same transaction. A sku that is not a piece of this shop =
-- item_unavailable, like a piece that is not for sale.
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
  v_skus TEXT[];
  v_ids  UUID[];
  v_row  RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storefront_sites s
                  WHERE s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL) THEN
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

-- Idempotency-Key, atomically. o_state:
--   new          go ahead (the row is yours, pending)
--   replay       same body, answered before: o_status + o_body
--   conflict     same key, different body
--   in_progress  the first try is still running (or died AFTER reserving)
-- A pending row older than 2 minutes whose order does not exist died before
-- reserving: it is taken over (new). Rows older than 24 h are deleted here.
CREATE OR REPLACE FUNCTION public.storefront_idem_claim(p_site_id UUID, p_key TEXT, p_hash TEXT, p_order_token TEXT)
RETURNS TABLE (o_state TEXT, o_status INTEGER, o_body JSONB)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row storefront_idempotency%ROWTYPE;
BEGIN
  DELETE FROM storefront_idempotency WHERE site_id = p_site_id AND created_at < now() - interval '24 hours';

  INSERT INTO storefront_idempotency (site_id, idem_key, request_hash, order_token)
  VALUES (p_site_id, p_key, p_hash, p_order_token)
  ON CONFLICT (site_id, idem_key) DO NOTHING;
  IF FOUND THEN
    RETURN QUERY SELECT 'new'::TEXT, NULL::INTEGER, NULL::JSONB;
    RETURN;
  END IF;

  SELECT * INTO v_row FROM storefront_idempotency
   WHERE site_id = p_site_id AND idem_key = p_key FOR UPDATE;
  IF v_row.request_hash <> p_hash THEN
    RETURN QUERY SELECT 'conflict'::TEXT, NULL::INTEGER, NULL::JSONB;
  ELSIF v_row.state = 'done' THEN
    RETURN QUERY SELECT 'replay'::TEXT, v_row.response_status, v_row.response_body;
  ELSIF v_row.created_at > now() - interval '2 minutes'
        OR EXISTS (SELECT 1 FROM online_orders o WHERE o.public_token = v_row.order_token) THEN
    RETURN QUERY SELECT 'in_progress'::TEXT, NULL::INTEGER, NULL::JSONB;
  ELSE
    UPDATE storefront_idempotency SET created_at = now(), order_token = p_order_token
     WHERE site_id = p_site_id AND idem_key = p_key;
    RETURN QUERY SELECT 'new'::TEXT, NULL::INTEGER, NULL::JSONB;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.storefront_idem_finish(p_site_id UUID, p_key TEXT, p_status INTEGER, p_body JSONB)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE storefront_idempotency
     SET state = 'done', response_status = p_status, response_body = p_body
   WHERE site_id = p_site_id AND idem_key = p_key AND state = 'pending'
$$;

-- A 5xx answer is not kept: the same key may be tried again.
CREATE OR REPLACE FUNCTION public.storefront_idem_release(p_site_id UUID, p_key TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM storefront_idempotency WHERE site_id = p_site_id AND idem_key = p_key AND state = 'pending'
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_hosts_ok(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_template_ok(TEXT, TEXT[], TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sites_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tokens_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.online_orders_site_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_authenticate(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_claim(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_finish(UUID, TEXT, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_release(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_hosts_ok(TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_template_ok(TEXT, TEXT[], TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_authenticate(TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_claim(UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_finish(UUID, TEXT, INTEGER, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_release(UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
