# Sales CRM — Phase 6 (automatic follow-ups) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every morning the program adds follow-ups to the salespeople's lists by itself — a birthday or a saved date coming, a thank-you a few days after a sale, a custom quote with no answer, a layaway paid off, a wish-list piece that came in or got cheaper, an opportunity with nothing done for a week — and a manager turns each of the seven on or off, sets its days and the thank-you's minimum, on **Settings → Sales CRM**. The program never texts or emails anyone: it only adds follow-ups (spec D1).

**Architecture:** One pure planner, `planFollowups(ctx, facts)` in `src/lib/clienteling/auto-followups.ts` (tested), decides every row from facts the daily job reads (paged, rule 22). ONE database function, `clienteling_followups_auto_create()`, checks every row again and inserts it `ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL DO NOTHING` — the partial unique index of 0243, which PostgREST's upsert cannot name — so a repeated run adds nothing twice; an insert guard makes that function the only way a program-made follow-up is written. Each program-made follow-up keeps `rule_vars` (what its title is made of) so every person reads it in their own language. A store's settings live in `clienteling_rules` (NO row = the default in code). `tenant_copy_setup()` is rewritten once to copy those settings AND the ready-made messages (rule 51 / rule 68).

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres 17 (raw SQL in `patches/`), vitest, the EN + ES dictionary, Phosphor icons, Vercel cron.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` — phase 6 of six: "Automatic follow-ups (D1)" (the table of rule keys, defaults, `occasion_key`, the engine's rules), "Settings → Sales CRM", the data model's `clienteling_rules` paragraph, "Housekeeping other rules require" (`tenant_copy_setup`), "Not in this build" (the automatic birthday MESSAGE keeps running; Settings says so next to the rule), Testing (`planFollowups`), open question 2 (the $200 default). Phases 1–4 are built and live; read CLAUDE.md **rule 68** before anything else, and `src/lib/clienteling/followups.ts`, `followups-server.ts`, `followup-writes.ts`, `src/app/(staff)/settings/clienteling/*` — phase 6 is written in their image.

**Phase 5 comes first.** Its plan (`docs/superpowers/plans/2026-12-15-sales-crm-phase-5.md`) uses **patches/0248** and creates `customer_wishlist_items`, `inventory_same_item_key()` and `src/lib/clienteling/wishlist-server.ts` (with a private `piecesOf`). This plan assumes ALL of phase 5 is built and applied. Before Task 1: `to_regclass('public.customer_wishlist_items')` is not NULL (read-only SELECT), `src/lib/clienteling/wishlist-server.ts` exists and `src/types/database.ts` has a `customer_wishlist_items` Row block. If any is missing, STOP and ask — the `wishlist` rule cannot be built on a table that is not there.

---

## Before you start — things this codebase does that you will not guess

- **Never touch an RLS policy** (rule 1). The new table gets `ENABLE ROW LEVEL SECURITY` and NO policy; it is read and written with `createAdminClient()` (service role) ONLY after `manageScope()` (`src/app/(staff)/settings/clienteling/actions.ts`: `clienteling.use` + `clienteling.manage` + the store's switch), after the page checked the same, or by the cron job (which has no user and is guarded by the cron secret).
- **Functions are locked** with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role` (rule 53).
- **Local dev writes to the LIVE shop, and the Sales CRM is ON at Eddy's Jewelers** (9ada0b10, turned on 2026-12-14 23:56 UTC). Do not press a Save in a browser, and **never call `/api/cron/clienteling-followups` against the live database** (it would add follow-ups to Eddy's Jewelers' lists). Database behaviour is proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back. The job's logic is proved by its pure tests; its first real run is production's, after the push (Task 10 says how to check it read-only).
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`. Dry-run and read-only files live in the scratch folder `C:\Users\rodri\AppData\Local\Temp\claude\s\956671820174\scratchpad`, never in `patches/`.
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6; `es` is typed `Dictionary`, so a missing key fails the type check). The Spanish here is a draft: where the app already has a word (grep `es.ts`: "Ajustes", "Comunicaciones", "CRM de ventas", "Seguimientos", "Apartado", "Lista de deseos", "cotización personalizada"), the app's word wins.
- **Money is `numeric(18,4)`** (rule 11). Comparisons are whole cents (`cents()` in `src/lib/clienteling/opportunities.ts`), never floats.
- **Dates are the SHOP's** (rule 18): `todayInTimezone(tenants.timezone)` for today, `dayInTimezone(instant, timezone)` (`src/lib/pawn/math.ts`) for the day a moment fell on. Never `new Date().toISOString().slice(0, 10)`.
- **A list that can pass 1,000 rows is paged** with `allRows` (`src/lib/reports/all-rows.ts`, rule 22). Eddy's Jewelers has 5,212 customers with a date of birth.
- **A failed read is never "nothing"** (rule 53): the job skips THAT rule for that store and reports it; a screen says it could not load.
- **A new cron job** = its folder `src/app/api/cron/<job>/route.ts` exporting `GET = withCronLog('<job>', handle)`, a `vercel.json` line, and a `CRON_JOBS` entry (`src/lib/health/jobs.ts`) — `src/lib/health/jobs.test.ts` fails otherwise (rule 66).
- **Commit by path** (never `git add -A`: `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md`, `PLAN-2026-12-15-rfid-and-sales-channels.md` and `Progress.txt` until the last task are not yours to stage). End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push until the last task says so.
- If `patches/0249-*.sql` already exists, use the next free number everywhere this plan says 0249.

## Decisions made while planning (not in the spec, or changing it)

- **Where the settings live: `clienteling_rules`, as the spec says** — PK `(tenant_id, rule_key)`, `is_enabled`, `offset_days`, `min_amount`. NO row = the rule's default from `FOLLOWUP_RULES` (on, default days, $200), so a rule added later reaches every store without re-saving (the idea of `roleKeys`). Not a `settings` column: `settings` is readable only by owner / chain admin through RLS (rule 53), and seven rules × three values would be 21 columns `tenant_copy_setup` must list one by one. The table's CHECKs hold the hard limits (days 0–90, a minimum only on the thank-you, no days on the wish list); each rule's own range (birthday 0–60, quote 1–30…) is in `FOLLOWUP_RULES`, checked by `cleanRuleSettings` on save and clamped on read by `effectiveRuleSettings`.
- **The job writes through ONE SQL function, not app inserts.** Three reasons: (1) the unique index on `(tenant_id, rule_key, occasion_key)` is PARTIAL (`WHERE rule_key IS NOT NULL`, verified live), and supabase-js `upsert(…, { onConflict, ignoreDuplicates })` emits `ON CONFLICT (cols) DO NOTHING` with no predicate, which Postgres refuses for a partial index; (2) the database re-checks every row at the moment of writing (customer still the store's, not deleted / merged / banned / "Do not contact for sales"; the person still staff, else nobody; an opportunity still open) — a planner working from a read seconds old cannot; (3) with an insert guard (flag `app.clienteling_auto`, `created_by` NULL) it becomes the ONLY writer of `rule_key`, like every other Sales CRM writer.
- **`rule_vars` (new JSONB column) so the title is bilingual.** A follow-up's `title` is stored text; a program-made one written in English would show English to a Spanish-reading clerk (rule 6). The job stores `rule_vars` (e.g. `{ "on": "2026-12-27" }`) and an English `title` (for anything that reads the column raw); every screen draws the title with `autoTitle(rule_key, rule_vars, words, months)` in the reader's language through ONE hook, `useFollowupTitle()`. `rule_vars` is frozen like `rule_key` (the 0247 guard, rewritten).
- **The birthday rule only fires for customers who HAVE a salesperson.** Changes the spec. Every pawn customer's date of birth comes from their ID: 5,212 at Eddy's Jewelers (read-only count, 2026-12-15), ≈ 14 birthdays a day, almost all pawn customers no salesperson serves — they would bury My day's "Nobody has these yet". A customer becomes a Sales CRM customer by getting a salesperson (automatically on their next sale, layaway or quote — rule 68). `FOLLOWUP_RULES.birthday.onlyWithSalesperson = true`; Settings' help line says so. The `date` rule has no such limit (its dates are only entered on the Sales CRM page). Reported to Eddy; one flag to change.
- **When the job runs and what "today" is.** `30 11 * * *` (11:30 UTC = 6:30 a.m. Eastern in winter, 7:30 in summer; before the shop opens anywhere in the US). Each store's "today" is `todayInTimezone(tenants.timezone)`.
- **The 14-day look-back and the switch.** Event rules (`birthday`, `date`, `sale_thanks`, `quote_no_answer`, `layaway_paid`) fire on a "fire day" (N days before the occasion / after the event). A fire day is planned when it is today or up to 14 days back (inclusive), AND on or after the shop's day of `clienteling_enabled_at`; the event itself (sale completed, quote sent, layaway paid off) must be at or after `clienteling_enabled_at` (compared as moments). A birthday / date is never planned once the day itself has passed. Its `due_on` is the fire day — a caught-up follow-up shows as Overdue, which is the truth.
- **State rules (`wishlist`, `opportunity_stalled`) are not limited by the look-back**: they look at how things stand NOW, their objects exist only since the switch went on, and their `due_on` is today.
- **Who gets it:** the customer's salesperson when that person is on the store's Sales CRM staff list (`loadStaffOptions`), else nobody (Unassigned). For `opportunity_stalled` the opportunity's OWNER first (the person working it, phase 4), then the customer's salesperson, then nobody — changes the spec's "customer's salesperson" for that one rule. The database nulls anyone `clienteling_is_staff()` refuses.
- **The thank-you (`sale_thanks`)** = a sale with `sale_kind = 'retail'` (a layaway has its own rule; there is no `metal` sale at Eddy's), a customer on it (192 of the last 30 days' sales at Eddy's are walk-ins with none), `legacy_ref` NULL (rule 40), status `completed` or `partial_returned`, not voided, not deleted, and **total less returned ≥ the minimum**, in cents. An online order is a retail sale and counts. The $200 default stays the spec's placeholder (open question 2, still open — each store changes it in Settings).
- **`quote_no_answer`** reads `custom_quotes.sent_at` and `status = 'sent'` (accepted / declined / expired / converted / voided never fire). **`layaway_paid`** reads `layaways.completed_at` and `status = 'completed'` (a paid-off layaway that reopened — rule 47 — has neither). A layaway moved from Lightspeed and paid off there (rule 40's sync) counts too: the customer did pay it off.
- **"No touch for N days" (`opportunity_stalled`)**: last activity = the latest of the opportunity's `created_at`, its stage moves (`customer_opportunity_events.created_at`), the closing of any follow-up about it (`customer_followups.closed_at` where `opportunity_id` is it), and any contact with the customer that was not removed (`customer_touches.created_at` — phase 4 left touches untied to opportunities, so a call to the customer counts for all their opportunities). It fires when there is no OPEN follow-up about it and `day(last activity) + N ≤ today`. The occasion is `opp:<id>:<day of last activity>`: a new contact makes a new day, so it can fire again later, never twice for the same silence. The follow-up carries `opportunity_id`, which makes it the opportunity's "next step" and stops it firing again while open.
- **The wish list: one follow-up per wish per run, never the same news twice.** `wishMatch()` (phase 5) is the ONE rule for "came in" and "cheaper". A follow-up "came in" is keyed on the first new piece (`wish:<id>:in:<piece id>`) and lists in `rule_vars.pieces` every piece it announces; "cheaper" is keyed on the lowest price in cents (`wish:<id>:price:<cents>`). The planner is given the store's earlier wish-list follow-ups (any status) and never announces a piece already named or a price not lower than one already given. A came-in follow-up records the lowest price too, so the next morning does not add a "cheaper" for the same news. A typed wish (no `item_key`) never fires.
- **Skipped customers** (pure AND in the database): deleted, merged, banned, or "Do not contact for sales" (`customer_preferences.no_followups`).
- **Every program-made follow-up's `action` is `call`** — a label only (rule 68: saving a follow-up sends nothing).
- **A run's report.** The route answers JSON `{ stores: [{ tenantId, created: { rule: n }, failed: [{ rule, error }] }], failures }` and HTTP **500 when anything failed** (after every other rule and store ran), so Admin > System health shows the job "failing" (rule 66) and the error text. No audit row per follow-up: the rows themselves say the program made them (`created_by` NULL); saving the settings is audited.
- **Turning the switch off** stops the job for that store (it reads only stores with `has_clienteling`); the database function adds nothing for a store switched off mid-run. Nothing is deleted.
- **Settings → Sales CRM** gains an "Automatic follow-ups" card above the ready-made messages: one line per rule (On, days, the minimum for the thank-you) and one Save. Next to the birthday rule it says whether this store ALSO sends the automatic birthday message (`comm_automations` 'birthday_greeting'; a read that fails just shows the general sentence). Permission: unchanged — `clienteling.use` + `clienteling.manage` + the switch, exactly as the page already is.
- **Program-made rows are marked** with a small "Automatic" tag on My day, the customer's page and the team page.
- **`tenant_copy_setup()` copies `clienteling_rules` (by rule key) and the ready-made messages (`clienteling_snippets`, by title, case and spaces ignored; a removed one never)**, one rewrite of 0176's function (verified: the live body is byte-identical to 0176's, 2026-12-15). Its `v_cols` settings list is untouched (rule 51: neither table is `settings`). The result gains two counts, `sales_crm_rules` and `ready_made_messages`, worded in Admin.
- **No new permission. No assistant lookup** (the tables have no policy; rule 67 runs lookups with the person's own sign-in) — the guide answers "how do I…".
- **Data export** (rule 57): `clienteling_rules` has `tenant_id`, so it is exported with no change; nothing secret in it.
- **What the first nights will add at Eddy's Jewelers** (read-only counts, 2026-12-15): 2 customers with a salesperson and a birthday, 1 saved date, 0 retail sales to a customer since the switch went on, 0 quotes sent, a few layaways paid off since 2026-12-14, 1 open opportunity. A handful, not a flood.

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0249-clienteling-phase-6.sql` | new | `clienteling_rules`; `customer_followups.rule_vars` + CHECKs + insert guard + guard rewrite; `clienteling_followups_auto_create()`; `tenant_copy_setup()` rewrite |
| `src/lib/clienteling/auto-followups.ts` (+ test) | new | Pure: `RULE_KEYS`, `FOLLOWUP_RULES`, `effectiveRuleSettings`, `cleanRuleSettings`, `occurrenceOn`, `lastActivityAt`, `planFollowups`, `autoTitle`, `ruleVarsOf` |
| `src/lib/clienteling/auto-followups-server.ts` | new | `loadRuleSettings`, `loadRulesView`, the fact loaders, `runAutoFollowups` |
| `src/lib/clienteling/wishlist-server.ts` | edit | `piecesOf` exported (one definition of "the pieces of these items") |
| `src/app/api/cron/clienteling-followups/route.ts`, `vercel.json`, `src/lib/health/jobs.ts` | new / edit | The daily job (rule 66) |
| `src/app/(staff)/settings/clienteling/page.tsx`, `content.tsx`, `actions.ts`, `rules-section.tsx` (new) | edit / new | Settings → Sales CRM: the automatic follow-ups |
| `src/components/clienteling/useFollowupTitle.ts` (new), `FollowupList.tsx`, `CustomerFollowupsCard.tsx`, `CustomerContactCard.tsx`, `SendMessageForm.tsx`, `LogTouchForm.tsx`, `CustomerCrmTab.tsx`, `CustomerTimelineCard.tsx` | new / edit | A program-made title in the reader's language; the "Automatic" tag |
| `src/lib/clienteling/followups-server.ts`, `timeline-server.ts` | edit | Read `rule_key` / `rule_vars` |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/sales-crm.md`, `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migration

**Files:**
- Create: `patches/0249-clienteling-phase-6.sql`
- Regenerate: `src/types/database.ts` (`npm run db:types`)

- [ ] **Step 1: Write the `OPERATION IN FLIGHT` block in `Progress.txt`** (the line `OPERATION IN FLIGHT: none` near the top becomes the block; format in the file's history and in `C:\Users\rodri\.claude\skills\progress\SKILL.md`): Started = today, What = "Building Sales CRM phase 6 from docs/superpowers/plans/2026-12-15-sales-crm-phase-6.md; task 1 applies patches/0249 to the LIVE database after its dry run (new table clienteling_rules; customer_followups gets rule_vars + an insert guard; tenant_copy_setup rewritten)", On done = "check git log for the tasks committed and whether clienteling_rules exists; finish; review; push; set this block back to none". Do not commit `Progress.txt` now.

- [ ] **Step 2: Compare with the live functions this patch replaces.** In the scratch folder write `p6-live.sql`:

```sql
SELECT
  md5(pg_get_functiondef('public.customer_followups_guard()'::regprocedure)) AS guard_md5,
  pg_get_functiondef('public.customer_followups_guard()'::regprocedure) AS guard,
  md5(pg_get_functiondef('public.tenant_copy_setup(uuid,uuid,uuid)'::regprocedure)) AS copy_md5,
  pg_get_indexdef('public.uniq_customer_followups_occasion'::regclass) AS occasion_index,
  to_regclass('public.customer_wishlist_items') AS wishes,
  to_regclass('public.clienteling_rules') AS rules;
```

Run: `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/956671820174/scratchpad/p6-live.sql"`

Expected: `copy_md5` = `eafbd77a14f58751c44375db026df46b` (0176's body, unchanged as of 2026-12-15); `guard` is 0247's `customer_followups_guard` (section 3 of patches/0247); `occasion_index` ends in `WHERE (rule_key IS NOT NULL)`; `wishes` is `customer_wishlist_items` (phase 5 applied); `rules` is null. If `copy_md5` differs, someone changed `tenant_copy_setup` since: start section 4 below from the LIVE text (`pg_get_functiondef`) and add only the Sales CRM block, and report it. Same for the guard.

- [ ] **Step 3: Write `patches/0249-clienteling-phase-6.sql`**

```sql
-- 0249 — Sales CRM (clienteling), phase 6: automatic follow-ups (Eddy,
-- 2026-12-15; spec docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md,
-- "Automatic follow-ups (D1)" and "Settings → Sales CRM").
--
-- 1. clienteling_rules: a store's settings for the seven automatic follow-ups
--    (on / off, days, the thank-you's minimum). NO row = the rule's default
--    in FOLLOWUP_RULES (src/lib/clienteling/auto-followups.ts), so a rule
--    added later reaches every store. RLS on, NO policy.
-- 2. customer_followups: rule_key is one of the seven (CHECK); a program-made
--    follow-up keeps rule_vars (what its title is made of, so each person
--    reads it in their own language); both are written ONLY by
--    clienteling_followups_auto_create() (insert guard, flag
--    app.clienteling_auto, created_by NULL) and never change after (the 0247
--    guard + rule_vars).
-- 3. clienteling_followups_auto_create(p_tenant, p_rows): the ONE writer the
--    daily job calls. It checks every row again and inserts ON CONFLICT on the
--    partial unique index of 0243 — which PostgREST's upsert cannot name.
-- 4. tenant_copy_setup() (0176) also copies clienteling_rules and the
--    ready-made messages (clienteling_snippets): setup, no customer data.
--
-- The seven keys are also RULE_KEYS in src/lib/clienteling/auto-followups.ts:
-- change the two CHECKs below and that list together.
--
-- Rollback: re-run 0176's tenant_copy_setup and 0247's
-- customer_followups_guard; DROP FUNCTION clienteling_followups_auto_create;
-- DROP TRIGGER trg_customer_followups_auto_guard ON customer_followups; DROP
-- FUNCTION customer_followups_auto_guard; ALTER TABLE customer_followups DROP
-- CONSTRAINT customer_followups_rule_vars, DROP CONSTRAINT
-- customer_followups_rule_key, DROP COLUMN rule_vars; DROP TABLE
-- clienteling_rules.
-- ============================================================================

-- 1. The settings ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clienteling_rules (
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  rule_key    TEXT NOT NULL CHECK (rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                                                'layaway_paid', 'wishlist', 'opportunity_stalled')),
  is_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  -- Days before / after / with nothing done. Each rule's own range is in FOLLOWUP_RULES.
  offset_days SMALLINT CHECK (offset_days IS NULL OR offset_days BETWEEN 0 AND 90),
  -- The thank-you's minimum: the sale's total less what was returned.
  min_amount  NUMERIC(18,4) CHECK (min_amount IS NULL OR (min_amount >= 0 AND min_amount < 100000000)),
  updated_by  UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, rule_key),
  -- The wish list fires the day it happens: it has no days; every other rule has them.
  CONSTRAINT clienteling_rules_days CHECK ((rule_key = 'wishlist') = (offset_days IS NULL)),
  CONSTRAINT clienteling_rules_minimum CHECK (rule_key = 'sale_thanks' OR min_amount IS NULL)
);
ALTER TABLE public.clienteling_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.clienteling_rules FROM anon, authenticated;

-- 2. Program-made follow-ups ---------------------------------------------------------
ALTER TABLE public.customer_followups ADD COLUMN IF NOT EXISTS rule_vars JSONB;
ALTER TABLE public.customer_followups DROP CONSTRAINT IF EXISTS customer_followups_rule_key;
ALTER TABLE public.customer_followups ADD CONSTRAINT customer_followups_rule_key
  CHECK (rule_key IS NULL OR rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                                          'layaway_paid', 'wishlist', 'opportunity_stalled'));
ALTER TABLE public.customer_followups DROP CONSTRAINT IF EXISTS customer_followups_rule_vars;
ALTER TABLE public.customer_followups ADD CONSTRAINT customer_followups_rule_vars
  CHECK ((rule_key IS NULL) = (rule_vars IS NULL)
         AND (rule_vars IS NULL OR jsonb_typeof(rule_vars) = 'object'));

-- Only clienteling_followups_auto_create() writes a rule_key, and always as the program.
CREATE OR REPLACE FUNCTION public.customer_followups_auto_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.rule_key IS NOT NULL
     AND (coalesce(current_setting('app.clienteling_auto', true), '') <> 'on' OR NEW.created_by IS NOT NULL) THEN
    RAISE EXCEPTION 'customer_followup_auto_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_followups_auto_guard ON public.customer_followups;
CREATE TRIGGER trg_customer_followups_auto_guard
BEFORE INSERT ON public.customer_followups
FOR EACH ROW EXECUTE FUNCTION public.customer_followups_auto_guard();
REVOKE ALL ON FUNCTION public.customer_followups_auto_guard() FROM PUBLIC, anon, authenticated;

-- 0247's guard, plus: what a program-made follow-up's title is made of never changes.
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
     OR NEW.rule_vars IS DISTINCT FROM OLD.rule_vars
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

-- 3. The one writer of program-made follow-ups ----------------------------------------
-- p_rows: a JSON array (at most 500) of
--   { customer_id, action, title, due_on, assigned_to, rule_key, occasion_key,
--     rule_vars, opportunity_id }.
-- A row is left out when its customer is not this store's, is deleted, merged
-- or banned, or is marked "Do not contact for sales", or when its opportunity
-- is no longer open. A person who is not staff of the store becomes nobody.
-- An occasion already made is left alone. Returns how many were added.
CREATE OR REPLACE FUNCTION public.clienteling_followups_auto_create(p_tenant UUID, p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n INTEGER;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'clienteling_auto_bad_rows' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_rows) > 500 THEN
    RAISE EXCEPTION 'clienteling_auto_too_many' USING ERRCODE = 'P0001';
  END IF;
  -- Switched off (or closed) since the job read the store: nothing is added.
  IF NOT EXISTS (SELECT 1 FROM tenants t
                  WHERE t.id = p_tenant AND t.has_clienteling AND t.is_active AND t.deleted_at IS NULL) THEN
    RETURN 0;
  END IF;

  PERFORM set_config('app.clienteling_auto', 'on', true);
  INSERT INTO customer_followups
    (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to,
     rule_key, occasion_key, rule_vars, opportunity_id, created_by)
  SELECT p_tenant, r.customer_id, r.action,
         COALESCE(NULLIF(left(btrim(r.title), 120), ''), r.rule_key),
         r.due_on, r.due_on,
         CASE WHEN r.assigned_to IS NOT NULL AND clienteling_is_staff(p_tenant, r.assigned_to)
              THEN r.assigned_to END,
         r.rule_key, r.occasion_key, r.rule_vars, r.opportunity_id, NULL
    FROM jsonb_to_recordset(p_rows) AS r(
           customer_id UUID, action TEXT, title TEXT, due_on DATE, assigned_to UUID,
           rule_key TEXT, occasion_key TEXT, rule_vars JSONB, opportunity_id UUID)
    JOIN customers c
      ON c.id = r.customer_id AND c.tenant_id = p_tenant
     AND c.deleted_at IS NULL AND c.merged_into_id IS NULL AND NOT c.is_banned
   WHERE NOT EXISTS (SELECT 1 FROM customer_preferences p
                      WHERE p.customer_id = r.customer_id AND p.tenant_id = p_tenant AND p.no_followups)
     AND (r.opportunity_id IS NULL OR EXISTS (
           SELECT 1 FROM customer_opportunities o
            WHERE o.id = r.opportunity_id AND o.tenant_id = p_tenant
              AND o.customer_id = r.customer_id AND o.closed_at IS NULL))
  ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.clienteling_auto', 'off', true);
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) TO service_role;

-- 4. Copy setup also copies the Sales CRM's setup ----------------------------------------
-- 0176's function (rule 51), plus clienteling_rules (by rule key) and the
-- ready-made messages (by title; a removed one never). Nothing else changed.
-- Variables stay v_src / v_dst: a one-letter name collides with a table alias.
--
-- Copied (the target's own rows with the same key are UPDATED, others
-- ADDED — nothing at the target is deleted):
--   settings            an explicit list of how-the-shop-works columns
--                       (below). NEVER copied: accounts, logins and things
--                       that belong to one place — LeadsOnline, Twilio,
--                       Stripe / card reader / tips, Resend / email from,
--                       Zelle recipient, Google listing, sister sharing,
--                       default_tax_rate (the tax_rates trigger owns it).
--   tenant_loan_rates   by label + rate          tax_rates     by name + level
--   layaway_terms       by name                  label_templates by kind + name
--   repair_stages       by service + name        repair_materials by name
--   vendors             by name                  spot_price_overrides by metal + purity
--   pawn_intake_categories by parent slug + slug (parents first)
--   message_templates   by kind + language + channel
--   comm_automations    by kind
--   clienteling_rules   by rule key              clienteling_snippets by title (0249)
CREATE OR REPLACE FUNCTION public.tenant_copy_setup(
  p_from   UUID,
  p_to     UUID,
  p_actor  UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_src UUID := p_from;
  v_dst UUID := p_to;
  v_from public.tenants%ROWTYPE;
  v_to   public.tenants%ROWTYPE;
  v_cols TEXT[] := ARRAY[
    'abandoned_repair_days', 'buy_hold_period_days', 'grace_period_days',
    'collections_slight_days', 'collections_very_days',
    'consignment_enabled', 'consignment_default_commission_pct',
    'custom_quote_default_deposit_pct', 'custom_quote_default_margin_pct',
    'custom_quote_expiry_days', 'custom_quote_labor_rate',
    'custom_quote_min_margin_pct', 'custom_quote_show_cost_breakdown',
    'dashboard_spot_display_pct', 'default_currency',
    'default_loan_interest_rate', 'default_loan_term_days', 'loan_full_periods',
    'min_loan_amount', 'inventory_target_margin_pct', 'live_hold_hours',
    'loyalty_enabled', 'loyalty_earn_rate_loan_interest', 'loyalty_earn_rate_retail',
    'loyalty_redemption_rate', 'loyalty_referral_bonus',
    'ofac_screening_enabled', 'purge_deleted_customer_files',
    'online_order_max', 'online_pickup_enabled', 'online_reservation_minutes',
    'online_ship_enabled', 'ship_flat_rate', 'ship_free_over', 'ship_signature_over',
    'orocut_style_names', 'pawn_ticket_backpage', 'pawn_ticket_print_reverse',
    'pos_quick_sale_layout', 'repair_labor_rate', 'repair_ready_auto_notify',
    'store_accent_color', 'store_credit_enabled', 'store_credit_expiry_days',
    'store_return_policy_en', 'store_return_policy_es',
    'store_shipping_policy_en', 'store_shipping_policy_es',
    'store_tagline_en', 'store_tagline_es', 'tag_cost_code', 'zelle_hold_hours'
  ];
  v_set TEXT;
  n_rates INT := 0; n_tax INT := 0; n_terms INT := 0; n_labels INT := 0;
  n_stages INT := 0; n_mat INT := 0; n_vendors INT := 0; n_spot INT := 0;
  n_cats INT := 0; n_tpl INT := 0; n_auto INT := 0; n INT;
  n_crm_rules INT := 0; n_snippets INT := 0;
BEGIN
  IF v_src IS NULL OR v_dst IS NULL OR v_src = v_dst THEN RAISE EXCEPTION 'copy_setup_same_store'; END IF;
  SELECT * INTO v_from FROM public.tenants WHERE id = v_src;
  SELECT * INTO v_to FROM public.tenants WHERE id = v_dst FOR UPDATE;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN RAISE EXCEPTION 'copy_setup_not_found'; END IF;
  IF v_from.tenant_type <> 'shop' OR v_to.tenant_type <> 'shop'
     OR v_from.parent_tenant_id IS DISTINCT FROM v_to.parent_tenant_id
     OR v_to.parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'copy_setup_not_same_chain';
  END IF;

  -- ── settings (explicit list; a column that is not there is skipped) ──
  SELECT string_agg(format('%I = src.%I', c.column_name, c.column_name), ', ')
    INTO v_set
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'settings'
     AND c.column_name = ANY (v_cols);
  INSERT INTO public.settings (tenant_id) VALUES (v_dst) ON CONFLICT (tenant_id) DO NOTHING;
  EXECUTE format('UPDATE public.settings s SET %s FROM public.settings src
                   WHERE s.tenant_id = $1 AND src.tenant_id = $2', v_set) USING v_dst, v_src;

  -- ── loan rates ──
  IF EXISTS (SELECT 1 FROM public.tenant_loan_rates WHERE tenant_id = v_src AND is_default AND is_active) THEN
    UPDATE public.tenant_loan_rates SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.tenant_loan_rates t
     SET description = s.description, min_monthly_charge = s.min_monthly_charge,
         sort_order = s.sort_order, is_default = s.is_default, updated_by = p_actor
    FROM public.tenant_loan_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND s.is_active AND t.is_active
     AND t.label = s.label AND t.rate_monthly = s.rate_monthly;
  INSERT INTO public.tenant_loan_rates (tenant_id, label, rate_monthly, min_monthly_charge, description, sort_order, is_default, is_active, created_by)
  SELECT v_dst, s.label, s.rate_monthly, s.min_monthly_charge, s.description, s.sort_order, s.is_default, TRUE, p_actor
    FROM public.tenant_loan_rates s
   WHERE s.tenant_id = v_src AND s.is_active
     AND NOT EXISTS (SELECT 1 FROM public.tenant_loan_rates t
                      WHERE t.tenant_id = v_dst AND t.is_active AND t.label = s.label AND t.rate_monthly = s.rate_monthly);
  GET DIAGNOSTICS n_rates = ROW_COUNT;

  -- ── tax lines (the trigger keeps settings.default_tax_rate) ──
  UPDATE public.tax_rates t
     SET rate = s.rate, item_cap = s.item_cap, is_active = s.is_active, updated_by = p_actor
    FROM public.tax_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name AND t.level = s.level;
  INSERT INTO public.tax_rates (tenant_id, name, level, rate, item_cap, is_active, created_by)
  SELECT v_dst, s.name, s.level, s.rate, s.item_cap, s.is_active, p_actor
    FROM public.tax_rates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.tax_rates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name AND t.level = s.level);
  GET DIAGNOSTICS n_tax = ROW_COUNT;

  -- ── layaway terms ──
  IF EXISTS (SELECT 1 FROM public.layaway_terms WHERE tenant_id = v_src AND is_default AND deleted_at IS NULL) THEN
    UPDATE public.layaway_terms SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.layaway_terms t
     SET term_days = s.term_days, down_payment_pct = s.down_payment_pct,
         first_payment_days = s.first_payment_days, schedule_kind = s.schedule_kind,
         cancellation_fee_pct = s.cancellation_fee_pct, position = s.position,
         is_active = s.is_active, is_default = s.is_default, updated_by = p_actor
    FROM public.layaway_terms s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name;
  INSERT INTO public.layaway_terms (tenant_id, name, term_days, down_payment_pct, first_payment_days, schedule_kind,
                                    cancellation_fee_pct, position, is_active, is_default, created_by)
  SELECT v_dst, s.name, s.term_days, s.down_payment_pct, s.first_payment_days, s.schedule_kind,
         s.cancellation_fee_pct, s.position, s.is_active, s.is_default, p_actor
    FROM public.layaway_terms s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.layaway_terms t WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name);
  GET DIAGNOSTICS n_terms = ROW_COUNT;

  -- ── tag layouts ──
  UPDATE public.label_templates t SET is_default = FALSE
   WHERE t.tenant_id = v_dst AND t.is_default AND t.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.label_templates s
                  WHERE s.tenant_id = v_src AND s.kind = t.kind AND s.is_default AND s.deleted_at IS NULL);
  UPDATE public.label_templates t
     SET width_in = s.width_in, height_in = s.height_in, gap_in = s.gap_in, dpi = s.dpi,
         layout = s.layout, fields = s.fields, barcode_payload = s.barcode_payload, is_default = s.is_default
    FROM public.label_templates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.kind = s.kind AND t.name = s.name;
  INSERT INTO public.label_templates (tenant_id, kind, name, width_in, height_in, gap_in, dpi, layout, fields,
                                      barcode_payload, is_default, created_by)
  SELECT v_dst, s.kind, s.name, s.width_in, s.height_in, s.gap_in, s.dpi, s.layout, s.fields,
         s.barcode_payload, s.is_default, p_actor
    FROM public.label_templates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.label_templates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.kind = s.kind AND t.name = s.name);
  GET DIAGNOSTICS n_labels = ROW_COUNT;

  -- ── repair stages ──
  UPDATE public.repair_stages t
     SET name_es = s.name_es, percent = s.percent, maps_to_statuses = s.maps_to_statuses,
         sort_order = s.sort_order, is_active = s.is_active, updated_by = p_actor
    FROM public.repair_stages s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src
     AND t.name_en = s.name_en AND t.service_type IS NOT DISTINCT FROM s.service_type;
  INSERT INTO public.repair_stages (tenant_id, service_type, name_en, name_es, percent, maps_to_statuses, sort_order, is_active, created_by)
  SELECT v_dst, s.service_type, s.name_en, s.name_es, s.percent, s.maps_to_statuses, s.sort_order, s.is_active, p_actor
    FROM public.repair_stages s
   WHERE s.tenant_id = v_src
     AND NOT EXISTS (SELECT 1 FROM public.repair_stages t
                      WHERE t.tenant_id = v_dst AND t.name_en = s.name_en
                        AND t.service_type IS NOT DISTINCT FROM s.service_type);
  GET DIAGNOSTICS n_stages = ROW_COUNT;

  -- ── bench materials (the list and last cost; no one's balance) ──
  INSERT INTO public.repair_materials (tenant_id, name, last_cost_per_gram, is_active, created_by)
  SELECT v_dst, s.name, s.last_cost_per_gram, s.is_active, p_actor
    FROM public.repair_materials s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.repair_materials t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_mat = ROW_COUNT;

  -- ── vendors ──
  INSERT INTO public.vendors (tenant_id, name, contact_name, phone, email, notes, is_active, created_by)
  SELECT v_dst, s.name, s.contact_name, s.phone, s.email, s.notes, s.is_active, p_actor
    FROM public.vendors s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.vendors t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_vendors = ROW_COUNT;

  -- ── metal price adjustments ──
  INSERT INTO public.spot_price_overrides (tenant_id, metal_type, purity, multiplier, sell_multiplier, updated_by)
  SELECT v_dst, s.metal_type, s.purity, s.multiplier, s.sell_multiplier, p_actor
    FROM public.spot_price_overrides s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, metal_type, purity)
  DO UPDATE SET multiplier = EXCLUDED.multiplier, sell_multiplier = EXCLUDED.sell_multiplier, updated_by = p_actor;
  GET DIAGNOSTICS n_spot = ROW_COUNT;

  -- ── pawn categories: top level first, then children under the same parent slug ──
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, NULL, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
   WHERE s.tenant_id = v_src AND s.parent_id IS NULL AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n;
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, tp.id, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
    JOIN public.pawn_intake_categories sp ON sp.id = s.parent_id
    JOIN public.pawn_intake_categories tp ON tp.tenant_id = v_dst AND tp.parent_id IS NULL AND tp.slug = sp.slug
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n_cats + n;

  -- ── message templates + automatic messages ──
  INSERT INTO public.message_templates (tenant_id, kind, language, channel, subject, body, whatsapp_content_sid, is_enabled, created_by)
  SELECT v_dst, s.kind, s.language, s.channel, s.subject, s.body, s.whatsapp_content_sid, s.is_enabled, p_actor
    FROM public.message_templates s WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, kind, language, channel)
  DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body,
                whatsapp_content_sid = EXCLUDED.whatsapp_content_sid,
                is_enabled = EXCLUDED.is_enabled, deleted_at = NULL, updated_by = p_actor;
  GET DIAGNOSTICS n_tpl = ROW_COUNT;

  INSERT INTO public.comm_automations (tenant_id, kind, is_enabled, offset_days, updated_by)
  SELECT v_dst, s.kind, s.is_enabled, s.offset_days, p_actor FROM public.comm_automations s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, kind)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days, updated_by = p_actor;
  GET DIAGNOSTICS n_auto = ROW_COUNT;

  -- ── Sales CRM (0249): the automatic follow-ups' settings, then the ready-made messages ──
  INSERT INTO public.clienteling_rules (tenant_id, rule_key, is_enabled, offset_days, min_amount, updated_by)
  SELECT v_dst, s.rule_key, s.is_enabled, s.offset_days, s.min_amount, p_actor
    FROM public.clienteling_rules s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, rule_key)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days,
                min_amount = EXCLUDED.min_amount, updated_by = p_actor, updated_at = now();
  GET DIAGNOSTICS n_crm_rules = ROW_COUNT;

  UPDATE public.clienteling_snippets t
     SET body_en = s.body_en, body_es = s.body_es, is_active = s.is_active, updated_by = p_actor
    FROM public.clienteling_snippets s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND lower(btrim(t.title)) = lower(btrim(s.title));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n;
  INSERT INTO public.clienteling_snippets (tenant_id, title, body_en, body_es, is_active, created_by, updated_by)
  SELECT v_dst, s.title, s.body_en, s.body_es, s.is_active, p_actor, p_actor
    FROM public.clienteling_snippets s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.clienteling_snippets t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL
                        AND lower(btrim(t.title)) = lower(btrim(s.title)));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n_snippets + n;

  INSERT INTO public.audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (v_dst, p_actor, 'update', 'settings', v_dst, jsonb_build_object(
    'copied_setup_from', v_src, 'settings_columns', cardinality(v_cols),
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets));

  RETURN jsonb_build_object(
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
```

Check section 4 against 0176 line by line before going on: `diff` the body between `AS $$` and `$$;` of both files; the ONLY differences must be the `n_crm_rules / n_snippets` declarations, the "Sales CRM (0249)" block, and the two new keys in the audit row and the result.

- [ ] **Step 4: Dry run** — in the scratch folder make `0249-dry.sql` = the patch WITHOUT its last line (`NOTIFY pgrst…`), then the helper and the `DO` block below. (If a statement of THIS block is refused for a reason that is not what it is testing — for example an insert into `tenants` or `customers` needs a column this block does not give — fix the block, not the patch, and report it.)

```sql
-- A one-row batch, built the way the job builds it.
CREATE FUNCTION pg_temp.p6_rows(p_customer UUID, p_occasion TEXT, p_to UUID DEFAULT NULL,
                                p_opp UUID DEFAULT NULL, p_rule TEXT DEFAULT 'birthday')
RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object(
    'customer_id', p_customer, 'action', 'call', 'title', 'Dry birthday', 'due_on', current_date,
    'assigned_to', p_to, 'rule_key', p_rule, 'occasion_key', p_occasion,
    'rule_vars', jsonb_build_object('on', to_char(current_date, 'YYYY-MM-DD')),
    'opportunity_id', p_opp))
$$;

DO $$
DECLARE
  v_t UUID; v_u UUID; v_c UUID; v_x UUID; v_o UUID; v_n INT; v_f RECORD;
  v_hq UUID; v_s1 UUID; v_s2 UUID; v_copy JSONB; n_bad INT := 0; n_skipped INT := 0;
  rules_locked BOOLEAN; rules_checks BOOLEAN; made_one BOOLEAN; again_none BOOLEAN;
  stranger_nobody BOOLEAN; wrong_store BOOLEAN; skips BOOLEAN; opp_open BOOLEAN; opp_closed BOOLEAN;
  direct_refused BOOLEAN := FALSE; hand_vars_refused BOOLEAN := FALSE; vars_frozen BOOLEAN := FALSE;
  bad_key_refused BOOLEAN := FALSE; func_locked BOOLEAN; off_none BOOLEAN; copied BOOLEAN;
BEGIN
  SELECT t.id INTO v_t FROM tenants t
   WHERE t.has_clienteling AND t.is_active AND t.deleted_at IS NULL ORDER BY t.created_at LIMIT 1;
  SELECT ut.user_id INTO v_u FROM user_tenants ut
   WHERE ut.tenant_id = v_t AND ut.role = 'owner' AND ut.is_active LIMIT 1;
  IF v_t IS NULL OR v_u IS NULL THEN
    RAISE EXCEPTION 'DRY RUN SETUP: no store with the Sales CRM on, or no owner';
  END IF;

  -- 1. The settings table: locked, and its CHECKs.
  SELECT c.relrowsecurity
     AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'clienteling_rules')
     AND NOT has_table_privilege('authenticated', 'public.clienteling_rules', 'SELECT')
     AND NOT has_table_privilege('anon', 'public.clienteling_rules', 'SELECT')
    INTO rules_locked FROM pg_class c WHERE c.oid = 'public.clienteling_rules'::regclass;
  INSERT INTO clienteling_rules (tenant_id, rule_key, is_enabled, offset_days, min_amount, updated_by)
  VALUES (v_t, 'sale_thanks', TRUE, 5, 150, v_u);
  BEGIN INSERT INTO clienteling_rules (tenant_id, rule_key, offset_days) VALUES (v_t, 'nope', 3);
  EXCEPTION WHEN check_violation THEN n_bad := n_bad + 1; END;
  BEGIN INSERT INTO clienteling_rules (tenant_id, rule_key, offset_days) VALUES (v_t, 'wishlist', 3);
  EXCEPTION WHEN check_violation THEN n_bad := n_bad + 1; END;
  BEGIN INSERT INTO clienteling_rules (tenant_id, rule_key, offset_days) VALUES (v_t, 'birthday', 91);
  EXCEPTION WHEN check_violation THEN n_bad := n_bad + 1; END;
  BEGIN INSERT INTO clienteling_rules (tenant_id, rule_key, offset_days, min_amount) VALUES (v_t, 'birthday', 7, 10);
  EXCEPTION WHEN check_violation THEN n_bad := n_bad + 1; END;
  rules_checks := n_bad = 4;

  -- 2. One program-made follow-up: made once, by the program, for the salesperson.
  INSERT INTO customers (tenant_id, first_name, last_name, date_of_birth)
  VALUES (v_t, 'Dry', 'Auto', '1980-06-15') RETURNING id INTO v_c;
  PERFORM customer_salesperson_set(v_t, v_c, v_u, 'claimed', v_u, NULL);
  v_n := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'birthday:dry:1', v_u));
  SELECT * INTO v_f FROM customer_followups WHERE tenant_id = v_t AND rule_key = 'birthday' AND occasion_key = 'birthday:dry:1';
  made_one := v_n = 1 AND v_f.created_by IS NULL AND v_f.assigned_to = v_u AND v_f.first_due_on = v_f.due_on
          AND v_f.status = 'open' AND v_f.title = 'Dry birthday' AND jsonb_typeof(v_f.rule_vars) = 'object';
  again_none := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'birthday:dry:1', v_u)) = 0
            AND (SELECT count(*) FROM customer_followups WHERE tenant_id = v_t AND occasion_key = 'birthday:dry:1') = 1;

  -- Someone who is not staff of the store: made for nobody.
  v_n := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'birthday:dry:2', gen_random_uuid()));
  SELECT v_n = 1 AND assigned_to IS NULL INTO stranger_nobody
    FROM customer_followups WHERE tenant_id = v_t AND occasion_key = 'birthday:dry:2';

  -- 3. Left out: a customer of no store; do not contact; banned; merged; deleted.
  wrong_store := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(gen_random_uuid(), 'birthday:dry:3')) = 0;
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Dnc') RETURNING id INTO v_x;
  INSERT INTO customer_preferences (customer_id, tenant_id, no_followups) VALUES (v_x, v_t, TRUE);
  n_skipped := n_skipped + clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_x, 'birthday:dry:4'));
  INSERT INTO customers (tenant_id, first_name, last_name, is_banned, banned_at, banned_by, banned_reason)
  VALUES (v_t, 'Dry', 'Banned', TRUE, now(), v_u, 'Dry') RETURNING id INTO v_x;
  n_skipped := n_skipped + clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_x, 'birthday:dry:5'));
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Lose') RETURNING id INTO v_x;
  PERFORM merge_customers(v_t, v_c, v_x, v_u, NULL);
  n_skipped := n_skipped + clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_x, 'birthday:dry:6'));
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Gone') RETURNING id INTO v_x;
  UPDATE customers SET deleted_at = now() WHERE id = v_x;
  n_skipped := n_skipped + clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_x, 'birthday:dry:7'));
  skips := n_skipped = 0
       AND NOT EXISTS (SELECT 1 FROM customer_followups WHERE tenant_id = v_t
                        AND occasion_key IN ('birthday:dry:4', 'birthday:dry:5', 'birthday:dry:6', 'birthday:dry:7'));

  -- 4. About an opportunity: only while it is open.
  INSERT INTO customer_opportunities (tenant_id, customer_id, title, kind, created_by, updated_by)
  VALUES (v_t, v_c, 'Dry ring', 'other', v_u, v_u) RETURNING id INTO v_o;
  v_n := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'opp:dry:1', v_u, v_o, 'opportunity_stalled'));
  SELECT v_n = 1 AND opportunity_id = v_o INTO opp_open
    FROM customer_followups WHERE tenant_id = v_t AND occasion_key = 'opp:dry:1';
  UPDATE customer_opportunities SET stage = 'lost', lost_reason = 'Dry', updated_by = v_u WHERE id = v_o;
  opp_closed := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'opp:dry:2', v_u, v_o, 'opportunity_stalled')) = 0;

  -- 5. Nobody else writes a rule_key; rule_vars only with a rule_key; frozen after.
  BEGIN
    INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, rule_key, occasion_key, rule_vars)
    VALUES (v_t, v_c, 'call', 'Dry direct', current_date, current_date, 'birthday', 'birthday:dry:9', '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN direct_refused := (SQLERRM = 'customer_followup_auto_only'); END;
  BEGIN
    INSERT INTO customer_followups (tenant_id, customer_id, action, title, due_on, first_due_on, rule_vars, created_by)
    VALUES (v_t, v_c, 'call', 'Dry by hand', current_date, current_date, '{}'::jsonb, v_u);
  EXCEPTION WHEN check_violation THEN hand_vars_refused := TRUE; END;
  BEGIN
    UPDATE customer_followups SET rule_vars = '{"on": "2000-01-01"}'::jsonb WHERE id = v_f.id;
  EXCEPTION WHEN OTHERS THEN vars_frozen := (SQLERRM = 'customer_followup_frozen_field'); END;
  BEGIN
    PERFORM clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'nope:dry:1', v_u, NULL, 'nope'));
  EXCEPTION WHEN check_violation THEN bad_key_refused := TRUE; END;
  func_locked := NOT has_function_privilege('authenticated', 'public.clienteling_followups_auto_create(uuid, jsonb)', 'EXECUTE')
             AND NOT has_function_privilege('anon', 'public.clienteling_followups_auto_create(uuid, jsonb)', 'EXECUTE');

  -- 6. A store switched off: nothing is added.
  UPDATE tenants SET has_clienteling = FALSE WHERE id = v_t;
  off_none := clienteling_followups_auto_create(v_t, pg_temp.p6_rows(v_c, 'birthday:dry:8', v_u)) = 0;

  -- 7. Copy setup carries the settings and the ready-made messages between sister branches.
  INSERT INTO tenants (name, tenant_type) VALUES ('Dry HQ', 'chain_hq') RETURNING id INTO v_hq;
  INSERT INTO tenants (name, tenant_type, parent_tenant_id) VALUES ('Dry A', 'shop', v_hq) RETURNING id INTO v_s1;
  INSERT INTO tenants (name, tenant_type, parent_tenant_id) VALUES ('Dry B', 'shop', v_hq) RETURNING id INTO v_s2;
  INSERT INTO clienteling_rules (tenant_id, rule_key, is_enabled, offset_days, min_amount, updated_by) VALUES
    (v_s1, 'sale_thanks', TRUE, 5, 150, v_u),
    (v_s1, 'birthday', FALSE, 3, NULL, v_u),
    (v_s2, 'birthday', TRUE, 7, NULL, v_u);
  INSERT INTO clienteling_snippets (tenant_id, title, body_en, created_by, updated_by) VALUES
    (v_s1, 'Dry piece', 'Your piece is in.', v_u, v_u),
    (v_s1, 'Dry thanks', 'Thank you!', v_u, v_u),
    (v_s2, ' dry PIECE ', 'Old words.', v_u, v_u);
  INSERT INTO clienteling_snippets (tenant_id, title, body_en, created_by, updated_by, deleted_at, deleted_by)
  VALUES (v_s1, 'Dry gone', 'Removed.', v_u, v_u, now(), v_u);
  v_copy := tenant_copy_setup(v_s1, v_s2, v_u);
  copied := (v_copy ->> 'sales_crm_rules')::INT = 2
        AND (v_copy ->> 'ready_made_messages')::INT = 2
        AND EXISTS (SELECT 1 FROM clienteling_rules WHERE tenant_id = v_s2 AND rule_key = 'sale_thanks'
                     AND is_enabled AND offset_days = 5 AND min_amount = 150)
        AND EXISTS (SELECT 1 FROM clienteling_rules WHERE tenant_id = v_s2 AND rule_key = 'birthday'
                     AND NOT is_enabled AND offset_days = 3)
        AND (SELECT count(*) FROM clienteling_snippets WHERE tenant_id = v_s2 AND deleted_at IS NULL) = 2
        AND EXISTS (SELECT 1 FROM clienteling_snippets WHERE tenant_id = v_s2
                     AND lower(btrim(title)) = 'dry piece' AND body_en = 'Your piece is in.')
        AND NOT EXISTS (SELECT 1 FROM clienteling_snippets WHERE tenant_id = v_s2 AND title = 'Dry gone');

  RAISE EXCEPTION 'DRY RUN: rules_locked=% rules_checks=% made_one=% again_none=% stranger_nobody=% wrong_store=% skips=% opp_open=% opp_closed=% direct_refused=% hand_vars_refused=% vars_frozen=% bad_key_refused=% func_locked=% off_none=% copied=%',
    rules_locked, rules_checks, made_one, again_none, stranger_nobody, wrong_store, skips, opp_open, opp_closed,
    direct_refused, hand_vars_refused, vars_frozen, bad_key_refused, func_locked, off_none, copied;
END $$;
```

Run: `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/956671820174/scratchpad/0249-dry.sql"`

Expected: HTTP 400 whose message is exactly
`DRY RUN: rules_locked=t rules_checks=t made_one=t again_none=t stranger_nobody=t wrong_store=t skips=t opp_open=t opp_closed=t direct_refused=t hand_vars_refused=t vars_frozen=t bad_key_refused=t func_locked=t off_none=t copied=t`

Every flag must be `t`. A flag that is `f` (or empty) is a defect in the patch: fix the patch, re-run. Then confirm with a read-only SELECT that nothing stayed: `to_regclass('public.clienteling_rules')` is NULL; no column `rule_vars` on `customer_followups` (`information_schema.columns`); no customer named 'Dry' 'Auto'; no tenant named 'Dry HQ'.

- [ ] **Step 5: Apply and regenerate**

```bash
node scripts/apply-migration.mjs patches/0249-clienteling-phase-6.sql
npm run db:types
```

Expected: HTTP 201; `src/types/database.ts` gains `clienteling_rules` (Tables), `rule_vars: Json | null` on `customer_followups`, and `clienteling_followups_auto_create` (Functions: `Args: { p_rows: Json; p_tenant: string }`, `Returns: number`). Confirm with a read-only SELECT: `clienteling_rules` has RLS on and 0 policies; `md5(pg_get_functiondef('public.tenant_copy_setup(uuid,uuid,uuid)'::regprocedure))` is no longer `eafbd77a…`; `SELECT count(*) FROM customer_followups WHERE rule_key IS NOT NULL` is 0.

- [ ] **Step 6: Type check and commit**

```bash
npm run typecheck
git add patches/0249-clienteling-phase-6.sql src/types/database.ts
git commit -m "Sales CRM phase 6: automatic follow-ups, the database (patches 0249)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: typecheck exit 0.

---

### Task 2: The pure rules

**Files:**
- Create: `src/lib/clienteling/auto-followups.ts`
- Test: `src/lib/clienteling/auto-followups.test.ts`

The test imports the dictionaries for `autoTitle`, so it needs Task 3's `clienteling.auto` words. Write Task 3's dictionary edits FIRST if you run this task's tests before Task 3 (or do Task 3 now and come back): the test is expected to fail only for the missing module before Step 3.

- [ ] **Step 1: Write the failing test** — `src/lib/clienteling/auto-followups.test.ts`

```ts
import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import {
  FOLLOWUP_RULES,
  LOOKBACK_DAYS,
  RULE_KEYS,
  autoTitle,
  cleanRuleSettings,
  effectiveRuleSettings,
  lastActivityAt,
  occurrenceOn,
  planFollowups,
  ruleVarsOf,
  type CustomerFact,
  type LayawayFact,
  type OppFact,
  type PlanContext,
  type QuoteFact,
  type RuleSetting,
  type SaleFact,
  type WishFact,
  type WishPiece,
} from './auto-followups'

const ctx = (o: Partial<Omit<PlanContext, 'setting'>> = {}, s: Partial<RuleSetting> = {}): PlanContext => ({
  today: '2026-12-20',
  timezone: 'America/New_York',
  enabledAt: '2026-12-01T05:00:00Z',
  activeStaff: new Set(['u1']),
  ...o,
  setting: { enabled: true, days: 7, minimum: null, ...s },
})
const cust = (id: string, o: Partial<CustomerFact> = {}): CustomerFact => ({
  id,
  salesperson_id: 'u1',
  deleted_at: null,
  merged_into_id: null,
  is_banned: false,
  no_followups: false,
  ...o,
})
const people = (...cs: CustomerFact[]) => new Map(cs.map((c) => [c.id, c]))

describe('the rules and their settings', () => {
  it('lists the seven rules, in order', () => {
    expect(RULE_KEYS).toEqual(['birthday', 'date', 'sale_thanks', 'quote_no_answer', 'layaway_paid', 'wishlist', 'opportunity_stalled'])
    expect(LOOKBACK_DAYS).toBe(14)
    expect(FOLLOWUP_RULES.birthday.onlyWithSalesperson).toBe(true)
    expect(FOLLOWUP_RULES.date.onlyWithSalesperson).toBe(false)
  })

  it('no row = on, with the default days and minimum', () => {
    const s = effectiveRuleSettings([])
    expect(Object.keys(s)).toEqual([...RULE_KEYS])
    expect(s.birthday).toEqual({ enabled: true, days: 7, minimum: null })
    expect(s.sale_thanks).toEqual({ enabled: true, days: 3, minimum: 200 })
    expect(s.layaway_paid).toEqual({ enabled: true, days: 1, minimum: null })
    expect(s.wishlist).toEqual({ enabled: true, days: null, minimum: null })
  })

  it('a saved row wins; days outside the rule\'s range are brought into it; unknown rows are ignored', () => {
    const s = effectiveRuleSettings([
      { rule_key: 'sale_thanks', is_enabled: false, offset_days: 5, min_amount: 150 },
      { rule_key: 'quote_no_answer', is_enabled: true, offset_days: 0, min_amount: null },
      { rule_key: 'birthday', is_enabled: true, offset_days: 90, min_amount: null },
      { rule_key: 'junk', is_enabled: false, offset_days: 1, min_amount: null },
    ])
    expect(s.sale_thanks).toEqual({ enabled: false, days: 5, minimum: 150 })
    expect(s.quote_no_answer.days).toBe(1)
    expect(s.birthday.days).toBe(60)
  })

  it('cleanRuleSettings checks every rule, its days and the minimum', () => {
    const all = RULE_KEYS.map((k) => ({ rule_key: k, is_enabled: true, days: '7', minimum: '' }))
    const ok = cleanRuleSettings(all)
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.value.find((r) => r.rule_key === 'wishlist')).toEqual({ rule_key: 'wishlist', is_enabled: true, offset_days: null, min_amount: null })
    expect(ok.value.find((r) => r.rule_key === 'sale_thanks')).toEqual({ rule_key: 'sale_thanks', is_enabled: true, offset_days: 7, min_amount: 0 })
    expect(ok.value.find((r) => r.rule_key === 'birthday')).toEqual({ rule_key: 'birthday', is_enabled: true, offset_days: 7, min_amount: null })

    expect(cleanRuleSettings([{ rule_key: 'nope', is_enabled: true, days: '1', minimum: '' }])).toEqual({ ok: false, error: 'bad_rule', rule: 'nope' })
    expect(cleanRuleSettings([{ rule_key: 'birthday', is_enabled: true, days: '61', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'birthday' })
    expect(cleanRuleSettings([{ rule_key: 'birthday', is_enabled: true, days: '2.5', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'birthday' })
    expect(cleanRuleSettings([{ rule_key: 'quote_no_answer', is_enabled: true, days: '0', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'quote_no_answer' })
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: true, days: '3', minimum: '12.345' }])).toEqual({ ok: false, error: 'bad_minimum', rule: 'sale_thanks' })
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: true, days: '3', minimum: ' 250.5 ' }])).toEqual({
      ok: true,
      value: [{ rule_key: 'sale_thanks', is_enabled: true, offset_days: 3, min_amount: 250.5 }],
    })
    expect(
      cleanRuleSettings([
        { rule_key: 'date', is_enabled: true, days: '3', minimum: '' },
        { rule_key: 'date', is_enabled: false, days: '3', minimum: '' },
      ]),
    ).toEqual({ ok: false, error: 'bad_rule', rule: 'date' })
  })
})

describe('birthday', () => {
  const bday = (id: string, dob: string, o: Partial<CustomerFact> = {}) => ({ ...cust(id, o), date_of_birth: dob })

  it('N days before, for the salesperson, keyed on the year of the birthday', () => {
    expect(planFollowups(ctx(), { rule: 'birthday', customers: [bday('c1', '1980-12-27')] })).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'birthday',
        action: 'call',
        occasion_key: 'birthday:c1:2026',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { on: '2026-12-27' },
      },
    ])
  })

  it('catches up a missed morning, never once the birthday has passed, never early', () => {
    const r = planFollowups(ctx(), {
      rule: 'birthday',
      customers: [bday('a', '1980-12-25'), bday('b', '1980-12-19'), bday('c', '1980-12-28')],
    })
    expect(r.map((x) => [x.customer_id, x.due_on])).toEqual([['a', '2026-12-18']])
  })

  it('looks back 14 days, no more', () => {
    const r = planFollowups(ctx({}, { days: 30 }), {
      rule: 'birthday',
      customers: [bday('in', '1990-01-05'), bday('out', '1990-01-04')],
    })
    expect(r.map((x) => [x.occasion_key, x.due_on])).toEqual([['birthday:in:2027', '2026-12-06']])
  })

  it('never before the day the Sales CRM was turned on (the shop\'s day)', () => {
    // 15:00 UTC on Dec 19 is 10:00 in New York: the switch went on Dec 19.
    const r = planFollowups(ctx({ enabledAt: '2026-12-19T15:00:00Z' }), {
      rule: 'birthday',
      customers: [bday('a', '1980-12-25'), bday('b', '1980-12-27')],
    })
    expect(r.map((x) => x.customer_id)).toEqual(['b'])
  })

  it('February 29 is February 28 in other years', () => {
    expect(occurrenceOn(2027, 2, 29)).toBe('2027-02-28')
    expect(occurrenceOn(2028, 2, 29)).toBe('2028-02-29')
    expect(occurrenceOn(2100, 2, 29)).toBe('2100-02-28')
    const facts = { rule: 'birthday' as const, customers: [bday('l', '2000-02-29')] }
    const a = planFollowups(ctx({ today: '2027-02-21', enabledAt: '2027-01-01T05:00:00Z' }), facts)
    expect(a.map((x) => [x.occasion_key, x.due_on, x.rule_vars.on])).toEqual([['birthday:l:2027', '2027-02-21', '2027-02-28']])
    const b = planFollowups(ctx({ today: '2028-02-22', enabledAt: '2027-01-01T05:00:00Z' }), facts)
    expect(b.map((x) => x.rule_vars.on)).toEqual(['2028-02-29'])
  })

  it('a birthday early next year is next year\'s occasion', () => {
    const r = planFollowups(ctx({ today: '2026-12-28' }), { rule: 'birthday', customers: [bday('n', '1990-01-03')] })
    expect(r.map((x) => [x.occasion_key, x.due_on])).toEqual([['birthday:n:2027', '2026-12-27']])
  })

  it('skips deleted, merged, banned, do-not-contact, and customers with no salesperson', () => {
    const r = planFollowups(ctx(), {
      rule: 'birthday',
      customers: [
        bday('d', '1980-12-27', { deleted_at: '2026-12-01T00:00:00Z' }),
        bday('m', '1980-12-27', { merged_into_id: 'x' }),
        bday('b', '1980-12-27', { is_banned: true }),
        bday('n', '1980-12-27', { no_followups: true }),
        bday('s', '1980-12-27', { salesperson_id: null }),
        bday('ok', '1980-12-27'),
      ],
    })
    expect(r.map((x) => x.customer_id)).toEqual(['ok'])
  })

  it('a salesperson who left: the follow-up is for nobody', () => {
    const r = planFollowups(ctx(), { rule: 'birthday', customers: [bday('c', '1980-12-27', { salesperson_id: 'gone' })] })
    expect(r[0].assigned_to).toBeNull()
  })

  it('a rule that is off plans nothing; a second run plans the same keys', () => {
    const facts = { rule: 'birthday' as const, customers: [bday('c1', '1980-12-27')] }
    expect(planFollowups(ctx({}, { enabled: false }), facts)).toEqual([])
    expect(planFollowups(ctx(), facts)).toEqual(planFollowups(ctx(), facts))
  })
})

describe('date', () => {
  it('N days before a saved date, with its kind or its own words; no salesperson needed', () => {
    const r = planFollowups(ctx(), {
      rule: 'date',
      dates: [
        { id: 'd1', customer_id: 'c1', kind: 'anniversary', label: null, month: 12, day: 27 },
        { id: 'd2', customer_id: 'c2', kind: 'other', label: 'Graduation', month: 12, day: 26 },
        { id: 'd3', customer_id: 'zz', kind: 'anniversary', label: null, month: 12, day: 27 },
      ],
      customers: people(cust('c1'), cust('c2', { salesperson_id: null })),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.assigned_to, x.rule_vars])).toEqual([
      ['date:d1:2026', '2026-12-20', 'u1', { on: '2026-12-27', kind: 'anniversary' }],
      ['date:d2:2026', '2026-12-19', null, { on: '2026-12-26', kind: 'other', label: 'Graduation' }],
    ])
  })
})

describe('sale_thanks', () => {
  const sale = (id: string, o: Partial<SaleFact> = {}): SaleFact => ({
    id,
    customer_id: 'c1',
    sale_number: '1001',
    sale_kind: 'retail',
    status: 'completed',
    legacy_ref: null,
    completed_at: '2026-12-17T20:00:00Z',
    total: 450,
    returned_total: 0,
    deleted_at: null,
    voided_at: null,
    ...o,
  })
  const thanks = (sales: SaleFact[], s: Partial<RuleSetting> = {}, o: Partial<Omit<PlanContext, 'setting'>> = {}) =>
    planFollowups(ctx(o, { days: 3, minimum: 200, ...s }), { rule: 'sale_thanks', sales, customers: people(cust('c1')) })

  it('N days after the sale, on the shop\'s calendar', () => {
    expect(thanks([sale('s1')])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'sale_thanks',
        action: 'call',
        occasion_key: 'sale:s1',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { number: '1001', amount: '45000', on: '2026-12-17' },
      },
    ])
    // 22:30 in New York is already the 18th in UTC: still the 17th's sale.
    expect(thanks([sale('s2', { completed_at: '2026-12-18T03:30:00Z' })]).map((x) => x.due_on)).toEqual(['2026-12-20'])
  })

  it('only sales of at least the minimum, after returns, compared in cents', () => {
    const r = thanks([
      sale('low', { total: 250, returned_total: 100 }),
      sale('even', { total: 200 }),
      sale('part', { status: 'partial_returned', total: 500, returned_total: 100 }),
      sale('float', { total: 200.1, returned_total: 0.11 }),
    ])
    expect(r.map((x) => x.occasion_key)).toEqual(['sale:even', 'sale:part'])
    expect(thanks([sale('any', { total: 5 })], { minimum: 0 })).toHaveLength(1)
  })

  it('skips imported, layaway, voided, fully returned, walk-in, unfinished and deleted sales', () => {
    expect(
      thanks([
        sale('a', { legacy_ref: 'lightspeed:1:2:2026-12-17 10:00:00' }),
        sale('b', { sale_kind: 'layaway' }),
        sale('c', { status: 'voided', voided_at: '2026-12-18T00:00:00Z' }),
        sale('d', { status: 'fully_returned' }),
        sale('e', { customer_id: null }),
        sale('f', { status: 'open', completed_at: null }),
        sale('g', { deleted_at: '2026-12-18T00:00:00Z' }),
      ]),
    ).toEqual([])
  })

  it('nothing completed before the switch went on; nothing older than the look-back', () => {
    expect(thanks([sale('x', { completed_at: '2026-12-17T20:00:00Z' })], {}, { enabledAt: '2026-12-17T21:00:00Z' })).toEqual([])
    // Completed Dec 2: its day (Dec 5) is 15 days ago.
    expect(thanks([sale('y', { completed_at: '2026-12-02T20:00:00Z' })])).toEqual([])
    // Completed Dec 3: Dec 6 is exactly 14 days ago — caught up, and Overdue.
    expect(thanks([sale('z', { completed_at: '2026-12-03T20:00:00Z' })]).map((x) => x.due_on)).toEqual(['2026-12-06'])
  })
})

describe('quote_no_answer', () => {
  const quote = (id: string, o: Partial<QuoteFact> = {}): QuoteFact => ({
    id,
    customer_id: 'c1',
    quote_number: 'Q-0007',
    status: 'sent',
    sent_at: '2026-12-17T14:00:00Z',
    deleted_at: null,
    voided_at: null,
    ...o,
  })
  it('N days after it was sent, while it is still only sent', () => {
    const r = planFollowups(ctx({}, { days: 3 }), {
      rule: 'quote_no_answer',
      quotes: [
        quote('q1'),
        quote('q2', { status: 'accepted' }),
        quote('q3', { status: 'declined' }),
        quote('q4', { status: 'expired' }),
        quote('q5', { voided_at: '2026-12-18T00:00:00Z' }),
        quote('q6', { sent_at: null }),
      ],
      customers: people(cust('c1')),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.rule_vars])).toEqual([['quote:q1', '2026-12-20', { number: 'Q-0007', sent_on: '2026-12-17' }]])
  })
})

describe('layaway_paid', () => {
  const lay = (id: string, o: Partial<LayawayFact> = {}): LayawayFact => ({
    id,
    customer_id: 'c1',
    layaway_number: 'L-12',
    status: 'completed',
    completed_at: '2026-12-19T16:00:00Z',
    deleted_at: null,
    ...o,
  })
  it('N days after it was paid off; a reopened or cancelled one never', () => {
    const r = planFollowups(ctx({}, { days: 1 }), {
      rule: 'layaway_paid',
      layaways: [lay('l1'), lay('l2', { status: 'active', completed_at: null }), lay('l3', { status: 'cancelled' })],
      customers: people(cust('c1')),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.rule_vars])).toEqual([['layaway:l1', '2026-12-20', { number: 'L-12' }]])
  })
})

describe('wishlist', () => {
  const wish = (o: Partial<WishFact> = {}): WishFact => ({
    id: 'w1',
    customer_id: 'c1',
    description: 'Cuban link chain 14k',
    item_key: 'k',
    price_when_added: 500,
    stock_when_added: ['a'],
    removed_at: null,
    fulfilled_at: null,
    ...o,
  })
  const piece = (id: string, price: number | null, o: Partial<WishPiece> = {}): WishPiece => ({
    id,
    sku: `SKU-${id}`,
    same_item_key: 'k',
    status: 'available',
    list_price: price,
    reserved_order_id: null,
    deleted_at: null,
    ...o,
  })
  const plan = (w: WishFact[], pieces: WishPiece[], prior: { occasion_key: string; rule_vars: Record<string, string> | null }[] = []) =>
    planFollowups(ctx({}, { days: null }), { rule: 'wishlist', wishes: w, pieces, prior, customers: people(cust('c1')) })
  const asPrior = (rows: ReturnType<typeof plan>) => rows.map((r) => ({ occasion_key: r.occasion_key, rule_vars: r.rule_vars }))

  it('a piece that came in since the wish: one follow-up, today, naming it and the lowest price', () => {
    expect(plan([wish()], [piece('a', 500), piece('n', 450)])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'wishlist',
        action: 'call',
        occasion_key: 'wish:w1:in:n',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { wish: 'Cuban link chain 14k', why: 'in', count: '2', sku: 'SKU-n', pieces: 'n', price_cents: '45000' },
      },
    ])
  })

  it('a second run plans nothing new; a later piece does', () => {
    const first = plan([wish()], [piece('a', 500), piece('n', 450)])
    expect(plan([wish()], [piece('a', 500), piece('n', 450)], asPrior(first))).toEqual([])
    const later = plan([wish()], [piece('a', 500), piece('n', 450), piece('p', 480)], asPrior(first))
    expect(later.map((r) => [r.occasion_key, r.rule_vars.pieces])).toEqual([['wish:w1:in:p', 'p']])
  })

  it('a lower price on what was there: one follow-up per new lowest price', () => {
    const r = plan([wish()], [piece('a', 400)])
    expect(r.map((x) => [x.occasion_key, x.rule_vars.why, x.rule_vars.price_cents])).toEqual([['wish:w1:price:40000', 'price', '40000']])
    expect(plan([wish()], [piece('a', 400)], asPrior(r))).toEqual([])
    expect(plan([wish()], [piece('a', 350)], asPrior(r)).map((x) => x.occasion_key)).toEqual(['wish:w1:price:35000'])
  })

  it('the came-in follow-up counts its price: no second one for the same news', () => {
    const first = plan([wish()], [piece('a', 500), piece('n', 450)])
    expect(plan([wish()], [piece('a', 450), piece('n', 450)], asPrior(first))).toEqual([])
  })

  it('a typed wish, a closed one, a held piece and another item match nothing', () => {
    expect(plan([wish({ item_key: null })], [piece('n', 1)])).toEqual([])
    expect(plan([wish({ removed_at: '2026-12-19T00:00:00Z' })], [piece('n', 1)])).toEqual([])
    expect(plan([wish()], [piece('h', 1, { reserved_order_id: 'o1' }), piece('x', 1, { same_item_key: 'other' })])).toEqual([])
  })

  it('a long wish is shortened in what the title is made of', () => {
    const r = plan([wish({ description: 'x'.repeat(80) })], [piece('n', 450)])
    expect(r[0].rule_vars.wish).toHaveLength(60)
    expect(r[0].rule_vars.wish.endsWith('…')).toBe(true)
  })
})

describe('opportunity_stalled', () => {
  const opp = (o: Partial<OppFact> = {}): OppFact => ({
    id: 'o1',
    customer_id: 'c1',
    title: 'Engagement ring',
    owner_id: 'u1',
    created_at: '2026-12-01T15:00:00Z',
    activity: ['2026-12-10T15:00:00Z'],
    has_open_followup: false,
    ...o,
  })
  const stalled = (opps: OppFact[], customers = people(cust('c1'))) =>
    planFollowups(ctx({}, { days: 7 }), { rule: 'opportunity_stalled', opportunities: opps, customers })

  it('N days with nothing done and no next step: a follow-up about it, today, keyed on the quiet day', () => {
    expect(stalled([opp()])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'opportunity_stalled',
        action: 'call',
        occasion_key: 'opp:o1:2026-12-10',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: 'o1',
        rule_vars: { title: 'Engagement ring', since: '2026-12-10' },
      },
    ])
    // 03:00 UTC on Dec 11 is Dec 10 in New York.
    expect(stalled([opp({ activity: ['2026-12-11T03:00:00Z'] })])[0].occasion_key).toBe('opp:o1:2026-12-10')
  })

  it('not while a follow-up is planned about it, nor before N days', () => {
    expect(stalled([opp({ has_open_followup: true })])).toEqual([])
    expect(stalled([opp({ activity: ['2026-12-15T15:00:00Z'] })])).toEqual([])
  })

  it('for its owner; else the customer\'s salesperson; else nobody', () => {
    expect(stalled([opp({ owner_id: 'gone' })])[0].assigned_to).toBe('u1')
    expect(stalled([opp({ owner_id: null })], people(cust('c1', { salesperson_id: 'gone' })))[0].assigned_to).toBeNull()
  })

  it('the last activity is the latest moment, junk ignored', () => {
    expect(lastActivityAt('2026-12-01T15:00:00Z', ['2026-12-10T15:00:00Z', '2026-12-05T15:00:00Z', 'junk'])).toBe('2026-12-10T15:00:00Z')
    expect(lastActivityAt('2026-12-01T15:00:00Z', [])).toBe('2026-12-01T15:00:00Z')
  })
})

describe('autoTitle and ruleVarsOf', () => {
  const words = (d: typeof en) => ({ titles: d.clienteling.auto.titles, dayMonth: d.clienteling.auto.dayMonth, dateKinds: d.clienteling.dates.kinds })
  const E = (rule: string, vars: Record<string, string>) => autoTitle(rule, vars, words(en), en.clienteling.months)

  it('writes each rule\'s title from what it kept', () => {
    expect(E('birthday', { on: '2026-12-27' })).toBe('Birthday on December 27')
    expect(E('date', { on: '2026-12-26', kind: 'other', label: 'Graduation' })).toBe('Graduation on December 26')
    expect(E('date', { on: '2026-12-27', kind: 'anniversary' })).toBe('Anniversary on December 27')
    expect(E('sale_thanks', { number: '1001', amount: '45000', on: '2026-12-17' })).toBe('Thank them for sale 1001 ($450.00)')
    expect(E('quote_no_answer', { number: 'Q-0007', sent_on: '2026-12-17' })).toBe('No answer yet on custom quote Q-0007 (sent December 17)')
    expect(E('layaway_paid', { number: 'L-12' })).toBe('Layaway L-12 is paid off: thank them')
    expect(E('wishlist', { wish: 'Cuban link', why: 'in', count: '2' })).toBe('Wish list: Cuban link is in stock (2)')
    expect(E('wishlist', { wish: 'Cuban link', why: 'price', price_cents: '40000' })).toBe('Wish list: Cuban link is now $400.00')
    expect(E('opportunity_stalled', { title: 'Engagement ring', since: '2026-12-10' })).toBe('Nothing done on "Engagement ring" since December 10')
    expect(E('nope', {})).toBeNull()
  })

  it('a customer\'s own words are never read as a pattern', () => {
    expect(E('wishlist', { wish: 'Ring $& $1 {count}', why: 'in', count: '1' })).toBe('Wish list: Ring $& $1 {count} is in stock (1)')
  })

  it('in Spanish, with the day before the month', () => {
    expect(autoTitle('birthday', { on: '2026-12-27' }, words(es), es.clienteling.months)).toBe('Cumpleaños el 27 de diciembre')
    for (const rule of RULE_KEYS) {
      const vars = { on: '2026-12-27', kind: 'anniversary', number: '7', amount: '100', sent_on: '2026-12-01', wish: 'x', why: 'in', count: '1', title: 't', since: '2026-12-01' }
      expect(autoTitle(rule, vars, words(es), es.clienteling.months)).not.toMatch(/[{}]/)
      expect(autoTitle(rule, vars, words(en), en.clienteling.months)).not.toMatch(/[{}]/)
    }
  })

  it('ruleVarsOf keeps string values only, from an object or its JSON', () => {
    expect(ruleVarsOf({ on: '2026-12-27', n: 3 })).toEqual({ on: '2026-12-27' })
    expect(ruleVarsOf('{"on":"2026-12-27"}')).toEqual({ on: '2026-12-27' })
    expect(ruleVarsOf('not json')).toBeNull()
    expect(ruleVarsOf(null)).toBeNull()
    expect(ruleVarsOf(['a'])).toBeNull()
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/lib/clienteling/auto-followups.test.ts`
Expected: FAIL — cannot find module `./auto-followups`.

- [ ] **Step 3: Write `src/lib/clienteling/auto-followups.ts`**

```ts
/**
 * The Sales CRM's automatic follow-ups (patches/0249; CLAUDE.md rule 68).
 * Pure — the browser imports it too: Settings → Sales CRM draws
 * FOLLOWUP_RULES, and every follow-up list draws a program-made title with
 * autoTitle in the reader's language.
 *
 * The daily job (/api/cron/clienteling-followups) reads the facts of each
 * rule that is on and asks planFollowups what to add; the database writes
 * them (clienteling_followups_auto_create, ON CONFLICT on the occasion), so a
 * second run adds nothing it already added. The program only ADDS
 * follow-ups: it never sends anything (spec D1).
 *
 * RULE_KEYS is also a CHECK on clienteling_rules.rule_key AND on
 * customer_followups.rule_key (0249): change all three. "Today" is always the
 * SHOP's day (rule 18), passed in.
 */

