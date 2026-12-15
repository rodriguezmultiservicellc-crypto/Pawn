-- 0249 — Sales CRM (clienteling), phase 5 fix: a cancelled layaway's sale is
-- not a wish's "Got it" (Eddy, 2026-12-15).
--
-- What: customer_wishlist_items_guard() (0248) refuses fulfilled_sale_id
-- pointing at a sale whose status is 'voided', not only one with voided_at.
-- Why: a layaway cancelled for cash, to store credit or moved to another
-- layaway (rule 47) leaves its sale status = 'voided' with voided_at EMPTY
-- (7 such sales on 2026-12-15), so 0248's guard accepted it. The app
-- (loadWishSaleChoices, src/lib/clienteling/wishlist-server.ts) already
-- filters .neq('status', 'voided'); the database now refuses it too.
-- Everything else in the function is 0248's live body, unchanged. No wish
-- had a sale tied to it when this ran.
--
-- 0247's customer_opportunities_guard (won_sale_id) checks store + customer
-- only, never voided, and is left as it is.
--
-- Rollback: re-run the customer_wishlist_items_guard section of 0248.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.customer_wishlist_items_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
  v_key    TEXT;
  v_price  NUMERIC;
  v_desc   TEXT;
  v_sku    TEXT;
  v_style  TEXT;
  v_brand  TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_wish_no_delete' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.removed_at IS NOT NULL OR NEW.removed_by IS NOT NULL
       OR NEW.fulfilled_at IS NOT NULL OR NEW.fulfilled_by IS NOT NULL OR NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id
                      AND c.deleted_at IS NULL AND c.merged_into_id IS NULL) THEN
      RAISE EXCEPTION 'customer_wish_wrong_store' USING ERRCODE = 'P0001';
    END IF;

    IF NEW.kind = 'inventory' THEN
      SELECT i.same_item_key, i.list_price, i.description, i.sku
        INTO v_key, v_price, v_desc, v_sku
        FROM inventory_items i
       WHERE i.id = NEW.inventory_item_id AND i.tenant_id = NEW.tenant_id AND i.deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'customer_wish_bad_item' USING ERRCODE = 'P0001';
      END IF;
      NEW.item_key := v_key;
      NEW.price_when_added := v_price;
      NEW.description := left(COALESCE(NULLIF(btrim(v_desc), ''), v_sku), 300);
    ELSIF NEW.kind = 'catalog' THEN
      -- The brand is the name addCatalogItemToInventoryAction writes
      -- (src/app/(staff)/inventory/supplier-catalog/actions.ts): change both.
      SELECT it.style_number, it.description,
             CASE c.supplier WHEN 'quality_gold' THEN 'Quality Gold' ELSE COALESCE(v.name, '') END
        INTO v_style, v_desc, v_brand
        FROM supplier_catalog_items it
        JOIN supplier_connections c ON c.id = it.connection_id AND c.tenant_id = it.tenant_id
        LEFT JOIN vendors v ON v.id = c.vendor_id
       WHERE it.id = NEW.supplier_catalog_item_id AND it.tenant_id = NEW.tenant_id
         AND c.deleted_at IS NULL AND c.is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'customer_wish_bad_item' USING ERRCODE = 'P0001';
      END IF;
      NEW.item_key := inventory_same_item_key(v_brand, v_style, NULL);
      NEW.description := left(CASE WHEN NULLIF(btrim(v_desc), '') IS NULL THEN v_style
                                   ELSE btrim(v_desc) || ' (' || v_style || ')' END, 300);
      -- price_when_added: the customer price the server worked out (customerPrice).
    ELSE
      NEW.item_key := NULL;
      NEW.price_when_added := NULL;
    END IF;

    NEW.stock_when_added := CASE WHEN NEW.item_key IS NULL THEN '{}'::UUID[] ELSE ARRAY(
      SELECT i.id FROM inventory_items i
       WHERE i.tenant_id = NEW.tenant_id AND i.same_item_key = NEW.item_key
         AND i.deleted_at IS NULL AND i.status = 'available'
       ORDER BY i.id) END;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE. What a wish IS never changes.
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.item_key IS DISTINCT FROM OLD.item_key
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.price_when_added IS DISTINCT FROM OLD.price_when_added
     OR NEW.stock_when_added IS DISTINCT FROM OLD.stock_when_added
     OR NEW.occasion IS DISTINCT FROM OLD.occasion
     OR NEW.added_by IS DISTINCT FROM OLD.added_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A link changes only to NULL, and only because what it pointed at is gone.
  IF NEW.inventory_item_id IS DISTINCT FROM OLD.inventory_item_id
     AND NOT (NEW.inventory_item_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.id = OLD.inventory_item_id)) THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.supplier_catalog_item_id IS DISTINCT FROM OLD.supplier_catalog_item_id
     AND NOT (NEW.supplier_catalog_item_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM supplier_catalog_items it WHERE it.id = OLD.supplier_catalog_item_id)) THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Removed or got it: nothing of its ending changes again.
  IF OLD.removed_at IS NOT NULL OR OLD.fulfilled_at IS NOT NULL THEN
    IF NEW.removed_at IS DISTINCT FROM OLD.removed_at
       OR NEW.removed_by IS DISTINCT FROM OLD.removed_by
       OR NEW.fulfilled_at IS DISTINCT FROM OLD.fulfilled_at
       OR NEW.fulfilled_by IS DISTINCT FROM OLD.fulfilled_by
       OR NEW.fulfilled_sale_id IS DISTINCT FROM OLD.fulfilled_sale_id THEN
      RAISE EXCEPTION 'customer_wish_closed' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Open until now: at most one ending, stamped here.
  IF NEW.removed_by IS NOT NULL AND NEW.fulfilled_by IS NOT NULL THEN
    RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.removed_by IS NOT NULL THEN
    IF NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
    END IF;
    NEW.removed_at := now();
  ELSE
    NEW.removed_at := NULL;
  END IF;
  IF NEW.fulfilled_by IS NOT NULL THEN
    NEW.fulfilled_at := now();
    IF NEW.fulfilled_sale_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM sales s
          WHERE s.id = NEW.fulfilled_sale_id AND s.tenant_id = NEW.tenant_id
            AND s.customer_id = NEW.customer_id
            AND s.deleted_at IS NULL AND s.voided_at IS NULL
            -- A cancelled layaway (cash, store credit or moved, rule 47) leaves its
            -- sale 'voided' with voided_at EMPTY: the status counts too.
            AND s.status <> 'voided') THEN
      RAISE EXCEPTION 'customer_wish_wrong_sale' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
    END IF;
    NEW.fulfilled_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_wishlist_items_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
