-- 0218: add ONE supplier catalog item (Eddy, 2026-12-09: "import items for
-- now 1 by 1 — I give you the catalog number in the book"). The clerk types
-- the style number, may fill it from Quality Gold's PUBLIC product page (no
-- login, one item per press — rule 60), checks it, types the cost, saves.
--
-- supplier_catalog_item_save(tenant, connection, row) upserts that one row
-- like supplier_catalog_load does (a later file import updates the same
-- style number; a FULL file that does not list it marks it discontinued).
-- Service role only, after requirePermission (rule 53).

CREATE OR REPLACE FUNCTION public.supplier_catalog_item_save(
  p_tenant_id uuid, p_connection_id uuid, p_row jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s record;
  v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM supplier_connections c
                 WHERE c.id = p_connection_id AND c.tenant_id = p_tenant_id
                   AND c.deleted_at IS NULL AND c.is_active) THEN
    RAISE EXCEPTION 'supplier_connection_not_found';
  END IF;
  SELECT * INTO s FROM jsonb_to_record(p_row) AS x(
    style_number text, description text, category text, metal text, karat text,
    weight_grams numeric, dimensions text, cost numeric, msrp numeric,
    in_stock boolean, stock_qty integer, image_urls text[]);
  IF nullif(btrim(s.style_number), '') IS NULL THEN RAISE EXCEPTION 'supplier_item_no_style'; END IF;

  INSERT INTO supplier_catalog_items AS it (
    tenant_id, connection_id, style_number, description, category, metal, karat,
    weight_grams, dimensions, cost, msrp, in_stock, stock_qty, image_urls,
    first_seen_at, last_seen_at, updated_at)
  VALUES (p_tenant_id, p_connection_id, btrim(s.style_number), s.description, s.category, s.metal, s.karat,
          round(s.weight_grams, 4), s.dimensions, round(s.cost, 4), round(s.msrp, 4),
          s.in_stock, s.stock_qty, coalesce(s.image_urls, '{}'::text[]),
          now(), now(), now())
  ON CONFLICT (connection_id, style_number) DO UPDATE SET
    description = EXCLUDED.description, category = EXCLUDED.category,
    metal = EXCLUDED.metal, karat = EXCLUDED.karat,
    weight_grams = EXCLUDED.weight_grams, dimensions = EXCLUDED.dimensions,
    cost = EXCLUDED.cost, msrp = EXCLUDED.msrp,
    in_stock = EXCLUDED.in_stock, stock_qty = EXCLUDED.stock_qty,
    image_urls = EXCLUDED.image_urls,
    last_seen_at = now(), discontinued_at = NULL, updated_at = now()
  RETURNING it.id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.supplier_catalog_item_save(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_catalog_item_save(uuid, uuid, jsonb) TO service_role;
