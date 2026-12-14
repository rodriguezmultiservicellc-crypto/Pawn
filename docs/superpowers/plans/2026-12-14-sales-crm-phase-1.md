# Sales CRM — Phase 1 (salesperson on the customer, dates, preferences, notes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A store that has the Sales CRM switched on can give every customer a salesperson (by hand, or automatically from the next sale, layaway or custom quote), and record the customer's important dates, preferences and staff notes on a new "Sales CRM" tab of the customer page.

**Architecture:** One migration adds the store switch, the guarded `customers.salesperson_id` with its history and its single writer, and two small per-customer tables. Pure rules live in `src/lib/clienteling/model.ts` (tested); server reads and writes go through the service role after `requirePermission`, because the new tables have RLS on with no policy. The tab is one server wrapper plus one client panel, handed to the existing customer page as a `ReactNode`, so the 1,700-line `content.tsx` only learns that a tab exists.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres (raw SQL in `patches/`), zod v4, vitest, custom EN + ES dictionary (`src/lib/i18n/en.ts`, `es.ts`), Phosphor icons.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` (approved by Eddy 2026-12-14). This is phase 1 of its six. Phases 2-6 each get their own plan after this one ships.

---

## Before you start — things this codebase does that you will not guess

Read `CLAUDE.md` at the repo root first. The rules that bite in this plan:

- **Never touch an RLS policy** (rule 1). New tables get `ENABLE ROW LEVEL SECURITY` and NO policy. They are read and written with `createAdminClient()` (service role) and ONLY after `requirePermission(...)` has passed.
- **A function is locked with** `REVOKE ALL ... FROM PUBLIC, anon, authenticated` — never `FROM PUBLIC` alone (rule 53).
- **Local dev writes to the LIVE shop.** Do not press buttons in a browser that write. Database functions are proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back.
- **Migrations** are applied with `node scripts/apply-migration.mjs patches/<file>.sql` (one transaction). Then `npm run db:types` regenerates `src/types/database.ts`. Never hand-edit that file.
- **Type check** with `npm run typecheck` (plain `npx tsc` runs out of memory). Tests: `npx vitest run`. Lint: `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `src/lib/i18n/es.ts`, same key tree (rule 6).
- **Commit by path.** `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` is another session's untracked file: never `git add -A`.
- **Push** with `git push origin HEAD HEAD:main` after each task's commit (Vercel deploys `main`). The migration in Task 1 must be applied BEFORE any code that uses it is pushed.
- If `patches/0241-*.sql` already exists when you start, use the next free number and use that number everywhere this plan says 0241.

## Deviations from the spec's phase list (decided while planning)

- The **menu group** moves to phase 2: phase 1 has no page for it to link to.
- `customer_salesperson_bulk` (reassign everyone of one person) moves to phase 2, with the Team page that uses it.
- `customer_salesperson_set` does not yet move follow-ups or opportunities, because those tables arrive in phases 2 and 4. Each of those phases replaces the function.
- Preferences are saved by a server function (`saveCustomerPreferences`), not an SQL function: one upsert after the permission check.

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0241-clienteling-phase-1.sql` | new | Switch, salesperson column + history + guard + writer, preferences, dates, notes kind, merge trigger |
| `src/lib/clienteling/model.ts` | new | Pure rules: value lists, `autoAssignVerdict`, `mayChangeSalesperson`, `cleanPreferences`, `cleanDate`, `dateText` |
| `src/lib/clienteling/model.test.ts` | new | Tests for the above |
| `src/lib/clienteling/server.ts` | new | `clientelingOn`, `loadStaffOptions`, `loadCustomerCrm`, `saveCustomerPreferences` |
| `src/lib/clienteling/assign-server.ts` | new | `autoAssignSalesperson` (the one helper the counter calls) |
| `src/app/(staff)/customers/[id]/clienteling-actions.ts` | new | Server actions: take, hand over, preferences, dates |
| `src/components/clienteling/CustomerCrmTab.tsx` | new | Server wrapper: loads the tab's data |
| `src/components/clienteling/CustomerCrmPanel.tsx` | new | Client panel: the tab's UI |
| `src/lib/permissions/catalog.ts` | edit | Group `clienteling`, two keys, version 18 |
| `src/lib/i18n/en.ts`, `es.ts` | edit | `clienteling` block, permission labels, admin switch label |
| `src/lib/notes/server.ts`, `src/components/notes/RecordNotes.tsx` | edit | Notes kind `customer` (+ notes of merged records) |
| `src/app/(admin)/admin/tenants/[id]/actions.ts`, `content.tsx` | edit | The switch on the Modules tab |
| `src/app/(staff)/customers/[id]/page.tsx`, `content.tsx` | edit | Mount the tab |
| `src/app/(staff)/pos/sales/new/sale-core.ts`, `actions.ts`; `src/app/(staff)/repair/quotes/actions.ts` | edit | Call `autoAssignSalesperson` |
| `src/lib/assistant/guides.ts`, `guides.test.ts`, `src/app/api/ai/assistant/route.ts`, `docs/user-guides/README.md` | edit | Guide module `clienteling` |
| `docs/user-guides/sales-crm.md` | new | The guide |
| `src/lib/help/whats-new.ts`, `CLAUDE.md`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migration

**Files:**
- Create: `patches/0241-clienteling-phase-1.sql`

- [ ] **Step 1: Write the migration**

Create `patches/0241-clienteling-phase-1.sql` with exactly this:

```sql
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
```

- [ ] **Step 2: Build the dry run**

The dry run is the migration (without its last `NOTIFY` line) followed by a block that exercises everything and ends in an error, so nothing stays. Run:

```bash
grep -v "^NOTIFY pgrst" patches/0241-clienteling-phase-1.sql > patches/zz-dry-0241.tmp.sql
cat >> patches/zz-dry-0241.tmp.sql <<'EOF'

DO $$
DECLARE
  v_tenant UUID; v_cust UUID; v_other UUID; v_staff UUID; v_ev UUID; v_n INT;
  v_refused BOOLEAN := FALSE; v_notstaff BOOLEAN := FALSE; v_baddate BOOLEAN := FALSE; v_off BOOLEAN := FALSE;
BEGIN
  SELECT c.tenant_id INTO v_tenant FROM customers c WHERE c.deleted_at IS NULL
   GROUP BY c.tenant_id ORDER BY count(*) DESC LIMIT 1;
  SELECT ut.user_id INTO v_staff FROM user_tenants ut
   WHERE ut.tenant_id = v_tenant AND ut.is_active AND ut.role::text NOT IN ('client')
     AND NOT ut.quick_intake_only LIMIT 1;
  SELECT c.id INTO v_cust FROM customers c
   WHERE c.tenant_id = v_tenant AND c.deleted_at IS NULL ORDER BY c.created_at LIMIT 1;
  SELECT c.id INTO v_other FROM customers c
   WHERE c.tenant_id = v_tenant AND c.deleted_at IS NULL AND c.id <> v_cust ORDER BY c.created_at LIMIT 1;

  -- The switch is off: the writer refuses.
  BEGIN
    PERFORM customer_salesperson_set(v_tenant, v_cust, v_staff, 'claimed', v_staff, NULL);
  EXCEPTION WHEN OTHERS THEN v_off := SQLERRM LIKE '%clienteling_off%';
  END;

  UPDATE tenants SET has_clienteling = TRUE WHERE id = v_tenant;
  IF (SELECT clienteling_enabled_at FROM tenants WHERE id = v_tenant) IS NULL THEN
    RAISE EXCEPTION 'FAIL: clienteling_enabled_at not stamped';
  END IF;

  v_ev := customer_salesperson_set(v_tenant, v_cust, v_staff, 'claimed', v_staff, 'dry run');
  IF v_ev IS NULL THEN RAISE EXCEPTION 'FAIL: first set returned NULL'; END IF;
  IF customer_salesperson_set(v_tenant, v_cust, v_staff, 'claimed', v_staff, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: same person wrote a second event';
  END IF;
  IF customer_salesperson_set(v_tenant, v_cust, NULL, 'auto_sale', v_staff, NULL, TRUE) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: only_if_unassigned changed an assigned customer';
  END IF;

  -- A direct write of the column is refused.
  BEGIN
    UPDATE customers SET salesperson_id = NULL WHERE id = v_cust;
  EXCEPTION WHEN OTHERS THEN v_refused := SQLERRM LIKE '%salesperson_write_refused%';
  END;
  -- A person who is not staff is refused.
  BEGIN
    PERFORM customer_salesperson_set(v_tenant, v_cust, gen_random_uuid(), 'manager', v_staff, NULL);
  EXCEPTION WHEN OTHERS THEN v_notstaff := SQLERRM LIKE '%salesperson_not_staff%';
  END;
  -- February 30 is refused.
  BEGIN
    INSERT INTO customer_dates (tenant_id, customer_id, kind, month, day) VALUES (v_tenant, v_cust, 'anniversary', 2, 30);
  EXCEPTION WHEN OTHERS THEN v_baddate := TRUE;
  END;

  INSERT INTO customer_dates (tenant_id, customer_id, kind, month, day, year) VALUES (v_tenant, v_cust, 'anniversary', 6, 14, 2015);
  INSERT INTO customer_preferences (customer_id, tenant_id, ring_size, metals) VALUES (v_cust, v_tenant, '6.5', '{gold}');
  INSERT INTO record_notes (tenant_id, record_kind, record_id, body, created_by) VALUES (v_tenant, 'customer', v_cust, 'dry run note', v_staff);

  -- Merge: the date, the preferences and the salesperson follow.
  UPDATE customers SET merged_into_id = v_other WHERE id = v_cust;
  SELECT count(*) INTO v_n FROM customer_dates WHERE customer_id = v_other;
  IF v_n < 1 THEN RAISE EXCEPTION 'FAIL: date did not follow the merge'; END IF;
  IF (SELECT ring_size FROM customer_preferences WHERE customer_id = v_other) IS DISTINCT FROM '6.5' THEN
    RAISE EXCEPTION 'FAIL: preferences did not follow the merge';
  END IF;
  IF (SELECT salesperson_id FROM customers WHERE id = v_other) IS DISTINCT FROM v_staff THEN
    RAISE EXCEPTION 'FAIL: salesperson did not follow the merge';
  END IF;

  RAISE EXCEPTION 'DRY RUN: off_refused=% direct_write_refused=% not_staff_refused=% feb30_refused=% event=%',
    v_off, v_refused, v_notstaff, v_baddate, (v_ev IS NOT NULL);
END $$;
EOF
node scripts/apply-migration.mjs patches/zz-dry-0241.tmp.sql; rm -f patches/zz-dry-0241.tmp.sql
```

Expected: `HTTP 400` and a message containing exactly
`DRY RUN: off_refused=t direct_write_refused=t not_staff_refused=t feb30_refused=t event=t`.
Any `FAIL:` line, or any `=f`, means the migration is wrong: fix the SQL and run the dry run again. If the line `UPDATE customers SET merged_into_id = v_other` is itself refused by an older trigger, open `patches/0091` (the customer merge), see which columns `merge_customers` sets together with `merged_into_id`, and set the same columns in that one UPDATE of the dry run. Do not remove the merge checks.

- [ ] **Step 3: Apply it and regenerate the types**

Write the in-flight note first (Progress.txt, the `OPERATION IN FLIGHT` block: "patches/0241 being applied; on done: db:types, commit, push"), then:

```bash
node scripts/apply-migration.mjs patches/0241-clienteling-phase-1.sql
npm run db:types
git diff --stat src/types/database.ts
```

Expected: `HTTP 201 OK`, then a `database.ts` diff that adds `has_clienteling`, `clienteling_enabled_at`, `salesperson_id`, `salesperson_assigned_at`, the three tables and the two functions. Restore the in-flight block to `OPERATION IN FLIGHT: none`.

- [ ] **Step 4: Type check and commit**

```bash
npm run typecheck
git add patches/0241-clienteling-phase-1.sql src/types/database.ts Progress.txt
git commit -m "Sales CRM phase 1: store switch, salesperson on the customer, preferences and dates (0241)"
git push origin HEAD HEAD:main
```

Expected: typecheck exits 0 (nothing reads the new columns yet).

---

### Task 2: The pure rules

**Files:**
- Create: `src/lib/clienteling/model.ts`
- Test: `src/lib/clienteling/model.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/clienteling/model.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  autoAssignVerdict,
  cleanDate,
  cleanPreferences,
  dateText,
  mayChangeSalesperson,
  salespersonHow,
} from './model'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

