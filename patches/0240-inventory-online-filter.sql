-- 0240 — Inventory list: "Online" filter (Eddy, 2026-12-14: "add a filter
-- to show only the online items").
--
-- "Online" has ONE definition: the view public_catalog_items, the allowlist
-- the public store reads (store on, available, priced, not hidden, not held
-- for an order, not a firearm — last defined in 0221). Both list modes ask
-- that view; neither repeats its rule.
--
-- 1. on_online_store(inventory_items): a computed field of inventory_items
--    for the per-piece list (PostgREST filter `on_online_store=is.true`).
--    SECURITY INVOKER: RLS on inventory_items still decides which rows the
--    caller sees; the view itself is already public.
--
-- 2. inventory_list_groups() gains p_online (default FALSE) for the grouped
--    list: only pieces that are in the view. The old 10-argument signature is
--    dropped in the same transaction (two overloads would make a named-
--    argument call ambiguous); a caller that sends the old ten arguments
--    still works through the default.
--
-- Rollback: DROP FUNCTION on_online_store(inventory_items); DROP FUNCTION
-- inventory_list_groups(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN,
-- INT, INT, BOOLEAN); re-run 0223's inventory_list_groups + its grants.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.on_online_store(i public.inventory_items)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public_catalog_items c WHERE c.id = i.id);
$$;

REVOKE ALL ON FUNCTION public.on_online_store(public.inventory_items)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.on_online_store(public.inventory_items)
  TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.inventory_list_groups(
  UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INT, INT
);

CREATE FUNCTION public.inventory_list_groups(
  p_tenant     UUID,
  p_words      JSONB,
  p_status     TEXT,
  p_source     TEXT,
  p_category   TEXT,
  p_condition  TEXT,
  p_coating    TEXT,
  p_needs_tag  BOOLEAN,
  p_limit      INT,
  p_offset     INT,
  p_online     BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (head_id UUID, pieces INT, total_groups BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH m AS (
    SELECT i.id, i.same_item_key, i.sku_number
      FROM inventory_items i
     WHERE i.tenant_id = p_tenant
       AND i.deleted_at IS NULL
       AND (COALESCE(p_status, '') = '' OR i.status::text = p_status)
       AND (COALESCE(p_source, '') = '' OR i.source::text = p_source)
       AND (COALESCE(p_category, '') = '' OR i.category::text = p_category)
       AND (COALESCE(p_condition, '') = '' OR i.condition::text = p_condition)
       AND (
         COALESCE(p_coating, '') = ''
         OR (p_coating = 'coated' AND i.coating::text <> 'none')
         OR (p_coating <> 'coated' AND i.coating::text = p_coating)
       )
       AND (NOT COALESCE(p_needs_tag, false)
            OR (i.tag_printed_at IS NULL AND i.status::text IN ('available', 'held')))
       -- Only what the online store shows (its own allowlist).
       AND (NOT COALESCE(p_online, false)
            OR EXISTS (SELECT 1 FROM public_catalog_items c WHERE c.id = i.id))
       -- Every word must match somewhere (the per-piece list's .or() filters).
       AND NOT EXISTS (
         SELECT 1
           FROM jsonb_array_elements(COALESCE(p_words, '[]'::jsonb)) w
          WHERE NOT (
                COALESCE(i.sku, '') ILIKE (w->>'like')
             OR COALESCE(i.description, '') ILIKE (w->>'like')
             OR COALESCE(i.brand, '') ILIKE (w->>'like')
             OR COALESCE(i.model, '') ILIKE (w->>'like')
             OR COALESCE(i.serial_number, '') ILIKE (w->>'like')
             OR COALESCE(i.legacy_code, '') ILIKE (w->>'like')
             OR COALESCE(i.karat, '') ILIKE (w->>'like')
             OR COALESCE(i.shelf_location, '') ILIKE (w->>'like')
             OR COALESCE(i.jewelry_size, '') ILIKE (w->>'like')
             OR COALESCE(i.finish, '') ILIKE (w->>'like')
             OR COALESCE(i.metal::text IN (SELECT jsonb_array_elements_text(w->'metals')), false)
             OR i.category::text IN (SELECT jsonb_array_elements_text(w->'categories'))
             OR COALESCE(i.weight_grams = (w->>'grams')::numeric, false)
             OR COALESCE(i.weight_dwt = (w->>'dwt')::numeric, false)
          )
       )
  ),
  g AS (
    SELECT m.same_item_key, count(*)::int AS pieces, max(m.sku_number) AS top
      FROM m
     GROUP BY m.same_item_key
  )
  SELECT (SELECT m2.id FROM m m2
           WHERE m2.same_item_key = g.same_item_key
           ORDER BY m2.sku_number DESC, m2.id
           LIMIT 1) AS head_id,
         g.pieces,
         count(*) OVER () AS total_groups
    FROM g
   ORDER BY g.top DESC, g.same_item_key
   LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.inventory_list_groups(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INT, INT, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_list_groups(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INT, INT, BOOLEAN)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
