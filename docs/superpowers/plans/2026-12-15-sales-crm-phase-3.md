# Sales CRM — Phase 3 (timeline, log a call or visit, send a text or email) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a customer's Sales CRM tab a salesperson sees everything that ever happened with the customer in one **Timeline**, logs a call or a visit, and sends a text or an email they typed (often starting from one of the store's ready-made messages) — and each of those can mark a follow-up done in the same step.

**Architecture:** Two small tables: `customer_touches` (a contact a person made: append-only, a logged call or visit can be removed once, a sent message never) and `clienteling_snippets` (the store's ready-made messages). The timeline copies nothing: each source table is asked for its newest rows before a cursor and the pure `mergeTimeline()` orders them and cuts the page. A typed message goes through `dispatchMessage` — still the only way Sol Pawn messages a customer (rule 39) — with a new message kind `clienteling_message` that is sent as written instead of from a template. Who may be messaged is one pure rule, `messageBlock()`.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres (raw SQL in `patches/`), zod v4, vitest, the EN + ES dictionary, Phosphor icons.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` — phase 3 of six. Phases 1 and 2 are built (`docs/superpowers/plans/2026-12-14-sales-crm-phase-1.md`, `…-phase-2.md`): read CLAUDE.md **rule 68** and **rule 39** before anything else.

---

## Before you start — things this codebase does that you will not guess

- **Never touch an RLS policy** (rule 1). The two new tables get `ENABLE ROW LEVEL SECURITY` and NO policy; they are read and written with `createAdminClient()` (service role) ONLY after `requirePermission(tenantId, 'clienteling.use')` and `clientelingOn(tenantId)`.
- **Functions are locked** with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (rule 53).
- **Every message to a customer goes through `dispatchMessage`** (`src/lib/comms/dispatch.ts`, rule 39). Never call `sendSms` / `sendEmail` from Sales CRM code. No text goes out unless `customers.text_consent = 'yes'`; dispatch enforces it and this plan does not loosen it.
- **Local dev writes to the LIVE shop, and the Sales CRM is ON at Eddy's Jewelers.** Do not press a button in a browser that writes — above all not **Send**: it would text or email a real customer. Database behaviour is proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back.
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`. Before a LIVE migration, write the `OPERATION IN FLIGHT` block in `Progress.txt`; restore it to `OPERATION IN FLIGHT: none` after.
- **A new enum value cannot be used in the transaction that adds it** — which is why the message kind is its own patch (0244), applied before 0245.
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6). Words the CUSTOMER receives (the line added after a text, the unsubscribe line) are written in both languages in `src/lib/clienteling/messages.ts` and picked by the customer's language.
- **Dates and times on screen are the SHOP's** (`useShopTimeZone()` + `shortDateTime` from `src/lib/format/money.ts`).
- **A card added to the Settings page is added to `SETTINGS_CARDS` too** (rule 52; `src/lib/settings/hub-cards.test.ts` reads the page and fails otherwise).
- **Commit by path** (never `git add -A`: `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` is another session's file). End every commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Push with `git push origin HEAD HEAD:main` only where a task says so.
- A migration must be applied BEFORE code that uses it is pushed. If `patches/0244-*.sql` or `0245-*.sql` already exists, use the next free numbers everywhere this plan says 0244 / 0245.

## Decisions made while planning (not in the spec)

- **Consent (the spec's open question 1, answered the careful way; Eddy can loosen it later).** A message from the Sales CRM is a marketing message. It goes only to a customer with **Opted in to marketing** (`customers.marketing_opt_in` — the same yes the birthday and win-back messages already need). A TEXT also needs the recorded yes to texts (`text_consent = 'yes'`, rule 39, unchanged). An EMAIL carries the store's existing unsubscribe link, which turns the marketing yes off. Never to a customer marked "Do not contact for sales", never to one whose contact preference is "none". The whole rule is `messageBlock()` in `src/lib/clienteling/messages.ts` — one function to change.
- **The person chooses Text or Email.** Nothing switches channel silently: a channel that cannot be used is shown disabled with the reason, so the salesperson knows to call instead.
- **What a touch is, now:** `call`, `visit` (logged by hand) and `text`, `email` (written only by sending). A salesperson change is NOT a touch: the timeline reads `customer_salesperson_events` directly. `stage_change` arrives with opportunities (phase 4), which also adds `opportunity_id`.
- **No backdating.** A call or visit is logged when it is written (`created_at`); the spec's `occurred_at` is left out.
- **A send that the text / email service refuses still writes a touch** (`outcome = 'failed'`), so the timeline says who tried. A send refused BEFORE it reaches the service (no consent, no phone…) writes nothing.
- **Only a logged call or visit can be removed** — by who logged it, or with `clienteling.manage`. A sent message is never removed.
- **The timeline loads when the tab is first shown**, not with the customer page (about 17 small reads). Pawn tickets are on it where the store has pawn (the spec's assumption A5). A paid-off layaway is ONE line ("Layaway paid off", from its sale), not two.
- **When a pawn ticket closed** is `loans.updated_at` — the same clock the retention rule reads (rule 22).
- **Ready-made messages are edited at `/settings/clienteling`** (`clienteling.manage`), the page phase 6 adds the automatic follow-up rules to. They are listed by name; no manual order (the spec's `position` is left out until someone asks). `tenant_copy_setup` learns them in phase 6, together with the rules — one rewrite of that function instead of two.
- **Variables are filled when the salesperson picks the ready-made message**, so they read and edit the real words. A message that still has a `{{…}}` in it is refused.
- **A text gets "Call us: <store phone>" on its own last line** when the store has a phone and the message does not already contain it — a reply to the store's texting number is not read (spec D3).
- **Log and Message on a follow-up row open the customer's tab with the form ready** (`?tab=crm&do=log|message&followup=<id>`). A message is written in ONE place.
- **Fixing a phase 2 gap:** `/clienteling` was never added to the proxy's `STAFF_PATH_PREFIXES` (`src/proxy.ts`). The pages' own guards cover it, but the file's rule is a line per staff folder. Task 5 adds it.
- **No new permission.** `clienteling.use`: the timeline, logging, sending, removing your own logged call or visit. `clienteling.manage`: removing anyone's, and the ready-made messages.

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0244-clienteling-message-kind.sql` | new | `message_kind` value `clienteling_message` |
| `patches/0245-clienteling-phase-3.sql` | new | `customer_touches` + guard; `clienteling_snippets` + guard; the merge trigger moves touches |
| `src/lib/clienteling/touches.ts` (+ test) | new | Pure: touch kinds / outcomes, `cleanTouch`, `mayRemoveTouch`, `followupOutcomeFrom` |
| `src/lib/clienteling/messages.ts` (+ test) | new | Pure: `messageBlock`, `cleanClientMessage`, snippets (`fillSnippet`, `cleanSnippet`, examples), the endings |
| `src/lib/clienteling/timeline.ts` (+ test) | new | Pure: `TimelineEvent`, `tsSortKey`, `mergeTimeline`, the cursor |
| `src/lib/comms/dispatch.ts` | edit | `typed` message for kind `clienteling_message` |
| `src/lib/clienteling/followup-writes.ts` | new | Server: the scope / actable / close helpers moved out of the follow-up actions so two action files share them |
| `src/app/(staff)/clienteling/actions.ts` | edit | Uses the shared helpers (no behaviour change) |
| `src/proxy.ts` | edit | `/clienteling` in the staff paths |
| `src/lib/clienteling/server.ts` | edit | export `mergedCustomerIds` |
| `src/lib/clienteling/contact-server.ts` | new | Server: who can be messaged (`loadMessageParty`, `loadContactFacts`), `loadSnippets` |
| `src/lib/clienteling/timeline-server.ts` | new | Server: `loadCustomerTimeline` |
| `src/app/(staff)/clienteling/contact-actions.ts` | new | `logTouchAction`, `removeTouchAction`, `sendClientMessageAction`, `loadTimelineAction` |
| `src/components/clienteling/CustomerContactCard.tsx`, `LogTouchForm.tsx`, `SendMessageForm.tsx` | new | The Contact card and its two forms (client) |
| `src/components/clienteling/CustomerTimelineCard.tsx` | new | The timeline (client) |
| `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx`, `FollowupList.tsx` | edit | Mount the two cards; Log / Message on a follow-up row |
| `src/app/(staff)/customers/[id]/page.tsx` | edit | `?do=`, `?followup=`, `?channel=` |
| `src/app/(staff)/settings/clienteling/page.tsx`, `content.tsx`, `actions.ts` | new | Settings → Sales CRM: ready-made messages |
| `src/app/(staff)/settings/page.tsx`, `content.tsx`, `src/lib/settings/hub-cards.ts`, `src/components/settings/settings-card-icons.ts`, `src/app/(staff)/clienteling/team/content.tsx` | edit | The Settings card; a link from the Sales team page |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/sales-crm.md`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migrations

**Files:**
- Create: `patches/0244-clienteling-message-kind.sql`
- Create: `patches/0245-clienteling-phase-3.sql`
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts` (two lines each, so the type check stays green once the new kind is in the generated types)
- Regenerate: `src/types/database.ts`

- [ ] **Step 1: Write 0244**

Create `patches/0244-clienteling-message-kind.sql` with exactly this:

```sql
-- ───────────────────────────────────────────────────────────────────────────
-- 0244 — message_kind: 'clienteling_message'
-- ───────────────────────────────────────────────────────────────────────────
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it (same split as 0165 → 0166 and 0236 → 0237).
--
-- 'clienteling_message' is a text or email a salesperson TYPED to a customer
-- from the Sales CRM (phase 3). It has no template: dispatchMessage sends it
-- as written (rule 39 still decides whether it may go at all).

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'clienteling_message';
```

- [ ] **Step 2: Write 0245**

Create `patches/0245-clienteling-phase-3.sql` with exactly this:

```sql
-- 0245 — Sales CRM (clienteling), phase 3: contacts and ready-made messages
-- (Eddy, 2026-12-15; spec
-- docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
-- Apply AFTER 0244.
--
-- 1. customer_touches: a contact a PERSON made with a customer — a call or a
--    visit they logged, a text or an email they sent. Append-only. A logged
--    call or visit can be removed ONCE; a sent message never. RLS on, NO
--    policy. The kinds and outcomes are also in src/lib/clienteling/touches.ts.
-- 2. clienteling_snippets: the store's ready-made messages. Never hard-deleted.
--    RLS on, NO policy.
-- 3. A merged customer's touches follow the kept customer.
--
-- Rollback: re-run 0243's clienteling_follow_merge; DROP TABLE
-- clienteling_snippets, customer_touches (their triggers and guard functions
-- go with them: DROP FUNCTION clienteling_snippets_guard, customer_touches_guard).
-- ============================================================================

-- 1. Contacts -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_touches (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  customer_id    UUID NOT NULL REFERENCES public.customers(id),
  -- The follow-up this contact was made for, when there was one.
  followup_id    UUID REFERENCES public.customer_followups(id),
  -- The list is also TOUCH_KINDS in src/lib/clienteling/touches.ts.
  kind           TEXT NOT NULL CHECK (kind IN ('call', 'visit', 'text', 'email')),
  outcome        TEXT NOT NULL,
  body           TEXT CHECK (body IS NULL OR length(body) <= 2000),
  -- A text / email touch points at the message that went out: that row holds
  -- its words and whether it was delivered.
  message_log_id UUID REFERENCES public.message_log(id),
  by_user        UUID NOT NULL REFERENCES auth.users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  deleted_by     UUID REFERENCES auth.users(id),
  -- Also TOUCH_OUTCOMES in src/lib/clienteling/touches.ts.
  CONSTRAINT customer_touches_outcome CHECK (
       (kind = 'call'  AND outcome IN ('reached', 'voicemail', 'no_answer', 'wrong_number'))
    OR (kind = 'visit' AND outcome IN ('came_in', 'no_show'))
    OR (kind IN ('text', 'email') AND outcome IN ('sent', 'failed'))
  ),
  CONSTRAINT customer_touches_message CHECK ((kind IN ('text', 'email')) = (message_log_id IS NOT NULL)),
  CONSTRAINT customer_touches_removed CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_touches_customer
  ON public.customer_touches (tenant_id, customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_customer_touches_message
  ON public.customer_touches (message_log_id) WHERE message_log_id IS NOT NULL;
ALTER TABLE public.customer_touches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_touches FROM anon, authenticated;

-- Written once. The only changes ever allowed: the one-time removal of a
-- logged call or visit, and a merge moving it to the kept customer.
CREATE OR REPLACE FUNCTION public.customer_touches_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_store' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.followup_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM customer_followups f
          WHERE f.id = NEW.followup_id AND f.tenant_id = NEW.tenant_id
            AND f.customer_id = NEW.customer_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_followup' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.message_log_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM message_log m
          WHERE m.id = NEW.message_log_id AND m.tenant_id = NEW.tenant_id
            AND m.customer_id = NEW.customer_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_message' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.followup_id IS DISTINCT FROM OLD.followup_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.outcome IS DISTINCT FROM OLD.outcome
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.message_log_id IS DISTINCT FROM OLD.message_log_id
     OR NEW.by_user IS DISTINCT FROM OLD.by_user
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     OR NEW.deleted_by IS DISTINCT FROM OLD.deleted_by THEN
    -- Removed once; never un-removed; a sent message is never removed.
    IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL OR OLD.message_log_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_touches_guard ON public.customer_touches;
CREATE TRIGGER trg_customer_touches_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_touches
FOR EACH ROW EXECUTE FUNCTION public.customer_touches_guard();
REVOKE ALL ON FUNCTION public.customer_touches_guard() FROM PUBLIC, anon, authenticated;

-- 2. Ready-made messages ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clienteling_snippets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id),
  title      TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 60),
  -- 600 = the longest text the Sales CRM sends (TEXT_MAX in messages.ts).
  body_en    TEXT NOT NULL CHECK (length(btrim(body_en)) BETWEEN 1 AND 600),
  -- NULL = a Spanish-speaking customer gets the English one.
  body_es    TEXT CHECK (body_es IS NULL OR length(btrim(body_es)) BETWEEN 1 AND 600),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES auth.users(id),
  CONSTRAINT clienteling_snippets_removed CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_clienteling_snippets_store
  ON public.clienteling_snippets (tenant_id) WHERE deleted_at IS NULL;
ALTER TABLE public.clienteling_snippets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.clienteling_snippets FROM anon, authenticated;

-- Never hard-deleted; a removed one never changes again.
CREATE OR REPLACE FUNCTION public.clienteling_snippets_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'clienteling_snippet_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.deleted_at IS NOT NULL
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'clienteling_snippet_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_clienteling_snippets_guard ON public.clienteling_snippets;
CREATE TRIGGER trg_clienteling_snippets_guard
BEFORE UPDATE OR DELETE ON public.clienteling_snippets
FOR EACH ROW EXECUTE FUNCTION public.clienteling_snippets_guard();
REVOKE ALL ON FUNCTION public.clienteling_snippets_guard() FROM PUBLIC, anon, authenticated;

-- 3. Merge ------------------------------------------------------------------------
-- 0243's function, plus the touches.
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
REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
```

Before going on, open `patches/0243-clienteling-phase-2.sql` and compare its `clienteling_follow_merge` with the one above: they must differ ONLY by the `UPDATE customer_touches` statement. If 0243's has anything else this plan's copy lacks, keep 0243's text and add only that statement.

- [ ] **Step 3: Apply 0244 (live)**

It adds one unused value to a list; nothing reads it yet. Write the `OPERATION IN FLIGHT` block in `Progress.txt` first (What: "apply patches/0244 then 0245, Sales CRM phase 3"; On done: "db:types, kind labels, commit"), then:

```bash
node scripts/apply-migration.mjs patches/0244-clienteling-message-kind.sql
```

Expected: HTTP 201, no error.

- [ ] **Step 4: Dry run 0245**

Make a scratch copy of `patches/0245-clienteling-phase-3.sql` (in the scratchpad, not in `patches/`) with the last line (`NOTIFY pgrst, 'reload schema';`) removed and this block appended, then apply the scratch copy with `node scripts/apply-migration.mjs <scratch file>`:

```sql
DO $$
DECLARE
  v_tenant UUID;
  v_cust   UUID;
  v_user   UUID;
  v_touch  UUID;
  v_msg    UUID;
  v_snip   UUID;
  r_no_delete         BOOLEAN := FALSE;
  r_frozen            BOOLEAN := FALSE;
  r_bad_outcome       BOOLEAN := FALSE;
  r_needs_message     BOOLEAN := FALSE;
  r_remove_once       BOOLEAN := FALSE;
  r_message_kept      BOOLEAN := FALSE;
  r_wrong_store       BOOLEAN := FALSE;
  r_snippet_no_delete BOOLEAN := FALSE;
BEGIN
  SELECT c.tenant_id, c.id INTO v_tenant, v_cust
    FROM customers c
   WHERE c.deleted_at IS NULL AND c.merged_into_id IS NULL
   ORDER BY c.created_at LIMIT 1;
  SELECT ut.user_id INTO v_user
    FROM user_tenants ut
   WHERE ut.tenant_id = v_tenant AND ut.is_active AND ut.user_id IS NOT NULL LIMIT 1;

  INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, body, by_user)
  VALUES (v_tenant, v_cust, 'call', 'reached', 'dry run', v_user) RETURNING id INTO v_touch;

  BEGIN DELETE FROM customer_touches WHERE id = v_touch;
  EXCEPTION WHEN OTHERS THEN r_no_delete := (SQLERRM = 'customer_touch_append_only'); END;

  BEGIN UPDATE customer_touches SET body = 'changed' WHERE id = v_touch;
  EXCEPTION WHEN OTHERS THEN r_frozen := (SQLERRM = 'customer_touch_append_only'); END;

  BEGIN INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, by_user)
        VALUES (v_tenant, v_cust, 'call', 'came_in', v_user);
  EXCEPTION WHEN check_violation THEN r_bad_outcome := TRUE; END;

  BEGIN INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, by_user)
        VALUES (v_tenant, v_cust, 'text', 'sent', v_user);
  EXCEPTION WHEN check_violation THEN r_needs_message := TRUE; END;

  -- Removed once; a second removal is refused (clock_timestamp: now() is the
  -- same instant for the whole transaction and would change nothing).
  UPDATE customer_touches SET deleted_at = now(), deleted_by = v_user WHERE id = v_touch;
  BEGIN UPDATE customer_touches SET deleted_at = clock_timestamp() WHERE id = v_touch;
  EXCEPTION WHEN OTHERS THEN r_remove_once := (SQLERRM = 'customer_touch_append_only'); END;

  -- A sent message is never removed.
  INSERT INTO message_log (tenant_id, customer_id, channel, kind, status, to_address, body_rendered)
  VALUES (v_tenant, v_cust, 'email', 'clienteling_message', 'sent', 'dry-run@example.invalid', 'dry run')
  RETURNING id INTO v_msg;
  INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, message_log_id, by_user)
  VALUES (v_tenant, v_cust, 'email', 'sent', v_msg, v_user) RETURNING id INTO v_touch;
  BEGIN UPDATE customer_touches SET deleted_at = now(), deleted_by = v_user WHERE id = v_touch;
  EXCEPTION WHEN OTHERS THEN r_message_kept := (SQLERRM = 'customer_touch_append_only'); END;

  -- A customer that is not this store's (the guard runs before the foreign key).
  BEGIN INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, by_user)
        VALUES (v_tenant, gen_random_uuid(), 'call', 'reached', v_user);
  EXCEPTION WHEN OTHERS THEN r_wrong_store := (SQLERRM = 'customer_touch_wrong_store'); END;

  INSERT INTO clienteling_snippets (tenant_id, title, body_en, created_by, updated_by)
  VALUES (v_tenant, 'Dry run', 'Hello {{first_name}}', v_user, v_user) RETURNING id INTO v_snip;
  BEGIN DELETE FROM clienteling_snippets WHERE id = v_snip;
  EXCEPTION WHEN OTHERS THEN r_snippet_no_delete := (SQLERRM = 'clienteling_snippet_no_delete'); END;

  RAISE EXCEPTION 'DRY RUN: no_delete=% frozen=% bad_outcome=% needs_message=% remove_once=% message_kept=% wrong_store=% snippet_no_delete=%',
    r_no_delete, r_frozen, r_bad_outcome, r_needs_message, r_remove_once, r_message_kept, r_wrong_store, r_snippet_no_delete;
END $$;
```

Expected: the command fails with
`DRY RUN: no_delete=t frozen=t bad_outcome=t needs_message=t remove_once=t message_kept=t wrong_store=t snippet_no_delete=t`.
Any `f` is a defect in the migration: fix `patches/0245-clienteling-phase-3.sql` and run the dry run again. Nothing was written (the exception rolled it all back).

- [ ] **Step 5: Dry run 2 — a real merge moves the touches**

Same scratch copy, with the first `DO` block replaced by this one (it goes through the real `merge_customers(p_tenant_id, p_winner_id, p_loser_id, p_actor, p_notes)` of patches/0091):

```sql
DO $$
DECLARE
  v_tenant UUID;
  v_user   UUID;
  v_keep   UUID;
  v_lose   UUID;
  v_touch  UUID;
  r_moved        BOOLEAN := FALSE;
  r_stray_refused BOOLEAN := FALSE;
BEGIN
  SELECT c.tenant_id INTO v_tenant FROM customers c WHERE c.deleted_at IS NULL ORDER BY c.created_at LIMIT 1;
  SELECT ut.user_id INTO v_user
    FROM user_tenants ut
   WHERE ut.tenant_id = v_tenant AND ut.is_active AND ut.role = 'owner' AND ut.user_id IS NOT NULL LIMIT 1;

  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_tenant, 'Dry', 'Keep') RETURNING id INTO v_keep;
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_tenant, 'Dry', 'Lose') RETURNING id INTO v_lose;
  INSERT INTO customer_touches (tenant_id, customer_id, kind, outcome, by_user)
  VALUES (v_tenant, v_lose, 'visit', 'came_in', v_user) RETURNING id INTO v_touch;

  -- A move that is not a merge is refused.
  BEGIN UPDATE customer_touches SET customer_id = v_keep WHERE id = v_touch;
  EXCEPTION WHEN OTHERS THEN r_stray_refused := (SQLERRM = 'customer_touch_append_only'); END;

  PERFORM merge_customers(v_tenant, v_keep, v_lose, v_user, 'dry run');
  SELECT (t.customer_id = v_keep) INTO r_moved FROM customer_touches t WHERE t.id = v_touch;

  RAISE EXCEPTION 'DRY RUN 2: stray_move_refused=% real_merge_moved=%', r_stray_refused, r_moved;
END $$;
```

Expected: `DRY RUN 2: stray_move_refused=t real_merge_moved=t`. If inserting the two throwaway customers is refused by a NOT NULL column this block does not fill, add that column to both INSERTs (read the `customers` Row in `src/types/database.ts`) — do not change the migration for it. If `merge_customers` refuses for a reason that is about the two throwaway customers (not about touches), read the refusal in patches/0091, satisfy it inside the DO block, and say what you changed in your report.

- [ ] **Step 6: Apply 0245 (live) and regenerate the types**

```bash
node scripts/apply-migration.mjs patches/0245-clienteling-phase-3.sql
npm run db:types
```

Expected: HTTP 201; `src/types/database.ts` now has `customer_touches`, `clienteling_snippets` and `"clienteling_message"` in `message_kind`. Restore `Progress.txt`'s block to `OPERATION IN FLIGHT: none`.

- [ ] **Step 7: Name the new kind (EN + ES)**

`t.comms.kindLabels[kind]` and `t.comms.kindDescriptions[kind]` are indexed by every message kind, so the type check fails until the new kind has both.

In `src/lib/i18n/en.ts`, inside `comms.kindLabels` add:

```ts
      clienteling_message: 'Sales CRM message',
```

and inside `comms.kindDescriptions` add:

```ts
      clienteling_message:
        'A text or email a salesperson wrote to a customer from the Sales CRM. Written by the salesperson, not a template.',
```

In `src/lib/i18n/es.ts`, the same two places:

```ts
      clienteling_message: 'Mensaje del CRM de ventas',
```

```ts
      clienteling_message:
        'Un mensaje de texto o correo que un vendedor le escribió a un cliente desde el CRM de ventas. Lo escribe el vendedor, no es una plantilla.',
```

Do NOT add the kind to `KIND_ORDER` (`src/app/(staff)/settings/communications/content.tsx`) or to `messageKindSchema` (`src/lib/validations/communications.ts`): those list kinds that HAVE a template.

- [ ] **Step 8: Check and commit**

```bash
npm run typecheck
git add patches/0244-clienteling-message-kind.sql patches/0245-clienteling-phase-3.sql src/types/database.ts src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 3: contacts and ready-made messages (patches 0244, 0245)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Expected: the type check is clean.

---
### Task 2: The pure rules

Three small modules, tests first. No server, no database: the browser imports them too.

**Files:**
- Create: `src/lib/clienteling/touches.ts`, `src/lib/clienteling/touches.test.ts`
- Create: `src/lib/clienteling/messages.ts`, `src/lib/clienteling/messages.test.ts`
- Create: `src/lib/clienteling/timeline.ts`, `src/lib/clienteling/timeline.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/clienteling/touches.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { TOUCH_KINDS, TOUCH_OUTCOMES, cleanTouch, followupOutcomeFrom, mayRemoveTouch } from './touches'

describe('cleanTouch', () => {
  it('takes a call or a visit with one of its own outcomes', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'voicemail', body: '  left a message  ' })).toEqual({
      ok: true,
      value: { kind: 'call', outcome: 'voicemail', body: 'left a message' },
    })
    expect(cleanTouch({ kind: 'visit', outcome: 'came_in', body: '' })).toEqual({
      ok: true,
      value: { kind: 'visit', outcome: 'came_in', body: null },
    })
  })
  it('refuses a text or an email: those are written only by sending one', () => {
    expect(cleanTouch({ kind: 'text', outcome: 'sent', body: '' })).toEqual({ ok: false, error: 'bad_touch_kind' })
    expect(cleanTouch({ kind: 'email', outcome: 'sent', body: '' })).toEqual({ ok: false, error: 'bad_touch_kind' })
  })
  it('refuses an outcome of another kind', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'came_in', body: '' })).toEqual({ ok: false, error: 'bad_outcome' })
    expect(cleanTouch({ kind: 'visit', outcome: 'reached', body: '' })).toEqual({ ok: false, error: 'bad_outcome' })
  })
  it('refuses notes past 2,000 characters', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'reached', body: 'x'.repeat(2001) })).toEqual({ ok: false, error: 'touch_too_long' })
    expect(cleanTouch({ kind: 'call', outcome: 'reached', body: 'x'.repeat(2000) }).ok).toBe(true)
  })
  it('has outcomes for every kind', () => {
    for (const k of TOUCH_KINDS) expect(TOUCH_OUTCOMES[k].length).toBeGreaterThan(0)
  })
})

