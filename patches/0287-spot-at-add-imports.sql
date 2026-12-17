-- ============================================================================
-- PAWN — SPOT WHEN ADDED: IMPORTED PIECES TOO
-- File:    patches/0287-spot-at-add-imports.sql
-- Date:    2026-12-17 (Eddy, on an imported piece showing "Not recorded":
--          "look up the spot price [of] that day")
--
-- 0285 left imported pieces empty, thinking their import day was not the day
-- the store got them. The imports carry no other date (every imported gold /
-- silver piece has acquired_at = its import day, 2026-11-21 … 12-15), so the
-- day the piece was added to Sol IS the day on record. They now get the spot
-- of that day like any piece, and the trigger stops treating imports apart.
--
-- The back-fill writes ONLY the three spot columns. It runs with the table's
-- user triggers OFF for that one statement (all were enabled before — checked
-- 2026-12-17), so no piece's updated_at moves and no website / channel ping is
-- queued for a reference price nobody outside sees.
-- ============================================================================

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

  v_at := CASE WHEN TG_OP = 'INSERT' THEN COALESCE(NEW.created_at, NOW()) ELSE OLD.created_at END;
  SELECT s.oz, s.fetched_at INTO v_oz, v_when FROM inventory_spot_at(v_family, v_at) s;
  IF v_oz IS NOT NULL THEN
    NEW.spot_at_add_metal      := v_family;
    NEW.spot_at_add_oz         := v_oz;
    NEW.spot_at_add_fetched_at := v_when;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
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

ALTER TABLE public.inventory_items DISABLE TRIGGER USER;

UPDATE public.inventory_items i
   SET (spot_at_add_metal, spot_at_add_oz, spot_at_add_fetched_at) = (
         SELECT inventory_spot_family(i.metal), s.oz, s.fetched_at
           FROM inventory_spot_at(inventory_spot_family(i.metal), i.created_at) s
       )
 WHERE inventory_spot_family(i.metal) IS NOT NULL
   AND i.spot_at_add_oz IS NULL;

ALTER TABLE public.inventory_items ENABLE TRIGGER USER;