import { formatMoney } from '@/lib/format/money'
import { dayInTimezone } from '@/lib/pawn/math'
import { addDays, isYmd, type FollowupAction } from './followups'
import { cents } from './opportunities'
import { wishMatch, type StockPiece } from './wishlist'

export const RULE_KEYS = ['birthday', 'date', 'sale_thanks', 'quote_no_answer', 'layaway_paid', 'wishlist', 'opportunity_stalled'] as const
export type RuleKey = (typeof RULE_KEYS)[number]

export function isRuleKey(v: unknown): v is RuleKey {
  return typeof v === 'string' && (RULE_KEYS as ReadonlyArray<string>).includes(v)
}

/** A missed morning is caught up this many days back — never before the store turned the Sales CRM on. */
export const LOOKBACK_DAYS = 14

export type RuleDef = {
  /** Days before the occasion / after the event / with nothing done; null = it fires the day it happens. */
  days: { anchor: 'before' | 'after' | 'idle'; default: number; min: number; max: number } | null
  /** The thank-you's minimum in dollars; null = the rule has none. */
  minimum: { default: number } | null
  /** Only customers who have a salesperson. */
  onlyWithSalesperson: boolean
  action: FollowupAction
}

export const FOLLOWUP_RULES: Record<RuleKey, RuleDef> = {
  // Every pawn customer's ID gives a birthday (5,212 at Eddy's Jewelers): only Sales CRM customers.
  birthday: { days: { anchor: 'before', default: 7, min: 0, max: 60 }, minimum: null, onlyWithSalesperson: true, action: 'call' },
  date: { days: { anchor: 'before', default: 7, min: 0, max: 60 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  // $200 is the spec's placeholder (open question 2): each store sets its own.
  sale_thanks: { days: { anchor: 'after', default: 3, min: 0, max: 30 }, minimum: { default: 200 }, onlyWithSalesperson: false, action: 'call' },
  quote_no_answer: { days: { anchor: 'after', default: 3, min: 1, max: 30 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  layaway_paid: { days: { anchor: 'after', default: 1, min: 0, max: 30 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  wishlist: { days: null, minimum: null, onlyWithSalesperson: false, action: 'call' },
  opportunity_stalled: { days: { anchor: 'idle', default: 7, min: 1, max: 90 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
}

// ── A store's settings ──────────────────────────────────────────────────────

export type RuleSetting = { enabled: boolean; days: number | null; minimum: number | null }
/** A clienteling_rules row. */
export type RuleRow = { rule_key: string; is_enabled: boolean; offset_days: number | null; min_amount: number | null }

function clampDays(def: RuleDef, n: number): number | null {
  if (!def.days) return null
  return Math.min(def.days.max, Math.max(def.days.min, Math.round(n)))
}

/** Every rule as the store has it: its saved row, else the default (on, default days, default minimum). */
export function effectiveRuleSettings(rows: ReadonlyArray<RuleRow>): Record<RuleKey, RuleSetting> {
  const out = {} as Record<RuleKey, RuleSetting>
  for (const key of RULE_KEYS) {
    const def = FOLLOWUP_RULES[key]
    const row = rows.find((r) => r.rule_key === key)
    out[key] = {
      enabled: row ? row.is_enabled : true,
      days: def.days === null ? null : clampDays(def, row?.offset_days ?? def.days.default),
      minimum: def.minimum === null ? null : row?.min_amount != null ? Number(row.min_amount) : def.minimum.default,
    }
  }
  return out
}

/** What Settings → Sales CRM shows. */
export type RulesView = {
  settings: Record<RuleKey, RuleSetting>
  /** Whether the store also sends the automatic birthday MESSAGE (comm_automations 'birthday_greeting'). */
  birthdayMessage: 'on' | 'off' | 'unknown'
}

export type RuleInput = { rule_key: string; is_enabled: boolean; days: string; minimum: string }
export type CleanRule = { rule_key: RuleKey; is_enabled: boolean; offset_days: number | null; min_amount: number | null }
export type RuleSettingsError = 'bad_rule' | 'bad_days' | 'bad_minimum'

const DAYS = /^\d{1,3}$/
const DOLLARS = /^\d{1,8}(\.\d{1,2})?$/

/** What a manager typed on Settings → Sales CRM. An empty minimum is $0 (every sale). */
export function cleanRuleSettings(
  input: ReadonlyArray<RuleInput>,
): { ok: true; value: CleanRule[] } | { ok: false; error: RuleSettingsError; rule: string } {
  const seen = new Set<string>()
  const value: CleanRule[] = []
  for (const r of input) {
    const key = String(r?.rule_key ?? '')
    if (!isRuleKey(key) || seen.has(key)) return { ok: false, error: 'bad_rule', rule: key }
    seen.add(key)
    const def = FOLLOWUP_RULES[key]
    let offset_days: number | null = null
    if (def.days) {
      const d = String(r.days ?? '').trim()
      if (!DAYS.test(d) || Number(d) < def.days.min || Number(d) > def.days.max) return { ok: false, error: 'bad_days', rule: key }
      offset_days = Number(d)
    }
    let min_amount: number | null = null
    if (def.minimum) {
      const m = String(r.minimum ?? '').trim()
      if (m !== '' && !DOLLARS.test(m)) return { ok: false, error: 'bad_minimum', rule: key }
      min_amount = m === '' ? 0 : Number(m)
    }
    value.push({ rule_key: key, is_enabled: r.is_enabled === true, offset_days, min_amount })
  }
  return { ok: true, value }
}

// ── The facts the job reads ─────────────────────────────────────────────────

export type CustomerFact = {
  id: string
  salesperson_id: string | null
  deleted_at: string | null
  merged_into_id: string | null
  is_banned: boolean
  /** customer_preferences.no_followups ("Do not contact for sales"). */
  no_followups: boolean
}
export type BirthdayFact = CustomerFact & { date_of_birth: string }
export type DateFact = { id: string; customer_id: string; kind: string; label: string | null; month: number; day: number }
export type SaleFact = {
  id: string
  customer_id: string | null
  sale_number: string | null
  sale_kind: string
  status: string
  legacy_ref: string | null
  completed_at: string | null
  total: number
  returned_total: number
  deleted_at: string | null
  voided_at: string | null
}
export type QuoteFact = {
  id: string
  customer_id: string
  quote_number: string | null
  status: string
  sent_at: string | null
  deleted_at: string | null
  voided_at: string | null
}
export type LayawayFact = { id: string; customer_id: string; layaway_number: string | null; status: string; completed_at: string | null; deleted_at: string | null }
export type WishFact = {
  id: string
  customer_id: string
  description: string
  item_key: string | null
  price_when_added: number | null
  stock_when_added: string[]
  removed_at: string | null
  fulfilled_at: string | null
}
export type WishPiece = StockPiece & { sku: string }
/** An earlier wish-list follow-up of the store (any status). */
export type PriorAuto = { occasion_key: string; rule_vars: Record<string, string> | null }
export type OppFact = {
  id: string
  customer_id: string
  title: string
  owner_id: string | null
  created_at: string
  /** Moments something was done: stage moves, follow-ups about it closed, contacts with the customer. */
  activity: string[]
  has_open_followup: boolean
}

export type RuleFacts =
  | { rule: 'birthday'; customers: BirthdayFact[] }
  | { rule: 'date'; dates: DateFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'sale_thanks'; sales: SaleFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'quote_no_answer'; quotes: QuoteFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'layaway_paid'; layaways: LayawayFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'wishlist'; wishes: WishFact[]; pieces: WishPiece[]; prior: PriorAuto[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'opportunity_stalled'; opportunities: OppFact[]; customers: ReadonlyMap<string, CustomerFact> }

export type PlanContext = {
  /** The shop's today, YYYY-MM-DD. */
  today: string
  /** tenants.timezone */
  timezone: string
  /** tenants.clienteling_enabled_at */
  enabledAt: string
  /** Who can hold a follow-up at the store (loadStaffOptions). */
  activeStaff: ReadonlySet<string>
  setting: RuleSetting
}

/** A row for clienteling_followups_auto_create (the job adds the English title). */
export type PlannedFollowup = {
  customer_id: string
  rule_key: RuleKey
  occasion_key: string
  action: FollowupAction
  due_on: string
  assigned_to: string | null
  opportunity_id: string | null
  rule_vars: Record<string, string>
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** The day a month / day falls on in `year`. February 29 is February 28 in other years. */
export function occurrenceOn(year: number, month: number, day: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day
  return `${year}-${pad(month)}-${pad(d)}`
}

/** The latest of the moments (junk ignored). */
export function lastActivityAt(createdAt: string, moments: ReadonlyArray<string>): string {
  let best = createdAt
  let bestMs = Date.parse(createdAt)
  for (const m of moments) {
    const ms = Date.parse(m)
    if (Number.isFinite(ms) && (!Number.isFinite(bestMs) || ms > bestMs)) {
      best = m
      bestMs = ms
    }
  }
  return best
}

const WORDS_MAX = 60
function short(s: string): string {
  const t = s.trim()
  return t.length > WORDS_MAX ? `${t.slice(0, WORDS_MAX - 1)}…` : t
}

function usable(c: CustomerFact | undefined): c is CustomerFact {
  return c !== undefined && c.deleted_at === null && c.merged_into_id === null && !c.is_banned && !c.no_followups
}

/** The first candidate still on the store's Sales CRM staff, else nobody. */
function assignee(ctx: PlanContext, ...ids: Array<string | null>): string | null {
  for (const id of ids) if (id && ctx.activeStaff.has(id)) return id
  return null
}

/** Today or up to LOOKBACK_DAYS back, and never before the shop's day the switch went on. */
function inWindow(fire: string, ctx: PlanContext): boolean {
  return fire <= ctx.today && fire >= addDays(ctx.today, -LOOKBACK_DAYS) && fire >= dayInTimezone(ctx.enabledAt, ctx.timezone)
}

/** The coming occurrence of a month / day whose follow-up day is in the window (the day itself not passed). */
function comingOccasion(ctx: PlanContext, month: number, day: number, days: number): { on: string; fire: string } | null {
  const year = Number(ctx.today.slice(0, 4))
  for (const y of [year, year + 1]) {
    const on = occurrenceOn(y, month, day)
    if (on < ctx.today) continue
    const fire = addDays(on, -days)
    if (inWindow(fire, ctx)) return { on, fire }
  }
  return null
}

/** An event N days ago (the shop's days), at or after the switch went on, inside the window. */
function afterEvent(ctx: PlanContext, at: string | null, days: number): { day: string; fire: string } | null {
  if (!at) return null
  const ms = Date.parse(at)
  if (!Number.isFinite(ms) || ms < Date.parse(ctx.enabledAt)) return null
  const day = dayInTimezone(at, ctx.timezone)
  const fire = addDays(day, days)
  return inWindow(fire, ctx) ? { day, fire } : null
}

const THANKED_STATUSES: ReadonlyArray<string> = ['completed', 'partial_returned']

/** What earlier wish-list follow-ups already told, per wish: the pieces they named and the lowest price they gave. */
function toldByWish(prior: ReadonlyArray<PriorAuto>): Map<string, { pieces: Set<string>; lowestCents: number | null }> {
  const out = new Map<string, { pieces: Set<string>; lowestCents: number | null }>()
  for (const p of prior) {
    const m = /^wish:([^:]+):/.exec(p.occasion_key)
    if (!m) continue
    const entry = out.get(m[1]) ?? { pieces: new Set<string>(), lowestCents: null }
    for (const id of (p.rule_vars?.pieces ?? '').split(',')) if (id) entry.pieces.add(id)
    const price = p.rule_vars?.price_cents
    if (price && /^\d+$/.test(price)) {
      entry.lowestCents = entry.lowestCents === null ? Number(price) : Math.min(entry.lowestCents, Number(price))
    }
    out.set(m[1], entry)
  }
  return out
}

// ── The planner ─────────────────────────────────────────────────────────────

/** The follow-ups one rule adds for one store today. Same facts, same rows: the keys make a second run add nothing. */
export function planFollowups(ctx: PlanContext, facts: RuleFacts): PlannedFollowup[] {
  if (!ctx.setting.enabled) return []
  const days = ctx.setting.days ?? 0
  const def = FOLLOWUP_RULES[facts.rule]
  const out: PlannedFollowup[] = []
  const add = (r: Omit<PlannedFollowup, 'rule_key' | 'action'>) => out.push({ ...r, rule_key: facts.rule, action: def.action })

  switch (facts.rule) {
    case 'birthday': {
      for (const c of facts.customers) {
        if (!usable(c) || (def.onlyWithSalesperson && c.salesperson_id === null) || !isYmd(c.date_of_birth)) continue
        const when = comingOccasion(ctx, Number(c.date_of_birth.slice(5, 7)), Number(c.date_of_birth.slice(8, 10)), days)
        if (!when) continue
        add({
          customer_id: c.id,
          occasion_key: `birthday:${c.id}:${when.on.slice(0, 4)}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { on: when.on },
        })
      }
      break
    }
    case 'date': {
      for (const d of facts.dates) {
        const c = facts.customers.get(d.customer_id)
        if (!usable(c) || (def.onlyWithSalesperson && c.salesperson_id === null)) continue
        const when = comingOccasion(ctx, d.month, d.day, days)
        if (!when) continue
        add({
          customer_id: d.customer_id,
          occasion_key: `date:${d.id}:${when.on.slice(0, 4)}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: d.label ? { on: when.on, kind: d.kind, label: d.label } : { on: when.on, kind: d.kind },
        })
      }
      break
    }
    case 'sale_thanks': {
      const minimum = cents(ctx.setting.minimum ?? 0)
      for (const s of facts.sales) {
        if (s.customer_id === null || s.sale_kind !== 'retail' || s.legacy_ref !== null) continue
        if (s.deleted_at !== null || s.voided_at !== null || !THANKED_STATUSES.includes(s.status)) continue
        const c = facts.customers.get(s.customer_id)
        if (!usable(c)) continue
        const net = Math.max(0, cents(s.total) - cents(s.returned_total))
        if (net < minimum) continue
        const when = afterEvent(ctx, s.completed_at, days)
        if (!when) continue
        add({
          customer_id: s.customer_id,
          occasion_key: `sale:${s.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: s.sale_number ?? '', amount: String(net), on: when.day },
        })
      }
      break
    }
    case 'quote_no_answer': {
      for (const q of facts.quotes) {
        if (q.status !== 'sent' || q.deleted_at !== null || q.voided_at !== null) continue
        const c = facts.customers.get(q.customer_id)
        if (!usable(c)) continue
        const when = afterEvent(ctx, q.sent_at, days)
        if (!when) continue
        add({
          customer_id: q.customer_id,
          occasion_key: `quote:${q.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: q.quote_number ?? '', sent_on: when.day },
        })
      }
      break
    }
    case 'layaway_paid': {
      for (const l of facts.layaways) {
        if (l.status !== 'completed' || l.deleted_at !== null) continue
        const c = facts.customers.get(l.customer_id)
        if (!usable(c)) continue
        const when = afterEvent(ctx, l.completed_at, days)
        if (!when) continue
        add({
          customer_id: l.customer_id,
          occasion_key: `layaway:${l.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: l.layaway_number ?? '' },
        })
      }
      break
    }
    case 'wishlist': {
      const told = toldByWish(facts.prior)
      for (const w of facts.wishes) {
        const c = facts.customers.get(w.customer_id)
        if (!usable(c)) continue
        const m = wishMatch(w, facts.pieces)
        const had = told.get(w.id)
        const fresh = m.cameIn.filter((p) => !had?.pieces.has(p.id))
        const lowest = m.cheaper.length > 0 ? cents(m.cheaper[0].list_price) : null
        const base = { customer_id: w.customer_id, due_on: ctx.today, assigned_to: assignee(ctx, c.salesperson_id), opportunity_id: null }
        if (fresh.length > 0) {
          add({
            ...base,
            occasion_key: `wish:${w.id}:in:${fresh[0].id}`,
            rule_vars: {
              wish: short(w.description),
              why: 'in',
              count: String(m.available.length),
              sku: fresh[0].sku,
              pieces: fresh.map((p) => p.id).join(','),
              ...(lowest === null ? {} : { price_cents: String(lowest) }),
            },
          })
        } else if (lowest !== null && (had?.lowestCents == null || lowest < had.lowestCents)) {
          add({
            ...base,
            occasion_key: `wish:${w.id}:price:${lowest}`,
            rule_vars: { wish: short(w.description), why: 'price', sku: m.cheaper[0].sku, price_cents: String(lowest) },
          })
        }
      }
      break
    }
    case 'opportunity_stalled': {
      for (const o of facts.opportunities) {
        const c = facts.customers.get(o.customer_id)
        if (!usable(c) || o.has_open_followup) continue
        const since = dayInTimezone(lastActivityAt(o.created_at, o.activity), ctx.timezone)
        if (addDays(since, days) > ctx.today) continue
        add({
          customer_id: o.customer_id,
          occasion_key: `opp:${o.id}:${since}`,
          due_on: ctx.today,
          assigned_to: assignee(ctx, o.owner_id, c.salesperson_id),
          opportunity_id: o.id,
          rule_vars: { title: short(o.title), since },
        })
      }
      break
    }
  }
  return out
}

// ── The title, in the reader's language ─────────────────────────────────────

export type AutoTitleWords = {
  titles: Record<
    'birthday' | 'date' | 'sale_thanks' | 'quote_no_answer' | 'layaway_paid' | 'wishlist_in' | 'wishlist_price' | 'opportunity_stalled',
    string
  >
  /** '{month} {day}' in English, '{day} de {month}' in Spanish. */
  dayMonth: string
  dateKinds: Record<string, string>
}

/** `{name}` → its value. A value is put in as it is: never read as a pattern. */
function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, k: string) => (k in values ? values[k] : whole))
}

/** A program-made follow-up's title from its rule_vars; null for a rule this code does not know. */
export function autoTitle(
  rule: string,
  vars: Readonly<Record<string, string>>,
  words: AutoTitleWords,
  months: ReadonlyArray<string>,
): string | null {
  const day = (ymd: string | undefined) =>
    ymd && isYmd(ymd) ? fill(words.dayMonth, { month: months[Number(ymd.slice(5, 7)) - 1] ?? '', day: String(Number(ymd.slice(8, 10))) }) : ''
  const money = (c: string | undefined) => (c && /^\d+$/.test(c) ? formatMoney(Number(c) / 100) : '')
  const v = (k: string) => vars[k] ?? ''
  const T = words.titles
  switch (rule) {
    case 'birthday':
      return fill(T.birthday, { date: day(vars.on) })
    case 'date':
      return fill(T.date, { what: v('label') || words.dateKinds[v('kind')] || '', date: day(vars.on) })
    case 'sale_thanks':
      return fill(T.sale_thanks, { number: v('number'), amount: money(vars.amount) })
    case 'quote_no_answer':
      return fill(T.quote_no_answer, { number: v('number'), date: day(vars.sent_on) })
    case 'layaway_paid':
      return fill(T.layaway_paid, { number: v('number') })
    case 'wishlist':
      return vars.why === 'price'
        ? fill(T.wishlist_price, { wish: v('wish'), price: money(vars.price_cents) })
        : fill(T.wishlist_in, { wish: v('wish'), count: v('count') })
    case 'opportunity_stalled':
      return fill(T.opportunity_stalled, { title: v('title'), date: day(vars.since) })
    default:
      return null
  }
}

/** customer_followups.rule_vars as read (an object, or its JSON text): its string values, or null. */
export function ruleVarsOf(v: unknown): Record<string, string> | null {
  let o: unknown = v
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o)
    } catch {
      return null
    }
  }
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return null
  const out: Record<string, string> = {}
  for (const [k, x] of Object.entries(o)) if (typeof x === 'string') out[k] = x
  return out
}
```

Note on `fill`: a value containing `{count}` is not re-scanned (one pass over the TEMPLATE) — the "own words" test proves it.

- [ ] **Step 4: Run the tests** (after Task 3's words exist)

Run: `npx vitest run src/lib/clienteling/auto-followups.test.ts`
Expected: PASS, every test. A failure in `wishlist` means `wishMatch` (phase 5) differs from the one read on 2026-12-15 (`src/lib/clienteling/wishlist.ts`, committed 174a442): read it again, never copy its rule here.

- [ ] **Step 5: Lint, type check, commit**

```bash
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/auto-followups.ts src/lib/clienteling/auto-followups.test.ts
git commit -m "Sales CRM phase 6: the automatic follow-up rules (planFollowups) and their tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts`

Both files are very large. Find each place with Grep and read only that range. The Sales CRM block starts at `  clienteling: {` (≈ line 11181 in `en.ts`, 11169 in `es.ts`).

- [ ] **Step 1: A new block `auto` inside `clienteling`,** right after the `snippets: { … },` block. `en.ts`:

```ts
    auto: {
      title: 'Automatic follow-ups',
      subtitle: 'Every morning the program adds a follow-up to the salesperson\'s list for each of these occasions. It never texts or emails anyone: a person makes the contact.',
      badge: 'Automatic',
      before: 'days before',
      after: 'days after',
      idle: 'days with nothing done',
      sameDay: 'The day it happens',
      minimum: 'Only sales of at least $',
      save: 'Save automatic follow-ups',
      saving: 'Saving…',
      saved: 'Saved.',
      loadFailed: 'The automatic follow-ups could not be loaded. Reload the page.',
      notAllowed: 'You are not allowed to change the automatic follow-ups.',
      rules: {
        birthday: {
          name: 'Birthday coming',
          help: 'Before the birthday on the customer\'s record — only for customers who have a salesperson.',
        },
        date: {
          name: 'Important date coming',
          help: 'Before an anniversary or another date saved on the customer\'s Sales CRM page.',
        },
        sale_thanks: {
          name: 'Thank you after a sale',
          help: 'After a sale to a customer is completed. Not layaways (they have their own), not sales brought over from the old system, not voided or fully returned sales.',
        },
        quote_no_answer: {
          name: 'Custom quote with no answer',
          help: 'After a custom quote was sent, while the customer has neither accepted nor declined it.',
        },
        layaway_paid: {
          name: 'Layaway paid off',
          help: 'After a customer finishes paying a layaway.',
        },
        wishlist: {
          name: 'Wish list piece in stock',
          help: 'The day a piece of something on a customer\'s wish list comes in, or is priced lower than when it was added.',
        },
        opportunity_stalled: {
          name: 'Opportunity going cold',
          help: 'An open opportunity with no follow-up planned and nothing done on it (no call, visit, message or move) for this many days.',
        },
      },
      birthdayMessageOn: 'This store also sends the automatic birthday message (Settings > Communications). Both happen: the customer gets that message, and the salesperson gets this follow-up.',
      birthdayMessageOff: 'The automatic birthday message (Settings > Communications) is separate. If the store turns it on, the customer gets that message too.',
      dayMonth: '{month} {day}',
      titles: {
        birthday: 'Birthday on {date}',
        date: '{what} on {date}',
        sale_thanks: 'Thank them for sale {number} ({amount})',
        quote_no_answer: 'No answer yet on custom quote {number} (sent {date})',
        layaway_paid: 'Layaway {number} is paid off: thank them',
        wishlist_in: 'Wish list: {wish} is in stock ({count})',
        wishlist_price: 'Wish list: {wish} is now {price}',
        opportunity_stalled: 'Nothing done on "{title}" since {date}',
      },
    },
```

`es.ts`:

```ts
    auto: {
      title: 'Seguimientos automáticos',
      subtitle: 'Cada mañana el programa agrega un seguimiento a la lista del vendedor por cada una de estas ocasiones. Nunca le manda un texto ni un correo a nadie: el contacto lo hace una persona.',
      badge: 'Automático',
      before: 'días antes',
      after: 'días después',
      idle: 'días sin hacer nada',
      sameDay: 'El mismo día',
      minimum: 'Solo ventas de al menos $',
      save: 'Guardar seguimientos automáticos',
      saving: 'Guardando…',
      saved: 'Guardado.',
      loadFailed: 'No se pudieron cargar los seguimientos automáticos. Vuelva a cargar la página.',
      notAllowed: 'No tiene permiso para cambiar los seguimientos automáticos.',
      rules: {
        birthday: {
          name: 'Se acerca un cumpleaños',
          help: 'Antes del cumpleaños que está en la ficha del cliente — solo para clientes que tienen vendedor.',
        },
        date: {
          name: 'Se acerca una fecha importante',
          help: 'Antes de un aniversario u otra fecha guardada en la página del CRM de ventas del cliente.',
        },
        sale_thanks: {
          name: 'Agradecer después de una venta',
          help: 'Después de completar una venta a un cliente. No los apartados (tienen la suya), ni las ventas traídas del sistema anterior, ni las anuladas o devueltas por completo.',
        },
        quote_no_answer: {
          name: 'Cotización personalizada sin respuesta',
          help: 'Después de enviar una cotización personalizada, mientras el cliente no la haya aceptado ni rechazado.',
        },
        layaway_paid: {
          name: 'Apartado pagado',
          help: 'Después de que un cliente termina de pagar un apartado.',
        },
        wishlist: {
          name: 'Llegó algo de la lista de deseos',
          help: 'El día en que llega una pieza de algo que está en la lista de deseos de un cliente, o baja de precio desde que se agregó.',
        },
        opportunity_stalled: {
          name: 'Oportunidad que se enfría',
          help: 'Una oportunidad abierta sin seguimiento planeado y sin nada hecho (ni llamada, ni visita, ni mensaje, ni cambio de etapa) durante estos días.',
        },
      },
      birthdayMessageOn: 'Esta tienda también envía el mensaje automático de cumpleaños (Ajustes > Comunicaciones). Pasan las dos cosas: el cliente recibe ese mensaje y el vendedor recibe este seguimiento.',
      birthdayMessageOff: 'El mensaje automático de cumpleaños (Ajustes > Comunicaciones) es aparte. Si la tienda lo activa, el cliente también recibe ese mensaje.',
      dayMonth: '{day} de {month}',
      titles: {
        birthday: 'Cumpleaños el {date}',
        date: '{what} el {date}',
        sale_thanks: 'Agradecerle la venta {number} ({amount})',
        quote_no_answer: 'Sin respuesta a la cotización personalizada {number} (enviada el {date})',
        layaway_paid: 'Apartado {number} pagado: agradézcale',
        wishlist_in: 'Lista de deseos: {wish} está en existencia ({count})',
        wishlist_price: 'Lista de deseos: {wish} ahora cuesta {price}',
        opportunity_stalled: 'Nada hecho en "{title}" desde el {date}',
      },
    },
```

- [ ] **Step 2: Three error codes** in `clienteling.errors` (the block after `notes:`), at its end. `en.ts`:

```ts
      bad_rule: 'One of the automatic follow-ups is not one the program knows. Reload the page.',
      bad_days: 'Check the days: each must be a whole number within the range of its line.',
      bad_minimum: 'The minimum must be an amount in dollars and cents, like 200 or 199.99.',
```

`es.ts`:

```ts
      bad_rule: 'Uno de los seguimientos automáticos no es uno que el programa conozca. Vuelva a cargar la página.',
      bad_days: 'Revise los días: cada uno debe ser un número entero dentro del rango de su línea.',
      bad_minimum: 'El mínimo debe ser una cantidad en dólares y centavos, como 200 o 199.99.',
```

- [ ] **Step 3: The Settings card and page say what is on them now** — in `clienteling.snippets`, change two strings. `en.ts`:

```ts
      subtitle: 'Automatic follow-ups, and the ready-made messages your salespeople start from when they text or email a customer.',
      hubDescription: 'Automatic follow-ups, and ready-made messages for texts and emails to customers.',
```

`es.ts`:

```ts
      subtitle: 'Seguimientos automáticos, y los mensajes listos de los que parten sus vendedores cuando le escriben un texto o un correo a un cliente.',
      hubDescription: 'Seguimientos automáticos, y mensajes listos para textos y correos a clientes.',
```

- [ ] **Step 4: Admin's "Copy setup from…" names the two new counts** — in the `copyCounts: { … }` block (≈ line 850 `en.ts`, 846 `es.ts`), after `automatic_messages`. `en.ts`:

```ts
        sales_crm_rules: 'Sales CRM automatic follow-ups',
        ready_made_messages: 'ready-made messages',
```

`es.ts`:

```ts
        sales_crm_rules: 'seguimientos automáticos del CRM de ventas',
        ready_made_messages: 'mensajes listos',
```

- [ ] **Step 5: Type check, run Task 2's tests, commit**

```bash
npm run typecheck
npx vitest run src/lib/clienteling/auto-followups.test.ts
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 6: the words (EN + ES)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: typecheck exit 0 (a key in one file and not the other fails it); the Task 2 tests PASS. (If Task 2 was not committed yet because its tests waited for these words, commit Task 2 now, then this.)

---

### Task 4: The job's server side

**Files:**
- Modify: `src/lib/clienteling/wishlist-server.ts` (export `piecesOf`)
- Create: `src/lib/clienteling/auto-followups-server.ts`

Check every column named below against `src/types/database.ts` (grep the table's `Row:` block; never read that file whole). Verified on 2026-12-15: `customers` (salesperson_id, deleted_at, merged_into_id, is_banned, date_of_birth), `customer_preferences.no_followups`, `customer_dates` (kind, label, month, day, deleted_at), `sales` (customer_id, sale_number, sale_kind, status, legacy_ref, completed_at, total, returned_total, deleted_at, voided_at), `custom_quotes` (customer_id, quote_number, status, sent_at, deleted_at, voided_at), `layaways` (customer_id, layaway_number, status, completed_at, deleted_at), `customer_opportunities` (title, owner_id, created_at, closed_at), `customer_opportunity_events` (opportunity_id, created_at), `customer_touches` (customer_id, created_at, deleted_at — it has no `occurred_at`), `customer_followups` (opportunity_id, status, closed_at, rule_key, occasion_key), `tenants` (timezone, clienteling_enabled_at, has_clienteling, is_active, deleted_at), `comm_automations` (kind, is_enabled). `customer_wishlist_items` exists only after phase 5 (its columns per the phase 5 plan). Where a real column differs, use the real one and report it.

- [ ] **Step 1: Export `piecesOf`** — in `src/lib/clienteling/wishlist-server.ts`, change `async function piecesOf(` to `export async function piecesOf(` and give it this doc line (replace its existing one):

```ts
/** The available, undeleted pieces of these items, every page — what wishMatch is given (the wish card and phase 6's job). */
```

Its signature must be `(tenantId: string, keys: ReadonlyArray<string>) => Promise<(StockPiece & { sku: string })[]>`. If phase 5 built it differently (another name, other columns), use what is there and report it — never write a second reader of "the pieces of these items".

- [ ] **Step 2: Write `src/lib/clienteling/auto-followups-server.ts`**

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { getAutomationDef } from '@/lib/comms/automations'
import { en } from '@/lib/i18n/en'
import type { Json } from '@/types/database'
import { loadStaffOptions } from './server'
import { piecesOf } from './wishlist-server'
import {
  FOLLOWUP_RULES,
  LOOKBACK_DAYS,
  RULE_KEYS,
  autoTitle,
  effectiveRuleSettings,
  planFollowups,
  ruleVarsOf,
  type CustomerFact,
  type DateFact,
  type LayawayFact,
  type OppFact,
  type PlannedFollowup,
  type QuoteFact,
  type RuleFacts,
  type RuleKey,
  type RuleSetting,
  type RulesView,
  type SaleFact,
  type WishFact,
} from './auto-followups'

/**
 * The Sales CRM's automatic follow-ups, server side (patches/0249; CLAUDE.md
 * rule 68). clienteling_rules has RLS on and NO policy: read with the service
 * role, by the settings page after its permission check and by the daily job
 * (no user; the cron secret guards it).
 *
 * runAutoFollowups: for every store with the CRM on, each rule that is on is
 * read, planned by the pure planFollowups and written by the database
 * (clienteling_followups_auto_create: ON CONFLICT DO NOTHING, so a run can be
 * repeated). It ADDS follow-ups only — it never sends anything. A failed read
 * skips THAT rule for that store and is reported; it never plans from a
 * half-read list (rule 53). Every list that can pass 1,000 rows is paged
 * (allRows, rule 22).
 */

type Admin = ReturnType<typeof createAdminClient>
type Store = { id: string; timezone: string; clienteling_enabled_at: string }

/** The database function refuses more than this in one call. */
const WRITE_BATCH = 500
const DAY_MS = 86_400_000

export type StoreRun = {
  tenantId: string
  created: Partial<Record<RuleKey, number>>
  failed: { rule: RuleKey | 'store'; error: string }[]
}
export type AutoRun = { stores: StoreRun[]; failures: number }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ── Settings ────────────────────────────────────────────────────────────────

/** Every rule as the store has it (no row = the default). Throws when the read fails. */
export async function loadRuleSettings(tenantId: string): Promise<Record<RuleKey, RuleSetting>> {
  const { data, error } = await createAdminClient()
    .from('clienteling_rules')
    .select('rule_key, is_enabled, offset_days, min_amount')
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`clienteling rules: not read (${error.message})`)
  return effectiveRuleSettings(
    (data ?? []).map((r) => ({ ...r, min_amount: r.min_amount == null ? null : Number(r.min_amount) })),
  )
}

/** What Settings → Sales CRM shows; null when the rules could not be read (the page says so). */
export async function loadRulesView(tenantId: string): Promise<RulesView | null> {
  try {
    const settings = await loadRuleSettings(tenantId)
    const { data, error } = await createAdminClient()
      .from('comm_automations')
      .select('is_enabled')
      .eq('tenant_id', tenantId)
      .eq('kind', 'birthday_greeting')
      .maybeSingle()
    // An absent row means the automation's default (patches/0050).
    const on = data ? data.is_enabled : getAutomationDef('birthday_greeting')?.defaultEnabled === true
    return { settings, birthdayMessage: error ? 'unknown' : on ? 'on' : 'off' }
  } catch (e) {
    console.error('[clienteling auto] settings not read', message(e))
    return null
  }
}

// ── The facts ───────────────────────────────────────────────────────────────

/** Customers marked "Do not contact for sales". */
async function doNotContact(admin: Admin, tenantId: string): Promise<Set<string>> {
  const rows = await allRows<{ customer_id: string }>('clienteling_auto_no_followups', (lo, hi) =>
    admin
      .from('customer_preferences')
      .select('customer_id')
      .eq('tenant_id', tenantId)
      .eq('no_followups', true)
      .order('customer_id')
      .range(lo, hi),
  )
  return new Set(rows.map((r) => r.customer_id))
}

async function customerFacts(admin: Admin, tenantId: string, ids: Iterable<string>, dnc: ReadonlySet<string>): Promise<Map<string, CustomerFact>> {
  const out = new Map<string, CustomerFact>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data, error } = await admin
      .from('customers')
      .select('id, salesperson_id, deleted_at, merged_into_id, is_banned')
      .eq('tenant_id', tenantId)
      .in('id', part)
    if (error) throw new Error(`clienteling auto customers: not read (${error.message})`)
    for (const c of data ?? []) out.set(c.id, { ...c, no_followups: dnc.has(c.id) })
  }
  return out
}

/** Read events from here on: the look-back plus the rule's days and a margin, never before the switch went on. */
function since(store: Store, days: number, now: Date): string {
  const back = new Date(now.getTime() - (LOOKBACK_DAYS + days + 2) * DAY_MS).toISOString()
  return Date.parse(back) > Date.parse(store.clienteling_enabled_at) ? back : store.clienteling_enabled_at
}

async function loadFacts(admin: Admin, store: Store, rule: RuleKey, setting: RuleSetting, dnc: ReadonlySet<string>, now: Date): Promise<RuleFacts> {
  const t = store.id
  const from = since(store, setting.days ?? 0, now)
  switch (rule) {
    case 'birthday': {
      const rows = await allRows<Omit<CustomerFact, 'no_followups'> & { date_of_birth: string }>('clienteling_auto_birthdays', (lo, hi) => {
        let q = admin
          .from('customers')
          .select('id, salesperson_id, deleted_at, merged_into_id, is_banned, date_of_birth')
          .eq('tenant_id', t)
          .is('deleted_at', null)
          .is('merged_into_id', null)
          .not('date_of_birth', 'is', null)
        // Narrowing only: planFollowups applies the same rule.
        if (FOLLOWUP_RULES.birthday.onlyWithSalesperson) q = q.not('salesperson_id', 'is', null)
        return q.order('id').range(lo, hi)
      })
      return { rule, customers: rows.map((c) => ({ ...c, no_followups: dnc.has(c.id) })) }
    }
    case 'date': {
      const dates = await allRows<DateFact>('clienteling_auto_dates', (lo, hi) =>
        admin.from('customer_dates').select('id, customer_id, kind, label, month, day').eq('tenant_id', t).is('deleted_at', null).order('id').range(lo, hi),
      )
      return { rule, dates, customers: await customerFacts(admin, t, dates.map((d) => d.customer_id), dnc) }
    }
    case 'sale_thanks': {
      const sales = await allRows<SaleFact>('clienteling_auto_sales', (lo, hi) =>
        admin
          .from('sales')
          .select('id, customer_id, sale_number, sale_kind, status, legacy_ref, completed_at, total, returned_total, deleted_at, voided_at')
          .eq('tenant_id', t)
          .eq('sale_kind', 'retail')
          .not('customer_id', 'is', null)
          .is('legacy_ref', null)
          .gte('completed_at', from)
          .order('id')
          .range(lo, hi),
      )
      const clean = sales.map((s) => ({ ...s, total: Number(s.total), returned_total: Number(s.returned_total) }))
      return { rule, sales: clean, customers: await customerFacts(admin, t, clean.flatMap((s) => (s.customer_id ? [s.customer_id] : [])), dnc) }
    }
    case 'quote_no_answer': {
      const quotes = await allRows<QuoteFact>('clienteling_auto_quotes', (lo, hi) =>
        admin
          .from('custom_quotes')
          .select('id, customer_id, quote_number, status, sent_at, deleted_at, voided_at')
          .eq('tenant_id', t)
          .eq('status', 'sent')
          .gte('sent_at', from)
          .order('id')
          .range(lo, hi),
      )
      return { rule, quotes, customers: await customerFacts(admin, t, quotes.map((q) => q.customer_id), dnc) }
    }
    case 'layaway_paid': {
      const layaways = await allRows<LayawayFact>('clienteling_auto_layaways', (lo, hi) =>
        admin
          .from('layaways')
          .select('id, customer_id, layaway_number, status, completed_at, deleted_at')
          .eq('tenant_id', t)
          .eq('status', 'completed')
          .gte('completed_at', from)
          .order('id')
          .range(lo, hi),
      )
      return { rule, layaways, customers: await customerFacts(admin, t, layaways.map((l) => l.customer_id), dnc) }
    }
    case 'wishlist': {
      const wishes = await allRows<WishFact>('clienteling_auto_wishes', (lo, hi) =>
        admin
          .from('customer_wishlist_items')
          .select('id, customer_id, description, item_key, price_when_added, stock_when_added, removed_at, fulfilled_at')
          .eq('tenant_id', t)
          .is('removed_at', null)
          .is('fulfilled_at', null)
          .not('item_key', 'is', null)
          .order('id')
          .range(lo, hi),
      )
      const keys = [...new Set(wishes.flatMap((w) => (w.item_key ? [w.item_key] : [])))]
      const [pieces, prior, customers] = await Promise.all([
        piecesOf(t, keys),
        allRows<{ occasion_key: string; rule_vars: unknown }>('clienteling_auto_prior_wishes', (lo, hi) =>
          admin.from('customer_followups').select('occasion_key, rule_vars').eq('tenant_id', t).eq('rule_key', 'wishlist').order('id').range(lo, hi),
        ),
        customerFacts(admin, t, wishes.map((w) => w.customer_id), dnc),
      ])
      return {
        rule,
        wishes: wishes.map((w) => ({
          ...w,
          price_when_added: w.price_when_added == null ? null : Number(w.price_when_added),
          stock_when_added: w.stock_when_added ?? [],
        })),
        pieces,
        prior: prior.map((p) => ({ occasion_key: p.occasion_key, rule_vars: ruleVarsOf(p.rule_vars) })),
        customers,
      }
    }
    case 'opportunity_stalled': {
      const opps = await allRows<Omit<OppFact, 'activity' | 'has_open_followup'>>('clienteling_auto_opps', (lo, hi) =>
        admin
          .from('customer_opportunities')
          .select('id, customer_id, title, owner_id, created_at')
          .eq('tenant_id', t)
          .is('closed_at', null)
          .order('id')
          .range(lo, hi),
      )
      const open = new Set<string>()
      const moments = new Map<string, string[]>()
      const note = (key: string, at: string | null) => {
        if (!at) return
        const list = moments.get(key)
        if (list) list.push(at)
        else moments.set(key, [at])
      }
      for (const part of chunks(opps.map((o) => o.id), 100)) {
        const [openRows, closedRows, events] = await Promise.all([
          allRows<{ opportunity_id: string | null }>('clienteling_auto_opp_open', (lo, hi) =>
            admin.from('customer_followups').select('opportunity_id').eq('tenant_id', t).eq('status', 'open').in('opportunity_id', part).order('id').range(lo, hi),
          ),
          allRows<{ opportunity_id: string | null; closed_at: string | null }>('clienteling_auto_opp_closed', (lo, hi) =>
            admin.from('customer_followups').select('opportunity_id, closed_at').eq('tenant_id', t).neq('status', 'open').in('opportunity_id', part).order('id').range(lo, hi),
          ),
          allRows<{ opportunity_id: string; created_at: string }>('clienteling_auto_opp_events', (lo, hi) =>
            admin.from('customer_opportunity_events').select('opportunity_id, created_at').eq('tenant_id', t).in('opportunity_id', part).order('id').range(lo, hi),
          ),
        ])
        for (const r of openRows) if (r.opportunity_id) open.add(r.opportunity_id)
        for (const r of closedRows) if (r.opportunity_id) note(r.opportunity_id, r.closed_at)
        for (const r of events) note(r.opportunity_id, r.created_at)
      }
      const customerIds = [...new Set(opps.map((o) => o.customer_id))]
      const touched = new Map<string, string[]>()
      for (const part of chunks(customerIds, 100)) {
        const rows = await allRows<{ customer_id: string; created_at: string }>('clienteling_auto_opp_touches', (lo, hi) =>
          admin.from('customer_touches').select('customer_id, created_at').eq('tenant_id', t).is('deleted_at', null).in('customer_id', part).order('id').range(lo, hi),
        )
        for (const r of rows) {
          const list = touched.get(r.customer_id)
          if (list) list.push(r.created_at)
          else touched.set(r.customer_id, [r.created_at])
        }
      }
      const opportunities: OppFact[] = opps.map((o) => ({
        ...o,
        activity: [...(moments.get(o.id) ?? []), ...(touched.get(o.customer_id) ?? [])],
        has_open_followup: open.has(o.id),
      }))
      return { rule, opportunities, customers: await customerFacts(admin, t, customerIds, dnc) }
    }
  }
}

// ── Writing ─────────────────────────────────────────────────────────────────

const WORDS = { titles: en.clienteling.auto.titles, dayMonth: en.clienteling.auto.dayMonth, dateKinds: en.clienteling.dates.kinds }

/** The English title kept on the row; every screen draws it from rule_vars in the reader's language. */
function titleOf(r: PlannedFollowup): string {
  return (autoTitle(r.rule_key, r.rule_vars, WORDS, en.clienteling.months) ?? r.rule_key).slice(0, 120)
}

async function createFollowups(admin: Admin, tenantId: string, rows: ReadonlyArray<PlannedFollowup>): Promise<number> {
  let made = 0
  for (const part of chunks([...rows], WRITE_BATCH)) {
    const payload = part.map((r) => ({ ...r, title: titleOf(r) }))
    const { data, error } = await admin.rpc('clienteling_followups_auto_create', {
      p_tenant: tenantId,
      p_rows: payload as unknown as Json,
    })
    if (error) throw new Error(`clienteling_followups_auto_create: ${error.message}`)
    made += Number(data ?? 0)
  }
  return made
}

// ── The run ─────────────────────────────────────────────────────────────────

async function runStore(admin: Admin, store: Store, now: Date): Promise<StoreRun> {
  const run: StoreRun = { tenantId: store.id, created: {}, failed: [] }
  let settings: Record<RuleKey, RuleSetting>
  let dnc: Set<string>
  let activeStaff: Set<string>
  try {
    const [s, d, staff] = await Promise.all([loadRuleSettings(store.id), doNotContact(admin, store.id), loadStaffOptions(store.id)])
    settings = s
    dnc = d
    activeStaff = new Set(staff.map((x) => x.id))
  } catch (e) {
    run.failed.push({ rule: 'store', error: message(e) })
    return run
  }
  const today = todayInTimezone(store.timezone, now)
  for (const rule of RULE_KEYS) {
    const setting = settings[rule]
    if (!setting.enabled) continue
    try {
      const facts = await loadFacts(admin, store, rule, setting, dnc, now)
      const rows = planFollowups({ today, timezone: store.timezone, enabledAt: store.clienteling_enabled_at, activeStaff, setting }, facts)
      run.created[rule] = await createFollowups(admin, store.id, rows)
    } catch (e) {
      run.failed.push({ rule, error: message(e) })
    }
  }
  return run
}

/** Every store with the Sales CRM on, one after the other. Throws only when the list of stores cannot be read. */
export async function runAutoFollowups(now: Date = new Date()): Promise<AutoRun> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenants')
    .select('id, timezone, clienteling_enabled_at')
    .eq('has_clienteling', true)
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('id')
  if (error) throw new Error(`clienteling auto: the stores were not read (${error.message})`)
  const stores: StoreRun[] = []
  for (const s of data ?? []) {
    if (!s.clienteling_enabled_at) {
      // The 0241 trigger stamps it when the switch goes on; a store without it is reported, never planned.
      stores.push({ tenantId: s.id, created: {}, failed: [{ rule: 'store', error: 'clienteling_enabled_at is empty' }] })
      continue
    }
    stores.push(await runStore(admin, { id: s.id, timezone: s.timezone, clienteling_enabled_at: s.clienteling_enabled_at }, now))
  }
  for (const s of stores) for (const f of s.failed) console.error('[clienteling auto]', s.tenantId, f.rule, f.error)
  return { stores, failures: stores.reduce((n, s) => n + s.failed.length, 0) }
}
```

If the typed `select` strings give TypeScript a row shape that does not match a generic `allRows<…>` (for example `sale_kind` as an enum, `kind` as an enum on `comm_automations`), keep the generic (it is a cast inside `allRows`) — do not widen the queries. If `.eq('kind', 'birthday_greeting')` does not type-check, read `comm_automations.kind`'s type in `database.ts` and report it.

- [ ] **Step 3: Lint, type check, commit**

```bash
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/wishlist-server.ts src/lib/clienteling/auto-followups-server.ts
git commit -m "Sales CRM phase 6: the job's reads and writes (runAutoFollowups)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The daily job

**Files:**
- Create: `src/app/api/cron/clienteling-followups/route.ts`
- Modify: `vercel.json`, `src/lib/health/jobs.ts`
- Test: `src/lib/health/jobs.test.ts` (existing — it is the failing test)

- [ ] **Step 1: Add the job to `vercel.json` FIRST** (the existing test then fails: a scheduled job with no folder and no `CRON_JOBS` entry). Add, as the last entry of `crons`:

```json
    {
      "path": "/api/cron/clienteling-followups",
      "schedule": "30 11 * * *"
    }
```

(Put the comma after the `health-check` entry's closing brace.)

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/health/jobs.test.ts`
Expected: FAIL in "lists exactly the jobs vercel.json runs and the cron folders" — `clienteling-followups` is scheduled but has no folder / entry.

- [ ] **Step 3: The route** — `src/app/api/cron/clienteling-followups/route.ts`

```ts
/**
 * Cron — the Sales CRM's automatic follow-ups (patches/0249; CLAUDE.md
 * rule 68). Once a day, for every store with the Sales CRM on: birthdays and
 * saved dates coming, thank-yous after a sale, custom quotes with no answer,
 * layaways paid off, wish-list pieces in stock or cheaper, opportunities going
 * cold. It ADDS follow-ups to the salespeople's lists; it never texts or
 * emails anyone. See src/lib/clienteling/auto-followups-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` (withCronLog refuses anything
 * else before this runs). Cadence (vercel.json): 11:30 UTC — before any US
 * store opens, so each store's "today" is its new day. A rule that could not
 * be read answers 500 after every other rule and store ran, so Admin > System
 * health shows the job failing with the reason.
 */

import { NextResponse } from 'next/server'
import { runAutoFollowups } from '@/lib/clienteling/auto-followups-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle() {
  const run = await runAutoFollowups()
  return NextResponse.json(run, { status: run.failures > 0 ? 500 : 200 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('clienteling-followups', handle)
```

- [ ] **Step 4: The `CRON_JOBS` entry** — in `src/lib/health/jobs.ts`, after `'health-check': { maxGapHours: 26 },`:

```ts
  'clienteling-followups': { maxGapHours: 26 },
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run src/lib/health/jobs.test.ts`
Expected: PASS (both `CRON_JOBS` tests).

- [ ] **Step 6: Lint, type check, commit**

```bash
npx eslint src/app/api/cron/clienteling-followups src/lib/health
npm run typecheck
git add vercel.json src/lib/health/jobs.ts src/app/api/cron/clienteling-followups/route.ts
git commit -m "Sales CRM phase 6: the daily job (clienteling-followups, 11:30 UTC)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Do NOT call the route. It is proved by the pure tests and the dry run; its first run is production's (Task 10).

---

### Task 6: Settings → Sales CRM

**Files:**
- Modify: `src/app/(staff)/settings/clienteling/actions.ts`, `page.tsx`, `content.tsx`
- Create: `src/app/(staff)/settings/clienteling/rules-section.tsx`

- [ ] **Step 1: The save action** — append to `src/app/(staff)/settings/clienteling/actions.ts` (and add the imports at the top: `import { RULE_KEYS, cleanRuleSettings, type RuleInput, type RuleSettingsError } from '@/lib/clienteling/auto-followups'`):

```ts
/**
 * The automatic follow-ups (patches/0249): every rule's On, days and (the
 * thank-you's) minimum, all seven at once. Checked again here with
 * cleanRuleSettings — the same rule the screen uses. clienteling_rules has
 * RLS on and NO policy: written with the service role after manageScope.
 */
export async function saveFollowupRulesAction(input: ReadonlyArray<RuleInput>): Promise<Result<RuleSettingsError>> {
  const s = await manageScope()
  if (!s.ok) return s
  if (!Array.isArray(input) || input.length !== RULE_KEYS.length) return { ok: false, error: 'bad_rule' }
  const clean = cleanRuleSettings(input)
  if (!clean.ok) return { ok: false, error: clean.error }
  const now = new Date().toISOString()
  const { error } = await s.admin
    .from('clienteling_rules')
    .upsert(
      clean.value.map((r) => ({ tenant_id: s.tenantId, ...r, updated_by: s.userId, updated_at: now })),
      { onConflict: 'tenant_id,rule_key' },
    )
  if (error) {
    console.error('[clienteling] automatic follow-ups not saved', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'clienteling_rules',
    recordId: s.tenantId,
    changes: { rules: clean.value },
  })
  refresh()
  return { ok: true }
}
```

(`clienteling_rules`'s primary key is NOT partial, so this `upsert` is fine — unlike the follow-ups' occasion index.) If `logAudit`'s `changes` type refuses the array, pass `{ rules: JSON.parse(JSON.stringify(clean.value)) }` and report it.

- [ ] **Step 2: The section** — create `src/app/(staff)/settings/clienteling/rules-section.tsx`

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOLLOWUP_RULES, RULE_KEYS, type RuleKey, type RulesView } from '@/lib/clienteling/auto-followups'
import { saveFollowupRulesAction } from './actions'

const input =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10 disabled:opacity-50'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'

/** One line as typed: the numbers stay text until Save (the server checks them again). */
type Line = { enabled: boolean; days: string; minimum: string }

function linesOf(view: RulesView): Record<RuleKey, Line> {
  const out = {} as Record<RuleKey, Line>
  for (const k of RULE_KEYS) {
    const s = view.settings[k]
    out[k] = { enabled: s.enabled, days: s.days === null ? '' : String(s.days), minimum: s.minimum === null ? '' : String(s.minimum) }
  }
  return out
}

/** Settings → Sales CRM: the seven automatic follow-ups. `view` null = they could not be read. */
export function AutoFollowupRules({ view }: { view: RulesView | null }) {
  const { t } = useI18n()
  const a = t.clienteling.auto
  const errors = t.clienteling.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [lines, setLines] = useState<Record<RuleKey, Line> | null>(() => (view ? linesOf(view) : null))
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)

  const heading = (
    <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-navy">
      <CalendarCheck size={16} weight="bold" />
      {a.title}
    </h2>
  )
  if (!view || !lines) {
    return (
      <section className="rounded-xl border border-border bg-card p-5">
        {heading}
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {a.loadFailed}
        </p>
      </section>
    )
  }

  const set = (k: RuleKey, patch: Partial<Line>) => {
    setSaid(null)
    setLines({ ...lines, [k]: { ...lines[k], ...patch } })
  }
  const save = () =>
    start(async () => {
      const r = await saveFollowupRulesAction(
        RULE_KEYS.map((k) => ({ rule_key: k, is_enabled: lines[k].enabled, days: lines[k].days, minimum: lines[k].minimum })),
      )
      if (r.ok) {
        setSaid({ ok: true, text: a.saved })
        router.refresh()
      } else {
        setSaid({ ok: false, text: r.error === 'not_allowed' ? a.notAllowed : errors[r.error] ?? errors.failed })
      }
    })

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      {heading}
      <p className="mb-3 text-xs text-text-secondary">{a.subtitle}</p>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {RULE_KEYS.map((k) => {
          const def = FOLLOWUP_RULES[k]
          const line = lines[k]
          const words = a.rules[k]
          return (
            <li key={k} className="flex flex-wrap items-start justify-between gap-3 p-3">
              <label className="flex min-w-0 flex-1 items-start gap-2">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={line.enabled} onChange={(e) => set(k, { enabled: e.target.checked })} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground">{words.name}</span>
                  <span className="block text-xs text-text-secondary">{words.help}</span>
                  {k === 'birthday' ? (
                    <span className="mt-1 block text-xs text-muted">{view.birthdayMessage === 'on' ? a.birthdayMessageOn : a.birthdayMessageOff}</span>
                  ) : null}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-3">
                {def.days ? (
                  <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                    <input
                      type="number"
                      inputMode="numeric"
                      className={`${input} w-20 font-mono`}
                      min={def.days.min}
                      max={def.days.max}
                      step={1}
                      value={line.days}
                      disabled={!line.enabled}
                      onChange={(e) => set(k, { days: e.target.value })}
                    />
                    {a[def.days.anchor]}
                  </label>
                ) : (
                  <span className="text-xs text-text-secondary">{a.sameDay}</span>
                )}
                {def.minimum ? (
                  <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                    {a.minimum}
                    <input
                      type="text"
                      inputMode="decimal"
                      className={`${input} w-28 font-mono`}
                      value={line.minimum}
                      disabled={!line.enabled}
                      onChange={(e) => set(k, { minimum: e.target.value })}
                    />
                  </label>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {said ? (
        <p
          role={said.ok ? 'status' : 'alert'}
          className={`mt-3 rounded-md border px-3 py-2 text-sm ${said.ok ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger'}`}
        >
          {said.text}
        </p>
      ) : null}
      <div className="mt-3">
        <button type="button" className={primary} disabled={pending} onClick={save}>
          {pending ? a.saving : a.save}
        </button>
      </div>
    </section>
  )
}
```

(Not a `<form>`: Save is a button that calls the action with the lines' state, like the ready-made messages on the same page.)

- [ ] **Step 3: The page loads them** — in `src/app/(staff)/settings/clienteling/page.tsx`: import `loadRulesView` from `@/lib/clienteling/auto-followups-server`; replace the `const snippets = …` line and the return with:

```tsx
  const [snippets, rules] = await Promise.all([loadSnippets(ctx.tenantId, { activeOnly: false }), loadRulesView(ctx.tenantId)])
  // Someone with the Sales CRM keys and no settings key came from the Sales team page.
  return <ClientelingSettingsContent snippets={snippets} rules={rules} backTo={canOpenSettings(ctx.can) ? 'settings' : 'team'} />
```

and change the doc comment's "the automatic follow-ups join this page in phase 6" to "and the automatic follow-ups (patches/0249)".

- [ ] **Step 4: The content draws the section first** — in `src/app/(staff)/settings/clienteling/content.tsx`: add `import { AutoFollowupRules } from './rules-section'` and `import type { RulesView } from '@/lib/clienteling/auto-followups'`; add the prop

```tsx
  rules,
```

to the destructuring and

```tsx
  /** The automatic follow-ups; null = they could not be read. */
  rules: RulesView | null
```

to its type; and put `<AutoFollowupRules view={rules} />` right after `{error?.at === 'list' ? alert(error.text) : null}` (before the ready-made messages' `<section>`).

- [ ] **Step 5: Lint, type check, commit**

```bash
npx eslint "src/app/(staff)/settings/clienteling"
npm run typecheck
git add "src/app/(staff)/settings/clienteling"
git commit -m "Sales CRM phase 6: Settings > Sales CRM, the automatic follow-ups

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: A program-made follow-up on every screen

**Files:**
- Create: `src/components/clienteling/useFollowupTitle.ts`
- Modify: `src/lib/clienteling/followups-server.ts`, `src/lib/clienteling/timeline-server.ts`, `src/components/clienteling/FollowupList.tsx`, `CustomerFollowupsCard.tsx`, `CustomerContactCard.tsx`, `SendMessageForm.tsx`, `LogTouchForm.tsx`, `CustomerCrmTab.tsx`, `CustomerTimelineCard.tsx`

The line numbers below are as read on 2026-12-15; phase 5 may have moved them — find each place by its text.

- [ ] **Step 1: The hook** — `src/components/clienteling/useFollowupTitle.ts`

```ts
'use client'

import { useI18n } from '@/lib/i18n/context'
import { autoTitle } from '@/lib/clienteling/auto-followups'

export type TitledFollowup = { title: string; rule_key: string | null; rule_vars: Record<string, string> | null }

/**
 * A follow-up's title in the reader's language: a program-made one
 * (patches/0249) is written from its rule_vars; one a person typed shows as
 * typed. Every screen that shows a follow-up's title goes through this.
 */
export function useFollowupTitle(): (f: TitledFollowup) => string {
  const { t } = useI18n()
  const a = t.clienteling.auto
  const words = { titles: a.titles, dayMonth: a.dayMonth, dateKinds: t.clienteling.dates.kinds }
  return (f) => (f.rule_key && f.rule_vars ? autoTitle(f.rule_key, f.rule_vars, words, t.clienteling.months) ?? f.title : f.title)
}
```

- [ ] **Step 2: Follow-up reads carry `rule_key` and `rule_vars`** — in `src/lib/clienteling/followups-server.ts`:
  - import `import { ruleVarsOf } from './auto-followups'`;
  - `FollowupView` gains, after `opportunity_title`:

```ts
  /** Set on a follow-up the program made (patches/0249): its title is drawn from rule_vars. */
  rule_key: string | null
  rule_vars: Record<string, string> | null
```

  - `Raw` gains `rule_key: string | null` and `rule_vars: unknown`;
  - `COLS` becomes `'id, customer_id, action, title, note, due_on, due_time, assigned_to, status, outcome, closed_at, opportunity_id, rule_key, rule_vars'`;
  - in `withPeople`'s returned object, after `opportunity_title: …`:

```ts
    rule_key: r.rule_key,
    rule_vars: ruleVarsOf(r.rule_vars),
```

- [ ] **Step 3: `FollowupList.tsx`** — import `import { useFollowupTitle } from './useFollowupTitle'`; inside the component after `const activeStaff = …` add `const titleOf = useFollowupTitle()`; replace `{r.title}` (the line after `{showCustomer ? ' — ' : ''}`) with:

```tsx
                    {titleOf(r)}
                    {r.rule_key ? (
                      <span className="ml-2 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-info">
                        {c.auto.badge}
                      </span>
                    ) : null}
```

- [ ] **Step 4: `CustomerFollowupsCard.tsx`** — import the hook; `const titleOf = useFollowupTitle()` after `const f = …`; in the "Finished lately" list replace `{r.title}` with `{titleOf(r)}`.

- [ ] **Step 5: The contact forms' follow-up picker** — in `src/components/clienteling/CustomerContactCard.tsx` change the type to

```ts
export type ContactFollowup = { id: string; title: string; assigned_to: string | null; rule_key: string | null; rule_vars: Record<string, string> | null }
```

in `src/components/clienteling/CustomerCrmTab.tsx` change the `.map(...)` of `actable` to

```ts
    .map((f) => ({ id: f.id, title: f.title, assigned_to: f.assigned_to, rule_key: f.rule_key, rule_vars: f.rule_vars }))
```

and in BOTH `SendMessageForm.tsx` and `LogTouchForm.tsx`: import the hook, `const titleOf = useFollowupTitle()` after `const { t } = useI18n()`, and in the `<option>` of the follow-up picker replace `{f.title}` with `{titleOf(f)}`.

- [ ] **Step 6: The timeline** — in `src/lib/clienteling/timeline-server.ts`, the `customer_followups` source: the select becomes `'id, title, status, outcome, closed_at, closed_by, rule_key, rule_vars'` and the detail becomes

```ts
          detail: { title: r.title, ruleKey: r.rule_key, ruleVars: r.rule_vars ? JSON.stringify(r.rule_vars) : null },
```

(`detail` is `Record<string, string | null>`: the vars travel as JSON text.) In `src/components/clienteling/CustomerTimelineCard.tsx`: import `useFollowupTitle` from `./useFollowupTitle` and `ruleVarsOf` from `@/lib/clienteling/auto-followups`; `const titleOf = useFollowupTitle()` next to the other hooks at the top of the component; in `words()` replace `e.detail.title` in the `followup` branch:

```tsx
    if (e.source === 'followup') {
      const said = e.text === OUTCOME_CUSTOMER_DELETED ? c.followups.outcomeCustomerDeleted : e.text
      const title = titleOf({ title: e.detail.title ?? '', rule_key: e.detail.ruleKey ?? null, rule_vars: ruleVarsOf(e.detail.ruleVars) })
      return [title, said].filter(Boolean).join(' · ') || null
    }
```

- [ ] **Step 7: Run every Sales CRM test, lint, type check, commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling src/components/clienteling
npm run typecheck
git add src/components/clienteling src/lib/clienteling/followups-server.ts src/lib/clienteling/timeline-server.ts
git commit -m "Sales CRM phase 6: program-made follow-ups read in each person's language, tagged Automatic

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: every test green (the timeline's `mergeTimeline` tests do not look at `detail`); typecheck exit 0.

---

### Task 8: Read-only browser checks

**Files:**
- Modify: `scripts/smoke-browser.mjs`

- [ ] **Step 1: The Settings → Sales CRM check looks** — replace the line `['sales crm settings', '/settings/clienteling'],` with:

```js
  // Sales CRM phases 3 + 6: Settings > Sales CRM — the automatic follow-ups
  // (patches/0249) and the ready-made messages. Read-only: Save is never pressed.
  // At a store with the Sales CRM off it redirects to the dashboard.
  ['sales crm settings', '/settings/clienteling', async (page) => {
    const fail = (m) => { throw new Error(m) }
    if (!/\/settings\/clienteling$/.test(page.url())) { console.log('   redirected: the store has the Sales CRM off'); return }
    await page.getByRole('heading', { name: T('Automatic follow-ups') }).waitFor({ timeout: 15000 })
    const text = await page.locator('body').innerText()
    if (T('The automatic follow-ups could not be loaded. Reload the page.').test(text)) fail('the automatic follow-ups did not load')
    for (const name of ['Birthday coming', 'Thank you after a sale', 'Wish list piece in stock', 'Opportunity going cold']) {
      if (!T(name).test(text)) fail(`rule missing: ${name}`)
    }
    if (!(await page.getByRole('button', { name: T('Save automatic follow-ups') }).count())) fail('no Save automatic follow-ups button')
    if (!(await page.getByRole('heading', { name: T('Ready-made messages') }).count())) fail('no Ready-made messages section')
    await page.screenshot({ path: resolve(OUT_DIR, 'sales-crm-settings.png'), fullPage: true })
  }],
```

(`T(...)` turns an English string into a regex matching it in English or Spanish — read its definition at the top of the script; if it only takes strings from a list, add these there the way the other checks did.)

- [ ] **Step 2: Run them against the live shop, reading only** (start the dev server in the background, wait for port 3060, run, stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=sales crm"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: every check `clean`. Look at `.smoke/sales-crm-settings.png`: the Automatic follow-ups card above Ready-made messages, seven lines, the birthday line with its sentence about the automatic birthday message, the thank-you line with "Only sales of at least $ 200". Look at `.smoke/customer-sales-crm.png`: nothing changed (there are no program-made follow-ups yet).

- [ ] **Step 3: Commit**

```bash
npx eslint scripts/smoke-browser.mjs
git add scripts/smoke-browser.mjs
git commit -m "Sales CRM phase 6: browser check of Settings > Sales CRM

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The guide, What's new, the rules

**Files:**
- Modify: `docs/user-guides/sales-crm.md` (and any guide that says something phase 6 made untrue), `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`

- [ ] **Step 1: The guide** (`docs/user-guides/README.md` has the format; `src/lib/assistant/guides.test.ts` enforces it: every **bold** phrase is EXACTLY an English string of `en.ts`, every `backticked` text a real page path, never bold for emphasis). In `docs/user-guides/sales-crm.md`:
  1. Header: the summary adds "automatic follow-ups"; keywords add `automatic follow-up, automatic, birthday reminder, thank-you call, quote follow-up, layaway paid off, wish list in stock, cold opportunity, seguimiento automático, automático, recordatorio de cumpleaños, agradecer, cotización sin respuesta, apartado pagado, oportunidad fría`. `pages:` already lists `/settings/clienteling`.
  2. A new section **after "Ready-made messages (managers)"**, titled `## Automatic follow-ups (managers)`, with this content (adjust a bold phrase only if the string in `en.ts` changed):

```markdown
## Automatic follow-ups (managers)
Every morning the program adds follow-ups by itself for seven kinds of occasion. It only adds them to the list: it never texts or emails a customer. A person makes the contact, then marks the follow-up **Done** or **Not needed** like any other.

A follow-up the program made shows the tag **Automatic** next to its title, on **My day**, on the customer's Sales CRM page and on the **Sales team** page. It goes to the customer's salesperson. When the customer has no salesperson, or their salesperson no longer works here, it goes under **Nobody has these yet** on **My day**, where anyone can press **Take it**.

The seven:
- **Birthday coming**: a number of days before the birthday on the customer's record (7 unless the store changes it). Only for customers who have a salesperson, so the store's pawn customers are not all called on their birthday.
- **Important date coming**: a number of days before an anniversary or another date saved under **Important dates** on the customer's Sales CRM page.
- **Thank you after a sale**: a number of days after a sale to a customer is completed (3 unless changed), when the sale is at least the minimum the store sets (the sale's total less anything returned; $200 unless changed). Not for layaways (they have **Layaway paid off**), sales with no customer, sales brought over from the old system, or voided or fully returned sales.
- **Custom quote with no answer**: a number of days after a custom quote was sent, while the customer has neither accepted nor declined it.
- **Layaway paid off**: a number of days after a customer finishes paying a layaway (1 unless changed).
- **Wish list piece in stock**: the morning after a piece of something on a customer's wish list comes in, or is priced lower than when it was added. One follow-up per wish at a time; the same piece or the same price is never announced twice. A typed wish never fires.
- **Opportunity going cold**: an open opportunity with no follow-up planned and nothing done on it — no call, visit, message, stage move or finished follow-up — for a number of days (7 unless changed). It goes to the opportunity's owner, else the customer's salesperson. It is tied to the opportunity, so it becomes its next step.

The program skips customers who were deleted, merged or banned, and customers marked "Do not contact for sales".

Change them: **Settings** → the **Sales CRM** card (`/settings/clienteling`), the **Automatic follow-ups** card. Tick or untick each one, change its days (and, for **Thank you after a sale**, the minimum), then press **Save automatic follow-ups**. Only a person who manages the Sales CRM can open the page.

Things to know:
- It looks back two weeks, so a morning the program missed is caught up — a follow-up caught up late shows as late. It never looks before the day the store turned the Sales CRM on.
- Turning one off stops new ones; the ones already on the lists stay. Changing the days does not add a second follow-up for an occasion that already has one.
- The automatic birthday message (**Settings** → **Communications**) is separate. When both are on, the customer gets that message and the salesperson gets the follow-up; the line under **Birthday coming** says whether this store sends it.
```

  3. In "Rules to know", add one line: "The program adds follow-ups by itself every morning (see Automatic follow-ups); it never sends a text or an email."
  4. In "Common questions", add: "Why did a follow-up appear that nobody added?" (it is an automatic one — the **Automatic** tag; how to turn that kind off) and "Why is there no birthday follow-up for a customer with a birthday on file?" (only customers who have a salesperson; marked "Do not contact for sales"; the rule is off; the birthday is further away than the days set).
  5. Remove from every guide anything this made untrue: grep `docs/user-guides/` for "phase 6", "automatic follow", "a later update", "not yet" — phase 5's guide says "Will the customer be told when it comes in — not yet: a later update adds the follow-up"; change that answer to point at **Wish list piece in stock**.

Check every bold phrase you wrote exists in `en.ts` (`My day`, `Sales team`, `Nobody has these yet`, `Take it`, `Done`, `Not needed`, `Important dates`, `Settings`, `Sales CRM`, `Communications` — grep each; where one is not an exact string there, unbold it).

- [ ] **Step 2: `npm run kb`**, then `npx vitest run src/lib/assistant src/lib/help`. Expected: green.

- [ ] **Step 3: What's new** — first in `WHATS_NEW` (`src/lib/help/whats-new.ts`), id `2026-12-19-sales-crm-automatic-follow-ups` (date = the day it goes live; change both if later), written for the people at the counter:

EN title: `Sales CRM: automatic follow-ups`
EN body: `For stores with the Sales CRM: every morning the program now adds follow-ups to your list by itself — a birthday or an anniversary coming, a thank-you a few days after a sale, a custom quote with no answer, a layaway paid off, a wish-list piece that came in or got cheaper, and an opportunity with nothing done for a week. They show on My day with an "Automatic" tag, for the customer's salesperson (or under "Nobody has these yet"). The program never texts or emails anyone: you make the contact. A manager turns each one on or off, and sets its days and the thank-you's minimum, in Settings > Sales CRM.`

ES title: `CRM de ventas: seguimientos automáticos`
ES body: the same in the app's own Spanish words (check them in `es.ts`: "Mi día", "Automático", "Nadie tiene estos todavía" or whatever `myDay.unassigned` says, "Ajustes > CRM de ventas", "apartado", "lista de deseos", "cotización personalizada").

- [ ] **Step 4: CLAUDE.md** — three edits, in that file's style (terse; names the file and the function; says what must never be done):

  1. **Rule 51**, the `tenant_copy_setup()` bullet's "Also copied:" list: add "the Sales CRM's automatic follow-up settings (`clienteling_rules`, by rule key) and ready-made messages (`clienteling_snippets`, by title; a removed one never) — patches/0249".
  2. **Rule 68**, the "Ready-made messages" bullet: replace "NOT copied by `tenant_copy_setup` until phase 6 (with the automatic follow-up rules — one rewrite of that function)." with "Copied by `tenant_copy_setup` by title (patches/0249)."
  3. **Rule 68**, a new last bullet, **Automatic follow-ups** (patches/0249), carrying: the daily job `/api/cron/clienteling-followups` (11:30 UTC, `withCronLog`, `CRON_JOBS`) ADDS follow-ups and never sends anything; the ONE planner is the pure, tested `planFollowups` (`src/lib/clienteling/auto-followups.ts`) and the ONE writer `clienteling_followups_auto_create()` (insert guard `customer_followups_auto_guard`, flag `app.clienteling_auto`, `created_by` NULL; re-checks the customer — store, deleted, merged, banned, `no_followups` —, nulls a person `clienteling_is_staff` refuses, skips a closed opportunity; `ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL` — supabase-js upsert cannot name that partial index, so never write program-made follow-ups from app code); `RULE_KEYS` is ALSO two CHECKs (`clienteling_rules.rule_key`, `customer_followups.rule_key`) — change all three; a store's settings in `clienteling_rules` (RLS on, NO policy; NO row = `FOLLOWUP_RULES`' default, so a new rule reaches every store), saved by `saveFollowupRulesAction` (`clienteling.use` + `clienteling.manage` + switch) through `cleanRuleSettings`; occasion keys `birthday:<customer>:<year>`, `date:<date id>:<year>`, `sale:<id>`, `quote:<id>`, `layaway:<id>`, `wish:<id>:in:<piece>` / `wish:<id>:price:<cents>`, `opp:<id>:<day of last activity>` — never change a key's shape (it is what stops a second follow-up); event rules look back `LOOKBACK_DAYS` (14) and never before `clienteling_enabled_at`, `due_on` = the fire day; state rules (wish list, opportunity going cold) due today; the birthday rule only for customers WITH a salesperson (`onlyWithSalesperson`); Feb 29 = Feb 28 (`occurrenceOn`); the thank-you = retail, a customer, no `legacy_ref`, completed / partly returned, total − returned ≥ minimum in cents; the wish list uses `wishMatch` and the earlier wish follow-ups' `rule_vars.pieces` / `price_cents` so the same news is never told twice; "going cold" = no open follow-up about it and nothing done (stage move, follow-up about it closed, any touch with the customer) for N days, for the owner first; a program-made follow-up keeps `rule_vars` (frozen) and every screen draws its title with `useFollowupTitle()` → `autoTitle` in the reader's language — a new screen showing a follow-up's title uses it; a failed read skips THAT rule for that store and the run answers 500 (System health); no audit row per follow-up; no assistant lookup.

- [ ] **Step 5: Everything green, then commit**

```bash
npm run typecheck
npx vitest run
npx eslint src/lib/clienteling src/components/clienteling "src/app/(staff)/settings/clienteling" src/app/api/cron/clienteling-followups src/lib/help src/lib/health
git add docs/user-guides src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md
git commit -m "Sales CRM phase 6: guide, What's new, rules 51 and 68

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Independent review, Progress, push

- [ ] **Step 1: Independent code review.** Have the whole phase reviewed by a reviewer who did not write it (the commits since this plan's commit), given the code, not this plan's conclusions. Ask about: tenant isolation in every read of the job (every query filters `tenant_id`) and in the database function (a customer, opportunity or person of another store); the insert guard (can app code, a sign-in, or a replayed batch write a `rule_key` / `rule_vars`; can `rule_vars` change after); the partial-index `ON CONFLICT`; the planner against its tests and the spec's table (fire days in the SHOP's timezone, the look-back bounds, the switch day, Feb 29, the minimum in cents, the skips, a second run adds nothing, the wish list never repeating news); `allRows` on every list that can pass 1,000 rows; a failed read never planned from (rule 53) and reported as 500; the cron wrapper / `vercel.json` / `CRON_JOBS` trio; `tenant_copy_setup` (only the Sales CRM block changed; `v_src` / `v_dst`; `v_cols` untouched); the settings action (permission first, `cleanRuleSettings` on the server, audit); every title through `useFollowupTitle` (grep the components for `.title` on a follow-up); every word in EN + ES; the guide against the code. Fix what it finds; re-run the checks.

- [ ] **Step 2: Progress.** `Progress.txt`: the `OPERATION IN FLIGHT` block back to `OPERATION IN FLIGHT: none`, the RESUME block, a new numbered item, and PENDING IMMEDIATE = "after the first 11:30 UTC run in production: check Admin > System health (job `clienteling-followups` ok) and read-only `SELECT rule_key, count(*) FROM customer_followups WHERE rule_key IS NOT NULL GROUP BY 1` at Eddy's Jewelers; what Eddy tries (below); open question 2 ($200) still open; the birthday rule's 'only with a salesperson' is a decision Eddy may reverse (`FOLLOWUP_RULES.birthday.onlyWithSalesperson`)". Commit `Progress.txt` by path.

- [ ] **Step 3: Push** — `git push origin HEAD HEAD:main`. (Pushing to `main` deploys; the job's first run is the next 11:30 UTC.)

The report to Eddy names: the guide that changed (`docs/user-guides/sales-crm.md`); the permissions (no new one — Settings' automatic follow-ups need `clienteling.use` + `clienteling.manage`, managers by default; the job runs as the program); that the assistant has no lookup for automatic follow-ups; the decisions that change the spec (birthday only with a salesperson; "going cold" to the owner first; `rule_vars` for bilingual titles); the volume expected at Eddy's Jewelers (a handful a day); what was NOT pressed in a browser and that the job was never run against the live database before production.

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

1. **Settings → Sales CRM**: the **Automatic follow-ups** card shows seven lines, all ticked, with 7 / 7 / 3 and $200 / 3 / 1 / the day it happens / 7. Change the thank-you's minimum to 150 and press **Save automatic follow-ups**: "Saved."; reload: 150 stays.
2. Make yourself the salesperson of a test customer whose birthday is within 7 days. Next morning, after 7:30 a.m.: **My day** shows "Birthday on …" with the **Automatic** tag. Switch the screen to Spanish: it reads "Cumpleaños el …".
3. Sell something for $200 or more to a customer (not a walk-in). Three mornings later: "Thank them for sale … ($…)" for their salesperson.
4. Add a wish for a piece that is NOT in stock; receive or restore one of the same item. Next morning: "Wish list: … is in stock (1)". The morning after: nothing new.
5. Leave an opportunity a week with nothing done: "Nothing done on "…" since …", tied to it (the Pipeline card shows it as the next follow-up).
6. Untick a rule and save: no new ones of that kind the next morning; the ones already there stay.

## Self-review (done while writing)

- **Spec coverage:** the job `/api/cron/clienteling-followups` with `withCronLog`, `CRON_JOBS`, `vercel.json` (Task 5); every store with the switch on; facts per enabled rule; the pure tested `planFollowups(rule, facts, today)` — written as `planFollowups(ctx, facts)`, `ctx` carrying today, the timezone, the switch moment, the staff and the rule's setting (Task 2); `ON CONFLICT (tenant_id, rule_key, occasion_key) DO NOTHING` (Task 1, through the function); the seven rule keys with their defaults and `occasion_key`s (Task 2); 14-day look-back, never before `clienteling_enabled_at` (Task 2); assignment to the active salesperson else unassigned (Task 2 + the function); skips — deleted, merged, banned, `no_followups`, imported sale, voided or fully returned sale (Tasks 1, 2); Feb 29 (Task 2); `allRows` (Task 4); a failed read skips that rule for that store and the run reports it (Task 4, Task 5's 500); creates follow-ups only (everywhere); `clienteling_rules` with no row = default (Tasks 1, 2); Settings → Sales CRM: on / off, days, the thank-you's minimum, the ready-made messages page extended (Task 6), the card on the Settings page (exists since phase 3; its words updated, Task 3); the automatic birthday message keeps running and Settings says so next to the rule (Tasks 4, 6); `tenant_copy_setup` copies `clienteling_rules` and `clienteling_snippets` (Task 1); testing — each rule's fire day in the shop's timezone, the catch-up, the switch, Feb 29, the minimum, the skips, a second run (Task 2); the guide, What's new, CLAUDE.md (Task 9). Open question 2 ($200) kept as the default and still reported as open.
- **Placeholders:** none. Steps that edit existing files name the exact text to find and give the replacement (Tasks 6 steps 3–4, 7 steps 2–6, 9 steps 1 and 4) because the surrounding lines must be read where they are.
- **Names used across tasks:** `RULE_KEYS`, `RuleKey`, `isRuleKey`, `LOOKBACK_DAYS`, `FOLLOWUP_RULES` (`days { anchor, default, min, max }`, `minimum { default }`, `onlyWithSalesperson`, `action`), `RuleSetting`, `RuleRow`, `effectiveRuleSettings`, `RulesView` (`settings`, `birthdayMessage`), `RuleInput`, `CleanRule`, `RuleSettingsError` (`bad_rule / bad_days / bad_minimum`), `cleanRuleSettings`, `CustomerFact`, `BirthdayFact`, `DateFact`, `SaleFact`, `QuoteFact`, `LayawayFact`, `WishFact`, `WishPiece`, `PriorAuto`, `OppFact`, `RuleFacts`, `PlanContext`, `PlannedFollowup`, `occurrenceOn`, `lastActivityAt`, `planFollowups`, `AutoTitleWords` (`titles`, `dayMonth`, `dateKinds`), `autoTitle`, `ruleVarsOf` (Task 2); dictionary `clienteling.auto` (`title`, `subtitle`, `badge`, `before`, `after`, `idle`, `sameDay`, `minimum`, `save`, `saving`, `saved`, `loadFailed`, `notAllowed`, `rules.<key>.name/help`, `birthdayMessageOn/Off`, `dayMonth`, `titles.*`) and `clienteling.errors.bad_rule/bad_days/bad_minimum`, `copyCounts.sales_crm_rules/ready_made_messages` (Task 3); `piecesOf`, `loadRuleSettings`, `loadRulesView`, `runAutoFollowups`, `StoreRun`, `AutoRun` (Task 4); `saveFollowupRulesAction`, `AutoFollowupRules` (Task 6); `useFollowupTitle`, `TitledFollowup`, `FollowupView.rule_key/rule_vars`, `ContactFollowup.rule_key/rule_vars`, timeline detail `ruleKey/ruleVars` (Task 7); SQL `clienteling_rules`, `customer_followups.rule_vars`, `customer_followups_rule_key`, `customer_followups_rule_vars`, `customer_followups_auto_guard`, `clienteling_followups_auto_create`, result keys `sales_crm_rules` / `ready_made_messages` (Task 1) — each defined once and used with that spelling.

## Not verified while planning

- **Phase 5 is not built yet** (0248 not applied; `customer_wishlist_items` does not exist live — read-only check 2026-12-15). The `wishlist` loader's columns, `piecesOf`'s signature and its being private come from the phase 5 PLAN (`wishlist-server.ts` Task 4) — "Before you start" stops the build if phase 5 is missing.
- `INSERT … ON CONFLICT (cols) WHERE rule_key IS NOT NULL DO NOTHING` inferring the partial index inside a plpgsql function — standard Postgres, proved only by the dry run (`again_none`).
- That the dry run's `INSERT INTO tenants (name, tenant_type[, parent_tenant_id])` passes every trigger on `tenants` (only `name` is a required column without a default — read-only check), and that `tenant_copy_setup` runs between two empty branches (their `settings` rows may not exist; the function inserts one). If not, the block is fixed, not the patch.
- That inserting a customer with `is_banned = TRUE` and the three `banned_*` columns in one statement passes every check (no CHECK on them was found in the patches).
- The generated TypeScript of `clienteling_followups_auto_create` (`p_rows: Json`, `Returns: number`) and of `clienteling_rules` (exist only after `npm run db:types`); `comm_automations.kind`'s type accepting `'birthday_greeting'` in `.eq`.
- That `logAudit`'s `changes` accepts `{ rules: CleanRule[] }` (Task 6 names the fallback).
- TypeScript's definite assignment of `settings` / `dnc` / `activeStaff` after a `try` whose `catch` returns (it should; if not, initialise them from the `try`'s result object).
- That `T(...)` in `scripts/smoke-browser.mjs` accepts any English string (Task 8 says what to do if it reads from a list).
- The Spanish words against the app's own (Task 3 says to check them): "Ajustes", "en existencia", "Automático", "Oportunidad que se enfría".
- The line positions in `FollowupList.tsx`, `CustomerFollowupsCard.tsx`, `SendMessageForm.tsx`, `LogTouchForm.tsx`, `CustomerTimelineCard.tsx`, `timeline-server.ts` (read 2026-12-15; phase 5 edits the timeline files).
- How many follow-ups the first production runs add at Eddy's Jewelers beyond the counts listed in the decisions (2 customers with a salesperson and a birthday, 1 saved date, 0 retail sales to a customer and 0 quotes sent since the switch went on, 1 open opportunity; layaways paid off since 2026-12-14 not counted exactly).