describe('mayRemoveTouch', () => {
  it('lets the person who logged a call or visit remove it, and a manager', () => {
    expect(mayRemoveTouch({ kind: 'call', byUser: 'me', userId: 'me', canManage: false })).toBe(true)
    expect(mayRemoveTouch({ kind: 'visit', byUser: 'ana', userId: 'me', canManage: true })).toBe(true)
    expect(mayRemoveTouch({ kind: 'call', byUser: 'ana', userId: 'me', canManage: false })).toBe(false)
  })
  it('never lets anyone remove a sent message', () => {
    expect(mayRemoveTouch({ kind: 'text', byUser: 'me', userId: 'me', canManage: true })).toBe(false)
    expect(mayRemoveTouch({ kind: 'email', byUser: 'me', userId: 'me', canManage: true })).toBe(false)
  })
})

describe('followupOutcomeFrom', () => {
  it('keeps short notes, cuts long ones to 300, and gives null for none', () => {
    expect(followupOutcomeFrom(null)).toBeNull()
    expect(followupOutcomeFrom('Coming Saturday')).toBe('Coming Saturday')
    const long = followupOutcomeFrom('y'.repeat(500))
    expect(long).toHaveLength(300)
    expect(long?.endsWith('…')).toBe(true)
  })
})
```

Create `src/lib/clienteling/messages.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  EXAMPLE_SNIPPETS,
  TEXT_MAX,
  cleanClientMessage,
  cleanSnippet,
  defaultSubject,
  fillSnippet,
  hasVariable,
  messageBlock,
  snippetText,
  textEnding,
  unknownVariables,
  withEmailEnding,
  withTextEnding,
  type MessageFacts,
} from './messages'

const ok: MessageFacts = {
  noFollowups: false,
  commPreference: 'sms',
  marketingOptIn: true,
  textConsent: 'yes',
  hasPhone: true,
  hasEmail: true,
}

describe('messageBlock', () => {
  it('lets a text and an email go to a customer who said yes to both', () => {
    expect(messageBlock('sms', ok)).toBeNull()
    expect(messageBlock('email', ok)).toBeNull()
  })
  it('stops everything for "do not contact for sales", first', () => {
    expect(messageBlock('sms', { ...ok, noFollowups: true, hasPhone: false })).toBe('do_not_contact')
    expect(messageBlock('email', { ...ok, noFollowups: true })).toBe('do_not_contact')
  })
  it('stops everything for a customer who asked for no contact', () => {
    expect(messageBlock('email', { ...ok, commPreference: 'none' })).toBe('no_contact')
  })
  it('a text needs a phone and the yes to texts', () => {
    expect(messageBlock('sms', { ...ok, hasPhone: false })).toBe('no_phone')
    expect(messageBlock('sms', { ...ok, textConsent: 'not_asked' })).toBe('no_text_consent')
    expect(messageBlock('sms', { ...ok, textConsent: 'no' })).toBe('no_text_consent')
  })
  it('an email needs an email, and never the yes to texts', () => {
    expect(messageBlock('email', { ...ok, hasEmail: false })).toBe('no_email')
    expect(messageBlock('email', { ...ok, textConsent: 'no' })).toBeNull()
  })
  it('both need the yes to marketing', () => {
    expect(messageBlock('sms', { ...ok, marketingOptIn: false })).toBe('no_marketing')
    expect(messageBlock('email', { ...ok, marketingOptIn: false })).toBe('no_marketing')
  })
})

describe('cleanClientMessage', () => {
  it('takes a text', () => {
    expect(cleanClientMessage({ channel: 'sms', subject: 'ignored', body: '  Hi Maria  ' })).toEqual({
      ok: true,
      value: { channel: 'sms', subject: null, body: 'Hi Maria' },
    })
  })
  it('takes an email with a subject', () => {
    expect(cleanClientMessage({ channel: 'email', subject: ' Your ring ', body: 'It is in.' })).toEqual({
      ok: true,
      value: { channel: 'email', subject: 'Your ring', body: 'It is in.' },
    })
  })
  it('refuses another channel, no words, too many words', () => {
    expect(cleanClientMessage({ channel: 'whatsapp', subject: '', body: 'x' })).toEqual({ ok: false, error: 'bad_channel' })
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: '   ' })).toEqual({ ok: false, error: 'body_required' })
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: 'x'.repeat(TEXT_MAX + 1) })).toEqual({ ok: false, error: 'body_too_long' })
    expect(cleanClientMessage({ channel: 'email', subject: 'S', body: 'x'.repeat(TEXT_MAX + 1) }).ok).toBe(true)
  })
  it('an email needs a subject of 150 characters at most', () => {
    expect(cleanClientMessage({ channel: 'email', subject: ' ', body: 'x' })).toEqual({ ok: false, error: 'subject_required' })
    expect(cleanClientMessage({ channel: 'email', subject: 's'.repeat(151), body: 'x' })).toEqual({ ok: false, error: 'subject_too_long' })
  })
  it('refuses a message that still has a variable in it', () => {
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: 'Hi {{first_name}}' })).toEqual({ ok: false, error: 'unfilled_variable' })
    expect(cleanClientMessage({ channel: 'email', subject: 'For {{first_name}}', body: 'x' })).toEqual({ ok: false, error: 'unfilled_variable' })
  })
})

describe('ready-made messages', () => {
  const vars = { first_name: 'Maria', shop_name: 'Sol Jewelers', salesperson: 'Blanca', shop_phone: '(813) 555-0100' }
  it('fills the known variables and leaves an unknown one as typed', () => {
    expect(fillSnippet('Hi {{first_name}}, it is {{ salesperson }} at {{shop_name}} {{shop_phone}}. {{nope}}', vars)).toBe(
      'Hi Maria, it is Blanca at Sol Jewelers (813) 555-0100. {{nope}}',
    )
  })
  it('knows when a variable is left', () => {
    expect(hasVariable('Hi {{nope}}')).toBe(true)
    expect(hasVariable('Hi Maria')).toBe(false)
    expect(unknownVariables('{{first_name}} {{nope}} {{ other_one }}')).toEqual(['nope', 'other_one'])
  })
  it('gives the Spanish words to a Spanish-speaking customer when there are any', () => {
    expect(snippetText({ body_en: 'Hello', body_es: 'Hola' }, 'es')).toBe('Hola')
    expect(snippetText({ body_en: 'Hello', body_es: null }, 'es')).toBe('Hello')
    expect(snippetText({ body_en: 'Hello', body_es: 'Hola' }, 'en')).toBe('Hello')
  })
  it('cleans one to save', () => {
    expect(cleanSnippet({ title: ' Piece is in ', body_en: ' Hi {{first_name}} ', body_es: '  ' })).toEqual({
      ok: true,
      value: { title: 'Piece is in', body_en: 'Hi {{first_name}}', body_es: null },
    })
    expect(cleanSnippet({ title: '', body_en: 'x', body_es: '' })).toEqual({ ok: false, error: 'snippet_title_required' })
    expect(cleanSnippet({ title: 't'.repeat(61), body_en: 'x', body_es: '' })).toEqual({ ok: false, error: 'snippet_title_too_long' })
    expect(cleanSnippet({ title: 't', body_en: ' ', body_es: '' })).toEqual({ ok: false, error: 'snippet_body_required' })
    expect(cleanSnippet({ title: 't', body_en: 'x'.repeat(601), body_es: '' })).toEqual({ ok: false, error: 'snippet_body_too_long' })
    expect(cleanSnippet({ title: 't', body_en: 'x', body_es: 'y'.repeat(601) })).toEqual({ ok: false, error: 'snippet_body_too_long' })
    expect(cleanSnippet({ title: 't', body_en: 'Hi {{frist_name}}', body_es: '' })).toEqual({ ok: false, error: 'snippet_bad_variable' })
    expect(cleanSnippet({ title: 't', body_en: 'Hi', body_es: 'Hola {{nombre}}' })).toEqual({ ok: false, error: 'snippet_bad_variable' })
  })
  it('ships examples that are themselves valid, in both languages', () => {
    expect(EXAMPLE_SNIPPETS.length).toBeGreaterThan(0)
    for (const s of EXAMPLE_SNIPPETS) {
      expect(cleanSnippet({ title: s.title, body_en: s.body_en, body_es: s.body_es }).ok).toBe(true)
      expect(s.body_es.trim()).not.toBe('')
    }
  })
})

describe('what is added after the words', () => {
  it('adds how to reach the store to a text, in the customer\'s language', () => {
    expect(textEnding('en', '(813) 555-0100')).toBe('Call us: (813) 555-0100')
    expect(textEnding('es', '(813) 555-0100')).toBe('Llámenos: (813) 555-0100')
    expect(withTextEnding('Hi Maria', 'en', '(813) 555-0100')).toBe('Hi Maria\nCall us: (813) 555-0100')
  })
  it('adds nothing when the store has no phone, or the message already has it', () => {
    expect(textEnding('en', null)).toBe('')
    expect(textEnding('en', 'ask')).toBe('')
    expect(withTextEnding('Hi Maria', 'en', null)).toBe('Hi Maria')
    expect(withTextEnding('Call me at 813-555-0100', 'en', '(813) 555-0100')).toBe('Call me at 813-555-0100')
  })
  it('adds the line that stops these emails', () => {
    expect(withEmailEnding('Hi', 'en', 'Sol Jewelers', 'https://x.test/u?t=1')).toBe(
      'Hi\n\nTo stop getting emails like this from Sol Jewelers: https://x.test/u?t=1',
    )
    expect(withEmailEnding('Hola', 'es', 'Sol Jewelers', 'https://x.test/u?t=1')).toBe(
      'Hola\n\nPara dejar de recibir correos como este de Sol Jewelers: https://x.test/u?t=1',
    )
  })
  it('suggests a subject in the customer\'s language', () => {
    expect(defaultSubject('en', 'Sol Jewelers')).toBe('A note from Sol Jewelers')
    expect(defaultSubject('es', 'Sol Jewelers')).toBe('Un mensaje de Sol Jewelers')
  })
})
```

Create `src/lib/clienteling/timeline.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { TIMELINE_PAGE, eventKey, mergeTimeline, partLimit, tsSortKey, type TimelineEvent, type TimelinePart } from './timeline'

function ev(source: TimelineEvent['source'], id: string, what: string, at: string): TimelineEvent {
  return { key: eventKey(source, id, what), at, source, what, ref: null, href: null, amount: null, text: null, by: null, detail: {} }
}
const part = (source: TimelineEvent['source'], events: TimelineEvent[]): TimelinePart => ({ source, ok: true, events })

describe('tsSortKey', () => {
  it('puts every way the database writes a moment on one sortable form', () => {
    expect(tsSortKey('2026-12-14T15:04:05+00:00')).toBe('2026-12-14T15:04:05.000000')
    expect(tsSortKey('2026-12-14T15:04:05.12+00:00')).toBe('2026-12-14T15:04:05.120000')
    expect(tsSortKey('2026-12-14T15:04:05.123456+00:00')).toBe('2026-12-14T15:04:05.123456')
    expect(tsSortKey('2026-12-14T10:04:05.123456-05:00')).toBe('2026-12-14T15:04:05.123456')
    expect(tsSortKey('2026-12-14T15:04:05.123456Z')).toBe('2026-12-14T15:04:05.123456')
  })
  it('gives nothing for what is not a moment', () => {
    expect(tsSortKey('soon')).toBe('')
  })
})

describe('mergeTimeline', () => {
  it('orders events of every source, newest first', () => {
    const r = mergeTimeline(
      [
        part('sale', [ev('sale', 'a', 'completed', '2026-12-10T12:00:00+00:00')]),
        part('touch', [ev('touch', 'b', 'call', '2026-12-12T09:00:00+00:00')]),
        part('note', [ev('note', 'c', 'added', '2026-12-11T09:00:00.5+00:00')]),
      ],
      null,
    )
    expect(r.events.map((e) => e.key)).toEqual(['touch:b:call', 'note:c:added', 'sale:a:completed'])
    expect(r.next).toBeNull()
    expect(r.failed).toEqual([])
  })

  it('cuts the page and says where the next one starts', () => {
    const many = Array.from({ length: 5 }, (_, i) => ev('sale', `s${i}`, 'completed', `2026-12-0${i + 1}T12:00:00+00:00`))
    const r = mergeTimeline([part('sale', many)], null, 2)
    expect(r.events.map((e) => e.key)).toEqual(['sale:s4:completed', 'sale:s3:completed'])
    expect(r.next).toEqual({ at: '2026-12-04T12:00:00.000000Z', seen: ['sale:s3:completed'] })
  })

  it('the next page leaves out what was shown and keeps the rest of the same moment', () => {
    const same = '2026-12-05T12:00:00+00:00'
    const all = [
      ev('sale', 'a', 'completed', same),
      ev('sale', 'b', 'completed', same),
      ev('sale', 'c', 'completed', same),
      ev('loan', 'd', 'issued', '2026-12-01T12:00:00+00:00'),
    ]
    const first = mergeTimeline([part('sale', all.slice(0, 3)), part('loan', [all[3]])], null, 2)
    expect(first.events.map((e) => e.key)).toEqual(['sale:c:completed', 'sale:b:completed'])
    expect(first.next).toEqual({ at: '2026-12-05T12:00:00.000000Z', seen: ['sale:c:completed', 'sale:b:completed'] })
    // The sources answer again, everything at or before the cursor.
    const second = mergeTimeline([part('sale', all.slice(0, 3)), part('loan', [all[3]])], first.next, 2)
    expect(second.events.map((e) => e.key)).toEqual(['sale:a:completed', 'loan:d:issued'])
    expect(second.next).toBeNull()
  })

  it('carries what was shown when a whole page sits inside one moment', () => {
    const same = '2026-12-05T12:00:00+00:00'
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => ev('sale', id, 'completed', same))
    const p1 = mergeTimeline([part('sale', five)], null, 2)
    const p2 = mergeTimeline([part('sale', five)], p1.next, 2)
    expect(p2.events.map((e) => e.key)).toEqual(['sale:c:completed', 'sale:b:completed'])
    expect(p2.next?.seen).toEqual(['sale:e:completed', 'sale:d:completed', 'sale:c:completed', 'sale:b:completed'])
    const p3 = mergeTimeline([part('sale', five)], p2.next, 2)
    expect(p3.events.map((e) => e.key)).toEqual(['sale:a:completed'])
    expect(p3.next).toBeNull()
  })

  it('never shows something newer than the cursor', () => {
    const r = mergeTimeline(
      [part('sale', [ev('sale', 'new', 'completed', '2026-12-09T12:00:00+00:00'), ev('sale', 'old', 'completed', '2026-12-01T12:00:00+00:00')])],
      { at: '2026-12-05T12:00:00.000000Z', seen: [] },
    )
    expect(r.events.map((e) => e.key)).toEqual(['sale:old:completed'])
  })

  it('orders by the microsecond, and across time zones', () => {
    const r = mergeTimeline(
      [
        part('sale', [ev('sale', 'a', 'completed', '2026-12-05T12:00:00.000001+00:00')]),
        part('loan', [ev('loan', 'b', 'issued', '2026-12-05T12:00:00.000002+00:00')]),
        part('note', [ev('note', 'c', 'added', '2026-12-05T08:00:00-05:00')]),
      ],
      null,
    )
    expect(r.events.map((e) => e.key)).toEqual(['note:c:added', 'loan:b:issued', 'sale:a:completed'])
  })

  it('reports a source that failed and still shows the others', () => {
    const r = mergeTimeline([{ source: 'sale', ok: false }, { source: 'sale', ok: false }, part('note', [ev('note', 'c', 'added', '2026-12-05T08:00:00+00:00')])], null)
    expect(r.failed).toEqual(['sale'])
    expect(r.events).toHaveLength(1)
  })

  it('drops an event with no real moment', () => {
    expect(mergeTimeline([part('note', [ev('note', 'c', 'added', 'never')])], null).events).toEqual([])
  })
})

