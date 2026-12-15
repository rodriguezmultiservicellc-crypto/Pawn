-- 0247 — Sales CRM (clienteling), phase 4: opportunities (Eddy, 2026-12-15;
-- spec docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
--
-- 1. customer_opportunities: something a customer is shopping for. Never
--    deleted; frozen once won or lost. The guard stamps closed_at / closed_by.
--    RLS on, NO policy. Its lists are also in src/lib/clienteling/opportunities.ts.
-- 2. customer_opportunity_events: every stage it was in. Append-only, written
--    ONLY by the trigger on customer_opportunities (flag app.clienteling_opp_log).
-- 3. customer_followups.opportunity_id: the opportunity a follow-up is about.
--    Set when the follow-up is made, never changed.
-- 4. customer_salesperson_set() / _bulk() carry open opportunities like open
--    follow-ups; a merge moves opportunities and their events; a deleted
--    customer's open opportunities end as lost.
--
-- Rollback: re-run 0245's clienteling_follow_merge and 0243's
-- customer_salesperson_set, customer_salesperson_bulk,
-- clienteling_customer_deleted and customer_followups_guard; DROP TRIGGER
-- trg_customer_followups_opportunity ON customer_followups; DROP FUNCTION
-- customer_followups_opportunity_check; ALTER TABLE customer_followups DROP
-- COLUMN opportunity_id; DROP TABLE customer_opportunity_events,
-- customer_opportunities (their triggers go with them); DROP FUNCTION
-- customer_opportunity_events_guard, customer_opportunities_log,
-- customer_opportunities_guard.
-- ============================================================================

-- 1. Opportunities ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_opportunities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  customer_id     UUID NOT NULL REFERENCES public.customers(id),
  title           TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  -- Also OPP_KINDS / OPP_STAGES / OPP_SOURCES in src/lib/clienteling/opportunities.ts.
  kind            TEXT NOT NULL CHECK (kind IN ('bridal', 'custom', 'timepiece', 'other')),
  stage           TEXT NOT NULL DEFAULT 'new'
                  CHECK (stage IN ('new', 'contacted', 'appointment', 'quoted', 'won', 'lost')),
  estimated_value NUMERIC(18,4) CHECK (estimated_value IS NULL OR (estimated_value >= 0 AND estimated_value < 100000000)),
  -- The SHOP's day.
  expected_on     DATE,
  -- NULL = nobody has it.
  owner_id        UUID REFERENCES auth.users(id),
  source          TEXT NOT NULL DEFAULT 'walk_in'
                  CHECK (source IN ('walk_in', 'phone', 'website', 'referral', 'ring_builder', 'other')),
  -- Empty in this build: the bridal builder (project 2) keeps a saved design here.
  details         JSONB,
  custom_quote_id UUID REFERENCES public.custom_quotes(id),
  won_sale_id     UUID REFERENCES public.sales(id),
  won_layaway_id  UUID REFERENCES public.layaways(id),
  lost_reason     TEXT CHECK (lost_reason IS NULL OR length(lost_reason) <= 300),
  closed_at       TIMESTAMPTZ,
  closed_by       UUID REFERENCES auth.users(id),
  created_by      UUID REFERENCES auth.users(id),
  -- Who made the last change: the events trigger reads it. Every app write sets it.
  updated_by      UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_opportunities_closed CHECK ((stage IN ('won', 'lost')) = (closed_at IS NOT NULL)),
  CONSTRAINT customer_opportunities_lost CHECK ((stage = 'lost') = (lost_reason IS NOT NULL AND length(btrim(lost_reason)) > 0)),
  CONSTRAINT customer_opportunities_won CHECK (stage = 'won' OR (won_sale_id IS NULL AND won_layaway_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_opportunities_open
  ON public.customer_opportunities (tenant_id, owner_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customer_opportunities_customer
  ON public.customer_opportunities (tenant_id, customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_opportunities_closed
  ON public.customer_opportunities (tenant_id, stage, closed_at DESC) WHERE closed_at IS NOT NULL;
ALTER TABLE public.customer_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_opportunities FROM anon, authenticated;

-- Never deleted. What it IS never changes. Once won or lost, nothing changes —
-- except that a merge moves it to the kept customer. Closing stamps
-- closed_at / closed_by here, so no writer can forget or forge them.
CREATE OR REPLACE FUNCTION public.customer_opportunities_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
                        AND s.customer_id = NEW.customer_id) THEN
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
$$;
DROP TRIGGER IF EXISTS trg_customer_opportunities_guard ON public.customer_opportunities;
CREATE TRIGGER trg_customer_opportunities_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_opportunities
FOR EACH ROW EXECUTE FUNCTION public.customer_opportunities_guard();
REVOKE ALL ON FUNCTION public.customer_opportunities_guard() FROM PUBLIC, anon, authenticated;

-- 2. Every stage it was in --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_opportunity_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  opportunity_id UUID NOT NULL REFERENCES public.customer_opportunities(id),
  customer_id    UUID NOT NULL REFERENCES public.customers(id),
  -- NULL = it was opened.
  from_stage     TEXT CHECK (from_stage IS NULL OR from_stage IN ('new', 'contacted', 'appointment', 'quoted')),
  to_stage       TEXT NOT NULL CHECK (to_stage IN ('new', 'contacted', 'appointment', 'quoted', 'won', 'lost')),
  -- NULL = the program (a deleted customer's opportunity ending as lost).
  by_user        UUID REFERENCES auth.users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_opportunity_events_customer
  ON public.customer_opportunity_events (tenant_id, customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_opportunity_events_opportunity
  ON public.customer_opportunity_events (opportunity_id, created_at);
ALTER TABLE public.customer_opportunity_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_opportunity_events FROM anon, authenticated;

-- Written only by customer_opportunities_log (the flag); never edited or
-- deleted — except that a merge moves a row to the kept customer.
CREATE OR REPLACE FUNCTION public.customer_opportunity_events_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_opportunity_event_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(current_setting('app.clienteling_opp_log', true), '') <> 'on' THEN
      RAISE EXCEPTION 'customer_opportunity_event_append_only' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
     OR NEW.from_stage IS DISTINCT FROM OLD.from_stage
     OR NEW.to_stage IS DISTINCT FROM OLD.to_stage
     OR NEW.by_user IS DISTINCT FROM OLD.by_user
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_opportunity_event_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_opportunity_event_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_opportunity_events_guard ON public.customer_opportunity_events;
CREATE TRIGGER trg_customer_opportunity_events_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_opportunity_events
FOR EACH ROW EXECUTE FUNCTION public.customer_opportunity_events_guard();
REVOKE ALL ON FUNCTION public.customer_opportunity_events_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.customer_opportunities_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.stage IS NOT DISTINCT FROM OLD.stage THEN
    RETURN NEW;
  END IF;
  PERFORM set_config('app.clienteling_opp_log', 'on', true);
  INSERT INTO customer_opportunity_events (tenant_id, opportunity_id, customer_id, from_stage, to_stage, by_user)
  VALUES (NEW.tenant_id, NEW.id, NEW.customer_id,
          CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.stage END,
          NEW.stage,
          CASE WHEN TG_OP = 'INSERT' THEN NEW.created_by ELSE NEW.updated_by END);
  PERFORM set_config('app.clienteling_opp_log', 'off', true);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_opportunities_log ON public.customer_opportunities;
CREATE TRIGGER trg_customer_opportunities_log
AFTER INSERT OR UPDATE OF stage ON public.customer_opportunities
FOR EACH ROW EXECUTE FUNCTION public.customer_opportunities_log();
REVOKE ALL ON FUNCTION public.customer_opportunities_log() FROM PUBLIC, anon, authenticated;

-- 3. A follow-up about an opportunity ----------------------------------------------
ALTER TABLE public.customer_followups
  ADD COLUMN IF NOT EXISTS opportunity_id UUID REFERENCES public.customer_opportunities(id);
CREATE INDEX IF NOT EXISTS idx_customer_followups_opportunity
  ON public.customer_followups (tenant_id, opportunity_id) WHERE status = 'open' AND opportunity_id IS NOT NULL;

-- Chosen when the follow-up is made: an OPEN opportunity of the same customer.
CREATE OR REPLACE FUNCTION public.customer_followups_opportunity_check()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.opportunity_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM customer_opportunities o
        WHERE o.id = NEW.opportunity_id AND o.tenant_id = NEW.tenant_id
          AND o.customer_id = NEW.customer_id AND o.closed_at IS NULL) THEN
    RAISE EXCEPTION 'customer_followup_wrong_opportunity' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_followups_opportunity ON public.customer_followups;
CREATE TRIGGER trg_customer_followups_opportunity
BEFORE INSERT ON public.customer_followups
FOR EACH ROW EXECUTE FUNCTION public.customer_followups_opportunity_check();
REVOKE ALL ON FUNCTION public.customer_followups_opportunity_check() FROM PUBLIC, anon, authenticated;

-- 0243's guard, plus: the opportunity a follow-up is about never changes.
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
     OR NEW.occasion_key IS DISTINCT FROM OLD.occasion_key
     OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id THEN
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
REVOKE ALL ON FUNCTION public.customer_followups_guard() FROM PUBLIC, anon, authenticated;

-- 4. The salesperson writer carries open opportunities too -------------------------
-- Same nine arguments as 0243: CREATE OR REPLACE keeps its grants.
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

  -- The customer's open follow-ups and open opportunities that were the old
  -- salesperson's (or nobody's, when the customer had none) go with the
  -- customer. One somebody gave to a third person stays with that person.
  UPDATE customer_followups
     SET assigned_to = p_to
   WHERE tenant_id = p_tenant AND customer_id = p_customer AND status = 'open'
     AND assigned_to IS NOT DISTINCT FROM v_cust.salesperson_id;
  UPDATE customer_opportunities
     SET owner_id = p_to, updated_by = p_by
   WHERE tenant_id = p_tenant AND customer_id = p_customer AND closed_at IS NULL
     AND owner_id IS NOT DISTINCT FROM v_cust.salesperson_id;
  RETURN v_id;
END;
$$;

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

  -- No customer left: the person's other open follow-ups and opportunities
  -- (on customers that are not theirs) move too.
  IF v_n = 0 THEN
    UPDATE customer_followups
       SET assigned_to = p_to
     WHERE tenant_id = p_tenant AND status = 'open' AND assigned_to = p_from;
    UPDATE customer_opportunities
       SET owner_id = p_to, updated_by = p_by
     WHERE tenant_id = p_tenant AND closed_at IS NULL AND owner_id = p_from;
  END IF;
  RETURN v_n;
END;
$$;

-- 5. Merge and delete --------------------------------------------------------------
-- 0245's function, plus the opportunities and their events.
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

-- A customer deleted (not merged): open follow-ups are dismissed, open
-- opportunities end as lost. A restore reopens neither. The reason is also
-- OPP_LOST_CUSTOMER_DELETED in src/lib/clienteling/opportunities.ts.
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
    UPDATE customer_opportunities
       SET stage = 'lost', lost_reason = 'customer deleted', updated_by = NULL
     WHERE tenant_id = NEW.tenant_id AND customer_id = NEW.id AND closed_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clienteling_customer_deleted() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
