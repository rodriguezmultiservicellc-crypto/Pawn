# Sales CRM — Phase 2 (follow-ups, My day, Team) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A salesperson writes follow-ups on a customer ("call Maria Friday about the chain"), opens **My day** to see what is overdue, due today and coming up, marks them done or snoozes them; a manager sees the team's load on a **Team** page and reassigns one person's customers in bulk.

**Architecture:** One migration adds `customer_followups` (never deleted, frozen once closed), teaches the one salesperson writer to carry a customer's open follow-ups along, and adds the bulk reassign. Pure rules (validation, the My day buckets, snooze dates, the team summary) live in `src/lib/clienteling/followups.ts`, tested. Server reads load the store's OPEN follow-ups once and bucket them in memory; writes are conditional updates so two people acting on the same follow-up cannot overwrite each other. Two new pages (`/clienteling`, `/clienteling/team`), one card on the customer's Sales CRM tab, one line on the dashboard, one menu group.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres (raw SQL in `patches/`), zod v4, vitest, the EN + ES dictionary, Phosphor icons.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` — phase 2 of six. Phase 1 (`docs/superpowers/plans/2026-12-14-sales-crm-phase-1.md`) is built: read CLAUDE.md **rule 68** before anything else.

---

## Before you start — things this codebase does that you will not guess

- **Never touch an RLS policy** (rule 1). `customer_followups` gets `ENABLE ROW LEVEL SECURITY` and NO policy; it is read and written with `createAdminClient()` (service role) ONLY after `requirePermission(tenantId, 'clienteling.use')` and `clientelingOn(tenantId)`.
- **Functions are locked** with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (rule 53).
- **Local dev writes to the LIVE shop, and the Sales CRM is ON at Eddy's Jewelers.** Do not press a button in a browser that writes. Database functions are proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back.
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`.
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6).
- **"Today" is the SHOP's day** (`tenants.timezone`, rule 18) — never `new Date()` on the server for a due date.
- **A list that can pass 1,000 rows is paged** with `allRows` (`src/lib/reports/all-rows.ts`, rule 22).
- **A link added to the Sidebar is added to `MENU_LINKS` too** (rule 52; `src/lib/nav/menu-links.test.ts` reads the Sidebar's source and fails otherwise).
- **Commit by path** (never `git add -A`: `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` is another session's file). End every commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- The migration must be applied BEFORE code that uses it is pushed. If `patches/0243-*.sql` already exists, use the next free number everywhere this plan says 0243.

## Decisions made while planning (not in the spec)

- **Who may act on a follow-up:** the person it is assigned to; anyone with `clienteling.use` when it is unassigned (nobody, or a person who no longer works here / can no longer use the CRM); anyone with `clienteling.manage`.
- **Who a new follow-up may be given to:** yourself, nobody, or the customer's salesperson with `clienteling.use`; anyone in the staff list with `clienteling.manage`.
- **Reassigning a customer moves their OPEN follow-ups that belonged to the old salesperson** (or to nobody, when the customer had none). A follow-up someone deliberately gave to a third person stays with that person.
- **Bulk reassign also moves the person's other open follow-ups** (the ones on customers that are not theirs), because "everything of this person" is what a manager means when someone leaves. It works in batches of 500 customers so one call never runs long.
- **`opportunity_id` is NOT added now** (the opportunities table arrives in phase 4, which adds the column). `rule_key` / `occasion_key` ARE added now, empty, so phase 6 needs no table change.
- **Text / Email buttons on a follow-up arrive in phase 3** (messaging). Phase 2 rows have Call (the device's own dialer), Done, Snooze, Take it.
- **"Needs a next step"** on My day is about opportunities: phase 4.

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0243-clienteling-phase-2.sql` | new | `customer_followups` + guard; the writer moves follow-ups; bulk reassign; merge / delete followers |
| `src/lib/clienteling/followups.ts` | new | Pure rules: `cleanFollowup`, `snoozeDate`, `myDayBuckets`, `mayActOnFollowup`, `mayAssignFollowupTo`, `teamSummary`, date helpers |
| `src/lib/clienteling/followups.test.ts` | new | Their tests |
| `src/lib/clienteling/followups-server.ts` | new | `shopToday`, `loadMyDay`, `loadCustomerFollowups`, `loadTeam`, `myOpenCount` |
| `src/lib/clienteling/server.ts` | edit | export `namesOf` |
| `src/app/(staff)/clienteling/actions.ts` | new | add / close / snooze / take / assign / bulk reassign |
| `src/components/clienteling/FollowupList.tsx` | new | A list of follow-up rows with their buttons (client) |
| `src/components/clienteling/AddFollowupForm.tsx` | new | The add form (client) |
| `src/components/clienteling/CustomerFollowupsCard.tsx` | new | The card on the customer tab (client) |
| `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx` | edit | Mount the card |
| `src/app/(staff)/clienteling/page.tsx`, `content.tsx` | new | My day |
| `src/app/(staff)/clienteling/team/page.tsx`, `content.tsx` | new | Team |
| `src/app/(staff)/customers/[id]/page.tsx`, `content.tsx` | edit | `?tab=crm` opens the tab |
| `src/app/(staff)/dashboard/page.tsx`, `content.tsx` | edit | "N follow-ups today" line |
| `src/lib/nav/menu-links.ts`, `src/components/layout/Sidebar.tsx`, `src/app/(staff)/layout.tsx`, admin menu pages, `src/lib/nav/role-menu.ts`, `src/components/admin/MenuEditor.tsx` | edit | The menu group |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/sales-crm.md`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migration

**Files:**
- Create: `patches/0243-clienteling-phase-2.sql`

- [ ] **Step 1: Write the migration**

Create `patches/0243-clienteling-phase-2.sql` with exactly this:

```sql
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
```

- [ ] **Step 2: Dry run**

```bash
grep -v "^NOTIFY pgrst" patches/0243-clienteling-phase-2.sql > patches/zz-dry-0243.tmp.sql
cat >> patches/zz-dry-0243.tmp.sql <<'EOF'

DO $$
DECLARE
  v_tenant UUID; v_a UUID; v_b UUID; v_c UUID; v_s1 UUID; v_s2 UUID;
  v_f1 UUID; v_f2 UUID; v_f3 UUID; v_n INT; v_round INT;
  v_no_delete BOOLEAN := FALSE; v_closed_frozen BOOLEAN := FALSE; v_appt BOOLEAN := FALSE; v_field BOOLEAN := FALSE;
BEGIN
  SELECT id INTO v_tenant FROM tenants WHERE has_clienteling AND is_active ORDER BY clienteling_enabled_at LIMIT 1;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'FAIL: no store has the switch on'; END IF;
  SELECT ut.user_id INTO v_s1 FROM user_tenants ut
   WHERE ut.tenant_id = v_tenant AND ut.is_active AND ut.role::text IN ('owner', 'manager', 'pawn_clerk')
     AND NOT ut.quick_intake_only ORDER BY ut.created_at LIMIT 1;
  SELECT ut.user_id INTO v_s2 FROM user_tenants ut
   WHERE ut.tenant_id = v_tenant AND ut.is_active AND ut.role::text IN ('owner', 'manager', 'pawn_clerk')
     AND NOT ut.quick_intake_only AND ut.user_id <> v_s1 ORDER BY ut.created_at LIMIT 1;
  IF v_s2 IS NULL THEN RAISE EXCEPTION 'FAIL: the store needs two staff for this test'; END IF;
  SELECT c.id INTO v_a FROM customers c WHERE c.tenant_id = v_tenant AND c.deleted_at IS NULL AND c.salesperson_id IS NULL ORDER BY c.created_at LIMIT 1;
  SELECT c.id INTO v_b FROM customers c WHERE c.tenant_id = v_tenant AND c.deleted_at IS NULL AND c.salesperson_id IS NULL AND c.id <> v_a ORDER BY c.created_at LIMIT 1;
  SELECT c.id INTO v_c FROM customers c WHERE c.tenant_id = v_tenant AND c.deleted_at IS NULL AND c.salesperson_id IS NULL AND c.id NOT IN (v_a, v_b) ORDER BY c.created_at LIMIT 1;

  -- An appointment needs a time.
  BEGIN
    INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on) VALUES (v_tenant, v_a, 'appointment', 'x', current_date, current_date);
  EXCEPTION WHEN OTHERS THEN v_appt := TRUE;
  END;

  PERFORM customer_salesperson_set(v_tenant, v_a, v_s1, 'claimed', v_s1, NULL);
  INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to, created_by)
  VALUES (v_tenant, v_a, 'call', 'the salesperson''s', current_date, current_date, v_s1, v_s1) RETURNING id INTO v_f1;
  INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to, created_by)
  VALUES (v_tenant, v_a, 'call', 'given to someone else', current_date, current_date, v_s2, v_s1) RETURNING id INTO v_f2;

  -- Never deleted; a frozen field never changes.
  BEGIN DELETE FROM customer_followups WHERE id = v_f1;
  EXCEPTION WHEN OTHERS THEN v_no_delete := SQLERRM LIKE '%customer_followup_no_delete%'; END;
  BEGIN UPDATE customer_followups SET first_due_on = current_date + 1 WHERE id = v_f1;
  EXCEPTION WHEN OTHERS THEN v_field := SQLERRM LIKE '%customer_followup_frozen_field%'; END;

  -- Handing the customer over moves the salesperson's follow-up, not the other one.
  PERFORM customer_salesperson_set(v_tenant, v_a, NULL, 'handed_over', v_s1, NULL);
  IF (SELECT assigned_to FROM customer_followups WHERE id = v_f1) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: the salesperson''s follow-up did not become unassigned'; END IF;
  IF (SELECT assigned_to FROM customer_followups WHERE id = v_f2) IS DISTINCT FROM v_s2 THEN RAISE EXCEPTION 'FAIL: a follow-up given to someone else moved'; END IF;
  PERFORM customer_salesperson_set(v_tenant, v_a, v_s1, 'claimed', v_s1, NULL);
  IF (SELECT assigned_to FROM customer_followups WHERE id = v_f1) IS DISTINCT FROM v_s1 THEN RAISE EXCEPTION 'FAIL: the unassigned follow-up did not follow the new salesperson'; END IF;

  -- Snooze is allowed while open; closed is frozen.
  UPDATE customer_followups SET due_on = current_date + 3 WHERE id = v_f1;
  UPDATE customer_followups SET status = 'done', closed_at = now(), closed_by = v_s1, outcome = 'reached' WHERE id = v_f1;
  BEGIN UPDATE customer_followups SET outcome = 'changed my mind' WHERE id = v_f1;
  EXCEPTION WHEN OTHERS THEN v_closed_frozen := SQLERRM LIKE '%customer_followup_closed%'; END;

  -- Bulk: everything of v_s1 to v_s2, then the leftovers.
  PERFORM customer_salesperson_set(v_tenant, v_b, v_s1, 'claimed', v_s1, NULL);
  INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to, created_by)
  VALUES (v_tenant, v_c, 'visit', 'on a customer that is not theirs', current_date, current_date, v_s1, v_s1) RETURNING id INTO v_f3;
  -- As the app does: ask again until a call moves nobody (500 customers a call).
  v_n := 0;
  LOOP
    v_round := customer_salesperson_bulk(v_tenant, v_s1, v_s2, v_s1, 'dry run');
    EXIT WHEN v_round = 0;
    v_n := v_n + v_round;
  END LOOP;
  IF v_n < 2 THEN RAISE EXCEPTION 'FAIL: bulk moved % customers, expected at least 2', v_n; END IF;
  IF (SELECT assigned_to FROM customer_followups WHERE id = v_f3) IS DISTINCT FROM v_s2 THEN RAISE EXCEPTION 'FAIL: the leftover follow-up did not move'; END IF;
  IF EXISTS (SELECT 1 FROM customers WHERE tenant_id = v_tenant AND salesperson_id = v_s1 AND deleted_at IS NULL) THEN RAISE EXCEPTION 'FAIL: customers left with the old person'; END IF;

  -- Merge: follow-ups (closed ones too) go to the kept customer.
  UPDATE customers SET merged_into_id = v_b WHERE id = v_a;
  IF (SELECT count(*) FROM customer_followups WHERE customer_id = v_b AND id IN (v_f1, v_f2)) <> 2 THEN RAISE EXCEPTION 'FAIL: follow-ups did not follow the merge'; END IF;

  -- Delete: open follow-ups are dismissed.
  UPDATE customers SET deleted_at = now() WHERE id = v_c;
  IF (SELECT status FROM customer_followups WHERE id = v_f3) <> 'dismissed' THEN RAISE EXCEPTION 'FAIL: a deleted customer''s follow-up stayed open'; END IF;

  RAISE EXCEPTION 'DRY RUN: appointment_needs_time=% no_delete=% frozen_field=% closed_frozen=% bulk_moved=%',
    v_appt, v_no_delete, v_field, v_closed_frozen, v_n;