describe('autoAssignVerdict', () => {
  const ok = { moduleOn: true, customerId: 'c1', hasSalesperson: false, imported: false, canUse: true }

  it('assigns a customer with no salesperson to the clerk who rang them', () => {
    expect(autoAssignVerdict(ok)).toEqual({ assign: true })
  })

  it('refuses, saying why, in this order', () => {
    expect(autoAssignVerdict({ ...ok, moduleOn: false })).toEqual({ assign: false, why: 'module_off' })
    expect(autoAssignVerdict({ ...ok, customerId: null })).toEqual({ assign: false, why: 'no_customer' })
    expect(autoAssignVerdict({ ...ok, imported: true })).toEqual({ assign: false, why: 'imported' })
    expect(autoAssignVerdict({ ...ok, hasSalesperson: true })).toEqual({ assign: false, why: 'has_salesperson' })
    expect(autoAssignVerdict({ ...ok, canUse: false })).toEqual({ assign: false, why: 'no_permission' })
  })
})

describe('mayChangeSalesperson', () => {
  it('anyone with the CRM may take an unassigned customer or give away their own', () => {
    expect(mayChangeSalesperson({ current: null, userId: 'me', canManage: false })).toBe(true)
    expect(mayChangeSalesperson({ current: 'me', userId: 'me', canManage: false })).toBe(true)
  })

  it("someone else's customer needs the manage permission", () => {
    expect(mayChangeSalesperson({ current: 'ana', userId: 'me', canManage: false })).toBe(false)
    expect(mayChangeSalesperson({ current: 'ana', userId: 'me', canManage: true })).toBe(true)
  })
})

describe('salespersonHow', () => {
  it('says how a change by hand is recorded', () => {
    expect(salespersonHow({ current: null, to: 'me', userId: 'me' })).toBe('claimed')
    expect(salespersonHow({ current: 'me', to: 'ana', userId: 'me' })).toBe('handed_over')
    expect(salespersonHow({ current: 'me', to: null, userId: 'me' })).toBe('handed_over')
    expect(salespersonHow({ current: 'ana', to: 'me', userId: 'me' })).toBe('manager')
    expect(salespersonHow({ current: null, to: 'ana', userId: 'me' })).toBe('manager')
  })
})

describe('cleanDate', () => {
  it('takes an anniversary with or without a year', () => {
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '14', year: '2015' })).toEqual({
      ok: true,
      value: { kind: 'anniversary', label: null, month: 6, day: 14, year: 2015 },
    })
    expect(cleanDate({ kind: 'anniversary', label: '  ', month: '6', day: '14', year: '' })).toEqual({
      ok: true,
      value: { kind: 'anniversary', label: null, month: 6, day: 14, year: null },
    })
  })

  it('another date needs a label', () => {
    expect(cleanDate({ kind: 'other', label: '', month: '3', day: '1', year: '' })).toEqual({ ok: false, error: 'label_required' })
    expect(cleanDate({ kind: 'other', label: ' Graduation ', month: '3', day: '1', year: '' })).toEqual({
      ok: true,
      value: { kind: 'other', label: 'Graduation', month: 3, day: 1, year: null },
    })
  })

  it('refuses a day the month does not have; February 29 is a real date', () => {
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '30', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '4', day: '31', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '' }).ok).toBe(true)
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '2015' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '2016' }).ok).toBe(true)
  })

  it('refuses junk', () => {
    expect(cleanDate({ kind: 'wedding', label: '', month: '6', day: '14', year: '' })).toEqual({ ok: false, error: 'bad_kind' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '13', day: '1', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '1.5', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '1', year: '1800' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'other', label: 'x'.repeat(61), month: '6', day: '1', year: '' })).toEqual({ ok: false, error: 'label_too_long' })
  })
})

describe('cleanPreferences', () => {
  const blank = { ring_size: '', partner_name: '', partner_ring_size: '', metals: [], style_notes: '', budget_min: '', budget_max: '', no_followups: false }

  it('empty text becomes nothing', () => {
    expect(cleanPreferences(blank)).toEqual({
      ok: true,
      value: { ring_size: null, partner_name: null, partner_ring_size: null, metals: [], style_notes: null, budget_min: null, budget_max: null, no_followups: false },
    })
  })

  it('keeps what was typed, trimmed, and only metals it knows, once each', () => {
    const r = cleanPreferences({ ...blank, ring_size: ' 6.5 ', partner_name: ' Ana ', metals: ['gold', 'rose_gold', 'gold', 'plastic'], budget_min: '500', budget_max: '1,200.50', no_followups: true })
    expect(r).toEqual({
      ok: true,
      value: { ring_size: '6.5', partner_name: 'Ana', partner_ring_size: null, metals: ['gold', 'rose_gold'], style_notes: null, budget_min: 500, budget_max: 1200.5, no_followups: true },
    })
  })

  it('refuses a budget that is not money, or a maximum below the minimum', () => {
    expect(cleanPreferences({ ...blank, budget_min: 'abc' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '-5' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '10.999' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '900', budget_max: '500' })).toEqual({ ok: false, error: 'budget_order' })
  })

  it('refuses text past its limit', () => {
    expect(cleanPreferences({ ...blank, ring_size: 'x'.repeat(21) })).toEqual({ ok: false, error: 'too_long' })
    expect(cleanPreferences({ ...blank, style_notes: 'x'.repeat(1001) })).toEqual({ ok: false, error: 'too_long' })
  })
})

describe('dateText', () => {
  it('writes the month by name, with the year when there is one', () => {
    expect(dateText({ month: 6, day: 14, year: 2015 }, MONTHS)).toBe('June 14, 2015')
    expect(dateText({ month: 2, day: 29, year: null }, MONTHS)).toBe('February 29')
  })
})
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/clienteling/model.test.ts`
Expected: FAIL — `Cannot find module './model'` (or "Failed to resolve import").

- [ ] **Step 3: Write the rules**

Create `src/lib/clienteling/model.ts`:

```ts
/**
 * The Sales CRM's rules (spec 2026-12-14-sales-crm-clienteling-design.md).
 * Pure — the browser may import it. On screen the feature is "Sales CRM"; in
 * code it is `clienteling`, because `crm_*` and src/lib/crm belong to the
 * platform CRM (CLAUDE.md rule 49).
 *
 * The value lists here are ALSO CHECK constraints in patches/0241: change
 * both.
 */

/** How a customer got their salesperson (customer_salesperson_events.how). */
export const SALESPERSON_HOW = [
  'auto_sale',
  'auto_layaway',
  'auto_quote',
  'claimed',
  'handed_over',
  'manager',
  'bulk',
  'merge',
] as const
export type SalespersonHow = (typeof SALESPERSON_HOW)[number]

/** The three automatic ways: the clerk who rang it up. */
export type AutoHow = 'auto_sale' | 'auto_layaway' | 'auto_quote'

export const DATE_KINDS = ['anniversary', 'partner_birthday', 'other'] as const
export type DateKind = (typeof DATE_KINDS)[number]

/** The metals a customer may prefer: the app's own metal words. */
export const PREFERENCE_METALS = ['gold', 'white_gold', 'rose_gold', 'silver', 'platinum', 'palladium', 'mixed'] as const
export type PreferenceMetal = (typeof PREFERENCE_METALS)[number]

// ── Automatic assignment ────────────────────────────────────────────────────

export type AutoAssignFacts = {
  /** tenants.has_clienteling */
  moduleOn: boolean
  customerId: string | null | undefined
  hasSalesperson: boolean
  /** The record came from another system (legacy_ref). */
  imported: boolean
  /** The person signed in holds 'clienteling.use' (a phone locked to quick
   *  intake never does: its permissions are cut before this is asked). */
  canUse: boolean
}

export type AutoAssignVerdict =
  | { assign: true }
  | { assign: false; why: 'module_off' | 'no_customer' | 'imported' | 'has_salesperson' | 'no_permission' }

/** Does the clerk who just rang this customer become their salesperson? */
export function autoAssignVerdict(f: AutoAssignFacts): AutoAssignVerdict {
  if (!f.moduleOn) return { assign: false, why: 'module_off' }
  if (!f.customerId) return { assign: false, why: 'no_customer' }
  if (f.imported) return { assign: false, why: 'imported' }
  if (f.hasSalesperson) return { assign: false, why: 'has_salesperson' }
  if (!f.canUse) return { assign: false, why: 'no_permission' }
  return { assign: true }
}

// ── Changing the salesperson by hand ────────────────────────────────────────

/**
 * Anyone with the CRM may take a customer nobody has, or give away their own.
 * Changing someone else's customer needs 'clienteling.manage'.
 */
export function mayChangeSalesperson(a: { current: string | null; userId: string; canManage: boolean }): boolean {
  return a.current === null || a.current === a.userId || a.canManage
}

/** What the history says about a change made by hand. */
export function salespersonHow(a: { current: string | null; to: string | null; userId: string }): 'claimed' | 'handed_over' | 'manager' {
  if (a.current === a.userId) return 'handed_over'
  if (a.current === null && a.to === a.userId) return 'claimed'
  return 'manager'
}

// ── Important dates ─────────────────────────────────────────────────────────

export type CleanDate = { kind: DateKind; label: string | null; month: number; day: number; year: number | null }
export type DateError = 'bad_kind' | 'bad_date' | 'label_required' | 'label_too_long'

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const wholeNumber = (s: string) => (/^\d{1,4}$/.test(s) ? Number(s) : NaN)

