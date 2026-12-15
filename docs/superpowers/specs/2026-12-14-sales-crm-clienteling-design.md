# Sales CRM (clienteling) — design spec

Date: 2026-12-14. Status: DRAFT for Eddy's approval. Nothing here is built.
Written from a read of the code on 2026-12-14 (branch feature/sol-pawn-brief,
head 1cbd62e) and of JewelLink's public pages (jewellink.com: home, /crm/,
/features/, /ring-builder/, /integrations/; its /demo/ and guided tour were
not read).

## What Eddy asked for (2026-12-14)

"A CRM for the salesperson like the one in jewellink.com, with the bridal
builder."

That is three projects. Eddy chose the order (answer "A"):

1. **Sales CRM (clienteling)** — THIS SPEC.
2. **Bridal builder** — on the store's website and at the counter; a saved
   design becomes a lead in project 1's pipeline. Own spec, after this one.
3. **Salesperson on the sale, goals and performance.** Own spec. Independent.

On screen the feature is called **Sales CRM**. In code it is `clienteling`,
because `crm_*`, `src/lib/crm` and `/admin/crm` already belong to the platform
CRM (rule 49: Sol Pawn selling itself, superadmin only). The two never share a
table.

## Decisions

Eddy's, 2026-12-14:

| # | Decision |
|---|---|
| D1 | Follow-ups come from people AND from the program (a birthday coming, a thank-you after a sale, …). The program only creates the follow-up; a person makes the contact. |
| D2 | A customer with no salesperson gets the person who rings their next sale, layaway or custom quote. Anyone can take or hand over a customer; a manager can reassign. |
| D3 | Texting is send-only in this build. Two-way texting with an inbox is the next piece, once the store has its own texting number (Eddy's Jewelers still sends from Luna Azul's — CLAUDE.md rule 17's open exception). |
| D4 | The design as presented (screens, the seven automatic follow-ups, the store switch, two permissions). |

Assumed (change any of them before the build):

| # | Assumption |
|---|---|
| A1 | A salesperson never limits who SEES a customer. Everyone at the store sees and serves every customer, as today. Assignment only decides whose list a follow-up lands on. |
| A2 | Opportunity stages are the same for every store: New, Contacted, Appointment set, Quote given, Won, Lost. |
| A3 | An appointment is a follow-up with a time. No calendar sync. |
| A4 | A store switch, off by default. Two permissions: use, manage. |
| A5 | Pawn tickets show on the customer's timeline where the store has pawn (staff already see them on the customer's Pawns tab). |
| A6 | My day shows MY follow-ups and the unassigned list. Other people's follow-ups show on the customer's page and on the manager's Team page. |

## What already exists (do not rebuild)

| Piece | Where | State |
|---|---|---|
| Customer record | `customers` (date_of_birth, tags, notes, language, comm_preference, marketing_opt_in, text_consent) | Built. No salesperson, no anniversary, no ring size. |
| Customer page | `src/app/(staff)/customers/[id]/` — tabs Personal, Identification, Preferences, Documents, + Pawns / Repairs / Sales / Layaways by module | Built. A new tab goes here. |
| Staff notes on a record | `record_notes` (rule 58), `RecordNotes` → `RecordNotesPanel` | Built for layaway / loan / sale / repair. A customer is a new KIND, not a copy. |
| Sending a message | `dispatchMessage` + `chooseChannel` (`src/lib/comms/`), `message_log`, `message_templates` | Built. Template-driven; no free-typed body; no "who sent it". |
| Consent | `customers.text_consent`, `customer_text_consent_set()` (rule 39) | Built. The CRM sends nothing around it. |
| Custom quotes | `custom_quotes` (sent_at, accepted_at, declined_at), `/q/<token>`, PDF | Built. Feeds one automatic follow-up and the timeline. |
| "The same item" | `inventory_items.same_item_key` (rule 62) | Built. The wish list matches stock with it. |
| Supplier catalog | `supplier_catalog_items` (rule 60) | Built. A wish can point at one. |
| Automatic customer messages | `comm_automations`, birthday / dormant lifecycle messages | Built. Untouched by this spec (see "Not in this build"). |
| Cron logging | `withCronLog`, `CRON_JOBS` (rule 66) | Built. The new job joins it. |
| Module switches | `tenants.has_*`, Admin > Tenants > Modules, `moduleOffBlockers` | Built. |
| Permissions | `PERMISSIONS`, `requirePermission`, `ctx.can`, `useCan` (rule 56), `CATALOG_VERSION = 17` | Built. |
| Platform CRM patterns | `src/lib/crm/model.ts` (lists that are also CHECKs), activities append-only | Built. Reuse the PATTERN, never the tables. |