END $$;
EOF
node scripts/apply-migration.mjs patches/zz-dry-0243.tmp.sql; rm -f patches/zz-dry-0243.tmp.sql
```

Expected: `HTTP 400` with a message containing
`DRY RUN: appointment_needs_time=t no_delete=t frozen_field=t closed_frozen=t bulk_moved=` followed by a number ≥ 2 (it counts every customer that person really has, plus the two the test gave them).
A `FAIL:` line or an `=f` means the SQL is wrong: fix it and run again. If `UPDATE customers SET deleted_at = now()` is refused by the retention / delete guard for `v_c`, pick `v_c` from a customer with no loans (add `AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.customer_id = c.id)` to its SELECT) — do not remove the check.

- [ ] **Step 3: Apply, regenerate types, commit**

Write the in-flight note in Progress.txt (the `OPERATION IN FLIGHT` block: "patches/0243 being applied; on done: db:types, commit, push"), then:

```bash
node scripts/apply-migration.mjs patches/0243-clienteling-phase-2.sql
npm run db:types
npm run typecheck
```

Expected: `HTTP 201 OK`; `database.ts` gains `customer_followups` and `customer_salesperson_bulk`; typecheck exits 0. Restore the block to `OPERATION IN FLIGHT: none`, then:

```bash
git add patches/0243-clienteling-phase-2.sql src/types/database.ts Progress.txt
git commit -m "Sales CRM phase 2: follow-ups table, the writer carries follow-ups, bulk reassign (0243)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
git push origin HEAD HEAD:main
```

---

### Task 2: The pure rules

**Files:**
- Create: `src/lib/clienteling/followups.ts`
- Test: `src/lib/clienteling/followups.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/clienteling/followups.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  addDays,
  cleanFollowup,
  isUnassigned,
  isYmd,
  mayActOnFollowup,
  mayAssignFollowupTo,
  myDayBuckets,
  snoozeDate,
  teamSummary,
} from './followups'