describe('partLimit', () => {
  it('asks each source for one more than a page, plus what the cursor already showed', () => {
    expect(partLimit(null)).toBe(TIMELINE_PAGE + 1)
    expect(partLimit({ at: '2026-12-05T12:00:00.000000Z', seen: ['a', 'b'] })).toBe(TIMELINE_PAGE + 3)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run src/lib/clienteling/touches.test.ts src/lib/clienteling/messages.test.ts src/lib/clienteling/timeline.test.ts
```

Expected: FAIL — the three modules do not exist yet.

- [ ] **Step 3: Write `src/lib/clienteling/touches.ts`**

```ts
/**
 * Sales CRM: a contact a person made with a customer (patches/0245; CLAUDE.md
 * rule 68). Pure — the browser may import it.
 *
 * The kinds, and each kind's outcomes, are also CHECKs on customer_touches in
 * patches/0245 — change both.
 */

export const TOUCH_KINDS = ['call', 'visit', 'text', 'email'] as const
export type TouchKind = (typeof TOUCH_KINDS)[number]

/** What a person logs by hand. A text / email touch is written only by sending one. */
export const LOGGED_KINDS = ['call', 'visit'] as const
export type LoggedKind = (typeof LOGGED_KINDS)[number]

export const TOUCH_OUTCOMES = {
  call: ['reached', 'voicemail', 'no_answer', 'wrong_number'],
  visit: ['came_in', 'no_show'],
  text: ['sent', 'failed'],
  email: ['sent', 'failed'],
} as const satisfies Record<TouchKind, ReadonlyArray<string>>
export type TouchOutcome = (typeof TOUCH_OUTCOMES)[TouchKind][number]

export const TOUCH_BODY_MAX = 2000

export type TouchError = 'bad_touch_kind' | 'bad_outcome' | 'touch_too_long'
export type CleanTouch = { kind: LoggedKind; outcome: TouchOutcome; body: string | null }

/** A call or a visit a person is logging: its kind, one of that kind's outcomes, optional notes. */
export function cleanTouch(input: {
  kind: string
  outcome: string
  body: string
}): { ok: true; value: CleanTouch } | { ok: false; error: TouchError } {
  const kind = LOGGED_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_touch_kind' }
  const outcome = (TOUCH_OUTCOMES[kind] as ReadonlyArray<TouchOutcome>).find((o) => o === input.outcome)
  if (!outcome) return { ok: false, error: 'bad_outcome' }
  const body = String(input.body ?? '').trim()
  if (body.length > TOUCH_BODY_MAX) return { ok: false, error: 'touch_too_long' }
  return { ok: true, value: { kind, outcome, body: body === '' ? null : body } }
}

/**
 * A logged call or visit may be removed by the person who logged it, or by
 * someone with 'clienteling.manage'. A sent message is never removed: it is
 * the record of who wrote to the customer.
 */
export function mayRemoveTouch(a: { kind: string; byUser: string | null; userId: string; canManage: boolean }): boolean {
  if (a.kind !== 'call' && a.kind !== 'visit') return false
  return a.canManage || a.byUser === a.userId
}

/** What a follow-up closed by logging a contact keeps as "what happened": the notes, cut to its 300 characters. */
export function followupOutcomeFrom(body: string | null): string | null {
  if (!body) return null
  return body.length <= 300 ? body : `${body.slice(0, 299)}…`
}
```

- [ ] **Step 4: Write `src/lib/clienteling/messages.ts`**

```ts
/**
 * Sales CRM: a text or email a salesperson types to a customer, and the
 * store's ready-made messages (patches/0245; CLAUDE.md rules 39 and 68).
 * Pure — the browser may import it.
 */

export type MessageChannelChoice = 'sms' | 'email'

/** The longest text the Sales CRM sends; also the CHECK on clienteling_snippets' bodies. */
export const TEXT_MAX = 600
export const EMAIL_MAX = 5000
export const SUBJECT_MAX = 150

// ── Who may be written to ───────────────────────────────────────────────────

export type MessageFacts = {
  /** customer_preferences.no_followups: "Do not contact for sales". */
  noFollowups: boolean
  /** customers.comm_preference; 'none' = no contact at all. */
  commPreference: string | null
  /** customers.marketing_opt_in: "Opted in to marketing". */
  marketingOptIn: boolean
  /** customers.text_consent: 'yes' | 'no' | 'not_asked'. */
  textConsent: string
  hasPhone: boolean
  hasEmail: boolean
}

export type MessageBlock = 'do_not_contact' | 'no_contact' | 'no_marketing' | 'no_text_consent' | 'no_phone' | 'no_email'

/**
 * Why a Sales CRM message may NOT go to this customer on this channel, or
 * null when it may. A Sales CRM message is a marketing message (Eddy's open
 * question 1, answered the careful way on 2026-12-15): it needs the
 * customer's yes to marketing; a text needs the recorded yes to texts too
 * (rule 39 — dispatchMessage checks that one again, whatever this says).
 */
export function messageBlock(channel: MessageChannelChoice, f: MessageFacts): MessageBlock | null {
  if (f.noFollowups) return 'do_not_contact'
  if (f.commPreference === 'none') return 'no_contact'
  if (channel === 'sms') {
    if (!f.hasPhone) return 'no_phone'
    if (f.textConsent !== 'yes') return 'no_text_consent'
  } else if (!f.hasEmail) {
    return 'no_email'
  }
  if (!f.marketingOptIn) return 'no_marketing'
  return null
}

// ── The message a person typed ──────────────────────────────────────────────

/** A `{{…}}` still in the words: a ready-made message that was not filled in. */
export function hasVariable(text: string): boolean {
  return /\{\{[^}]*\}\}/.test(text)
}

export type MessageError =
  | 'bad_channel'
  | 'body_required'
  | 'body_too_long'
  | 'subject_required'
  | 'subject_too_long'
  | 'unfilled_variable'
export type CleanMessage = { channel: MessageChannelChoice; subject: string | null; body: string }

export function cleanClientMessage(input: {
  channel: string
  subject: string
  body: string
}): { ok: true; value: CleanMessage } | { ok: false; error: MessageError } {
  if (input.channel !== 'sms' && input.channel !== 'email') return { ok: false, error: 'bad_channel' }
  const channel: MessageChannelChoice = input.channel
  const body = String(input.body ?? '').trim()
  if (body === '') return { ok: false, error: 'body_required' }
  if (body.length > (channel === 'sms' ? TEXT_MAX : EMAIL_MAX)) return { ok: false, error: 'body_too_long' }
  let subject: string | null = null
  if (channel === 'email') {
    subject = String(input.subject ?? '').trim()
    if (subject === '') return { ok: false, error: 'subject_required' }
    if (subject.length > SUBJECT_MAX) return { ok: false, error: 'subject_too_long' }
  }
  if (hasVariable(body) || (subject !== null && hasVariable(subject))) return { ok: false, error: 'unfilled_variable' }
  return { ok: true, value: { channel, subject, body } }
}

// ── Ready-made messages ─────────────────────────────────────────────────────

export const SNIPPET_VARIABLES = ['first_name', 'shop_name', 'salesperson', 'shop_phone'] as const
export type SnippetVariable = (typeof SNIPPET_VARIABLES)[number]
export type SnippetVars = Record<SnippetVariable, string>

const isVariable = (name: string): name is SnippetVariable => (SNIPPET_VARIABLES as ReadonlyArray<string>).includes(name)

/** Puts the real words in place of the known variables. An unknown `{{…}}` stays as typed, so the person sees it. */
export function fillSnippet(body: string, vars: SnippetVars): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) => (isVariable(name) ? vars[name] : whole))
}

