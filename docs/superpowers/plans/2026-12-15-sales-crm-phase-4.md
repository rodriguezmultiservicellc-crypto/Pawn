# Sales CRM — Phase 4 (opportunities and the Pipeline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A salesperson records what a customer is shopping for as an **opportunity** (an engagement ring, a custom piece, a watch), moves it through New → Contacted → Appointment set → Quote given, and ends it Won or Lost; a **Pipeline** page shows every open one by stage, My day points at the ones with no next step, and the Sales team page shows each person's open opportunities and their estimated value.

**Architecture:** One table, `customer_opportunities` (never deleted; frozen once Won or Lost), and an append-only `customer_opportunity_events` that the DATABASE writes on every stage change (so the timeline and "who moved it" never depend on app code remembering). A follow-up can be tied to an opportunity (`customer_followups.opportunity_id`, set at creation, never changed). The rules a screen and an action share — which moves are allowed, who may act, what a stale page may not do, the columns and their totals — are pure functions in `src/lib/clienteling/opportunities.ts`. Every write is a conditional update on the stage and owner the page showed, exactly as follow-ups are written (rule 68).

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres (raw SQL in `patches/`), zod v4, vitest, the EN + ES dictionary, Phosphor icons.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` — phase 4 of six. Phases 1–3 are built: read CLAUDE.md **rule 68** before anything else, and `src/lib/clienteling/followups.ts`, `followup-writes.ts` and `src/app/(staff)/clienteling/actions.ts` — phase 4 is written in their image.

---

## Before you start — things this codebase does that you will not guess

- **Never touch an RLS policy** (rule 1). The two new tables get `ENABLE ROW LEVEL SECURITY` and NO policy; they are read and written with `createAdminClient()` (service role) ONLY after `clientelingScope()` (`src/lib/clienteling/followup-writes.ts`: permission `clienteling.use` + the store's switch) or the page's own `ctx.can('clienteling.use')` + `clientelingOn()`.
- **Functions are locked** with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (rule 53).
- **Local dev writes to the LIVE shop, and the Sales CRM is ON at Eddy's Jewelers.** Do not press a button in a browser that writes. Database behaviour is proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back.
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`. Dry-run files live in the scratch folder, never in `patches/`.
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6). The Spanish in this plan is a draft: where the app already has a word for the thing (grep `es.ts`), the app's word wins.
- **Money is `numeric(18,4)`** (rule 11). Sums on screen are added in whole cents (integers), never as floats.
- **Dates on screen are the SHOP's** (`shopToday(tenantId)` in `followups-server.ts`; `useShopTimeZone()` + `shortDateTime` for moments).
- **A list that can pass 1,000 rows is paged** with `allRows` (`src/lib/reports/all-rows.ts`, rule 22).
- **A link added to the Sidebar is added to `MENU_LINKS` too** (rule 52; `src/lib/nav/menu-links.test.ts` reads the Sidebar's source and fails otherwise).
- **A failed read is never "nothing"** (rule 53): a loader throws or answers failed; a screen says it could not load.
- **Commit by path** (never `git add -A`: `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` is another session's file). End every commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Do not push until the last task says so.
- If `patches/0247-*.sql` already exists, use the next free number everywhere this plan says 0247.

## Decisions made while planning (not in the spec, or changing it)

- **Stage moves are their own table, not a kind of touch.** The spec put `stage_change` in `customer_touches`. A touch is a contact with the customer (it has outcomes per kind, a message link, a remove rule); a stage move is none of that. `customer_opportunity_events` is append-only and written ONLY by a trigger on `customer_opportunities` (flag `app.clienteling_opp_log`), the way salesperson changes have `customer_salesperson_events`. Touches are not tied to an opportunity in this phase.
- **The database closes an opportunity.** Moving the stage to `won` / `lost` is all the app writes; the guard trigger stamps `closed_at` and `closed_by` (= `updated_by`). Every app write sets `updated_by`.
- **Won and Lost are final.** Nothing of a closed opportunity changes again (guard trigger), as with a finished follow-up. A customer who comes back gets a new opportunity.
- **Any open stage can move to any other open stage** (forward or back — people mis-click), and to Won or Lost. `canMoveStage()` is the one rule.
- **Who may act** mirrors follow-ups: the owner; anyone when nobody has it or its owner left; a person with `clienteling.manage`. Who it may be GIVEN to at creation: yourself, nobody, the customer's salesperson — anyone for a manager (the existing `mayAssignFollowupTo`).
- **A stale page never acts.** Every action takes the `expectedStage` and `expectedOwnerId` the page showed; the write is a conditional update on both. Refusals, in this order: `opp_closed`, `opp_changed`, `not_allowed`.
- **Handing a customer over carries their open opportunities** that were the old salesperson's (`customer_salesperson_set`), exactly as it carries follow-ups; Reassign everything moves a person's other open opportunities too. A merge moves opportunities and their events to the kept customer. Deleting a customer ends their open opportunities as Lost, reason `customer deleted` (the screen shows its own words for it, as for follow-ups).
- **Links are optional and checked by the database.** `custom_quote_id` (offered when moving to Quote given, and on Won), `won_sale_id`, `won_layaway_id` (offered on Won). The guard refuses a link that is not this store's and this customer's. Nothing flows the other way: ringing a sale never closes an opportunity (no trigger on `sales`).
- **A follow-up can be "about" an opportunity** — chosen when the follow-up is added, never changed after. That is what "next follow-up" on a Pipeline card and "needs a next step" on My day read.
- **The Pipeline has no drag.** A card's **Move to** menu does it: Won and Lost need a small form anyway, and the design system's motion budget is CSS-only.
- **The Pipeline shows a clerk their own opportunities and the ones nobody has**; **Everyone** needs `clienteling.manage` (the spec's assumption A6). The customer's own tab shows every open opportunity of that customer, whoever has it.
- **Won / Lost lists** on the Pipeline show the latest 100 of each.
- **No new permission.** `clienteling.use`: add, edit, move, win, lose, take. `clienteling.manage`: act on anyone's, give to someone else, see everyone's on the Pipeline.
- **The estimated value is optional**, dollars and cents, under 100,000,000.
- **`details` (JSONB) stays empty**: project 2 (the bridal builder) fills it.
- **The assistant gets no lookup** for opportunities (their table has no policy; rule 67 runs lookups with the person's own sign-in). The guide answers "how do I…".

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0247-clienteling-phase-4.sql` | new | `customer_opportunities` + guard; `customer_opportunity_events` + log trigger + guard; `customer_followups.opportunity_id`; salesperson set / bulk, merge and delete carry opportunities |
| `src/lib/clienteling/opportunities.ts` (+ test) | new | Pure: the lists, `canMoveStage`, `cleanOpportunity`, `cleanLostReason`, `mayActOnOpportunity`, `opportunityRefusal`, `pipelineColumns`, `pipelineFilter`, `needsNextStep`, `ownerTotals` |
| `src/lib/clienteling/opportunities-server.ts` | new | Server reads: a customer's opportunities, the Pipeline, the closed lists, My day's "no next step", the link choices |
| `src/lib/clienteling/opportunity-writes.ts` | new | Server: `actableOpportunity`, `writeOpenOpportunity` (the conditional update + audit) |
| `src/app/(staff)/clienteling/opportunity-actions.ts` | new | add, update, move, win, lose, assign, load links |
| `src/lib/clienteling/followups-server.ts`, `followups.ts`, `src/app/(staff)/clienteling/actions.ts` | edit | A follow-up's opportunity (read + set at creation); the team's opportunity totals |
| `src/components/clienteling/OpportunityForm.tsx`, `OpportunityCard.tsx`, `CustomerOpportunitiesCard.tsx` | new | The form, one opportunity with its buttons, the customer tab's card |
| `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx`, `AddFollowupForm.tsx`, `FollowupList.tsx`, `CustomerFollowupsCard.tsx` | edit | Mount the card; "About" on a follow-up |
| `src/app/(staff)/clienteling/pipeline/page.tsx`, `content.tsx` | new | The Pipeline |
| `src/components/layout/Sidebar.tsx`, `src/lib/nav/menu-links.ts` | edit | The Pipeline link |
| `src/app/(staff)/clienteling/content.tsx`, `page.tsx`, `team/content.tsx` | edit | My day's "no next step"; the team's two columns |
| `src/lib/clienteling/timeline.ts`, `timeline-server.ts`, `src/components/clienteling/CustomerTimelineCard.tsx` | edit | The `opportunity` source |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/sales-crm.md`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migration

**Files:**
- Create: `patches/0247-clienteling-phase-4.sql`
- Regenerate: `src/types/database.ts` (`npm run db:types`)

- [ ] **Step 1: Write the `OPERATION IN FLIGHT` block in `Progress.txt`** (the line `OPERATION IN FLIGHT: none` near the top becomes the block; format in the file's history and in `C:\Users\rodri\.claude\skills\progress\SKILL.md`): Started = today, What = "Building Sales CRM phase 4 from docs/superpowers/plans/2026-12-15-sales-crm-phase-4.md; task 1 applies patches/0247 to the LIVE database after its dry run", On done = "check git log for the tasks committed and whether customer_opportunities exists; finish; review; push; set this block back to none". Do not commit `Progress.txt` now.

- [ ] **Step 2: Write `patches/0247-clienteling-phase-4.sql`**

```sql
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
```

Before you rely on this SQL, check three things against the live schema with a read-only `SELECT` (write it to a scratch file and run it with `node scripts/apply-migration.mjs <absolute path>` — the script prints the rows):

```sql
SELECT table_name, column_name FROM information_schema.columns
 WHERE table_schema = 'public'
   AND ((table_name = 'custom_quotes' AND column_name IN ('tenant_id', 'customer_id'))
     OR (table_name = 'sales'         AND column_name IN ('tenant_id', 'customer_id'))
     OR (table_name = 'layaways'      AND column_name IN ('tenant_id', 'customer_id')))
 ORDER BY 1, 2;
```

Expected: six rows. If `layaways` has no `customer_id` (its customer may be reached through its sale), change the layaway link check to join through the sale the way the table really is, and say so in your report.

- [ ] **Step 3: Dry run** — in the scratch folder `C:\Users\rodri\AppData\Local\Temp\claude\s\386935898186\scratchpad`, make `0247-dry.sql` = the patch WITHOUT its last line (`NOTIFY pgrst…`) followed by this block. (For how earlier dry runs picked a store and made throwaway customers, see `0245-dry1.sql` / `dry2-block.sql` in that folder and the dry-run steps in `docs/superpowers/plans/2026-12-14-sales-crm-phase-2.md`. If a statement of THIS block is refused for a reason that is not what it is testing — for example the customer delete needs a reason column — fix the block, not the patch, and report it.)

```sql
DO $$
DECLARE
  v_t UUID; v_u UUID; v_a UUID; v_b UUID; v_o1 UUID; v_o2 UUID; v_o3 UUID; v_f UUID; v_sale UUID;
  opened_event BOOLEAN; bad_start BOOLEAN := FALSE; moved_event BOOLEAN; events_locked BOOLEAN := FALSE;
  no_delete BOOLEAN := FALSE; lost_needs_reason BOOLEAN := FALSE; fu_wrong_opp BOOLEAN := FALSE;
  fu_opp_frozen BOOLEAN := FALSE; owner_follows BOOLEAN; wrong_link BOOLEAN := FALSE;
  won_closed BOOLEAN; closed_frozen BOOLEAN := FALSE; merged BOOLEAN; deleted_lost BOOLEAN;
BEGIN
  SELECT t.id INTO v_t FROM tenants t WHERE t.has_clienteling AND t.is_active ORDER BY t.created_at LIMIT 1;
  SELECT ut.user_id INTO v_u FROM user_tenants ut
   WHERE ut.tenant_id = v_t AND ut.role = 'owner' AND ut.is_active LIMIT 1;
  IF v_t IS NULL OR v_u IS NULL THEN RAISE EXCEPTION 'DRY RUN SETUP: no store with the Sales CRM on, or no owner'; END IF;

  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Lose') RETURNING id INTO v_a;
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Keep') RETURNING id INTO v_b;

  -- Opened: one event, from nothing.
  INSERT INTO customer_opportunities (tenant_id, customer_id, title, kind, owner_id, created_by, updated_by)
  VALUES (v_t, v_a, 'Dry ring', 'bridal', v_u, v_u, v_u) RETURNING id INTO v_o1;
  SELECT count(*) = 1 AND bool_and(from_stage IS NULL AND to_stage = 'new' AND by_user = v_u)
    INTO opened_event FROM customer_opportunity_events WHERE opportunity_id = v_o1;

  -- It cannot start closed.
  BEGIN
    INSERT INTO customer_opportunities (tenant_id, customer_id, title, kind, stage, lost_reason, closed_at)
    VALUES (v_t, v_a, 'Dry closed', 'other', 'lost', 'x', now());
  EXCEPTION WHEN OTHERS THEN bad_start := (SQLERRM = 'customer_opportunity_bad_start'); END;

  -- A move writes the second event.
  UPDATE customer_opportunities SET stage = 'quoted', updated_by = v_u WHERE id = v_o1;
  SELECT count(*) = 2 INTO moved_event FROM customer_opportunity_events WHERE opportunity_id = v_o1;

  -- Nobody writes an event by hand.
  BEGIN
    INSERT INTO customer_opportunity_events (tenant_id, opportunity_id, customer_id, to_stage) VALUES (v_t, v_o1, v_a, 'won');
  EXCEPTION WHEN OTHERS THEN events_locked := (SQLERRM = 'customer_opportunity_event_append_only'); END;

  BEGIN
    DELETE FROM customer_opportunities WHERE id = v_o1;
  EXCEPTION WHEN OTHERS THEN no_delete := (SQLERRM = 'customer_opportunity_no_delete'); END;

  BEGIN
    UPDATE customer_opportunities SET stage = 'lost', updated_by = v_u WHERE id = v_o1;
  EXCEPTION WHEN check_violation THEN lost_needs_reason := TRUE; END;

  -- A follow-up about an opportunity: same customer only, and never changed.
  BEGIN
    INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, opportunity_id)
    VALUES (v_t, v_b, 'call', 'Dry wrong', current_date, current_date, v_o1);
  EXCEPTION WHEN OTHERS THEN fu_wrong_opp := (SQLERRM = 'customer_followup_wrong_opportunity'); END;
  INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, opportunity_id)
  VALUES (v_t, v_a, 'call', 'Dry right', current_date, current_date, v_o1) RETURNING id INTO v_f;
  BEGIN
    UPDATE customer_followups SET opportunity_id = NULL WHERE id = v_f;
  EXCEPTION WHEN OTHERS THEN fu_opp_frozen := (SQLERRM = 'customer_followup_frozen_field'); END;

  -- An opportunity nobody has follows the customer to their new salesperson.
  INSERT INTO customer_opportunities (tenant_id, customer_id, title, kind, created_by, updated_by)
  VALUES (v_t, v_a, 'Dry nobody', 'custom', v_u, v_u) RETURNING id INTO v_o2;
  PERFORM customer_salesperson_set(v_t, v_a, v_u, 'claimed', v_u, NULL);
  SELECT owner_id = v_u INTO owner_follows FROM customer_opportunities WHERE id = v_o2;

  -- A sale of another customer is not a link.
  SELECT s.id INTO v_sale FROM sales s
   WHERE s.tenant_id = v_t AND s.customer_id IS NOT NULL AND s.customer_id <> v_a LIMIT 1;
  IF v_sale IS NULL THEN
    wrong_link := TRUE;
  ELSE
    BEGIN
      UPDATE customer_opportunities SET stage = 'won', won_sale_id = v_sale, updated_by = v_u WHERE id = v_o2;
    EXCEPTION WHEN OTHERS THEN wrong_link := (SQLERRM = 'customer_opportunity_wrong_link'); END;
  END IF;

  -- Won: the database stamps it, and then it is frozen.
  UPDATE customer_opportunities SET stage = 'won', updated_by = v_u WHERE id = v_o2;
  SELECT closed_at IS NOT NULL AND closed_by = v_u INTO won_closed FROM customer_opportunities WHERE id = v_o2;
  BEGIN
    UPDATE customer_opportunities SET title = 'Dry changed' WHERE id = v_o2;
  EXCEPTION WHEN OTHERS THEN closed_frozen := (SQLERRM = 'customer_opportunity_closed'); END;

  -- A real merge moves opportunities and their events to the kept customer.
  PERFORM merge_customers(v_t, v_b, v_a, v_u, NULL);
  SELECT (SELECT count(*) FROM customer_opportunities WHERE customer_id = v_b) = 2
     AND (SELECT count(*) FROM customer_opportunity_events WHERE customer_id = v_a) = 0
    INTO merged;

  -- Deleting the customer ends what is still open as lost.
  INSERT INTO customer_opportunities (tenant_id, customer_id, title, kind, created_by, updated_by)
  VALUES (v_t, v_b, 'Dry open', 'other', v_u, v_u) RETURNING id INTO v_o3;
  UPDATE customers SET deleted_at = now() WHERE id = v_b;
  SELECT stage = 'lost' AND lost_reason = 'customer deleted' AND closed_at IS NOT NULL AND closed_by IS NULL
    INTO deleted_lost FROM customer_opportunities WHERE id = v_o3;

  RAISE EXCEPTION 'DRY RUN: opened_event=% bad_start=% moved_event=% events_locked=% no_delete=% lost_needs_reason=% fu_wrong_opp=% fu_opp_frozen=% owner_follows=% wrong_link=% won_closed=% closed_frozen=% merged=% deleted_lost=%',
    opened_event, bad_start, moved_event, events_locked, no_delete, lost_needs_reason, fu_wrong_opp,
    fu_opp_frozen, owner_follows, wrong_link, won_closed, closed_frozen, merged, deleted_lost;
END $$;
```

Run: `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/386935898186/scratchpad/0247-dry.sql"`

Expected: HTTP 400 whose message is exactly
`DRY RUN: opened_event=t bad_start=t moved_event=t events_locked=t no_delete=t lost_needs_reason=t fu_wrong_opp=t fu_opp_frozen=t owner_follows=t wrong_link=t won_closed=t closed_frozen=t merged=t deleted_lost=t`

Every flag must be `t`. A flag that is `f` (or empty) is a defect in the patch: fix the patch, re-run. Then confirm with a read-only SELECT that nothing stayed (`SELECT to_regclass('public.customer_opportunities')` is NULL; no customer named 'Dry' 'Lose' / 'Keep').

- [ ] **Step 4: Apply and regenerate**

```bash
node scripts/apply-migration.mjs patches/0247-clienteling-phase-4.sql
npm run db:types
```

Expected: HTTP 201; `src/types/database.ts` gains `customer_opportunities`, `customer_opportunity_events` and `opportunity_id` on `customer_followups`. Confirm with a read-only SELECT: both tables exist with RLS on and 0 policies; `anon` / `authenticated` have no privilege on them.

- [ ] **Step 5: Type check and commit**

```bash
npm run typecheck
git add patches/0247-clienteling-phase-4.sql src/types/database.ts
git commit -m "Sales CRM phase 4: opportunities (patches 0247)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: typecheck exit 0.

---
### Task 2: The pure rules

**Files:**
- Create: `src/lib/clienteling/opportunities.ts`
- Test: `src/lib/clienteling/opportunities.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/clienteling/opportunities.test.ts`

```ts
import { describe, expect, it } from 'vitest'
import {
  OPEN_STAGES,
  OPP_STAGES,
  canMoveStage,
  cents,
  cleanLostReason,
  cleanOpportunity,
  isOpenStage,
  mayActOnOpportunity,
  needsNextStep,
  opportunityRefusal,
  ownerTotals,
  pipelineColumns,
  pipelineFilter,
} from './opportunities'

const staff = new Set(['me', 'ana'])

describe('stages', () => {
  it('the open stages are the first four, in order', () => {
    expect(OPEN_STAGES).toEqual(['new', 'contacted', 'appointment', 'quoted'])
    expect(OPP_STAGES.slice(0, 4)).toEqual([...OPEN_STAGES])
    expect(isOpenStage('quoted')).toBe(true)
    expect(isOpenStage('won')).toBe(false)
    expect(isOpenStage('nonsense')).toBe(false)
  })

  it('an open stage moves to any other stage, forward or back', () => {
    expect(canMoveStage('new', 'quoted')).toBe(true)
    expect(canMoveStage('quoted', 'new')).toBe(true)
    expect(canMoveStage('contacted', 'won')).toBe(true)
    expect(canMoveStage('contacted', 'lost')).toBe(true)
  })

  it('nothing moves to where it is, out of a closed stage, or to a made-up stage', () => {
    expect(canMoveStage('new', 'new')).toBe(false)
    expect(canMoveStage('won', 'new')).toBe(false)
    expect(canMoveStage('lost', 'won')).toBe(false)
    expect(canMoveStage('new', 'done')).toBe(false)
    expect(canMoveStage('done', 'new')).toBe(false)
  })
})

describe('cleanOpportunity', () => {
  const ok = { title: ' Engagement ring ', kind: 'bridal', source: 'walk_in', estimated_value: '', expected_on: '' }

  it('trims, and leaves the optional fields empty', () => {
    expect(cleanOpportunity(ok)).toEqual({
      ok: true,
      value: { title: 'Engagement ring', kind: 'bridal', source: 'walk_in', estimated_value: null, expected_on: null },
    })
  })

  it('reads dollars typed the usual ways', () => {
    const v = (s: string) => cleanOpportunity({ ...ok, estimated_value: s })
    expect(v('4500')).toMatchObject({ ok: true, value: { estimated_value: 4500 } })
    expect(v('$4,500.50')).toMatchObject({ ok: true, value: { estimated_value: 4500.5 } })
    expect(v(' 0 ')).toMatchObject({ ok: true, value: { estimated_value: 0 } })
    expect(v('99999999.99')).toMatchObject({ ok: true, value: { estimated_value: 99999999.99 } })
  })

  it('refuses a value that is not dollars and cents, or too large', () => {
    for (const bad of ['abc', '-5', '4.505', '1e5', '100000000', '4,50', '.']) {
      expect(cleanOpportunity({ ...ok, estimated_value: bad })).toEqual({ ok: false, error: 'bad_value' })
    }
  })

  it('refuses each bad field with its own code', () => {
    expect(cleanOpportunity({ ...ok, title: '  ' })).toEqual({ ok: false, error: 'opp_title_required' })
    expect(cleanOpportunity({ ...ok, title: 'x'.repeat(121) })).toEqual({ ok: false, error: 'opp_title_too_long' })
    expect(cleanOpportunity({ ...ok, kind: 'ring' })).toEqual({ ok: false, error: 'bad_opp_kind' })
    expect(cleanOpportunity({ ...ok, source: 'tv' })).toEqual({ ok: false, error: 'bad_opp_source' })
    expect(cleanOpportunity({ ...ok, expected_on: '2026-02-30' })).toEqual({ ok: false, error: 'bad_expected_date' })
    expect(cleanOpportunity({ ...ok, expected_on: '1999-12-31' })).toEqual({ ok: false, error: 'bad_expected_date' })
  })

  it('keeps a real day', () => {
    expect(cleanOpportunity({ ...ok, expected_on: '2027-02-14' })).toMatchObject({ ok: true, value: { expected_on: '2027-02-14' } })
  })
})

describe('cleanLostReason', () => {
  it('needs words, at most 300 characters', () => {
    expect(cleanLostReason('  ')).toEqual({ ok: false, error: 'lost_reason_required' })
    expect(cleanLostReason('x'.repeat(301))).toEqual({ ok: false, error: 'lost_reason_too_long' })
    expect(cleanLostReason(' Bought elsewhere ')).toEqual({ ok: true, value: 'Bought elsewhere' })
  })
})

describe('who may act', () => {
  const base = { userId: 'me', canManage: false, activeStaff: staff }

  it('the owner, anyone when nobody has it or its owner left, a manager', () => {
    expect(mayActOnOpportunity({ ...base, ownerId: 'me' })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: null })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: 'gone' })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: 'ana' })).toBe(false)
    expect(mayActOnOpportunity({ ...base, ownerId: 'ana', canManage: true })).toBe(true)
  })

  it('refuses in order: closed, changed since the page, not allowed', () => {
    const a = { ...base, stage: 'new', ownerId: 'me', expectedStage: 'new', expectedOwnerId: 'me' }
    expect(opportunityRefusal(a)).toBeNull()
    expect(opportunityRefusal({ ...a, stage: 'won' })).toBe('opp_closed')
    expect(opportunityRefusal({ ...a, stage: 'quoted' })).toBe('opp_changed')
    expect(opportunityRefusal({ ...a, ownerId: 'ana' })).toBe('opp_changed')
    expect(opportunityRefusal({ ...a, ownerId: 'ana', expectedOwnerId: 'ana' })).toBe('not_allowed')
  })

  it('a manager with a stale page is refused too', () => {
    expect(
      opportunityRefusal({ ...base, canManage: true, stage: 'quoted', ownerId: 'ana', expectedStage: 'new', expectedOwnerId: 'ana' }),
    ).toBe('opp_changed')
  })
})