describe('dates', () => {
  it('isYmd takes real calendar days only', () => {
    expect(isYmd('2026-12-14')).toBe(true)
    expect(isYmd('2028-02-29')).toBe(true)
    expect(isYmd('2026-02-29')).toBe(false)
    expect(isYmd('2026-13-01')).toBe(false)
    expect(isYmd('12/14/2026')).toBe(false)
    expect(isYmd('')).toBe(false)
  })

  it('addDays crosses months and years', () => {
    expect(addDays('2026-12-14', 1)).toBe('2026-12-15')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('cleanFollowup', () => {
  const base = { action: 'call', title: ' Call about the chain ', note: '', due_on: '2026-12-18', due_time: '' }

  it('trims and keeps what was typed', () => {
    expect(cleanFollowup(base)).toEqual({
      ok: true,
      value: { action: 'call', title: 'Call about the chain', note: null, due_on: '2026-12-18', due_time: null },
    })
    expect(cleanFollowup({ ...base, note: ' she likes rope ', due_time: '14:30' })).toEqual({
      ok: true,
      value: { action: 'call', title: 'Call about the chain', note: 'she likes rope', due_on: '2026-12-18', due_time: '14:30' },
    })
  })

  it('an appointment needs a time', () => {
    expect(cleanFollowup({ ...base, action: 'appointment' })).toEqual({ ok: false, error: 'time_required' })
    expect(cleanFollowup({ ...base, action: 'appointment', due_time: '09:00' }).ok).toBe(true)
  })

  it('refuses junk', () => {
    expect(cleanFollowup({ ...base, action: 'fax' })).toEqual({ ok: false, error: 'bad_action' })
    expect(cleanFollowup({ ...base, title: '   ' })).toEqual({ ok: false, error: 'title_required' })
    expect(cleanFollowup({ ...base, title: 'x'.repeat(121) })).toEqual({ ok: false, error: 'title_too_long' })
    expect(cleanFollowup({ ...base, note: 'x'.repeat(1001) })).toEqual({ ok: false, error: 'note_too_long' })
    expect(cleanFollowup({ ...base, due_on: '2026-02-30' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanFollowup({ ...base, due_on: '1999-12-31' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanFollowup({ ...base, due_time: '25:00' })).toEqual({ ok: false, error: 'bad_time' })
    expect(cleanFollowup({ ...base, due_time: '9am' })).toEqual({ ok: false, error: 'bad_time' })
  })
})

describe('snoozeDate', () => {
  it('counts from the shop\'s today', () => {
    expect(snoozeDate('2026-12-14', 'tomorrow')).toBe('2026-12-15')
    expect(snoozeDate('2026-12-14', 'three_days')).toBe('2026-12-17')
    expect(snoozeDate('2026-12-14', 'next_week')).toBe('2026-12-21')
  })

  it('takes a picked date only when it is after today', () => {
    expect(snoozeDate('2026-12-14', '2026-12-20')).toBe('2026-12-20')
    expect(snoozeDate('2026-12-14', '2026-12-14')).toBeNull()
    expect(snoozeDate('2026-12-14', '2026-12-01')).toBeNull()
    expect(snoozeDate('2026-12-14', 'someday')).toBeNull()
  })
})

describe('who may act', () => {
  const staff = new Set(['me', 'ana'])

  it('isUnassigned: nobody, or a person who is no longer on the staff list', () => {
    expect(isUnassigned(null, staff)).toBe(true)
    expect(isUnassigned('gone', staff)).toBe(true)
    expect(isUnassigned('ana', staff)).toBe(false)
  })

  it('mayActOnFollowup', () => {
    expect(mayActOnFollowup({ assignedTo: 'me', userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: null, userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: 'gone', userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: 'ana', userId: 'me', canManage: false, activeStaff: staff })).toBe(false)
    expect(mayActOnFollowup({ assignedTo: 'ana', userId: 'me', canManage: true, activeStaff: staff })).toBe(true)
  })

  it('mayAssignFollowupTo: me, nobody, the customer\'s salesperson; anyone for a manager', () => {
    const a = { userId: 'me', customerSalesperson: 'ana', canManage: false }
    expect(mayAssignFollowupTo({ ...a, to: 'me' })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: null })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: 'ana' })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: 'luis' })).toBe(false)
    expect(mayAssignFollowupTo({ ...a, to: 'luis', canManage: true })).toBe(true)
  })
})

describe('myDayBuckets', () => {
  const f = (id: string, due_on: string, assigned_to: string | null, due_time: string | null = null) => ({ id, due_on, due_time, assigned_to })
  const rows = [
    f('late', '2026-12-10', 'me'),
    f('today-untimed', '2026-12-14', 'me'),
    f('today-10', '2026-12-14', 'me', '10:00:00'),
    f('today-9', '2026-12-14', 'me', '09:00:00'),
    f('soon', '2026-12-18', 'me'),
    f('edge', '2026-12-21', 'me'),
    f('far', '2026-12-22', 'me'),
    f('nobody', '2026-12-12', null),
    f('gone', '2026-12-30', 'gone'),
    f('anas', '2026-12-14', 'ana'),
  ]
  const b = myDayBuckets(rows, { userId: 'me', today: '2026-12-14', activeStaff: new Set(['me', 'ana']) })
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id)

  it('mine by day; appointments first, by time', () => {
    expect(ids(b.overdue)).toEqual(['late'])
    expect(ids(b.today)).toEqual(['today-9', 'today-10', 'today-untimed'])
    expect(ids(b.comingUp)).toEqual(['soon', 'edge'])
  })

  it('unassigned: nobody\'s and a departed person\'s, whatever the date', () => {
    expect(ids(b.unassigned)).toEqual(['nobody', 'gone'])
  })

  it('someone else\'s and the far future are in no bucket', () => {
    const all = [...b.overdue, ...b.today, ...b.comingUp, ...b.unassigned].map((x) => x.id)
    expect(all).not.toContain('anas')
    expect(all).not.toContain('far')
  })
})

describe('teamSummary', () => {
  const s = teamSummary({
    staff: [{ id: 'ana', name: 'Ana' }, { id: 'me', name: 'Me' }],
    customerCounts: new Map([['ana', 40], ['gone', 12]]),
    followups: [
      { assigned_to: 'ana', due_on: '2026-12-10' },
      { assigned_to: 'ana', due_on: '2026-12-20' },
      { assigned_to: 'gone', due_on: '2026-12-01' },
      { assigned_to: null, due_on: '2026-12-14' },
    ],
    today: '2026-12-14',
  })

  it('a line per person on the staff list', () => {
    expect(s.lines).toEqual([
      { id: 'ana', name: 'Ana', customers: 40, open: 2, overdue: 1 },
      { id: 'me', name: 'Me', customers: 0, open: 0, overdue: 0 },
    ])
  })

  it('people who left still hold customers and follow-ups', () => {
    expect(s.left).toEqual([{ id: 'gone', customers: 12, open: 1 }])
  })

  it('unassigned counts nobody\'s and the departed\'s', () => {
    expect(s.unassigned).toBe(2)
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/lib/clienteling/followups.test.ts`
Expected: FAIL — cannot resolve `./followups`.

- [ ] **Step 3: Write the rules**

Create `src/lib/clienteling/followups.ts`:

```ts
/**
 * Follow-ups of the Sales CRM (patches/0243; CLAUDE.md rule 68). Pure — the
 * browser may import it. A follow-up is something a person promised to do
 * for a customer, due on a day of the SHOP's calendar (rule 18): every date
 * here is a 'YYYY-MM-DD' string and "today" is always passed in.
 *
 * FOLLOWUP_ACTIONS and FOLLOWUP_STATUSES are also CHECKs in 0243: change both.
 */

export const FOLLOWUP_ACTIONS = ['call', 'text', 'email', 'visit', 'appointment', 'other'] as const
export type FollowupAction = (typeof FOLLOWUP_ACTIONS)[number]

export const FOLLOWUP_STATUSES = ['open', 'done', 'dismissed'] as const
export type FollowupStatus = (typeof FOLLOWUP_STATUSES)[number]

/** My day looks this many days ahead. */
export const COMING_UP_DAYS = 7

// ── Dates ───────────────────────────────────────────────────────────────────

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day written YYYY-MM-DD. */
export function isYmd(s: string): boolean {
  const m = YMD.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// ── What a person types ─────────────────────────────────────────────────────

export type CleanFollowup = {
  action: FollowupAction
  title: string
  note: string | null
  due_on: string
  /** 'HH:MM' on the shop's clock, or null. Set = an appointment-style follow-up. */
  due_time: string | null
}

export type FollowupError =
  | 'bad_action'
  | 'title_required'
  | 'title_too_long'
  | 'note_too_long'
  | 'bad_date'
  | 'bad_time'
  | 'time_required'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export function cleanFollowup(input: {
  action: string
  title: string
  note: string
  due_on: string
  due_time: string
}): { ok: true; value: CleanFollowup } | { ok: false; error: FollowupError } {
  if (!(FOLLOWUP_ACTIONS as ReadonlyArray<string>).includes(input.action)) return { ok: false, error: 'bad_action' }
  const action = input.action as FollowupAction
  const title = input.title.trim()
  if (title === '') return { ok: false, error: 'title_required' }
  if (title.length > 120) return { ok: false, error: 'title_too_long' }
  const note = input.note.trim()
  if (note.length > 1000) return { ok: false, error: 'note_too_long' }
  const due_on = input.due_on.trim()
  if (!isYmd(due_on) || due_on < '2000-01-01' || due_on > '2100-12-31') return { ok: false, error: 'bad_date' }
  const time = input.due_time.trim()
  if (time !== '' && !HHMM.test(time)) return { ok: false, error: 'bad_time' }
  if (action === 'appointment' && time === '') return { ok: false, error: 'time_required' }
  return { ok: true, value: { action, title, note: note === '' ? null : note, due_on, due_time: time === '' ? null : time } }
}

// ── Snooze ──────────────────────────────────────────────────────────────────

export const SNOOZE_CHOICES = ['tomorrow', 'three_days', 'next_week'] as const
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number]

/** The new due day: a choice counted from the shop's today, or a picked day after today. */
export function snoozeDate(today: string, choice: string): string | null {
  if (choice === 'tomorrow') return addDays(today, 1)
  if (choice === 'three_days') return addDays(today, 3)
  if (choice === 'next_week') return addDays(today, 7)
  return isYmd(choice) && choice > today ? choice : null
}

// ── Who may act ─────────────────────────────────────────────────────────────

/** Nobody has it, or the person who had it is no longer on the staff list. */
export function isUnassigned(assignedTo: string | null, activeStaff: ReadonlySet<string>): boolean {
  return assignedTo === null || !activeStaff.has(assignedTo)
}

/** Close, snooze or take a follow-up: its person, anyone when it is unassigned, or a manager. */
export function mayActOnFollowup(a: {
  assignedTo: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): boolean {
  return a.canManage || a.assignedTo === a.userId || isUnassigned(a.assignedTo, a.activeStaff)
}

/** Who a follow-up may be given to: yourself, nobody, the customer's salesperson — anyone for a manager. */
export function mayAssignFollowupTo(a: {
  to: string | null
  userId: string
  customerSalesperson: string | null
  canManage: boolean
}): boolean {
  return a.canManage || a.to === null || a.to === a.userId || (a.customerSalesperson !== null && a.to === a.customerSalesperson)
}

// ── My day ──────────────────────────────────────────────────────────────────

type Due = { due_on: string; due_time: string | null; assigned_to: string | null }

/** By day; on the same day the timed ones first, by time. */
function byDue(a: Due, b: Due): number {
  if (a.due_on !== b.due_on) return a.due_on < b.due_on ? -1 : 1
  if (a.due_time && b.due_time) return a.due_time < b.due_time ? -1 : a.due_time > b.due_time ? 1 : 0
  if (a.due_time) return -1
  if (b.due_time) return 1
  return 0
}

export type Buckets<T> = { overdue: T[]; today: T[]; comingUp: T[]; unassigned: T[] }

/** `rows` = OPEN follow-ups. Mine by day, plus everything nobody has. */
export function myDayBuckets<T extends Due>(
  rows: ReadonlyArray<T>,
  a: { userId: string; today: string; activeStaff: ReadonlySet<string> },
): Buckets<T> {
  const horizon = addDays(a.today, COMING_UP_DAYS)
  const out: Buckets<T> = { overdue: [], today: [], comingUp: [], unassigned: [] }
  for (const r of [...rows].sort(byDue)) {
    if (isUnassigned(r.assigned_to, a.activeStaff)) out.unassigned.push(r)
    else if (r.assigned_to !== a.userId) continue
    else if (r.due_on < a.today) out.overdue.push(r)
    else if (r.due_on === a.today) out.today.push(r)
    else if (r.due_on <= horizon) out.comingUp.push(r)
  }
  return out
}

// ── The manager's view ──────────────────────────────────────────────────────

export type TeamLine = { id: string; name: string; customers: number; open: number; overdue: number }

/** `followups` = OPEN follow-ups; `customerCounts` = customers per salesperson id. */
export function teamSummary(a: {
  staff: ReadonlyArray<{ id: string; name: string }>
  customerCounts: ReadonlyMap<string, number>
  followups: ReadonlyArray<{ assigned_to: string | null; due_on: string }>
  today: string
}): { lines: TeamLine[]; left: { id: string; customers: number; open: number }[]; unassigned: number } {
  const active = new Set(a.staff.map((s) => s.id))
  const open = new Map<string, number>()
  const overdue = new Map<string, number>()
  let nobody = 0
  for (const f of a.followups) {
    if (f.assigned_to === null) {
      nobody += 1
      continue
    }
    open.set(f.assigned_to, (open.get(f.assigned_to) ?? 0) + 1)
    if (f.due_on < a.today) overdue.set(f.assigned_to, (overdue.get(f.assigned_to) ?? 0) + 1)
  }
  const lines = a.staff.map((s) => ({
    id: s.id,
    name: s.name,
    customers: a.customerCounts.get(s.id) ?? 0,
    open: open.get(s.id) ?? 0,
    overdue: overdue.get(s.id) ?? 0,
  }))
  const leftIds = [...new Set([...a.customerCounts.keys(), ...open.keys()])].filter((id) => !active.has(id)).sort()
  const left = leftIds.map((id) => ({ id, customers: a.customerCounts.get(id) ?? 0, open: open.get(id) ?? 0 }))
  return { lines, left, unassigned: nobody + left.reduce((n, l) => n + l.open, 0) }
}
```

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run src/lib/clienteling/followups.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
npx eslint src/lib/clienteling
git add src/lib/clienteling/followups.ts src/lib/clienteling/followups.test.ts
git commit -m "Sales CRM: follow-up rules (validation, My day buckets, snooze, team summary)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts`

- [ ] **Step 1: The menu labels**

In `src/lib/i18n/en.ts`, in the `nav` block, directly after the line `    howToVideos: 'How-to videos',` add:

```ts
    salesCrm: 'Sales CRM',
    myDay: 'My day',
    crmTeam: 'Sales team',
```

In `src/lib/i18n/es.ts`, in its `nav` block, directly after `    howToVideos: 'Videos de ayuda',` add:

```ts
    salesCrm: 'CRM de ventas',
    myDay: 'Mi día',
    crmTeam: 'Equipo de ventas',
```

- [ ] **Step 2: English — inside the existing `clienteling` block**

In `src/lib/i18n/en.ts`, find the line `    notes: 'Notes',` that is INSIDE the top-level `clienteling: {` block (it sits between the `preferences: { ... },` object and `errors: {`). Directly BEFORE it, add:

```ts
    followups: {
      title: 'Follow-ups',
      empty: 'No open follow-ups.',
      add: 'Add follow-up',
      what: 'What to do',
      whatPlaceholder: 'Call about the chain she liked',
      action: 'How',
      actions: {
        call: 'Call',
        text: 'Text',
        email: 'Email',
        visit: 'Visit',
        appointment: 'Appointment',
        other: 'Other',
      },
      dueOn: 'Day',
      dueTime: 'Time',
      dueTimeHelp: 'An appointment needs a time.',
      note: 'Note (optional)',
      assignTo: 'For',
      me: 'Me',
      nobody: 'Nobody yet',
      save: 'Save follow-up',
      saving: 'Saving…',
      cancel: 'Cancel',
      callNow: 'Call',
      done: 'Done',
      dismiss: 'Not needed',
      outcome: 'What happened',
      outcomePlaceholder: 'Reached her, coming in Saturday',
      confirm: 'Save',
      snooze: 'Snooze',
      snoozeTo: {
        tomorrow: 'Tomorrow',
        three_days: 'In 3 days',
        next_week: 'Next week',
      },
      snoozeDate: 'Pick a day',
      take: 'Take it',
      assign: 'Give to',
      forPerson: 'for {name}',
      forNobody: 'for nobody yet',
      dueLate: '{n} days late',
      dueLateOne: '1 day late',
      dueToday: 'today',
      at: 'at {time}',
      recent: 'Finished lately',
      statusDone: 'Done',
      statusDismissed: 'Not needed',
    },
    myDay: {
      title: 'My day',
      subtitle: 'Your follow-ups for {date}.',
      overdue: 'Overdue',
      today: 'Today',
      comingUp: 'Coming up (next 7 days)',
      unassigned: 'Nobody has these yet',
      allClear: 'Nothing due. Add a follow-up from a customer\'s Sales CRM tab.',
      dashboard: 'You have {n} follow-up(s) due today or overdue.',
      open: 'Open My day',
    },
    team: {
      title: 'Sales team',
      subtitle: 'Who has which customers, and what is still open.',
      person: 'Salesperson',
      customers: 'Customers',
      open: 'Open follow-ups',
      overdue: 'Overdue',
      unassigned: 'Follow-ups nobody has',
      left: 'People who no longer work here',
      leftHelp: 'They still hold customers or follow-ups. Reassign them.',
      reassign: 'Reassign everything',
      reassignTitle: 'Reassign everything of {name}',
      reassignTo: 'Give it all to',
      toNobody: 'Nobody (leave unassigned)',
      reason: 'Why',
      confirmReassign: 'Reassign',
      working: 'Reassigning…',
      moved: '{n} customer(s) moved.',
      formerEmployee: 'Former employee',
    },
```

Then, in the same block's `errors: { ... }` object, directly after the line that starts `      changed:` add:

```ts
      taken: 'Someone else already took this follow-up. Reload the page.',
      closed: 'This follow-up is already finished.',
      bad_action: 'Choose how you will follow up.',
      title_required: 'Say what to do.',
      title_too_long: 'That is too long (120 characters at most).',
      note_too_long: 'The note is too long (1,000 characters at most).',
      bad_time: 'That is not a time. Use the clock, like 2:30 PM.',
      time_required: 'An appointment needs a time.',
      bad_snooze: 'Pick a day after today.',
      outcome_too_long: 'That is too long (300 characters at most).',
      same_person: 'Choose a different person.',
```

(`bad_date` already exists in `errors` from phase 1 and is reused.)

- [ ] **Step 3: Spanish — the same two places**

In `src/lib/i18n/es.ts`, directly BEFORE the `    notes: 'Notas',` line inside `clienteling: {`:

```ts
    followups: {
      title: 'Seguimientos',
      empty: 'No hay seguimientos abiertos.',
      add: 'Agregar seguimiento',
      what: 'Qué hacer',
      whatPlaceholder: 'Llamar por la cadena que le gustó',
      action: 'Cómo',
      actions: {
        call: 'Llamada',
        text: 'Mensaje de texto',
        email: 'Correo',
        visit: 'Visita',
        appointment: 'Cita',
        other: 'Otro',
      },
      dueOn: 'Día',
      dueTime: 'Hora',
      dueTimeHelp: 'Una cita necesita hora.',
      note: 'Nota (opcional)',
      assignTo: 'Para',
      me: 'Yo',
      nobody: 'Nadie todavía',
      save: 'Guardar seguimiento',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      callNow: 'Llamar',
      done: 'Hecho',
      dismiss: 'No hace falta',
      outcome: 'Qué pasó',
      outcomePlaceholder: 'Hablé con ella, viene el sábado',
      confirm: 'Guardar',
      snooze: 'Posponer',
      snoozeTo: {
        tomorrow: 'Mañana',
        three_days: 'En 3 días',
        next_week: 'La próxima semana',
      },
      snoozeDate: 'Escoger un día',
      take: 'Tomarlo',
      assign: 'Dar a',
      forPerson: 'para {name}',
      forNobody: 'para nadie todavía',
      dueLate: '{n} días de atraso',
      dueLateOne: '1 día de atraso',
      dueToday: 'hoy',
      at: 'a las {time}',
      recent: 'Terminados hace poco',
      statusDone: 'Hecho',
      statusDismissed: 'No hizo falta',
    },
    myDay: {
      title: 'Mi día',
      subtitle: 'Sus seguimientos para el {date}.',
      overdue: 'Atrasados',
      today: 'Hoy',
      comingUp: 'Próximos (7 días)',
      unassigned: 'Nadie los tiene todavía',
      allClear: 'Nada pendiente. Agregue un seguimiento desde la pestaña CRM de ventas de un cliente.',
      dashboard: 'Tiene {n} seguimiento(s) para hoy o atrasados.',
      open: 'Abrir Mi día',
    },
    team: {
      title: 'Equipo de ventas',
      subtitle: 'Quién tiene cuáles clientes y qué sigue abierto.',
      person: 'Vendedor',
      customers: 'Clientes',
      open: 'Seguimientos abiertos',
      overdue: 'Atrasados',
      unassigned: 'Seguimientos que nadie tiene',
      left: 'Personas que ya no trabajan aquí',
      leftHelp: 'Todavía tienen clientes o seguimientos. Reasígnelos.',
      reassign: 'Reasignar todo',
      reassignTitle: 'Reasignar todo lo de {name}',
      reassignTo: 'Dárselo todo a',
      toNobody: 'Nadie (dejar sin asignar)',
      reason: 'Motivo',
      confirmReassign: 'Reasignar',
      working: 'Reasignando…',
      moved: '{n} cliente(s) movidos.',
      formerEmployee: 'Exempleado',
    },
```

and in its `errors: { ... }`, directly after the line that starts `      changed:`:

```ts
      taken: 'Otra persona ya tomó este seguimiento. Recargue la página.',
      closed: 'Este seguimiento ya está terminado.',
      bad_action: 'Escoja cómo va a dar seguimiento.',
      title_required: 'Diga qué hay que hacer.',
      title_too_long: 'Es muy largo (120 caracteres como máximo).',
      note_too_long: 'La nota es muy larga (1,000 caracteres como máximo).',
      bad_time: 'Eso no es una hora. Use el reloj, como 2:30 PM.',
      time_required: 'Una cita necesita hora.',
      bad_snooze: 'Escoja un día después de hoy.',
      outcome_too_long: 'Es muy largo (300 caracteres como máximo).',
      same_person: 'Escoja a otra persona.',
```

- [ ] **Step 4: Type check and commit**

```bash
npm run typecheck
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 2: the words of follow-ups, My day and the team page, EN + ES

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0 (`es.ts` is typed against `en.ts`).

---

### Task 4: Server reads

**Files:**
- Modify: `src/lib/clienteling/server.ts` (export `namesOf`)
- Create: `src/lib/clienteling/followups-server.ts`

- [ ] **Step 1: Export the name lookup**

In `src/lib/clienteling/server.ts`, change

```ts
async function namesOf(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
```

to

```ts
/** Display names by user id (profiles): full name, else username, else email. */
export async function namesOf(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
```

- [ ] **Step 2: The follow-up reads**

Create `src/lib/clienteling/followups-server.ts`:

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { loadStaffOptions, namesOf, type StaffOption } from './server'
import {
  myDayBuckets,
  teamSummary,
  type Buckets,
  type FollowupAction,
  type FollowupStatus,
  type TeamLine,
} from './followups'

/**
 * Follow-up reads (patches/0243). customer_followups has RLS on and NO
 * policy: every function here uses the service role and is called ONLY after
 * the caller checked 'clienteling.use' and that the store has the CRM on.
 * A store's OPEN follow-ups are read whole (paged past 1,000, rule 22) and
 * bucketed in memory by the pure rules in ./followups.
 */

export type FollowupView = {
  id: string
  customer_id: string
  customer_name: string
  customer_phone: string | null
  action: FollowupAction
  title: string
  note: string | null
  due_on: string
  /** 'HH:MM' on the shop's clock, or null. */
  due_time: string | null
  assigned_to: string | null
  assigned_name: string | null
  status: FollowupStatus
  outcome: string | null
  closed_at: string | null
}

type Raw = {
  id: string
  customer_id: string
  action: string
  title: string
  note: string | null
  due_on: string
  due_time: string | null
  assigned_to: string | null
  status: string
  outcome: string | null
  closed_at: string | null
}

const COLS = 'id, customer_id, action, title, note, due_on, due_time, assigned_to, status, outcome, closed_at'

/** The SHOP's day (rule 18). Throws when the store's timezone cannot be read: never guess a day. */
export async function shopToday(tenantId: string): Promise<string> {
  const { data, error } = await createAdminClient().from('tenants').select('timezone').eq('id', tenantId).maybeSingle()
  if (error || !data?.timezone) throw new Error(`clienteling today: the store's timezone was not read`)
  return todayInTimezone(data.timezone)
}

async function openFollowups(tenantId: string): Promise<Raw[]> {
  return allRows<Raw>('clienteling_followups', (lo, hi) =>
    createAdminClient()
      .from('customer_followups')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .order('due_on')
      .order('id')
      .range(lo, hi),
  )
}

/** Adds the customer's name and phone and the assignee's name. */
async function withPeople(tenantId: string, rows: ReadonlyArray<Raw>): Promise<FollowupView[]> {
  if (rows.length === 0) return []
  const admin = createAdminClient()
  const customers = new Map<string, { name: string; phone: string | null }>()
  for (const part of chunks([...new Set(rows.map((r) => r.customer_id))], 100)) {
    const { data, error } = await admin
      .from('customers')
      .select('id, first_name, last_name, phone')
      .eq('tenant_id', tenantId)
      .in('id', part)
    if (error) throw new Error(`clienteling customers: not read (${error.message})`)
    for (const c of data ?? []) {
      customers.set(c.id, { name: [c.first_name, c.last_name].filter(Boolean).join(' ') || '—', phone: c.phone })
    }
  }
  const names = await namesOf([...new Set(rows.map((r) => r.assigned_to).filter((x): x is string => !!x))])
  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    customer_name: customers.get(r.customer_id)?.name ?? '—',
    customer_phone: customers.get(r.customer_id)?.phone ?? null,
    action: r.action as FollowupAction,
    title: r.title,
    note: r.note,
    due_on: r.due_on,
    due_time: r.due_time ? r.due_time.slice(0, 5) : null,
    assigned_to: r.assigned_to,
    assigned_name: r.assigned_to ? names.get(r.assigned_to) ?? '—' : null,
    status: r.status as FollowupStatus,
    outcome: r.outcome,
    closed_at: r.closed_at,
  }))
}

export type MyDay = { today: string; buckets: Buckets<FollowupView>; staff: StaffOption[] }

/** The salesperson's start of day: their open follow-ups by day, plus the ones nobody has. */
export async function loadMyDay(tenantId: string, userId: string): Promise<MyDay> {
  const [today, staff, open] = await Promise.all([shopToday(tenantId), loadStaffOptions(tenantId), openFollowups(tenantId)])
  const activeStaff = new Set(staff.map((s) => s.id))
  const raw = myDayBuckets(open, { userId, today, activeStaff })
  const [overdue, due, comingUp, unassigned] = await Promise.all([
    withPeople(tenantId, raw.overdue),
    withPeople(tenantId, raw.today),
    withPeople(tenantId, raw.comingUp),
    withPeople(tenantId, raw.unassigned),
  ])
  return { today, buckets: { overdue, today: due, comingUp, unassigned }, staff }
}

/** For the dashboard's line: my follow-ups due today or overdue. A failed read answers 0. */
export async function myOpenCount(tenantId: string, userId: string): Promise<number> {
  try {
    const today = await shopToday(tenantId)
    const { count, error } = await createAdminClient()
      .from('customer_followups')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .eq('assigned_to', userId)
      .lte('due_on', today)
    if (error) throw new Error(error.message)
    return count ?? 0
  } catch (e) {
    console.error('[clienteling] my open count', e instanceof Error ? e.message : e)
    return 0
  }
}

export type CustomerFollowups = { today: string; open: FollowupView[]; recent: FollowupView[]; staff: StaffOption[] }

/** One customer's follow-ups: every open one (anyone's) and the last ten finished. */
export async function loadCustomerFollowups(tenantId: string, customerId: string): Promise<CustomerFollowups> {
  const admin = createAdminClient()
  const [today, staff, open, recent] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    admin.from('customer_followups').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).eq('status', 'open').order('due_on').order('id'),
    admin.from('customer_followups').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).neq('status', 'open').order('closed_at', { ascending: false }).limit(10),
  ])
  if (open.error || recent.error) throw new Error(`clienteling follow-ups: not read (${(open.error ?? recent.error)!.message})`)
  return {
    today,
    staff,
    open: await withPeople(tenantId, (open.data ?? []) as Raw[]),
    recent: await withPeople(tenantId, (recent.data ?? []) as Raw[]),
  }
}

