-- 0223 — The inventory list shows one row per ITEM, not one per piece (Eddy,
-- 2026-12-10: "not one per piece"), and stock from a vendor comes in as New
-- (Eddy, 2026-12-10: "when adding an item in inventory from a catalog add the
-- condition as new, now it's going in as blank").
--
-- 1. inventory_items.same_item_key (STORED, generated): which pieces are the
--    same item — the same brand + model (a supplier's style number) when the
--    piece has a model, else the same description. Case and outer blanks do
--    not count. The ONE definition: the list groups by it and "Qty available"
--    counts by it.
--
-- 2. inventory_list_groups(): the list's filters + search, grouped by that
--    key, one page at a time: the newest matching piece of each item (the row
--    shown), how many pieces matched, how many items in all. SECURITY INVOKER:
--    RLS on inventory_items still decides what the caller sees. The search
--    words come already worked out by the app (src/lib/inventory/search.ts
--    `wordSpecs`): the same rules the per-piece list sends to PostgREST.
--
-- 3. A piece written by a vendor receipt (receipt_id) with no condition is
--    'new' (trigger). Backfill: such pieces, and pieces added from a supplier
--    catalog (staff_memo "<supplier> <style>"), that have none.

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS same_item_key TEXT GENERATED ALWAYS AS (
    CASE
      WHEN btrim(COALESCE(model, ''), E' \t\r\n') <> ''
        THEN 'm:' || lower(btrim(COALESCE(brand, ''), E' \t\r\n')) || '|' || lower(btrim(model, E' \t\r\n'))
      ELSE 'd:' || lower(btrim(COALESCE(description, ''), E' \t\r\n'))
    END
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_inventory_items_same_item
  ON public.inventory_items (tenant_id, same_item_key)
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.inventory_list_groups(
  p_tenant     UUID,
  p_words      JSONB,
  p_status     TEXT,
  p_source     TEXT,
  p_category   TEXT,
  p_condition  TEXT,
  p_coating    TEXT,
  p_needs_tag  BOOLEAN,
  p_limit      INT,
  p_offset     INT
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

REVOKE ALL ON FUNCTION public.inventory_list_groups(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INT, INT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_list_groups(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INT, INT)
  TO authenticated, service_role;

-- 3. Vendor stock is New.
CREATE OR REPLACE FUNCTION public.inventory_receipt_piece_condition()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.condition IS NULL AND NEW.receipt_id IS NOT NULL THEN
    NEW.condition := 'new';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_receipt_piece_condition ON public.inventory_items;
CREATE TRIGGER trg_inventory_receipt_piece_condition
BEFORE INSERT ON public.inventory_items
FOR EACH ROW EXECUTE FUNCTION public.inventory_receipt_piece_condition();

REVOKE ALL ON FUNCTION public.inventory_receipt_piece_condition() FROM PUBLIC, anon, authenticated;

UPDATE public.inventory_items i
   SET condition = 'new'
 WHERE i.condition IS NULL
   AND i.deleted_at IS NULL
   AND i.source = 'new_stock'
   AND (
     i.receipt_id IS NOT NULL
     OR (i.model IS NOT NULL AND i.brand IS NOT NULL
         AND i.staff_memo LIKE i.brand || ' ' || i.model || '%')
   );

NOTIFY pgrst, 'reload schema';
