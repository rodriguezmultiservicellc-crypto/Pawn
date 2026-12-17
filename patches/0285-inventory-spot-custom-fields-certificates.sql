-- ============================================================================
-- PAWN — INVENTORY: SPOT WHEN ADDED, CUSTOM FIELDS, STONE CERTIFICATES
-- File:    patches/0285-inventory-spot-custom-fields-certificates.sql
-- Date:    2026-12-17 (Eddy)
--
-- 1. The spot market price on the day a piece was added — ONLY for gold
--    (gold, rose gold, white gold: the gold spot) and silver (the silver
--    spot); any other metal keeps nothing (Eddy: "anything else
--    disregard"). Price per troy ounce of the PURE metal, from the
--    platform feed (spot_prices). Written ONLY by the trigger
--    trg_inventory_spot_at_add: on insert it takes the newest feed row at
--    the piece's created_at; it is frozen afterwards, except when the
--    metal moves to another family (a typo fixed: silver -> gold), when it
--    is taken again AT created_at from the feed history. No feed row in the
--    3 days before that moment = nothing kept (never a stale price
--    pretending to be that day's).
--    Back-filled here for pieces entered in Sol (import_source IS NULL);
--    imported pieces (Lightspeed, Shopify, WooCommerce) were bought long
--    before they reached Sol, so their import day's spot would be wrong:
--    they stay empty.
-- 2. inventory_items.custom_fields: the staff's own label / value boxes,
--    JSON array of {label, value}, at most 20 (the app checks the rest:
--    src/lib/inventory/custom-fields.ts — change both). Staff only: no
--    public view reads it.
-- 3. inventory_item_stones: certificate (the existing column = the
--    certificate NUMBER), certificate_lab, certificate_details.
-- ============================================================================

-- ── 1. Spot when added ───────────────────────────────────────────────────

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS spot_at_add_metal      TEXT,
  ADD COLUMN IF NOT EXISTS spot_at_add_oz         NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS spot_at_add_fetched_at TIMESTAMPTZ;

ALTER TABLE public.inventory_items
  DROP CONSTRAINT IF EXISTS inventory_items_spot_at_add_check;
ALTER TABLE public.inventory_items
  ADD CONSTRAINT inventory_items_spot_at_add_check CHECK (
    (spot_at_add_metal IS NULL AND spot_at_add_oz IS NULL AND spot_at_add_fetched_at IS NULL)
    OR (spot_at_add_metal IN ('gold', 'silver') AND spot_at_add_oz > 0
        AND spot_at_add_fetched_at IS NOT NULL)
  );

COMMENT ON COLUMN public.inventory_items.spot_at_add_oz IS
  'Spot price (USD per troy oz, pure metal) of spot_at_add_metal when the piece was added. Written only by trg_inventory_spot_at_add (patches/0285).';

-- Which spot a metal follows: 'gold' | 'silver' | NULL. Mirrors the gold /
-- silver part of meltMetalFromItem (src/lib/spot-prices/purity.ts).
CREATE OR REPLACE FUNCTION public.inventory_spot_family(p_metal public.metal_type)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_metal IN ('gold', 'rose_gold', 'white_gold') THEN 'gold'
    WHEN p_metal = 'silver' THEN 'silver'
    ELSE NULL
  END
$$;

-- The pure spot (per troy oz) of a family at a moment: the newest feed row
-- at or before it, no older than 3 days. Gold = the 24k row; silver = the
-- 'fine' row / 0.999 (refresh.ts stores fine = spot x 0.999).
CREATE OR REPLACE FUNCTION public.inventory_spot_at(p_family TEXT, p_at TIMESTAMPTZ)
RETURNS TABLE (oz NUMERIC, fetched_at TIMESTAMPTZ)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN p_family = 'gold' THEN sp.price_per_troy_oz
              ELSE ROUND(sp.price_per_troy_oz / 0.999, 4) END,
         sp.fetched_at
    FROM spot_prices sp
   WHERE p_family IN ('gold', 'silver')
     AND sp.metal_type = p_family::public.metal_type
     AND sp.purity = (CASE WHEN p_family = 'gold' THEN 'pure_24k' ELSE 'fine' END)::public.metal_purity
     AND sp.fetched_at <= p_at
     AND sp.fetched_at > p_at - INTERVAL '3 days'
     AND sp.price_per_troy_oz > 0
   ORDER BY sp.fetched_at DESC
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.inventory_spot_at(TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.inventory_spot_at_add()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_family TEXT := inventory_spot_family(NEW.metal);
  v_at     TIMESTAMPTZ;
  v_oz     NUMERIC;
  v_when   TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'UPDATE' AND v_family IS NOT DISTINCT FROM inventory_spot_family(OLD.metal) THEN
    -- Same family: frozen, whatever the statement tried to write.
    NEW.spot_at_add_metal      := OLD.spot_at_add_metal;
    NEW.spot_at_add_oz         := OLD.spot_at_add_oz;
    NEW.spot_at_add_fetched_at := OLD.spot_at_add_fetched_at;
    RETURN NEW;
  END IF;

  NEW.spot_at_add_metal      := NULL;
  NEW.spot_at_add_oz         := NULL;
  NEW.spot_at_add_fetched_at := NULL;
  IF v_family IS NULL THEN
    RETURN NEW;
  END IF;
  -- An imported piece that later becomes gold / silver: its import day is
  -- not the day it was bought — nothing kept (same rule as the back-fill).
  IF TG_OP = 'UPDATE' AND NEW.import_source IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_at := CASE WHEN TG_OP = 'INSERT' THEN COALESCE(NEW.created_at, NOW()) ELSE OLD.created_at END;
  SELECT s.oz, s.fetched_at INTO v_oz, v_when FROM inventory_spot_at(v_family, v_at) s;
  IF v_oz IS NOT NULL THEN
    NEW.spot_at_add_metal      := v_family;
    NEW.spot_at_add_oz         := v_oz;
    NEW.spot_at_add_fetched_at := v_when;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never block adding or saving a piece over a reference price.
  RAISE WARNING 'inventory_spot_at_add: %', SQLERRM;
  IF TG_OP = 'UPDATE' THEN
    NEW.spot_at_add_metal      := OLD.spot_at_add_metal;
    NEW.spot_at_add_oz         := OLD.spot_at_add_oz;
    NEW.spot_at_add_fetched_at := OLD.spot_at_add_fetched_at;
  ELSE
    NEW.spot_at_add_metal      := NULL;
    NEW.spot_at_add_oz         := NULL;
    NEW.spot_at_add_fetched_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.inventory_spot_at_add() FROM PUBLIC, anon, authenticated;

-- Back-fill BEFORE the trigger exists (the trigger would keep the NULLs):
-- pieces entered in Sol, gold / silver, with a feed row in the 3 days
-- before they were added.
-- No feed row = the subquery gives no row = all three stay NULL.
UPDATE public.inventory_items i
   SET (spot_at_add_metal, spot_at_add_oz, spot_at_add_fetched_at) = (
         SELECT inventory_spot_family(i.metal), s.oz, s.fetched_at
           FROM inventory_spot_at(inventory_spot_family(i.metal), i.created_at) s
       )
 WHERE i.import_source IS NULL
   AND inventory_spot_family(i.metal) IS NOT NULL
   AND i.spot_at_add_oz IS NULL;

DROP TRIGGER IF EXISTS trg_inventory_spot_at_add ON public.inventory_items;
CREATE TRIGGER trg_inventory_spot_at_add
  BEFORE INSERT OR UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_spot_at_add();

-- ── 2. Custom fields ─────────────────────────────────────────────────────

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.inventory_items
  DROP CONSTRAINT IF EXISTS inventory_items_custom_fields_check;
ALTER TABLE public.inventory_items
  ADD CONSTRAINT inventory_items_custom_fields_check CHECK (
    jsonb_typeof(custom_fields) = 'array' AND jsonb_array_length(custom_fields) <= 20
  );

COMMENT ON COLUMN public.inventory_items.custom_fields IS
  'Staff-only label / value boxes: [{"label","value"}], at most 20 (patches/0285; rules in src/lib/inventory/custom-fields.ts).';

-- The labels this store already used, most used first — the suggestions
-- under "Add field". SECURITY INVOKER: the caller's RLS decides the rows.
CREATE OR REPLACE FUNCTION public.inventory_custom_field_labels(p_tenant UUID)
RETURNS TABLE (label TEXT, uses BIGINT)
LANGUAGE sql STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT f->>'label' AS label, COUNT(*) AS uses
    FROM inventory_items i,
         LATERAL jsonb_array_elements(i.custom_fields) f
   WHERE i.tenant_id = p_tenant
     AND i.deleted_at IS NULL
     AND i.custom_fields <> '[]'::jsonb
     AND COALESCE(f->>'label', '') <> ''
   GROUP BY 1
   ORDER BY 2 DESC, 1
   LIMIT 200
$$;

REVOKE ALL ON FUNCTION public.inventory_custom_field_labels(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_custom_field_labels(UUID) TO authenticated;

-- ── 3. Stone certificates ────────────────────────────────────────────────

ALTER TABLE public.inventory_item_stones
  ADD COLUMN IF NOT EXISTS certificate_lab     TEXT,
  ADD COLUMN IF NOT EXISTS certificate_details TEXT;

ALTER TABLE public.inventory_item_stones
  DROP CONSTRAINT IF EXISTS inventory_item_stones_certificate_check;
ALTER TABLE public.inventory_item_stones
  ADD CONSTRAINT inventory_item_stones_certificate_check CHECK (
    char_length(COALESCE(certificate, '')) <= 60
    AND char_length(COALESCE(certificate_lab, '')) <= 40
    AND char_length(COALESCE(certificate_details, '')) <= 2000
  );

COMMENT ON COLUMN public.inventory_item_stones.certificate IS
  'The grading report NUMBER (patches/0285: lab and details in their own columns).';

NOTIFY pgrst, 'reload schema';