export type Team = {
  today: string
  lines: TeamLine[]
  left: { id: string; name: string; customers: number; open: number }[]
  unassignedCount: number
  unassigned: FollowupView[]
  staff: StaffOption[]
}

/** The manager's page: each person's customers and open follow-ups, and what nobody has. */
export async function loadTeam(tenantId: string): Promise<Team> {
  const [today, staff, open, owners] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    openFollowups(tenantId),
    allRows<{ salesperson_id: string }>('clienteling_customers_by_person', (lo, hi) =>
      createAdminClient()
        .from('customers')
        .select('salesperson_id')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .not('salesperson_id', 'is', null)
        .order('id')
        .range(lo, hi),
    ),
  ])
  const customerCounts = new Map<string, number>()
  for (const c of owners) customerCounts.set(c.salesperson_id, (customerCounts.get(c.salesperson_id) ?? 0) + 1)
  const summary = teamSummary({ staff, customerCounts, followups: open, today })
  const leftNames = await namesOf(summary.left.map((l) => l.id))
  const activeStaff = new Set(staff.map((s) => s.id))
  const nobody = open.filter((f) => f.assigned_to === null || !activeStaff.has(f.assigned_to)).slice(0, 100)
  return {
    today,
    lines: summary.lines,
    left: summary.left.map((l) => ({ ...l, name: leftNames.get(l.id) ?? '—' })),
    unassignedCount: summary.unassigned,
    unassigned: await withPeople(tenantId, nobody),
    staff,
  }
}
```

- [ ] **Step 3: Type check, lint, commit**

```bash
npm run typecheck
npx eslint src/lib/clienteling
git add src/lib/clienteling/server.ts src/lib/clienteling/followups-server.ts
git commit -m "Sales CRM phase 2: follow-up reads (My day, a customer's follow-ups, the team)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0. The casts `(open.data ?? []) as Raw[]` exist because the generated row types `action` / `status` as `string`; if the type check complains elsewhere in this file, fix it with the smallest precise cast and say so in your report.

---

### Task 5: Server actions

**Files:**
- Create: `src/app/(staff)/clienteling/actions.ts`

- [ ] **Step 1: Write the actions**

