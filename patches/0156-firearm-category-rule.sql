-- ───────────────────────────────────────────────────────────────────────────
-- 0156 — The Firearm category means "on the gun log"
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0155 (separate run).
--
-- inventory_items: a firearm (is_firearm, patches/0153) is ALWAYS filed
-- under 'firearm' (forfeit, Florida purchase and ffl_transfer_in may send
-- another category — the trigger files it); a piece that is not a firearm
-- can never be filed under 'firearm' (a gun enters stock only by a buy, a
-- forfeit or an FFL transfer in, which put it on the book). Refusal:
-- firearm_category_requires_book.
-- Existing firearms are re-filed. New firearm SKUs start GUN-.
-- No RLS policy touched.
--
-- Rollback: DROP TRIGGER trg_inventory_firearm_category ON inventory_items;
--           DROP FUNCTION inventory_firearm_category();
-- ───────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION inventory_firearm_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_firearm THEN
    NEW.category := 'firearm';
  ELSIF NEW.category = 'firearm' THEN
    RAISE EXCEPTION 'firearm_category_requires_book' USING ERRCODE = 'P0001',
      DETAIL = 'A firearm enters stock by a buy, a forfeit or an FFL transfer in.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_firearm_category ON inventory_items;
CREATE TRIGGER trg_inventory_firearm_category
BEFORE INSERT OR UPDATE OF category, is_firearm ON inventory_items
FOR EACH ROW EXECUTE FUNCTION inventory_firearm_category();

UPDATE inventory_items SET category = 'firearm' WHERE is_firearm AND category <> 'firearm';

-- SKU prefix GUN for the firearm category (live definition, pg_get_functiondef
-- 2026-11-30, with only the line marked 0156 added). Trigger order: this
-- table's BEFORE triggers fire by name, so trg_inventory_firearm_category
-- files the piece before trg_inventory_items_sku reads its category.
CREATE OR REPLACE FUNCTION public.inventory_items_assign_sku()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_cat   TEXT;
  v_metal TEXT;
BEGIN
  IF NEW.sku IS NULL OR NEW.sku = '' THEN
    NEW.sku_number := next_tenant_counter(NEW.tenant_id, 'inventory_sku');
    v_cat := CASE NEW.category
      WHEN 'ring'        THEN 'RNG'
      WHEN 'necklace'    THEN 'NCK'
      WHEN 'bracelet'    THEN 'BRC'
      WHEN 'earrings'    THEN 'EAR'
      WHEN 'pendant'     THEN 'PND'
      WHEN 'chain'       THEN 'CHN'
      WHEN 'watch'       THEN 'WCH'
      WHEN 'coin'        THEN 'CON'
      WHEN 'bullion'     THEN 'BUL'
      WHEN 'loose_stone' THEN 'STN'
      WHEN 'electronics' THEN 'ELC'
      WHEN 'tool'        THEN 'TOL'
      WHEN 'instrument'  THEN 'INS'
      WHEN 'firearm'     THEN 'GUN'  -- 0156
      ELSE 'OTH'
    END;
    v_metal := CASE NEW.metal
      WHEN 'gold'            THEN 'AU'
      WHEN 'rose_gold'       THEN 'RG'
      WHEN 'white_gold'      THEN 'WG'
      WHEN 'silver'          THEN 'AG'
      WHEN 'platinum'        THEN 'PT'
      WHEN 'palladium'       THEN 'PD'
      WHEN 'tungsten'        THEN 'TU'
      WHEN 'titanium'        THEN 'TI'
      WHEN 'stainless_steel' THEN 'SS'
      WHEN 'mixed'           THEN 'MX'
      ELSE NULL
    END;
    NEW.sku := v_cat
      || COALESCE('-' || v_metal, '')
      || '-' || LPAD(NEW.sku_number::TEXT, 6, '0');
  ELSIF NEW.sku_number IS NULL THEN
    -- App-provided SKU: stash the counter value anyway so sortable order
    -- still works. Don't advance the counter (user-provided SKUs are
    -- expected to live outside the auto-numbered range).
    NEW.sku_number := 0;
  END IF;
  RETURN NEW;
END;
$function$
;

NOTIFY pgrst, 'reload schema';