export function cleanDate(input: {
  kind: string
  label: string
  month: string
  day: string
  year: string
}): { ok: true; value: CleanDate } | { ok: false; error: DateError } {
  if (!(DATE_KINDS as ReadonlyArray<string>).includes(input.kind)) return { ok: false, error: 'bad_kind' }
  const kind = input.kind as DateKind
  const label = input.label.trim()
  if (label.length > 60) return { ok: false, error: 'label_too_long' }
  if (kind === 'other' && label === '') return { ok: false, error: 'label_required' }

  const month = wholeNumber(input.month.trim())
  const day = wholeNumber(input.day.trim())
  const yearText = input.year.trim()
  const year = yearText === '' ? null : wholeNumber(yearText)
  if (!(month >= 1 && month <= 12)) return { ok: false, error: 'bad_date' }
  if (!(day >= 1 && day <= DAYS_IN_MONTH[month - 1])) return { ok: false, error: 'bad_date' }
  if (year !== null && !(year >= 1900 && year <= 2100)) return { ok: false, error: 'bad_date' }
  if (year !== null && month === 2 && day === 29 && !isLeap(year)) return { ok: false, error: 'bad_date' }
  return { ok: true, value: { kind, label: label === '' ? null : label, month, day, year } }
}

/** "June 14, 2015" / "February 29". `months` = the 12 names in the reader's language. */
export function dateText(d: { month: number; day: number; year: number | null }, months: ReadonlyArray<string>): string {
  const base = `${months[d.month - 1]} ${d.day}`
  return d.year ? `${base}, ${d.year}` : base
}

// ── Preferences ─────────────────────────────────────────────────────────────

export type PreferencesInput = {
  ring_size: string
  partner_name: string
  partner_ring_size: string
  metals: ReadonlyArray<string>
  style_notes: string
  budget_min: string
  budget_max: string
  no_followups: boolean
}

export type CleanPreferences = {
  ring_size: string | null
  partner_name: string | null
  partner_ring_size: string | null
  metals: PreferenceMetal[]
  style_notes: string | null
  budget_min: number | null
  budget_max: number | null
  no_followups: boolean
}

export type PreferencesError = 'too_long' | 'bad_budget' | 'budget_order'

/** Dollars typed by a person ("1,200.50") → a number with at most 2 decimals. */
function money(text: string): number | null | 'bad' {
  const s = text.trim().replace(/,/g, '')
  if (s === '') return null
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return 'bad'
  return Math.round(Number(s) * 100) / 100
}

