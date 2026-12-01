-- 0159 — Deleting stock and customers: who, why, what may not go, restore
-- (Eddy, 2026-12-01).
--
-- Delete stays a soft delete (CLAUDE.md rule 2). New:
--   1. inventory_items / customers remember WHO deleted and WHY
--      (deleted_by, deleted_reason). The reason list lives in the app
--      (INVENTORY_DELETE_REASONS / CUSTOMER_DELETE_REASONS) and here as a
--      CHECK — change both.
--   2. A piece that belongs to someone else's deal cannot be deleted:
--      held for an online / live order (reserved_order_id), on an ACTIVE
--      layaway, consigned (the consignor's property), or sold / used in a
--      repair / transferred. The two buy rollbacks (record.ts,
--      purchase-actions.ts) delete their own just-written bought items,
--      which are none of those, so they keep working. The 30-day buy hold
--      is refused by the delete screen, not here, for that reason.
--   3. Restoring a deleted FIREARM is refused: the gun log (rule 43) is the
--      only way a firearm comes back.
--   4. A restored bought piece goes back into market data (rule 36), the
--      way its delete took it out.
-- No RLS policy is touched.

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS deleted_reason TEXT;
ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_deleted_reason_check;
ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_deleted_reason_check
  CHECK (deleted_reason IS NULL OR deleted_reason IN
    ('entered_in_error', 'damaged', 'lost_stolen', 'scrapped_outside', 'other'));
COMMENT ON COLUMN inventory_items.deleted_reason IS
  'Why staff deleted it (0159). NULL for rows deleted before 0159 or by a buy rollback.';

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS deleted_reason TEXT;
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_deleted_reason_check;
ALTER TABLE customers ADD CONSTRAINT customers_deleted_reason_check
  CHECK (deleted_reason IS NULL OR deleted_reason IN
    ('duplicate', 'entered_in_error', 'customer_request', 'other'));
COMMENT ON COLUMN customers.deleted_reason IS
  'Why staff deleted it (0159). NULL for rows deleted before 0159 or by a merge.';

-- ── 2 + 3. The guard ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.inventory_delete_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    IF NEW.reserved_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'inventory_delete_reserved' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.consignor_id IS NOT NULL THEN
      RAISE EXCEPTION 'inventory_delete_consigned' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status IN ('sold', 'used_in_repair', 'transferred') THEN
      RAISE EXCEPTION 'inventory_delete_status' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (
      SELECT 1 FROM sale_items si
        JOIN layaways l ON l.sale_id = si.sale_id
       WHERE si.inventory_item_id = NEW.id AND si.deleted_at IS NULL
         AND l.status = 'active' AND l.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'inventory_delete_on_layaway' USING ERRCODE = 'P0001';
    END IF;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
    IF NEW.is_firearm THEN
      RAISE EXCEPTION 'inventory_restore_firearm' USING ERRCODE = 'P0001';
    END IF;
    -- A restored piece carries no delete stamp.
    NEW.deleted_by := NULL;
    NEW.deleted_reason := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_inventory_delete_guard ON inventory_items;
CREATE TRIGGER trg_inventory_delete_guard
  BEFORE UPDATE OF deleted_at ON inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_delete_guard();

-- ── 4. Market data follows a restore (body from 0134 + the restore branch) ──
CREATE OR REPLACE FUNCTION public.market_data_buy_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      PERFORM public.remove_market_data_point('inventory_items', NEW.id);
      RETURN NEW;
    END IF;
    -- 0159: a restored buy is a buy again.
    IF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
      NULL; -- fall through to the write below
    ELSE
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.source <> 'bought' OR NEW.acquired_cost IS NULL OR NEW.acquired_cost <= 0 THEN
    RETURN NEW;
  END IF;
  PERFORM public.write_market_data_point(
    NEW.tenant_id, 'inventory_items', NEW.id, 'buy', NEW.acquired_cost, NEW.acquired_at,
    NEW.category, NEW.description, NEW.metal, NEW.karat, NEW.weight_grams, NEW.list_price);
  RETURN NEW;
END;
$function$;