Create `src/app/(staff)/clienteling/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { clientelingOn, loadStaffOptions } from '@/lib/clienteling/server'
import { shopToday } from '@/lib/clienteling/followups-server'
import {
  cleanFollowup,
  mayActOnFollowup,
  mayAssignFollowupTo,
  snoozeDate,
  type FollowupError,
} from '@/lib/clienteling/followups'

/**
 * Follow-ups of the Sales CRM (patches/0243; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 * A write on a follow-up is a CONDITIONAL update (still open, still whose the
 * page showed), so two people acting at once never overwrite each other.
 */

export type FollowupActionError =
  | 'off'
  | 'not_found'
  | 'not_allowed'
  | 'not_staff'
  | 'taken'
  | 'closed'
  | 'bad_snooze'
  | 'outcome_too_long'
  | 'same_person'
  | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: FollowupActionError | E }

const uuid = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success

async function scope() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions } = await requirePermission(tenantId, 'clienteling.use')
  if (!(await clientelingOn(tenantId))) return { ok: false as const, error: 'off' as const }
  return { ok: true as const, tenantId, userId, admin: createAdminClient(), canManage: permissions.has('clienteling.manage') }
}

/** The people who can hold a follow-up at this store. A failed read throws (the action answers 'failed'). */
async function staffIds(tenantId: string): Promise<Set<string>> {
  return new Set((await loadStaffOptions(tenantId)).map((s) => s.id))
}

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  revalidatePath(`/customers/${customerId}`)
}

/** An OPEN follow-up of this store the person may act on, or why not. */
async function actable(s: { tenantId: string; userId: string; canManage: boolean; admin: ReturnType<typeof createAdminClient> }, followupId: string) {
  if (!uuid(followupId)) return { ok: false as const, error: 'not_found' as const }
  const { data: f, error } = await s.admin
    .from('customer_followups')
    .select('id, customer_id, assigned_to, status, due_on')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!f) return { ok: false as const, error: 'not_found' as const }
  if (f.status !== 'open') return { ok: false as const, error: 'closed' as const }
  let activeStaff: Set<string>
  try {
    activeStaff = await staffIds(s.tenantId)
  } catch {
    return { ok: false as const, error: 'failed' as const }
  }
  if (!mayActOnFollowup({ assignedTo: f.assigned_to, userId: s.userId, canManage: s.canManage, activeStaff })) {
    return { ok: false as const, error: 'not_allowed' as const }
  }
  return { ok: true as const, f, activeStaff }
}

export async function addFollowupAction(input: {
  customerId: string
  action: string
  title: string
  note: string
  due_on: string
  due_time: string
  assignTo: string | null
}): Promise<Result<FollowupError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanFollowup(input)
  if (!clean.ok) return clean
  const to = input.assignTo
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  if (!mayAssignFollowupTo({ to, userId: s.userId, customerSalesperson: customer.salesperson_id, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  if (to !== null && to !== s.userId) {
    try {
      if (!(await staffIds(s.tenantId)).has(to)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  const { data, error } = await s.admin
    .from('customer_followups')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      ...clean.value,
      first_due_on: clean.value.due_on,
      assigned_to: to,
      created_by: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] add follow-up', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_followups',
    recordId: data.id,
    changes: { customer_id: customer.id, ...clean.value, assigned_to: to },
  })
  refresh(customer.id)
  return { ok: true }
}

/** Done, or not needed. Either way it leaves every list. */
export async function closeFollowupAction(input: {
  followupId: string
  status: 'done' | 'dismissed'
  outcome: string
}): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (input.status !== 'done' && input.status !== 'dismissed') return { ok: false, error: 'failed' }
  const outcome = String(input.outcome ?? '').trim()
  if (outcome.length > 300) return { ok: false, error: 'outcome_too_long' }
  const a = await actable(s, input.followupId)
  if (!a.ok) return a

  const { data, error } = await s.admin
    .from('customer_followups')
    .update({ status: input.status, closed_at: new Date().toISOString(), closed_by: s.userId, outcome: outcome || null })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
    .select('id')
  if (error) {
    console.error('[clienteling] close follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'closed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { status: input.status, outcome: outcome || null },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/** `to` = 'tomorrow' | 'three_days' | 'next_week' | a YYYY-MM-DD day after the shop's today. */
export async function snoozeFollowupAction(input: { followupId: string; to: string }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const a = await actable(s, input.followupId)
  if (!a.ok) return a
  let today: string
  try {
    today = await shopToday(s.tenantId)
  } catch {
    return { ok: false, error: 'failed' }
  }
  const due = snoozeDate(today, String(input.to ?? ''))
  if (!due || due > '2100-12-31') return { ok: false, error: 'bad_snooze' }

  const { data, error } = await s.admin
    .from('customer_followups')
    .update({ due_on: due })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
    .select('id')
  if (error) {
    console.error('[clienteling] snooze follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'closed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { due_on_from: a.f.due_on, due_on_to: due },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/**
 * Give a follow-up to a person (or to nobody). Taking one for yourself needs
 * only that it is unassigned; giving it to someone else needs
 * 'clienteling.manage'. The update matches the assignee the page showed.
 */
export async function assignFollowupAction(input: { followupId: string; toUserId: string | null }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  const a = await actable(s, input.followupId)
  if (!a.ok) return a
  if (to !== s.userId && !s.canManage) return { ok: false, error: 'not_allowed' }
  if (to !== null && to !== s.userId && !a.activeStaff.has(to)) return { ok: false, error: 'not_staff' }
  if (to === a.f.assigned_to) return { ok: true }

  let q = s.admin
    .from('customer_followups')
    .update({ assigned_to: to })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = a.f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', a.f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] assign follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'taken' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { assigned_from: a.f.assigned_to, assigned_to: to },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/**
 * Everything of one person to another (or to nobody): their customers, with
 * those customers' follow-ups, then their other open follow-ups. Manager only.
 * The database works 500 customers a call; this asks again until none is left.
 */
export async function bulkReassignAction(input: {
  fromUserId: string
  toUserId: string | null
  reason: string
}): Promise<{ ok: true; moved: number } | { ok: false; error: FollowupActionError }> {
  const s = await scope()
  if (!s.ok) return s
  if (!s.canManage) return { ok: false, error: 'not_allowed' }
  if (!uuid(input.fromUserId)) return { ok: false, error: 'not_found' }
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  if (to === input.fromUserId) return { ok: false, error: 'same_person' }
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  if (to !== null) {
    try {
      if (!(await staffIds(s.tenantId)).has(to)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  let moved = 0
  for (let round = 0; round < 60; round++) {
    const { data, error } = await s.admin.rpc('customer_salesperson_bulk', {
      p_tenant: s.tenantId,
      p_from: input.fromUserId,
      p_to: to as unknown as string,
      p_by: s.userId,
      p_reason: (reason || null) as unknown as string,
      p_limit: 500,
    })
    if (error) {
      if (error.message.includes('salesperson_not_staff')) return { ok: false, error: 'not_staff' }
      if (error.message.includes('clienteling_off')) return { ok: false, error: 'off' }
      console.error('[clienteling] bulk reassign', error.message)
      return { ok: false, error: 'failed' }
    }
    const n = Number(data ?? 0)
    moved += n
    if (n === 0) break
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customers',
    recordId: input.fromUserId,
    changes: { bulk_reassign_from: input.fromUserId, bulk_reassign_to: to, customers_moved: moved, reason: reason || null },
  })
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  return { ok: true, moved }
}
```

- [ ] **Step 2: Type check, lint, commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/clienteling"
git add "src/app/(staff)/clienteling/actions.ts"
git commit -m "Sales CRM phase 2: follow-up actions (add, done, snooze, take, give, reassign everything)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0. `logAudit`'s `recordId` in the bulk action is the person's id on purpose (there is no single customer row); if `AuditAction` or the argument types object, fix with the smallest change and report it.

---

### Task 6: The follow-up list and the add form

**Files:**
- Create: `src/components/clienteling/FollowupList.tsx`
- Create: `src/components/clienteling/AddFollowupForm.tsx`

- [ ] **Step 1: The list**

Create `src/components/clienteling/FollowupList.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarCheck, Clock, HandGrabbing, Phone, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SNOOZE_CHOICES, isUnassigned, mayActOnFollowup } from '@/lib/clienteling/followups'
import type { FollowupView } from '@/lib/clienteling/followups-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { assignFollowupAction, closeFollowupAction, snoozeFollowupAction } from '@/app/(staff)/clienteling/actions'

const btn = 'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** "2:30 PM" from 'HH:MM' (the shop's clock: no timezone math). */
function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function FollowupList({
  rows,
  userId,
  canManage,
  staff,
  today,
  showCustomer,
  empty,
}: {
  /** OPEN follow-ups. */
  rows: FollowupView[]
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  /** The people who can hold a follow-up (also: who is still "active"). */
  staff: StaffOption[]
  /** The shop's today, YYYY-MM-DD. */
  today: string
  /** My day shows the customer on each row; the customer's own tab does not. */
  showCustomer: boolean
  /** Text shown when the list is empty; nothing when omitted. */
  empty?: string
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const f = c.followups
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  /** Which row has its "what happened" / snooze / give box open. */
  const [open, setOpen] = useState<{ id: string; box: 'done' | 'dismissed' | 'snooze' | 'give' } | null>(null)
  const [outcome, setOutcome] = useState('')
  const [day, setDay] = useState('')
  const [to, setTo] = useState('')
  const activeStaff = new Set(staff.map((s) => s.id))

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await work()
      if (r.ok) {
        setError(null)
        setOpen(null)
        setOutcome('')
        setDay('')
        setTo('')
        router.refresh()
      } else {
        setError(errors[r.error] ?? errors.failed)
      }
    })
  const toggle = (id: string, box: 'done' | 'dismissed' | 'snooze' | 'give') =>
    setOpen(open && open.id === id && open.box === box ? null : { id, box })

  if (rows.length === 0) return empty ? <p className="text-sm text-muted">{empty}</p> : null

  return (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {rows.map((r) => {
          const late = r.due_on < today ? daysBetween(r.due_on, today) : 0
          const nobody = isUnassigned(r.assigned_to, activeStaff)
          const mayAct = mayActOnFollowup({ assignedTo: r.assigned_to, userId, canManage, activeStaff })
          const box = open && open.id === r.id ? open.box : null
          return (
            <li key={r.id} className="p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {showCustomer ? (
                      <Link href={`/customers/${r.customer_id}?tab=crm`} className="text-blue hover:underline">
                        {r.customer_name}
                      </Link>
                    ) : null}
                    {showCustomer ? ' — ' : ''}
                    {r.title}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
                    <span className="rounded-full border border-border px-2 py-0.5">{f.actions[r.action]}</span>
                    <span className={`font-mono ${late > 0 ? 'text-danger' : ''}`}>
                      {r.due_on === today ? f.dueToday : r.due_on}
                      {r.due_time ? ` ${f.at.replace('{time}', clock(r.due_time))}` : ''}
                    </span>
                    {late > 0 ? (
                      <span className="text-danger">{late === 1 ? f.dueLateOne : f.dueLate.replace('{n}', String(late))}</span>
                    ) : null}
                    <span>{nobody ? f.forNobody : f.forPerson.replace('{name}', r.assigned_name ?? '—')}</span>
                  </p>
                  {r.note ? <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{r.note}</p> : null}
                </div>
                {mayAct ? (
                  <div className="flex flex-wrap gap-1.5">
                    {r.customer_phone ? (
                      <a href={`tel:${r.customer_phone.replace(/[^\d+]/g, '')}`} className={btn}>
                        <Phone size={12} weight="bold" />
                        {f.callNow}
                      </a>
                    ) : null}
                    {nobody && r.assigned_to !== userId ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignFollowupAction({ followupId: r.id, toUserId: userId }))}>
                        <HandGrabbing size={12} weight="bold" />
                        {f.take}
                      </button>
                    ) : null}
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r.id, 'done')}>
                      <CalendarCheck size={12} weight="bold" />
                      {f.done}
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r.id, 'snooze')}>
                      <Clock size={12} weight="bold" />
                      {f.snooze}
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r.id, 'dismissed')}>
                      <X size={12} weight="bold" />
                      {f.dismiss}
                    </button>
                    {canManage ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => toggle(r.id, 'give')}>
                        {f.assign}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {box === 'done' || box === 'dismissed' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 text-xs font-semibold text-text-secondary">
                    {f.outcome}
                    <input
                      className={`${input} mt-1`}
                      value={outcome}
                      maxLength={300}
                      placeholder={f.outcomePlaceholder}
                      onChange={(e) => setOutcome(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
                    disabled={pending}
                    onClick={() => run(() => closeFollowupAction({ followupId: r.id, status: box, outcome }))}
                  >
                    {pending ? f.saving : f.confirm}
                  </button>
                </div>
              ) : null}

              {box === 'snooze' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  {SNOOZE_CHOICES.map((choice) => (
                    <button key={choice} type="button" className={btn} disabled={pending} onClick={() => run(() => snoozeFollowupAction({ followupId: r.id, to: choice }))}>
                      {f.snoozeTo[choice]}
                    </button>
                  ))}
                  <label className="text-xs font-semibold text-text-secondary">
                    {f.snoozeDate}
                    <input type="date" className={`${input} mt-1`} value={day} min={today} onChange={(e) => setDay(e.target.value)} />
                  </label>
                  <button type="button" className={btn} disabled={pending || day === ''} onClick={() => run(() => snoozeFollowupAction({ followupId: r.id, to: day }))}>
                    {f.confirm}
                  </button>
                </div>
              ) : null}

              {box === 'give' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    {f.assign}
                    <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                      <option value="">{f.nobody}</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignFollowupAction({ followupId: r.id, toUserId: to === '' ? null : to }))}>
                    {f.confirm}
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

- [ ] **Step 2: The add form**

Create `src/components/clienteling/AddFollowupForm.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOLLOWUP_ACTIONS, mayAssignFollowupTo } from '@/lib/clienteling/followups'
import type { StaffOption } from '@/lib/clienteling/server'
import { addFollowupAction } from '@/app/(staff)/clienteling/actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