export function cleanPreferences(input: PreferencesInput): { ok: true; value: CleanPreferences } | { ok: false; error: PreferencesError } {
  const text = (s: string, max: number): string | null | 'long' => {
    const v = s.trim()
    if (v.length > max) return 'long'
    return v === '' ? null : v
  }
  const ring_size = text(input.ring_size, 20)
  const partner_name = text(input.partner_name, 120)
  const partner_ring_size = text(input.partner_ring_size, 20)
  const style_notes = text(input.style_notes, 1000)
  if (ring_size === 'long' || partner_name === 'long' || partner_ring_size === 'long' || style_notes === 'long') {
    return { ok: false, error: 'too_long' }
  }
  const budget_min = money(input.budget_min)
  const budget_max = money(input.budget_max)
  if (budget_min === 'bad' || budget_max === 'bad') return { ok: false, error: 'bad_budget' }
  if (budget_min !== null && budget_max !== null && budget_max < budget_min) return { ok: false, error: 'budget_order' }
  const metals = PREFERENCE_METALS.filter((m) => input.metals.includes(m))
  return {
    ok: true,
    value: { ring_size, partner_name, partner_ring_size, metals, style_notes, budget_min, budget_max, no_followups: input.no_followups === true },
  }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/clienteling/model.test.ts`
Expected: PASS, 5 describe blocks, all green. (`metals` comes back in `PREFERENCE_METALS` order — `['gold', 'rose_gold']` — which is what the test expects.)

- [ ] **Step 5: Commit**

```bash
npx eslint src/lib/clienteling
git add src/lib/clienteling/model.ts src/lib/clienteling/model.test.ts
git commit -m "Sales CRM: the pure rules (assignment, dates, preferences)"
```

---

### Task 3: Two permissions

**Files:**
- Modify: `src/lib/permissions/catalog.ts`
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts` (the `permissions` block)

- [ ] **Step 1: Add the group and the keys**

In `src/lib/permissions/catalog.ts`:

Change `export const CATALOG_VERSION = 17` to:

```ts
export const CATALOG_VERSION = 18
```

In `PERMISSION_GROUPS`, add `'clienteling'` after `'customers'`:

```ts
  'customers',
  'clienteling',
  'inventory',
```

In `PERMISSIONS`, directly BEFORE the line `'help.report_problem': { group: 'help', defaults: ALL, grant: 'any', since: 14 },` and its two comment lines, add:

```ts
  // ── Sales CRM (since 18; patches/0241, Eddy 2026-12-14). Only where the
  // store has it switched on (tenants.has_clienteling).
  'clienteling.use': { group: 'clienteling', defaults: MC, grant: 'any', since: 18 }, // the customer's Sales CRM tab; take / hand over your own customers
  'clienteling.manage': { group: 'clienteling', defaults: M, grant: 'any', since: 18 }, // change someone else's customer (later: the team's lists, settings)
```

- [ ] **Step 2: Add the labels**

In `src/lib/i18n/en.ts`, inside `permissions: { groups: { ... } }`, after `customers: 'Customers',` add:

```ts
      clienteling: 'Sales CRM',
```

and inside `permissions: { keys: { ... } }`, after the `'help.assistant': ...` line add:

```ts
      'clienteling.use': 'Use the Sales CRM (a customer\'s salesperson, dates, preferences)',
      'clienteling.manage': 'Manage the Sales CRM (change another person\'s customers)',
```

In `src/lib/i18n/es.ts`, the same two places:

```ts
      clienteling: 'CRM de ventas',
```

```ts
      'clienteling.use': 'Usar el CRM de ventas (vendedor del cliente, fechas, preferencias)',
      'clienteling.manage': 'Administrar el CRM de ventas (cambiar los clientes de otra persona)',
```

- [ ] **Step 3: Run the permission tests**

Run: `npx vitest run src/lib/permissions`
Expected: PASS. (These tests check that every key has a group, a label in both languages, and `since <= CATALOG_VERSION`; they fail if a label is missing.)

- [ ] **Step 4: Type check and commit**

```bash
npm run typecheck
git add src/lib/permissions/catalog.ts src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM: permissions clienteling.use and clienteling.manage (catalog 18)"
```

Expected: typecheck exits 0.

---

### Task 4: The switch in Admin

**Files:**
- Modify: `src/app/(admin)/admin/tenants/[id]/actions.ts` (`saveTenantModulesAction`)
- Modify: `src/app/(admin)/admin/tenants/[id]/content.tsx` (`ModulesCard`)
- Modify: `src/lib/i18n/en.ts`, `es.ts`

`saveTenantModulesAction` already saves one switch that is not a module with open business (`share_market_data`). `has_clienteling` rides the same way: it is never in the "turn-off blockers" list, because turning the CRM off never hides an obligation.

- [ ] **Step 1: The action**

In `src/app/(admin)/admin/tenants/[id]/actions.ts`, in `saveTenantModulesAction`:

Replace the parameter type

```ts
  input: Record<ModuleKey | 'share_market_data', boolean>,
```

with

```ts
  input: Record<ModuleKey | 'share_market_data' | 'has_clienteling', boolean>,
```

Replace the zod object

```ts
    .object({ has_pawn: z.boolean(), has_repair: z.boolean(), has_retail: z.boolean(), has_firearms: z.boolean(), share_market_data: z.boolean() })
```

with

```ts
    .object({
      has_pawn: z.boolean(),
      has_repair: z.boolean(),
      has_retail: z.boolean(),
      has_firearms: z.boolean(),
      share_market_data: z.boolean(),
      has_clienteling: z.boolean(),
    })
```

Replace

```ts
    .select('has_pawn, has_repair, has_retail, has_firearms, share_market_data')
```

with

```ts
    .select('has_pawn, has_repair, has_retail, has_firearms, share_market_data, has_clienteling')
```

Nothing else changes: the `update({ ...v, ... })` already writes every parsed field, and the audit row already records before and after.

- [ ] **Step 2: The checkbox**

In `src/app/(admin)/admin/tenants/[id]/content.tsx`, in `ModulesCard`, add the field to the state:

```ts
    share_market_data: detail.tenant.share_market_data,
    has_clienteling: detail.tenant.has_clienteling,
```

and, directly AFTER the closing `</label>` of the `share_market_data` checkbox (the one that renders `{m.shareHint}`), add:

```tsx
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.has_clienteling}
              onChange={(e) => setVals({ ...vals, has_clienteling: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.has_clienteling}
              <span className="block text-xs text-muted">{m.clientelingHint}</span>
            </span>
          </label>
```

- [ ] **Step 3: The labels**

In `src/lib/i18n/en.ts`, find `shareHint: 'Its pawns, sales and buys are pooled without the store’s name (Admin → Market data).',` and add after it:

```ts
          has_clienteling: 'Sales CRM',
          clientelingHint: 'Each customer gets a salesperson, with dates, preferences and notes on the customer page. Off = the store never sees it; nothing is deleted.',
```

In `src/lib/i18n/es.ts`, find the Spanish `shareHint:` line in the same block and add after it:

```ts
          has_clienteling: 'CRM de ventas',
          clientelingHint: 'Cada cliente tiene un vendedor, con fechas, preferencias y notas en la página del cliente. Apagado = la tienda nunca lo ve; no se borra nada.',
```

- [ ] **Step 4: Type check, lint, commit**

```bash
npm run typecheck
npx eslint "src/app/(admin)/admin/tenants/[id]"
git add "src/app/(admin)/admin/tenants/[id]/actions.ts" "src/app/(admin)/admin/tenants/[id]/content.tsx" src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM: the store switch on Admin > Tenants > Modules"
git push origin HEAD HEAD:main
```

Expected: typecheck 0, eslint 0. The switch is now visible to the superadmin and off for every store.

---

### Task 5: Staff notes on a customer

**Files:**
- Modify: `src/lib/notes/server.ts`
- Modify: `src/components/notes/RecordNotes.tsx`

- [ ] **Step 1: The kind**

In `src/lib/notes/server.ts`, replace

```ts
export type RecordKind = 'layaway' | 'loan' | 'sale' | 'repair'
export const RECORD_KINDS: ReadonlyArray<RecordKind> = ['layaway', 'loan', 'sale', 'repair']

const TABLE: Record<RecordKind, 'layaways' | 'loans' | 'sales' | 'repair_tickets'> = {
  layaway: 'layaways',
  loan: 'loans',
  sale: 'sales',
  repair: 'repair_tickets',
}
```

with

```ts
export type RecordKind = 'layaway' | 'loan' | 'sale' | 'repair' | 'customer'
export const RECORD_KINDS: ReadonlyArray<RecordKind> = ['layaway', 'loan', 'sale', 'repair', 'customer']

const TABLE: Record<RecordKind, 'layaways' | 'loans' | 'sales' | 'repair_tickets' | 'customers'> = {
  layaway: 'layaways',
  loan: 'loans',
  sale: 'sales',
  repair: 'repair_tickets',
  customer: 'customers',
}
```

In `recordPath`, add the customer's page to the map:

```ts
    repair: `/repair/${recordId}`,
    customer: `/customers/${recordId}`,
```

- [ ] **Step 2: Notes of merged records**

A note never changes (rule 58), so a merged customer's notes stay on the old record. The kept customer's tab reads them too. In `src/lib/notes/server.ts`, change `loadRecordNotes`' signature and its record filter:

```ts
export async function loadRecordNotes(
  tenantId: string,
  kind: RecordKind,
  recordId: string,
  /** Other records whose notes belong on this page too (customers merged into this one). */
  alsoRecordIds: ReadonlyArray<string> = [],
): Promise<RecordNote[]> {
```

and replace the line `.eq('record_id', recordId)` in that function with:

```ts
    .in('record_id', [recordId, ...alsoRecordIds])
```

In `src/components/notes/RecordNotes.tsx`, add the optional prop and pass it on:

```tsx
export async function RecordNotes({
  tenantId,
  kind,
  recordId,
  userId,
  can,
  alsoRecordIds,
}: {
  tenantId: string
  kind: RecordKind
  recordId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  /** Customers merged into this one: their notes show here too. */
  alsoRecordIds?: ReadonlyArray<string>
}) {
  const notes = await loadRecordNotes(tenantId, kind, recordId, alsoRecordIds)
```

(The rest of the component is unchanged.)

- [ ] **Step 3: Type check and commit**

`src/app/(staff)/record-notes-actions.ts` needs no change: `moduleOn` returns true for any kind other than `loan` / `repair`, and `recordInShop` now finds a customer through `TABLE`.

```bash
npm run typecheck
npx vitest run src/lib/notes 2>/dev/null; npx eslint src/lib/notes src/components/notes
git add src/lib/notes/server.ts src/components/notes/RecordNotes.tsx
git commit -m "Staff notes: a customer is a record kind (0241)"
```

Expected: typecheck 0. If typecheck reports a `Record<RecordKind, …>` somewhere else that now misses `customer`, add the `customer` entry there with the customer's own wording and include that file in the commit.

---

### Task 6: Reading and writing the tab's data

**Files:**
- Create: `src/lib/clienteling/server.ts`
- Create: `src/lib/clienteling/assign-server.ts`

- [ ] **Step 1: The reads and the preferences write**

Create `src/lib/clienteling/server.ts`:

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { CleanPreferences, DateKind, SalespersonHow } from './model'

/**
 * The Sales CRM's server side (patches/0241). Its tables have RLS on and NO
 * policy: every function here uses the service role and is called ONLY after
 * the caller checked 'clienteling.use' (requirePermission / ctx.can) and that
 * the store has the CRM on.
 */

/** tenants.has_clienteling. A failed read counts as OFF. */
export async function clientelingOn(tenantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('has_clienteling')
    .eq('id', tenantId)
    .maybeSingle()
  if (error) {
    console.error('[clienteling] switch not read', error.message)
    return false
  }
  return data?.has_clienteling === true
}

export type StaffOption = { id: string; name: string }

async function namesOf(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  const { data } = await createAdminClient().from('profiles').select('id, full_name, username, email').in('id', [...ids])
  for (const p of data ?? []) out.set(p.id, p.full_name || p.username || p.email || '—')
  return out
}

/** The people a customer can be handed to: this store's active staff. */
export async function loadStaffOptions(tenantId: string): Promise<StaffOption[]> {
  const { data, error } = await createAdminClient()
    .from('user_tenants')
    .select('user_id, role, quick_intake_only')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
  if (error) throw new Error(`clienteling staff: not read (${error.message})`)
  const ids = (data ?? [])
    .filter((m) => m.user_id && m.role !== 'client' && !m.quick_intake_only)
    .map((m) => m.user_id as string)
  const names = await namesOf(ids)
  return ids
    .map((id) => ({ id, name: names.get(id) ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type CrmDate = { id: string; kind: DateKind; label: string | null; month: number; day: number; year: number | null }
export type CrmEvent = { id: string; how: SalespersonHow; from: string | null; to: string | null; by: string | null; reason: string | null; created_at: string }

export type CustomerCrm = {
  salesperson: { id: string; name: string; since: string | null } | null
  preferences: CleanPreferences
  dates: CrmDate[]
  history: CrmEvent[]
  /** Customers merged into this one (their notes show on this page too). */
  mergedIds: string[]
}

const NO_PREFERENCES: CleanPreferences = {
  ring_size: null,
  partner_name: null,
  partner_ring_size: null,
  metals: [],
  style_notes: null,
  budget_min: null,
  budget_max: null,
  no_followups: false,
}

/** Everything the customer's Sales CRM tab shows. Throws when a read fails. */
export async function loadCustomerCrm(tenantId: string, customerId: string): Promise<CustomerCrm> {
  const admin = createAdminClient()
  const [cust, prefs, dates, events, merged] = await Promise.all([
    admin.from('customers').select('salesperson_id, salesperson_assigned_at').eq('id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('customer_preferences').select('ring_size, partner_name, partner_ring_size, metals, style_notes, budget_min, budget_max, no_followups').eq('customer_id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('customer_dates').select('id, kind, label, month, day, year').eq('tenant_id', tenantId).eq('customer_id', customerId).is('deleted_at', null).order('month').order('day'),
    admin.from('customer_salesperson_events').select('id, how, from_user, to_user, by_user, reason, created_at').eq('tenant_id', tenantId).eq('customer_id', customerId).order('created_at', { ascending: false }).limit(20),
    admin.from('customers').select('id').eq('tenant_id', tenantId).eq('merged_into_id', customerId),
  ])
  for (const r of [cust, prefs, dates, events, merged]) {
    if (r.error) throw new Error(`clienteling customer: not read (${r.error.message})`)
  }

  const people = new Set<string>()
  if (cust.data?.salesperson_id) people.add(cust.data.salesperson_id)
  for (const e of events.data ?? []) for (const id of [e.from_user, e.to_user, e.by_user]) if (id) people.add(id)
  const names = await namesOf([...people])
  const name = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const p = prefs.data
  return {
    salesperson: cust.data?.salesperson_id
      ? { id: cust.data.salesperson_id, name: name(cust.data.salesperson_id) ?? '—', since: cust.data.salesperson_assigned_at }
      : null,
    preferences: p
      ? {
          ring_size: p.ring_size,
          partner_name: p.partner_name,
          partner_ring_size: p.partner_ring_size,
          metals: (p.metals ?? []) as CleanPreferences['metals'],
          style_notes: p.style_notes,
          budget_min: p.budget_min == null ? null : Number(p.budget_min),
          budget_max: p.budget_max == null ? null : Number(p.budget_max),
          no_followups: p.no_followups,
        }
      : NO_PREFERENCES,
    dates: (dates.data ?? []).map((d) => ({ id: d.id, kind: d.kind as DateKind, label: d.label, month: d.month, day: d.day, year: d.year })),
    history: (events.data ?? []).map((e) => ({
      id: e.id,
      how: e.how as SalespersonHow,
      from: name(e.from_user),
      to: name(e.to_user),
      by: name(e.by_user),
      reason: e.reason,
      created_at: e.created_at,
    })),
    mergedIds: (merged.data ?? []).map((m) => m.id),
  }
}

/** One row per customer: insert or replace. The caller checked the customer is in the store. */
export async function saveCustomerPreferences(args: {
  tenantId: string
  customerId: string
  userId: string
  value: CleanPreferences
}): Promise<{ ok: true } | { ok: false }> {
  const { error } = await createAdminClient()
    .from('customer_preferences')
    .upsert(
      {
        customer_id: args.customerId,
        tenant_id: args.tenantId,
        ...args.value,
        updated_by: args.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'customer_id' },
    )
  if (error) {
    console.error('[clienteling] preferences not saved', error.message)
    return { ok: false }
  }
  return { ok: true }
}
```

- [ ] **Step 2: The one helper the counter calls**

Create `src/lib/clienteling/assign-server.ts`:

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasPermission } from '@/lib/supabase/guards'
import { autoAssignVerdict, type AutoHow } from './model'

/**
 * A customer with no salesperson gets the clerk who just rang their sale,
 * layaway or custom quote (Eddy, 2026-12-14). Called AFTER the record is
 * written, by the three places that write one. It NEVER throws and never
 * fails the sale: the record is already on file.
 *
 * `userId` is the person signed in (hasPermission asks about them); a phone
 * locked to quick intake holds no CRM permission, so it never gets a customer.
 */
export async function autoAssignSalesperson(args: {
  tenantId: string
  customerId: string | null | undefined
  userId: string
  how: AutoHow
}): Promise<void> {
  try {
    if (!args.customerId) return
    const admin = createAdminClient()
    const [tenant, customer] = await Promise.all([
      admin.from('tenants').select('has_clienteling').eq('id', args.tenantId).maybeSingle(),
      admin.from('customers').select('salesperson_id').eq('id', args.customerId).eq('tenant_id', args.tenantId).maybeSingle(),
    ])
    if (tenant.error || customer.error || !customer.data) return
    const moduleOn = tenant.data?.has_clienteling === true
    const verdict = autoAssignVerdict({
      moduleOn,
      customerId: args.customerId,
      hasSalesperson: customer.data.salesperson_id !== null,
      imported: false, // the counter never rings an imported record
      canUse: moduleOn ? await hasPermission(args.tenantId, 'clienteling.use') : false,
    })
    if (!verdict.assign) return

    // p_only_if_unassigned: if another clerk got there first, nothing changes.
    const { error } = await admin.rpc('customer_salesperson_set', {
      p_tenant: args.tenantId,
      p_customer: args.customerId,
      p_to: args.userId,
      p_how: args.how,
      p_by: args.userId,
      p_reason: null as unknown as string,
      p_only_if_unassigned: true,
    })
    if (error) console.error('[clienteling] auto-assign', error.message)
  } catch (e) {
    console.error('[clienteling] auto-assign', e instanceof Error ? e.message : e)
  }
}
```

- [ ] **Step 3: Type check, lint, commit**

```bash
npm run typecheck
npx eslint src/lib/clienteling
git add src/lib/clienteling/server.ts src/lib/clienteling/assign-server.ts
git commit -m "Sales CRM: server reads, preferences save, automatic assignment helper"
```

Expected: typecheck 0. If the generated type of `metals` or `kind` disagrees with a cast above, keep the cast and fix only the type named in the error.

---

### Task 7: The server actions

**Files:**
- Create: `src/app/(staff)/customers/[id]/clienteling-actions.ts`

- [ ] **Step 1: Write the actions**

Create `src/app/(staff)/customers/[id]/clienteling-actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { clientelingOn, saveCustomerPreferences } from '@/lib/clienteling/server'
import {
  cleanDate,
  cleanPreferences,
  mayChangeSalesperson,
  salespersonHow,
  type DateError,
  type PreferencesError,
  type PreferencesInput,
} from '@/lib/clienteling/model'

/**
 * The Sales CRM tab of the customer page (patches/0241). Every action:
 * 'clienteling.use' first, then the store's switch, then the customer is in
 * this store, then the write (service role: the tables have no policy).
 */

export type CrmError = 'off' | 'not_found' | 'not_allowed' | 'not_staff' | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: CrmError | E }

async function scope(customerId: string) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions } = await requirePermission(tenantId, 'clienteling.use')
  if (!z.uuid().safeParse(customerId).success) return { ok: false as const, error: 'not_found' as const }
  if (!(await clientelingOn(tenantId))) return { ok: false as const, error: 'off' as const }
  const admin = createAdminClient()
  const { data: customer, error } = await admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', customerId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!customer) return { ok: false as const, error: 'not_found' as const }
  return { ok: true as const, tenantId, userId, admin, customer, canManage: permissions.has('clienteling.manage') }
}

/**
 * Change who the customer belongs to. `toUserId` null = nobody.
 * Taking an unassigned customer or giving away your own: 'clienteling.use'.
 * Changing someone else's: 'clienteling.manage'.
 */
export async function setSalespersonAction(input: {
  customerId: string
  toUserId: string | null
  reason?: string
}): Promise<Result> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !z.uuid().safeParse(to).success) return { ok: false, error: 'not_staff' }
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  const current = s.customer.salesperson_id
  if (!mayChangeSalesperson({ current, userId: s.userId, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  // Giving a customer nobody has to SOMEONE ELSE is a manager's call too.
  if (current === null && to !== null && to !== s.userId && !s.canManage) {
    return { ok: false, error: 'not_allowed' }
  }

  const { error } = await s.admin.rpc('customer_salesperson_set', {
    p_tenant: s.tenantId,
    p_customer: s.customer.id,
    p_to: to as unknown as string,
    p_how: salespersonHow({ current, to, userId: s.userId }),
    p_by: s.userId,
    p_reason: (reason || null) as unknown as string,
    p_only_if_unassigned: false,
  })
  if (error) {
    if (error.message.includes('salesperson_not_staff')) return { ok: false, error: 'not_staff' }
    if (error.message.includes('customer_not_found')) return { ok: false, error: 'not_found' }
    if (error.message.includes('clienteling_off')) return { ok: false, error: 'off' }
    console.error('[clienteling] set salesperson', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customers',
    recordId: s.customer.id,
    changes: { salesperson_from: current, salesperson_to: to, reason: reason || null },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function savePreferencesAction(input: {
  customerId: string
  values: PreferencesInput
}): Promise<Result<PreferencesError>> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const clean = cleanPreferences(input.values)
  if (!clean.ok) return clean
  const saved = await saveCustomerPreferences({ tenantId: s.tenantId, customerId: s.customer.id, userId: s.userId, value: clean.value })
  if (!saved.ok) return { ok: false, error: 'failed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_preferences',
    recordId: s.customer.id,
    changes: { ...clean.value },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function addDateAction(input: {
  customerId: string
  kind: string
  label: string
  month: string
  day: string
  year: string
}): Promise<Result<DateError>> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const clean = cleanDate(input)
  if (!clean.ok) return clean
  const { data, error } = await s.admin
    .from('customer_dates')
    .insert({ tenant_id: s.tenantId, customer_id: s.customer.id, ...clean.value, created_by: s.userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] add date', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_dates',
    recordId: data.id,
    changes: { customer_id: s.customer.id, ...clean.value },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function removeDateAction(input: { customerId: string; dateId: string }): Promise<Result> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  if (!z.uuid().safeParse(input.dateId).success) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('customer_dates')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', input.dateId)
    .eq('tenant_id', s.tenantId)
    .eq('customer_id', s.customer.id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] remove date', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'customer_dates',
    recordId: input.dateId,
    changes: { customer_id: s.customer.id },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}
```

- [ ] **Step 2: Type check, lint, commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/customers/[id]/clienteling-actions.ts"
git add "src/app/(staff)/customers/[id]/clienteling-actions.ts"
git commit -m "Sales CRM: actions for the customer tab (salesperson, preferences, dates)"
```

Expected: typecheck 0.

---

### Task 8: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts`

- [ ] **Step 1: English**

In `src/lib/i18n/en.ts`, add a new top-level block directly BEFORE the line `  permissions: {`:

```ts
  clienteling: {
    tab: 'Sales CRM',
    salesperson: {
      title: 'Salesperson',
      none: 'No salesperson yet',
      noneHelp: 'The person who rings this customer\'s next sale, layaway or custom quote becomes their salesperson.',
      since: 'since {date}',
      take: 'Make this my customer',
      handOver: 'Hand over',
      release: 'Remove salesperson',
      to: 'Hand over to',
      pick: 'Choose a person…',
      reason: 'Why (optional)',
      save: 'Save',
      cancel: 'Cancel',
      saving: 'Saving…',
      history: 'History',
      nobody: 'nobody',
      historyLine: '{date} — {from} → {to}',
      by: 'by {name}',
      how: {
        auto_sale: 'rang a sale',
        auto_layaway: 'opened a layaway',
        auto_quote: 'wrote a custom quote',
        claimed: 'took the customer',
        handed_over: 'handed over',
        manager: 'changed by a manager',
        bulk: 'reassigned with others',
        merge: 'came from a merged record',
      },
    },
    dates: {
      title: 'Important dates',
      birthday: 'Birthday',
      birthdayHelp: 'The birthday is changed on the Personal tab.',
      empty: 'No other dates yet.',
      kind: 'Date',
      kinds: {
        anniversary: 'Anniversary',
        partner_birthday: 'Partner\'s birthday',
        other: 'Other',
      },
      label: 'What is it',
      labelPlaceholder: 'Graduation, first date…',
      month: 'Month',
      day: 'Day',
      year: 'Year (optional)',
      add: 'Add date',
      remove: 'Remove',
    },
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    preferences: {
      title: 'What they like',
      ringSize: 'Ring size',
      partnerName: 'Partner\'s name',
      partnerRingSize: 'Partner\'s ring size',
      metals: 'Metals',
      metal: {
        gold: 'Yellow gold',
        white_gold: 'White gold',
        rose_gold: 'Rose gold',
        silver: 'Silver',
        platinum: 'Platinum',
        palladium: 'Palladium',
        mixed: 'Two-tone',
      },
      styleNotes: 'Style notes',
      styleNotesPlaceholder: 'Stones, shapes, brands, what they do not like…',
      budgetMin: 'Budget from',
      budgetMax: 'Budget to',
      noFollowups: 'Do not contact for sales',
      noFollowupsHelp: 'No follow-ups are made for this customer and the Sales CRM sends them nothing.',
      save: 'Save preferences',
      saved: 'Saved.',
    },
    notes: 'Notes',
    errors: {
      off: 'The Sales CRM is turned off for this store.',
      not_found: 'That record was not found. Reload the page.',
      not_allowed: 'This customer belongs to another salesperson. A manager can change it.',
      not_staff: 'That person does not work at this store.',
      failed: 'It could not be saved. Try again.',
      bad_kind: 'Choose what kind of date it is.',
      bad_date: 'That is not a real date. Check the month, the day and the year.',
      label_required: 'Say what the date is.',
      label_too_long: 'That name is too long (60 characters at most).',
      too_long: 'One of the fields is too long.',
      bad_budget: 'A budget is an amount in dollars, like 1500 or 1,500.00.',
      budget_order: 'The highest budget cannot be below the lowest.',
    },
  },
```

- [ ] **Step 2: Spanish**

In `src/lib/i18n/es.ts`, add the same block directly BEFORE its `  permissions: {` line:

```ts
  clienteling: {
    tab: 'CRM de ventas',
    salesperson: {
      title: 'Vendedor',
      none: 'Todavía sin vendedor',
      noneHelp: 'Quien registre la próxima venta, apartado o cotización de este cliente pasa a ser su vendedor.',
      since: 'desde {date}',
      take: 'Hacerlo mi cliente',
      handOver: 'Traspasar',
      release: 'Quitar vendedor',
      to: 'Traspasar a',
      pick: 'Escoja una persona…',
      reason: 'Motivo (opcional)',
      save: 'Guardar',
      cancel: 'Cancelar',
      saving: 'Guardando…',
      history: 'Historial',
      nobody: 'nadie',
      historyLine: '{date} — {from} → {to}',
      by: 'por {name}',
      how: {
        auto_sale: 'registró una venta',
        auto_layaway: 'abrió un apartado',
        auto_quote: 'hizo una cotización',
        claimed: 'tomó el cliente',
        handed_over: 'traspasó',
        manager: 'cambiado por un gerente',
        bulk: 'reasignado junto con otros',
        merge: 'vino de un registro combinado',
      },
    },
    dates: {
      title: 'Fechas importantes',
      birthday: 'Cumpleaños',
      birthdayHelp: 'El cumpleaños se cambia en la pestaña Personal.',
      empty: 'Todavía no hay otras fechas.',
      kind: 'Fecha',
      kinds: {
        anniversary: 'Aniversario',
        partner_birthday: 'Cumpleaños de la pareja',
        other: 'Otra',
      },
      label: 'Qué es',
      labelPlaceholder: 'Graduación, primera cita…',
      month: 'Mes',
      day: 'Día',
      year: 'Año (opcional)',
      add: 'Agregar fecha',
      remove: 'Quitar',
    },
    months: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    preferences: {
      title: 'Lo que le gusta',
      ringSize: 'Talla de anillo',
      partnerName: 'Nombre de la pareja',
      partnerRingSize: 'Talla de anillo de la pareja',
      metals: 'Metales',
      metal: {
        gold: 'Oro amarillo',
        white_gold: 'Oro blanco',
        rose_gold: 'Oro rosado',
        silver: 'Plata',
        platinum: 'Platino',
        palladium: 'Paladio',
        mixed: 'Dos tonos',
      },
      styleNotes: 'Notas de estilo',
      styleNotesPlaceholder: 'Piedras, formas, marcas, lo que no le gusta…',
      budgetMin: 'Presupuesto desde',
      budgetMax: 'Presupuesto hasta',
      noFollowups: 'No contactar para ventas',
      noFollowupsHelp: 'No se crean seguimientos para este cliente y el CRM de ventas no le envía nada.',
      save: 'Guardar preferencias',
      saved: 'Guardado.',
    },
    notes: 'Notas',
    errors: {
      off: 'El CRM de ventas está apagado para esta tienda.',
      not_found: 'No se encontró ese registro. Recargue la página.',
      not_allowed: 'Este cliente es de otro vendedor. Un gerente puede cambiarlo.',
      not_staff: 'Esa persona no trabaja en esta tienda.',
      failed: 'No se pudo guardar. Intente de nuevo.',
      bad_kind: 'Escoja qué tipo de fecha es.',
      bad_date: 'Esa no es una fecha real. Revise el mes, el día y el año.',
      label_required: 'Diga qué fecha es.',
      label_too_long: 'Ese nombre es muy largo (60 caracteres como máximo).',
      too_long: 'Uno de los campos es muy largo.',
      bad_budget: 'Un presupuesto es una cantidad en dólares, como 1500 o 1,500.00.',
      budget_order: 'El presupuesto más alto no puede ser menor que el más bajo.',
    },
  },
```

- [ ] **Step 3: Type check and commit**

```bash
npm run typecheck
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM: the words of the customer tab, EN + ES"
```

Expected: typecheck 0 (`es.ts` is typed against `en.ts`: a missing or extra key fails here).

---

### Task 9: The tab

**Files:**
- Create: `src/components/clienteling/CustomerCrmPanel.tsx`
- Create: `src/components/clienteling/CustomerCrmTab.tsx`
- Modify: `src/app/(staff)/customers/[id]/page.tsx`
- Modify: `src/app/(staff)/customers/[id]/content.tsx`

- [ ] **Step 1: The client panel**

Create `src/components/clienteling/CustomerCrmPanel.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarBlank, Handshake, Trash, UserSwitch } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  DATE_KINDS,
  PREFERENCE_METALS,
  dateText,
  mayChangeSalesperson,
  type PreferencesInput,
} from '@/lib/clienteling/model'
import type { CustomerCrm, StaffOption } from '@/lib/clienteling/server'
import {
  addDateAction,
  removeDateAction,
  savePreferencesAction,
  setSalespersonAction,
} from '@/app/(staff)/customers/[id]/clienteling-actions'

const card = 'rounded-xl border border-border bg-card p-5'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

function shortDate(iso: string | null, timeZone: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
}

export function CustomerCrmPanel({
  customerId,
  userId,
  canManage,
  crm,
  staff,
  birthday,
  timeZone,
  notes,
}: {
  customerId: string
  userId: string
  /** 'clienteling.manage': may change someone else's customer. */
  canManage: boolean
  crm: CustomerCrm
  staff: StaffOption[]
  /** customers.date_of_birth (YYYY-MM-DD) or null. Shown, not edited here. */
  birthday: string | null
  /** The shop's timezone, for the dates in the history. */
  timeZone: string
  /** The staff notes section, rendered on the server. */
  notes: React.ReactNode
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const done = (r: { ok: true } | { ok: false; error: string }, after?: () => void) => {
    if (r.ok) {
      setError(null)
      after?.()
      router.refresh()
    } else {
      setError(errors[r.error] ?? errors.failed)
    }
  }

  // ── Salesperson ──────────────────────────────────────────────────────────
  const current = crm.salesperson?.id ?? null
  const mayChange = mayChangeSalesperson({ current, userId, canManage })
  const [handing, setHanding] = useState(false)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  // With only 'use', a customer may be given to someone else only when it is mine.
  const mayGiveAway = canManage || current === userId
  const setSalesperson = (toUserId: string | null) =>
    start(async () => {
      done(await setSalespersonAction({ customerId, toUserId, reason }), () => {
        setHanding(false)
        setTo('')
        setReason('')
      })
    })

  // ── Dates ────────────────────────────────────────────────────────────────
  const [d, setD] = useState({ kind: 'anniversary', label: '', month: '1', day: '', year: '' })
  const addDate = () =>
    start(async () => {
      done(await addDateAction({ customerId, ...d }), () => setD({ kind: 'anniversary', label: '', month: '1', day: '', year: '' }))
    })
  const birthdayParts = birthday ? birthday.split('-').map(Number) : null

  // ── Preferences ──────────────────────────────────────────────────────────
  const p0 = crm.preferences
  const [p, setP] = useState<PreferencesInput>({
    ring_size: p0.ring_size ?? '',
    partner_name: p0.partner_name ?? '',
    partner_ring_size: p0.partner_ring_size ?? '',
    metals: p0.metals,
    style_notes: p0.style_notes ?? '',
    budget_min: p0.budget_min == null ? '' : String(p0.budget_min),
    budget_max: p0.budget_max == null ? '' : String(p0.budget_max),
    no_followups: p0.no_followups,
  })
  const [saved, setSaved] = useState(false)
  const savePrefs = () =>
    start(async () => {
      setSaved(false)
      done(await savePreferencesAction({ customerId, values: p }), () => setSaved(true))
    })
  const toggleMetal = (m: string) =>
    setP({ ...p, metals: p.metals.includes(m) ? p.metals.filter((x) => x !== m) : [...p.metals, m] })

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {/* Salesperson */}
      <section className={card}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <Handshake size={16} weight="bold" />
          {c.salesperson.title}
        </h3>
        {crm.salesperson ? (
          <p className="text-sm text-foreground">
            <span className="font-semibold">{crm.salesperson.name}</span>{' '}
            <span className="text-muted">{c.salesperson.since.replace('{date}', shortDate(crm.salesperson.since, timeZone))}</span>
          </p>
        ) : (
          <>
            <p className="text-sm font-semibold text-foreground">{c.salesperson.none}</p>
            <p className="text-xs text-muted">{c.salesperson.noneHelp}</p>
          </>
        )}

        {mayChange ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {current !== userId ? (
              <button type="button" className={primary} disabled={pending} onClick={() => setSalesperson(userId)}>
                {c.salesperson.take}
              </button>
            ) : null}
            {mayGiveAway ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => setHanding(!handing)}>
                <span className="inline-flex items-center gap-1.5">
                  <UserSwitch size={14} weight="bold" />
                  {c.salesperson.handOver}
                </span>
              </button>
            ) : null}
            {current !== null ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => setSalesperson(null)}>
                {c.salesperson.release}
              </button>
            ) : null}
          </div>
        ) : null}

        {handing ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-text-secondary">
              {c.salesperson.to}
              <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{c.salesperson.pick}</option>
                {staff
                  .filter((s) => s.id !== current)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-text-secondary">
              {c.salesperson.reason}
              <input className={`${input} mt-1`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button type="button" className={primary} disabled={pending || to === ''} onClick={() => setSalesperson(to)}>
                {pending ? c.salesperson.saving : c.salesperson.save}
              </button>
              <button type="button" className={secondary} disabled={pending} onClick={() => setHanding(false)}>
                {c.salesperson.cancel}
              </button>
            </div>
          </div>
        ) : null}

        {crm.history.length > 0 ? (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{c.salesperson.history}</summary>
            <ul className="mt-2 space-y-1 text-xs text-text-secondary">
              {crm.history.map((e) => (
                <li key={e.id}>
                  {c.salesperson.historyLine
                    .replace('{date}', shortDate(e.created_at, timeZone))
                    .replace('{from}', e.from ?? c.salesperson.nobody)
                    .replace('{to}', e.to ?? c.salesperson.nobody)}
                  {' · '}
                  {c.salesperson.how[e.how]}
                  {e.by ? ` · ${c.salesperson.by.replace('{name}', e.by)}` : ''}
                  {e.reason ? ` · ${e.reason}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {/* Important dates */}
      <section className={card}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <CalendarBlank size={16} weight="bold" />
          {c.dates.title}
        </h3>
        <ul className="space-y-1.5 text-sm">
          {birthdayParts ? (
            <li className="flex items-center justify-between gap-2">
              <span>
                <span className="font-semibold text-foreground">{c.dates.birthday}</span>{' '}
                <span className="font-mono text-xs text-text-secondary">
                  {dateText({ month: birthdayParts[1], day: birthdayParts[2], year: birthdayParts[0] }, c.months)}
                </span>
              </span>
              <span className="text-xs text-muted">{c.dates.birthdayHelp}</span>
            </li>
          ) : null}
          {crm.dates.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2">
              <span>
                <span className="font-semibold text-foreground">{x.label ?? c.dates.kinds[x.kind]}</span>{' '}
                <span className="font-mono text-xs text-text-secondary">{dateText(x, c.months)}</span>
              </span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-danger hover:underline disabled:opacity-50"
                disabled={pending}
                onClick={() => start(async () => done(await removeDateAction({ customerId, dateId: x.id })))}
              >
                <Trash size={12} weight="bold" />
                {c.dates.remove}
              </button>
            </li>
          ))}
          {crm.dates.length === 0 ? <li className="text-xs text-muted">{c.dates.empty}</li> : null}
        </ul>

        <div className="mt-4 grid gap-2 sm:grid-cols-5">
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.kind}
            <select className={`${input} mt-1`} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value })}>
              {DATE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {c.dates.kinds[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.label}
            <input
              className={`${input} mt-1`}
              value={d.label}
              maxLength={60}
              placeholder={c.dates.labelPlaceholder}
              onChange={(e) => setD({ ...d, label: e.target.value })}
            />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.month}
            <select className={`${input} mt-1`} value={d.month} onChange={(e) => setD({ ...d, month: e.target.value })}>
              {c.months.map((m, i) => (
                <option key={m} value={String(i + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.day}
            <input className={`${input} mt-1 font-mono`} inputMode="numeric" value={d.day} maxLength={2} onChange={(e) => setD({ ...d, day: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.year}
            <input className={`${input} mt-1 font-mono`} inputMode="numeric" value={d.year} maxLength={4} onChange={(e) => setD({ ...d, year: e.target.value })} />
          </label>
        </div>
        <button type="button" className={`${secondary} mt-3`} disabled={pending || d.day === ''} onClick={addDate}>
          {c.dates.add}
        </button>
      </section>

      {/* Preferences */}
      <section className={card}>
        <h3 className="mb-3 text-sm font-semibold text-navy">{c.preferences.title}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.ringSize}
            <input className={`${input} mt-1`} value={p.ring_size} maxLength={20} onChange={(e) => setP({ ...p, ring_size: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.partnerName}
            <input className={`${input} mt-1`} value={p.partner_name} maxLength={120} onChange={(e) => setP({ ...p, partner_name: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.partnerRingSize}
            <input className={`${input} mt-1`} value={p.partner_ring_size} maxLength={20} onChange={(e) => setP({ ...p, partner_ring_size: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.budgetMin}
            <input className={`${input} mt-1 font-mono`} inputMode="decimal" value={p.budget_min} onChange={(e) => setP({ ...p, budget_min: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.budgetMax}
            <input className={`${input} mt-1 font-mono`} inputMode="decimal" value={p.budget_max} onChange={(e) => setP({ ...p, budget_max: e.target.value })} />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-xs font-semibold text-text-secondary">{c.preferences.metals}</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
            {PREFERENCE_METALS.map((m) => (
              <label key={m} className="inline-flex items-center gap-1.5 text-sm text-foreground">
                <input type="checkbox" className="h-4 w-4" checked={p.metals.includes(m)} onChange={() => toggleMetal(m)} />
                {c.preferences.metal[m]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 block text-xs font-semibold text-text-secondary">
          {c.preferences.styleNotes}
          <textarea
            className={`${input} mt-1`}
            rows={3}
            maxLength={1000}
            value={p.style_notes}
            placeholder={c.preferences.styleNotesPlaceholder}
            onChange={(e) => setP({ ...p, style_notes: e.target.value })}
          />
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={p.no_followups} onChange={(e) => setP({ ...p, no_followups: e.target.checked })} />
          <span>
            {c.preferences.noFollowups}
            <span className="block text-xs text-muted">{c.preferences.noFollowupsHelp}</span>
          </span>
        </label>
        <div className="mt-4 flex items-center gap-3">
          <button type="button" className={primary} disabled={pending} onClick={savePrefs}>
            {pending ? c.salesperson.saving : c.preferences.save}
          </button>
          {saved ? <span className="text-sm text-success">{c.preferences.saved}</span> : null}
        </div>
      </section>

      {/* Notes (record_notes, kind 'customer') */}
      {notes}
    </div>
  )
}
```

- [ ] **Step 2: The server wrapper**

Create `src/components/clienteling/CustomerCrmTab.tsx`:

```tsx
import { loadCustomerCrm, loadStaffOptions } from '@/lib/clienteling/server'
import { RecordNotes } from '@/components/notes/RecordNotes'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { CustomerCrmPanel } from './CustomerCrmPanel'

/**
 * The customer page's Sales CRM tab (patches/0241). The page already checked
 * the store has the CRM on and the viewer holds 'clienteling.use'; this loads
 * the tab's data with the service role (its tables have no policy).
 */
export async function CustomerCrmTab({
  tenantId,
  customerId,
  userId,
  can,
  birthday,
  timeZone,
}: {
  tenantId: string
  customerId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  birthday: string | null
  timeZone: string
}) {
  const [crm, staff] = await Promise.all([loadCustomerCrm(tenantId, customerId), loadStaffOptions(tenantId)])
  return (
    <CustomerCrmPanel
      customerId={customerId}
      userId={userId}
      canManage={can('clienteling.manage')}
      crm={crm}
      staff={staff}
      birthday={birthday}
      timeZone={timeZone}
      notes={
        <RecordNotes
          tenantId={tenantId}
          kind="customer"
          recordId={customerId}
          userId={userId}
          can={can}
          alsoRecordIds={crm.mergedIds}
        />
      }
    />
  )
}
```

- [ ] **Step 3: Mount it on the page**

In `src/app/(staff)/customers/[id]/page.tsx`:

Add the import next to the other component imports:

```ts
import { CustomerCrmTab } from '@/components/clienteling/CustomerCrmTab'
```

Replace the tenant read

```ts
    .select('has_pawn, has_repair, has_retail')
```

with

```ts
    .select('has_pawn, has_repair, has_retail, has_clienteling, timezone')
```

and after the line `const hasRetail = tenant?.has_retail ?? false` add:

```ts
  // The Sales CRM tab: the store's switch AND the permission. A phone locked
  // to quick intake holds no CRM permission (its permissions are cut in getCtx).
  const showCrm = (tenant?.has_clienteling ?? false) && ctx.can('clienteling.use')
```

In the JSX that renders `<CustomerDetail ... />`, add one prop next to `hasRetail={hasRetail}`:

```tsx
      crmTab={
        showCrm ? (
          <CustomerCrmTab
            tenantId={ctx.tenantId}
            customerId={customer.id}
            userId={ctx.userId}
            can={ctx.can}
            birthday={customer.date_of_birth}
            timeZone={tenant?.timezone ?? 'America/New_York'}
          />
        ) : null
      }
```

- [ ] **Step 4: Teach the page that the tab exists**

In `src/app/(staff)/customers/[id]/content.tsx`:

1. Add `Handshake` to the existing `@phosphor-icons/react` import list at the top of the file.

2. Add `'crm'` to `DetailTab`:

```ts
type DetailTab =
  | CustomerFormTab
  | 'documents'
  | 'crm'
  | 'pawns'
  | 'repairs'
  | 'sales'
  | 'layaways'
```

3. In the component's props (both the destructuring and the props type, next to `hasRetail`), add:

```ts
  crmTab,
```

```ts
  /** The Sales CRM tab, rendered by the page; null when the store or the person does not have it. */
  crmTab: React.ReactNode
```

4. In the `tabs` array, directly after the `documents` entry, add:

```tsx
    ...(crmTab
      ? [{ key: 'crm' as const, label: t.clienteling.tab, icon: <Handshake size={14} weight="bold" /> }]
      : []),
```

5. Directly after the closing `</div>` of the documents panel (the block that starts `<div className={tab === 'documents' ? '' : 'hidden'}>`) and before `{hasPawn && tab === 'pawns' ? (`, add:

```tsx
            {crmTab && tab === 'crm' ? crmTab : null}
```

This is OUTSIDE the customer's `<form>` (which closes above the ban section), so the panel's buttons never submit the customer form.

- [ ] **Step 5: Type check, lint, tests**

```bash
npm run typecheck
npx eslint src/components/clienteling "src/app/(staff)/customers/[id]"
npx vitest run
```

Expected: typecheck 0, eslint 0, every test file passes.

- [ ] **Step 6: Look at it, read-only**

The switch is off for every store, so the tab does not show yet. Do NOT turn it on yourself: Eddy ticks **Sales CRM** on Admin → Tenants → (his store) → Modules when he wants it. Until then, verify what can be verified without writing — that the customer page is unharmed:

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # in the background
node scripts/smoke-browser.mjs "--only=customer"
```

Expected: the customer pages are still clean (no console error, no hydration mismatch) with the tab absent. Stop the dev server by its PID (never by image name): find it with `netstat -ano | grep ":3060 " | grep LISTENING`, then `taskkill //PID <pid> //T //F`.

- [ ] **Step 7: Commit and push**

```bash
git add src/components/clienteling "src/app/(staff)/customers/[id]/page.tsx" "src/app/(staff)/customers/[id]/content.tsx"
git commit -m "Sales CRM: the customer's Sales CRM tab (salesperson, dates, preferences, notes)"
git push origin HEAD HEAD:main
```

---

### Task 10: Automatic assignment at the counter

**Files:**
- Modify: `src/app/(staff)/pos/sales/new/sale-core.ts` (`createRetailSale`)
- Modify: `src/app/(staff)/pos/sales/new/actions.ts` (`createLayawayInternal`)
- Modify: `src/app/(staff)/repair/quotes/actions.ts` (`saveQuoteAction`)

`autoAssignSalesperson` never throws and does nothing when the store's switch is off, so these three lines cannot break a sale.

- [ ] **Step 1: The sale**

In `src/app/(staff)/pos/sales/new/sale-core.ts`, add the import:

```ts
import { autoAssignSalesperson } from '@/lib/clienteling/assign-server'
```

In `createRetailSale`, directly after

```ts
  await markOverrideUsed(c.tenantId, alertGate.overrideId, r.data.saleId)
```

add:

```ts
  // Sales CRM: a customer nobody has becomes this clerk's (never fails the sale).
  await autoAssignSalesperson({ tenantId: c.tenantId, customerId: v.customer_id, userId: c.userId, how: 'auto_sale' })
```

- [ ] **Step 2: The layaway**

In `src/app/(staff)/pos/sales/new/actions.ts`, add the same import, and in `createLayawayInternal`, directly after

```ts
  await markOverrideUsed(args.tenantId, alertGate.overrideId, r.data.layawayId)
```

add:

```ts
  // Sales CRM: a customer nobody has becomes this clerk's (never fails the layaway).
  await autoAssignSalesperson({ tenantId: args.tenantId, customerId: v.customer_id, userId: args.userId, how: 'auto_layaway' })
```

- [ ] **Step 3: The custom quote**

In `src/app/(staff)/repair/quotes/actions.ts`, add the same import, and in `saveQuoteAction`, in the branch that INSERTS a new quote, directly after

```ts
    if (error || !data) return { error: error?.message ?? 'insert_failed' }
    id = data.id
```

add:

```ts
    // Sales CRM: a customer nobody has becomes the person who wrote the quote.
    await autoAssignSalesperson({ tenantId, customerId: v.customer_id, userId, how: 'auto_quote' })
```

(Only a NEW quote assigns; editing one does not.)

- [ ] **Step 4: Type check, lint, tests, commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/pos/sales/new" "src/app/(staff)/repair/quotes/actions.ts"
npx vitest run
git add "src/app/(staff)/pos/sales/new/sale-core.ts" "src/app/(staff)/pos/sales/new/actions.ts" "src/app/(staff)/repair/quotes/actions.ts"
git commit -m "Sales CRM: the clerk who rings a sale, layaway or quote becomes the customer's salesperson"
git push origin HEAD HEAD:main
```

Expected: typecheck 0, eslint 0, all tests pass.

---

### Task 11: The assistant, the guide, What's new, the rule

**Files:**
- Modify: `src/lib/assistant/guides.ts`, `src/lib/assistant/guides.test.ts`, `src/app/api/ai/assistant/route.ts`, `docs/user-guides/README.md`
- Create: `docs/user-guides/sales-crm.md`
- Modify: `src/lib/help/whats-new.ts`, `CLAUDE.md`, `Progress.txt`

- [ ] **Step 1: A guide module for the switch**

In `src/lib/assistant/guides.ts`, replace

```ts
export const GUIDE_MODULES = ['pawn', 'repair', 'retail', 'firearms'] as const
```

with

```ts
export const GUIDE_MODULES = ['pawn', 'repair', 'retail', 'firearms', 'clienteling'] as const
```

In `src/app/api/ai/assistant/route.ts`, add `has_clienteling` to the tenant select:

```ts
    .select('name, dba, timezone, has_assistant, has_pawn, has_repair, has_retail, has_firearms, has_clienteling')
```

and the module to the `modules` object:

```ts
    firearms: tenant.has_firearms,
    clienteling: tenant.has_clienteling,
```

In `src/lib/assistant/guides.test.ts`, the fixture that reads `modules: { pawn: true, repair: true, retail: true, firearms: false },` becomes:

```ts
      modules: { pawn: true, repair: true, retail: true, firearms: false, clienteling: false },
```

In `docs/user-guides/README.md`, the `module` row of the header table becomes:

```markdown
| `module` | no | `pawn`, `repair`, `retail`, `firearms` or `clienteling`: only stores with that module get the guide. |
```

Run `npm run typecheck`. If it reports another `Record<GuideModule, …>` missing `clienteling`, add `clienteling: false` (a fixture) or the store's `has_clienteling` (real code) there.

- [ ] **Step 2: The guide**

Create `docs/user-guides/sales-crm.md`:

```markdown
<!-- summary: The Sales CRM tab on a customer's page: who the customer's salesperson is, taking or handing over a customer, important dates, what the customer likes, and staff notes. -->
<!-- keywords: sales crm, salesperson, my customer, hand over, clienteling, anniversary, birthday, ring size, preferences, budget, notes, vendedor, mi cliente, traspasar, aniversario, cumpleaños, talla de anillo, preferencias, presupuesto, notas, crm de ventas -->
<!-- module: clienteling -->
<!-- permission: clienteling.use -->
# Sales CRM: a customer's salesperson, dates and preferences

## What it is
Each customer can belong to one salesperson. The customer's page keeps their important dates, what they like, and notes for the staff, so anyone who helps them next knows where to start. Having a salesperson never hides a customer: everyone at the store still sees and serves every customer.

## How to get there
Side menu: **Customers** (`/customers`). Open the customer, then press the **Sales CRM** tab. The tab shows only at a store that has the Sales CRM turned on, and only for people allowed to use it.

## How a customer gets a salesperson
- A customer with no salesperson shows "No salesperson yet".
- The person who rings that customer's next sale, layaway or custom quote becomes their salesperson. Nothing has to be pressed.
- A customer who already has a salesperson keeps them, whoever rings the next sale.

## Take a customer
1. Open the customer and press the **Sales CRM** tab.
2. Press **Make this my customer**.

You can take a customer nobody has. Taking a customer who belongs to someone else needs a manager.

## Hand a customer over
1. On the **Sales CRM** tab, press **Hand over**.
2. Under **Hand over to**, choose the person.
3. Type why, if you want to.
4. Press **Save**.

You can hand over your own customers. **Remove salesperson** leaves the customer with nobody. **History** shows every change: when, from whom, to whom, and how.

## Important dates
1. Under **Important dates**, choose the kind: **Anniversary**, **Partner's birthday** or **Other**.
2. For **Other**, type what it is.
3. Choose the **Month**, type the **Day**, and the year if you know it.
4. Press **Add date**.

The customer's own birthday shows there too. It is changed on the Personal tab, not here. Press **Remove** next to a date to take it off.

## What they like
1. Under **What they like**, fill what you know: **Ring size**, **Partner's name**, **Partner's ring size**, **Budget from**, **Budget to**, the **Metals** and the **Style notes**.
2. Press **Save preferences**.

Tick **Do not contact for sales** for a customer who asked not to be called or written to about sales.

## Notes
Under **Notes**, type a note and press **Add note**. Notes are for the staff only and are never shown to the customer. A note cannot be changed after it is saved; it can be removed.

## Rules to know
- Anyone allowed to use the Sales CRM can take a customer nobody has, hand over their own, and fill dates, preferences and notes.
- Changing a customer who belongs to another salesperson needs a manager or the owner.
- Only people who work at this store can be a customer's salesperson.

## Common questions
**Does having a salesperson stop other people from helping the customer?** No. Every customer is still seen and served by everyone at the store.

**Why does the customer page have no Sales CRM tab?** The store does not have the Sales CRM turned on, or you are not allowed to use it. The owner can ask Sol Jewelry Suite to turn it on, and gives the permission on the Roles page.

**A customer was rung up by someone else. Did they lose their salesperson?** No. Only a customer with no salesperson gets one automatically.
```

Check it:

```bash
GUIDE=sales-crm npx vitest run src/lib/assistant/guides.test.ts
```

Expected: PASS. Every bold phrase must be an exact English string of `en.ts`. If one fails, the test names it: correct the guide to the exact string on the screen (or un-bold a word that is not a label) — do not change the screen's text to suit the guide.

- [ ] **Step 3: Rebuild the assistant's files**

```bash
npm run kb
git status --short src/lib/assistant
```

Expected: `kb.generated.ts` changed (34 guides). `routes.generated.ts` unchanged (no new page).

- [ ] **Step 4: What's new**

In `src/lib/help/whats-new.ts`, add as the FIRST entry of `WHATS_NEW` (use the day it ships for `date` and in the `id`):

```ts
  {
    id: '2026-12-15-sales-crm-customer-tab',
    date: '2026-12-15',
    en: {
      title: 'Sales CRM: every customer can have a salesperson',
      body: 'For stores with the Sales CRM turned on: a customer\'s page has a new Sales CRM tab. It shows who the customer\'s salesperson is (the person who rings their next sale, layaway or custom quote, or whoever presses "Make this my customer"), their important dates, what they like (ring size, metals, budget) and notes for the staff. Having a salesperson never hides a customer from anyone.',
    },
    es: {
      title: 'CRM de ventas: cada cliente puede tener un vendedor',
      body: 'Para las tiendas con el CRM de ventas encendido: la página del cliente tiene una pestaña nueva, CRM de ventas. Muestra quién es el vendedor del cliente (quien registre su próxima venta, apartado o cotización, o quien presione "Hacerlo mi cliente"), sus fechas importantes, lo que le gusta (talla de anillo, metales, presupuesto) y notas para el personal. Tener vendedor nunca oculta un cliente a nadie.',
    },
  },
```

- [ ] **Step 5: The rule in CLAUDE.md**

In `CLAUDE.md`, directly after rule 67's last bullet (the paragraph that ends "`SMOKE_ASSISTANT=1` asks the real model.") and before the `---` line, add:

```markdown
68. **The Sales CRM is `clienteling` in code, and a customer's salesperson has
    ONE writer** (patches/0241; Eddy, 2026-12-14; spec
    `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md`,
    built in phases). `crm_*`, `src/lib/crm` and `/admin/crm` are the PLATFORM
    CRM (rule 49) — never share a table or a name with it.
    - Switch: `tenants.has_clienteling` (Admin > Tenants > Modules, off by
      default; `clienteling_enabled_at` = the first day it went on).
      Permissions `clienteling.use` (manager + clerk) and `clienteling.manage`
      (manager). Every screen and action checks both the switch and the key.
    - `customers.salesperson_id` is written ONLY by
      `customer_salesperson_set()` (guard trigger, flag
      `app.clienteling_assign`); history in the append-only
      `customer_salesperson_events`. A salesperson NEVER limits who sees a
      customer — it only decides whose list a follow-up lands on.
    - A customer with no salesperson gets the clerk who rings their next sale,
      layaway or custom quote: ONE helper, `autoAssignSalesperson()`
      (`src/lib/clienteling/assign-server.ts`), called AFTER the record is
      written; its rule is the tested `autoAssignVerdict()`. It never throws
      and never fails a sale. A new counter screen that rings something for a
      customer calls it too. No trigger on `sales` / `layaways`.
    - `customer_preferences`, `customer_dates`, `customer_salesperson_events`:
      RLS on, NO policy — `src/lib/clienteling/server.ts` after the check.
      Staff notes on a customer are `record_notes` kind `customer` (rule 58).
      A merge moves dates, preferences and the salesperson to the kept
      customer (trigger); the notes of merged records are READ alongside.
    - The value lists in `src/lib/clienteling/model.ts` are also CHECKs in
      0241 — change both.
```

- [ ] **Step 6: Progress.txt**

Add a numbered item to the SESSION HISTORY LOG (the next free number) titled `SALES CRM PHASE 1 (patches/0241 APPLIED)` listing: the migration and its dry-run result, the files of the File map, the two permissions and who has them by default, that the switch is OFF for every store until Eddy ticks it, what was and was not seen in a browser, and the guide's name. Update the RESUME block's "Last worked on" and PENDING > IMMEDIATE: "Eddy ticks Sales CRM for his store on Admin > Tenants > Modules, then tries the customer's Sales CRM tab; next plan = phase 2 (follow-ups, My day, Team)".

- [ ] **Step 7: Verify everything and commit**

```bash
npm run typecheck
npx eslint src/lib/assistant src/lib/help src/app/api/ai/assistant
npx vitest run
git add src/lib/assistant/guides.ts src/lib/assistant/guides.test.ts src/lib/assistant/kb.generated.ts src/app/api/ai/assistant/route.ts docs/user-guides/README.md docs/user-guides/sales-crm.md src/lib/help/whats-new.ts CLAUDE.md Progress.txt
git commit -m "Sales CRM phase 1: guide, assistant module, What's new, rule 68"
git push origin HEAD HEAD:main
```

Expected: typecheck 0, eslint 0, all tests pass (including `assistant.test.ts`, which fails when `kb.generated.ts` is stale).

- [ ] **Step 8: Report to Eddy**

The report says, in plain words: what shipped; that it is OFF until he ticks **Sales CRM** for his store on Admin → Tenants → Modules; the two permissions and who has them by default (`clienteling.use`: managers and clerks; `clienteling.manage`: managers; owners have both); the guide that was added (`docs/user-guides/sales-crm.md`); that the assistant has NO lookup for this (it explains how to use the tab); what was checked (dry run of the migration, tests, type check, lint, read-only browser check) and what was NOT (no button was pressed on the live shop); and that the next plan is phase 2.

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

1. Admin → Tenants → his store → Modules: tick **Sales CRM**, Save.
2. Open a customer → **Sales CRM** tab: "No salesperson yet".
3. **Make this my customer** → his name and today's date; **History** shows "took the customer".
4. **Hand over** to another employee with a reason → the name changes; History shows it.
5. Add an **Anniversary** (June 14) and an **Other** date with a name; remove one.
6. Fill **What they like**, **Save preferences**, reload: it is still there.
7. Add a note under **Notes**.
8. Ring a sale for a customer who has no salesperson, signed in as a clerk → that customer's tab now shows the clerk, "rang a sale".
9. Sign in as a clerk and open a customer who belongs to someone else: there is no **Make this my customer** or **Hand over** button.

## Self-review (done while writing)

- **Spec coverage, phase 1:** switch (Task 1, 4) · permissions (3) · salesperson: take, hand over, history (1, 6, 7, 9) · automatic assignment (2, 6, 10) · dates and preferences (1, 2, 6, 7, 9) · notes as `record_notes` kind `customer` (1, 5, 9) · merge (1) · guide, What's new, rule (11). Moved to phase 2 and said so above: the menu group, bulk reassign, moving follow-ups on reassign.
- **Not covered here on purpose:** `tenant_copy_setup` (nothing to copy until phase 6's rules and phase 3's ready-made messages), the timeline, follow-ups, pipeline, wish list.
- **Names used across tasks:** `customer_salesperson_set(p_tenant, p_customer, p_to, p_how, p_by, p_reason, p_only_if_unassigned)` — same seven arguments in Tasks 1, 6 and 7. `autoAssignSalesperson({ tenantId, customerId, userId, how })` — Tasks 6 and 10. `CleanPreferences`, `PreferencesInput`, `CustomerCrm`, `StaffOption` — defined in Tasks 2 and 6, used in 7 and 9. `loadRecordNotes(tenantId, kind, recordId, alsoRecordIds)` — Tasks 5 and 9.
