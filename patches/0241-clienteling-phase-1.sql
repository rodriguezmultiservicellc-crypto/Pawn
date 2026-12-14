-- 0241 — Sales CRM (clienteling), phase 1 (Eddy, 2026-12-14; spec
-- docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
--
-- 1. tenants.has_clienteling: the store switch (off by default) and the day
--    it was first turned on (automatic follow-ups, phase 6, never look
--    before it).
-- 2. customers.salesperson_id: who a customer belongs to. ONE writer,
--    customer_salesperson_set(); a guard trigger refuses any other write.
--    History in the append-only customer_salesperson_events.
-- 3. customer_preferences (one row per customer) and customer_dates (dates
--    other than the birthday).
-- 4. Staff notes on a customer: record_notes gains the kind 'customer'.
-- 5. A merged customer's dates, preferences and salesperson follow the
--    customer that was kept.
--
-- Every new table: RLS on, NO policy — service role after the permission
-- check. No existing policy is touched.
--
-- Rollback: DROP TRIGGER trg_clienteling_follow_merge, trg_customers_
-- salesperson_guard ON customers; DROP TRIGGER trg_tenants_clienteling_stamp
-- ON tenants; DROP FUNCTION customer_salesperson_set, clienteling_is_staff,
-- clienteling_follow_merge, customers_salesperson_guard,
-- tenants_clienteling_stamp, customer_salesperson_events_append_only; DROP
-- TABLE customer_dates, customer_preferences, customer_salesperson_events;
-- ALTER TABLE customers DROP COLUMN salesperson_id, salesperson_assigned_at;
-- ALTER TABLE tenants DROP COLUMN has_clienteling, clienteling_enabled_at;
-- re-run 0207's record_notes CHECK.
-- ============================================================================

-- 1. The store switch -------------------------------------------------------
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_clienteling        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS clienteling_enabled_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.tenants_clienteling_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.has_clienteling AND NEW.clienteling_enabled_at IS NULL THEN
    NEW.clienteling_enabled_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_clienteling_stamp ON public.tenants;
CREATE TRIGGER trg_tenants_clienteling_stamp
BEFORE INSERT OR UPDATE OF has_clienteling ON public.tenants
FOR EACH ROW EXECUTE FUNCTION public.tenants_clienteling_stamp();

-- 2. Who a customer belongs to ----------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS salesperson_id          UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS salesperson_assigned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_customers_salesperson
  ON public.customers (tenant_id, salesperson_id)
  WHERE deleted_at IS NULL AND salesperson_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.customer_salesperson_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  from_user   UUID REFERENCES auth.users(id),
  to_user     UUID REFERENCES auth.users(id),
  -- The list is also SALESPERSON_HOW in src/lib/clienteling/model.ts.
  how         TEXT NOT NULL CHECK (how IN (
                'auto_sale', 'auto_layaway', 'auto_quote',
                'claimed', 'handed_over', 'manager', 'bulk', 'merge')),
  reason      TEXT CHECK (reason IS NULL OR length(reason) <= 300),
  by_user     UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_salesperson_events_customer
  ON public.customer_salesperson_events (customer_id, created_at DESC);
ALTER TABLE public.customer_salesperson_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.customer_salesperson_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'customer_salesperson_events is append-only';
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_salesperson_events_append_only ON public.customer_salesperson_events;
CREATE TRIGGER trg_customer_salesperson_events_append_only
BEFORE UPDATE OR DELETE ON public.customer_salesperson_events
FOR EACH ROW EXECUTE FUNCTION public.customer_salesperson_events_append_only();

-- Only customer_salesperson_set() (and the merge trigger) write the column.
CREATE OR REPLACE FUNCTION public.customers_salesperson_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(current_setting('app.clienteling_assign', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.salesperson_id IS NOT NULL OR NEW.salesperson_assigned_at IS NOT NULL THEN
      RAISE EXCEPTION 'salesperson_write_refused';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.salesperson_id IS DISTINCT FROM OLD.salesperson_id
     OR NEW.salesperson_assigned_at IS DISTINCT FROM OLD.salesperson_assigned_at THEN
    RAISE EXCEPTION 'salesperson_write_refused';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customers_salesperson_guard ON public.customers;
CREATE TRIGGER trg_customers_salesperson_guard
BEFORE INSERT OR UPDATE OF salesperson_id, salesperson_assigned_at ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.customers_salesperson_guard();

-- A person who may hold customers at this store: active staff of the store
-- (never a portal customer, never a phone locked to quick intake), or an
-- active chain admin at its HQ.
CREATE OR REPLACE FUNCTION public.clienteling_is_staff(p_tenant UUID, p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM user_tenants ut
     WHERE ut.user_id = p_user
       AND ut.is_active
       AND ut.role::text <> 'client'
       AND NOT ut.quick_intake_only
       AND (
         ut.tenant_id = p_tenant
         OR (ut.role::text = 'chain_admin'
             AND ut.tenant_id = (SELECT t.parent_tenant_id FROM tenants t WHERE t.id = p_tenant))
       )
  );
$$;

-- The ONE writer. Returns the history row's id, or NULL when nothing changed
-- (same person, or p_only_if_unassigned and the customer already has one —
-- that flag is what makes the counter's automatic assignment safe when two
-- clerks ring the same customer at once).
CREATE OR REPLACE FUNCTION public.customer_salesperson_set(
  p_tenant             UUID,
  p_customer           UUID,
  p_to                 UUID,
  p_how                TEXT,
  p_by                 UUID,
  p_reason             TEXT,
  p_only_if_unassigned BOOLEAN DEFAULT FALSE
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

-- 3. Preferences and dates ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_preferences (
  customer_id       UUID PRIMARY KEY REFERENCES public.customers(id),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  ring_size         TEXT CHECK (ring_size IS NULL OR length(ring_size) <= 20),
  partner_name      TEXT CHECK (partner_name IS NULL OR length(partner_name) <= 120),
  partner_ring_size TEXT CHECK (partner_ring_size IS NULL OR length(partner_ring_size) <= 20),
  -- The words are PREFERENCE_METALS in src/lib/clienteling/model.ts.
  metals            TEXT[] NOT NULL DEFAULT '{}',
  style_notes       TEXT CHECK (style_notes IS NULL OR length(style_notes) <= 1000),
  budget_min        NUMERIC(18,4) CHECK (budget_min IS NULL OR budget_min >= 0),
  budget_max        NUMERIC(18,4) CHECK (budget_max IS NULL OR budget_max >= 0),
  -- "Do not contact for sales": no automatic follow-up, no message from the CRM.
  no_followups      BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by        UUID REFERENCES auth.users(id),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min)
);
CREATE INDEX IF NOT EXISTS idx_customer_preferences_tenant
  ON public.customer_preferences (tenant_id);
ALTER TABLE public.customer_preferences ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.customer_dates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  -- The list is also DATE_KINDS in src/lib/clienteling/model.ts.
  kind        TEXT NOT NULL CHECK (kind IN ('anniversary', 'partner_birthday', 'other')),
  label       TEXT CHECK (label IS NULL OR length(btrim(label)) BETWEEN 1 AND 60),
  month       SMALLINT NOT NULL CHECK (month BETWEEN 1 AND 12),
  day         SMALLINT NOT NULL CHECK (day BETWEEN 1 AND 31),
  year        SMALLINT CHECK (year IS NULL OR year BETWEEN 1900 AND 2100),
  created_by  UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  deleted_by  UUID REFERENCES auth.users(id),
  CHECK (kind <> 'other' OR label IS NOT NULL),
  CHECK (day <= CASE WHEN month = 2 THEN 29 WHEN month IN (4, 6, 9, 11) THEN 30 ELSE 31 END)
);
CREATE INDEX IF NOT EXISTS idx_customer_dates_customer
  ON public.customer_dates (tenant_id, customer_id) WHERE deleted_at IS NULL;
ALTER TABLE public.customer_dates ENABLE ROW LEVEL SECURITY;

-- 4. Staff notes on a customer (rule 58: a new kind, never a copy) ------------
ALTER TABLE public.record_notes DROP CONSTRAINT IF EXISTS record_notes_record_kind_check;
ALTER TABLE public.record_notes ADD CONSTRAINT record_notes_record_kind_check
  CHECK (record_kind IN ('layaway', 'loan', 'sale', 'repair', 'customer'));

-- 5. A merged customer's CRM data follows the kept customer -------------------
-- (merge_customers sets merged_into_id first, patches/0091.) Notes are NOT
-- moved (record_notes never changes): the tab reads the merged records' notes
-- along with the kept customer's.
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

  UPDATE customer_dates SET customer_id = NEW.merged_into_id WHERE customer_id = NEW.id;

  -- Preferences: the kept customer's own; blanks filled from the merged one.
  INSERT INTO customer_preferences
    (customer_id, tenant_id, ring_size, partner_name, partner_ring_size, metals,
     style_notes, budget_min, budget_max, no_followups, updated_by)
  SELECT NEW.merged_into_id, p.tenant_id, p.ring_size, p.partner_name, p.partner_ring_size, p.metals,
         p.style_notes, p.budget_min, p.budget_max, p.no_followups, p.updated_by
    FROM customer_preferences p
   WHERE p.customer_id = NEW.id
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
    updated_at        = now();

  -- The salesperson: the kept customer's, else the merged one's.
  IF NEW.salesperson_id IS NOT NULL THEN
    SELECT c.salesperson_id INTO v_kept_sp FROM customers c WHERE c.id = NEW.merged_into_id;
    IF v_kept_sp IS NULL THEN
      -- by_user: merge_customers stamps the merged record's updated_by with
      -- the person who merged.
      INSERT INTO customer_salesperson_events (tenant_id, customer_id, from_user, to_user, how, by_user)
      VALUES (NEW.tenant_id, NEW.merged_into_id, NULL, NEW.salesperson_id, 'merge', NEW.updated_by);
      PERFORM set_config('app.clienteling_assign', 'on', true);
      UPDATE customers
         SET salesperson_id = NEW.salesperson_id, salesperson_assigned_at = now()
       WHERE id = NEW.merged_into_id;
      PERFORM set_config('app.clienteling_assign', 'off', true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clienteling_follow_merge ON public.customers;
CREATE TRIGGER trg_clienteling_follow_merge
AFTER UPDATE OF merged_into_id ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.clienteling_follow_merge();

-- Locks (rule 53: by name, never FROM PUBLIC alone) ---------------------------
REVOKE ALL ON FUNCTION public.tenants_clienteling_stamp() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_salesperson_events_append_only() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customers_salesperson_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clienteling_is_staff(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clienteling_is_staff(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_salesperson_set(UUID, UUID, UUID, TEXT, UUID, TEXT, BOOLEAN) TO service_role;

NOTIFY pgrst, 'reload schema';