export function AddFollowupForm({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  staff,
  today,
}: {
  customerId: string
  userId: string
  canManage: boolean
  /** customers.salesperson_id, or null. */
  customerSalesperson: string | null
  staff: StaffOption[]
  /** The shop's today, YYYY-MM-DD: the form's default day. */
  today: string
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const f = c.followups
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [showing, setShowing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blank = { action: 'call', title: '', note: '', due_on: today, due_time: '', assignTo: userId }
  const [v, setV] = useState(blank)

  // Who this person may give it to: themselves, nobody, the customer's
  // salesperson — the whole list for a manager (the server checks again).
  const people = staff.filter((s) => s.id !== userId && mayAssignFollowupTo({ to: s.id, userId, customerSalesperson, canManage }))

  const save = () =>
    start(async () => {
      const r = await addFollowupAction({ customerId, ...v, assignTo: v.assignTo === '' ? null : v.assignTo })
      if (r.ok) {
        setError(null)
        setV(blank)
        setShowing(false)
        router.refresh()
      } else {
        setError(errors[r.error] ?? errors.failed)
      }
    })

  if (!showing) {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
        onClick={() => setShowing(true)}
      >
        <Plus size={14} weight="bold" />
        {f.add}
      </button>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-6">
        <label className="text-xs font-semibold text-text-secondary sm:col-span-4">
          {f.what}
          <input className={`${input} mt-1`} value={v.title} maxLength={120} placeholder={f.whatPlaceholder} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.action}
          <select className={`${input} mt-1`} value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })}>
            {FOLLOWUP_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {f.actions[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.dueOn}
          <input type="date" className={`${input} mt-1`} value={v.due_on} onChange={(e) => setV({ ...v, due_on: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.dueTime}
          <input type="time" className={`${input} mt-1`} value={v.due_time} onChange={(e) => setV({ ...v, due_time: e.target.value })} />
          {v.action === 'appointment' ? <span className="mt-0.5 block font-normal text-muted">{f.dueTimeHelp}</span> : null}
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.assignTo}
          <select className={`${input} mt-1`} value={v.assignTo} onChange={(e) => setV({ ...v, assignTo: e.target.value })}>
            <option value={userId}>{f.me}</option>
            <option value="">{f.nobody}</option>
            {people.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-6">
          {f.note}
          <textarea className={`${input} mt-1`} rows={2} maxLength={1000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
          disabled={pending || v.title.trim() === ''}
          onClick={save}
        >
          {pending ? f.saving : f.save}
        </button>
        <button
          type="button"
          className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
          disabled={pending}
          onClick={() => {
            setShowing(false)
            setError(null)
          }}
        >
          {f.cancel}
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Type check, lint, commit**

```bash
npm run typecheck
npx eslint src/components/clienteling
git add src/components/clienteling/FollowupList.tsx src/components/clienteling/AddFollowupForm.tsx
git commit -m "Sales CRM phase 2: the follow-up list and the add form

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0, eslint 0. If a Phosphor icon named here does not exist in `@phosphor-icons/react` (check `node_modules/@phosphor-icons/react/dist/index.d.ts`), use the closest existing one and say which in your report. The customer's phone goes only into a `tel:` link of digits and `+`.

---

### Task 7: The card on the customer's Sales CRM tab, and `?tab=crm`

**Files:**
- Create: `src/components/clienteling/CustomerFollowupsCard.tsx`
- Modify: `src/components/clienteling/CustomerCrmTab.tsx`, `src/components/clienteling/CustomerCrmPanel.tsx`
- Modify: `src/app/(staff)/customers/[id]/page.tsx`, `src/app/(staff)/customers/[id]/content.tsx`

- [ ] **Step 1: The card**

Create `src/components/clienteling/CustomerFollowupsCard.tsx`:

```tsx
'use client'

import { ListChecks } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CustomerFollowups } from '@/lib/clienteling/followups-server'
import { AddFollowupForm } from './AddFollowupForm'
import { FollowupList } from './FollowupList'

/** The customer's follow-ups on their Sales CRM tab: open ones (anyone's), the add form, the last finished. */
export function CustomerFollowupsCard({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  data,
}: {
  customerId: string
  userId: string
  canManage: boolean
  customerSalesperson: string | null
  data: CustomerFollowups
}) {
  const { t } = useI18n()
  const f = t.clienteling.followups
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <ListChecks size={16} weight="bold" />
        {f.title}
      </h3>
      <div className="space-y-3">
        <FollowupList rows={data.open} userId={userId} canManage={canManage} staff={data.staff} today={data.today} showCustomer={false} empty={f.empty} />
        <AddFollowupForm
          customerId={customerId}
          userId={userId}
          canManage={canManage}
          customerSalesperson={customerSalesperson}
          staff={data.staff}
          today={data.today}
        />
        {data.recent.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{f.recent}</summary>
            <ul className="mt-2 space-y-1 text-xs text-text-secondary">
              {data.recent.map((r) => (
                <li key={r.id}>
                  <span className="font-mono">{r.due_on}</span> · {r.title} · {r.status === 'done' ? f.statusDone : f.statusDismissed}
                  {r.outcome ? ` · ${r.outcome}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
```

- [ ] **Step 2: Load it in the tab's server wrapper**

In `src/components/clienteling/CustomerCrmTab.tsx`:

Add the imports:

```ts
import { loadCustomerFollowups, type CustomerFollowups } from '@/lib/clienteling/followups-server'
import { CustomerFollowupsCard } from './CustomerFollowupsCard'
```

Replace the block that loads the tab's data (the `let loaded ... try { ... } catch` from phase 1) with:

```tsx
  // A failed read shows a line on the tab; it never takes the customer page down.
  let loaded: { crm: CustomerCrm; staff: StaffOption[]; followups: CustomerFollowups } | null = null
  try {
    const [crm, staff, followups] = await Promise.all([
      loadCustomerCrm(tenantId, customerId),
      loadStaffOptions(tenantId),
      loadCustomerFollowups(tenantId, customerId),
    ])
    loaded = { crm, staff, followups }
  } catch (e) {
    console.error('[clienteling] tab not loaded', e instanceof Error ? e.message : e)
  }
  if (!loaded) return <CustomerCrmUnavailable />
  const { crm, staff, followups } = loaded
```

and add one prop to `<CustomerCrmPanel ... />`, next to `notes=`:

```tsx
      followups={
        <CustomerFollowupsCard
          customerId={customerId}
          userId={userId}
          canManage={can('clienteling.manage')}
          customerSalesperson={crm.salesperson?.id ?? null}
          data={followups}
        />
      }
```

- [ ] **Step 3: Show it in the panel**

In `src/components/clienteling/CustomerCrmPanel.tsx`:

Add `followups` to the props, next to `notes` (destructuring AND type):

```ts
  followups,
```

```ts
  /** The follow-ups card, rendered by the tab's server wrapper. */
  followups: React.ReactNode
```

and render it directly AFTER the closing `</section>` of the Salesperson card and BEFORE the comment `{/* Important dates */}`:

```tsx
      {followups}
```

- [ ] **Step 4: `?tab=crm` opens the tab**

My day links to `/customers/<id>?tab=crm`. In `src/app/(staff)/customers/[id]/page.tsx`:

Change the search params type and read the tab:

```ts
type SearchParams = Promise<{ merged?: string; tab?: string }>
```

Replace `const justMerged = (await props.searchParams).merged === '1'` with:

```ts
  const search = await props.searchParams
  const justMerged = search.merged === '1'
  const openCrmTab = search.tab === 'crm'
```

and pass one more prop to `<CustomerDetail ... />`, next to `crmTab=`:

```tsx
      openCrmTab={openCrmTab && showCrm}
```

In `src/app/(staff)/customers/[id]/content.tsx`, add the prop next to `crmTab` (destructuring AND type):

```ts
  openCrmTab,
```

```ts
  /** `?tab=crm` in the address: start on the Sales CRM tab. */
  openCrmTab: boolean
```

and change the tab state's first value from `useState<DetailTab>('personal')` to:

```ts
  const [tab, setTab] = useState<DetailTab>(openCrmTab ? 'crm' : 'personal')
```

- [ ] **Step 5: Checks and commit**

```bash
npm run typecheck
npx eslint src/components/clienteling "src/app/(staff)/customers/[id]"
npx vitest run
git add src/components/clienteling/CustomerFollowupsCard.tsx src/components/clienteling/CustomerCrmTab.tsx src/components/clienteling/CustomerCrmPanel.tsx "src/app/(staff)/customers/[id]/page.tsx" "src/app/(staff)/customers/[id]/content.tsx"
git commit -m "Sales CRM phase 2: follow-ups on the customer's Sales CRM tab; ?tab=crm opens it

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0, eslint 0, every test passes.

---

### Task 8: My day

**Files:**
- Create: `src/app/(staff)/clienteling/page.tsx`
- Create: `src/app/(staff)/clienteling/content.tsx`

- [ ] **Step 1: The page**

Create `src/app/(staff)/clienteling/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadMyDay } from '@/lib/clienteling/followups-server'
import MyDayContent from './content'

/**
 * /clienteling — My day: the salesperson's follow-ups (patches/0243; rule 68).
 * The store's switch AND 'clienteling.use'. A phone locked to quick intake
 * holds no CRM permission (its permissions are cut in getCtx, rule 64).
 */
export default async function MyDayPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const day = await loadMyDay(ctx.tenantId, ctx.userId)
  return <MyDayContent day={day} userId={ctx.userId} canManage={ctx.can('clienteling.manage')} />
}
```

- [ ] **Step 2: The screen**

Create `src/app/(staff)/clienteling/content.tsx`:

```tsx
'use client'

import { useI18n } from '@/lib/i18n/context'
import { FollowupList } from '@/components/clienteling/FollowupList'
import type { FollowupView, MyDay } from '@/lib/clienteling/followups-server'

export default function MyDayContent({ day, userId, canManage }: { day: MyDay; userId: string; canManage: boolean }) {
  const { t } = useI18n()
  const m = t.clienteling.myDay
  const b = day.buckets
  const nothing = b.overdue.length + b.today.length + b.comingUp.length + b.unassigned.length === 0

  const section = (title: string, rows: FollowupView[], tone: 'danger' | 'plain' = 'plain') =>
    rows.length > 0 ? (
      <section className="space-y-2">
        <h2 className={`text-sm font-semibold ${tone === 'danger' ? 'text-danger' : 'text-navy'}`}>
          {title} <span className="font-mono text-xs text-muted">{rows.length}</span>
        </h2>
        <FollowupList rows={rows} userId={userId} canManage={canManage} staff={day.staff} today={day.today} showCustomer />
      </section>
    ) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle.replace('{date}', day.today)}</p>
      </div>
      {nothing ? <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted">{m.allClear}</p> : null}
      {section(m.overdue, b.overdue, 'danger')}
      {section(m.today, b.today)}
      {section(m.comingUp, b.comingUp)}
      {section(m.unassigned, b.unassigned)}
    </div>
  )
}
```

- [ ] **Step 3: Checks and commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/clienteling"
git add "src/app/(staff)/clienteling/page.tsx" "src/app/(staff)/clienteling/content.tsx"
git commit -m "Sales CRM phase 2: My day

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0, eslint 0. Look at another staff page's heading (for example `src/app/(staff)/inventory/content.tsx`) and match its exact page-title classes if they differ from `font-display text-2xl font-bold text-navy`; report what you matched.

---

### Task 9: The Team page

**Files:**
- Create: `src/app/(staff)/clienteling/team/page.tsx`
- Create: `src/app/(staff)/clienteling/team/content.tsx`

- [ ] **Step 1: The page**

Create `src/app/(staff)/clienteling/team/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadTeam } from '@/lib/clienteling/followups-server'
import TeamContent from './content'

/** /clienteling/team — the manager's view (patches/0243; rule 68). 'clienteling.manage' and the store's switch. */
export default async function SalesTeamPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.manage') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const team = await loadTeam(ctx.tenantId)
  return <TeamContent team={team} userId={ctx.userId} />
}
```

- [ ] **Step 2: The screen**

Create `src/app/(staff)/clienteling/team/content.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { FollowupList } from '@/components/clienteling/FollowupList'
import type { Team } from '@/lib/clienteling/followups-server'
import { bulkReassignAction } from '../actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const small = 'rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'

export default function TeamContent({ team, userId }: { team: Team; userId: string }) {
  const { t } = useI18n()
  const c = t.clienteling
  const m = c.team
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  /** Whose everything is being reassigned (their id and name), or null. */
  const [from, setFrom] = useState<{ id: string; name: string } | null>(null)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const reassign = () => {
    if (!from) return
    start(async () => {
      const r = await bulkReassignAction({ fromUserId: from.id, toUserId: to === '' ? null : to, reason })
      if (r.ok) {
        setMessage({ ok: true, text: m.moved.replace('{n}', String(r.moved)) })
        setFrom(null)
        setTo('')
        setReason('')
        router.refresh()
      } else {
        setMessage({ ok: false, text: errors[r.error] ?? errors.failed })
      }
    })
  }

  const rowButton = (id: string, name: string, has: number) =>
    has > 0 ? (
      <button
        type="button"
        className={small}
        disabled={pending}
        onClick={() => {
          setMessage(null)
          setFrom({ id, name })
          setTo('')
        }}
      >
        {m.reassign}
      </button>
    ) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle}</p>
      </div>

      {message ? (
        <p role="status" className={`rounded-xl border px-4 py-2 text-sm ${message.ok ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger'}`}>
          {message.text}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="whitespace-nowrap border-b border-border text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">{m.person}</th>
              <th className="px-4 py-3 text-right font-medium">{m.customers}</th>
              <th className="px-4 py-3 text-right font-medium">{m.open}</th>
              <th className="px-4 py-3 text-right font-medium">{m.overdue}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {team.lines.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3 font-medium text-foreground">{l.name}</td>
                <td className="px-4 py-3 text-right font-mono">{l.customers}</td>
                <td className="px-4 py-3 text-right font-mono">{l.open}</td>
                <td className={`px-4 py-3 text-right font-mono ${l.overdue > 0 ? 'text-danger' : ''}`}>{l.overdue}</td>
                <td className="px-4 py-3 text-right">{rowButton(l.id, l.name, l.customers + l.open)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {team.left.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-warning">{m.left}</h2>
          <p className="text-xs text-muted">{m.leftHelp}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {team.left.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>
                  <span className="font-medium text-foreground">{l.name === '—' ? m.formerEmployee : l.name}</span>{' '}
                  <span className="font-mono text-xs text-text-secondary">
                    {m.customers}: {l.customers} · {m.open}: {l.open}
                  </span>
                </span>
                {rowButton(l.id, l.name === '—' ? m.formerEmployee : l.name, l.customers + l.open)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {from ? (
        <section className="rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h2 className="mb-3 text-sm font-semibold text-navy">{m.reassignTitle.replace('{name}', from.name)}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-text-secondary">
              {m.reassignTo}
              <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{m.toNobody}</option>
                {team.staff
                  .filter((s) => s.id !== from.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-text-secondary">
              {m.reason}
              <input className={`${input} mt-1`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
              disabled={pending}
              onClick={reassign}
            >
              {pending ? m.working : m.confirmReassign}
            </button>
            <button type="button" className={small} disabled={pending} onClick={() => setFrom(null)}>
              {c.followups.cancel}
            </button>
          </div>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-navy">
          {m.unassigned} <span className="font-mono text-xs text-muted">{team.unassignedCount}</span>
        </h2>
        <FollowupList rows={team.unassigned} userId={userId} canManage staff={team.staff} today={team.today} showCustomer empty={c.followups.empty} />
      </section>
    </div>
  )
}
```

- [ ] **Step 3: Checks and commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/clienteling"
git add "src/app/(staff)/clienteling/team/page.tsx" "src/app/(staff)/clienteling/team/content.tsx"
git commit -m "Sales CRM phase 2: the Sales team page with Reassign everything

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck 0, eslint 0.

---

### Task 10: The menu group and the dashboard line

**Files:**
- Modify: `src/lib/nav/menu-links.ts`, `src/components/layout/Sidebar.tsx`
- Modify: `src/app/(staff)/layout.tsx`, `src/app/(admin)/admin/tenants/[id]/menu/page.tsx`, `src/app/(admin)/admin/tenants/[id]/menu/content.tsx`, `src/app/(admin)/admin/store-types/[id]/content.tsx`, `src/app/(staff)/settings/roles/page.tsx`, `src/components/admin/MenuEditor.tsx`, `src/lib/nav/role-menu.ts`
- Modify: `src/app/(staff)/dashboard/page.tsx`, `src/app/(staff)/dashboard/content.tsx`

The menu knows each store's modules through a small object, `{ has_pawn, has_repair, has_retail, has_firearms }`, declared in several files. It gains ONE optional field, `has_clienteling?: boolean`; "not given" means off.

- [ ] **Step 1: `menu-links.ts`**

In `src/lib/nav/menu-links.ts`:

```ts
export type MenuGroupId = 'inventory' | 'pos' | 'pawns' | 'repair' | 'ffl' | 'clienteling' | 'tools'
```

```ts
export type MenuModule = 'pawn' | 'repair' | 'retail' | 'firearms' | 'clienteling' | 'pawn_or_retail'
```

In `MENU_GROUP_KEY`, after `ffl: '#ffl',` add:

```ts
  clienteling: '#clienteling',
```

In `MENU_LINKS`, directly after the line `  { key: '/customers', label: 'customers' },` add:

```ts

  // Sales CRM (patches/0241, 0243): only where the store has it switched on.
  { key: '#clienteling', label: 'salesCrm', group: 'clienteling', isGroup: true, module: 'clienteling' },
  { key: '/clienteling', label: 'myDay', group: 'clienteling', module: 'clienteling' },
  { key: '/clienteling/team', label: 'crmTeam', group: 'clienteling', module: 'clienteling' },
```

In `menuLinkModuleOn`, change the `modules` parameter type and add a case:

```ts
  modules: { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean },
```

```ts
    case 'clienteling':
      return modules.has_clienteling === true
```

- [ ] **Step 2: The Sidebar**

In `src/components/layout/Sidebar.tsx`:

Add to the `Modules` type:

```ts
  /** Sales CRM (tenants.has_clienteling): the Sales CRM group. Not given = off. */
  has_clienteling?: boolean
```

Change `GroupId`:

```ts
type GroupId = 'inventory' | 'pos' | 'pawns' | 'repair' | 'ffl' | 'clienteling' | 'tools'
```

Add three icons to the existing `@phosphor-icons/react` import list — `Handshake`, `SunHorizon`, `UsersThree` — skipping any that is already imported there (if one of them does not exist in the package, use the closest existing icon and report it).

In the `defs` array, directly after the entry whose `href` is `'/customers'`, add:

```tsx
    // Sales CRM (patches/0241, 0243): My day for everyone who uses it, the team page for managers.
    { href: '#clienteling', label: t.nav.salesCrm, icon: Handshake, visible: modules.has_clienteling === true && can('clienteling.use'), heading: true },
    { href: '/clienteling', label: t.nav.myDay, icon: SunHorizon, visible: modules.has_clienteling === true && can('clienteling.use') },
    { href: '/clienteling/team', label: t.nav.crmTeam, icon: UsersThree, visible: modules.has_clienteling === true && can('clienteling.manage') },
```

Read how the neighbouring `#ffl` heading and its links are declared and match their exact property names. If the file keeps any other per-group list (a map of group ids to something, a list of headings), add `clienteling` to it the same way `ffl` appears.

- [ ] **Step 3: Pass the store's switch to the menu**

1. `src/app/(staff)/layout.tsx`: add `has_clienteling` to the tenant select string (the one that already lists `has_firearms, has_assistant`), and to the `modules` object:

```ts
    has_clienteling: activeTenant?.has_clienteling ?? false,
```

2. `src/app/(admin)/admin/tenants/[id]/menu/page.tsx`: add `has_clienteling` to its tenant select and to the `modules={{ ... }}` object:

```tsx
        has_clienteling: tenant.has_clienteling,
```

3. `src/app/(staff)/settings/roles/page.tsx`: add `has_clienteling` to its tenant select (the one with `has_pawn, has_repair, has_retail, has_firearms`), and wherever that page builds the modules object from the tenant row, add `has_clienteling: <row>.has_clienteling` (use the row variable that file already uses).

4. `src/app/(admin)/admin/store-types/[id]/content.tsx`: a store type has no store, so its preview shows every module:

```ts
const ALL_MODULES = { has_pawn: true, has_repair: true, has_retail: true, has_firearms: true, has_clienteling: true }
```

5. In each of these three files, the local `type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean }` gains the optional field — `src/app/(admin)/admin/tenants/[id]/menu/content.tsx`, `src/components/admin/MenuEditor.tsx`, `src/lib/nav/role-menu.ts`:

```ts
type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean }
```

- [ ] **Step 4: Run the menu tests**

Run: `npx vitest run src/lib/nav`
Expected: PASS. `menu-links.test.ts` reads the Sidebar's source and compares its links with `MENU_LINKS`; `menu-layout` tests build the default layout from `MENU_LINKS`. If a test pins a COUNT of links or groups, or lists every group id, update that pinned value to include the three new rows / the `clienteling` group — and nothing else. If a test fails for any other reason, the edit is wrong: fix the edit, not the test.

- [ ] **Step 5: The dashboard line**

In `src/app/(staff)/dashboard/page.tsx`:

Add the import:

```ts
import { myOpenCount } from '@/lib/clienteling/followups-server'
```

Add `has_clienteling` to the tenant select (`'has_pawn, has_repair, has_retail, timezone'` becomes `'has_pawn, has_repair, has_retail, has_clienteling, timezone'`), and after the line that computes `onlineOrdersWaiting` (the `const { count: onlineOrdersWaiting } = hasRetail ? ... : ...` statement) add:

```ts
  // Sales CRM: my follow-ups due today or overdue (0 when the store or the person does not have it).
  const followupsDue =
    (tenant?.has_clienteling ?? false) && ctx.can('clienteling.use') ? await myOpenCount(tenantId, ctx.userId) : 0
```

and pass it to the content component, next to `onlineOrdersWaiting={onlineOrdersWaiting ?? 0}`:

```tsx
      followupsDue={followupsDue}
```

In `src/app/(staff)/dashboard/content.tsx`, add the prop next to `onlineOrdersWaiting` (destructuring AND type):

```ts
  followupsDue,
```

```ts
  /** Sales CRM: my follow-ups due today or overdue. */
  followupsDue: number
```

and directly AFTER the closing `) : null}` of the `onlineOrdersWaiting > 0` block, add:

```tsx
      {followupsDue > 0 ? (
        <Link
          href="/clienteling"
          className="flex items-center gap-3 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-sm text-info hover:bg-info/10"
        >
          <span className="flex-1">{t.clienteling.myDay.dashboard.replace('{n}', String(followupsDue))}</span>
          <span className="font-semibold">{t.clienteling.myDay.open} →</span>
        </Link>
      ) : null}
```

- [ ] **Step 6: Checks and commit**

```bash
npm run typecheck
npx eslint src/lib/nav src/components/layout/Sidebar.tsx src/components/admin/MenuEditor.tsx "src/app/(staff)/layout.tsx" "src/app/(staff)/dashboard" "src/app/(staff)/settings/roles" "src/app/(admin)/admin/tenants/[id]/menu" "src/app/(admin)/admin/store-types/[id]"
npx vitest run
git add src/lib/nav/menu-links.ts src/lib/nav/role-menu.ts src/components/layout/Sidebar.tsx src/components/admin/MenuEditor.tsx "src/app/(staff)/layout.tsx" "src/app/(staff)/dashboard/page.tsx" "src/app/(staff)/dashboard/content.tsx" "src/app/(staff)/settings/roles/page.tsx" "src/app/(admin)/admin/tenants/[id]/menu/page.tsx" "src/app/(admin)/admin/tenants/[id]/menu/content.tsx" "src/app/(admin)/admin/store-types/[id]/content.tsx"
git commit -m "Sales CRM phase 2: the Sales CRM menu group and the dashboard's follow-ups line

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

(Add any test file you had to update a pinned count in.) Expected: typecheck 0, eslint 0, every test passes.

---

### Task 11: The guide, What's new, the rule, the browser checks

**Files:**
- Modify: `docs/user-guides/sales-crm.md`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`
- Regenerate: `src/lib/assistant/kb.generated.ts`, `src/lib/assistant/routes.generated.ts`

- [ ] **Step 1: The guide**

Read `docs/user-guides/README.md` (a test enforces its rules), then update `docs/user-guides/sales-crm.md`:

1. The header's `summary` and `keywords` gain follow-ups, My day and the team page (keywords in English AND Spanish: follow-up, follow up, my day, reminder, snooze, appointment, sales team, reassign, seguimiento, mi día, posponer, cita, equipo de ventas, reasignar). Add a line `<!-- pages: /clienteling, /clienteling/team -->`.
2. In "How to get there", add: side menu **Sales CRM** → **My day** (`/clienteling`), and for managers **Sales CRM** → **Sales team** (`/clienteling/team`).
3. Add sections, each written by READING THE REAL SCREEN FIRST (`src/components/clienteling/FollowupList.tsx`, `AddFollowupForm.tsx`, `CustomerFollowupsCard.tsx`, `src/app/(staff)/clienteling/content.tsx`, `team/content.tsx`) and the `clienteling.followups`, `myDay` and `team` blocks of `src/lib/i18n/en.ts`:
   - **Add a follow-up** — on the customer's Sales CRM tab: **Add follow-up**, what to do, how, the day, the time (an appointment needs one), who it is for, **Save follow-up**.
   - **My day** — the four groups (Overdue, Today, Coming up, the unassigned ones), and what each button on a row does: Call (opens the phone's own dialer), **Done** and **Not needed** (both ask what happened, then the follow-up leaves the list), **Snooze** (tomorrow, in 3 days, next week, or a day you pick), **Take it** on one nobody has.
   - **When a customer changes salesperson** — their open follow-ups that were the old salesperson's go with them.
   - **The Sales team page** (managers) — the table, "People who no longer work here", **Reassign everything**.
   - "Rules to know" and "Common questions": who may act on a follow-up; that a finished follow-up cannot be changed or reopened; that the dashboard shows a line when you have follow-ups due.
4. Remove or correct anything phase 2 made untrue (grep the guide for "follow-up").

Check it until it passes — fix the GUIDE, never the screen's text:

```bash
GUIDE=sales-crm npx vitest run src/lib/assistant/guides.test.ts
npm run kb
git status --short src/lib/assistant
```

Expected: the guide test passes; `kb.generated.ts` AND `routes.generated.ts` changed (two new pages).

- [ ] **Step 2: What's new**

In `src/lib/help/whats-new.ts`, add as the FIRST entry of `WHATS_NEW` (use the day it ships in `id` and `date`):

```ts
  {
    id: '2026-12-15-sales-crm-follow-ups',
    date: '2026-12-15',
    en: {
      title: 'Sales CRM: follow-ups and My day',
      body: 'For stores with the Sales CRM: on a customer\'s Sales CRM tab, press Add follow-up to write down what you promised (a call, a visit, an appointment) and when. The new My day page in the side menu lists what is overdue, due today and coming up, with Done, Snooze and Call on each. Managers get a Sales team page showing who has which customers, and can reassign everything of one person at once.',
    },
    es: {
      title: 'CRM de ventas: seguimientos y Mi día',
      body: 'Para las tiendas con el CRM de ventas: en la pestaña CRM de ventas de un cliente, presione Agregar seguimiento para anotar lo que prometió (una llamada, una visita, una cita) y cuándo. La nueva página Mi día en el menú lateral muestra lo atrasado, lo de hoy y lo próximo, con Hecho, Posponer y Llamar en cada uno. Los gerentes tienen la página Equipo de ventas, que muestra quién tiene cuáles clientes, y pueden reasignar todo lo de una persona de una vez.',
    },
  },
```

- [ ] **Step 3: Rule 68**

In `CLAUDE.md`, at the END of rule 68's bullet list (before the `---` line that follows the rule), add:

```markdown
    - **Follow-ups** (patches/0243): `customer_followups` — never deleted,
      frozen once done / dismissed (guard trigger), RLS on, NO policy. Rules in
      `src/lib/clienteling/followups.ts` (tested): `cleanFollowup`,
      `myDayBuckets`, `snoozeDate`, `mayActOnFollowup` (its person, anyone when
      nobody has it or its person left, a manager), `teamSummary`. Reads in
      `followups-server.ts` load the store's OPEN follow-ups once, paged, and
      bucket them in memory; "today" is `shopToday()` — the SHOP's day, and a
      store whose timezone cannot be read throws (rule 18). Every write in
      `src/app/(staff)/clienteling/actions.ts` is a conditional update (still
      open, still whose the page showed).
    - `customer_salesperson_set()` carries the customer's open follow-ups
      that were the old salesperson's; `customer_salesperson_bulk()` moves
      everything of one person, 500 customers a call (the action asks again
      until 0). A merge moves follow-ups to the kept customer; deleting a
      customer dismisses their open ones.
    - Pages `/clienteling` (My day) and `/clienteling/team` (manage). The menu
      group is `clienteling` in `MENU_LINKS` / the Sidebar; the store's switch
      reaches the menu as the OPTIONAL `has_clienteling` of the modules object.
```

- [ ] **Step 4: Browser checks (read-only)**

In `scripts/smoke-browser.mjs`, next to the existing check named `'customer sales crm tab'`, add two plain page checks and extend that check to see the new card:

```js
  // Sales CRM phase 2 (patches/0243): My day and the team page. Read-only.
  // At a store with the Sales CRM off both redirect to the dashboard, which
  // the run reports as a redirect: expected there.
  ['sales crm my day', '/clienteling'],
  ['sales crm team', '/clienteling/team'],
```

and inside `'customer sales crm tab'`, add `'Follow-ups'` to the list of section titles it looks for:

```js
    for (const title of ['Salesperson', 'Follow-ups', 'Important dates', 'What they like']) {
```

Then run them against the live shop, reading only (start the dev server in the background, wait for it, run, then stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=sales crm"
node scripts/smoke-browser.mjs "--only=dashboard"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: `customer sales crm tab`, `sales crm my day`, `sales crm team` and the dashboard are `clean` (no console error, no hydration mismatch). Do NOT press any button that writes.

- [ ] **Step 5: Verify everything and commit**

```bash
npm run typecheck
npx eslint src/lib/assistant src/lib/help scripts/smoke-browser.mjs
npx vitest run
git add docs/user-guides/sales-crm.md src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md scripts/smoke-browser.mjs
git commit -m "Sales CRM phase 2: guide, What's new, rule 68, browser checks

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
git push origin HEAD HEAD:main
```

- [ ] **Step 6: Progress.txt and the report**

Add a numbered item to Progress.txt's SESSION HISTORY LOG (`SALES CRM PHASE 2 (patches/0243 APPLIED)`): the migration and its dry-run line, the files of the File map, what was and was not seen in a browser, the guide. Update the RESUME block and PENDING > IMMEDIATE ("Eddy tries follow-ups, My day and the Sales team page; next plan = phase 3"). Commit it by path and push.

The report to Eddy says, in plain words: what shipped; that no new permission was added — `clienteling.use` (managers and clerks) covers follow-ups and My day, `clienteling.manage` (managers) covers the Sales team page, giving a follow-up to someone else and Reassign everything; the guide that changed (`docs/user-guides/sales-crm.md`); that the assistant still has no lookup for follow-ups; what was checked and what was NOT pressed; and that the next plan is phase 3 (the timeline, logging a call or visit, sending a text or email).

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

1. Side menu: **Sales CRM** → **My day** opens; with nothing written it says there is nothing due.
2. Open a customer → **Sales CRM** tab → **Add follow-up**: "Call about the chain", Call, today, for Me → **Save follow-up**. It shows on the tab and on **My day** under Today, and the dashboard shows the line "You have 1 follow-up(s) due…".
3. On **My day**: **Snooze** → Tomorrow (it moves to Coming up); **Done** → type what happened → Save (it leaves; it shows under "Finished lately" on the customer's tab).
4. Add an **Appointment** with no time: it is refused; with a time it saves and sorts first on its day.
5. Add a follow-up for **Nobody yet**; sign in as a clerk: it is under "Nobody has these yet" with **Take it**.
6. **Hand over** a customer who has an open follow-up of yours: the follow-up now reads "for" the new salesperson.
7. As a manager: **Sales CRM** → **Sales team** → **Reassign everything** of an employee to another, with a reason: the counts move.
8. As a clerk: there is no **Sales team** link, and typing `/clienteling/team` sends you to the dashboard.

## Self-review (done while writing)

- **Spec coverage, phase 2:** follow-ups by hand (Tasks 1, 2, 5, 6, 7) · My day (2, 4, 8) · the dashboard tile (10) · the Team page with reassign, one customer (phase 1's Hand over) and bulk (1, 5, 9) · the menu group moved here from phase 1 (10) · reassigning moves open follow-ups (1) · a taken follow-up says so (5: `taken`) · a deactivated person's follow-ups show as unassigned, worked out on read (2: `isUnassigned`) · merge and delete (1) · guide, What's new, rule (11).
- **Left for later, on purpose:** Text / Email buttons on a row (phase 3), `opportunity_id` and "Needs a next step" (phase 4), automatic follow-ups (phase 6 — the columns and the unique index are in place).
- **Names used across tasks:** `FollowupView`, `MyDay`, `CustomerFollowups`, `Team` (Task 4) are what Tasks 6-9 import. `customer_salesperson_bulk(p_tenant, p_from, p_to, p_by, p_reason, p_limit)` — same six arguments in Tasks 1 and 5. `assignFollowupAction({ followupId, toUserId })`, `closeFollowupAction({ followupId, status, outcome })`, `snoozeFollowupAction({ followupId, to })`, `addFollowupAction({ customerId, action, title, note, due_on, due_time, assignTo })`, `bulkReassignAction({ fromUserId, toUserId, reason })` — Task 5 defines them, Tasks 6 and 9 call them with those exact shapes. `t.clienteling.followups.*`, `myDay.*`, `team.*`, `t.nav.salesCrm | myDay | crmTeam` — defined in Task 3.
- **Order matters:** Task 3 (words) before 6-10; Task 4 before 5-9; Task 1 before 4.