describe('the Pipeline', () => {
  const row = (id: string, stage: string, owner: string | null, value: number | null, expected: string | null, kind = 'bridal') => ({
    id,
    stage,
    owner_id: owner,
    estimated_value: value,
    expected_on: expected,
    kind,
    created_at: `2026-12-0${id}T10:00:00Z`,
  })
  const rows = [
    row('1', 'new', 'me', 1000.1, null),
    row('2', 'new', 'ana', 2000.2, '2027-01-05'),
    row('3', 'quoted', null, null, '2026-12-20', 'custom'),
    row('4', 'new', 'gone', 0.2, '2026-12-25'),
    row('5', 'won', 'me', 9999, null),
  ]

  it('adds money in whole cents', () => {
    expect(cents(1000.1)).toBe(100010)
    expect(cents(null)).toBe(0)
    expect(cents(0.1) + cents(0.2)).toBe(30)
  })

  it('one column per open stage, in order; closed ones are left out', () => {
    const cols = pipelineColumns(rows)
    expect(cols.map((c) => c.stage)).toEqual(['new', 'contacted', 'appointment', 'quoted'])
    expect(cols[0].rows.map((r) => r.id)).toEqual(['4', '2', '1'])
    expect(cols[0].count).toBe(3)
    expect(cols[0].valueCents).toBe(100010 + 200020 + 20)
    expect(cols[1].rows).toEqual([])
    expect(cols[3].rows.map((r) => r.id)).toEqual(['3'])
  })

  it('"mine" is what I have and what nobody has (or its owner left)', () => {
    const mine = pipelineFilter(rows, { who: 'mine', kind: '', userId: 'me', activeStaff: staff })
    expect(mine.map((r) => r.id)).toEqual(['1', '3', '4', '5'])
    expect(pipelineFilter(rows, { who: 'all', kind: '', userId: 'me', activeStaff: staff })).toHaveLength(5)
    expect(pipelineFilter(rows, { who: 'all', kind: 'custom', userId: 'me', activeStaff: staff }).map((r) => r.id)).toEqual(['3'])
  })

  it('needs a next step: my open ones with no open follow-up', () => {
    expect(needsNextStep(rows, new Set<string>(), 'me').map((r) => r.id)).toEqual(['1'])
    expect(needsNextStep(rows, new Set(['1']), 'me')).toEqual([])
    expect(needsNextStep(rows, new Set<string>(), 'ana').map((r) => r.id)).toEqual(['2'])
  })

  it('totals per owner count open ones only; nobody is its own line', () => {
    const t = ownerTotals(rows)
    expect(t.byOwner.get('me')).toEqual({ open: 1, valueCents: 100010 })
    expect(t.byOwner.get('ana')).toEqual({ open: 1, valueCents: 200020 })
    expect(t.byOwner.get('gone')).toEqual({ open: 1, valueCents: 20 })
    expect(t.nobody).toEqual({ open: 1, valueCents: 0 })
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/lib/clienteling/opportunities.test.ts`
Expected: FAIL — cannot find module `./opportunities`.

- [ ] **Step 3: Write `src/lib/clienteling/opportunities.ts`**

```ts
/**
 * Opportunities of the Sales CRM (patches/0247; CLAUDE.md rule 68). Pure —
 * the browser may import it. An opportunity is something a customer is
 * shopping for: it moves through the open stages and ends won or lost.
 *
 * OPP_STAGES, OPP_KINDS and OPP_SOURCES are also CHECKs in 0247: change both.
 */

import { isUnassigned, isYmd } from './followups'

export const OPP_STAGES = ['new', 'contacted', 'appointment', 'quoted', 'won', 'lost'] as const
export type OppStage = (typeof OPP_STAGES)[number]

/** The stages an opportunity is still in play in — the Pipeline's columns, in order. */
export const OPEN_STAGES = ['new', 'contacted', 'appointment', 'quoted'] as const
export type OpenStage = (typeof OPEN_STAGES)[number]

export const OPP_KINDS = ['bridal', 'custom', 'timepiece', 'other'] as const
export type OppKind = (typeof OPP_KINDS)[number]

export const OPP_SOURCES = ['walk_in', 'phone', 'website', 'referral', 'ring_builder', 'other'] as const
export type OppSource = (typeof OPP_SOURCES)[number]

/**
 * The reason the database writes (in English) on a deleted customer's open
 * opportunities: trigger clienteling_customer_deleted, patches/0247. The
 * screen shows its own words for it. Change one, change the other.
 */
export const OPP_LOST_CUSTOMER_DELETED = 'customer deleted'

/** How many won / lost opportunities a list shows (the Pipeline's Won and Lost views). */
export const CLOSED_LIST_MAX = 100

export function isOpenStage(stage: string): stage is OpenStage {
  return (OPEN_STAGES as ReadonlyArray<string>).includes(stage)
}

/**
 * An open opportunity may go to any OTHER stage: forward, back (people
 * mis-click), won or lost. A won or lost one never moves again.
 */
export function canMoveStage(from: string, to: string): boolean {
  return isOpenStage(from) && from !== to && (OPP_STAGES as ReadonlyArray<string>).includes(to)
}

// ── What a person types ─────────────────────────────────────────────────────

export type CleanOpportunity = {
  title: string
  kind: OppKind
  source: OppSource
  /** Dollars and cents, or null. */
  estimated_value: number | null
  /** The SHOP's day, YYYY-MM-DD, or null. */
  expected_on: string | null
}

export type OpportunityError =
  | 'opp_title_required'
  | 'opp_title_too_long'
  | 'bad_opp_kind'
  | 'bad_opp_source'
  | 'bad_value'
  | 'bad_expected_date'

/** Up to 8 digits of dollars and at most 2 of cents: under 100,000,000 (the column's CHECK). */
const DOLLARS = /^\d{1,8}(\.\d{1,2})?$/

export function cleanOpportunity(input: {
  title: string
  kind: string
  source: string
  estimated_value: string
  expected_on: string
}): { ok: true; value: CleanOpportunity } | { ok: false; error: OpportunityError } {
  const title = String(input.title ?? '').trim()
  if (title === '') return { ok: false, error: 'opp_title_required' }
  if (title.length > 120) return { ok: false, error: 'opp_title_too_long' }
  const kind = OPP_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_opp_kind' }
  const source = OPP_SOURCES.find((s) => s === input.source)
  if (!source) return { ok: false, error: 'bad_opp_source' }

  // "$4,500.50" → "4500.50". A comma is accepted only as a thousands mark.
  const typed = String(input.estimated_value ?? '').trim().replace(/^\$\s*/, '')
  let estimated_value: number | null = null
  if (typed !== '') {
    if (typed.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(typed)) return { ok: false, error: 'bad_value' }
    const plain = typed.replace(/,/g, '')
    if (!DOLLARS.test(plain)) return { ok: false, error: 'bad_value' }
    estimated_value = Number(plain)
  }

  const day = String(input.expected_on ?? '').trim()
  if (day !== '' && (!isYmd(day) || day < '2000-01-01' || day > '2100-12-31')) return { ok: false, error: 'bad_expected_date' }

  return { ok: true, value: { title, kind, source, estimated_value, expected_on: day === '' ? null : day } }
}

export type LostReasonError = 'lost_reason_required' | 'lost_reason_too_long'

export function cleanLostReason(input: string): { ok: true; value: string } | { ok: false; error: LostReasonError } {
  const reason = String(input ?? '').trim()
  if (reason === '') return { ok: false, error: 'lost_reason_required' }
  if (reason.length > 300) return { ok: false, error: 'lost_reason_too_long' }
  return { ok: true, value: reason }
}

// ── Who may act ─────────────────────────────────────────────────────────────

/** Edit, move, win, lose or take an opportunity: its owner, anyone when nobody has it or its owner left, or a manager. */
export function mayActOnOpportunity(a: {
  ownerId: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): boolean {
  return a.canManage || a.ownerId === a.userId || isUnassigned(a.ownerId, a.activeStaff)
}

/**
 * Why a person may NOT act on an opportunity, or null when they may. In this
 * order: it is won or lost ('opp_closed'); it is not in the stage, or with
 * the person, the page showed ('opp_changed' — a stale page never acts, a
 * manager's included); it is someone else's ('not_allowed').
 */
export function opportunityRefusal(a: {
  stage: string
  ownerId: string | null
  /** What the page the person pressed the button on showed. */
  expectedStage: string
  expectedOwnerId: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): 'opp_closed' | 'opp_changed' | 'not_allowed' | null {
  if (!isOpenStage(a.stage)) return 'opp_closed'
  if (a.stage !== a.expectedStage || a.ownerId !== a.expectedOwnerId) return 'opp_changed'
  return mayActOnOpportunity(a) ? null : 'not_allowed'
}

// ── The Pipeline ────────────────────────────────────────────────────────────

/** Dollars as whole cents: sums are added as integers, never as floats. */
export function cents(value: number | null): number {
  return value == null ? 0 : Math.round(value * 100)
}

type Card = { stage: string; estimated_value: number | null; expected_on: string | null; created_at: string }

/** Soonest expected first; the ones with no day after them, oldest first. */
function byExpected(a: Card, b: Card): number {
  if (a.expected_on !== b.expected_on) {
    if (a.expected_on === null) return 1
    if (b.expected_on === null) return -1
    return a.expected_on < b.expected_on ? -1 : 1
  }
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
}

export type PipelineColumn<T> = { stage: OpenStage; rows: T[]; count: number; valueCents: number }

/** One column per open stage, in order; won and lost rows are left out. */
export function pipelineColumns<T extends Card>(rows: ReadonlyArray<T>): PipelineColumn<T>[] {
  return OPEN_STAGES.map((stage) => {
    const mine = rows.filter((r) => r.stage === stage).sort(byExpected)
    return { stage, rows: mine, count: mine.length, valueCents: mine.reduce((n, r) => n + cents(r.estimated_value), 0) }
  })
}

/**
 * Whose, and which kind. 'mine' = what this person has AND what nobody has
 * (or whose owner left), so an opportunity nobody has is always on someone's
 * screen. 'all' is for a person with 'clienteling.manage' — the page decides.
 */
export function pipelineFilter<T extends { owner_id: string | null; kind: string }>(
  rows: ReadonlyArray<T>,
  a: { who: 'mine' | 'all'; kind: string; userId: string; activeStaff: ReadonlySet<string> },
): T[] {
  return rows.filter(
    (r) =>
      (a.kind === '' || r.kind === a.kind) &&
      (a.who === 'all' || r.owner_id === a.userId || isUnassigned(r.owner_id, a.activeStaff)),
  )
}

/** My open opportunities with no open follow-up about them. */
export function needsNextStep<T extends { id: string; stage: string; owner_id: string | null }>(
  rows: ReadonlyArray<T>,
  withOpenFollowup: ReadonlySet<string>,
  userId: string,
): T[] {
  return rows.filter((r) => isOpenStage(r.stage) && r.owner_id === userId && !withOpenFollowup.has(r.id))
}

export type OwnerTotal = { open: number; valueCents: number }

/** Open opportunities per owner id, and the ones nobody has. */
export function ownerTotals(
  rows: ReadonlyArray<{ stage: string; owner_id: string | null; estimated_value: number | null }>,
): { byOwner: Map<string, OwnerTotal>; nobody: OwnerTotal } {
  const byOwner = new Map<string, OwnerTotal>()
  const nobody: OwnerTotal = { open: 0, valueCents: 0 }
  for (const r of rows) {
    if (!isOpenStage(r.stage)) continue
    const line = r.owner_id === null ? nobody : byOwner.get(r.owner_id) ?? { open: 0, valueCents: 0 }
    line.open += 1
    line.valueCents += cents(r.estimated_value)
    if (r.owner_id !== null) byOwner.set(r.owner_id, line)
  }
  return { byOwner, nobody }
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/clienteling/opportunities.test.ts`
Expected: PASS, every test. (If `'4,50'` or `'.'` is not refused, the comma / digits check is wrong — fix the code, not the test.)

- [ ] **Step 5: Lint, type check, commit**

```bash
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/opportunities.ts src/lib/clienteling/opportunities.test.ts
git commit -m "Sales CRM phase 4: the opportunity rules and their tests

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts` (the Spanish file is typed against the English one: same key tree, or the type check fails)

Both files are very large. Find each place with Grep and read only that range. The Sales CRM block starts at `  clienteling: {` (near line 11180 in `en.ts`); the menu words are in `nav` (grep `crmTeam`).

- [ ] **Step 1: The menu word.** Next to `crmTeam` in `nav`:

EN: `crmPipeline: 'Pipeline',`
ES: `crmPipeline: 'Oportunidades',`

- [ ] **Step 2: Two new blocks inside `clienteling`,** after the `team: { … },` block:

EN:

```ts
    opportunities: {
      title: 'Opportunities',
      help: 'What this customer is shopping for.',
      empty: 'No open opportunities.',
      add: 'Add opportunity',
      what: 'What they are looking for',
      whatPlaceholder: 'Engagement ring, oval, about 1.5 ct',
      kind: 'Kind',
      kinds: { bridal: 'Bridal', custom: 'Custom piece', timepiece: 'Watch', other: 'Other' },
      source: 'How they came',
      sources: {
        walk_in: 'Walked in',
        phone: 'Phone',
        website: 'Website',
        referral: 'Referral',
        ring_builder: 'Ring builder',
        other: 'Other',
      },
      value: 'Estimated value (optional)',
      expectedOn: 'Expected by (optional)',
      owner: 'Whose it is',
      me: 'Me',
      nobody: 'Nobody yet',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      edit: 'Edit',
      stages: {
        new: 'New',
        contacted: 'Contacted',
        appointment: 'Appointment set',
        quoted: 'Quote given',
        won: 'Won',
        lost: 'Lost',
      },
      moveTo: 'Move to',
      move: 'Move',
      won: 'Won',
      lost: 'Lost',
      quoteLink: 'Which custom quote? (optional)',
      wonLink: 'What did it become? (optional)',
      linkNone: 'Nothing to link',
      linkSale: 'Sale {n}',
      linkLayaway: 'Layaway {n}',
      linkQuote: 'Custom quote {n}',
      linksLoading: 'Loading…',
      linksFailed: 'The sales, layaways and quotes could not be loaded. You can still save without one.',
      confirmWon: 'Mark as won',
      lostReason: 'Why it was lost',
      lostReasonPlaceholder: 'Bought elsewhere; over budget; changed their mind',
      confirmLost: 'Mark as lost',
      takeIt: 'Take it',
      give: 'Give to',
      giveTo: 'Give it to',
      confirmGive: 'Give',
      unowned: 'Nobody has it',
      expected: 'by {date}',
      nextFollowup: 'Next follow-up {date}',
      noNextStep: 'No follow-up planned',
      finished: 'Won and lost',
      lostBecause: 'Lost: {reason}',
      lostCustomerDeleted: 'the customer was deleted',
      cannotGive: 'You can give it to yourself, to nobody or to the customer\'s salesperson.',
      notYours: 'This opportunity belongs to someone else.',
    },
    pipeline: {
      title: 'Pipeline',
      subtitle: 'Open opportunities, by stage.',
      showOpen: 'Open',
      showWon: 'Won',
      showLost: 'Lost',
      mine: 'Mine and nobody\'s',
      everyone: 'Everyone',
      allKinds: 'Every kind',
      emptyColumn: 'Nothing here.',
      emptyClosed: 'Nothing yet.',
      closedShowing: 'The latest {n}.',
      total: 'Total',
    },
```

ES:

```ts
    opportunities: {
      title: 'Oportunidades',
      help: 'Lo que este cliente está buscando.',
      empty: 'No hay oportunidades abiertas.',
      add: 'Agregar oportunidad',
      what: 'Qué está buscando',
      whatPlaceholder: 'Anillo de compromiso, ovalado, cerca de 1.5 ct',
      kind: 'Tipo',
      kinds: { bridal: 'Compromiso y boda', custom: 'Pieza personalizada', timepiece: 'Reloj', other: 'Otro' },
      source: 'Cómo llegó',
      sources: {
        walk_in: 'Vino a la tienda',
        phone: 'Teléfono',
        website: 'Sitio web',
        referral: 'Recomendación',
        ring_builder: 'Diseñador de anillos',
        other: 'Otro',
      },
      value: 'Valor estimado (opcional)',
      expectedOn: 'Para cuándo (opcional)',
      owner: 'De quién es',
      me: 'Yo',
      nobody: 'Nadie todavía',
      save: 'Guardar',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      edit: 'Editar',
      stages: {
        new: 'Nueva',
        contacted: 'Contactado',
        appointment: 'Cita fijada',
        quoted: 'Cotización dada',
        won: 'Ganada',
        lost: 'Perdida',
      },
      moveTo: 'Mover a',
      move: 'Mover',
      won: 'Ganada',
      lost: 'Perdida',
      quoteLink: '¿Cuál cotización personalizada? (opcional)',
      wonLink: '¿En qué se convirtió? (opcional)',
      linkNone: 'Nada que enlazar',
      linkSale: 'Venta {n}',
      linkLayaway: 'Apartado {n}',
      linkQuote: 'Cotización personalizada {n}',
      linksLoading: 'Cargando…',
      linksFailed: 'No se pudieron cargar las ventas, apartados y cotizaciones. Puede guardar sin enlazar ninguna.',
      confirmWon: 'Marcar como ganada',
      lostReason: 'Por qué se perdió',
      lostReasonPlaceholder: 'Compró en otro lugar; fuera de presupuesto; cambió de idea',
      confirmLost: 'Marcar como perdida',
      takeIt: 'Tomarla',
      give: 'Dar a',
      giveTo: 'Dársela a',
      confirmGive: 'Dar',
      unowned: 'Nadie la tiene',
      expected: 'para el {date}',
      nextFollowup: 'Próximo seguimiento {date}',
      noNextStep: 'Sin seguimiento planeado',
      finished: 'Ganadas y perdidas',
      lostBecause: 'Perdida: {reason}',
      lostCustomerDeleted: 'el cliente fue eliminado',
      cannotGive: 'Puede dársela a usted, a nadie o al vendedor del cliente.',
      notYours: 'Esta oportunidad es de otra persona.',
    },
    pipeline: {
      title: 'Oportunidades',
      subtitle: 'Oportunidades abiertas, por etapa.',
      showOpen: 'Abiertas',
      showWon: 'Ganadas',
      showLost: 'Perdidas',
      mine: 'Mías y de nadie',
      everyone: 'Todos',
      allKinds: 'Todos los tipos',
      emptyColumn: 'Nada aquí.',
      emptyClosed: 'Nada todavía.',
      closedShowing: 'Las últimas {n}.',
      total: 'Total',
    },
```

Check the Spanish against the app's own words before you save it: "apartado" (grep how `es.ts` names a layaway), "cotización personalizada" (the custom-quote module's title), "seguimiento" (the `clienteling.followups` block), "vendedor" (the `clienteling.salesperson` block). Use the app's word where it differs and say so in your report.

- [ ] **Step 3: Additions to blocks that exist.**

In `clienteling.followups` add:

EN:
```ts
      about: 'About (optional)',
      aboutNone: 'Nothing in particular',
      forOpportunity: 'For: {title}',
```
ES:
```ts
      about: 'Sobre (opcional)',
      aboutNone: 'Nada en particular',
      forOpportunity: 'Para: {title}',
```

In `clienteling.myDay` add:

EN:
```ts
      needsStep: 'Opportunities with no next step',
      needsStepHelp: 'Open opportunities of yours with no follow-up planned.',
      planStep: 'Plan a follow-up',
```
ES:
```ts
      needsStep: 'Oportunidades sin próximo paso',
      needsStepHelp: 'Oportunidades abiertas suyas sin un seguimiento planeado.',
      planStep: 'Planear un seguimiento',
```

In `clienteling.team` add:

EN:
```ts
      opportunities: 'Open opportunities',
      pipelineValue: 'Estimated value',
      unownedOpportunities: 'Opportunities nobody has: {n} ({value})',
      pipelineLink: 'Open the Pipeline',
```
ES:
```ts
      opportunities: 'Oportunidades abiertas',
      pipelineValue: 'Valor estimado',
      unownedOpportunities: 'Oportunidades que nadie tiene: {n} ({value})',
      pipelineLink: 'Abrir Oportunidades',
```

and change `clienteling.team.moved` so it is still true (a reassign now moves opportunities too):

EN: `moved: 'Reassigned: {n} customer(s), with every open follow-up and opportunity that person had.',`
ES: the same sentence in the file's own wording, adding "y oportunidad".

In `clienteling.timeline.sources` add — EN `opportunity: 'opportunities',` — ES `opportunity: 'oportunidades',`

In `clienteling.timeline.events` add:

EN:
```ts
        opportunity_opened: 'Opportunity opened',
        opportunity_moved: 'Opportunity moved',
        opportunity_won: 'Opportunity won',
        opportunity_lost: 'Opportunity lost',
```
ES:
```ts
        opportunity_opened: 'Oportunidad abierta',
        opportunity_moved: 'Oportunidad movida',
        opportunity_won: 'Oportunidad ganada',
        opportunity_lost: 'Oportunidad perdida',
```

In `clienteling.timeline` (beside `by:`) add — EN `stageMove: '{from} → {to}',` — ES `stageMove: '{from} → {to}',`

In `clienteling.errors` add:

EN:
```ts
      opp_title_required: 'Say what they are looking for.',
      opp_title_too_long: 'That is too long: 120 characters at most.',
      bad_opp_kind: 'Choose a kind.',
      bad_opp_source: 'Choose how they came.',
      bad_value: 'The estimated value must be dollars and cents, like 4500 or 4500.50.',
      bad_expected_date: 'That is not a real day.',
      bad_stage: 'It cannot be moved there.',
      lost_reason_required: 'Say why it was lost.',
      lost_reason_too_long: 'The reason is too long: 300 characters at most.',
      opp_closed: 'This opportunity is already won or lost. Reload the page.',
      opp_changed: 'Someone changed this opportunity while your page was open. Reload the page.',
      bad_link: 'That sale, layaway or quote is not this customer\'s.',
      bad_opportunity: 'That opportunity is closed, or is not this customer\'s. Reload the page.',
```
ES:
```ts
      opp_title_required: 'Diga qué está buscando.',
      opp_title_too_long: 'Es demasiado largo: 120 caracteres como máximo.',
      bad_opp_kind: 'Elija un tipo.',
      bad_opp_source: 'Elija cómo llegó.',
      bad_value: 'El valor estimado debe ser en dólares y centavos, como 4500 o 4500.50.',
      bad_expected_date: 'Ese no es un día real.',
      bad_stage: 'No se puede mover ahí.',
      lost_reason_required: 'Diga por qué se perdió.',
      lost_reason_too_long: 'La razón es demasiado larga: 300 caracteres como máximo.',
      opp_closed: 'Esta oportunidad ya está ganada o perdida. Recargue la página.',
      opp_changed: 'Alguien cambió esta oportunidad mientras su página estaba abierta. Recargue la página.',
      bad_link: 'Esa venta, apartado o cotización no es de este cliente.',
      bad_opportunity: 'Esa oportunidad está cerrada o no es de este cliente. Recargue la página.',
```

- [ ] **Step 4: Type check and commit**

```bash
npm run typecheck
npx eslint src/lib/i18n/en.ts src/lib/i18n/es.ts
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 4: the words (EN + ES)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: clean. (`timeline.sources.opportunity` is not read by code until Task 9; that is fine.)

---
### Task 4: Server reads

**Files:**
- Create: `src/lib/clienteling/opportunities-server.ts`
- Modify: `src/lib/clienteling/followups-server.ts` (a follow-up's opportunity; the team's opportunity totals)

Read `src/lib/clienteling/followups-server.ts` in full first: the new file is written in its image (service role, `allRows`, `chunks`, a failed read throws). Check every column named below against `src/types/database.ts` (grep the table's `Row:` block; never read that file whole) — where the real column differs (for example a quote's number or total), use the real one and report it.

- [ ] **Step 1: Write `src/lib/clienteling/opportunities-server.ts`**

```ts
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadStaffOptions, namesOf, type StaffOption } from './server'
import { shopToday } from './followups-server'
import { CLOSED_LIST_MAX, needsNextStep, type OppKind, type OppSource, type OppStage } from './opportunities'

/**
 * Opportunity reads (patches/0247; CLAUDE.md rule 68). customer_opportunities
 * has RLS on and NO policy: every function here uses the service role and is
 * called ONLY after the caller checked 'clienteling.use' and that the store
 * has the CRM on. Every query filters tenant_id. A failed read throws —
 * never "no opportunities". `loadOpportunityLinks` is the exception to the
 * service role: it reads sales, layaways and quotes with the PERSON's own
 * client, so it never lists what their sign-in could not open.
 */

export type OpportunityView = {
  id: string
  customer_id: string
  customer_name: string
  title: string
  kind: OppKind
  stage: OppStage
  estimated_value: number | null
  /** The shop's day, YYYY-MM-DD. */
  expected_on: string | null
  owner_id: string | null
  owner_name: string | null
  source: OppSource
  lost_reason: string | null
  closed_at: string | null
  created_at: string
  /** The day of the earliest open follow-up about it, or null. */
  next_followup_on: string | null
}

type Raw = {
  id: string
  customer_id: string
  title: string
  kind: string
  stage: string
  estimated_value: number | null
  expected_on: string | null
  owner_id: string | null
  source: string
  lost_reason: string | null
  closed_at: string | null
  created_at: string
}

const COLS = 'id, customer_id, title, kind, stage, estimated_value, expected_on, owner_id, source, lost_reason, closed_at, created_at'

/** The earliest open follow-up day per opportunity. */
async function nextFollowups(tenantId: string, ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const admin = createAdminClient()
  for (const part of chunks([...ids], 100)) {
    const { data, error } = await admin
      .from('customer_followups')
      .select('opportunity_id, due_on')
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .in('opportunity_id', part)
      .order('due_on')
    if (error) throw new Error(`clienteling opportunities: follow-ups not read (${error.message})`)
    for (const f of data ?? []) {
      if (!f.opportunity_id) continue
      const had = out.get(f.opportunity_id)
      if (!had || f.due_on < had) out.set(f.opportunity_id, f.due_on)
    }
  }
  return out
}

/** Adds the customer's name, the owner's name and the next follow-up day. */
async function withPeople(tenantId: string, rows: ReadonlyArray<Raw>): Promise<OpportunityView[]> {
  if (rows.length === 0) return []
  const admin = createAdminClient()
  const customers = new Map<string, string>()
  for (const part of chunks([...new Set(rows.map((r) => r.customer_id))], 100)) {
    const { data, error } = await admin.from('customers').select('id, first_name, last_name').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling opportunities: customers not read (${error.message})`)
    for (const c of data ?? []) customers.set(c.id, [c.first_name, c.last_name].filter(Boolean).join(' ') || '—')
  }
  const [names, next] = await Promise.all([
    namesOf([...new Set(rows.map((r) => r.owner_id).filter((x): x is string => !!x))]),
    nextFollowups(tenantId, rows.filter((r) => r.closed_at === null).map((r) => r.id)),
  ])
  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    customer_name: customers.get(r.customer_id) ?? '—',
    title: r.title,
    kind: r.kind as OppKind,
    stage: r.stage as OppStage,
    estimated_value: r.estimated_value == null ? null : Number(r.estimated_value),
    expected_on: r.expected_on,
    owner_id: r.owner_id,
    owner_name: r.owner_id ? names.get(r.owner_id) ?? '—' : null,
    source: r.source as OppSource,
    lost_reason: r.lost_reason,
    closed_at: r.closed_at,
    created_at: r.created_at,
    next_followup_on: next.get(r.id) ?? null,
  }))
}

async function openOpportunities(tenantId: string): Promise<Raw[]> {
  return allRows<Raw>('clienteling_opportunities', (lo, hi) =>
    createAdminClient()
      .from('customer_opportunities')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .is('closed_at', null)
      .order('created_at')
      .order('id')
      .range(lo, hi),
  )
}

export type CustomerOpportunities = { today: string; open: OpportunityView[]; recent: OpportunityView[]; staff: StaffOption[] }

/** One customer's opportunities: every open one (anyone's) and the last ten won or lost. */
export async function loadCustomerOpportunities(tenantId: string, customerId: string): Promise<CustomerOpportunities> {
  const admin = createAdminClient()
  const [today, staff, open, recent] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    admin.from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).is('closed_at', null).order('created_at').order('id'),
    admin.from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(10),
  ])
  if (open.error || recent.error) throw new Error(`clienteling opportunities: not read (${(open.error ?? recent.error)!.message})`)
  return {
    today,
    staff,
    open: await withPeople(tenantId, (open.data ?? []) as Raw[]),
    recent: await withPeople(tenantId, (recent.data ?? []) as Raw[]),
  }
}

