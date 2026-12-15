-- 0242 — Sales CRM phase 1: what the code review found (2026-12-14).
--
-- 1. customers.merged_into_id is written ONLY by merge_customers(). The
--    staff RLS policy on customers lets a signed-in staff member update any
--    column of their store's customers, so until now one could set
--    merged_into_id by hand — and the triggers that follow a merge
--    (customer_alerts_follow_merge, 0222; clienteling_follow_merge, 0241) are
--    SECURITY DEFINER and trusted it, even toward a customer of ANOTHER
--    store. A guard trigger now refuses a change made with a staff sign-in
--    (the merge function runs as its owner, the service role is trusted) and
--    refuses a kept customer in another store whoever asks. A trigger, not a
--    policy: no RLS policy is touched.
--
-- 2. clienteling_follow_merge(): every statement scoped to the store; the
--    merged record's salesperson is carried over only while still staff.
--
-- 3. customer_salesperson_set() can be told what the caller SAW
--    (p_check_from + p_expect_from): if the customer's salesperson changed
--    since the page loaded, nothing is written (returns NULL) instead of
--    overwriting someone else's change. The old 7-argument signature is
--    dropped in the same transaction; a caller that sends those seven
--    arguments still works through the defaults.
--
-- Rollback: DROP TRIGGER trg_customers_merged_into_guard ON customers; DROP
-- FUNCTION customers_merged_into_guard(); re-run 0241's
-- clienteling_follow_merge and customer_salesperson_set (+ its grants) after
-- DROP FUNCTION customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT,
-- BOOLEAN, BOOLEAN, UUID).
-- ============================================================================

-- 1. Only the merge function writes merged_into_id -----------------------------
CREATE OR REPLACE FUNCTION public.customers_merged_into_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.merged_into_id IS NULL)
     OR (TG_OP = 'UPDATE' AND NEW.merged_into_id IS NOT DISTINCT FROM OLD.merged_into_id) THEN
    RETURN NEW;
  END IF;
  -- SECURITY INVOKER on purpose: current_user is the role the statement runs
  -- as. A staff sign-in through the API is 'authenticated'; merge_customers()
  -- is SECURITY DEFINER and runs as its owner.
  IF current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'merged_into_write_refused' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.merged_into_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM customers k
        WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'merged_into_other_store' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_merged_into_guard ON public.customers;
CREATE TRIGGER trg_customers_merged_into_guard
BEFORE INSERT OR UPDATE OF merged_into_id ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.customers_merged_into_guard();

REVOKE ALL ON FUNCTION public.customers_merged_into_guard() FROM PUBLIC, anon, authenticated;

-- 2. The merge follower, scoped to the store ------------------------------------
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
  -- The kept customer must be in the same store (the guard above refuses
  -- anything else; this function does not rely on it).
  IF NOT EXISTS (SELECT 1 FROM customers k
                  WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  UPDATE customer_dates
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  -- Preferences: the kept customer's own; blanks filled from the merged one.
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

  -- The salesperson: the kept customer's, else the merged one's — only while
  -- that person still works at the store.
  IF NEW.salesperson_id IS NOT NULL AND clienteling_is_staff(NEW.tenant_id, NEW.salesperson_id) THEN
    SELECT c.salesperson_id INTO v_kept_sp
      FROM customers c
     WHERE c.id = NEW.merged_into_id AND c.tenant_id = NEW.tenant_id;
    IF v_kept_sp IS NULL THEN
      -- by_user: merge_customers stamps the merged record's updated_by with
      -- the person who merged.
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

-- 3. The writer can be told what the caller saw ----------------------------------
DROP FUNCTION IF EXISTS public.customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT, BOOLEAN);

CREATE FUNCTION public.customer_salesperson_set(
  p_tenant             UUID,
  p_customer           UUID,
  p_to                 UUID,
  p_how                TEXT,
  p_by                 UUID,
  p_reason             TEXT,
  p_only_if_unassigned BOOLEAN DEFAULT FALSE,
  -- p_check_from: write only if the customer's salesperson is still
  -- p_expect_from (NULL = nobody) — what the caller's page showed.
  p_check_from         BOOLEAN DEFAULT FALSE,
  p_expect_from        UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cust RECORD;
  v_id   UUID;
BEGIN
  IF p_how NOT IN ('auto_sale', 'auto_layaway', 'auto_quote',
                   'claimed', 'handed_over', 'manager', 'bulk') THEN
    RAISE EXCEPTION 'salesperson_invalid';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = p_tenant AND t.has_clienteling) THEN
    RAISE EXCEPTION 'clienteling_off';
  END IF;

  SELECT c.id, c.salesperson_id INTO v_cust
    FROM customers c
   WHERE c.id = p_customer AND c.tenant_id = p_tenant AND c.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;

  IF p_to IS NOT NULL AND NOT clienteling_is_staff(p_tenant, p_to) THEN
    RAISE EXCEPTION 'salesperson_not_staff';
  END IF;
  IF COALESCE(p_only_if_unassigned, FALSE) AND v_cust.salesperson_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF COALESCE(p_check_from, FALSE) AND v_cust.salesperson_id IS DISTINCT FROM p_expect_from THEN
    RETURN NULL;
  END IF;
  IF v_cust.salesperson_id IS NOT DISTINCT FROM p_to THEN
    RETURN NULL;
  END IF;

  INSERT INTO customer_salesperson_events
    (tenant_id, customer_id, from_user, to_user, how, reason, by_user)
  VALUES (p_tenant, p_customer, v_cust.salesperson_id, p_to, p_how,
          nullif(btrim(coalesce(p_reason, '')), ''), p_by)
  RETURNING id INTO v_id;

  PERFORM set_config('app.clienteling_assign', 'on', true);
  UPDATE customers
     SET salesperson_id = p_to,
         salesperson_assigned_at = CASE WHEN p_to IS NULL THEN NULL ELSE now() END
   WHERE id = p_customer;
  PERFORM set_config('app.clienteling_assign', 'off', true);
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
