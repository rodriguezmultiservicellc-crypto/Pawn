-- 0243 — Sales CRM (clienteling), phase 2: follow-ups (Eddy, 2026-12-14; spec
-- docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
--
-- 1. customer_followups: something a person promised to do for a customer.
--    Never deleted; frozen once closed (done / dismissed). RLS on, NO policy.
--    rule_key / occasion_key stay empty until phase 6 (automatic follow-ups):
--    the unique index on them is what will stop one occasion creating two.
-- 2. customer_salesperson_set() (0242) now carries the customer's OPEN
--    follow-ups that belonged to the old salesperson to the new one.
-- 3. customer_salesperson_bulk(): all of one person's customers to another,
--    500 at a time, plus that person's other open follow-ups.
-- 4. A merged customer's follow-ups follow the kept customer; a deleted
--    customer's open follow-ups are dismissed.
--
-- Rollback: DROP TRIGGER trg_clienteling_customer_deleted ON customers; DROP
-- FUNCTION clienteling_customer_deleted, customer_salesperson_bulk; re-run
-- 0242's customer_salesperson_set and clienteling_follow_merge; DROP TABLE
-- customer_followups (its trigger and guard function go with it).
-- ============================================================================

-- 1. The table ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_followups (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  customer_id  UUID NOT NULL REFERENCES public.customers(id),
  -- The list is also FOLLOWUP_ACTIONS in src/lib/clienteling/followups.ts.
  action       TEXT NOT NULL CHECK (action IN ('call', 'text', 'email', 'visit', 'appointment', 'other')),
  title        TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  note         TEXT CHECK (note IS NULL OR length(note) <= 1000),
  -- The SHOP's day and wall clock (tenants.timezone), never UTC.
  due_on       DATE NOT NULL,
  due_time     TIME,
  first_due_on DATE NOT NULL,
  -- NULL = the unassigned list.
  assigned_to  UUID REFERENCES auth.users(id),
  rule_key     TEXT,
  occasion_key TEXT,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
  closed_at    TIMESTAMPTZ,
  closed_by    UUID REFERENCES auth.users(id),
  outcome      TEXT CHECK (outcome IS NULL OR length(outcome) <= 300),
  -- NULL = the program made it (phase 6).
  created_by   UUID REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (action <> 'appointment' OR due_time IS NOT NULL),
  CHECK ((status = 'open') = (closed_at IS NULL)),
  CHECK ((rule_key IS NULL) = (occasion_key IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_followups_open
  ON public.customer_followups (tenant_id, assigned_to, due_on) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_customer_followups_customer
  ON public.customer_followups (tenant_id, customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_customer_followups_occasion
  ON public.customer_followups (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL;
ALTER TABLE public.customer_followups ENABLE ROW LEVEL SECURITY;

-- Never deleted. What it IS never changes. Once closed, nothing changes —
-- except that a merge moves it to the kept customer.
CREATE OR REPLACE FUNCTION public.customer_followups_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_followup_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.first_due_on IS DISTINCT FROM OLD.first_due_on
     OR NEW.rule_key IS DISTINCT FROM OLD.rule_key
     OR NEW.occasion_key IS DISTINCT FROM OLD.occasion_key THEN
    RAISE EXCEPTION 'customer_followup_frozen_field' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_followup_frozen_field' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF OLD.status <> 'open' AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR NEW.action IS DISTINCT FROM OLD.action
    OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.note IS DISTINCT FROM OLD.note
    OR NEW.due_on IS DISTINCT FROM OLD.due_on
    OR NEW.due_time IS DISTINCT FROM OLD.due_time
    OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
    OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
    OR NEW.closed_by IS DISTINCT FROM OLD.closed_by
    OR NEW.outcome IS DISTINCT FROM OLD.outcome) THEN
    RAISE EXCEPTION 'customer_followup_closed' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_followups_guard ON public.customer_followups;
CREATE TRIGGER trg_customer_followups_guard
BEFORE UPDATE OR DELETE ON public.customer_followups
FOR EACH ROW EXECUTE FUNCTION public.customer_followups_guard();

-- 2. The salesperson writer carries the open follow-ups ------------------------
-- Same nine arguments as 0242: CREATE OR REPLACE keeps its grants.
CREATE OR REPLACE FUNCTION public.customer_salesperson_set(
  p_tenant             UUID,
  p_customer           UUID,
  p_to                 UUID,
  p_how                TEXT,
  p_by                 UUID,
  p_reason             TEXT,
  p_only_if_unassigned BOOLEAN DEFAULT FALSE,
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

  -- The customer's open follow-ups that were the old salesperson's (or
  -- nobody's, when the customer had none) go with the customer. One somebody
  -- gave to a third person stays with that person.
  UPDATE customer_followups
     SET assigned_to = p_to
   WHERE tenant_id = p_tenant AND customer_id = p_customer AND status = 'open'
     AND assigned_to IS NOT DISTINCT FROM v_cust.salesperson_id;
  RETURN v_id;
END;
$$;

-- 3. Everyone of one person, in batches -----------------------------------------
-- Returns how many customers moved in THIS call; the app calls it again until
-- it answers 0. When no customer is left, the person's other open follow-ups
-- (on customers that are not theirs) move too.
CREATE OR REPLACE FUNCTION public.customer_salesperson_bulk(
  p_tenant UUID,
  p_from   UUID,
  p_to     UUID,
  p_by     UUID,
  p_reason TEXT,
  p_limit  INT DEFAULT 500
) RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r   RECORD;
  v_n INT := 0;
BEGIN
  IF p_from IS NULL OR p_to IS NOT DISTINCT FROM p_from THEN
    RAISE EXCEPTION 'salesperson_invalid';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = p_tenant AND t.has_clienteling) THEN
    RAISE EXCEPTION 'clienteling_off';
  END IF;
  IF p_to IS NOT NULL AND NOT clienteling_is_staff(p_tenant, p_to) THEN
    RAISE EXCEPTION 'salesperson_not_staff';
  END IF;

  FOR r IN
    SELECT c.id FROM customers c
     WHERE c.tenant_id = p_tenant AND c.salesperson_id = p_from AND c.deleted_at IS NULL
     ORDER BY c.id
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 500), 1000))
  LOOP
    IF customer_salesperson_set(p_tenant, r.id, p_to, 'bulk', p_by, p_reason) IS NOT NULL THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;

  IF v_n = 0 THEN
    UPDATE customer_followups
       SET assigned_to = p_to
     WHERE tenant_id = p_tenant AND status = 'open' AND assigned_to = p_from;
  END IF;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_salesperson_bulk(UUID, UUID, UUID, UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_salesperson_bulk(UUID, UUID, UUID, UUID, TEXT, INT) TO service_role;
REVOKE ALL ON FUNCTION public.customer_followups_guard() FROM PUBLIC, anon, authenticated;

-- 4. Merge and delete -------------------------------------------------------------
-- 0242's function, plus the follow-ups.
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

  UPDATE customer_followups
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

-- A customer deleted (not merged): their open follow-ups are dismissed. A
-- restore does not reopen them.
CREATE OR REPLACE FUNCTION public.clienteling_customer_deleted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND NEW.merged_into_id IS NULL THEN
    UPDATE customer_followups
       SET status = 'dismissed', outcome = 'customer deleted', closed_at = now()
     WHERE tenant_id = NEW.tenant_id AND customer_id = NEW.id AND status = 'open';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_clienteling_customer_deleted ON public.customers;
CREATE TRIGGER trg_clienteling_customer_deleted
AFTER UPDATE OF deleted_at ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.clienteling_customer_deleted();

REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clienteling_customer_deleted() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