export type Pipeline = { today: string; open: OpportunityView[]; staff: StaffOption[] }

/** Every open opportunity of the store. The page filters to "mine" with the pure pipelineFilter. */
export async function loadPipeline(tenantId: string): Promise<Pipeline> {
  const [today, staff, open] = await Promise.all([shopToday(tenantId), loadStaffOptions(tenantId), openOpportunities(tenantId)])
  return { today, staff, open: await withPeople(tenantId, open) }
}

/** The latest won or lost opportunities (CLOSED_LIST_MAX of them). `onlyOwner` = a person's own (someone without 'clienteling.manage'). */
export async function loadClosedOpportunities(
  tenantId: string,
  stage: 'won' | 'lost',
  onlyOwner: string | null,
): Promise<OpportunityView[]> {
  let q = createAdminClient().from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('stage', stage)
  if (onlyOwner !== null) q = q.eq('owner_id', onlyOwner)
  const { data, error } = await q.order('closed_at', { ascending: false }).limit(CLOSED_LIST_MAX)
  if (error) throw new Error(`clienteling opportunities: closed not read (${error.message})`)
  return withPeople(tenantId, (data ?? []) as Raw[])
}

/** My day: this person's open opportunities with no open follow-up about them. */
export async function loadNeedsNextStep(tenantId: string, userId: string): Promise<OpportunityView[]> {
  const mine = await allRows<Raw>('clienteling_my_opportunities', (lo, hi) =>
    createAdminClient()
      .from('customer_opportunities')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('owner_id', userId)
      .is('closed_at', null)
      .order('created_at')
      .order('id')
      .range(lo, hi),
  )
  if (mine.length === 0) return []
  const next = await nextFollowups(tenantId, mine.map((r) => r.id))
  return withPeople(tenantId, needsNextStep(mine, new Set(next.keys()), userId))
}

