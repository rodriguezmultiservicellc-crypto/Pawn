-- 0215: Return an item takes a date range (Eddy, 2026-12-09: "add a date
-- range to look up through"). sale_search_by_items gets p_from / p_to: the
-- sale's day = completed_at (else created_at) in [p_from, p_to); the app
-- turns the shop's dates into those bounds in the shop's timezone. NULL = no
-- bound. The 0214 signature is dropped (one function, rule 53 locks again).

DROP FUNCTION IF EXISTS public.sale_search_by_items(uuid, text[], integer);

CREATE OR REPLACE FUNCTION public.sale_search_by_items(
  p_tenant_id uuid,
  p_terms text[],
  p_limit integer DEFAULT 60,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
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
      AND (p_from IS NULL OR COALESCE(s.completed_at, s.created_at) >= p_from)
      AND (p_to IS NULL OR COALESCE(s.completed_at, s.created_at) < p_to)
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

REVOKE ALL ON FUNCTION public.sale_search_by_items(uuid, text[], integer, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sale_search_by_items(uuid, text[], integer, timestamptz, timestamptz) TO service_role;
