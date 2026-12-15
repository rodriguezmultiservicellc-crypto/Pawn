-- 0250 — Sales CRM (clienteling), phase 5: what the code review found
-- (Eddy, 2026-12-15).
--
-- 1. inventory_available_by_item_keys(p_tenant, p_keys TEXT[]): the
--    available, not deleted pieces of these items (same_item_key, rule 62).
--    Why: both callers (the wish list's "in stock now" and the inventory
--    list's "Qty available") sent the keys through PostgREST's in.(…), and
--    postgrest-js only double-quotes a value holding , ( ) — it never escapes
--    " or \. A key like `d:20" cuban link` (454 distinct live keys hold " or \)
--    then matched nothing ("Not in stock now" while it is on the shelf) or
--    failed the whole request. An array in the RPC body has no such problem.
--    SECURITY INVOKER: the inventory list calls it with the person's own
--    sign-in (RLS on inventory_items applies as before), the wish list with
--    the service role after its permission check. Returns inventory_items rows
--    so the caller picks its columns and pages with .order('id').range().
--    Signed-in users must call it: EXECUTE stays for authenticated (and
--    service_role), taken from PUBLIC and anon by name (rule 53).
-- 2. customer_opportunities_guard() (0247): won_sale_id must point at a sale
--    that is not deleted, not voided (voided_at) and not status 'voided' — a
--    cancelled layaway leaves its sale 'voided' with voided_at EMPTY (rule 47),
--    the same rule 0249 gave the wish list. Everything else is the LIVE body
--    (pg_get_functiondef, 2026-12-15), unchanged. The check runs only when the
--    link is set or changed: links already saved are left as they are.
--
-- Rollback: DROP FUNCTION public.inventory_available_by_item_keys(UUID, TEXT[]);
-- re-run section 1 of 0247 for customer_opportunities_guard.
-- ============================================================================

-- 1. Pieces by item key ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_available_by_item_keys(p_tenant UUID, p_keys TEXT[])
RETURNS SETOF public.inventory_items
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT i.*
    FROM public.inventory_items i
   WHERE i.tenant_id = p_tenant
     AND i.same_item_key = ANY (p_keys)
     AND i.deleted_at IS NULL
     AND i.status = 'available'
$$;

REVOKE ALL ON FUNCTION public.inventory_available_by_item_keys(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_available_by_item_keys(UUID, TEXT[]) TO authenticated, service_role;

-- 2. A won opportunity's sale is a live sale ---------------------------------------
CREATE OR REPLACE FUNCTION public.customer_opportunities_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_opportunity_no_delete' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.stage IN ('won', 'lost') THEN
      RAISE EXCEPTION 'customer_opportunity_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id AND c.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'customer_opportunity_wrong_store' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'customer_opportunity_frozen_field' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      SELECT EXISTS (
        SELECT 1 FROM customers c
         WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
           AND c.tenant_id = OLD.tenant_id
      ) INTO v_merged;
      IF NOT v_merged THEN
        RAISE EXCEPTION 'customer_opportunity_frozen_field' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF OLD.stage IN ('won', 'lost') THEN
      IF NEW.stage IS DISTINCT FROM OLD.stage
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.kind IS DISTINCT FROM OLD.kind
         OR NEW.estimated_value IS DISTINCT FROM OLD.estimated_value
         OR NEW.expected_on IS DISTINCT FROM OLD.expected_on
         OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
         OR NEW.source IS DISTINCT FROM OLD.source
         OR NEW.details IS DISTINCT FROM OLD.details
         OR NEW.custom_quote_id IS DISTINCT FROM OLD.custom_quote_id
         OR NEW.won_sale_id IS DISTINCT FROM OLD.won_sale_id
         OR NEW.won_layaway_id IS DISTINCT FROM OLD.won_layaway_id
         OR NEW.lost_reason IS DISTINCT FROM OLD.lost_reason
         OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
         OR NEW.closed_by IS DISTINCT FROM OLD.closed_by THEN
        RAISE EXCEPTION 'customer_opportunity_closed' USING ERRCODE = 'P0001';
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    -- Open until now. Closing is stamped here; an open one is never stamped.
    IF NEW.stage IN ('won', 'lost') THEN
      NEW.closed_at := now();
      NEW.closed_by := NEW.updated_by;
    ELSE
      NEW.closed_at := NULL;
      NEW.closed_by := NULL;
    END IF;
  END IF;

  -- The owner is someone who can hold a customer at this store.
  IF NEW.owner_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.owner_id IS DISTINCT FROM OLD.owner_id)
     AND NOT clienteling_is_staff(NEW.tenant_id, NEW.owner_id) THEN
    RAISE EXCEPTION 'customer_opportunity_owner_not_staff' USING ERRCODE = 'P0001';
  END IF;

  -- A link points at THIS store's record of THIS customer.
  IF NEW.custom_quote_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.custom_quote_id IS DISTINCT FROM OLD.custom_quote_id)
     AND NOT EXISTS (SELECT 1 FROM custom_quotes q
                      WHERE q.id = NEW.custom_quote_id AND q.tenant_id = NEW.tenant_id
                        AND q.customer_id = NEW.customer_id) THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.won_sale_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.won_sale_id IS DISTINCT FROM OLD.won_sale_id)
     AND NOT EXISTS (SELECT 1 FROM sales s
                      WHERE s.id = NEW.won_sale_id AND s.tenant_id = NEW.tenant_id
                        AND s.customer_id = NEW.customer_id
                        AND s.deleted_at IS NULL AND s.voided_at IS NULL
                        -- A cancelled layaway (cash, store credit or moved, rule 47) leaves its
                        -- sale 'voided' with voided_at EMPTY: the status counts too (as 0249).
                        AND s.status <> 'voided') THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.won_layaway_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.won_layaway_id IS DISTINCT FROM OLD.won_layaway_id)
     AND NOT EXISTS (SELECT 1 FROM layaways l
                      WHERE l.id = NEW.won_layaway_id AND l.tenant_id = NEW.tenant_id
                        AND l.customer_id = NEW.customer_id) THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_opportunities_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
