-- 0217: supplier catalog groundwork (Eddy, 2026-12-09 — the Quality Gold
-- brief: "separate supplier catalog table, per-store supplier connection,
-- generic file importer; the column mapping waits for the real file").
--
-- * supplier_connections  — a store's account with one supplier (Quality
--   Gold, …), tied to its `vendors` row (rule 38): account number, the
--   store's markup, the saved column mapping of the supplier's file. The data
--   is licensed to the STORE: nothing here is shared across tenants.
-- * supplier_catalog_items — the supplier's items, NEVER store inventory. A
--   piece becomes inventory only when it is ordered / received (receiving).
--   Cost is the supplier's; the customer price is cost + the store's markup
--   (computed in the app, never stored). Images are LINKS, never copies.
-- * supplier_catalog_imports — one row per file loaded (counts, problems).
--
-- All three: RLS on, NO policy — the app reads / writes with the service
-- role after requirePermission('inventory.supplier_catalog'). The loader and
-- the search run in the database (200,000+ rows: never read whole lists
-- through the API, which stops at 1,000).

-- ── connections ──────────────────────────────────────────────────────────
CREATE TABLE public.supplier_connections (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES public.tenants(id),
  vendor_id      uuid NOT NULL REFERENCES public.vendors(id),
  supplier       text NOT NULL CHECK (supplier IN ('quality_gold', 'other')),
  account_number text CHECK (account_number IS NULL OR length(account_number) <= 60),
  -- Percent over cost for the customer price: 100 = twice the cost.
  markup_pct     numeric(8,4) NOT NULL DEFAULT 0 CHECK (markup_pct >= 0 AND markup_pct <= 1000),
  -- The supplier file's columns → our fields, saved after the first import.
  column_map     jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(column_map) = 'object'),
  notes          text CHECK (notes IS NULL OR length(notes) <= 2000),
  is_active      boolean NOT NULL DEFAULT true,
  last_import_at timestamptz,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);
CREATE UNIQUE INDEX supplier_connections_vendor_uq
  ON public.supplier_connections (tenant_id, vendor_id) WHERE deleted_at IS NULL;
ALTER TABLE public.supplier_connections ENABLE ROW LEVEL SECURITY;

-- The vendor must be the same store's.
CREATE OR REPLACE FUNCTION public.supplier_connections_vendor_check()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vendors v WHERE v.id = NEW.vendor_id AND v.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'supplier_vendor_other_store';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id <> OLD.tenant_id OR NEW.vendor_id <> OLD.vendor_id) THEN
    RAISE EXCEPTION 'supplier_connection_frozen';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_supplier_connections_vendor
  BEFORE INSERT OR UPDATE ON public.supplier_connections
  FOR EACH ROW EXECUTE FUNCTION public.supplier_connections_vendor_check();

-- ── imports ──────────────────────────────────────────────────────────────
CREATE TABLE public.supplier_catalog_imports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id),
  connection_id uuid NOT NULL REFERENCES public.supplier_connections(id),
  file_name     text NOT NULL CHECK (length(file_name) <= 255),
  -- full: items missing from the file are marked discontinued at the end.
  -- update: only the rows in the file change (a stock / price update).
  kind          text NOT NULL CHECK (kind IN ('full', 'update')),
  status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished', 'failed')),
  rows_loaded   integer NOT NULL DEFAULT 0,
  inserted      integer NOT NULL DEFAULT 0,
  updated       integer NOT NULL DEFAULT 0,
  cost_changed  integer NOT NULL DEFAULT 0,
  discontinued  integer NOT NULL DEFAULT 0,
  rejected      integer NOT NULL DEFAULT 0,
  -- The first problems found (row number + reason), for the screen.
  problems      jsonb NOT NULL DEFAULT '[]'::jsonb,
  error         text,
  created_by    uuid,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
-- One running import per connection.
CREATE UNIQUE INDEX supplier_catalog_imports_running_uq
  ON public.supplier_catalog_imports (connection_id) WHERE status = 'running';
CREATE INDEX supplier_catalog_imports_conn_idx
  ON public.supplier_catalog_imports (connection_id, started_at DESC);