Not present anywhere: a wish list, a follow-up / task / appointment for store
staff, a store pipeline, a salesperson on a customer or on a sale, a way to
type a personal message to a customer, an inbound text.

## Core idea

**A thin layer over what the store already records.** The CRM adds only what
is new — who a customer belongs to, what they like, what was promised, what is
in play — and READS everything else where it already lives. The timeline is
assembled when the page opens; nothing is copied, and no trigger is added to
`sales`, `loans`, `layaways` or their children.

Rejected: an activity log filled by database triggers on every sale, payment
and ticket (faster to page, but new triggers on the money tables and a
back-fill of 12,000+ loans and years of sales), and reusing `crm_*` (platform
data with no tenant on it).

## Data model (patches/0241 onward; numbers are given at build time)

Every table below: `tenant_id` NOT NULL, `created_at`; RLS ON with NO policy,
read and written with the service role AFTER `requirePermission` (the pattern
of rules 37, 39, 58, 61). No existing RLS policy is touched (rule 1). All
writes go through the functions named here; a guard trigger refuses any other
writer where noted. Money is `numeric(18,4)` (rule 11). "Today" is always the
shop's day (`tenants.timezone`, rule 18).

### Store switch

- `tenants.has_clienteling BOOLEAN NOT NULL DEFAULT FALSE`
- `tenants.clienteling_enabled_at TIMESTAMPTZ NULL` — set the first time the
  switch goes on, never cleared. Automatic follow-ups never look at anything
  that happened before it (no flood from 20 years of imported sales).

### Who a customer belongs to

- `customers.salesperson_id UUID NULL` (auth user), `salesperson_assigned_at`.
- `customer_salesperson_events` — append-only history: `customer_id`,
  `from_user`, `to_user`, `how`, `by_user`, `reason`.
  `how` ∈ `auto_sale | auto_layaway | auto_quote | claimed | handed_over |
  manager | bulk | merge` (list in `src/lib/clienteling/model.ts` AND a CHECK).
- ONE writer: `customer_salesperson_set(p_tenant, p_customer, p_to, p_how,
  p_by, p_reason)`. It checks `p_to` is active staff of that store (or NULL),
  writes the event, sets the column, and moves the customer's OPEN follow-ups
  and OPEN opportunities owned by the old person to the new one. Guard trigger
  on the column, flag `app.clienteling_assign`.
- `customer_salesperson_bulk(p_tenant, p_from, p_to, p_by, p_reason)` — all of
  one person's customers at once (someone left). Same function underneath.

**Automatic assignment (D2)** is ONE helper, `autoAssignSalesperson()`
(`src/lib/clienteling/assign-server.ts`), called AFTER the write succeeds by
the three places a clerk rings something for a customer: the sale
(`pos/sales/new/sale-core.ts`), the layaway (`createLayawayInternal`) and the
custom quote. Its rule is the pure, tested `autoAssignVerdict()`:

- only when the store switch is on, the customer has NO salesperson, and the
  person signed in holds `clienteling.use`;
- never for an imported record (`legacy_ref`), never for a person locked to
  quick intake (rule 64);
- a failure is logged and NEVER fails the sale (the sale is already written).

No trigger on `sales`: the assignment is the app's, after the fact.

### What the customer likes

- `customer_preferences` — one row per customer (PK `customer_id`):
  `ring_size`, `partner_name`, `partner_ring_size`, `metals TEXT[]` (the app's
  metal words), `style_notes` (≤ 1,000), `budget_min`, `budget_max`,
  `no_followups BOOLEAN DEFAULT FALSE` ("do not contact for sales": no
  automatic follow-up is created and the Send dialog refuses), `updated_by`,
  `updated_at`. Written by `customer_preferences_save()`; audited.
- `customer_dates` — dates other than the birthday (which stays
  `customers.date_of_birth`): `customer_id`, `kind` ∈ `anniversary |
  partner_birthday | other`, `label` (≤ 60, required for `other`), `month`,
  `day`, `year NULL` (many customers give no year), `deleted_at`.
