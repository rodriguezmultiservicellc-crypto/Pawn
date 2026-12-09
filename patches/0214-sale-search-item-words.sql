-- 0214: the same search, a term may hold ALTERNATIVES ("anillo|ring") — Spanish
-- words also search their English words (Eddy, 2026-12-09; the app builds
-- them in src/lib/pos/item-search-words.ts). Everything else as 0213:
--
-- 0213: find a sale by what was sold (Eddy, 2026-12-09: "search also
-- through item details: karat, weight, color etc.").
--
-- sale_search_by_items(tenant, terms[], limit) returns the newest sales that
-- can still be returned (completed / partial_returned) having ONE live line
-- that matches EVERY term. A line is matched on its own description and, when
-- it came from inventory, the piece: SKU, description, karat ("14" also as
-- "14k"), metal ("gold" also as "yellow"), category, brand, model, serial,
-- finish, size, coating, and its stones (type, color, cut, clarity).
-- A term that is a weight ("8g", "8.0g", "8 grams") compares the weight as
-- a number (± 0.05 g) on the piece, else on the line — "8g" never matches 18.
--
-- Read-only, SECURITY INVOKER is not enough for the service-role caller to be
-- tenant-scoped, so the tenant is a required argument and the app calls it
-- with the admin client AFTER requirePermission (rule 10). Locked per rule 53.

CREATE OR REPLACE FUNCTION public.sale_search_by_items(
  p_tenant_id uuid,
  p_terms text[],
  p_limit integer DEFAULT 60
) RETURNS TABLE (sale_id uuid)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH terms AS (
    SELECT lower(btrim(t)) AS term,
           CASE WHEN btrim(t) ~* '^\d+(\.\d+)?\s*(g|gr|grs|gram|grams)$'
                THEN substring(btrim(t) FROM '^\d+(?:\.\d+)?')::numeric END AS grams
    FROM unnest(p_terms) AS t
    WHERE btrim(t) <> ''
    LIMIT 6
  ),
  lines AS (
    SELECT si.sale_id,
           s.created_at,
           COALESCE(ii.weight_grams, si.weight_grams) AS grams,
           lower(concat_ws(' ',
             si.description,
             ii.sku, ii.description,
             ii.karat, CASE WHEN ii.karat ~ '^\d+(\.\d+)?$' THEN ii.karat || 'k' END,
             replace(ii.metal::text, '_', ' '),
             CASE WHEN ii.metal::text = 'gold' THEN 'yellow' END,
             ii.category::text, ii.brand, ii.model, ii.serial_number,
             ii.finish, ii.jewelry_size, replace(ii.coating::text, '_', ' '),
             replace(si.metal_type::text, '_', ' '), si.purity::text,
             (SELECT string_agg(concat_ws(' ', st.stone_type, st.color, st.cut, st.clarity), ' ')
                FROM inventory_item_stones st
               WHERE st.item_id = ii.id AND st.deleted_at IS NULL)
           )) AS blob
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    LEFT JOIN inventory_items ii ON ii.id = si.inventory_item_id AND ii.tenant_id = si.tenant_id
    WHERE si.tenant_id = p_tenant_id
      AND si.deleted_at IS NULL
      AND s.tenant_id = p_tenant_id
      AND s.deleted_at IS NULL
      AND s.status IN ('completed', 'partial_returned')
  )
  SELECT l.sale_id
  FROM lines l
  WHERE EXISTS (SELECT 1 FROM terms)
    AND NOT EXISTS (
      SELECT 1 FROM terms t
      WHERE NOT (
        CASE WHEN t.grams IS NOT NULL
             THEN l.grams IS NOT NULL AND abs(l.grams - t.grams) <= 0.05
             ELSE EXISTS (
               SELECT 1 FROM unnest(string_to_array(t.term, '|')) AS alt
               WHERE alt <> '' AND strpos(l.blob, alt) > 0
             )
        END
      )
    )
  GROUP BY l.sale_id
  ORDER BY max(l.created_at) DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 60), 1), 200);
$$;

REVOKE ALL ON FUNCTION public.sale_search_by_items(uuid, text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sale_search_by_items(uuid, text[], integer) TO service_role;