ALTER TABLE public.supplier_catalog_imports ENABLE ROW LEVEL SECURITY;

-- ── items ────────────────────────────────────────────────────────────────
CREATE TABLE public.supplier_catalog_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id),
  connection_id   uuid NOT NULL REFERENCES public.supplier_connections(id),
  style_number    text NOT NULL CHECK (length(style_number) BETWEEN 1 AND 80),
  description     text CHECK (description IS NULL OR length(description) <= 2000),
  category        text CHECK (category IS NULL OR length(category) <= 120),
  metal           text CHECK (metal IS NULL OR length(metal) <= 120),
  karat           text CHECK (karat IS NULL OR length(karat) <= 40),
  weight_grams    numeric(10,4) CHECK (weight_grams IS NULL OR weight_grams >= 0),
  dimensions      text CHECK (dimensions IS NULL OR length(dimensions) <= 255),
  cost            numeric(18,4) CHECK (cost IS NULL OR cost >= 0),
  msrp            numeric(18,4) CHECK (msrp IS NULL OR msrp >= 0),
  in_stock        boolean,
  stock_qty       integer CHECK (stock_qty IS NULL OR stock_qty >= 0),
  image_urls      text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(image_urls) <= 10),
  search_text     text GENERATED ALWAYS AS (
                    lower(style_number || ' ' || coalesce(description, '') || ' ' || coalesce(category, '')
                          || ' ' || coalesce(metal, '') || ' ' || coalesce(karat, ''))
                  ) STORED,
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  last_import_id  uuid REFERENCES public.supplier_catalog_imports(id),
  -- Set when a FULL import no longer lists it; cleared when it comes back.
  discontinued_at timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX supplier_catalog_items_style_uq
  ON public.supplier_catalog_items (connection_id, style_number);
CREATE INDEX supplier_catalog_items_tenant_idx
  ON public.supplier_catalog_items (tenant_id, connection_id);
CREATE INDEX supplier_catalog_items_search_trgm
  ON public.supplier_catalog_items USING GIN (search_text extensions.gin_trgm_ops);
ALTER TABLE public.supplier_catalog_items ENABLE ROW LEVEL SECURITY;