- `customer_wishlist_items`: `customer_id`, `kind` ∈ `inventory | catalog |
  note`, `inventory_item_id NULL`, `supplier_catalog_item_id NULL`,
  `item_key TEXT NULL` (the `same_item_key` of what was wished, frozen — the
  match to stock), `description` (frozen text; always filled so the wish
  survives the piece selling to someone else), `price_when_added`,
  `stock_when_added UUID[]` (the available pieces of that `item_key` on
  the day of the wish — so "came into stock" means a piece that was NOT there
  then), `occasion` (≤ 60), `added_by`, `removed_at`, `removed_by`,
  `fulfilled_sale_id NULL`. Never edited: removed once.

### What is promised and what is in play

- `customer_followups`:
  - `customer_id`, `opportunity_id NULL`
  - `action` ∈ `call | text | email | visit | appointment | other`
  - `title` (≤ 120), `note` (≤ 1,000)
  - `due_on DATE`, `due_time TIME NULL` (set = an appointment), `first_due_on`
    (kept when snoozed)
  - `assigned_to UUID NULL` (NULL = the unassigned list)
  - `rule_key TEXT NULL`, `occasion_key TEXT NULL` — set only on automatic
    ones; UNIQUE `(tenant_id, rule_key, occasion_key)` is what stops the same
    occasion creating two
  - `status` ∈ `open | done | dismissed`, `closed_at`, `closed_by`,
    `outcome` (≤ 300), `created_by NULL` (NULL = the program)
  - Core fields freeze once closed (trigger). Never deleted.
- `customer_opportunities`:
  - `customer_id`, `title` (≤ 120), `kind` ∈ `bridal | custom | timepiece |
    other`
  - `stage` ∈ `new | contacted | appointment | quoted | won | lost`
  - `estimated_value`, `expected_on DATE`, `owner_id UUID NULL`
  - `source` ∈ `walk_in | phone | website | referral | ring_builder | other`
  - `details JSONB NULL` — empty in this build; project 2 puts the saved ring
    design here
  - `custom_quote_id NULL`, `won_sale_id NULL`, `won_layaway_id NULL`,
    `lost_reason` (≤ 300, required for `lost`), `closed_at`
  - Stage / kind / source lists live in `model.ts` AND as CHECKs — change both.
- `customer_touches` — contacts a person made, and the program's own marks:
  `customer_id`, `opportunity_id NULL`, `followup_id NULL`, `kind` ∈ `call |
  visit | text | email | stage_change | assignment`, `outcome` (per kind:
  reached, voicemail, no_answer, came_in, …), `body` (≤ 2,000),
  `message_log_id NULL` (the message that was sent), `by_user`,
  `occurred_at`. Append-only, removed once (`deleted_at` / `deleted_by`) like
  `record_notes`.

**Notes are NOT a new table.** A staff note on a customer is `record_notes`
with a new kind `'customer'` (rule 58: a new record type adds a kind — the
CHECK, `RECORD_KINDS`, `recordInShop`, `recordPath`).

### Settings

- `clienteling_rules`: PK `(tenant_id, rule_key)`, `is_enabled`,
  `offset_days`, `min_amount NULL`. NO row = the rule's default from
  `FOLLOWUP_RULES` in code (on, default days), so a rule added later reaches
  every store without re-saving (the idea of `roleKeys`, rule 56).
- `clienteling_snippets` — the store's ready-made messages: `title`,
  `body_en`, `body_es`, `position`, `is_active`, `deleted_at`. Variables:
  `{{first_name}}`, `{{shop_name}}`, `{{salesperson}}`.

### A customer merged or deleted

- Merge (`customers.merged_into_id`): a trigger moves dates, wishes,
  follow-ups, opportunities and touches to the kept customer (as 0222 does for
  alerts). Preferences: the kept customer's, blanks filled from the other. The
  salesperson: the kept customer's, else the other's (`how = 'merge'`).
- Soft delete: the customer's open follow-ups are dismissed
  (`outcome = 'customer deleted'`). A restore does not reopen them.

### Housekeeping other rules require

- `tenant_copy_setup` (rule 51) copies `clienteling_rules` and
  `clienteling_snippets` (setup, no customer data): added to that function in
  the same migration.
- Data export (rule 57): every new table has `tenant_id`, so it is exported
  with no change; none holds a secret.
- `moduleOffBlockers`: the switch may always be turned off. Screens disappear,
  the job stops creating follow-ups, nothing is deleted.