/** For the Sales team page: the stage, owner and value of every open opportunity. */
export async function openOpportunityFacts(
  tenantId: string,
): Promise<{ stage: string; owner_id: string | null; estimated_value: number | null }[]> {
  const rows = await openOpportunities(tenantId)
  return rows.map((r) => ({ stage: r.stage, owner_id: r.owner_id, estimated_value: r.estimated_value == null ? null : Number(r.estimated_value) }))
}

export type LinkChoice = { id: string; number: string; amount: number | null }
export type OpportunityLinks = { sales: LinkChoice[]; layaways: LinkChoice[]; quotes: LinkChoice[] }

/**
 * What an opportunity can be tied to: this customer's latest sales, layaways
 * and custom quotes. Read with the PERSON's own client (RLS as on the
 * screens) and only for the modules the store has. Throws on a failed read.
 */
export async function loadOpportunityLinks(a: {
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
  modules: { repair: boolean; retail: boolean }
}): Promise<OpportunityLinks> {
  const { supabase, tenantId: t, customerId: c } = a
  const out: OpportunityLinks = { sales: [], layaways: [], quotes: [] }
  const num = (v: unknown): number | null => (v == null ? null : Number(v))
  if (a.modules.retail) {
    const [sales, layaways] = await Promise.all([
      supabase
        .from('sales')
        .select('id, sale_number, total')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .not('completed_at', 'is', null)
        .is('voided_at', null)
        .order('completed_at', { ascending: false })
        .limit(10),
      supabase
        .from('layaways')
        .select('id, layaway_number, total_due')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('cancelled_at', null)
        .order('created_at', { ascending: false })
        .limit(10),
    ])
    if (sales.error || layaways.error) throw new Error(`clienteling links: not read (${(sales.error ?? layaways.error)!.message})`)
    out.sales = (sales.data ?? []).map((r) => ({ id: r.id, number: String(r.sale_number ?? ''), amount: num(r.total) }))
    out.layaways = (layaways.data ?? []).map((r) => ({ id: r.id, number: String(r.layaway_number ?? ''), amount: num(r.total_due) }))
  }
  if (a.modules.repair) {
    const quotes = await supabase
      .from('custom_quotes')
      .select('id, quote_number, price_total')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .order('created_at', { ascending: false })
      .limit(10)
    if (quotes.error) throw new Error(`clienteling links: quotes not read (${quotes.error.message})`)
    out.quotes = (quotes.data ?? []).map((r) => ({ id: r.id, number: String(r.quote_number ?? ''), amount: num(r.price_total) }))
  }
  return out
}
```

If `custom_quotes` or `layaways` soft-deletes with a `deleted_at` column, add `.is('deleted_at', null)` to that query. If a custom quote is NOT under the repair module in this app (check how `src/lib/clienteling/timeline-server.ts` gates its `quote` source), gate the quotes here the same way.

- [ ] **Step 2: `followups-server.ts` — a follow-up knows its opportunity**

  - `COLS` gains `opportunity_id` (append `, opportunity_id`).
  - `Raw` gains `opportunity_id: string | null`.
  - `FollowupView` gains:

```ts
  /** The opportunity this follow-up is about, when it was made for one. */
  opportunity_id: string | null
  opportunity_title: string | null