-- ── start an import ──────────────────────────────────────────────────────
-- An import left 'running' over an hour (closed tab) is failed first.
CREATE OR REPLACE FUNCTION public.supplier_catalog_import_start(
  p_tenant_id uuid, p_connection_id uuid, p_user_id uuid, p_file_name text, p_kind text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM supplier_connections c
                 WHERE c.id = p_connection_id AND c.tenant_id = p_tenant_id
                   AND c.deleted_at IS NULL AND c.is_active) THEN
    RAISE EXCEPTION 'supplier_connection_not_found';
  END IF;
  UPDATE supplier_catalog_imports
     SET status = 'failed', error = 'stopped (left running over an hour)', finished_at = now()
   WHERE connection_id = p_connection_id AND status = 'running'
     AND started_at < now() - interval '1 hour';
  IF EXISTS (SELECT 1 FROM supplier_catalog_imports
             WHERE connection_id = p_connection_id AND status = 'running') THEN
    RAISE EXCEPTION 'supplier_import_running';
  END IF;
  INSERT INTO supplier_catalog_imports (tenant_id, connection_id, file_name, kind, created_by)
  VALUES (p_tenant_id, p_connection_id, left(coalesce(nullif(btrim(p_file_name), ''), 'file'), 255), p_kind, p_user_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ── load one batch ───────────────────────────────────────────────────────
-- p_rows: [{style_number, description, category, metal, karat, weight_grams,
-- dimensions, cost, msrp, in_stock, stock_qty, image_urls[]}], already
-- checked by the app (mapSupplierRows). A style number twice in one batch
-- keeps the first. p_rejected / p_problems: what the app refused in it.
CREATE OR REPLACE FUNCTION public.supplier_catalog_load(
  p_tenant_id uuid, p_import_id uuid, p_rows jsonb,
  p_rejected integer DEFAULT 0, p_problems jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_conn uuid;
  v_ins integer := 0;
  v_upd integer := 0;
  v_cost integer := 0;
  v_n integer := 0;
BEGIN
  SELECT i.connection_id INTO v_conn FROM supplier_catalog_imports i
   WHERE i.id = p_import_id AND i.tenant_id = p_tenant_id AND i.status = 'running'
   FOR UPDATE;
  IF v_conn IS NULL THEN RAISE EXCEPTION 'supplier_import_not_running'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 5000 THEN
    RAISE EXCEPTION 'supplier_batch_bad';
  END IF;

  WITH src AS (
    SELECT DISTINCT ON (x.style_number) x.*
      FROM jsonb_to_recordset(p_rows) AS x(
        style_number text, description text, category text, metal text, karat text,
        weight_grams numeric, dimensions text, cost numeric, msrp numeric,
        in_stock boolean, stock_qty integer, image_urls text[])
     WHERE nullif(btrim(x.style_number), '') IS NOT NULL
     ORDER BY x.style_number
  ),
  prev AS (
    SELECT it.style_number, it.cost FROM supplier_catalog_items it
     WHERE it.connection_id = v_conn AND it.style_number IN (SELECT style_number FROM src)
  ),
  up AS (
    INSERT INTO supplier_catalog_items AS it (
      tenant_id, connection_id, style_number, description, category, metal, karat,
      weight_grams, dimensions, cost, msrp, in_stock, stock_qty, image_urls,
      last_import_id, first_seen_at, last_seen_at, updated_at)
    SELECT p_tenant_id, v_conn, s.style_number, s.description, s.category, s.metal, s.karat,
           round(s.weight_grams, 4), s.dimensions, round(s.cost, 4), round(s.msrp, 4),
           s.in_stock, s.stock_qty, coalesce(s.image_urls, '{}'::text[]),
           p_import_id, now(), now(), now()
      FROM src s
    ON CONFLICT (connection_id, style_number) DO UPDATE SET
      description = EXCLUDED.description, category = EXCLUDED.category,
      metal = EXCLUDED.metal, karat = EXCLUDED.karat,
      weight_grams = EXCLUDED.weight_grams, dimensions = EXCLUDED.dimensions,
      cost = EXCLUDED.cost, msrp = EXCLUDED.msrp,
      in_stock = EXCLUDED.in_stock, stock_qty = EXCLUDED.stock_qty,
      image_urls = EXCLUDED.image_urls,
      last_import_id = EXCLUDED.last_import_id, last_seen_at = now(),
      discontinued_at = NULL, updated_at = now()
    RETURNING (xmax = 0) AS inserted
  )
  SELECT (SELECT count(*) FILTER (WHERE inserted) FROM up),
         (SELECT count(*) FILTER (WHERE NOT inserted) FROM up),
         (SELECT count(*) FROM up),
         -- prev is the snapshot from before this batch: a cost that moved.
         (SELECT count(*) FROM src JOIN prev USING (style_number)
           WHERE round(src.cost, 4) IS DISTINCT FROM prev.cost)
    INTO v_ins, v_upd, v_n, v_cost;

  UPDATE supplier_catalog_imports SET
    rows_loaded = rows_loaded + v_n,
    inserted = inserted + v_ins,
    updated = updated + v_upd,
    cost_changed = cost_changed + v_cost,
    rejected = rejected + greatest(coalesce(p_rejected, 0), 0),
    problems = CASE WHEN jsonb_array_length(problems) >= 50 THEN problems
                    ELSE (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM (
                            SELECT e FROM jsonb_array_elements(problems || coalesce(p_problems, '[]'::jsonb)) e
                            LIMIT 50) t) END
  WHERE id = p_import_id;

  RETURN jsonb_build_object('loaded', v_n, 'inserted', v_ins, 'updated', v_upd, 'cost_changed', v_cost);
END $$;

-- ── finish ───────────────────────────────────────────────────────────────
-- A FULL import marks the items it did not list as discontinued. A failed
-- one (p_error) changes no item.
CREATE OR REPLACE FUNCTION public.supplier_catalog_import_finish(
  p_tenant_id uuid, p_import_id uuid, p_error text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r supplier_catalog_imports%ROWTYPE; v_disc integer := 0;
BEGIN
  SELECT * INTO r FROM supplier_catalog_imports
   WHERE id = p_import_id AND tenant_id = p_tenant_id AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'supplier_import_not_running'; END IF;

  IF p_error IS NOT NULL THEN
    UPDATE supplier_catalog_imports
       SET status = 'failed', error = left(p_error, 500), finished_at = now()
     WHERE id = p_import_id;
    RETURN jsonb_build_object('status', 'failed');
  END IF;

  IF r.kind = 'full' AND r.rows_loaded > 0 THEN
    UPDATE supplier_catalog_items
       SET discontinued_at = now(), updated_at = now()
     WHERE connection_id = r.connection_id
       AND discontinued_at IS NULL
       AND last_import_id IS DISTINCT FROM p_import_id;
    GET DIAGNOSTICS v_disc = ROW_COUNT;
  END IF;

  UPDATE supplier_catalog_imports
     SET status = 'finished', discontinued = v_disc, finished_at = now()
   WHERE id = p_import_id;
  UPDATE supplier_connections SET last_import_at = now() WHERE id = r.connection_id;
  RETURN jsonb_build_object('status', 'finished', 'discontinued', v_disc);
END $$;

-- ── search ───────────────────────────────────────────────────────────────
-- Every term must appear in the item's text (style number, description,
-- category, metal, karat). An exact style number comes first.
CREATE OR REPLACE FUNCTION public.supplier_catalog_search(
  p_tenant_id uuid, p_connection_id uuid, p_terms text[],
  p_in_stock_only boolean DEFAULT false, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0
) RETURNS TABLE (
  id uuid, connection_id uuid, style_number text, description text, category text,
  metal text, karat text, weight_grams numeric, dimensions text, cost numeric, msrp numeric,
  in_stock boolean, stock_qty integer, image_urls text[], discontinued_at timestamptz,
  last_seen_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH t AS (
    SELECT lower(btrim(x)) AS term FROM unnest(coalesce(p_terms, '{}'::text[])) x
     WHERE btrim(x) <> '' LIMIT 8
  )
  SELECT it.id, it.connection_id, it.style_number, it.description, it.category,
         it.metal, it.karat, it.weight_grams, it.dimensions, it.cost, it.msrp,
         it.in_stock, it.stock_qty, it.image_urls, it.discontinued_at, it.last_seen_at
    FROM supplier_catalog_items it
   WHERE it.tenant_id = p_tenant_id
     AND (p_connection_id IS NULL OR it.connection_id = p_connection_id)
     AND (NOT p_in_stock_only OR (it.discontinued_at IS NULL AND it.in_stock IS NOT FALSE AND coalesce(it.stock_qty, 1) > 0))
     AND NOT EXISTS (
       SELECT 1 FROM t
        WHERE strpos(it.search_text, t.term) = 0
     )
   ORDER BY (lower(it.style_number) = (SELECT min(term) FROM t) AND (SELECT count(*) FROM t) = 1) DESC,
            it.discontinued_at IS NOT NULL, it.style_number
   LIMIT LEAST(GREATEST(coalesce(p_limit, 50), 1), 200)
   OFFSET GREATEST(coalesce(p_offset, 0), 0);
$$;

-- Counts for the screen (one connection).
CREATE OR REPLACE FUNCTION public.supplier_catalog_counts(p_tenant_id uuid, p_connection_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'total', count(*),
    'in_stock', count(*) FILTER (WHERE discontinued_at IS NULL AND in_stock IS NOT FALSE AND coalesce(stock_qty, 1) > 0),
    'discontinued', count(*) FILTER (WHERE discontinued_at IS NOT NULL))
    FROM supplier_catalog_items
   WHERE tenant_id = p_tenant_id AND connection_id = p_connection_id;
$$;

-- Locked: service role only, after the app's permission check (rule 53).
REVOKE ALL ON FUNCTION public.supplier_catalog_import_start(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_catalog_load(uuid, uuid, jsonb, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_catalog_import_finish(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_catalog_search(uuid, uuid, text[], boolean, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_catalog_counts(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_connections_vendor_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_import_start(uuid, uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_load(uuid, uuid, jsonb, integer, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_import_finish(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_search(uuid, uuid, text[], boolean, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_counts(uuid, uuid) TO service_role;