/** The names inside `{{…}}` that are not variables the program knows. */
export function unknownVariables(body: string): string[] {
  const out: string[] = []
  for (const m of body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    if (!isVariable(m[1]) && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

/** The words for this customer: Spanish when they speak it and the store wrote it, else English. */
export function snippetText(s: { body_en: string; body_es: string | null }, language: 'en' | 'es'): string {
  return language === 'es' && s.body_es ? s.body_es : s.body_en
}

export const SNIPPET_TITLE_MAX = 60

export type SnippetError =
  | 'snippet_title_required'
  | 'snippet_title_too_long'
  | 'snippet_body_required'
  | 'snippet_body_too_long'
  | 'snippet_bad_variable'
export type CleanSnippet = { title: string; body_en: string; body_es: string | null }

export function cleanSnippet(input: {
  title: string
  body_en: string
  body_es: string
}): { ok: true; value: CleanSnippet } | { ok: false; error: SnippetError } {
  const title = String(input.title ?? '').trim()
  if (title === '') return { ok: false, error: 'snippet_title_required' }
  if (title.length > SNIPPET_TITLE_MAX) return { ok: false, error: 'snippet_title_too_long' }
  const en = String(input.body_en ?? '').trim()
  const es = String(input.body_es ?? '').trim()
  if (en === '') return { ok: false, error: 'snippet_body_required' }
  if (en.length > TEXT_MAX || es.length > TEXT_MAX) return { ok: false, error: 'snippet_body_too_long' }
  if (unknownVariables(en).length > 0 || unknownVariables(es).length > 0) return { ok: false, error: 'snippet_bad_variable' }
  return { ok: true, value: { title, body_en: en, body_es: es === '' ? null : es } }
}

/** What "Start with four examples" adds to a store with none. */
export const EXAMPLE_SNIPPETS: ReadonlyArray<{ title: string; body_en: string; body_es: string }> = [
  {
    title: 'Piece is in',
    body_en: 'Hi {{first_name}}, it\'s {{salesperson}} from {{shop_name}}. The piece you asked about is in. Come by when you can and I\'ll have it ready for you.',
    body_es: 'Hola {{first_name}}, le escribe {{salesperson}} de {{shop_name}}. Ya llegó la pieza por la que preguntó. Pase cuando pueda y se la tengo lista.',
  },
  {
    title: 'Thank you',
    body_en: 'Hi {{first_name}}, thank you for your purchase at {{shop_name}}. If anything needs adjusting, ask for me. {{salesperson}}',
    body_es: 'Hola {{first_name}}, gracias por su compra en {{shop_name}}. Si algo necesita ajuste, pregunte por mí. {{salesperson}}',
  },
  {
    title: 'Appointment reminder',
    body_en: 'Hi {{first_name}}, a reminder of your appointment at {{shop_name}}. If you need another time, call us at {{shop_phone}}. {{salesperson}}',
    body_es: 'Hola {{first_name}}, le recordamos su cita en {{shop_name}}. Si necesita otra hora, llámenos al {{shop_phone}}. {{salesperson}}',
  },
  {
    title: 'Checking in',
    body_en: 'Hi {{first_name}}, it\'s {{salesperson}} from {{shop_name}}. Just checking in. Is there anything I can help you find?',
    body_es: 'Hola {{first_name}}, le escribe {{salesperson}} de {{shop_name}}. Solo quería saludarle. ¿Hay algo que le pueda ayudar a encontrar?',
  },
]

// ── What the program adds after the words ───────────────────────────────────
// Read by the CUSTOMER, so written here in both languages and picked by the
// customer's language (like the STOP footer in src/lib/twilio/compliance.ts).

const digitsOf = (s: string) => s.replace(/\D/g, '')

/**
 * The last line of a text: how to reach the store, because a reply to the
 * store's texting number is not read. '' when the store has no phone.
 */
export function textEnding(language: 'en' | 'es', shopPhone: string | null): string {
  const phone = (shopPhone ?? '').trim()
  if (digitsOf(phone).length < 7) return ''
  return language === 'es' ? `Llámenos: ${phone}` : `Call us: ${phone}`
}

/** The text as it is sent. The ending is left off when the words already give the store's number. */
export function withTextEnding(body: string, language: 'en' | 'es', shopPhone: string | null): string {
  const ending = textEnding(language, shopPhone)
  if (ending === '') return body
  if (digitsOf(body).includes(digitsOf(shopPhone ?? '').slice(-10))) return body
  return `${body}\n${ending}`
}

/** The email as it is sent: the words, then the line that stops these emails. */
export function withEmailEnding(body: string, language: 'en' | 'es', shopName: string, unsubscribeUrl: string): string {
  const line =
    language === 'es'
      ? `Para dejar de recibir correos como este de ${shopName}: ${unsubscribeUrl}`
      : `To stop getting emails like this from ${shopName}: ${unsubscribeUrl}`
  return `${body}\n\n${line}`
}

/** The subject the form starts with. */
export function defaultSubject(language: 'en' | 'es', shopName: string): string {
  return language === 'es' ? `Un mensaje de ${shopName}` : `A note from ${shopName}`
}
```

- [ ] **Step 5: Write `src/lib/clienteling/timeline.ts`**

```ts
/**
 * Sales CRM: a customer's timeline (CLAUDE.md rule 68). Pure — the browser
 * may import it.
 *
 * Nothing is copied into a timeline table. Each source table is asked for
 * its newest rows at or before a cursor (src/lib/clienteling/
 * timeline-server.ts); `mergeTimeline` orders what came back and cuts the
 * page. Each query asks for `partLimit(cursor)` rows — one more than a page,
 * plus the rows the cursor already showed at its own moment — so the newest
 * page of the whole is always inside what the queries returned.
 */

export const TIMELINE_SOURCES = [
  'sale',
  'return',
  'layaway',
  'repair',
  'quote',
  'loan',
  'appraisal',
  'message',
  'touch',
  'followup',
  'assignment',
  'note',
] as const
export type TimelineSource = (typeof TIMELINE_SOURCES)[number]

export const TIMELINE_PAGE = 30

/**
 * The browser event the Sales CRM's forms fire on `window` after they saved
 * something the timeline shows (a call, a message, a follow-up finished):
 * the timeline card starts over from its first page.
 */
export const TIMELINE_CHANGED = 'clienteling:changed'

export type TimelineEvent = {
  /** `${source}:${record id}:${what}` — unique, and the tie-break of the order. */
  key: string
  /** The moment, as the database wrote it. */
  at: string
  source: TimelineSource
  /** What happened, as a code: the screen's words are t.clienteling.timeline.events[`${source}_${what}`]. */
  what: string
  /** The record's printed number (sale #, ticket #), when it has one. */
  ref: string | null
  /** The record's page, when it has one. */
  href: string | null
  amount: number | null
  /** Words a person wrote: a note, what happened, a message. */
  text: string | null
  /** The user id of who did it; the server turns it into a name. */
  by: string | null
  /** Small facts the screen words itself — codes, never sentences. */
  detail: Record<string, string | null>
}

/** Where the next page starts: a moment, and what was already shown AT that moment. */
export type TimelineCursor = { at: string; seen: string[] }

export type TimelinePart = { source: TimelineSource; ok: true; events: TimelineEvent[] } | { source: TimelineSource; ok: false }

export function eventKey(source: TimelineSource, id: string, what: string): string {
  return `${source}:${id}:${what}`
}

/**
 * A moment as one sortable text, UTC, to the microsecond:
 * 'YYYY-MM-DDTHH:MM:SS.ffffff'. The database writes '…05+00:00',
 * '…05.12+00:00' or '…05.123456+00:00' for the same column, which do not
 * sort as text. '' when it is not a moment.
 */
export function tsSortKey(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? ''
  return new Date(ms).toISOString().slice(0, 23) + fraction.padEnd(6, '0').slice(3, 6)
}

/** How many rows each query asks for. */
export function partLimit(cursor: TimelineCursor | null): number {
  return TIMELINE_PAGE + 1 + (cursor?.seen.length ?? 0)
}

/**
 * One page, newest first. `next` is null when nothing older is left.
 * `failed` names the sources that could not be read: the screen says so —
 * a gap is never silent (rule 53).
 */
export function mergeTimeline(
  parts: ReadonlyArray<TimelinePart>,
  cursor: TimelineCursor | null,
  limit: number = TIMELINE_PAGE,
): { events: TimelineEvent[]; next: TimelineCursor | null; failed: TimelineSource[] } {
  const seen = new Set(cursor?.seen ?? [])
  const cursorKey = cursor ? tsSortKey(cursor.at) : null
  const failed: TimelineSource[] = []
  const found = new Map<string, { e: TimelineEvent; k: string }>()
  for (const p of parts) {
    if (!p.ok) {
      if (!failed.includes(p.source)) failed.push(p.source)
      continue
    }
    for (const e of p.events) {
      const k = tsSortKey(e.at)
      if (k === '' || seen.has(e.key)) continue
      if (cursorKey !== null && k > cursorKey) continue
      found.set(e.key, { e, k })
    }
  }
  const sorted = [...found.values()].sort((a, b) =>
    a.k !== b.k ? (a.k < b.k ? 1 : -1) : a.e.key < b.e.key ? 1 : a.e.key > b.e.key ? -1 : 0,
  )
  const page = sorted.slice(0, limit)
  if (sorted.length <= limit || page.length === 0) return { events: page.map((x) => x.e), next: null, failed }
  const lastKey = page[page.length - 1].k
  const carried = cursorKey === lastKey ? [...seen] : []
  return {
    events: page.map((x) => x.e),
    next: { at: `${lastKey}Z`, seen: [...carried, ...page.filter((x) => x.k === lastKey).map((x) => x.e.key)] },
    failed,
  }
}
```

- [ ] **Step 6: Run the tests**

```bash
npx vitest run src/lib/clienteling/touches.test.ts src/lib/clienteling/messages.test.ts src/lib/clienteling/timeline.test.ts
npx eslint src/lib/clienteling
```

Expected: all pass; eslint clean. If a test fails, the MODULE is wrong, not the test — except a typo in a test's expected text: fix that, and say so in your report.

- [ ] **Step 7: Commit**

```bash
git add src/lib/clienteling/touches.ts src/lib/clienteling/touches.test.ts src/lib/clienteling/messages.ts src/lib/clienteling/messages.test.ts src/lib/clienteling/timeline.ts src/lib/clienteling/timeline.test.ts
git commit -m "Sales CRM phase 3: the pure rules (contacts, messages, timeline) and their tests

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---
### Task 3: The words on the screen

Every later task reads these keys. `es.ts` is typed against `en.ts`: a key in one and not the other fails the type check.

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts`

- [ ] **Step 1: English**

In `src/lib/i18n/en.ts`, inside the `clienteling: {` block:

(a) Inside `followups: {`, after the line `cannotGive: …`, add:

```ts
      log: 'Log',
      message: 'Message',
```

(b) Inside `team: {`, after the line `formerEmployee: 'Former employee',`, add:

```ts
      readyMade: 'Ready-made messages',
```

(c) Immediately BEFORE the line `notes: 'Notes',` add these three blocks:

```ts
    contact: {
      title: 'Contact',
      logButton: 'Log a call or visit',
      messageButton: 'Send text or email',
      kind: 'What it was',
      kinds: { call: 'Call', visit: 'Visit', text: 'Text', email: 'Email' },
      outcome: 'How it went',
      outcomes: {
        reached: 'Reached them',
        voicemail: 'Left a voicemail',
        no_answer: 'No answer',
        wrong_number: 'Wrong number',
        came_in: 'They came in',
        no_show: 'They did not come',
        sent: 'Sent',
        failed: 'Not delivered',
      },
      notes: 'Notes (optional)',
      notesPlaceholder: 'Liked the oval halo; wants to bring her mother Saturday',
      followup: 'Mark a follow-up done',
      followupNone: 'None',
      saveLog: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      logged: 'Saved.',
      followupStillOpen: 'The follow-up was not marked done: someone changed it. Reload the page.',
      channel: 'Send by',
      text: 'Text',
      email: 'Email',
      to: 'to {address}',
      blocks: {
        do_not_contact: 'This customer is marked "Do not contact for sales".',
        no_contact: 'This customer asked for no contact at all (Preferences tab).',
        no_marketing: 'This customer has not opted in to marketing. Ask them, then tick "Opted in to marketing" on the Preferences tab.',
        no_text_consent: 'This customer has not said yes to texts. Ask them, then record the answer under "Text messages" on this page.',
        no_phone: 'There is no phone number on file.',
        no_email: 'There is no email on file.',
      },
      readyMade: 'Ready-made message',
      readyMadeNone: 'Write my own',
      noReadyMade: 'The store has no ready-made messages yet.',
      manageReadyMade: 'Edit ready-made messages',
      subject: 'Subject',
      body: 'Message',
      count: '{n} of {max}',
      textEndingNote: 'Added at the end: "{ending}", then how to stop texts.',
      textEndingNoteNoPhone: 'How to stop texts is added at the end.',
      noReplies: 'A reply to this text is not read. Say in the message how to reach you.',
      emailEndingNote: 'A line to stop these emails is added at the end.',
      languageNote: 'This customer\'s language: {language}.',
      languages: { en: 'English', es: 'Spanish' },
      send: 'Send',
      sending: 'Sending…',
      sentText: 'Sent by text.',
      sentEmail: 'Sent by email.',
      notSent: 'Not sent: {reason}',
    },
    timeline: {
      title: 'Timeline',
      loading: 'Loading…',
      empty: 'Nothing yet.',
      older: 'Show older',
      open: 'Open',
      sourceFailed: 'Could not load: {what}.',
      loadFailed: 'The timeline could not be loaded.',
      retry: 'Try again',
      by: 'by {name}',
      remove: 'Remove',
      removeConfirm: 'Remove it',
      removeCancel: 'Keep it',
      nobody: 'nobody',
      assignment: '{from} → {to}',
      sources: {
        sale: 'sales',
        return: 'returns',
        layaway: 'layaways',
        repair: 'repairs',
        quote: 'custom quotes',
        loan: 'pawn tickets',
        appraisal: 'appraisals',
        message: 'messages',
        touch: 'calls and visits',
        followup: 'follow-ups',
        assignment: 'salesperson changes',
        note: 'notes',
      },
      events: {
        sale_completed: 'Sale',
        sale_layaway_completed: 'Layaway paid off',
        sale_metal_completed: 'Metal sale',
        sale_voided: 'Sale voided',
        return_issued: 'Return',
        return_undone: 'Return undone',
        layaway_opened: 'Layaway opened',
        layaway_cancelled: 'Layaway cancelled',
        repair_dropped_off: 'Repair dropped off',
        repair_picked_up: 'Repair picked up',
        quote_sent: 'Custom quote sent',
        quote_accepted: 'Custom quote accepted',
        quote_declined: 'Custom quote declined',
        loan_issued: 'Pawn ticket',
        loan_redeemed: 'Pawn redeemed',
        loan_forfeited: 'Pawn forfeited',
        appraisal_finalized: 'Appraisal',
        message_sent: 'Message',
        touch_call: 'Call',
        touch_visit: 'Visit',
        touch_text: 'Text',
        touch_email: 'Email',
        followup_done: 'Follow-up done',
        followup_dismissed: 'Follow-up not needed',
        assignment_changed: 'Salesperson',
        note_added: 'Note',
      },
      messageStatus: {
        queued: 'waiting',
        sent: 'sent',
        delivered: 'delivered',
        failed: 'not delivered',
        opted_out: 'stopped by the customer',
      },
      channels: { sms: 'text', whatsapp: 'WhatsApp', email: 'email' },
    },
    snippets: {
      title: 'Sales CRM',
      subtitle: 'Ready-made messages your salespeople start from when they text or email a customer.',
      hubDescription: 'Ready-made messages for texts and emails to customers.',
      hubDetail: '{n} ready-made message(s)',
      heading: 'Ready-made messages',
      empty: 'No ready-made messages yet.',
      addExamples: 'Start with four examples',
      add: 'Add a message',
      edit: 'Edit',
      name: 'Name',
      namePlaceholder: 'Piece is in',
      bodyEn: 'Message in English',
      bodyEs: 'Message in Spanish (optional)',
      bodyEsHelp: 'Left empty, a Spanish-speaking customer gets the English one.',
      variables: 'You can use {list}. They are filled in when the salesperson picks the message.',
      active: 'Offer it to salespeople',
      inactive: 'Not offered',
      save: 'Save message',
      saving: 'Saving…',
      cancel: 'Cancel',
      remove: 'Remove',
      removeConfirm: 'Remove this message',
      back: 'Settings',
    },
```

(d) Inside `errors: {`, after the line `same_person: 'Choose a different person.',`, add:

```ts
      bad_touch_kind: 'Choose a call or a visit.',
      bad_outcome: 'Choose how it went.',
      touch_too_long: 'The notes are too long (2,000 characters at most).',
      not_removable: 'Only the person who logged it, or a manager, can remove it. A sent message is never removed.',
      bad_channel: 'Choose text or email.',
      body_required: 'Write the message.',
      body_too_long: 'The message is too long.',
      subject_required: 'An email needs a subject.',
      subject_too_long: 'The subject is too long (150 characters at most).',
      unfilled_variable: 'The message still has a {{…}} in it. Replace it with the real words.',
      send_failed: 'the text or email service refused it',
      snippet_title_required: 'Give the message a name.',
      snippet_title_too_long: 'The name is too long (60 characters at most).',
      snippet_body_required: 'Write the message in English.',
      snippet_body_too_long: 'A ready-made message is 600 characters at most.',
      snippet_bad_variable: 'One of the {{…}} is not one the program knows. Check the spelling.',
```

(e) Elsewhere in the file, find `moduleTag: { pawn: 'Pawn', repair: 'Repair', retail: 'Retail' },` and replace it with:

```ts
          moduleTag: { pawn: 'Pawn', repair: 'Repair', retail: 'Retail', clienteling: 'Sales CRM' },
```

- [ ] **Step 2: Spanish**

In `src/lib/i18n/es.ts`, the same five places (find each by its key; the Spanish file has the same key tree).

(a) In `clienteling.followups`:

```ts
      log: 'Anotar',
      message: 'Mensaje',
```

(b) In `clienteling.team`:

```ts
      readyMade: 'Mensajes listos',
```

(c) Before `notes:` in `clienteling`:

```ts
    contact: {
      title: 'Contacto',
      logButton: 'Anotar una llamada o visita',
      messageButton: 'Enviar texto o correo',
      kind: 'Qué fue',
      kinds: { call: 'Llamada', visit: 'Visita', text: 'Texto', email: 'Correo' },
      outcome: 'Cómo salió',
      outcomes: {
        reached: 'Hablamos',
        voicemail: 'Dejé mensaje de voz',
        no_answer: 'No contestó',
        wrong_number: 'Número equivocado',
        came_in: 'Vino a la tienda',
        no_show: 'No vino',
        sent: 'Enviado',
        failed: 'No se entregó',
      },
      notes: 'Notas (opcional)',
      notesPlaceholder: 'Le gustó el halo ovalado; quiere traer a su mamá el sábado',
      followup: 'Marcar un seguimiento como hecho',
      followupNone: 'Ninguno',
      saveLog: 'Guardar',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      logged: 'Guardado.',
      followupStillOpen: 'El seguimiento no se marcó como hecho: alguien lo cambió. Recargue la página.',
      channel: 'Enviar por',
      text: 'Texto',
      email: 'Correo',
      to: 'a {address}',
      blocks: {
        do_not_contact: 'Este cliente está marcado "No contactar para ventas".',
        no_contact: 'Este cliente pidió que no se le contacte (pestaña Preferencias).',
        no_marketing: 'Este cliente no ha aceptado recibir promociones. Pregúntele y luego marque la casilla de promociones en la pestaña Preferencias.',
        no_text_consent: 'Este cliente no ha dicho que sí a los mensajes de texto. Pregúntele y anote la respuesta en "Mensajes de texto" en esta página.',
        no_phone: 'No hay número de teléfono registrado.',
        no_email: 'No hay correo registrado.',
      },
      readyMade: 'Mensaje listo',
      readyMadeNone: 'Escribir el mío',
      noReadyMade: 'La tienda todavía no tiene mensajes listos.',
      manageReadyMade: 'Editar los mensajes listos',
      subject: 'Asunto',
      body: 'Mensaje',
      count: '{n} de {max}',
      textEndingNote: 'Se agrega al final: "{ending}" y cómo dejar de recibir textos.',
      textEndingNoteNoPhone: 'Al final se agrega cómo dejar de recibir textos.',
      noReplies: 'Las respuestas a este texto no se leen. Diga en el mensaje cómo comunicarse con usted.',
      emailEndingNote: 'Al final se agrega una línea para dejar de recibir estos correos.',
      languageNote: 'Idioma de este cliente: {language}.',
      languages: { en: 'inglés', es: 'español' },
      send: 'Enviar',
      sending: 'Enviando…',
      sentText: 'Enviado por texto.',
      sentEmail: 'Enviado por correo.',
      notSent: 'No se envió: {reason}',
    },
    timeline: {
      title: 'Historial',
      loading: 'Cargando…',
      empty: 'Todavía no hay nada.',
      older: 'Ver más antiguos',
      open: 'Abrir',
      sourceFailed: 'No se pudo cargar: {what}.',
      loadFailed: 'No se pudo cargar el historial.',
      retry: 'Intentar de nuevo',
      by: 'por {name}',
      remove: 'Quitar',
      removeConfirm: 'Quitarlo',
      removeCancel: 'Dejarlo',
      nobody: 'nadie',
      assignment: '{from} → {to}',
      sources: {
        sale: 'ventas',
        return: 'devoluciones',
        layaway: 'apartados',
        repair: 'reparaciones',
        quote: 'cotizaciones a medida',
        loan: 'boletas de empeño',
        appraisal: 'avalúos',
        message: 'mensajes',
        touch: 'llamadas y visitas',
        followup: 'seguimientos',
        assignment: 'cambios de vendedor',
        note: 'notas',
      },
      events: {
        sale_completed: 'Venta',
        sale_layaway_completed: 'Apartado pagado',
        sale_metal_completed: 'Venta de metal',
        sale_voided: 'Venta anulada',
        return_issued: 'Devolución',
        return_undone: 'Devolución deshecha',
        layaway_opened: 'Apartado abierto',
        layaway_cancelled: 'Apartado cancelado',
        repair_dropped_off: 'Reparación recibida',
        repair_picked_up: 'Reparación entregada',
        quote_sent: 'Cotización a medida enviada',
        quote_accepted: 'Cotización a medida aceptada',
        quote_declined: 'Cotización a medida rechazada',
        loan_issued: 'Boleta de empeño',
        loan_redeemed: 'Empeño redimido',
        loan_forfeited: 'Empeño perdido',
        appraisal_finalized: 'Avalúo',
        message_sent: 'Mensaje',
        touch_call: 'Llamada',
        touch_visit: 'Visita',
        touch_text: 'Texto',
        touch_email: 'Correo',
        followup_done: 'Seguimiento hecho',
        followup_dismissed: 'Seguimiento no necesario',
        assignment_changed: 'Vendedor',
        note_added: 'Nota',
      },
      messageStatus: {
        queued: 'en espera',
        sent: 'enviado',
        delivered: 'entregado',
        failed: 'no se entregó',
        opted_out: 'detenido por el cliente',
      },
      channels: { sms: 'texto', whatsapp: 'WhatsApp', email: 'correo' },
    },
    snippets: {
      title: 'CRM de ventas',
      subtitle: 'Mensajes listos de los que parten sus vendedores cuando le escriben un texto o un correo a un cliente.',
      hubDescription: 'Mensajes listos para textos y correos a clientes.',
      hubDetail: '{n} mensaje(s) listo(s)',
      heading: 'Mensajes listos',
      empty: 'Todavía no hay mensajes listos.',
      addExamples: 'Empezar con cuatro ejemplos',
      add: 'Agregar un mensaje',
      edit: 'Editar',
      name: 'Nombre',
      namePlaceholder: 'Llegó la pieza',
      bodyEn: 'Mensaje en inglés',
      bodyEs: 'Mensaje en español (opcional)',
      bodyEsHelp: 'Si lo deja vacío, un cliente que habla español recibe el de inglés.',
      variables: 'Puede usar {list}. Se llenan cuando el vendedor elige el mensaje.',
      active: 'Ofrecerlo a los vendedores',
      inactive: 'No se ofrece',
      save: 'Guardar mensaje',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      remove: 'Quitar',
      removeConfirm: 'Quitar este mensaje',
      back: 'Configuración',
    },
```

Before saving (c): the Spanish file already has words for these things — use ITS words, not this plan's, wherever they differ. Check and match: the customer form's label for `customers.marketingOptIn` (the `no_marketing` line must name that checkbox the way the form does, in quotes), the heading of the text-consent section (the Spanish of `'Text messages'`), the Preferences tab's name, "Do not contact for sales" (the Spanish of `clienteling.followups.doNotContact`), and what the app calls a layaway, a pawn ticket, an appraisal, a custom quote, a return and Settings in the side menu (`nav.*`). Consistency with the rest of the app wins over this plan's wording.

(d) In `clienteling.errors`:

```ts
      bad_touch_kind: 'Elija una llamada o una visita.',
      bad_outcome: 'Elija cómo salió.',
      touch_too_long: 'Las notas son demasiado largas (2,000 caracteres como máximo).',
      not_removable: 'Solo quien lo anotó, o un gerente, puede quitarlo. Un mensaje enviado nunca se quita.',
      bad_channel: 'Elija texto o correo.',
      body_required: 'Escriba el mensaje.',
      body_too_long: 'El mensaje es demasiado largo.',
      subject_required: 'Un correo necesita un asunto.',
      subject_too_long: 'El asunto es demasiado largo (150 caracteres como máximo).',
      unfilled_variable: 'El mensaje todavía tiene un {{…}}. Cámbielo por las palabras reales.',
      send_failed: 'el servicio de textos o correos lo rechazó',
      snippet_title_required: 'Póngale un nombre al mensaje.',
      snippet_title_too_long: 'El nombre es demasiado largo (60 caracteres como máximo).',
      snippet_body_required: 'Escriba el mensaje en inglés.',
      snippet_body_too_long: 'Un mensaje listo tiene 600 caracteres como máximo.',
      snippet_bad_variable: 'Uno de los {{…}} no es de los que el programa conoce. Revise cómo está escrito.',
```

(e) The `moduleTag` line:

```ts
          moduleTag: { pawn: 'Empeño', repair: 'Reparación', retail: 'Ventas', clienteling: 'CRM de ventas' },
```

Keep the three Spanish words that line already has; only ADD `clienteling`.

- [ ] **Step 3: Check and commit**

```bash
npm run typecheck
```

Expected: clean. If it is not, the two files' key trees differ: fix the file that is missing a key.

```bash
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 3: the words (EN + ES)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: `dispatchMessage` sends a message a person typed

One new argument, honored for ONE kind. Rule 39's checks (`chooseChannel`: no text without the yes) stay ahead of it, untouched.

**Files:**
- Modify: `src/lib/comms/dispatch.ts`

- [ ] **Step 1: The argument**

In `src/lib/comms/dispatch.ts`, change the import from `./render` to:

```ts
import { escapeHtml, renderTemplate, renderEmailTemplate, textToSimpleHtml, type RenderVars } from './render'
```

In `export type DispatchArgs = {`, after the `related?: { … }` member, add:

```ts
  /**
   * A message a PERSON typed (Sales CRM), for kind 'clienteling_message'
   * ONLY: sent as written — no template, no variables. Every check above the
   * template (the customer, the channel, text consent) still applies.
   */
  typed?: { subject: string | null; body: string }
```

- [ ] **Step 2: Refuse a typed message of any other kind**

At the very top of `dispatchMessage`, right after `const admin = createAdminClient()`, add:

```ts
  // A typed message belongs to ONE kind; that kind has no template to fall back on.
  if ((args.kind === 'clienteling_message') !== (args.typed !== undefined)) {
    return {
      ok: false,
      reason: 'template_missing',
      error: 'A typed message is for clienteling_message, and that kind needs one',
      messageLogId: null,
    }
  }
```

- [ ] **Step 3: Send it as written**

Find this, in step 5 of the function:

```ts
  // 5. Pick template (preferred lang then fallback to en).
  const language: Language = (customer.language ?? 'en') as Language
  let template = await loadTemplate(args.tenantId, args.kind, language, channel)
```

and replace it with:

```ts
  const language: Language = (customer.language ?? 'en') as Language

  // 5a. A message a person typed: sent as written. Never on WhatsApp (Twilio
  // delivers only approved templates there) — it goes as a text to the same
  // number, which the consent check above already allowed.
  if (args.typed) {
    const typedBody = args.typed.body.trim()
    if (typedBody === '') {
      return { ok: false, reason: 'template_missing', error: 'A typed message needs its words', messageLogId: null }
    }
    if (channel === 'email') {
      const res = await sendEmail({
        tenantId: args.tenantId,
        to,
        subject: (args.typed.subject ?? '').trim(),
        html: textToSimpleHtml(escapeHtml(typedBody)),
        text: typedBody,
        kind: args.kind,
        customerId: args.customerId,
      })
      return res.ok
        ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'email' }
        : { ok: false, reason: 'provider_failed', error: res.error, messageLogId: res.messageLogId }
    }
    const res = await sendSms({
      tenantId: args.tenantId,
      to,
      body: typedBody,
      kind: args.kind,
      customerId: args.customerId,
      language: language === 'es' ? 'es' : 'en',
    })
    if (!res.ok && res.reason === 'opted_out' && !args.toOverride) {
      await recordStopReply(args.tenantId, args.customerId)
    }
    return res.ok
      ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'sms' }
      : { ok: false, reason: 'provider_failed', error: res.error, messageLogId: res.messageLogId }
  }

  // 5. Pick template (preferred lang then fallback to en).
  let template = await loadTemplate(args.tenantId, args.kind, language, channel)
```

Add one sentence to the file's header comment, after the paragraph about `automatic`:

```ts
 * `typed` is a message a person wrote (Sales CRM, kind 'clienteling_message'
 * only): no template is looked up and the words go out as written — after
 * the same customer, channel and consent checks as every other message.
```

- [ ] **Step 4: Check and commit**

```bash
npm run typecheck
npx eslint src/lib/comms
npx vitest run src/lib/comms
```

Expected: clean; the existing channel and automation tests still pass (nothing they cover changed).

```bash
git add src/lib/comms/dispatch.ts
git commit -m "Sales CRM phase 3: dispatchMessage sends a typed message (kind clienteling_message)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Share the follow-up helpers; the proxy line

`logTouchAction` and `sendClientMessageAction` (Task 7) mark a follow-up done with the SAME checks as the Done button. Those checks live inside `src/app/(staff)/clienteling/actions.ts` (a `'use server'` file, which can export only actions). Move them to a server-only module both files import. No behaviour changes.

**Files:**
- Create: `src/lib/clienteling/followup-writes.ts`
- Modify: `src/app/(staff)/clienteling/actions.ts`
- Modify: `src/proxy.ts`

- [ ] **Step 1: Create `src/lib/clienteling/followup-writes.ts`**

```ts
import 'server-only'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { clientelingOn, loadStaffOptions } from './server'
import { followupRefusal } from './followups'

/**
 * What every Sales CRM server action starts with, and how a follow-up is
 * checked and closed (patches/0243; CLAUDE.md rule 68). Shared by the
 * follow-up actions (src/app/(staff)/clienteling/actions.ts) and the contact
 * actions (contact-actions.ts), so "mark the follow-up done" is ONE piece of
 * code whoever asks.
 */

export const isUuid = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success

type Admin = ReturnType<typeof createAdminClient>

export type ClientelingScope = {
  ok: true
  tenantId: string
  userId: string
  /** Service role: the Sales CRM's tables have no policy. Use ONLY after this scope answered ok. */
  admin: Admin
  /** The person's own sign-in (RLS as on the screens). */
  supabase: Awaited<ReturnType<typeof requirePermission>>['supabase']
  /** 'clienteling.manage' */
  canManage: boolean
  can: (key: PermissionKey) => boolean
}

/** 'clienteling.use' first, then the store's switch. */
export async function clientelingScope(): Promise<ClientelingScope | { ok: false; error: 'off' }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions, supabase } = await requirePermission(tenantId, 'clienteling.use')
  if (!(await clientelingOn(tenantId))) return { ok: false, error: 'off' }
  return {
    ok: true,
    tenantId,
    userId,
    admin: createAdminClient(),
    supabase,
    canManage: permissions.has('clienteling.manage'),
    can: (key) => permissions.has(key),
  }
}

/** The people who can hold a follow-up at this store. A failed read throws (the action answers 'failed'). */
export async function staffIds(tenantId: string): Promise<Set<string>> {
  return new Set((await loadStaffOptions(tenantId)).map((s) => s.id))
}

type Who = Pick<ClientelingScope, 'tenantId' | 'userId' | 'canManage' | 'admin'>

/**
 * An OPEN follow-up of this store, still whose the page showed
 * (`expectedAssignedTo`), that the person may act on — or why not.
 */
export async function actableFollowup(s: Who, followupId: string, expectedAssignedTo: string | null) {
  if (!isUuid(followupId)) return { ok: false as const, error: 'not_found' as const }
  if (expectedAssignedTo !== null && !isUuid(expectedAssignedTo)) return { ok: false as const, error: 'failed' as const }
  const { data: f, error } = await s.admin
    .from('customer_followups')
    .select('id, customer_id, assigned_to, status, due_on')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!f) return { ok: false as const, error: 'not_found' as const }
  let activeStaff: Set<string>
  try {
    activeStaff = await staffIds(s.tenantId)
  } catch {
    return { ok: false as const, error: 'failed' as const }
  }
  const refused = followupRefusal({
    status: f.status,
    assignedTo: f.assigned_to,
    expectedAssignedTo,
    userId: s.userId,
    canManage: s.canManage,
    activeStaff,
  })
  if (refused) return { ok: false as const, error: refused }
  return { ok: true as const, f, activeStaff }
}

/**
 * A conditional update changed no row: somebody else got there first. Says
 * which — it was finished ('closed') or it changed hands ('taken').
 */
export async function lostTo(s: Pick<ClientelingScope, 'tenantId' | 'admin'>, followupId: string): Promise<'closed' | 'taken'> {
  const { data } = await s.admin
    .from('customer_followups')
    .select('status')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  return data && data.status === 'open' ? 'taken' : 'closed'
}

/**
 * Done, or not needed: a CONDITIONAL update — still open, still assigned to
 * whom `actableFollowup` just read. One that lands on no row answers
 * 'closed' or 'taken', never ok. Audited.
 */
export async function closeOpenFollowup(
  s: Pick<ClientelingScope, 'tenantId' | 'userId' | 'admin'>,
  f: { id: string; assigned_to: string | null },
  status: 'done' | 'dismissed',
  outcome: string | null,
): Promise<{ ok: true } | { ok: false; error: 'failed' | 'closed' | 'taken' }> {
  let q = s.admin
    .from('customer_followups')
    .update({ status, closed_at: new Date().toISOString(), closed_by: s.userId, outcome })
    .eq('id', f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] close follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostTo(s, f.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: f.id,
    changes: { status, outcome },
  })
  return { ok: true }
}
```

Before going on, read the five helpers this replaces in `src/app/(staff)/clienteling/actions.ts` (`uuid`, `scope`, `staffIds`, `actable`, `lostTo`) and the write inside `closeFollowupAction`. The code above must do exactly what they do; the only additions are `supabase` and `can` on the scope. If the file's version differs from this plan's (someone changed it since), keep the FILE's logic and move that.

- [ ] **Step 2: Make `actions.ts` use it**

In `src/app/(staff)/clienteling/actions.ts`:

1. Delete the definitions of `uuid`, `scope`, `staffIds`, `actable` and `lostTo` (with their comments). Keep `FollowupActionError`, `Result`, `refresh` and every exported action.
2. Add this import:

```ts
import {
  actableFollowup as actable,
  clientelingScope as scope,
  closeOpenFollowup,
  isUuid as uuid,
  lostTo,
  staffIds,
} from '@/lib/clienteling/followup-writes'
```

3. In `closeFollowupAction`, replace everything from `let q = s.admin` down to (and including) the `await logAudit({ … })` call with:

```ts
  const closed = await closeOpenFollowup(s, a.f, input.status, outcome || null)
  if (!closed.ok) return closed
```

so the action ends:

```ts
  const a = await actable(s, input.followupId, input.expectedAssignedTo)
  if (!a.ok) return a

  const closed = await closeOpenFollowup(s, a.f, input.status, outcome || null)
  if (!closed.ok) return closed
  refresh(a.f.customer_id)
  return { ok: true }
}
```

4. Remove the imports that are now unused (eslint names them; expect `redirect`, `z`, `getCtx`, `requirePermission`, `createAdminClient`, `clientelingOn`, `loadStaffOptions`, `followupRefusal` — remove ONLY the ones eslint reports).

- [ ] **Step 3: The proxy line**

In `src/proxy.ts`, in `STAFF_PATH_PREFIXES`, after the line `'/customers',` add:

```ts
  '/clienteling',
```

(Phase 2 added the `(staff)/clienteling` folder without it. The pages' own guards refuse a portal customer anyway; this is the file's stated rule — a line per staff folder.)

- [ ] **Step 4: Check and commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/clienteling" src/lib/clienteling src/proxy.ts
npx vitest run src/lib/clienteling
```

Expected: clean; the follow-up tests pass unchanged.

```bash
git add src/lib/clienteling/followup-writes.ts "src/app/(staff)/clienteling/actions.ts" src/proxy.ts
git commit -m "Sales CRM phase 3: the follow-up checks in one shared module; /clienteling in the proxy's staff paths

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---
### Task 6: Server reads

**Files:**
- Modify: `src/lib/clienteling/server.ts`
- Create: `src/lib/clienteling/contact-server.ts`
- Create: `src/lib/clienteling/timeline-server.ts`

- [ ] **Step 1: Export the merged-records helper**

In `src/lib/clienteling/server.ts`, the private function `mergedInto(tenantId, customerId)` becomes public under a clearer name. Rename it to `mergedCustomerIds`, put `export` in front of it, and update its one call inside `loadCustomerCrm` (`mergedInto(tenantId, customerId)` → `mergedCustomerIds(tenantId, customerId)`). Nothing else in the file changes.

- [ ] **Step 2: Create `src/lib/clienteling/contact-server.ts`**

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { namesOf } from './server'
import {
  defaultSubject,
  fillSnippet,
  messageBlock,
  snippetText,
  textEnding,
  type MessageBlock,
  type MessageFacts,
} from './messages'

/**
 * Who a Sales CRM message would go to, and the store's ready-made messages
 * (patches/0245; CLAUDE.md rules 39 and 68). Service role: call ONLY after
 * the caller checked 'clienteling.use' and that the store has the CRM on.
 */

export type MessageParty = {
  customer: {
    id: string
    firstName: string
    phone: string | null
    email: string | null
    language: 'en' | 'es'
    unsubscribeToken: string | null
  }
  /** What `messageBlock` decides from. */
  facts: MessageFacts
  shop: { name: string; phone: string | null }
}

/**
 * The customer (of THIS store, not deleted) and the store, as a message
 * needs them. null = no such customer. A failed read THROWS: "no preference
 * row" must never be guessed from an error (rule 53) — it would send to a
 * customer marked "Do not contact for sales".
 */
export async function loadMessageParty(tenantId: string, customerId: string): Promise<MessageParty | null> {
  const admin = createAdminClient()
  const [cust, prefs, shop] = await Promise.all([
    admin
      .from('customers')
      .select('id, first_name, phone, email, language, comm_preference, text_consent, marketing_opt_in, email_unsubscribe_token')
      .eq('id', customerId)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .maybeSingle(),
    admin.from('customer_preferences').select('no_followups').eq('customer_id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('name, dba, phone').eq('id', tenantId).maybeSingle(),
  ])
  for (const r of [cust, prefs, shop]) {
    if (r.error) throw new Error(`clienteling message party: not read (${r.error.message})`)
  }
  if (!shop.data) throw new Error('clienteling message party: the store was not read')
  const c = cust.data
  if (!c) return null
  const phone = c.phone?.trim() || null
  const email = c.email?.trim() || null
  return {
    customer: {
      id: c.id,
      firstName: c.first_name,
      phone,
      email,
      language: c.language === 'es' ? 'es' : 'en',
      unsubscribeToken: c.email_unsubscribe_token,
    },
    facts: {
      noFollowups: prefs.data?.no_followups === true,
      commPreference: c.comm_preference,
      marketingOptIn: c.marketing_opt_in === true,
      textConsent: c.text_consent,
      hasPhone: phone !== null,
      hasEmail: email !== null,
    },
    shop: { name: shop.data.dba ?? shop.data.name, phone: shop.data.phone?.trim() || null },
  }
}

export type Snippet = { id: string; title: string; body_en: string; body_es: string | null; is_active: boolean }

/** The store's ready-made messages, by name. Throws when the read fails. */
export async function loadSnippets(tenantId: string, opts: { activeOnly: boolean }): Promise<Snippet[]> {
  let q = createAdminClient()
    .from('clienteling_snippets')
    .select('id, title, body_en, body_es, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (opts.activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q.order('title').order('id').limit(200)
  if (error) throw new Error(`clienteling ready-made messages: not read (${error.message})`)
  return data ?? []
}

/** What the Contact card on the customer's tab needs to draw its two forms. */
export type ContactFacts = {
  firstName: string
  language: 'en' | 'es'
  phone: string | null
  email: string | null
  /** Why a text / an email cannot go, or null when it can. */
  textBlock: MessageBlock | null
  emailBlock: MessageBlock | null
  /** The line the program adds after a text, in the customer's language ('' = none). */
  textEnding: string
  defaultSubject: string
  /** The active ready-made messages, in the customer's language, with the variables already filled. */
  snippets: { id: string; title: string; body: string }[]
}

/** Throws when anything could not be read, or the customer is not this store's. */
export async function loadContactFacts(tenantId: string, customerId: string, userId: string): Promise<ContactFacts> {
  const [party, snippets, names] = await Promise.all([
    loadMessageParty(tenantId, customerId),
    loadSnippets(tenantId, { activeOnly: true }),
    namesOf([userId]),
  ])
  if (!party) throw new Error('clienteling contact: the customer was not found')
  const { customer, facts, shop } = party
  const vars = {
    first_name: customer.firstName,
    shop_name: shop.name,
    // The person SENDING is the salesperson of the message.
    salesperson: names.get(userId) ?? '',
    shop_phone: shop.phone ?? '',
  }
  return {
    firstName: customer.firstName,
    language: customer.language,
    phone: customer.phone,
    email: customer.email,
    textBlock: messageBlock('sms', facts),
    emailBlock: messageBlock('email', facts),
    textEnding: textEnding(customer.language, shop.phone),
    defaultSubject: defaultSubject(customer.language, shop.name),
    snippets: snippets.map((s) => ({ id: s.id, title: s.title, body: fillSnippet(snippetText(s, customer.language), vars) })),
  }
}
```

- [ ] **Step 3: Create `src/lib/clienteling/timeline-server.ts`**

Tables staff can read through RLS (sales, returns, layaways, repair tickets, custom quotes, loans, appraisals, message_log) are read with the PERSON's own client, so the timeline never shows what their sign-in could not see. The Sales CRM's own tables and `record_notes` have no policy: service role.

```ts
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { mergedCustomerIds, namesOf } from './server'
import { mayRemoveTouch } from './touches'
import {
  eventKey,
  mergeTimeline,
  partLimit,
  type TimelineCursor,
  type TimelineEvent,
  type TimelinePart,
  type TimelineSource,
} from './timeline'

/**
 * A customer's timeline (CLAUDE.md rule 68): assembled on read, nothing
 * copied. Every query below returns one KIND of event, newest first, at or
 * before the cursor, `partLimit(cursor)` rows — see ./timeline for why that
 * number is enough. Every query filters tenant_id AND the customer (rule 8).
 * A query that fails is a failed SOURCE the screen names; the others show.
 *
 * Call ONLY after the caller checked 'clienteling.use', that the store has
 * the CRM on, and that the customer is this store's.
 */

export type TimelineRow = TimelineEvent & {
  /** The name of `by`. */
  byName: string | null
  /** A logged call or visit this person may remove. */
  removable: boolean
}
export type TimelinePage = { rows: TimelineRow[]; next: TimelineCursor | null; failed: TimelineSource[] }

const TEXT_CUT = 400
const cut = (s: string | null): string | null => (s == null ? null : s.length <= TEXT_CUT ? s : `${s.slice(0, TEXT_CUT - 1)}…`)
const num = (v: unknown): number | null => (v == null ? null : Number(v))

type Answer<R> = PromiseLike<{ data: R[] | null; error: { message: string } | null }>

async function read<R>(source: TimelineSource, query: Answer<R>, toEvent: (row: R) => TimelineEvent | null): Promise<TimelinePart> {
  try {
    const { data, error } = await query
    if (error) {
      console.error(`[clienteling] timeline: ${source} not read`, error.message)
      return { source, ok: false }
    }
    const events: TimelineEvent[] = []
    for (const row of data ?? []) {
      const e = toEvent(row)
      if (e) events.push(e)
    }
    return { source, ok: true, events }
  } catch (e) {
    console.error(`[clienteling] timeline: ${source} not read`, e instanceof Error ? e.message : e)
    return { source, ok: false }
  }
}

function event(
  source: TimelineSource,
  id: string,
  what: string,
  at: string | null,
  more: Partial<Pick<TimelineEvent, 'ref' | 'href' | 'amount' | 'text' | 'by' | 'detail'>> = {},
): TimelineEvent | null {
  if (!at) return null
  return { key: eventKey(source, id, what), at, source, what, ref: null, href: null, amount: null, text: null, by: null, detail: {}, ...more }
}

export async function loadCustomerTimeline(a: {
  /** The person's own sign-in. */
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  modules: { pawn: boolean; repair: boolean; retail: boolean }
  /** 'appraisals.use' */
  canAppraisals: boolean
  cursor: TimelineCursor | null
}): Promise<TimelinePage> {
  const { supabase, tenantId: t, customerId: c } = a
  const admin = createAdminClient()
  const before = a.cursor?.at ?? null
  const L = partLimit(a.cursor)
  const desc = { ascending: false } as const
  const jobs: Promise<TimelinePart>[] = []

  if (a.modules.retail) {
    {
      // A sale counts the day it was COMPLETED. A layaway's sale completes when it is paid off.
      let q = supabase
        .from('sales')
        .select('id, sale_number, sale_kind, total, completed_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('completed_at', 'is', null)
      if (before) q = q.lte('completed_at', before)
      jobs.push(
        read('sale', q.order('completed_at', desc).order('id', desc).limit(L), (r) =>
          event(
            'sale',
            r.id,
            r.sale_kind === 'layaway' ? 'layaway_completed' : r.sale_kind === 'metal' ? 'metal_completed' : 'completed',
            r.completed_at,
            { ref: r.sale_number, href: `/pos/sales/${r.id}`, amount: num(r.total) },
          ),
        ),
      )
    }
    {
      let q = supabase
        .from('sales')
        .select('id, sale_number, total, voided_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('voided_at', 'is', null)
      if (before) q = q.lte('voided_at', before)
      jobs.push(
        read('sale', q.order('voided_at', desc).order('id', desc).limit(L), (r) =>
          event('sale', r.id, 'voided', r.voided_at, { ref: r.sale_number, href: `/pos/sales/${r.id}`, amount: num(r.total) }),
        ),
      )
    }
    {
      // A return has no customer of its own: it is its sale's.
      let q = supabase
        .from('returns')
        .select('id, return_number, refunded_total, created_at, sale_id, sales!inner(customer_id)')
        .eq('tenant_id', t)
        .eq('sales.customer_id', c)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('return', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('return', r.id, 'issued', r.created_at, { ref: r.return_number, href: `/pos/sales/${r.sale_id}`, amount: num(r.refunded_total) }),
        ),
      )
    }
    {
      let q = supabase
        .from('returns')
        .select('id, return_number, refunded_total, voided_at, sale_id, sales!inner(customer_id)')
        .eq('tenant_id', t)
        .eq('sales.customer_id', c)
        .is('deleted_at', null)
        .not('voided_at', 'is', null)
      if (before) q = q.lte('voided_at', before)
      jobs.push(
        read('return', q.order('voided_at', desc).order('id', desc).limit(L), (r) =>
          event('return', r.id, 'undone', r.voided_at, { ref: r.return_number, href: `/pos/sales/${r.sale_id}`, amount: num(r.refunded_total) }),
        ),
      )
    }
    {
      let q = supabase
        .from('layaways')
        .select('id, layaway_number, total_due, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('layaway', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('layaway', r.id, 'opened', r.created_at, { ref: r.layaway_number, href: `/pos/layaways/${r.id}`, amount: num(r.total_due) }),
        ),
      )
    }
    {
      let q = supabase
        .from('layaways')
        .select('id, layaway_number, total_due, cancelled_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('cancelled_at', 'is', null)
      if (before) q = q.lte('cancelled_at', before)
      jobs.push(
        read('layaway', q.order('cancelled_at', desc).order('id', desc).limit(L), (r) =>
          event('layaway', r.id, 'cancelled', r.cancelled_at, { ref: r.layaway_number, href: `/pos/layaways/${r.id}`, amount: num(r.total_due) }),
        ),
      )
    }
  }

  if (a.modules.repair) {
    {
      let q = supabase
        .from('repair_tickets')
        .select('id, ticket_number, title, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .neq('status', 'voided')
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('repair', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('repair', r.id, 'dropped_off', r.created_at, { ref: r.ticket_number, href: `/repair/${r.id}`, text: r.title || null }),
        ),
      )
    }
    {
      let q = supabase
        .from('repair_tickets')
        .select('id, ticket_number, title, paid_amount, picked_up_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('picked_up_at', 'is', null)
      if (before) q = q.lte('picked_up_at', before)
      jobs.push(
        read('repair', q.order('picked_up_at', desc).order('id', desc).limit(L), (r) =>
          event('repair', r.id, 'picked_up', r.picked_up_at, {
            ref: r.ticket_number,
            href: `/repair/${r.id}`,
            amount: num(r.paid_amount),
            text: r.title || null,
          }),
        ),
      )
    }
    // Custom quotes: one query per moment (sent / accepted / declined).
    for (const [what, column] of [
      ['sent', 'sent_at'],
      ['accepted', 'accepted_at'],
      ['declined', 'declined_at'],
    ] as const) {
      let q = supabase
        .from('custom_quotes')
        .select('id, quote_number, price_total, sent_at, accepted_at, declined_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not(column, 'is', null)
      if (before) q = q.lte(column, before)
      jobs.push(
        read('quote', q.order(column, desc).order('id', desc).limit(L), (r) =>
          event('quote', r.id, what, r[column], { ref: r.quote_number, href: `/repair/quotes/${r.id}`, amount: num(r.price_total) }),
        ),
      )
    }
  }

  if (a.modules.pawn) {
    {
      let q = supabase
        .from('loans')
        .select('id, ticket_number, principal, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .neq('status', 'voided')
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('loan', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('loan', r.id, 'issued', r.created_at, { ref: r.ticket_number, href: `/pawn/${r.id}`, amount: num(r.principal) }),
        ),
      )
    }
    {
      // When a ticket closed is loans.updated_at — the clock the retention
      // rule reads (rule 22: an imported loan keeps its real closing time there).
      let q = supabase
        .from('loans')
        .select('id, ticket_number, principal, status, updated_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .in('status', ['redeemed', 'forfeited'])
      if (before) q = q.lte('updated_at', before)
      jobs.push(
        read('loan', q.order('updated_at', desc).order('id', desc).limit(L), (r) =>
          event('loan', r.id, r.status === 'forfeited' ? 'forfeited' : 'redeemed', r.updated_at, {
            ref: r.ticket_number,
            href: `/pawn/${r.id}`,
            amount: num(r.principal),
          }),
        ),
      )
    }
  }

  if (a.canAppraisals) {
    let q = supabase
      .from('appraisals')
      .select('id, appraisal_number, appraised_value, finalized_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .is('deleted_at', null)
      .eq('status', 'finalized')
      .not('finalized_at', 'is', null)
    if (before) q = q.lte('finalized_at', before)
    jobs.push(
      read('appraisal', q.order('finalized_at', desc).order('id', desc).limit(L), (r) =>
        event('appraisal', r.id, 'finalized', r.finalized_at, {
          ref: r.appraisal_number,
          href: `/appraisals/${r.id}`,
          amount: num(r.appraised_value),
        }),
      ),
    )
  }

  {
    // Every message the program sent the customer. A salesperson's own text
    // or email is NOT here: it shows as their touch (below), which says who.
    let q = supabase
      .from('message_log')
      .select('id, kind, channel, status, body_rendered, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .neq('kind', 'clienteling_message')
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('message', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('message', r.id, 'sent', r.created_at, {
          text: cut(r.body_rendered),
          detail: { kind: r.kind, channel: r.channel, status: r.status },
        }),
      ),
    )
  }
  {
    let q = admin
      .from('customer_touches')
      .select('id, kind, outcome, body, message_log_id, by_user, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .is('deleted_at', null)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('touch', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('touch', r.id, r.kind, r.created_at, {
          text: cut(r.body),
          by: r.by_user,
          detail: { touchId: r.id, outcome: r.outcome, messageLogId: r.message_log_id },
        }),
      ),
    )
  }
  {
    let q = admin
      .from('customer_followups')
      .select('id, title, status, outcome, closed_at, closed_by')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .neq('status', 'open')
    if (before) q = q.lte('closed_at', before)
    jobs.push(
      read('followup', q.order('closed_at', desc).order('id', desc).limit(L), (r) =>
        event('followup', r.id, r.status === 'done' ? 'done' : 'dismissed', r.closed_at, {
          text: r.outcome,
          by: r.closed_by,
          detail: { title: r.title },
        }),
      ),
    )
  }
  {
    let q = admin
      .from('customer_salesperson_events')
      .select('id, how, from_user, to_user, by_user, reason, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('assignment', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('assignment', r.id, 'changed', r.created_at, {
          text: r.reason,
          by: r.by_user,
          detail: { how: r.how, from: r.from_user, to: r.to_user },
        }),
      ),
    )
  }
  jobs.push(
    (async (): Promise<TimelinePart> => {
      // The notes of records merged into this customer were never moved: read them alongside.
      let ids: string[]
      try {
        ids = [c, ...(await mergedCustomerIds(t, c))]
      } catch (e) {
        console.error('[clienteling] timeline: note not read', e instanceof Error ? e.message : e)
        return { source: 'note', ok: false }
      }
      let q = admin
        .from('record_notes')
        .select('id, body, created_by, created_at')
        .eq('tenant_id', t)
        .eq('record_kind', 'customer')
        .in('record_id', ids)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      return read('note', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('note', r.id, 'added', r.created_at, { text: cut(r.body), by: r.created_by }),
      )
    })(),
  )

  const merged = mergeTimeline(await Promise.all(jobs), a.cursor)
  const failed = [...merged.failed]

  // The words and the delivery of the texts / emails people sent, for this page only.
  const messageIds = merged.events.map((e) => e.detail.messageLogId).filter((id): id is string => !!id)
  const messages = new Map<string, { status: string; body: string }>()
  if (messageIds.length > 0) {
    const { data, error } = await admin.from('message_log').select('id, status, body_rendered').eq('tenant_id', t).in('id', messageIds)
    if (error) {
      console.error('[clienteling] timeline: sent messages not read', error.message)
      if (!failed.includes('message')) failed.push('message')
    }
    for (const m of data ?? []) messages.set(m.id, { status: m.status, body: m.body_rendered })
  }

  const people = new Set<string>()
  for (const e of merged.events) {
    if (e.by) people.add(e.by)
    if (e.source === 'assignment') {
      if (e.detail.from) people.add(e.detail.from)
      if (e.detail.to) people.add(e.detail.to)
    }
  }
  const names = await namesOf([...people])
  const nameOf = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const rows = merged.events.map((e): TimelineRow => {
    let text = e.text
    let detail = e.detail
    const sent = e.source === 'touch' && e.detail.messageLogId ? messages.get(e.detail.messageLogId) : undefined
    if (sent) {
      text = cut(sent.body)
      detail = { ...detail, status: sent.status }
    }
    if (e.source === 'assignment') detail = { ...detail, from: nameOf(e.detail.from), to: nameOf(e.detail.to) }
    return {
      ...e,
      text,
      detail,
      byName: nameOf(e.by),
      removable: e.source === 'touch' && mayRemoveTouch({ kind: e.what, byUser: e.by, userId: a.userId, canManage: a.canManage }),
    }
  })
  return { rows, next: merged.next, failed }
}
```

Notes for whoever types this in:
- `.lte()` must be called BEFORE `.order()` / `.limit()` (after those the builder no longer has filters). That is why every query is `let q = …filters; if (before) q = q.lte(…); q.order(…).limit(L)`.
- If the type checker says a selected column can be an array where this code reads an object (`sales!inner(customer_id)` is only filtered on, never read), nothing needs changing. If it rejects `r[column]` in the custom-quotes loop, write the three queries out one by one (same shape as the two repair-ticket queries).
- If `ctx.supabase`'s type is not assignable to `SupabaseClient<Database>`, use the type the file `src/lib/assistant/tools.ts` uses for the person's client — it takes the same client.
- Do not add a source that is not in `TIMELINE_SOURCES`.

- [ ] **Step 4: Check and commit**

```bash
npm run typecheck
npx eslint src/lib/clienteling
```

Expected: clean.

```bash
git add src/lib/clienteling/server.ts src/lib/clienteling/contact-server.ts src/lib/clienteling/timeline-server.ts
git commit -m "Sales CRM phase 3: server reads (who can be messaged, ready-made messages, the timeline)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 7: Server actions

Four actions, each: `clienteling.use` first, then the store's switch, then the record is in this store, then the work.

**Files:**
- Create: `src/app/(staff)/clienteling/contact-actions.ts`

- [ ] **Step 1: Write the file**

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { dispatchMessage, type DispatchResult } from '@/lib/comms/dispatch'
import { buildUnsubscribeUrl, ensureUnsubscribeToken } from '@/lib/email/campaigns'
import { actableFollowup, clientelingScope, closeOpenFollowup, isUuid, type ClientelingScope } from '@/lib/clienteling/followup-writes'
import { loadMessageParty, type MessageParty } from '@/lib/clienteling/contact-server'
import { loadCustomerTimeline, type TimelinePage } from '@/lib/clienteling/timeline-server'
import { tsSortKey } from '@/lib/clienteling/timeline'
import {
  cleanClientMessage,
  messageBlock,
  withEmailEnding,
  withTextEnding,
  type MessageBlock,
  type MessageChannelChoice,
  type MessageError,
} from '@/lib/clienteling/messages'
import { cleanTouch, followupOutcomeFrom, mayRemoveTouch, type TouchError } from '@/lib/clienteling/touches'

/**
 * Contacts of the Sales CRM (patches/0245; CLAUDE.md rules 39 and 68):
 * logging a call or visit, sending a typed text or email, the timeline.
 * Permission: 'clienteling.use' (removing someone else's logged call or
 * visit: 'clienteling.manage').
 *
 * A text or email goes ONLY through dispatchMessage. `messageBlock` decides
 * first (do not contact, the yes to marketing, the yes to texts, a phone or
 * an email on file); dispatch checks text consent again on its own.
 */

export type ContactActionError = 'off' | 'not_found' | 'not_allowed' | 'taken' | 'closed' | 'failed'
/** What became of the follow-up the contact was for: none asked, marked done, or left open because it changed meanwhile. */
export type FollowupNote = 'none' | 'closed' | 'still_open'

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  revalidatePath(`/customers/${customerId}`)
}

/**
 * The follow-up to mark done with this contact — open, the person's to act
 * on, still whose the page showed, and THIS customer's — or why not.
 * `f: null` = none was asked.
 */
async function followupFor(s: ClientelingScope, customerId: string, followupId: string | null, expectedAssignedTo: string | null) {
  if (followupId === null) return { ok: true as const, f: null }
  const a = await actableFollowup(s, followupId, expectedAssignedTo)
  if (!a.ok) return a
  if (a.f.customer_id !== customerId) return { ok: false as const, error: 'not_found' as const }
  return { ok: true as const, f: a.f }
}

export async function logTouchAction(input: {
  customerId: string
  kind: string
  outcome: string
  body: string
  /** A follow-up to mark done in the same step, and who had it on the page. */
  followupId: string | null
  expectedAssignedTo: string | null
}): Promise<{ ok: true; followup: FollowupNote } | { ok: false; error: ContactActionError | TouchError }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanTouch(input)
  if (!clean.ok) return clean
  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  // Checked BEFORE anything is written: a follow-up that changed hands refuses the whole step.
  const target = await followupFor(s, customer.id, input.followupId, input.expectedAssignedTo)
  if (!target.ok) return target

  const { data, error } = await s.admin
    .from('customer_touches')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      followup_id: target.f?.id ?? null,
      kind: clean.value.kind,
      outcome: clean.value.outcome,
      body: clean.value.body,
      by_user: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] log contact', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_touches',
    recordId: data.id,
    changes: { customer_id: customer.id, kind: clean.value.kind, outcome: clean.value.outcome, followup_id: target.f?.id ?? null },
  })

  let followup: FollowupNote = 'none'
  if (target.f) {
    const closed = await closeOpenFollowup(s, target.f, 'done', followupOutcomeFrom(clean.value.body))
    followup = closed.ok ? 'closed' : 'still_open'
  }
  refresh(customer.id)
  return { ok: true, followup }
}

/** Removes a logged call or visit, once. Its own author, or 'clienteling.manage'. A sent message: never. */
export async function removeTouchAction(input: {
  touchId: string
}): Promise<{ ok: true } | { ok: false; error: 'off' | 'not_found' | 'not_removable' | 'failed' }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.touchId)) return { ok: false, error: 'not_found' }
  const { data: touch, error } = await s.admin
    .from('customer_touches')
    .select('id, customer_id, kind, by_user, deleted_at')
    .eq('id', input.touchId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!touch || touch.deleted_at) return { ok: false, error: 'not_found' }
  if (!mayRemoveTouch({ kind: touch.kind, byUser: touch.by_user, userId: s.userId, canManage: s.canManage })) {
    return { ok: false, error: 'not_removable' }
  }
  const { data: removed, error: uErr } = await s.admin
    .from('customer_touches')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', touch.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (uErr) {
    console.error('[clienteling] remove contact', uErr.message)
    return { ok: false, error: 'failed' }
  }
  if (!removed || removed.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'customer_touches',
    recordId: touch.id,
    changes: { customer_id: touch.customer_id, kind: touch.kind },
  })
  refresh(touch.customer_id)
  return { ok: true }
}

export type SendError = ContactActionError | MessageError | MessageBlock | 'send_failed'

/** Why dispatchMessage refused, in the Sales CRM's words. */
function refusalOf(reason: Extract<DispatchResult, { ok: false }>['reason'], channel: MessageChannelChoice): SendError {
  switch (reason) {
    case 'no_text_consent':
      return 'no_text_consent'
    case 'opted_out_preference':
      return 'no_contact'
    case 'no_destination':
      return channel === 'sms' ? 'no_phone' : 'no_email'
    case 'customer_not_found':
      return 'not_found'
    case 'provider_failed':
      return 'send_failed'
    default:
      return 'failed'
  }
}

export async function sendClientMessageAction(input: {
  customerId: string
  channel: string
  subject: string
  body: string
  /** A follow-up to mark done once the message went, and who had it on the page. */
  followupId: string | null
  expectedAssignedTo: string | null
}): Promise<
  | { ok: true; channel: MessageChannelChoice; followup: FollowupNote }
  | { ok: false; error: SendError; detail?: string }
> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanClientMessage(input)
  if (!clean.ok) return clean
  const { channel, subject, body } = clean.value

  let party: MessageParty | null
  try {
    party = await loadMessageParty(s.tenantId, input.customerId)
  } catch (e) {
    console.error('[clienteling] send message', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  if (!party) return { ok: false, error: 'not_found' }
  const block = messageBlock(channel, party.facts)
  if (block) return { ok: false, error: block }

  // Checked BEFORE the message goes: a follow-up that changed hands refuses the whole step.
  const target = await followupFor(s, party.customer.id, input.followupId, input.expectedAssignedTo)
  if (!target.ok) return target

  // What goes out: the person's words, then what the program adds.
  let words: string
  if (channel === 'sms') {
    words = withTextEnding(body, party.customer.language, party.shop.phone)
  } else {
    // A marketing email never goes without the line that stops it.
    const token = await ensureUnsubscribeToken(party.customer.id, party.customer.unsubscribeToken)
    if (!token) return { ok: false, error: 'failed' }
    words = withEmailEnding(body, party.customer.language, party.shop.name, buildUnsubscribeUrl(token))
  }

  const res = await dispatchMessage({
    tenantId: s.tenantId,
    customerId: party.customer.id,
    kind: 'clienteling_message',
    automatic: false,
    channelOverride: channel,
    typed: { subject, body: words },
  })

  // It reached the text / email service (sent, or refused by it): the timeline says who.
  if (res.messageLogId) {
    const kind = channel === 'sms' ? 'text' : 'email'
    const outcome = res.ok ? 'sent' : 'failed'
    const { data: touch, error } = await s.admin
      .from('customer_touches')
      .insert({
        tenant_id: s.tenantId,
        customer_id: party.customer.id,
        followup_id: target.f?.id ?? null,
        kind,
        outcome,
        message_log_id: res.messageLogId,
        by_user: s.userId,
      })
      .select('id')
      .single()
    if (error || !touch) {
      // The message is in message_log either way; only "who" is missing.
      console.error('[clienteling] message sent but not noted', error?.message)
    } else {
      await logAudit({
        tenantId: s.tenantId,
        userId: s.userId,
        action: 'create',
        tableName: 'customer_touches',
        recordId: touch.id,
        changes: { customer_id: party.customer.id, kind, outcome, message_log_id: res.messageLogId, followup_id: target.f?.id ?? null },
      })
    }
  }

  if (!res.ok) {
    refresh(party.customer.id)
    const error = refusalOf(res.reason, channel)
    return error === 'send_failed' && res.error ? { ok: false, error, detail: res.error.slice(0, 200) } : { ok: false, error }
  }

  let followup: FollowupNote = 'none'
  if (target.f) {
    const closed = await closeOpenFollowup(s, target.f, 'done', null)
    followup = closed.ok ? 'closed' : 'still_open'
  }
  refresh(party.customer.id)
  return { ok: true, channel, followup }
}

const cursorSchema = z
  .object({ at: z.string().max(40), seen: z.array(z.string().max(120)).max(500) })
  .nullable()

/** One page of a customer's timeline. A read; it writes nothing. */
export async function loadTimelineAction(input: {
  customerId: string
  cursor: { at: string; seen: string[] } | null
}): Promise<{ ok: true; page: TimelinePage } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const cursor = cursorSchema.safeParse(input.cursor ?? null)
  if (!cursor.success || (cursor.data !== null && tsSortKey(cursor.data.at) === '')) return { ok: false, error: 'failed' }

  const [customer, tenant] = await Promise.all([
    s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).maybeSingle(),
    s.admin.from('tenants').select('has_pawn, has_repair, has_retail').eq('id', s.tenantId).maybeSingle(),
  ])
  if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
  if (!customer.data) return { ok: false, error: 'not_found' }
  try {
    const page = await loadCustomerTimeline({
      supabase: s.supabase,
      tenantId: s.tenantId,
      customerId: customer.data.id,
      userId: s.userId,
      canManage: s.canManage,
      modules: { pawn: tenant.data.has_pawn, repair: tenant.data.has_repair, retail: tenant.data.has_retail },
      canAppraisals: s.can('appraisals.use'),
      cursor: cursor.data,
    })
    return { ok: true, page }
  } catch (e) {
    console.error('[clienteling] timeline', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
```

Things that must stay true when you adapt this to the type checker:
- NOTHING is sent before `messageBlock` and `followupFor` both pass.
- The message goes through `dispatchMessage` with `automatic: false` and `channelOverride` — never `sendSms` / `sendEmail`.
- The body of the message is never written to `audit_log` (it is in `message_log`).
- A `'use server'` file exports only async functions and types: keep `refresh`, `followupFor`, `refusalOf` and `cursorSchema` un-exported.

- [ ] **Step 2: Check and commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/clienteling"
```

Expected: clean.

```bash
git add "src/app/(staff)/clienteling/contact-actions.ts"
git commit -m "Sales CRM phase 3: actions (log a call or visit, send a text or email, the timeline page)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---
### Task 8: The Contact card — log a call or visit, send a text or email

**Files:**
- Create: `src/components/clienteling/CustomerContactCard.tsx`
- Create: `src/components/clienteling/LogTouchForm.tsx`
- Create: `src/components/clienteling/SendMessageForm.tsx`
- Modify: `src/components/clienteling/CustomerCrmTab.tsx`, `src/components/clienteling/CustomerCrmPanel.tsx`
- Modify: `src/app/(staff)/customers/[id]/page.tsx`
- Modify: `src/components/clienteling/FollowupList.tsx`

- [ ] **Step 1: `src/components/clienteling/LogTouchForm.tsx`**

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { LOGGED_KINDS, TOUCH_BODY_MAX, TOUCH_OUTCOMES, type LoggedKind } from '@/lib/clienteling/touches'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import { logTouchAction } from '@/app/(staff)/clienteling/contact-actions'
import type { ContactFollowup } from './CustomerContactCard'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

/** Log a call or a visit, and optionally mark one of the customer's follow-ups done with it. */
export function LogTouchForm({
  customerId,
  followups,
  startFollowupId,
  onDone,
  onCancel,
}: {
  customerId: string
  /** The customer's OPEN follow-ups this person may act on. */
  followups: ContactFollowup[]
  startFollowupId: string | null
  /** Called with what to tell the person once it is saved. */
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const k = c.contact
  const errors = c.errors as Record<string, string>
  const outcomes = k.outcomes as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<LoggedKind>('call')
  const [outcome, setOutcome] = useState<string>(TOUCH_OUTCOMES.call[0])
  const [body, setBody] = useState('')
  const [followupId, setFollowupId] = useState(startFollowupId ?? '')

  const pickKind = (next: LoggedKind) => {
    setKind(next)
    setOutcome(TOUCH_OUTCOMES[next][0])
  }
  const save = () =>
    start(async () => {
      const f = followups.find((x) => x.id === followupId) ?? null
      const r = await logTouchAction({
        customerId,
        kind,
        outcome,
        body,
        followupId: f?.id ?? null,
        // What this page shows: the server refuses when it changed hands since.
        expectedAssignedTo: f?.assigned_to ?? null,
      })
      if (!r.ok) {
        setError(r.error === 'not_allowed' ? c.followups.notYours : errors[r.error] ?? errors.failed)
        return
      }
      setError(null)
      window.dispatchEvent(new Event(TIMELINE_CHANGED))
      router.refresh()
      onDone(r.followup === 'still_open' ? `${k.logged} ${k.followupStillOpen}` : k.logged)
    })

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {k.kind}
          <select className={`${input} mt-1`} value={kind} onChange={(e) => pickKind(e.target.value as LoggedKind)}>
            {LOGGED_KINDS.map((x) => (
              <option key={x} value={x}>
                {k.kinds[x]}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {k.outcome}
          <select className={`${input} mt-1`} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            {TOUCH_OUTCOMES[kind].map((x) => (
              <option key={x} value={x}>
                {outcomes[x] ?? x}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        {k.notes}
        <textarea
          className={`${input} mt-1`}
          rows={3}
          maxLength={TOUCH_BODY_MAX}
          value={body}
          placeholder={k.notesPlaceholder}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {followups.length > 0 ? (
        <label className={label}>
          {k.followup}
          <select className={`${input} mt-1`} value={followupId} onChange={(e) => setFollowupId(e.target.value)}>
            <option value="">{k.followupNone}</option>
            {followups.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={pending} onClick={save}>
          {pending ? k.saving : k.saveLog}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onCancel}>
          {k.cancel}
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: `src/components/clienteling/SendMessageForm.tsx`**

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { EMAIL_MAX, SUBJECT_MAX, TEXT_MAX, type MessageChannelChoice } from '@/lib/clienteling/messages'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { ContactFacts } from '@/lib/clienteling/contact-server'
import { sendClientMessageAction } from '@/app/(staff)/clienteling/contact-actions'
import type { ContactFollowup } from './CustomerContactCard'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

/**
 * A text or an email the person types — often starting from one of the
 * store's ready-made messages. The server decides again whether it may go
 * (messageBlock, then rule 39 inside dispatchMessage); a channel that cannot
 * be used is shown disabled here with the reason, so the person calls instead.
 */
export function SendMessageForm({
  customerId,
  facts,
  followups,
  startFollowupId,
  startChannel,
  canManage,
  onDone,
  onCancel,
}: {
  customerId: string
  facts: ContactFacts
  /** The customer's OPEN follow-ups this person may act on. */
  followups: ContactFollowup[]
  startFollowupId: string | null
  startChannel: MessageChannelChoice | null
  /** 'clienteling.manage': shows the link to edit the ready-made messages. */
  canManage: boolean
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const k = c.contact
  const errors = c.errors as Record<string, string>
  const blocks = k.blocks as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const blockOf = (ch: MessageChannelChoice) => (ch === 'sms' ? facts.textBlock : facts.emailBlock)
  // Start on the channel asked for; if that one cannot be used and the other can, on the other.
  const first: MessageChannelChoice = startChannel ?? 'sms'
  const other: MessageChannelChoice = first === 'sms' ? 'email' : 'sms'
  const [channel, setChannel] = useState<MessageChannelChoice>(blockOf(first) !== null && blockOf(other) === null ? other : first)
  const [snippetId, setSnippetId] = useState('')
  const [subject, setSubject] = useState(facts.defaultSubject)
  const [body, setBody] = useState('')
  const [followupId, setFollowupId] = useState(startFollowupId ?? '')

  const blocked = blockOf(channel)
  const max = channel === 'sms' ? TEXT_MAX : EMAIL_MAX
  const pickSnippet = (id: string) => {
    setSnippetId(id)
    const s = facts.snippets.find((x) => x.id === id)
    // "Write my own" leaves what is typed alone.
    if (s) setBody(s.body.slice(0, max))
  }
  const send = () =>
    start(async () => {
      const f = followups.find((x) => x.id === followupId) ?? null
      const r = await sendClientMessageAction({
        customerId,
        channel,
        subject,
        body,
        followupId: f?.id ?? null,
        // What this page shows: the server refuses when it changed hands since.
        expectedAssignedTo: f?.assigned_to ?? null,
      })
      if (!r.ok) {
        const why = r.error === 'not_allowed' ? c.followups.notYours : blocks[r.error] ?? errors[r.error] ?? errors.failed
        setError(k.notSent.replace('{reason}', r.detail ? `${why} (${r.detail})` : why))
        // A refusal by the text / email service is on the timeline too.
        if (r.error === 'send_failed') window.dispatchEvent(new Event(TIMELINE_CHANGED))
        return
      }
      setError(null)
      window.dispatchEvent(new Event(TIMELINE_CHANGED))
      router.refresh()
      const sent = r.channel === 'sms' ? k.sentText : k.sentEmail
      onDone(r.followup === 'still_open' ? `${sent} ${k.followupStillOpen}` : sent)
    })

  const choice = (ch: MessageChannelChoice, name: string, address: string | null) => {
    const why = blockOf(ch)
    return (
      <label className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${channel === ch ? 'border-blue bg-blue/5' : 'border-border bg-card'}`}>
        <input type="radio" name="crm-channel" className="mt-1" checked={channel === ch} onChange={() => setChannel(ch)} />
        <span className="min-w-0">
          <span className="font-semibold text-foreground">{name}</span>
          {address ? <span className="ml-1 text-xs text-text-secondary">{k.to.replace('{address}', address)}</span> : null}
          {why ? <span className="mt-0.5 block text-xs text-warning">{blocks[why]}</span> : null}
        </span>
      </label>
    )
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <fieldset>
        <legend className={label}>{k.channel}</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {choice('sms', k.text, facts.phone)}
          {choice('email', k.email, facts.email)}
        </div>
      </fieldset>
      <p className="text-xs text-text-secondary">{k.languageNote.replace('{language}', k.languages[facts.language])}</p>

      {facts.snippets.length > 0 ? (
        <label className={label}>
          {k.readyMade}
          <select className={`${input} mt-1`} value={snippetId} onChange={(e) => pickSnippet(e.target.value)}>
            <option value="">{k.readyMadeNone}</option>
            {facts.snippets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-xs text-text-secondary">{k.noReadyMade}</p>
      )}
      {canManage ? (
        <p className="text-xs">
          <Link href="/settings/clienteling" className="text-blue hover:underline">
            {k.manageReadyMade}
          </Link>
        </p>
      ) : null}

      {channel === 'email' ? (
        <label className={label}>
          {k.subject}
          <input className={`${input} mt-1`} value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} />
        </label>
      ) : null}
      <label className={label}>
        {k.body}
        <textarea className={`${input} mt-1`} rows={5} maxLength={max} value={body} onChange={(e) => setBody(e.target.value)} />
        <span className="mt-0.5 block text-right font-mono text-[11px] font-normal text-muted">
          {k.count.replace('{n}', String(body.length)).replace('{max}', String(max))}
        </span>
      </label>
      {channel === 'sms' ? (
        <p className="text-xs text-text-secondary">
          {facts.textEnding ? k.textEndingNote.replace('{ending}', facts.textEnding) : k.textEndingNoteNoPhone} {k.noReplies}
        </p>
      ) : (
        <p className="text-xs text-text-secondary">{k.emailEndingNote}</p>
      )}

      {followups.length > 0 ? (
        <label className={label}>
          {k.followup}
          <select className={`${input} mt-1`} value={followupId} onChange={(e) => setFollowupId(e.target.value)}>
            <option value="">{k.followupNone}</option>
            {followups.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={pending || blocked !== null || body.trim() === ''} onClick={send}>
          {pending ? k.sending : k.send}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onCancel}>
          {k.cancel}
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: `src/components/clienteling/CustomerContactCard.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { ChatCircleText, NotePencil, PhoneCall } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { ContactFacts } from '@/lib/clienteling/contact-server'
import type { MessageChannelChoice } from '@/lib/clienteling/messages'
import { LogTouchForm } from './LogTouchForm'
import { SendMessageForm } from './SendMessageForm'

/** An open follow-up the viewer may act on, as the forms' "Mark a follow-up done" lists it. */
export type ContactFollowup = { id: string; title: string; assigned_to: string | null }

/** What the page's address asked for: `?do=log|message&followup=<id>&channel=sms|email`. */
export type ContactStart = { form: 'log' | 'message' | null; followupId: string | null; channel: MessageChannelChoice | null }

const secondary =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background'

/** The customer's Sales CRM tab: log a call or visit, send a text or email. */
export function CustomerContactCard({
  customerId,
  facts,
  followups,
  start,
  canManage,
}: {
  customerId: string
  facts: ContactFacts
  followups: ContactFollowup[]
  start: ContactStart
  /** 'clienteling.manage' */
  canManage: boolean
}) {
  const { t } = useI18n()
  const k = t.clienteling.contact
  const [form, setForm] = useState<'log' | 'message' | null>(start.form)
  const [notice, setNotice] = useState<string | null>(null)
  // A follow-up named in the address is offered only when it is one this person may act on.
  const startFollowupId = followups.some((f) => f.id === start.followupId) ? start.followupId : null
  const open = (which: 'log' | 'message') => {
    setNotice(null)
    setForm(which)
  }
  const finished = (message: string) => {
    setForm(null)
    setNotice(message)
  }

  return (
    <section id="crm-contact" className="scroll-mt-24 rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <PhoneCall size={16} weight="bold" />
        {k.title}
      </h3>
      {notice ? (
        <p role="status" className="mb-3 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-foreground">
          {notice}
        </p>
      ) : null}
      {form === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} onClick={() => open('log')}>
            <NotePencil size={14} weight="bold" />
            {k.logButton}
          </button>
          <button type="button" className={secondary} onClick={() => open('message')}>
            <ChatCircleText size={14} weight="bold" />
            {k.messageButton}
          </button>
        </div>
      ) : form === 'log' ? (
        <LogTouchForm customerId={customerId} followups={followups} startFollowupId={startFollowupId} onDone={finished} onCancel={() => setForm(null)} />
      ) : (
        <SendMessageForm
          customerId={customerId}
          facts={facts}
          followups={followups}
          startFollowupId={startFollowupId}
          startChannel={start.channel}
          canManage={canManage}
          onDone={finished}
          onCancel={() => setForm(null)}
        />
      )}
    </section>
  )
}
```

- [ ] **Step 4: Mount it on the tab**

In `src/components/clienteling/CustomerCrmTab.tsx`:

1. Add imports:

```ts
import { loadContactFacts, type ContactFacts } from '@/lib/clienteling/contact-server'
import { mayActOnFollowup } from '@/lib/clienteling/followups'
import { CustomerContactCard, type ContactStart } from './CustomerContactCard'
```

2. Add a prop `start` (after `birthday`):

```ts
  /** What the page's address asked the Contact card to open. */
  start: ContactStart
```

(both in the destructured arguments and in the props type).

3. Load the facts with the rest. The `loaded` variable's type gains `contact: ContactFacts`, and the `Promise.all` becomes:

```ts
    const [crm, staff, followups, contact] = await Promise.all([
      loadCustomerCrm(tenantId, customerId),
      loadStaffOptions(tenantId),
      loadCustomerFollowups(tenantId, customerId),
      loadContactFacts(tenantId, customerId, userId),
    ])
    loaded = { crm, staff, followups, contact }
```

and the line after the `if (!loaded)` return becomes `const { crm, staff, followups, contact } = loaded`.

4. Before the `return (`, work out which open follow-ups this person may mark done:

```ts
  const canManage = can('clienteling.manage')
  const activeStaff = new Set(followups.staff.map((s) => s.id))
  const actable = followups.open
    .filter((f) => mayActOnFollowup({ assignedTo: f.assigned_to, userId, canManage, activeStaff }))
    .map((f) => ({ id: f.id, title: f.title, assigned_to: f.assigned_to }))
```

5. Pass the card to the panel, as a new prop right before `followups={`:

```tsx
      contact={
        <CustomerContactCard
          key={`${start.form}:${start.followupId}:${start.channel}`}
          customerId={customerId}
          facts={contact}
          followups={actable}
          start={start}
          canManage={canManage}
        />
      }
```

(the `key` makes the card start over when the address asks for another form).

In `src/components/clienteling/CustomerCrmPanel.tsx`:

1. Add a prop `contact` next to `followups` (destructured arguments AND the props type):

```ts
  /** The Contact card (log a call or visit, send a text or email), rendered by the tab's server wrapper. */
  contact: React.ReactNode
```

2. In the JSX, find the line that is exactly `{followups}` and put `{contact}` on its own line immediately BEFORE it.

- [ ] **Step 5: The page reads the address**

In `src/app/(staff)/customers/[id]/page.tsx`:

1. The `SearchParams` type becomes:

```ts
type SearchParams = Promise<{ merged?: string; tab?: string; do?: string; followup?: string; channel?: string }>
```

2. After the line `const openCrmTab = search.tab === 'crm'`, add:

```ts
  // `?do=log|message&followup=<id>&channel=sms|email`: a follow-up row's Log /
  // Message button. Only shapes are checked here; the card and the server
  // decide what the person may actually do.
  const contactStart = {
    form: search.do === 'log' || search.do === 'message' ? search.do : null,
    followupId: typeof search.followup === 'string' && /^[0-9a-f-]{36}$/i.test(search.followup) ? search.followup : null,
    channel: search.channel === 'sms' || search.channel === 'email' ? search.channel : null,
  }
```

3. Where `<CustomerCrmTab` is rendered, add the prop `start={contactStart}`.

- [ ] **Step 6: Log and Message on a follow-up row**

In `src/components/clienteling/FollowupList.tsx`:

1. Add `ChatCircleText` and `NotePencil` to the `@phosphor-icons/react` import, and add:

```ts
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
```

2. Below the `clock` function, add:

```ts
/**
 * A row's Log / Message button: the customer's Sales CRM tab with that form
 * open and this follow-up picked to be marked done. A "text" or "email"
 * follow-up starts the message on that channel.
 */
function contactHref(r: FollowupView, form: 'log' | 'message'): string {
  const channel = form === 'message' && r.action === 'email' ? '&channel=email' : form === 'message' && r.action === 'text' ? '&channel=sms' : ''
  return `/customers/${r.customer_id}?tab=crm&do=${form}&followup=${r.id}${channel}#crm-contact`
}
```

3. In the row's buttons, right AFTER the `{tel ? ( <a href={tel} …>…</a> ) : null}` block, add:

```tsx
                    <Link href={contactHref(r, 'log')} className={btn}>
                      <NotePencil size={12} weight="bold" />
                      {f.log}
                    </Link>
                    <Link href={contactHref(r, 'message')} className={btn}>
                      <ChatCircleText size={12} weight="bold" />
                      {f.message}
                    </Link>
```

4. In `run`, inside `if (r.ok) {`, add as its first line (a finished follow-up shows on the timeline):

```ts
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
```

- [ ] **Step 7: Check and commit**

```bash
npm run typecheck
npx eslint src/components/clienteling "src/app/(staff)/customers/[id]/page.tsx"
npx vitest run src/lib/clienteling
```

Expected: clean. Do NOT open a browser and press Save or Send: local dev writes to the live shop, and Send would reach a real customer. The screens are looked at, read-only, in Task 11.

```bash
git add src/components/clienteling/CustomerContactCard.tsx src/components/clienteling/LogTouchForm.tsx src/components/clienteling/SendMessageForm.tsx src/components/clienteling/CustomerCrmTab.tsx src/components/clienteling/CustomerCrmPanel.tsx src/components/clienteling/FollowupList.tsx "src/app/(staff)/customers/[id]/page.tsx"
git commit -m "Sales CRM phase 3: the Contact card (log a call or visit, send a text or email); Log / Message on a follow-up

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 9: The Timeline card

**Files:**
- Create: `src/components/clienteling/CustomerTimelineCard.tsx`
- Modify: `src/components/clienteling/CustomerCrmTab.tsx`, `src/components/clienteling/CustomerCrmPanel.tsx`

- [ ] **Step 1: `src/components/clienteling/CustomerTimelineCard.tsx`**

The customer page keeps every tab in the page and hides the ones not picked, so this card would load with EVERY customer page if it loaded on mount. It loads when it is first seen instead (an `IntersectionObserver` never fires for a hidden element), and starts over when a form on the tab says something changed.

```tsx
'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { ClockCounterClockwise } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { OUTCOME_CUSTOMER_DELETED } from '@/lib/clienteling/followups'
import { TIMELINE_CHANGED, type TimelineCursor, type TimelineSource } from '@/lib/clienteling/timeline'
import type { TimelineRow } from '@/lib/clienteling/timeline-server'
import { loadTimelineAction, removeTouchAction } from '@/app/(staff)/clienteling/contact-actions'

const btn = 'rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-background disabled:opacity-50'

/** Everything that happened with the customer, newest first, 30 at a time. */
export function CustomerTimelineCard({ customerId }: { customerId: string }) {
  const { t } = useI18n()
  const c = t.clienteling
  const tl = c.timeline
  const errors = c.errors as Record<string, string>
  const timeZone = useShopTimeZone()
  const root = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  const [rows, setRows] = useState<TimelineRow[] | null>(null)
  const [next, setNext] = useState<TimelineCursor | null>(null)
  const [failed, setFailed] = useState<TimelineSource[]>([])
  const [error, setError] = useState<string | null>(null)
  /** The row whose "Remove it / Keep it" is showing. */
  const [removing, setRemoving] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const load = useCallback(
    (cursor: TimelineCursor | null) =>
      start(async () => {
        const r = await loadTimelineAction({ customerId, cursor })
        if (!r.ok) {
          setError(r.error === 'off' ? errors.off : tl.loadFailed)
          return
        }
        setError(null)
        setRows((old) => (cursor === null || old === null ? r.page.rows : [...old, ...r.page.rows]))
        setNext(r.page.next)
        setFailed((old) => (cursor === null ? r.page.failed : [...new Set([...old, ...r.page.failed])]))
      }),
    [customerId, errors.off, tl.loadFailed],
  )

  // Hidden until its tab is picked: load when it is first SEEN.
  useEffect(() => {
    const el = root.current
    if (!el || seen) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])

  useEffect(() => {
    if (!seen) return
    load(null)
    // A form on the tab saved something the timeline shows: start over.
    const again = () => load(null)
    window.addEventListener(TIMELINE_CHANGED, again)
    return () => window.removeEventListener(TIMELINE_CHANGED, again)
  }, [seen, load])

  const remove = (row: TimelineRow) =>
    start(async () => {
      const r = await removeTouchAction({ touchId: row.detail.touchId ?? '' })
      if (!r.ok) {
        setError(errors[r.error] ?? errors.failed)
        return
      }
      setError(null)
      setRemoving(null)
      setRows((old) => (old ? old.filter((x) => x.key !== row.key) : old))
    })

  const label = (e: TimelineRow) => (tl.events as Record<string, string>)[`${e.source}_${e.what}`] ?? e.what
  /** Short facts after the label, each in its own pill. */
  const tags = (e: TimelineRow): string[] => {
    const status = (tl.messageStatus as Record<string, string>)[e.detail.status ?? '']
    if (e.source === 'message') {
      return [
        (t.comms.kindLabels as Record<string, string>)[e.detail.kind ?? ''],
        (tl.channels as Record<string, string>)[e.detail.channel ?? ''],
        status,
      ].filter(Boolean)
    }
    // A sent text / email says how its delivery stands; a call or visit, how it went.
    if (e.source === 'touch') return [status ?? (c.contact.outcomes as Record<string, string>)[e.detail.outcome ?? '']].filter(Boolean)
    return []
  }
  const words = (e: TimelineRow): string | null => {
    if (e.source === 'followup') {
      const said = e.text === OUTCOME_CUSTOMER_DELETED ? c.followups.outcomeCustomerDeleted : e.text
      return [e.detail.title, said].filter(Boolean).join(' · ') || null
    }
    if (e.source === 'assignment') {
      const change = tl.assignment.replace('{from}', e.detail.from ?? tl.nobody).replace('{to}', e.detail.to ?? tl.nobody)
      return [change, e.text].filter(Boolean).join(' · ')
    }
    return e.text
  }

  return (
    <section ref={root} className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <ClockCounterClockwise size={16} weight="bold" />
        {tl.title}
      </h3>
      {error ? (
        <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
          {rows === null ? (
            <button type="button" className={btn} disabled={pending} onClick={() => load(null)}>
              {tl.retry}
            </button>
          ) : null}
        </p>
      ) : null}
      {failed.length > 0 ? (
        <p role="alert" className="mb-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
          {tl.sourceFailed.replace('{what}', failed.map((s) => tl.sources[s]).join(', '))}
        </p>
      ) : null}
      {rows === null ? (
        error ? null : <p className="text-sm text-muted">{tl.loading}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">{tl.empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((e) => {
            const said = words(e)
            return (
              <li key={e.key} className="py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                  <span className="font-mono text-xs text-text-secondary">{shortDateTime(e.at, timeZone)}</span>
                  <span className="font-semibold text-foreground">{label(e)}</span>
                  {e.href ? (
                    <Link href={e.href} className="font-mono text-blue hover:underline">
                      {e.ref ?? tl.open}
                    </Link>
                  ) : e.ref ? (
                    <span className="font-mono text-foreground">{e.ref}</span>
                  ) : null}
                  {e.amount !== null ? <span className="font-mono text-foreground">{formatMoney(e.amount)}</span> : null}
                  {tags(e).map((tag) => (
                    <span key={tag} className="rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">
                      {tag}
                    </span>
                  ))}
                  {e.byName ? <span className="text-xs text-text-secondary">{tl.by.replace('{name}', e.byName)}</span> : null}
                  {e.removable ? (
                    removing === e.key ? (
                      <>
                        <button type="button" className={btn} disabled={pending} onClick={() => remove(e)}>
                          {tl.removeConfirm}
                        </button>
                        <button type="button" className={btn} disabled={pending} onClick={() => setRemoving(null)}>
                          {tl.removeCancel}
                        </button>
                      </>
                    ) : (
                      <button type="button" className={btn} disabled={pending} onClick={() => setRemoving(e.key)}>
                        {tl.remove}
                      </button>
                    )
                  ) : null}
                </div>
                {said ? <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted">{said}</p> : null}
              </li>
            )
          })}
        </ul>
      )}
      {rows !== null && next ? (
        <button type="button" className={`${btn} mt-3`} disabled={pending} onClick={() => load(next)}>
          {pending ? tl.loading : tl.older}
        </button>
      ) : null}
    </section>
  )
}
```

If this project's eslint rules for hooks object to loading inside an effect, keep the behaviour (load on first sight, start over on `TIMELINE_CHANGED`) and follow how an existing client component here already loads through a server action from an effect — do not switch to loading with the customer page.

- [ ] **Step 2: Mount it**

In `src/components/clienteling/CustomerCrmTab.tsx`, add:

```ts
import { CustomerTimelineCard } from './CustomerTimelineCard'
```

and pass a new prop to the panel right before `notes={`:

```tsx
      timeline={<CustomerTimelineCard customerId={customerId} />}
```

In `src/components/clienteling/CustomerCrmPanel.tsx`, add the prop next to `notes` (destructured arguments AND the props type):

```ts
  /** The timeline card, rendered by the tab's server wrapper. */
  timeline: React.ReactNode
```

and in the JSX put `{timeline}` on its own line immediately BEFORE the line that is exactly `{notes}`.

- [ ] **Step 3: Check and commit**

```bash
npm run typecheck
npx eslint src/components/clienteling
```

Expected: clean.

```bash
git add src/components/clienteling/CustomerTimelineCard.tsx src/components/clienteling/CustomerCrmTab.tsx src/components/clienteling/CustomerCrmPanel.tsx
git commit -m "Sales CRM phase 3: the customer's timeline

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---
### Task 10: Settings → Sales CRM — the ready-made messages

**Files:**
- Create: `src/app/(staff)/settings/clienteling/actions.ts`, `page.tsx`, `content.tsx`
- Modify: `src/app/(staff)/settings/page.tsx`, `src/app/(staff)/settings/content.tsx`
- Modify: `src/lib/settings/hub-cards.ts`, `src/components/settings/settings-card-icons.ts`
- Modify: `src/app/(staff)/clienteling/team/content.tsx`

- [ ] **Step 1: `src/app/(staff)/settings/clienteling/actions.ts`**

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { clientelingScope, isUuid } from '@/lib/clienteling/followup-writes'
import { EXAMPLE_SNIPPETS, cleanSnippet, type SnippetError } from '@/lib/clienteling/messages'

/**
 * Settings → Sales CRM: the store's ready-made messages (patches/0245;
 * CLAUDE.md rule 68). Both 'clienteling.use' and 'clienteling.manage', and
 * the store's switch. Never hard-deleted: Remove is a soft delete.
 */

type SnippetActionError = 'off' | 'not_allowed' | 'not_found' | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: SnippetActionError | E }

async function manageScope() {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!s.canManage) return { ok: false as const, error: 'not_allowed' as const }
  return s
}

function refresh() {
  revalidatePath('/settings/clienteling')
  revalidatePath('/settings')
}

/** `id: null` adds one; an id changes that one. */
export async function saveSnippetAction(input: {
  id: string | null
  title: string
  body_en: string
  body_es: string
  is_active: boolean
}): Promise<Result<SnippetError>> {
  const s = await manageScope()
  if (!s.ok) return s
  const clean = cleanSnippet(input)
  if (!clean.ok) return clean
  const is_active = input.is_active === true

  if (input.id === null) {
    const { data, error } = await s.admin
      .from('clienteling_snippets')
      .insert({ tenant_id: s.tenantId, ...clean.value, is_active, created_by: s.userId, updated_by: s.userId })
      .select('id')
      .single()
    if (error || !data) {
      console.error('[clienteling] add ready-made message', error?.message)
      return { ok: false, error: 'failed' }
    }
    await logAudit({
      tenantId: s.tenantId,
      userId: s.userId,
      action: 'create',
      tableName: 'clienteling_snippets',
      recordId: data.id,
      changes: { ...clean.value, is_active },
    })
    refresh()
    return { ok: true }
  }

  if (!isUuid(input.id)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('clienteling_snippets')
    .update({ ...clean.value, is_active, updated_by: s.userId })
    .eq('id', input.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] change ready-made message', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'clienteling_snippets',
    recordId: input.id,
    changes: { ...clean.value, is_active },
  })
  refresh()
  return { ok: true }
}

export async function removeSnippetAction(input: { id: string }): Promise<Result> {
  const s = await manageScope()
  if (!s.ok) return s
  if (!isUuid(input.id)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('clienteling_snippets')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', input.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] remove ready-made message', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'clienteling_snippets',
    recordId: input.id,
  })
  refresh()
  return { ok: true }
}

/** The four examples, for a store that has NO ready-made message yet. A store that has any: nothing happens. */
export async function addExampleSnippetsAction(): Promise<Result> {
  const s = await manageScope()
  if (!s.ok) return s
  const { count, error: cErr } = await s.admin
    .from('clienteling_snippets')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
  if (cErr || count === null) return { ok: false, error: 'failed' }
  if (count > 0) return { ok: true }
  const { error } = await s.admin
    .from('clienteling_snippets')
    .insert(EXAMPLE_SNIPPETS.map((x) => ({ tenant_id: s.tenantId, ...x, created_by: s.userId, updated_by: s.userId })))
  if (error) {
    console.error('[clienteling] example ready-made messages', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'clienteling_snippets',
    recordId: s.tenantId,
    changes: { examples: EXAMPLE_SNIPPETS.map((x) => x.title) },
  })
  refresh()
  return { ok: true }
}
```

- [ ] **Step 2: `src/app/(staff)/settings/clienteling/page.tsx`**

```tsx
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { canOpenSettings } from '@/lib/permissions/catalog'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadSnippets } from '@/lib/clienteling/contact-server'
import ClientelingSettingsContent from './content'

/**
 * /settings/clienteling — Settings → Sales CRM: the store's ready-made
 * messages. Both Sales CRM permissions, like the Sales team page; the
 * automatic follow-ups join this page in phase 6.
 */
export default async function ClientelingSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !ctx.can('clienteling.manage')) redirect('/dashboard')
  if (!(await clientelingOn(ctx.tenantId))) redirect('/dashboard')

  const snippets = await loadSnippets(ctx.tenantId, { activeOnly: false })
  // Someone with the Sales CRM keys and no settings key came from the Sales team page.
  return <ClientelingSettingsContent snippets={snippets} backHref={canOpenSettings(ctx.can) ? '/settings' : '/clienteling/team'} />
}
```

- [ ] **Step 3: `src/app/(staff)/settings/clienteling/content.tsx`**

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ChatCircleText } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SNIPPET_TITLE_MAX, SNIPPET_VARIABLES, TEXT_MAX } from '@/lib/clienteling/messages'
import type { Snippet } from '@/lib/clienteling/contact-server'
import { addExampleSnippetsAction, removeSnippetAction, saveSnippetAction } from './actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

type Draft = { id: string | null; title: string; body_en: string; body_es: string; is_active: boolean }
const BLANK: Draft = { id: null, title: '', body_en: '', body_es: '', is_active: true }

export default function ClientelingSettingsContent({ snippets, backHref }: { snippets: Snippet[]; backHref: string }) {
  const { t } = useI18n()
  const c = t.clienteling
  const sn = c.snippets
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  /** The message being added or changed; null = the list alone. */
  const [draft, setDraft] = useState<Draft | null>(null)
  /** The row whose Remove is waiting to be confirmed. */
  const [removing, setRemoving] = useState<string | null>(null)

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await work()
      if (r.ok) {
        setError(null)
        setDraft(null)
        setRemoving(null)
        router.refresh()
      } else {
        setError(errors[r.error] ?? errors.failed)
      }
    })
  const variables = SNIPPET_VARIABLES.map((v) => `{{${v}}}`).join(', ')

  return (
    <div className="space-y-6">
      <div>
        <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {sn.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{sn.title}</h1>
        <p className="text-sm text-muted">{sn.subtitle}</p>
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <ChatCircleText size={16} weight="bold" />
          {sn.heading}
        </h2>

        {snippets.length === 0 ? (
          <p className="text-sm text-muted">{sn.empty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {snippets.map((s) => (
              <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {s.title}
                    {s.is_active ? null : (
                      <span className="ml-2 rounded-full bg-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{sn.inactive}</span>
                    )}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-text-secondary">{s.body_en}</p>
                  {s.body_es ? <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{s.body_es}</p> : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {removing === s.id ? (
                    <>
                      <button type="button" className={secondary} disabled={pending} onClick={() => run(() => removeSnippetAction({ id: s.id }))}>
                        {sn.removeConfirm}
                      </button>
                      <button type="button" className={secondary} disabled={pending} onClick={() => setRemoving(null)}>
                        {sn.cancel}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={secondary}
                        disabled={pending}
                        onClick={() => setDraft({ id: s.id, title: s.title, body_en: s.body_en, body_es: s.body_es ?? '', is_active: s.is_active })}
                      >
                        {sn.edit}
                      </button>
                      <button type="button" className={secondary} disabled={pending} onClick={() => setRemoving(s.id)}>
                        {sn.remove}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {draft === null ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={pending} onClick={() => setDraft(BLANK)}>
              {sn.add}
            </button>
            {snippets.length === 0 ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => run(() => addExampleSnippetsAction())}>
                {sn.addExamples}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-4 space-y-3 rounded-xl border border-border bg-background p-4">
            <label className={label}>
              {sn.name}
              <input
                className={`${input} mt-1`}
                value={draft.title}
                maxLength={SNIPPET_TITLE_MAX}
                placeholder={sn.namePlaceholder}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label className={label}>
              {sn.bodyEn}
              <textarea className={`${input} mt-1`} rows={4} maxLength={TEXT_MAX} value={draft.body_en} onChange={(e) => setDraft({ ...draft, body_en: e.target.value })} />
            </label>
            <label className={label}>
              {sn.bodyEs}
              <textarea className={`${input} mt-1`} rows={4} maxLength={TEXT_MAX} value={draft.body_es} onChange={(e) => setDraft({ ...draft, body_es: e.target.value })} />
              <span className="mt-0.5 block font-normal text-muted">{sn.bodyEsHelp}</span>
            </label>
            <p className="text-xs text-text-secondary">{sn.variables.replace('{list}', variables)}</p>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" className="h-4 w-4" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} />
              {sn.active}
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={pending} onClick={() => run(() => saveSnippetAction(draft))}>
                {pending ? sn.saving : sn.save}
              </button>
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => {
                  setDraft(null)
                  setError(null)
                }}
              >
                {sn.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
```

- [ ] **Step 4: The card on the Settings page**

`src/lib/settings/hub-cards.ts`:

```ts
export type SettingsCardModule = 'pawn' | 'repair' | 'retail' | 'clienteling'
```

and in `SETTINGS_CARDS`, right after the `/settings/consignment` line:

```ts
  { key: '/settings/clienteling', title: (t) => t.clienteling.snippets.title, module: 'clienteling' },
```

`src/components/settings/settings-card-icons.ts`: add `Handshake` to the `@phosphor-icons/react` import (keep the list alphabetical) and add to `SETTINGS_CARD_ICON`, after the `/settings/consignment` line:

```ts
  '/settings/clienteling': Handshake,
```

`src/app/(staff)/settings/page.tsx`:

1. Add `has_clienteling` to the `tenants` select list (next to `has_retail`).
2. Count the store's ready-made messages. After the `Promise.all` that loads the page's data (and after `tenant` is known), add:

```ts
  // Settings → Sales CRM card: how many ready-made messages the store offers.
  let clientelingSnippets = 0
  if (tenant.has_clienteling) {
    const { count } = await admin
      .from('clienteling_snippets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenant.id)
      .is('deleted_at', null)
      .eq('is_active', true)
    clientelingSnippets = count ?? 0
  }
```

3. In the `view` object: `modules` gains `clienteling: tenant.has_clienteling,` and the object gains `clientelingSnippets,`.

`src/app/(staff)/settings/content.tsx`:

1. In `SettingsHubView`: `modules: { pawn: boolean; repair: boolean; retail: boolean; clienteling: boolean }` and a new member `clientelingSnippets: number`.
2. Right AFTER the consignment card's block (the `{isOwner && ( <Card href="/settings/consignment" … /> )}` expression) and before the modules box, add:

```tsx
        {view.modules.clienteling && can('clienteling.use') && can('clienteling.manage') ? (
          <Card
            href="/settings/clienteling"
            card="/settings/clienteling"
            title={t.clienteling.snippets.title}
            description={t.clienteling.snippets.hubDescription}
            status={view.clientelingSnippets > 0 ? 'configured' : 'needs_setup'}
            statusDetail={t.clienteling.snippets.hubDetail.replace('{n}', String(view.clientelingSnippets))}
          />
        ) : null}
```

The card's place in the page must match its place in `SETTINGS_CARDS` (after consignment, before `#modules`): `hub-cards.test.ts` compares the two orders.

If anything else builds a `SettingsHubView` or a `modules` object of that shape (the type checker will say), give it `clienteling` / `clientelingSnippets` the same way.

- [ ] **Step 5: A way in from the Sales team page**

A manager with the Sales CRM keys but no settings key cannot open the Settings page. In `src/app/(staff)/clienteling/team/content.tsx`, read the header (the `<h1>` with the page title and the subtitle under it) and add, right under the subtitle:

```tsx
        <p className="mt-1 text-sm">
          <Link href="/settings/clienteling" className="text-blue hover:underline">
            {m.readyMade}
          </Link>
        </p>
```

Use the name that file already gives `t.clienteling.team` (`m` in the `<h1>` line), and import `Link` from `next/link` if the file does not already.

- [ ] **Step 6: Check and commit**

```bash
npm run typecheck
npx eslint "src/app/(staff)/settings" src/lib/settings src/components/settings "src/app/(staff)/clienteling"
npx vitest run src/lib/settings src/lib/clienteling
```

Expected: clean; `hub-cards.test.ts` passes (the page's cards and `SETTINGS_CARDS` agree).

```bash
git add "src/app/(staff)/settings/clienteling" "src/app/(staff)/settings/page.tsx" "src/app/(staff)/settings/content.tsx" src/lib/settings/hub-cards.ts src/components/settings/settings-card-icons.ts "src/app/(staff)/clienteling/team/content.tsx"
git commit -m "Sales CRM phase 3: Settings > Sales CRM (ready-made messages) and its card

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 11: The guide, What's new, the rule, the browser checks

**Files:**
- Modify: `docs/user-guides/sales-crm.md` (and any other guide that says something phase 3 made untrue), `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt`
- Regenerate: `src/lib/assistant/kb.generated.ts`, `src/lib/assistant/routes.generated.ts`

- [ ] **Step 1: The guide**

Read `docs/user-guides/README.md` (a test enforces its rules: every **bold** phrase must be an English string of `en.ts`, every `backticked` text a real page), then update `docs/user-guides/sales-crm.md`. Write each section by READING THE REAL SCREEN FIRST (`CustomerContactCard.tsx`, `LogTouchForm.tsx`, `SendMessageForm.tsx`, `CustomerTimelineCard.tsx`, `src/app/(staff)/settings/clienteling/content.tsx`, and the `clienteling.contact`, `timeline`, `snippets` blocks of `src/lib/i18n/en.ts`):

1. The header: `summary` gains the timeline, logging a call or visit, sending a text or email, ready-made messages. `keywords` gain, in English AND Spanish: timeline, history, log a call, visit, send a text, send an email, message, ready-made message, template, opted in to marketing, unsubscribe, historial, anotar una llamada, visita, enviar un texto, enviar un correo, mensaje, mensaje listo, plantilla, promociones. `pages` gains `/settings/clienteling`.
2. New sections:
   - **Log a call or visit** — on the customer's Sales CRM tab, the Contact card: what it was, how it went, notes, and marking one of the customer's follow-ups done in the same step.
   - **Send a text or an email** — choose Text or Email; why one can be greyed out (each reason on the screen, and where to fix it: the yes to marketing on the Preferences tab, the yes to texts under Text messages, a phone or an email on file, "Do not contact for sales"); picking a ready-made message; what the program adds at the end (the store's phone and how to stop texts; the line that stops emails); that a reply to a text is not read; that the message goes in the words typed — check the customer's language shown on the form.
   - **From a follow-up** — Log and Message on a follow-up row (My day and the customer's tab) open the customer's tab with the form ready and that follow-up picked.
   - **The timeline** — what shows on it (sales, returns, layaways, repairs, custom quotes, pawn tickets where the store has pawn, appraisals, messages, calls and visits, finished follow-ups, salesperson changes, notes), newest first, Show older, the link on each line, and that a logged call or visit can be removed by who logged it or a manager while a sent message cannot.
   - **Ready-made messages (managers)** — Settings → Sales CRM (`/settings/clienteling`), also reachable from the Sales team page: add, edit, remove, the four examples, the four `{{…}}` words and what each becomes, English required and Spanish optional, "Offer it to salespeople".
3. "Rules to know" and "Common questions" gain: no sales message without the customer's yes to marketing; no text without their yes to texts; the customer's unsubscribe link turns the marketing yes off; "Why is Text greyed out?"; "Why did my message not send?"; "Can I see who texted the customer?" (the timeline line says who); "Can I undo a message?" (no).
4. REMOVE what phase 3 made untrue: grep every guide for "Text" / "Email" follow-up wording that says nothing is sent, and for "phase" / "later" promises about messaging. The follow-up's own Text / Email choice is still only a label (it says HOW you plan to follow up) — say that, and that the Message button is what sends.

Check it until it passes — fix the GUIDE, never the screen's text:

```bash
GUIDE=sales-crm npx vitest run src/lib/assistant/guides.test.ts
npm run kb
git status --short src/lib/assistant
```

Expected: the guide test passes; `kb.generated.ts` AND `routes.generated.ts` changed (one new page).

- [ ] **Step 2: What's new**

In `src/lib/help/whats-new.ts`, add as the FIRST entry of `WHATS_NEW` (use the day it ships in `id` and `date`):

```ts
  {
    id: '2026-12-16-sales-crm-timeline-messages',
    date: '2026-12-16',
    en: {
      title: 'Sales CRM: timeline, calls and visits, texts and emails',
      body: 'For stores with the Sales CRM: a customer\'s Sales CRM tab now has a Timeline of everything that happened with them (sales, layaways, repairs, messages, calls, notes), and a Contact card. Log a call or visit there, or send a text or email you write yourself. A message goes only to a customer who opted in to marketing, and a text only to one who said yes to texts; the form tells you why when it cannot send. Each can mark a follow-up done in the same step, and follow-ups now have Log and Message buttons. Managers can write ready-made messages under Settings, Sales CRM.',
    },
    es: {
      title: 'CRM de ventas: historial, llamadas y visitas, textos y correos',
      body: 'Para las tiendas con el CRM de ventas: la pestaña CRM de ventas de un cliente ahora tiene un Historial con todo lo que ha pasado con el cliente (ventas, apartados, reparaciones, mensajes, llamadas, notas) y una tarjeta de Contacto. Ahí puede anotar una llamada o una visita, o enviar un texto o un correo escrito por usted. Un mensaje solo sale a un cliente que aceptó recibir promociones, y un texto solo a quien dijo que sí a los textos; el formulario le dice por qué cuando no puede enviar. Cada uno puede marcar un seguimiento como hecho en el mismo paso, y los seguimientos ahora tienen los botones Anotar y Mensaje. Los gerentes pueden escribir mensajes listos en Configuración, CRM de ventas.',
    },
  },
```

Match the Spanish words to the ones Task 3 ended up using in `es.ts` (layaway, the marketing checkbox, Settings).

- [ ] **Step 3: Rule 68**

In `CLAUDE.md`, at the END of rule 68's bullet list (before the `---` line that follows the rule), add:

```markdown
    - **Contacts** (patches/0244-0245): `customer_touches` — a call or visit
      a person LOGGED, a text or email a person SENT (`message_log_id`).
      Append-only (guard trigger); a logged call / visit is removed once, by
      who logged it or with `clienteling.manage`; a sent message never. RLS
      on, NO policy. Kinds and outcomes are `src/lib/clienteling/touches.ts`
      AND CHECKs in 0245 — change both. A merge moves touches to the kept
      customer.
    - **A Sales CRM message is a marketing message** (Eddy's open question on
      consent, taken the careful way 2026-12-15): `messageBlock()`
      (`src/lib/clienteling/messages.ts`, tested) refuses "Do not contact for
      sales", contact preference none, no `marketing_opt_in`, and for a text
      no `text_consent = 'yes'` / no phone, for an email no email. It goes
      ONLY through `dispatchMessage` (rule 39) as kind `clienteling_message`
      with `typed: { subject, body }` — the one kind sent as written, with no
      template; `typed` is refused for every other kind. The action adds the
      endings (`withTextEnding`: "Call us: <store phone>"; `withEmailEnding`:
      the store's unsubscribe link — an email never goes without it). The
      person picks Text or Email; nothing switches channel for them.
      `sendClientMessageAction` checks `messageBlock` and the follow-up
      BEFORE it sends; a send the service refused still writes a touch
      (`failed`).
    - **Marking a follow-up done from a contact** uses the same code as the
      Done button: `clientelingScope`, `actableFollowup`, `closeOpenFollowup`
      in `src/lib/clienteling/followup-writes.ts` — never a second way to
      close a follow-up.
    - **The timeline copies nothing.** `loadCustomerTimeline`
      (`timeline-server.ts`) asks each source for its newest
      `partLimit(cursor)` rows at or before the cursor — ONE query per kind
      of event, `.lte()` before `.order()` — and the pure `mergeTimeline()`
      (`timeline.ts`, tested) orders and cuts; the cursor is a moment plus
      the keys already shown AT that moment. Staff-readable tables are read
      with the person's own client, the CRM's tables and `record_notes` with
      the service role. A failed query is a failed SOURCE the card names. A
      new source: add it to `TIMELINE_SOURCES`, its words to
      `clienteling.timeline.sources` / `events` (EN + ES), its queries to the
      loader. The card loads when it is first SEEN (the tab is always in the
      page) and starts over on the `TIMELINE_CHANGED` window event — a form
      that saves something the timeline shows fires it.
    - **Ready-made messages**: `clienteling_snippets` (never hard-deleted;
      RLS on, NO policy), edited at `/settings/clienteling` (both CRM keys;
      card `'/settings/clienteling'` in `SETTINGS_CARDS`). Variables
      `SNIPPET_VARIABLES` are filled when the tab loads
      (`loadContactFacts`); a saved one with an unknown `{{…}}` and a typed
      message with any `{{…}}` left are refused. Not copied by
      `tenant_copy_setup` yet (phase 6, with the rules).
```

Also in rule 68, the last bullet of phase 2 says a follow-up's `action` 'text' / 'email' is ONLY a label "until phase 3" and that nothing is sent from a follow-up. Replace that bullet with:

```markdown
    - A follow-up's `action` 'text' / 'email' is still only a label (HOW the
      person plans to follow up). What sends is the Message button, which
      opens the customer's Contact card (`?tab=crm&do=message&followup=<id>`).
```

- [ ] **Step 4: Browser checks (read-only)**

In `scripts/smoke-browser.mjs`:

1. Inside the check named `'customer sales crm tab'`, the list of section titles becomes:

```js
    for (const title of ['Salesperson', 'Contact', 'Follow-ups', 'Important dates', 'What they like', 'Timeline']) {
```

and before its `page.screenshot` line add (opening a form and pressing Cancel writes nothing; the Send button is never pressed):

```js
    // Sales CRM phase 3 (patches/0245). Read-only: the log form is opened and
    // cancelled; the message form is NOT opened here and Send is never pressed.
    for (const name of ['Log a call or visit', 'Send text or email']) {
      if (!(await page.getByRole('button', { name: T(name) }).count())) fail(`no button: ${name}`)
    }
    await page.getByRole('button', { name: T('Log a call or visit') }).click()
    await page.getByText(T('How it went')).first().waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: TX('Cancel') }).first().click()
    // The timeline loads once the tab is seen: wait for a line or for "Nothing yet."
    await page.getByRole('heading', { name: T('Timeline') }).scrollIntoViewIfNeeded()
    await page.waitForFunction(() => !document.body.innerText.includes('Loading…'), null, { timeout: 20000 })
    const tabText = await page.locator('body').innerText()
    if (tabText.includes('The timeline could not be loaded.')) fail('the timeline did not load')
    const gaps = tabText.match(/Could not load: [^\n]+/)
    if (gaps) console.log('   timeline gaps:', gaps[0])
```

Read how that check and its neighbours use `T`, `TX` and `fail` first, and follow them (if the run's screens are in Spanish, `T('Loading…')` is the text to wait out, not the English literal — write the wait the way the file translates).

2. Next to `['sales crm team', '/clienteling/team'],` add:

```js
  // Sales CRM phase 3: Settings > Sales CRM (ready-made messages). Read-only.
  ['sales crm settings', '/settings/clienteling'],
```

Then run them against the live shop, reading only (start the dev server in the background, wait for it, run, then stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=sales crm"
node scripts/smoke-browser.mjs "--only=settings"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: `customer sales crm tab`, `sales crm my day`, `sales crm team`, `sales crm settings` and the Settings page are `clean` (no console error, no hydration mismatch). Look at the screenshots: the Contact card, the timeline with real lines (a customer with history) and no "Could not load" line. A "timeline gaps" line in the output is a defect: find which query failed (the server log names the source) and fix it. Do NOT press Save, Send, Remove or "Start with four examples".

- [ ] **Step 5: Verify everything and commit**

```bash
npm run typecheck
npx eslint src/lib/assistant src/lib/help scripts/smoke-browser.mjs
npx vitest run
git add docs/user-guides src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md scripts/smoke-browser.mjs
git status --short
git commit -m "Sales CRM phase 3: guide, What's new, rule 68, browser checks

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
git push origin HEAD HEAD:main
```

Before the commit, `git status --short` must show nothing staged outside this task's files (`git add docs/user-guides` stages only guides you changed; the other session's `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` must stay untracked).

- [ ] **Step 6: Progress.txt and the report**

Add a numbered item to Progress.txt's SESSION HISTORY LOG (`SALES CRM PHASE 3 (patches/0244-0245 APPLIED)`): the migrations and both dry-run lines, the files of the File map, what was and was not seen in a browser, the guide. Update the RESUME block and PENDING > IMMEDIATE ("Eddy tries the timeline, Log a call or visit, Send text or email, ready-made messages; next plan = phase 4"). Commit it by path and push.

The report to Eddy says, in plain words: what shipped; that no new permission was added — `clienteling.use` (managers and clerks) covers the timeline, logging and sending, `clienteling.manage` (managers) covers removing someone else's logged call or visit and the ready-made messages; **the consent rule that was chosen** (a sales message needs the customer's yes to marketing; a text also their yes to texts; an email carries the unsubscribe link) and that it is one function to change; that texts go out from the number the store texts from today; the guide that changed (`docs/user-guides/sales-crm.md`); that the assistant still has no lookup for the Sales CRM; what was checked and that NO Send, Save or Remove was pressed; and that the next plan is phase 4 (opportunities and the pipeline).

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

Use your own customer record (or a test customer with YOUR phone and email) for every step that sends.

1. A customer → **Sales CRM** tab: the **Timeline** fills in by itself, newest first, with their sales, layaways, repairs, pawn tickets and messages; each number opens its record; **Show older** brings more.
2. **Log a call or visit** → Call, "Left a voicemail", a note → **Save**: it is on the timeline with your name. **Remove** it (you logged it): it leaves. A clerk cannot remove one you logged; a manager can.
3. **Send text or email** on a customer who has NOT opted in to marketing: both choices are greyed out and say why. Tick **Opted in to marketing** on the Preferences tab: Email opens up; Text still says the customer has not said yes to texts until that yes is recorded.
4. With both yeses on your own record: send yourself a **Text**. It arrives with "Call us: <store phone>" and the STOP line at the end. Send yourself an **Email**: it arrives with the line to stop these emails; press that link, then try another email — it is refused (the marketing yes is off again).
5. Settings → **Sales CRM** → **Start with four examples**; edit one; add one with a misspelled `{{frist_name}}`: it is refused. Back on a customer, **Send text or email** → pick a ready-made message: the name, the store and your name are already in the words.
6. Add a follow-up "Text about the chain" with **Text**; on **My day** press **Message** on it: the customer's tab opens with the form on Text and that follow-up picked. Send: the follow-up is done, and the timeline shows the text and the finished follow-up.
7. On **My day**, **Log** on a follow-up → Visit, "They came in" → Save: the follow-up is done with your notes as what happened.
8. A customer marked **Do not contact for sales**: both Text and Email are refused with that reason.
9. As a clerk: Settings shows no **Sales CRM** card, and `/settings/clienteling` sends you to the dashboard.

## Self-review (done while writing)

- **Spec coverage, phase 3:** the timeline with every source that exists today — sales and returns, layaways, repair tickets, custom quotes, pawn tickets, appraisals, the program's messages, touches, finished follow-ups, salesperson changes, notes (Tasks 2, 6, 7, 9); 30 at a time with Show older (2, 9); a failed source is named, never silent (2, 6, 9) · Log a call or visit — `logTouchAction` (2, 7, 8) · Send text or email through `dispatchMessage` with kind `clienteling_message` and a typed body, consent and the STOP footer unchanged, "not sent, and why" back to the person (2, 4, 7, 8) · the touch says who sent it and can close the follow-up in the same step (5, 7) · ready-made messages in EN + ES with variables, offered in the customer's language (1, 2, 6, 10) · the message tells the customer how to reach the store (2: `withTextEnding`) · `customer_touches` append-only, removed once (1) · merge (1) · guide, What's new, rule (11).
- **Changed from the spec, on purpose (all listed under "Decisions"):** the marketing yes is required (open question 1); no silent switch from text to email; `assignment` is read from `customer_salesperson_events`, not copied into touches; `occurred_at` and `position` left out; `{{shop_phone}}` added to the variables; `tenant_copy_setup` waits for phase 6; the Settings page arrives now with only the ready-made messages.
- **Left for later, on purpose:** opportunities, wishes and `stage_change` on the timeline (phases 4, 5); the automatic follow-up rules on the Settings page (phase 6); two-way texting (after this build).
- **Names used across tasks:** `TimelineEvent`, `TimelineCursor`, `TimelinePart`, `TimelineSource`, `TIMELINE_CHANGED`, `mergeTimeline`, `partLimit`, `eventKey`, `tsSortKey` (Task 2) are what Tasks 6, 7, 8, 9 import. `TimelineRow`, `TimelinePage` (Task 6) are what Tasks 7 and 9 use. `MessageParty`, `ContactFacts`, `Snippet`, `loadMessageParty`, `loadContactFacts`, `loadSnippets` (Task 6) — Tasks 7, 8, 10. `clientelingScope`, `actableFollowup`, `closeOpenFollowup`, `isUuid`, `ClientelingScope` (Task 5) — Tasks 7, 10. `logTouchAction({ customerId, kind, outcome, body, followupId, expectedAssignedTo })`, `sendClientMessageAction({ customerId, channel, subject, body, followupId, expectedAssignedTo })`, `removeTouchAction({ touchId })`, `loadTimelineAction({ customerId, cursor })` (Task 7) — called with those exact shapes in Tasks 8 and 9. `saveSnippetAction({ id, title, body_en, body_es, is_active })`, `removeSnippetAction({ id })`, `addExampleSnippetsAction()` (Task 10). `ContactFollowup`, `ContactStart` (Task 8, `CustomerContactCard.tsx`). `t.clienteling.contact.*`, `timeline.*`, `snippets.*`, `followups.log | message`, `team.readyMade`, the new `errors.*` — defined in Task 3. `dispatchMessage`'s `typed: { subject, body }` — Task 4, used in Task 7.
- **Order matters:** Task 1 before everything (types); Task 2 before 6-10; Task 3 before 8-10; Task 4 and Task 5 before 7; Task 6 before 7-10; Task 7 before 8-9. Tasks 2, 3, 4 and 5 touch different files and can be built side by side.