```

  - In `withPeople`, after the customers are read and before the `return`, read the titles (one query per 100 ids, tenant filter, a failed read throws):

```ts
  const titles = new Map<string, string>()
  for (const part of chunks([...new Set(rows.map((r) => r.opportunity_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('customer_opportunities').select('id, title').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling opportunities: titles not read (${error.message})`)
    for (const o of data ?? []) titles.set(o.id, o.title)
  }
```

  and in the returned object: `opportunity_id: r.opportunity_id, opportunity_title: r.opportunity_id ? titles.get(r.opportunity_id) ?? null : null,`

- [ ] **Step 3: `followups-server.ts` — the team's opportunity totals**

  - Import: `import { openOpportunityFacts } from './opportunities-server'` and `import { ownerTotals, type OwnerTotal } from './opportunities'`. (`opportunities-server.ts` imports `shopToday` from this file: a cycle between two modules that only call each other's functions at run time is fine in this codebase — but if the type check or the build complains, move `shopToday` into `./server` and re-export it here; report it.)
  - `Team` gains:

```ts
  /** Open opportunities per person id (people who left included), and the ones nobody has. */
  opportunities: Record<string, OwnerTotal>
  opportunitiesNobody: OwnerTotal
```

  - In `loadTeam`, add `openOpportunityFacts(tenantId)` to the `Promise.all` (call the result `facts`), then:

```ts
  const totals = ownerTotals(facts)
```

  and in the returned object: `opportunities: Object.fromEntries(totals.byOwner), opportunitiesNobody: totals.nobody,`

  - "No longer on the sales team" must also list a person who holds ONLY open opportunities. After `const summary = teamSummary(...)`, widen `left`:

```ts
  const activeIds = new Set(staff.map((s) => s.id))
  const leftIds = new Set(summary.left.map((l) => l.id))
  const extraLeft = [...totals.byOwner.keys()].filter((id) => !activeIds.has(id) && !leftIds.has(id)).sort()
  const left = [...summary.left, ...extraLeft.map((id) => ({ id, customers: 0, open: 0 }))]
```

  and use `left` (not `summary.left`) for `leftNames` and the returned `left`. (`activeStaff` already exists a few lines below in that function: reuse one set, do not declare two.)

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/opportunities-server.ts src/lib/clienteling/followups-server.ts
git commit -m "Sales CRM phase 4: server reads (opportunities, the Pipeline, a follow-up's opportunity, the team's totals)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: all clean. (`Team` gained two required fields: `team/content.tsx` only reads the object, so nothing else changes yet.)

---

### Task 5: Server writes and actions

**Files:**
- Create: `src/lib/clienteling/opportunity-writes.ts`, `src/app/(staff)/clienteling/opportunity-actions.ts`
- Modify: `src/app/(staff)/clienteling/actions.ts` (`addFollowupAction` takes an opportunity)

Read first, in full: `src/lib/clienteling/followup-writes.ts` and `src/app/(staff)/clienteling/actions.ts`. Every action below has the same shape as those: `clientelingScope()` → shapes checked → the record read IN THIS STORE → the pure rule → a CONDITIONAL update → audit → `revalidatePath`.

- [ ] **Step 1: Write `src/lib/clienteling/opportunity-writes.ts`**

```ts
import 'server-only'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { isOpenStage, opportunityRefusal } from './opportunities'
import { isUuid, staffIds, type ClientelingScope } from './followup-writes'

/**
 * How an opportunity is checked and written (patches/0247; CLAUDE.md rule
 * 68) — the mirror of followup-writes.ts. Every action reads the row, asks
 * the pure `opportunityRefusal`, and writes with a CONDITIONAL update on the
 * stage and owner it just read (which are the ones the page showed), so two
 * people acting at once never overwrite each other and a stale page never
 * acts. `updated_by` is set on every write: the database's events trigger
 * and its closing stamp read it.
 */

type Who = Pick<ClientelingScope, 'tenantId' | 'userId' | 'canManage' | 'admin'>

/** What the page the person pressed the button on showed. */
export type OppExpected = { stage: string; ownerId: string | null }

/** An OPEN opportunity of this store, still as the page showed it, that the person may act on — or why not. */
export async function actableOpportunity(s: Who, opportunityId: string, expected: OppExpected) {
  if (!isUuid(opportunityId)) return { ok: false as const, error: 'not_found' as const }
  if (typeof expected?.stage !== 'string' || (expected.ownerId !== null && !isUuid(expected.ownerId))) {
    return { ok: false as const, error: 'failed' as const }
  }
  const { data: o, error } = await s.admin
    .from('customer_opportunities')
    .select('id, customer_id, stage, owner_id, title')
    .eq('id', opportunityId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!o) return { ok: false as const, error: 'not_found' as const }
  let activeStaff: Set<string>
  try {
    activeStaff = await staffIds(s.tenantId)
  } catch {
    return { ok: false as const, error: 'failed' as const }
  }
  const refused = opportunityRefusal({
    stage: o.stage,
    ownerId: o.owner_id,
    expectedStage: expected.stage,
    expectedOwnerId: expected.ownerId,
    userId: s.userId,
    canManage: s.canManage,
    activeStaff,
  })
  if (refused) return { ok: false as const, error: refused }
  return { ok: true as const, o, activeStaff }
}

export type OppWriteError = 'failed' | 'opp_closed' | 'opp_changed' | 'bad_link' | 'not_staff'

type Patch = Database['public']['Tables']['customer_opportunities']['Update']

/**
 * The one way an open opportunity is changed. `o` is the row
 * `actableOpportunity` just read. A conditional update that lands on no row
 * answers 'opp_closed' or 'opp_changed', never ok. Audited.
 */
export async function writeOpenOpportunity(
  s: Pick<ClientelingScope, 'tenantId' | 'userId' | 'admin'>,
  o: { id: string; stage: string; owner_id: string | null },
  patch: Patch,
): Promise<{ ok: true } | { ok: false; error: OppWriteError }> {
  let q = s.admin
    .from('customer_opportunities')
    .update({ ...patch, updated_by: s.userId })
    .eq('id', o.id)
    .eq('tenant_id', s.tenantId)
    .eq('stage', o.stage)
  q = o.owner_id === null ? q.is('owner_id', null) : q.eq('owner_id', o.owner_id)
  const { data, error } = await q.select('id')
  if (error) {
    // The guard trigger's refusals (patches/0247).
    if (error.message.includes('customer_opportunity_wrong_link')) return { ok: false, error: 'bad_link' }
    if (error.message.includes('customer_opportunity_owner_not_staff')) return { ok: false, error: 'not_staff' }
    if (error.message.includes('customer_opportunity_closed')) return { ok: false, error: 'opp_closed' }
    console.error('[clienteling] write opportunity', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) {
    const { data: now } = await s.admin.from('customer_opportunities').select('stage').eq('id', o.id).eq('tenant_id', s.tenantId).maybeSingle()
    return { ok: false, error: now && isOpenStage(now.stage) ? 'opp_changed' : 'opp_closed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_opportunities',
    recordId: o.id,
    changes: { from_stage: o.stage, from_owner: o.owner_id, ...patch },
  })
  return { ok: true }
}
```

- [ ] **Step 2: Write `src/app/(staff)/clienteling/opportunity-actions.ts`**

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { mayAssignFollowupTo } from '@/lib/clienteling/followups'
import { clientelingScope as scope, isUuid as uuid, staffIds } from '@/lib/clienteling/followup-writes'
import {
  canMoveStage,
  cleanLostReason,
  cleanOpportunity,
  isOpenStage,
  type LostReasonError,
  type OpportunityError,
} from '@/lib/clienteling/opportunities'
import { actableOpportunity, writeOpenOpportunity, type OppWriteError } from '@/lib/clienteling/opportunity-writes'
import { loadOpportunityLinks, type OpportunityLinks } from '@/lib/clienteling/opportunities-server'

/**
 * Opportunities of the Sales CRM (patches/0247; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 *
 * Every action on an EXISTING opportunity takes `expectedStage` and
 * `expectedOwnerId` — what the page showed — and refuses 'opp_closed', then
 * 'opp_changed', then 'not_allowed' before it writes; the write is a
 * conditional update on both (writeOpenOpportunity).
 */

export type OpportunityActionError = 'off' | 'not_found' | 'not_allowed' | 'not_staff' | 'bad_stage' | OppWriteError
type Result<E extends string = never> = { ok: true } | { ok: false; error: OpportunityActionError | E }

type Expected = { opportunityId: string; expectedStage: string; expectedOwnerId: string | null }

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/pipeline')
  revalidatePath('/clienteling/team')
  revalidatePath(`/customers/${customerId}`)
}

export async function addOpportunityAction(input: {
  customerId: string
  title: string
  kind: string
  source: string
  estimated_value: string
  expected_on: string
  ownerId: string | null
}): Promise<Result<OpportunityError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanOpportunity(input)
  if (!clean.ok) return clean
  const owner = input.ownerId
  if (owner !== null && !uuid(owner)) return { ok: false, error: 'not_staff' }

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  // The same rule as a follow-up: yourself, nobody, the customer's salesperson — anyone for a manager.
  if (!mayAssignFollowupTo({ to: owner, userId: s.userId, customerSalesperson: customer.salesperson_id, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  if (owner !== null && owner !== s.userId) {
    try {
      if (!(await staffIds(s.tenantId)).has(owner)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  const { data, error } = await s.admin
    .from('customer_opportunities')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      ...clean.value,
      owner_id: owner,
      created_by: s.userId,
      updated_by: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    if (error?.message.includes('customer_opportunity_owner_not_staff')) return { ok: false, error: 'not_staff' }
    console.error('[clienteling] add opportunity', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_opportunities',
    recordId: data.id,
    changes: { customer_id: customer.id, ...clean.value, owner_id: owner },
  })
  refresh(customer.id)
  return { ok: true }
}

/** What it is, its value and its day — while it is open. */
export async function updateOpportunityAction(
  input: Expected & { title: string; kind: string; source: string; estimated_value: string; expected_on: string },
): Promise<Result<OpportunityError>> {
  const s = await scope()
  if (!s.ok) return s
  const clean = cleanOpportunity(input)
  if (!clean.ok) return clean
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, clean.value)
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** To another OPEN stage. `quoteId` is kept only when it moves to Quote given. */
export async function moveOpportunityAction(input: Expected & { to: string; quoteId: string | null }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!isOpenStage(input.to)) return { ok: false, error: 'bad_stage' }
  if (input.quoteId !== null && !uuid(input.quoteId)) return { ok: false, error: 'bad_link' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  if (!canMoveStage(a.o.stage, input.to)) return { ok: false, error: 'bad_stage' }
  const w = await writeOpenOpportunity(s, a.o, {
    stage: input.to,
    ...(input.to === 'quoted' && input.quoteId ? { custom_quote_id: input.quoteId } : {}),
  })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** Won. The link (a sale, a layaway or a custom quote of this customer) is optional; the database checks it. */
export async function winOpportunityAction(
  input: Expected & { link: { kind: 'sale' | 'layaway' | 'quote'; id: string } | null },
): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const link = input.link
  if (link !== null && (!uuid(link.id) || !['sale', 'layaway', 'quote'].includes(link.kind))) return { ok: false, error: 'bad_link' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, {
    stage: 'won',
    ...(link?.kind === 'sale' ? { won_sale_id: link.id } : {}),
    ...(link?.kind === 'layaway' ? { won_layaway_id: link.id } : {}),
    ...(link?.kind === 'quote' ? { custom_quote_id: link.id } : {}),
  })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** Lost, with the reason. */
export async function loseOpportunityAction(input: Expected & { reason: string }): Promise<Result<LostReasonError>> {
  const s = await scope()
  if (!s.ok) return s
  const reason = cleanLostReason(input.reason)
  if (!reason.ok) return reason
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, { stage: 'lost', lost_reason: reason.value })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/**
 * Give an opportunity to a person (or to nobody). Taking one for yourself
 * needs only that you may act on it; giving it to someone else needs
 * 'clienteling.manage'.
 */
export async function assignOpportunityAction(input: Expected & { toUserId: string | null }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  if (to !== s.userId && !s.canManage) return { ok: false, error: 'not_allowed' }
  if (to !== null && to !== s.userId && !a.activeStaff.has(to)) return { ok: false, error: 'not_staff' }
  if (to === a.o.owner_id) return { ok: true }
  const w = await writeOpenOpportunity(s, a.o, { owner_id: to })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** The customer's latest sales, layaways and custom quotes, for the Won / Quote given forms. Reads only. */
export async function loadOpportunityLinksAction(input: {
  customerId: string
}): Promise<{ ok: true; links: OpportunityLinks } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  try {
    const [customer, tenant] = await Promise.all([
      s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).is('deleted_at', null).maybeSingle(),
      s.admin.from('tenants').select('has_repair, has_retail').eq('id', s.tenantId).maybeSingle(),
    ])
    if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
    if (!customer.data) return { ok: false, error: 'not_found' }
    const links = await loadOpportunityLinks({
      supabase: s.supabase,
      tenantId: s.tenantId,
      customerId: customer.data.id,
      modules: { repair: tenant.data.has_repair === true, retail: tenant.data.has_retail === true },
    })
    return { ok: true, links }
  } catch (e) {
    console.error('[clienteling] opportunity links', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
```

If `s.supabase` does not type-check as `SupabaseClient<Database>`, look at how `loadTimelineAction` in `contact-actions.ts` passes it to `loadCustomerTimeline` and do the same.

- [ ] **Step 3: `addFollowupAction` takes an opportunity** — in `src/app/(staff)/clienteling/actions.ts`:

  - The input gains `opportunityId?: string | null` (optional, so the form keeps compiling until Task 6 passes it).
  - `FollowupActionError` gains `| 'bad_opportunity'`.
  - After the staff check and before the insert:

```ts
  const opportunityId = input.opportunityId ?? null
  if (opportunityId !== null) {
    if (!uuid(opportunityId)) return { ok: false, error: 'bad_opportunity' }
    // An OPEN opportunity of THIS customer (the database checks it again).
    const { data: opp, error: oErr } = await s.admin
      .from('customer_opportunities')
      .select('id')
      .eq('id', opportunityId)
      .eq('tenant_id', s.tenantId)
      .eq('customer_id', customer.id)
      .is('closed_at', null)
      .maybeSingle()
    if (oErr) return { ok: false, error: 'failed' }
    if (!opp) return { ok: false, error: 'bad_opportunity' }
  }
```

  - The insert gains `opportunity_id: opportunityId,`; when the insert's error message contains `customer_followup_wrong_opportunity`, answer `bad_opportunity` instead of `failed`; the audit row's `changes` gains `opportunity_id: opportunityId`.
  - `refresh()` in that file gains `revalidatePath('/clienteling/pipeline')` (a follow-up about an opportunity changes its card's "next follow-up").

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling "src/app/(staff)/clienteling"
npm run typecheck
git add src/lib/clienteling/opportunity-writes.ts "src/app/(staff)/clienteling/opportunity-actions.ts" "src/app/(staff)/clienteling/actions.ts"
git commit -m "Sales CRM phase 4: opportunity actions (add, edit, move, win, lose, give); a follow-up about an opportunity

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Check your finished files against each of these and say so in your report: every action starts with `scope()` before any service-role read; every query filters `tenant_id`; every id from the browser is shape-checked and looked up in THIS store; no action writes an opportunity except through `writeOpenOpportunity` (or the one insert); `updated_by` is on every write; each error code returned has a word in `t.clienteling.errors` (`not_allowed` is worded by the screens).

---
### Task 6: Opportunities on the customer's tab

**Files:**
- Create: `src/components/clienteling/OpportunityForm.tsx`, `OpportunityCard.tsx`, `CustomerOpportunitiesCard.tsx`
- Modify: `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx`, `CustomerFollowupsCard.tsx`, `AddFollowupForm.tsx`, `FollowupList.tsx`

Read first: `AddFollowupForm.tsx`, `FollowupList.tsx`, `CustomerFollowupsCard.tsx`, `CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx` (the new components copy their classes, their error handling and their `router.refresh()`), and the DESIGN SYSTEM section of CLAUDE.md (tokens only, `rounded-xl` cards, gold primary button, no new colors, CSS-only motion).

- [ ] **Step 1: `src/components/clienteling/OpportunityForm.tsx`** — add one, or edit an open one.

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { mayAssignFollowupTo } from '@/lib/clienteling/followups'
import { OPP_KINDS, OPP_SOURCES } from '@/lib/clienteling/opportunities'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { addOpportunityAction, updateOpportunityAction } from '@/app/(staff)/clienteling/opportunity-actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

/**
 * `editing` = an OPEN opportunity being changed (what it is, value, day);
 * without it the form adds one, and asks whose it is.
 */
export function OpportunityForm({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  staff,
  editing,
  onDone,
}: {
  customerId: string
  userId: string
  canManage: boolean
  /** customers.salesperson_id, or null. Only read when adding. */
  customerSalesperson: string | null
  staff: StaffOption[]
  editing: OpportunityView | null
  /** Saved or cancelled: the caller closes the form. */
  onDone: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const p = c.opportunities
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [v, setV] = useState({
    title: editing?.title ?? '',
    kind: editing?.kind ?? 'bridal',
    source: editing?.source ?? 'walk_in',
    estimated_value: editing?.estimated_value == null ? '' : String(editing.estimated_value),
    expected_on: editing?.expected_on ?? '',
    ownerId: userId,
  })

  // Who this person may give it to: themselves, nobody, the customer's
  // salesperson — the whole list for a manager (the server checks again).
  const people = staff.filter((s) => s.id !== userId && mayAssignFollowupTo({ to: s.id, userId, customerSalesperson, canManage }))

  const save = () =>
    start(async () => {
      const fields = { title: v.title, kind: v.kind, source: v.source, estimated_value: v.estimated_value, expected_on: v.expected_on }
      let r: { ok: true } | { ok: false; error: string }
      try {
        r = editing
          ? await updateOpportunityAction({ opportunityId: editing.id, expectedStage: editing.stage, expectedOwnerId: editing.owner_id, ...fields })
          : await addOpportunityAction({ customerId, ...fields, ownerId: v.ownerId === '' ? null : v.ownerId })
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
        onDone()
      } else {
        // Adding: 'not_allowed' is about who it is FOR. Editing: it is someone else's.
        setError(r.error === 'not_allowed' ? (editing ? p.notYours : p.cannotGive) : errors[r.error] ?? errors.failed)
      }
    })

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-6">
        <label className="text-xs font-semibold text-text-secondary sm:col-span-6">
          {p.what}
          <input className={`${input} mt-1`} value={v.title} maxLength={120} placeholder={p.whatPlaceholder} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {p.kind}
          <select className={`${input} mt-1`} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as typeof v.kind })}>
            {OPP_KINDS.map((k) => (
              <option key={k} value={k}>
                {p.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {p.source}
          <select className={`${input} mt-1`} value={v.source} onChange={(e) => setV({ ...v, source: e.target.value as typeof v.source })}>
            {OPP_SOURCES.map((s) => (
              <option key={s} value={s}>
                {p.sources[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {p.value}
          <input className={`${input} mt-1 font-mono`} inputMode="decimal" value={v.estimated_value} placeholder="0.00" onChange={(e) => setV({ ...v, estimated_value: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-3">
          {p.expectedOn}
          <input type="date" className={`${input} mt-1`} value={v.expected_on} onChange={(e) => setV({ ...v, expected_on: e.target.value })} />
        </label>
        {editing ? null : (
          <label className="text-xs font-semibold text-text-secondary sm:col-span-3">
            {p.owner}
            <select className={`${input} mt-1`} value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}>
              <option value={userId}>{p.me}</option>
              <option value="">{p.nobody}</option>
              {people.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
          disabled={pending || v.title.trim() === ''}
          onClick={save}
        >
          {pending ? p.saving : p.save}
        </button>
        <button type="button" className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50" disabled={pending} onClick={onDone}>
          {p.cancel}
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: `src/components/clienteling/OpportunityCard.tsx`** — one opportunity and everything a person can do to it. Used on the customer's tab and on the Pipeline.

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { isUnassigned } from '@/lib/clienteling/followups'
import { OPEN_STAGES, OPP_LOST_CUSTOMER_DELETED, isOpenStage, mayActOnOpportunity } from '@/lib/clienteling/opportunities'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { OpportunityLinks, OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import {
  assignOpportunityAction,
  loadOpportunityLinksAction,
  loseOpportunityAction,
  moveOpportunityAction,
  winOpportunityAction,
} from '@/app/(staff)/clienteling/opportunity-actions'
import { OpportunityForm } from './OpportunityForm'

type Box = 'move' | 'won' | 'lost' | 'give' | 'edit'
type Answer = { ok: true } | { ok: false; error: string }

const btn = 'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const primary = 'rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
/** The select's value for "give it to nobody". '' = nothing chosen yet. A staff id is a uuid. */
const NOBODY = 'nobody'

export function OpportunityCard({
  o,
  userId,
  canManage,
  staff,
  showCustomer,
  showStage,
}: {
  o: OpportunityView
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  /** The people who can hold an opportunity (also: who is still "active"). */
  staff: StaffOption[]
  /** The Pipeline shows the customer on each card; the customer's own tab does not. */
  showCustomer: boolean
  /** The Pipeline's columns already say the stage. */
  showStage: boolean
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const p = c.opportunities
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [box, setBox] = useState<Box | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [giveTo, setGiveTo] = useState('')
  /** '' = no link; else 'sale:<id>' | 'layaway:<id>' | 'quote:<id>'. */
  const [link, setLink] = useState('')
  const [links, setLinks] = useState<OpportunityLinks | 'loading' | 'failed' | null>(null)

  const activeStaff = new Set(staff.map((s) => s.id))
  const open = isOpenStage(o.stage)
  const mayAct = open && mayActOnOpportunity({ ownerId: o.owner_id, userId, canManage, activeStaff })
  const unowned = isUnassigned(o.owner_id, activeStaff)
  /** What this page shows: the server refuses when it is no longer true. */
  const expected = { opportunityId: o.id, expectedStage: o.stage, expectedOwnerId: o.owner_id }

  const run = (act: () => Promise<Answer>) =>
    start(async () => {
      let r: Answer
      try {
        r = await act()
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        setBox(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
      } else {
        setError(r.error === 'not_allowed' ? p.notYours : errors[r.error] ?? errors.failed)
      }
    })

  const loadLinks = async () => {
    setLinks('loading')
    try {
      const r = await loadOpportunityLinksAction({ customerId: o.customer_id })
      setLinks(r.ok ? r.links : 'failed')
    } catch {
      setLinks('failed')
    }
  }

  const show = (b: Box) => {
    setError(null)
    setLink('')
    setBox(box === b ? null : b)
    // Read once, the first time a form that offers a link is opened.
    if ((b === 'won' || b === 'move') && links === null) void loadLinks()
  }

  const linkValue = (): { kind: 'sale' | 'layaway' | 'quote'; id: string } | null => {
    const [kind, id] = link.split(':')
    return (kind === 'sale' || kind === 'layaway' || kind === 'quote') && id ? { kind, id } : null
  }
  const money = (n: number | null) => (n == null ? '' : ` · ${formatMoney(n)}`)

  /** The link picker. `only` = just the custom quotes (moving to Quote given). */
  const linkPicker = (label: string, only: 'quotes' | 'all') => {
    if (links === null || links === 'loading') return <p className="text-xs text-muted">{p.linksLoading}</p>
    if (links === 'failed') return <p className="text-xs text-warning">{p.linksFailed}</p>
    const sales = only === 'all' ? links.sales : []
    const layaways = only === 'all' ? links.layaways : []
    if (sales.length + layaways.length + links.quotes.length === 0) return null
    return (
      <label className="block text-xs font-semibold text-text-secondary">
        {label}
        <select className={`${input} mt-1`} value={link} onChange={(e) => setLink(e.target.value)}>
          <option value="">{p.linkNone}</option>
          {sales.map((s) => (
            <option key={s.id} value={`sale:${s.id}`}>
              {p.linkSale.replace('{n}', s.number)}
              {money(s.amount)}
            </option>
          ))}
          {layaways.map((l) => (
            <option key={l.id} value={`layaway:${l.id}`}>
              {p.linkLayaway.replace('{n}', l.number)}
              {money(l.amount)}
            </option>
          ))}
          {links.quotes.map((q) => (
            <option key={q.id} value={`quote:${q.id}`}>
              {p.linkQuote.replace('{n}', q.number)}
              {money(q.amount)}
            </option>
          ))}
        </select>
      </label>
    )
  }

  const lostWords = o.lost_reason === OPP_LOST_CUSTOMER_DELETED ? p.lostCustomerDeleted : o.lost_reason

  if (box === 'edit') {
    return (
      <li className="p-3">
        <OpportunityForm customerId={o.customer_id} userId={userId} canManage={canManage} customerSalesperson={null} staff={staff} editing={o} onDone={() => setBox(null)} />
      </li>
    )
  }

  return (
    <li className="space-y-2 p-3 text-sm">
      {showCustomer ? (
        <Link href={`/customers/${o.customer_id}?tab=crm`} className="block font-semibold text-blue hover:underline">
          {o.customer_name}
        </Link>
      ) : null}
      <p className="font-medium text-foreground">{o.title}</p>
      <p className="flex flex-wrap gap-x-2 text-xs text-text-secondary">
        {showStage ? <span className="font-semibold text-navy">{p.stages[o.stage]}</span> : null}
        <span>{p.kinds[o.kind]}</span>
        {o.estimated_value != null ? <span className="font-mono">{formatMoney(o.estimated_value)}</span> : null}
        {o.expected_on ? <span>{p.expected.replace('{date}', o.expected_on)}</span> : null}
        <span>{unowned ? p.unowned : o.owner_name}</span>
      </p>
      {open ? (
        <p className={`text-xs ${o.next_followup_on ? 'text-text-secondary' : 'text-warning'}`}>
          {o.next_followup_on ? p.nextFollowup.replace('{date}', o.next_followup_on) : p.noNextStep}
        </p>
      ) : o.stage === 'lost' && lostWords ? (
        <p className="text-xs text-text-secondary">{p.lostBecause.replace('{reason}', lostWords)}</p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {mayAct ? (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} disabled={pending} onClick={() => show('move')}>
            {p.moveTo}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('won')}>
            {p.won}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('lost')}>
            {p.lost}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('edit')}>
            {p.edit}
          </button>
          {o.owner_id !== userId ? (
            <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignOpportunityAction({ ...expected, toUserId: userId }))}>
              {p.takeIt}
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className={btn} disabled={pending} onClick={() => show('give')}>
              {p.give}
            </button>
          ) : null}
        </div>
      ) : null}

      {box === 'move' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.moveTo}
            <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">—</option>
              {OPEN_STAGES.filter((s) => s !== o.stage).map((s) => (
                <option key={s} value={s}>
                  {p.stages[s]}
                </option>
              ))}
            </select>
          </label>
          {to === 'quoted' ? linkPicker(p.quoteLink, 'quotes') : null}
          <button
            type="button"
            className={primary}
            disabled={pending || to === ''}
            onClick={() => run(() => moveOpportunityAction({ ...expected, to, quoteId: to === 'quoted' ? linkValue()?.id ?? null : null }))}
          >
            {pending ? p.saving : p.move}
          </button>
        </div>
      ) : null}

      {box === 'won' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          {linkPicker(p.wonLink, 'all')}
          <button type="button" className={primary} disabled={pending} onClick={() => run(() => winOpportunityAction({ ...expected, link: linkValue() }))}>
            {pending ? p.saving : p.confirmWon}
          </button>
        </div>
      ) : null}

      {box === 'lost' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.lostReason}
            <textarea className={`${input} mt-1`} rows={2} maxLength={300} value={reason} placeholder={p.lostReasonPlaceholder} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" className={primary} disabled={pending || reason.trim() === ''} onClick={() => run(() => loseOpportunityAction({ ...expected, reason }))}>
            {pending ? p.saving : p.confirmLost}
          </button>
        </div>
      ) : null}

      {box === 'give' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.giveTo}
            <select className={`${input} mt-1`} value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
              <option value="">—</option>
              <option value={NOBODY}>{p.nobody}</option>
              {staff
                .filter((s) => s.id !== o.owner_id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className={primary}
            disabled={pending || giveTo === ''}
            onClick={() => run(() => assignOpportunityAction({ ...expected, toUserId: giveTo === NOBODY ? null : giveTo }))}
          >
            {pending ? p.saving : p.confirmGive}
          </button>
        </div>
      ) : null}
    </li>
  )
}
```

Things this component must keep (check them before you commit): the link picker in the Quote given form offers ONLY custom quotes, and a sale / layaway picked for Won is never sent as `quoteId`; every button that writes is `disabled={pending}`; a closed opportunity shows no button; nothing is fetched until a person opens Move to or Won; there is no `<form>` element (the card sits inside the customer page).

- [ ] **Step 3: `src/components/clienteling/CustomerOpportunitiesCard.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { Plus, Target } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CustomerOpportunities } from '@/lib/clienteling/opportunities-server'
import { OpportunityCard } from './OpportunityCard'
import { OpportunityForm } from './OpportunityForm'

/** The customer's opportunities on their Sales CRM tab: open ones (anyone's), the add form, the last won or lost. */
export function CustomerOpportunitiesCard({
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
  data: CustomerOpportunities
}) {
  const { t } = useI18n()
  const p = t.clienteling.opportunities
  const [adding, setAdding] = useState(false)
  return (
    <section id="crm-opportunities" className="rounded-xl border border-border bg-card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
        <Target size={16} weight="bold" />
        {p.title}
      </h3>
      <p className="mb-3 text-xs text-muted">{p.help}</p>
      <div className="space-y-3">
        {data.open.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.open.map((o) => (
              <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={data.staff} showCustomer={false} showStage />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{p.empty}</p>
        )}
        {adding ? (
          <OpportunityForm customerId={customerId} userId={userId} canManage={canManage} customerSalesperson={customerSalesperson} staff={data.staff} editing={null} onDone={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
            onClick={() => setAdding(true)}
          >
            <Plus size={14} weight="bold" />
            {p.add}
          </button>
        )}
        {data.recent.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{p.finished}</summary>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {data.recent.map((o) => (
                <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={data.staff} showCustomer={false} showStage />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
```

If `Target` is not exported by the installed `@phosphor-icons/react`, use `Crosshair` or `Flag` — one icon, no other change.

- [ ] **Step 4: Mount it.**

  - `CustomerCrmTab.tsx`: add `loadCustomerOpportunities(tenantId, customerId)` to the tab's `Promise.all` (inside the existing try, so a failed read shows `CustomerCrmUnavailable` like the others); pass to the panel a new prop

```tsx
      opportunities={
        <CustomerOpportunitiesCard
          customerId={customerId}
          userId={userId}
          canManage={canManage}
          customerSalesperson={crm.salesperson?.id ?? null}
          data={opportunities}
        />
      }
```

  and give `CustomerFollowupsCard` a new prop `opportunities={opportunities.open.map((o) => ({ id: o.id, title: o.title }))}`.
  - `CustomerCrmPanel.tsx`: a new prop `opportunities: React.ReactNode` (documented like `contact`), rendered between `{contact}` and `{followups}`.

- [ ] **Step 5: A follow-up "about" an opportunity.**

  - `CustomerFollowupsCard.tsx`: accept `opportunities: { id: string; title: string }[]`, give its `<section>` the attribute `id="crm-followups"`, and pass the list to `AddFollowupForm`.
  - `AddFollowupForm.tsx`: accept `opportunities: { id: string; title: string }[]`; `blank` gains `opportunityId: ''`; the save passes `opportunityId: v.opportunityId === '' ? null : v.opportunityId` (and no longer spreads `opportunityId` as a stray field: build the action's input explicitly); when the list is not empty, one more field in the grid, before the note:

```tsx
        {opportunities.length > 0 ? (
          <label className="text-xs font-semibold text-text-secondary sm:col-span-6">
            {f.about}
            <select className={`${input} mt-1`} value={v.opportunityId} onChange={(e) => setV({ ...v, opportunityId: e.target.value })}>
              <option value="">{f.aboutNone}</option>
              {opportunities.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
```

  - `FollowupList.tsx`: where a row prints its title, add under it, when `r.opportunity_title` is set: `<span className="block text-xs text-text-secondary">{f.forOpportunity.replace('{title}', r.opportunity_title)}</span>`.

- [ ] **Step 6: Checks and commit**

```bash
npx eslint src/components/clienteling
npm run typecheck
git add src/components/clienteling/OpportunityForm.tsx src/components/clienteling/OpportunityCard.tsx src/components/clienteling/CustomerOpportunitiesCard.tsx src/components/clienteling/CustomerCrmTab.tsx src/components/clienteling/CustomerCrmPanel.tsx src/components/clienteling/CustomerFollowupsCard.tsx src/components/clienteling/AddFollowupForm.tsx src/components/clienteling/FollowupList.tsx
git commit -m "Sales CRM phase 4: opportunities on the customer's Sales CRM tab; a follow-up about an opportunity

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

No browser, no button pressed: the database is the live shop's.

---

### Task 7: The Pipeline page and its menu link

**Files:**
- Create: `src/app/(staff)/clienteling/pipeline/page.tsx`, `content.tsx`
- Modify: `src/components/layout/Sidebar.tsx`, `src/lib/nav/menu-links.ts`

- [ ] **Step 1: `src/app/(staff)/clienteling/pipeline/page.tsx`**

```tsx
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn, loadStaffOptions } from '@/lib/clienteling/server'
import { OPP_KINDS, pipelineFilter } from '@/lib/clienteling/opportunities'
import { loadClosedOpportunities, loadPipeline, type OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import PipelineContent from './content'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /clienteling/pipeline — open opportunities by stage, and the latest won /
 * lost (patches/0247; rule 68). The store's switch AND 'clienteling.use'.
 * Without 'clienteling.manage' a person sees their own and the ones nobody
 * has; `?who=all` is honored only with it. The address carries the view:
 * `?show=open|won|lost&who=mine|all&kind=<kind>` — every value is checked here.
 */
export default async function PipelinePage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const canManage = ctx.can('clienteling.manage')
  const search = await props.searchParams
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '')
  const show = one(search.show) === 'won' || one(search.show) === 'lost' ? (one(search.show) as 'won' | 'lost') : 'open'
  const who = canManage && one(search.who) === 'all' ? 'all' : 'mine'
  const kind = (OPP_KINDS as ReadonlyArray<string>).includes(one(search.kind)) ? one(search.kind) : ''

  let rows: OpportunityView[]
  let staff: StaffOption[]
  if (show === 'open') {
    const pipeline = await loadPipeline(ctx.tenantId)
    staff = pipeline.staff
    rows = pipelineFilter(pipeline.open, { who, kind, userId: ctx.userId, activeStaff: new Set(staff.map((s) => s.id)) })
  } else {
    const [closed, people] = await Promise.all([
      loadClosedOpportunities(ctx.tenantId, show, who === 'all' ? null : ctx.userId),
      loadStaffOptions(ctx.tenantId),
    ])
    staff = people
    rows = kind === '' ? closed : closed.filter((r) => r.kind === kind)
  }
  return <PipelineContent rows={rows} staff={staff} userId={ctx.userId} canManage={canManage} show={show} who={who} kind={kind} />
}
```

- [ ] **Step 2: `src/app/(staff)/clienteling/pipeline/content.tsx`**

```tsx
'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { CLOSED_LIST_MAX, OPP_KINDS, pipelineColumns } from '@/lib/clienteling/opportunities'
import type { OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { OpportunityCard } from '@/components/clienteling/OpportunityCard'

type Show = 'open' | 'won' | 'lost'

const pill = (on: boolean) =>
  `rounded-md border px-3 py-1.5 text-xs ${on ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`

export default function PipelineContent({
  rows,
  staff,
  userId,
  canManage,
  show,
  who,
  kind,
}: {
  rows: OpportunityView[]
  staff: StaffOption[]
  userId: string
  canManage: boolean
  show: Show
  who: 'mine' | 'all'
  kind: string
}) {
  const { t } = useI18n()
  const p = t.clienteling.opportunities
  const m = t.clienteling.pipeline
  /** The page's address with one thing changed. */
  const href = (next: { show?: Show; who?: 'mine' | 'all'; kind?: string }) => {
    const q = new URLSearchParams()
    const s = next.show ?? show
    const w = next.who ?? who
    const k = next.kind ?? kind
    if (s !== 'open') q.set('show', s)
    if (w === 'all') q.set('who', 'all')
    if (k !== '') q.set('kind', k)
    const text = q.toString()
    return text === '' ? '/clienteling/pipeline' : `/clienteling/pipeline?${text}`
  }
  const columns = show === 'open' ? pipelineColumns(rows) : []

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'won', 'lost'] as const).map((s) => (
          <Link key={s} href={href({ show: s })} className={pill(show === s)}>
            {s === 'open' ? m.showOpen : s === 'won' ? m.showWon : m.showLost}
          </Link>
        ))}
        {canManage ? (
          <>
            <span className="mx-1 h-5 w-px bg-border" />
            <Link href={href({ who: 'mine' })} className={pill(who === 'mine')}>
              {m.mine}
            </Link>
            <Link href={href({ who: 'all' })} className={pill(who === 'all')}>
              {m.everyone}
            </Link>
          </>
        ) : null}
        <span className="mx-1 h-5 w-px bg-border" />
        <Link href={href({ kind: '' })} className={pill(kind === '')}>
          {m.allKinds}
        </Link>
        {OPP_KINDS.map((k) => (
          <Link key={k} href={href({ kind: k })} className={pill(kind === k)}>
            {p.kinds[k]}
          </Link>
        ))}
      </div>

      {show === 'open' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {columns.map((col) => (
            <section key={col.stage} className="rounded-xl border border-border bg-card">
              <h2 className="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2 text-sm font-semibold text-navy">
                <span>
                  {p.stages[col.stage]} <span className="font-mono text-xs text-muted">{col.count}</span>
                </span>
                <span className="font-mono text-xs text-text-secondary">{formatMoney(col.valueCents / 100)}</span>
              </h2>
              {col.rows.length > 0 ? (
                <ul className="divide-y divide-border">
                  {col.rows.map((o) => (
                    <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={staff} showCustomer showStage={false} />
                  ))}
                </ul>
              ) : (
                <p className="p-3 text-sm text-muted">{m.emptyColumn}</p>
              )}
            </section>
          ))}
        </div>
      ) : rows.length > 0 ? (
        <div className="space-y-2">
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {rows.map((o) => (
              <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={staff} showCustomer showStage={false} />
            ))}
          </ul>
          {rows.length >= CLOSED_LIST_MAX ? <p className="text-xs text-muted">{m.closedShowing.replace('{n}', String(CLOSED_LIST_MAX))}</p> : null}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted">{m.emptyClosed}</p>
      )}
    </div>
  )
}
```

(`CLOSED_LIST_MAX` comes from the PURE module — never import a value from a `server-only` file into this client component; types only.) A won / lost card shows its closing day: in `OpportunityCard.tsx`, when the opportunity is closed and `o.closed_at` is set, add a `<span>` with `shortDateTime(o.closed_at, timeZone)` (`useShopTimeZone()` + `shortDateTime` from `@/lib/format/money`, as `CustomerTimelineCard.tsx` does) to the line of small facts.

- [ ] **Step 3: The menu link.**

  - `src/components/layout/Sidebar.tsx`: import the `Kanban` icon from `@phosphor-icons/react` with the others; between the My day line and the Sales team line add

```tsx
    { href: '/clienteling/pipeline', label: t.nav.crmPipeline, icon: Kanban, visible: modules.has_clienteling === true && can('clienteling.use') },
```

  - `src/lib/nav/menu-links.ts`: between the `/clienteling` and `/clienteling/team` entries add

```ts
  { key: '/clienteling/pipeline', label: 'crmPipeline', group: 'clienteling', module: 'clienteling' },
```

  and extend the comment above them with `0247`.

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/nav src/lib/clienteling
npx eslint "src/app/(staff)/clienteling" src/components/layout/Sidebar.tsx src/lib/nav src/components/clienteling
npm run typecheck
git add "src/app/(staff)/clienteling/pipeline" src/components/layout/Sidebar.tsx src/lib/nav/menu-links.ts src/components/clienteling/OpportunityCard.tsx
git commit -m "Sales CRM phase 4: the Pipeline page and its menu link

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: `menu-links.test.ts` passes (it compares the Sidebar with `MENU_LINKS`). If another test lists the menu's keys or the staff pages (grep the failing name), add the new page there.

---

### Task 8: My day's "no next step" and the team's two columns

**Files:**
- Modify: `src/app/(staff)/clienteling/page.tsx`, `content.tsx`, `team/content.tsx`

- [ ] **Step 1: My day.** In `page.tsx` load both together:

```tsx
  const [day, needsStep] = await Promise.all([loadMyDay(ctx.tenantId, ctx.userId), loadNeedsNextStep(ctx.tenantId, ctx.userId)])
  return <MyDayContent day={day} needsStep={needsStep} userId={ctx.userId} canManage={ctx.can('clienteling.manage')} />
```

(`loadNeedsNextStep` from `@/lib/clienteling/opportunities-server`; update the file's header comment with 0247.)

In `content.tsx`: accept `needsStep: OpportunityView[]`; `nothing` is true only when `needsStep.length === 0` too; after the Unassigned section render:

```tsx
      {needsStep.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-navy">
            {m.needsStep} <span className="font-mono text-xs text-muted">{needsStep.length}</span>
          </h2>
          <p className="text-xs text-muted">{m.needsStepHelp}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {needsStep.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>
                  <Link href={`/customers/${o.customer_id}?tab=crm`} className="font-semibold text-blue hover:underline">
                    {o.customer_name}
                  </Link>{' '}
                  · {o.title} · <span className="text-text-secondary">{t.clienteling.opportunities.stages[o.stage]}</span>
                </span>
                <Link
                  href={`/customers/${o.customer_id}?tab=crm#crm-followups`}
                  className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background"
                >
                  {m.planStep}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
```

- [ ] **Step 2: The Sales team page** (`team/content.tsx`). Two more columns in the table, after Overdue: `m.opportunities` (the person's `team.opportunities[l.id]?.open ?? 0`) and `m.pipelineValue` (`formatMoney((team.opportunities[l.id]?.valueCents ?? 0) / 100)`), both right-aligned `font-mono` like their neighbours. The Reassign button's "has anything" test adds the person's open opportunities: `rowButton(l.id, l.name, l.customers + l.open + (team.opportunities[l.id]?.open ?? 0))`. The "No longer on the sales team" lines print the same two numbers (`m.opportunities`: n · value) and use the same wider test. Under the title, beside the Ready-made messages link, a second link `m.pipelineLink` to `/clienteling/pipeline?who=all`. When `team.opportunitiesNobody.open > 0`, one line under the table: `m.unownedOpportunities` with `{n}` and `{value}` filled.

- [ ] **Step 3: Checks and commit**

```bash
npx eslint "src/app/(staff)/clienteling"
npm run typecheck
git add "src/app/(staff)/clienteling/page.tsx" "src/app/(staff)/clienteling/content.tsx" "src/app/(staff)/clienteling/team/content.tsx"
git commit -m "Sales CRM phase 4: My day shows opportunities with no next step; the team page shows each person's open opportunities

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 9: Opportunities on the timeline

**Files:**
- Modify: `src/lib/clienteling/timeline.ts` (+ its test if it lists the sources), `src/lib/clienteling/timeline-server.ts`, `src/components/clienteling/CustomerTimelineCard.tsx`

- [ ] **Step 1: `timeline.ts`** — add `'opportunity'` to `TIMELINE_SOURCES`, after `'followup'`.

- [ ] **Step 2: `timeline-server.ts`** — one more job, next to the `followup` one (service role: the table has no policy; add `customer_opportunity_events` to the header comment's list of no-policy tables):

```ts
  {
    let q = admin
      .from('customer_opportunity_events')
      .select('id, from_stage, to_stage, by_user, created_at, customer_opportunities(title, estimated_value, lost_reason)')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('opportunity', q.order('created_at', desc).order('id', desc).limit(L), (r) => {
        const o = r.customer_opportunities
        const what = r.from_stage === null ? 'opened' : r.to_stage === 'won' ? 'won' : r.to_stage === 'lost' ? 'lost' : 'moved'
        return event('opportunity', r.id, what, r.created_at, {
          text: o?.title ?? null,
          amount: what === 'opened' || what === 'won' ? num(o?.estimated_value) : null,
          by: r.by_user,
          detail: { from: r.from_stage, to: r.to_stage, reason: what === 'lost' ? o?.lost_reason ?? null : null },
        })
      }),
    )
  }
```

If the generated types give the embed as an array, read its first element. Nothing else in the function changes: names, the cursor and the page are worked out for every source alike.

- [ ] **Step 3: `CustomerTimelineCard.tsx`** — read how the card builds a row's small pills (its `tl.events[...]` label and the `detail` it words). For `e.source === 'opportunity'` add: when `e.what === 'moved'`, a pill `tl.stageMove` with `{from}` / `{to}` filled from `t.clienteling.opportunities.stages` (an unknown code prints nothing); when `e.what === 'lost'` and `e.detail.reason` is set, a pill with `opportunities.lostBecause`, the reason being `opportunities.lostCustomerDeleted` when it equals `OPP_LOST_CUSTOMER_DELETED`. The title rides in `e.text` and the amount in `e.amount`, which the card already prints. No hardcoded word.

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling src/components/clienteling
npm run typecheck
git add src/lib/clienteling/timeline.ts src/lib/clienteling/timeline.test.ts src/lib/clienteling/timeline-server.ts src/components/clienteling/CustomerTimelineCard.tsx
git commit -m "Sales CRM phase 4: opportunities on the customer's timeline

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

(Leave `timeline.test.ts` out of the `git add` if it did not change.)

---

### Task 10: The guide, What's new, the rule, the browser checks

**Files:**
- Modify: `docs/user-guides/sales-crm.md` (and any guide that says something phase 4 made untrue), `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt`

- [ ] **Step 1: The guide** (`docs/user-guides/README.md` has the format; `src/lib/assistant/guides.test.ts` enforces it: every **bold** phrase is EXACTLY an English string of `en.ts`, every `backticked` text a real page path, never bold for emphasis). In `docs/user-guides/sales-crm.md`: add `/clienteling/pipeline` to `pages:`; keywords EN + ES (opportunity, pipeline, lead, won, lost, stage, estimated value, oportunidad, etapa, ganada, perdida, valor estimado); a section "Opportunities" (what one is; **Add opportunity** on the customer's tab and each field; **Move to**, **Won** with the optional link, **Lost** with its reason; **Take it**, **Give to**; **Edit**; a won or lost one cannot be changed — add a new one); a section "The Pipeline" (`/clienteling/pipeline`: the four columns and their totals; **Open** / **Won** / **Lost**; **Mine and nobody's** / **Everyone** for a manager; the kinds); the follow-up form's **About (optional)**; My day's **Opportunities with no next step**; the Sales team page's two columns; the timeline's opportunity lines; rules to know (who may act; handing a customer over carries their open opportunities; a stale page is refused; nothing here closes itself when a sale is rung); common questions ("I marked it lost by mistake", "Why can't I move someone else's opportunity", "Why does a card say No follow-up planned", "Who sees my opportunities", "What does the estimated value add up to"). Remove from every guide anything this made untrue (grep `docs/user-guides/` for "opportunit", "pipeline", "phase 4").

- [ ] **Step 2: `npm run kb`**, then `npx vitest run src/lib/assistant src/lib/help`. Expected: green; `routes.generated.ts` has `/clienteling/pipeline`.

- [ ] **Step 3: What's new** — first in `WHATS_NEW` (`src/lib/help/whats-new.ts`), id `2026-12-17-sales-crm-pipeline`, written for the people at the counter (no table names, no patch numbers), EN + ES in the app's own Spanish words:

EN title: `Sales CRM: opportunities and the Pipeline`
EN body: `For stores with the Sales CRM: write down what a customer is shopping for as an opportunity on their Sales CRM tab — what it is, about how much, and by when. Move it from New to Contacted, Appointment set and Quote given, then mark it Won or Lost (with the reason). The new Pipeline page, under Sales CRM in the menu, shows every open one by stage with its estimated value. A follow-up can now be about an opportunity, My day lists your opportunities that have no next step, and the Sales team page shows each person's open opportunities.`

- [ ] **Step 4: CLAUDE.md rule 68** — add phase 4 bullets in that file's style (terse; names the file and the function; says what must never be done). They must carry: patches/0247; `customer_opportunities` never deleted, frozen once won / lost, RLS on NO policy, its lists in `src/lib/clienteling/opportunities.ts` AND CHECKs — change both; the DATABASE stamps `closed_at` / `closed_by` and writes `customer_opportunity_events` (trigger, flag `app.clienteling_opp_log`) — app code never writes an event, and every app write sets `updated_by`; one writer for an open opportunity, `writeOpenOpportunity` (`opportunity-writes.ts`), a conditional update on the stage and owner the page showed (`expectedStage`, `expectedOwnerId`; `opportunityRefusal`: `opp_closed`, then `opp_changed`, then `not_allowed`); `canMoveStage`; links (`custom_quote_id`, `won_sale_id`, `won_layaway_id`) are optional and checked by the guard, and nothing closes an opportunity when a sale is rung (no trigger on `sales`); `customer_followups.opportunity_id` is set at creation and never changes; `customer_salesperson_set` / `_bulk`, the merge trigger and the customer-deleted trigger carry opportunities (deleted → lost, reason `customer deleted` = `OPP_LOST_CUSTOMER_DELETED`); the Pipeline `/clienteling/pipeline` (`clienteling.use`; Everyone needs `clienteling.manage`), menu link in the Sidebar AND `MENU_LINKS`; money summed in whole cents (`cents`, `pipelineColumns`, `ownerTotals`); no drag; no assistant lookup.

- [ ] **Step 5: Browser checks (read-only)** in `scripts/smoke-browser.mjs`: next to `['sales crm team', '/clienteling/team'],` add

```js
  // Sales CRM phase 4 (patches/0247): the Pipeline. Read-only.
  ['sales crm pipeline', '/clienteling/pipeline'],
  ['sales crm pipeline won', '/clienteling/pipeline?show=won'],
```

and in the check named `'customer sales crm tab'` add `'Opportunities'` to the list of section titles (after `'Contact'`) and, with the other button checks, `if (!(await page.getByRole('button', { name: T('Add opportunity') }).count())) fail('no Add opportunity button')`. Do not open the form. Then run them against the live shop, reading only (start the dev server in the background, wait for port 3060, run, stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=sales crm"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: every check `clean`. Look at `.smoke/sales-crm-pipeline.png` and `.smoke/customer-sales-crm.png`: four columns with their names and `$0.00` totals; the Opportunities card between Contact and Follow-ups.

- [ ] **Step 6: Everything green, then commit**

```bash
npm run typecheck
npx vitest run
npx eslint src/lib/clienteling src/components/clienteling "src/app/(staff)/clienteling" src/lib/nav src/components/layout/Sidebar.tsx src/lib/help scripts/smoke-browser.mjs
git add docs/user-guides src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md scripts/smoke-browser.mjs
git commit -m "Sales CRM phase 4: guide, What's new, rule 68, browser checks

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

- [ ] **Step 7: Independent code review, then Progress and the push.** Have the whole phase reviewed by a reviewer who did not write it (the commits since this plan's commit): tenant isolation and permission on every action and read; the guard triggers (can a closed opportunity change, an event be forged, a link point at another customer or store); the stale-page rule on every button; sums in cents; a failed read never shown as empty; every word in EN + ES; the guide against the code. Fix what it finds. Then `Progress.txt`: the `OPERATION IN FLIGHT` block back to `OPERATION IN FLIGHT: none`, the RESUME block, a new numbered item, PENDING IMMEDIATE = what Eddy tries (below). Commit `Progress.txt` by path and `git push origin HEAD HEAD:main`.

The report to Eddy names: the guide that changed (`docs/user-guides/sales-crm.md`); the permissions (no new one — `clienteling.use`: add, edit, move, win, lose, take; `clienteling.manage`: act on anyone's, give to someone else, Everyone on the Pipeline); that the assistant has no lookup for opportunities; what was NOT pressed in a browser.

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

1. A customer → Sales CRM tab → **Add opportunity** ("Engagement ring", Bridal, 4500, a day next month, for Me). It shows on the tab as New, and on the timeline as "Opportunity opened".
2. **Move to** → Contacted. The timeline shows "Opportunity moved" with New → Contacted.
3. **Add follow-up** with **About** set to that opportunity. The opportunity now says "Next follow-up" with the day; the follow-up row says "For: Engagement ring".
4. Side menu → Sales CRM → **Pipeline**: the card sits under Contacted; the column shows 1 and $4,500.00.
5. Add a second opportunity with no follow-up: My day lists it under **Opportunities with no next step**.
6. **Won** on the first, picking one of the customer's sales (or nothing). It leaves the board, shows under **Won**, and can no longer be changed.
7. **Lost** on the second: refused without a reason; with one, it shows under **Lost** with the reason.
8. As a clerk: the Pipeline has no **Everyone**; another salesperson's opportunity on a customer's tab has no buttons; one nobody has shows **Take it**.
9. Hand a customer with an open opportunity of yours over to someone else: the opportunity is now theirs. Sales team page: the two new columns.

## Self-review (done while writing)

- **Spec coverage (phase 4 = "Opportunities and the Pipeline"):** the table and its lists (Task 1, 2); stage moves recorded (Task 1's events — a decision changes the spec's `stage_change` touch into its own table); Won asks for what it became, Lost requires a reason (Tasks 5, 6); the Pipeline with its columns, Won / Lost and the mine / everyone / kind filters (Task 7); a card's customer, title, kind, value, day, owner, next follow-up (Task 6's card); "Add opportunity" on the customer's tab (Task 6); My day's "needs a next step" (Task 8); the Team page's open opportunities and their value (Tasks 4, 8); the timeline's opportunity lines (Task 9); `customer_salesperson_set` moving open opportunities, merge, delete (Task 1); the menu link (Task 7). Left for later, as the spec orders: the wish list (phase 5), automatic follow-ups including `opportunity_stalled` (phase 6), `details` for the bridal builder (project 2). Not built: drag on the Pipeline (decision above).
- **Placeholders:** none. Three steps describe an edit to an existing file in words with the exact code to add (Task 4 steps 2–3, Task 6 steps 4–5, Task 8 step 2, Task 9 step 3) because the surrounding lines must be read where they are.
- **Names used across tasks:** `OpportunityView` (`next_followup_on`, `owner_id`, `owner_name`, `customer_name`, `closed_at`), `CustomerOpportunities { today, open, recent, staff }`, `Pipeline { today, open, staff }`, `OpportunityLinks { sales, layaways, quotes }` of `LinkChoice { id, number, amount }`, `OppExpected { stage, ownerId }`, the action inputs `opportunityId / expectedStage / expectedOwnerId`, the error codes `opp_closed / opp_changed / bad_stage / bad_link / bad_opportunity`, `CLOSED_LIST_MAX` (in the pure module), `Team.opportunities / opportunitiesNobody`, dictionary blocks `clienteling.opportunities` and `clienteling.pipeline` — each is defined once and used with that spelling.