## Screens

All staff screens are gated three ways: the store switch (rule 16's pattern),
the permission, and never for a person locked to quick intake (rule 64).
Every string in `en.ts` and `es.ts` (rule 6).

### My day — `/clienteling`

The salesperson's start of day. One query function, `loadMyDay(tenantId,
userId, today)`; the buckets come from the pure `myDayBuckets()`.

- **Overdue** and **Today**: my open follow-ups due on or before today.
  Appointments first, by time.
- **Coming up**: the next 7 days (collapsed).
- **Unassigned**: open follow-ups with no one, or whose person is no longer
  active staff — with **Take it**.
- **Needs a next step**: my open opportunities with no open follow-up.

Each row: the customer (opens their CRM tab), why (title + the occasion), and
**Call** (`tel:` link, then the Log call dialog), **Text**, **Email**,
**Done** (asks an outcome), **Snooze** (tomorrow / 3 days / next week / a
date).

The staff dashboard gets one small tile, "My follow-ups today: N", linking
here (only with the switch + permission).

### The customer's page — a new "Sales CRM" tab

- **Salesperson**: who, since when; **Make this my customer**, **Hand over**
  (pick a person), history link.
- **Follow-ups and opportunities** open for this customer (anyone's), with
  **Add follow-up**, **Add opportunity**.
- **About**: important dates (birthday shown from the customer record, edited
  on Personal as today; the others added here), preferences, "do not contact
  for sales".
- **Wish list**: add from inventory (the item search New sale uses), from the
  supplier catalog (where the store has it), or typed. Shows what is in stock
  now for each wish (by `item_key`) and the price then vs. now.
- **Timeline**: everything, newest first, 30 at a time, **Show older**.
- **Notes**: `RecordNotesPanel` with kind `customer`.
- Buttons: **Log a call or visit**, **Send text or email**.

### The timeline

`loadCustomerTimeline(tenantId, customerId, { before, limit })` in
`src/lib/clienteling/timeline-server.ts`. Each SOURCE returns its newest
`limit + 1` rows before the cursor; the pure `mergeTimeline()` orders them and
cuts the page. Sources:

| Source | Rows |
|---|---|
| `sales` (+ returns) | completed, returned, voided — Lightspeed history included |
| `layaways` | opened, paid off, cancelled |
| `repair_tickets` | dropped off, picked up (has_repair) |
| `custom_quotes` | sent, accepted, declined |
| `loans` | issued, redeemed, forfeited (has_pawn; A5) |
| `appraisals` | finalized |
| `message_log` | every message sent to the customer |
| `customer_touches` | calls, visits, messages by a person, stage changes, assignments |
| `customer_followups` | closed ones, with the outcome |
| `customer_opportunities` | opened, won, lost |
| `customer_wishlist_items` | added, removed, fulfilled |
| `record_notes` (kind customer) | notes |

Each row links to its record. Tables with staff RLS are read with the person's
own client; the no-policy ones with the service role after the check. Every
query filters `tenant_id` AND `customer_id` (rule 8). A source that fails to
load shows "Could not load sales" in the timeline — never a silent gap
(rule 53).

### Pipeline — `/clienteling/pipeline`

Columns New · Contacted · Appointment set · Quote given, with Won and Lost as
filters. A card: customer, title, kind, estimated value, expected date, owner,
next follow-up. Moving a card is a button menu on the card (and drag where it
works); every move writes a `stage_change` touch. **Won** asks for the sale,
layaway or quote it became (optional). **Lost** requires a reason. Filter:
mine / everyone (with `clienteling.manage`) / kind.

### Team — `/clienteling/team` (`clienteling.manage`)

- Per salesperson: customers, open follow-ups, overdue, open opportunities and
  their estimated value.
- The unassigned list.
- **Reassign**: one customer, or everyone of a person (bulk), with a reason.
- "People who left": staff no longer active who still have customers.

### Settings → Sales CRM — `/settings/clienteling` (`clienteling.manage`)

- The automatic follow-ups: on / off, days, and the minimum amount for the
  thank-you.
- The ready-made messages (EN + ES).
- A card on the Settings page: added to `SETTINGS_CARDS` (rule 52).

## Automatic follow-ups (D1)

A daily job, `/api/cron/clienteling-followups` (`withCronLog`, a `CRON_JOBS`
entry, a `vercel.json` line — rule 66). For every store with the switch on it
loads the facts for each enabled rule and passes them to the pure, tested
`planFollowups(rule, facts, today)`, which returns the rows to insert. The
insert is `ON CONFLICT (tenant_id, rule_key, occasion_key) DO NOTHING`.

| `rule_key` | Fires | Default | `occasion_key` |
|---|---|---|---|
| `birthday` | N days before `date_of_birth` (month / day) | 7 | `birthday:<customer>:<year>` |
| `date` | N days before a `customer_dates` row | 7 | `date:<date id>:<year>` |
| `sale_thanks` | N days after a completed sale ≥ the minimum | 3, $200 | `sale:<sale id>` |
| `quote_no_answer` | N days after `sent_at`, still `sent` | 3 | `quote:<quote id>` |
| `layaway_paid` | N days after `completed_at` | 1 | `layaway:<layaway id>` |
| `wishlist` | an available piece of the wish's `item_key` that is not in `stock_when_added`, or one priced below `price_when_added` | same day | `wish:<wish id>:in:<piece id>` / `wish:<wish id>:price:<cents>` |
| `opportunity_stalled` | an open opportunity with no open follow-up and no touch for N days | 7 | `opp:<opp id>:<date of last activity>` |

Rules of the engine:

- It looks back 14 days, so a missed night catches up — but never before
  `tenants.clienteling_enabled_at`.
- Assigned to the customer's salesperson when that person is active staff,
  else unassigned.
- Skipped: a deleted, merged or banned customer; `no_followups`; an imported
  sale (`legacy_ref`) for `sale_thanks`; a voided or fully returned sale.
- February 29 birthdays fire for February 28 in other years.
- It reads lists that pass 1,000 rows through `allRows` (rule 22).
- A failed read for one rule skips THAT rule for that store and the run
  reports it; it never plans from a half-read list.
- It creates follow-ups only. It sends nothing.

## Messages from the CRM (D3)

- **One action**, `sendClientMessageAction` (`clienteling.use`): the customer
  is in the store, `no_followups` is off, the body is typed (text ≤ 600;
  email: subject + body) — usually a ready-made message the person edited.
- It goes through `dispatchMessage` — the ONLY way Sol Pawn messages a
  customer (rule 39) — with a new message kind `clienteling_message`, a new
  `body` argument that replaces the template lookup for that kind only, and
  `automatic: false`. `chooseChannel`, the consent check, the STOP footer and
  `message_log` are unchanged: no text without a recorded yes, email instead
  when there is one, and a clear "not sent, and why" back to the salesperson
  so they call.
- It writes a `customer_touches` row (`message_log_id`, `by_user`) — that is
  how the timeline says who sent it — and can close the follow-up in the same
  step.
- The ready-made message is offered in the customer's language
  (`customers.language`).
- A call is the device's own (`tel:`); the person records the outcome in
  **Log a call or visit** (`logTouchAction`).
- The message text tells the customer how to reach the salesperson, because a
  reply to the store's texting number is not received (until two-way texting).

## Permissions, switch, menu

- `tenants.has_clienteling` — Admin > Tenants > Modules. Off by default.
- Two keys (rule 56), `since: 18`, `CATALOG_VERSION` → 18, labels in `en.ts`
  and `es.ts`:
  - `clienteling.use` — defaults: manager, pawn_clerk. `grant: 'any'`.
  - `clienteling.manage` — default: manager. Team page, reassigning someone
    else's customer, settings. `grant: 'any'`.
  - Owner / chain_admin have both, as always.
- Menu: a group **Sales CRM** with **My day**, **Pipeline**, **Team** — added
  to the Sidebar AND `MENU_LINKS` (rule 52; its test fails otherwise).
- Every server action: `requirePermission` first, then the customer / record
  checked to be in the active store, then the write.

## Rules the build must keep

| Rule | How |
|---|---|
| 1 | No RLS policy is created or changed. New tables: RLS on, no policy. |
| 2 | Nothing is hard-deleted: follow-ups close, wishes and touches are removed once, opportunities end Won or Lost. |
| 6 | Every screen string in EN + ES; ready-made messages in both. |
| 8, 10 | Every query filters the store; every action checks the permission first. |
| 39 | Every message through `dispatchMessage`; no text without the customer's yes. |
| 56 | Two permission keys; every action names its key in the report to Eddy. |
| 58 | Customer notes are `record_notes`, kind `customer`. |
| 64 | A person locked to quick intake reaches none of it. |
| 65, 67 | Each phase ships with a What's new entry and its guide (`docs/user-guides/sales-crm.md`), `npm run kb`. |
| 66 | The job is wrapped, listed and scheduled together. |

The assistant gets NO lookup for follow-ups in this build: rule 67 runs
lookups with the person's own sign-in, and these tables have no policy. The
guide answers "how do I…"; the report to Eddy says there is no lookup.

## Error handling

- Auto-assignment and automatic follow-ups never block the counter: a sale,
  layaway or quote is finished before either runs.
- A send that cannot go (no consent, no phone, no email, provider failure)
  returns the reason; the follow-up stays open.
- Two people taking the same unassigned follow-up: the second gets "already
  taken by …" (a conditional update), never a silent overwrite.
- A salesperson deactivated mid-day: their follow-ups show under Unassigned at
  once (worked out on read, nothing rewritten).

## Testing

Pure functions, with vitest, written before the screens:

- `autoAssignVerdict` — every refusal (switch off, has a salesperson, imported,
  no permission, quick-intake lock).
- `planFollowups` — each rule: the day it fires in the SHOP's timezone, the
  14-day catch-up, nothing before `clienteling_enabled_at`, Feb 29, the
  minimum amount, the skips, and that a second run plans nothing new.
- `mergeTimeline` — order across sources, the page cut, the cursor, a failed
  source.
- `myDayBuckets` — overdue / today / coming up, appointments by time, a
  deactivated person's rows under Unassigned.
- Stage moves (`canMoveStage`), wish matching (`wishMatch`), the snippet
  variables.

Database functions: a dry run per migration (a DO block that exercises the
function and ends in RAISE, so the transaction rolls back) —
`customer_salesperson_set`, the bulk reassign, the merge trigger, the closed
follow-up freeze.

Browser: read-only smoke checks of `/clienteling`, `/clienteling/pipeline`,
`/clienteling/team` and the customer tab. Anything that writes is tried by
Eddy at the store (local dev writes to the live shop).

## Build order

Each phase is shippable on its own, behind the switch, and ends with its
guide, What's new entry, tests and a report naming the permission.

| Phase | What ships |
|---|---|
| 1 | Switch, permissions, menu. Salesperson on the customer: take, hand over, history, automatic assignment. The customer tab with About (dates, preferences) and Notes. |
| 2 | Follow-ups by hand, My day, the dashboard tile, the Team page with reassign. |
| 3 | The timeline. Log a call or visit. Send text or email, ready-made messages. |
| 4 | Opportunities and the Pipeline. |
| 5 | The wish list. |
| 6 | Automatic follow-ups: the job and Settings → Sales CRM. |

## Not in this build

- Two-way texting and an inbox (next, D3).
- The bridal builder (project 2) and salesperson on the sale, goals,
  performance (project 3).
- Calendar sync, AI-written messages, phone-call transcripts, training.
- Folding the existing automatic birthday / "haven't seen you" messages into
  the CRM. They keep running as they are. A store that turns on the `birthday`
  follow-up AND the automatic birthday message gets both; Settings → Sales CRM
  says so next to the rule.
- Commissions (JewelLink's pages do not show any).

## Open questions for Eddy

1. **Sales texts and consent.** `text_consent = 'yes'` is what the customer
   agreed to at the counter. A birthday or "your wish-list piece is in" text
   is promotional; federal rules (TCPA) and the carriers' campaign approval
   may want more than a transactional yes. Confirm the wording of the consent
   and of the store's texting campaign with counsel / Twilio before sales
   texts go out. Email is unaffected, but should it honor
   `marketing_opt_in`?
   **Not answered; the phase 3 plan (2026-12-15) takes the careful answer:**
   a Sales CRM message is a marketing message — it needs
   `marketing_opt_in`; a text also needs `text_consent = 'yes'`; an email
   carries the store's unsubscribe link. One function (`messageBlock`) to
   change if Eddy or counsel decide otherwise.
2. **The thank-you minimum.** $200 is a placeholder default.
3. **A5** — pawn tickets on the sales timeline: keep, or leave them on the
   Pawns tab only?
4. **A6** — should a clerk see other salespeople's lists, or only managers?
5. JewelLink's demo and guided tour were not read. If there is a screen of
   theirs you want matched, point at it.
