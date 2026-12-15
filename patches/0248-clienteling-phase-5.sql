-- 0248 — Sales CRM (clienteling), phase 5: the wish list (Eddy, 2026-12-15;
-- spec docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
--
-- 1. inventory_same_item_key(): "the same item" (rule 62) as a function —
--    the exact expression inventory_items.same_item_key had since 0223. The
--    column is now computed BY it (SET EXPRESSION, Postgres 17), so the wish
--    list can work out the key of a catalog item without a second copy. The
--    patch proves first that every row keeps its key.
-- 2. customer_wishlist_items: what a customer would like. Never edited, never
--    deleted: removed once, or got it (optionally tied to one of the
--    customer's sales). The DATABASE fills item_key, stock_when_added and,
--    for a piece from stock, price_when_added and description. RLS on, NO
--    policy. Its kinds are also WISH_KINDS in src/lib/clienteling/wishlist.ts.
-- 3. A merge moves wishes to the kept customer. Deleting a customer leaves
--    them as they are (a restore brings them back).
--
-- Rollback: re-run 0247's clienteling_follow_merge; DROP TABLE
-- customer_wishlist_items (its trigger goes with it); DROP FUNCTION
-- customer_wishlist_items_guard; ALTER TABLE inventory_items ALTER COLUMN
-- same_item_key SET EXPRESSION AS (<0223's CASE expression, inline>); DROP
-- FUNCTION inventory_same_item_key.
-- ============================================================================

-- 1. "The same item", once --------------------------------------------------------
-- Every inventory writer computes this (a clerk's own sign-in too: it is the
-- column's expression), so it keeps the default EXECUTE grant — pure text
-- work, it reads nothing. Rule 62: change the definition HERE only.
CREATE OR REPLACE FUNCTION public.inventory_same_item_key(p_brand TEXT, p_model TEXT, p_description TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN btrim(COALESCE(p_model, ''), E' \t\r\n') <> ''
      THEN 'm:' || lower(btrim(COALESCE(p_brand, ''), E' \t\r\n')) || '|' || lower(btrim(p_model, E' \t\r\n'))
    ELSE 'd:' || lower(btrim(COALESCE(p_description, ''), E' \t\r\n'))
  END
$$;

-- Not one key may change: refuse the whole patch otherwise.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory_items i
              WHERE public.inventory_same_item_key(i.brand, i.model, i.description) IS DISTINCT FROM i.same_item_key) THEN
    RAISE EXCEPTION 'same_item_key_function_differs';
  END IF;
END $$;

ALTER TABLE public.inventory_items
  ALTER COLUMN same_item_key SET EXPRESSION AS (public.inventory_same_item_key(brand, model, description));

-- 2. The wish list ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_wishlist_items (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
  customer_id              UUID NOT NULL REFERENCES public.customers(id),
  -- Also WISH_KINDS in src/lib/clienteling/wishlist.ts.
  kind                     TEXT NOT NULL CHECK (kind IN ('inventory', 'catalog', 'note')),
  -- SET NULL: a buy rollback hard-deletes its own held pieces (rule 44). The wish keeps its words.
  inventory_item_id        UUID REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  supplier_catalog_item_id UUID REFERENCES public.supplier_catalog_items(id) ON DELETE SET NULL,
  -- inventory_same_item_key() of what was wished; NULL for a typed wish. Written by the guard.
  item_key                 TEXT,
  -- Frozen words, always there: the wish outlives the piece. Written by the guard except for a typed wish.
  description              TEXT NOT NULL DEFAULT '' CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  -- The piece's list price, or the catalog's customer price, the day of the wish.
  price_when_added         NUMERIC(18,4) CHECK (price_when_added IS NULL OR price_when_added >= 0),
  -- The available pieces of item_key that day (held-for-an-order ones included). Written by the guard.
  stock_when_added         UUID[] NOT NULL DEFAULT '{}',
  occasion                 TEXT CHECK (occasion IS NULL OR length(btrim(occasion)) BETWEEN 1 AND 60),
  added_by                 UUID NOT NULL REFERENCES auth.users(id),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at               TIMESTAMPTZ,
  removed_by               UUID REFERENCES auth.users(id),
  fulfilled_at             TIMESTAMPTZ,
  fulfilled_by             UUID REFERENCES auth.users(id),
  fulfilled_sale_id        UUID REFERENCES public.sales(id),
  CONSTRAINT customer_wishlist_items_kind CHECK (
       (kind = 'inventory' AND supplier_catalog_item_id IS NULL)
    OR (kind = 'catalog'   AND inventory_item_id IS NULL)
    OR (kind = 'note'      AND inventory_item_id IS NULL AND supplier_catalog_item_id IS NULL)
  ),
  CONSTRAINT customer_wishlist_items_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL)),
  CONSTRAINT customer_wishlist_items_fulfilled CHECK ((fulfilled_at IS NULL) = (fulfilled_by IS NULL)),
  CONSTRAINT customer_wishlist_items_one_end CHECK (removed_at IS NULL OR fulfilled_at IS NULL),
  CONSTRAINT customer_wishlist_items_sale CHECK (fulfilled_sale_id IS NULL OR fulfilled_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_customer
  ON public.customer_wishlist_items (tenant_id, customer_id, created_at DESC);
-- Phase 6's job: the open wishes of an item.
CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_open_key
  ON public.customer_wishlist_items (tenant_id, item_key)
  WHERE removed_at IS NULL AND fulfilled_at IS NULL AND item_key IS NOT NULL;
ALTER TABLE public.customer_wishlist_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_wishlist_items FROM anon, authenticated;

-- Written once, by the trigger's own lookups. The only changes ever allowed:
-- removed once (removed_by), got it once (fulfilled_by + an optional sale of
-- this customer), a merge moving it to the kept customer, and a link going
-- NULL because its piece / catalog item was hard-deleted. The moments are
-- stamped here.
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
            AND s.deleted_at IS NULL AND s.voided_at IS NULL) THEN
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
DROP TRIGGER IF EXISTS trg_customer_wishlist_items_guard ON public.customer_wishlist_items;
CREATE TRIGGER trg_customer_wishlist_items_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_wishlist_items
FOR EACH ROW EXECUTE FUNCTION public.customer_wishlist_items_guard();
REVOKE ALL ON FUNCTION public.customer_wishlist_items_guard() FROM PUBLIC, anon, authenticated;

-- 3. Merge -----------------------------------------------------------------------------
-- 0247's function, plus the wishes.
CREATE OR REPLACE FUNCTION public.clienteling_follow_merge()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kept_sp UUID;
BEGIN
  IF NEW.merged_into_id IS NULL OR OLD.merged_into_id IS NOT DISTINCT FROM NEW.merged_into_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers k
                  WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  UPDATE customer_dates
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_opportunities
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_opportunity_events
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_followups
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_touches
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_wishlist_items
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  INSERT INTO customer_preferences
    (customer_id, tenant_id, ring_size, partner_name, partner_ring_size, metals,
     style_notes, budget_min, budget_max, no_followups, updated_by)
  SELECT NEW.merged_into_id, p.tenant_id, p.ring_size, p.partner_name, p.partner_ring_size, p.metals,
         p.style_notes, p.budget_min, p.budget_max, p.no_followups, p.updated_by
    FROM customer_preferences p
   WHERE p.customer_id = NEW.id AND p.tenant_id = NEW.tenant_id
  ON CONFLICT (customer_id) DO UPDATE SET
    ring_size         = COALESCE(customer_preferences.ring_size, EXCLUDED.ring_size),
    partner_name      = COALESCE(customer_preferences.partner_name, EXCLUDED.partner_name),
    partner_ring_size = COALESCE(customer_preferences.partner_ring_size, EXCLUDED.partner_ring_size),
    metals            = CASE WHEN cardinality(customer_preferences.metals) = 0
                             THEN EXCLUDED.metals ELSE customer_preferences.metals END,
    style_notes       = COALESCE(customer_preferences.style_notes, EXCLUDED.style_notes),
    budget_min        = COALESCE(customer_preferences.budget_min, EXCLUDED.budget_min),
    budget_max        = COALESCE(customer_preferences.budget_max, EXCLUDED.budget_max),
    no_followups      = customer_preferences.no_followups OR EXCLUDED.no_followups,
    updated_at        = now()
  WHERE customer_preferences.tenant_id = EXCLUDED.tenant_id;

  IF NEW.salesperson_id IS NOT NULL AND clienteling_is_staff(NEW.tenant_id, NEW.salesperson_id) THEN
    SELECT c.salesperson_id INTO v_kept_sp
      FROM customers c
     WHERE c.id = NEW.merged_into_id AND c.tenant_id = NEW.tenant_id;
    IF v_kept_sp IS NULL THEN
      INSERT INTO customer_salesperson_events (tenant_id, customer_id, from_user, to_user, how, by_user)
      VALUES (NEW.tenant_id, NEW.merged_into_id, NULL, NEW.salesperson_id, 'merge', NEW.updated_by);
      PERFORM set_config('app.clienteling_assign', 'on', true);
      UPDATE customers
         SET salesperson_id = NEW.salesperson_id, salesperson_assigned_at = now()
       WHERE id = NEW.merged_into_id AND tenant_id = NEW.tenant_id;
      PERFORM set_config('app.clienteling_assign', 'off', true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
