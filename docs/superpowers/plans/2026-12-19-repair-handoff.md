# Repair handoff — send a repair to another shop and get it back

Eddy, 2026-12-19: "not all stores have a repair department; some send their
repairs to other stores to fix and get them back. We want a way to pass them
to stores in our system and to others that are not."

Status: R3 BUILT 2026-12-19 (patches/0334, rule 90's R3 bullet) on Eddy's answers — differences from the text below: A's vendor row for B and B's trade customer are made by the partnership itself; the price list per partner (D6) is NOT built yet (B quotes per job in its own Sol); B is charged when A receives the piece back and accepts it (the plan's default). R2 bags BUILT (0333); R2b (outside workshop link) not built.
Earlier: R1 BUILT 2026-12-19 (patches/0331, CLAUDE.md rule 90) — two changes from this plan: a send-out is NOT a ticket status (the ticket keeps its status; the database refuses QA / ready / pickup / close while anything is out, so a quote can still be approved while the workshop has the piece), and New repair ticket has no "Send to" yet (send from the ticket page). R2 / R3 not built. Decisions at the end (D1–D8) need Eddy's answer
before R3; R1 can start on the recommended answers.

## Words

- **Store** — the Sol store that took the repair from its customer. It owns the
  customer, the ticket, the price the customer pays, and the pickup.
- **Workshop** — whoever does the work: another Sol store (R3) or a shop
  outside Sol (R1).
- **Send-out** — one ticket item (or the whole ticket) going to a workshop and
  coming back. A ticket can have several over its life (sent, came back
  wrong, sent again).
- **Bag** — one trip: several send-outs that travel together, with one
  printed list (R2).

## What exists today (and stays)

- Repair tickets (rule 35): items with intake photos and weights, the
  technician weighs in (`received_*`) and out (Finish), QA, Ready, pickup.
  Statuses: intake, quoted, awaiting_approval, assigned, in_progress,
  needs_parts, tech_qa, ready, picked_up, abandoned, voided.
- Vendors + vendor bills + vendor payments (rule 38) — the store already
  knows how to owe a supplier money.
- `tenants.has_repair` turns the whole repair module on or off.
- Stores are isolated (rule 8, rule 51): another store never sees this
  store's customers.

## The idea in one paragraph

The customer's ticket never leaves the store. What leaves is a **send-out**
record attached to it: which items, to whom, weight and photos going out, the
workshop's price, and weight and photos coming back. While an item is out the
ticket shows **Sent out** (who has it, since when, expected back). When it
comes back the store weighs it, checks it, and the ticket goes on to QA /
Ready as today. The workshop's price becomes a cost on the ticket (Profit /
loss) and a bill the store owes the workshop. For an outside shop the store
types all of this. For a Sol workshop the workshop gets the job in ITS OWN
Sol as a repair ticket for a trade customer (the store — never the end
customer), works it with its normal screens, and every step shows up on the
store's ticket by itself.

## R1 — Outside workshops (no Sol on the other side)

The biggest value, no cross-store data.

1. **Workshop list.** A vendor can be marked "Repair workshop"
   (`vendors.is_repair_workshop`), with contact, usual turnaround days and
   terms. Same Vendors screen (rule 38), so bills and payments just work.
2. **Store without a bench.** `settings.repair_workshop_mode` =
   `in_house` | `send_out` | `both` (default `in_house` = today). In
   `send_out` the technician screens (My jobs, board, timers, bench stock)
   are hidden from the menu and New repair ticket offers "Send to" with the
   store's default workshop. `has_repair` stays the module switch.
3. **Send out** (ticket page → Send out; permission `repair.send_out`,
   managers + clerks): pick items, workshop, expected back date, what to do
   (pre-filled from the item's service lines), the workshop's quote if known.
   Weight out (required, like the bench weigh-in) and photos out (PhotoStrip,
   rule 28). Writes a `repair_sendouts` row and the event `sent_out` (BUILT:
   no ticket status — see Status above). Prints a
   **send-out slip** (EN + ES, rule 6): store, ticket # + envelope #, item
   description, weight, photos, work, declared value, QR back to the
   send-out. NO customer name or phone on it (D1).
4. **While out:** ticket page card "At <workshop> since <date>, due back
   <date>"; Repair list filter "Sent out" and "Late" (past expected back);
   a banner / My day line for late ones. The workshop's quote can be entered
   or changed when they call; if it raises the customer's price the normal
   Request approval flow runs (rule 35).
5. **Receive back** (permission `repair.send_out`): weight back (difference
   from weight out is shown, never refused — like item-weights.ts), photos
   back, the workshop's final price, accept or "send back again" (work not
   right → a new send-out, the first one closed as `rejected`). Accepting:
   ticket goes to `tech_qa` (or `ready` in send_out mode), the price is
   written as a **vendor bill** on the workshop (rule 38: one writer
   function, owed until paid, paid at the counter if paid on pickup from the
   workshop), and the send-out cost goes into `repairProfit()` as parts cost.
6. **Lost / damaged.** Close a send-out as `lost` or `damaged` with a reason
   (manager); the ticket stays open for the store to settle with the
   customer. Never deleted.

Database (one patch):
- `repair_sendouts` (tenant, ticket, workshop vendor OR workshop tenant
  (R3), status `sent | at_workshop | returned | rejected | lost | damaged |
  cancelled`, expected_back, weight_out / weight_back numeric(10,4),
  quote / final_cost numeric(18,4), declared_value, vendor bill id, who /
  when for each step). Items: `repair_sendout_items` (send-out ↔ ticket line
  item, weights per item). Photos: `repair_ticket_photos` kind
  `sendout_out` / `sendout_back` (new enum values).
- Written ONLY by `repair_sendout_create / _receive / _reject / _close`
  (guard trigger + flag, money and weights frozen once written, no delete).
  RLS on, NO policy; service role after the permission check (rule 53).
- The status move `sent_out` is made only by these functions; nothing else
  moves a ticket in or out of it (same discipline as `used_in_repair`).

## R2 — Bags and the outside workshop's link

1. **Bag** (`repair_sendout_bags`): "Send several" from the Repair list —
   tick tickets, one workshop, one printed list with a line per item, total
   weight, total declared value, a signature line for whoever takes it
   (courier / the workshop's driver). Receive back by scanning each item's
   slip QR (resolveScan, rule 71) — missing items stay out and are named.
2. **Workshop link (optional per workshop).** A token page `/w/<token>`
   (like `/p/<token>`, rule 34): the outside workshop sees only the items
   sent to it (no customer), and can press Received / Quote $ / Done. Each
   press is a row the store sees; the store still weighs it in when it comes
   back — the link never closes a send-out by itself. Sent to the workshop by
   email (`dispatchMessage` kind `repair_workshop_link`, the store's own
   Resend).

## R3 — Sol store to Sol store (modeled on Luna Azul's agency → forwarder)

Eddy, 2026-12-19: "it's similar to agencies in Luna Azul for stores to forward
shipments to other stores." Luna Azul (read only, `mayorista_agencies`
module 'shipping', `lib/billing/forwarder-partnership.ts`,
`actions/forwarder-agencies.ts`, `/shipping/incoming`) works like this, and R3
copies the SHAPE (built again here, rule 17):

| Luna Azul | Sol repair handoff |
|---|---|
| Forwarder = a tenant that qualifies (`qualifiesAsForwarder`: active, mayorista/both, freight on) | **Workshop store** = a Sol store with `settings.repair_workshop_accepts_jobs` on and a bench (`repair_workshop_mode` in_house / both) — `qualifiesAsWorkshop()` |
| `mayorista_agencies` row (agency, forwarder, approved) — the forwarder shows in the agency's "Agente de carga" dropdown | `repair_partnerships` (store, workshop, approved) — the workshop shows in the store's **Send to** list |
| Attaching an agency is a SUPERADMIN act (Admin > Agencies, both directions share one helper) | Same: Admin > Tenants > a store > **Repair workshops** / **Repair clients** — one helper (`upsertRepairPartnership`) for both directions (D4) |
| The forwarder prices each agency: rate types with a list price + the agency's own price (blank = list) + which apply + a default | **Workshop price list**: service types (sizing down/up, solder, rhodium, prong retip, stone setting…) with a list price, each partner store's own price (blank = list), which apply, a default (D6) |
| Shipments stay the AGENCY's rows (`tenant_id` = agency, `mayorista_id` = forwarder); the forwarder sees them in `/shipping/incoming` | Send-outs stay the STORE's rows (`tenant_id` = store, `workshop_tenant_id`); the workshop sees them in **Repair > Incoming jobs** |
| `display_alias` — how the forwarder's name shows on the agency's screens | Same: how the workshop's name shows on the store's screens (never on the customer's, D2) |
| Forwarder can pause an agency (`paused_by_forwarder_at`) — out of its dropdown | Workshop can pause a store: no new send-outs, jobs already there continue |
| Charge timing per agency (container close / warehouse arrival) | When the store is billed: when the workshop marks Done, or when the store receives it back (per partner, default = received back) |
| Manifests / units pool many agencies' parcels | Bags (R2) — a workshop's driver picks up a bag per store |

1. **Partnership** (superadmin, D4): Admin > Tenants > the store → Repair
   workshops (add / remove) and the workshop's page → Repair clients — the
   same `repair_partnerships` row from both sides. Ending one never touches
   jobs already sent. Later (R4): the store requests, the workshop owner
   approves (`approved`, `declined_at`, `declined_reason`, like Luna Azul's
   columns).
2. **Sending to a Sol workshop** is the same Send out screen; the partner
   shows in the workshop list with a Sol mark and its price list (the price
   for this store pre-fills the quote). In ONE transaction
   (`repair_sendout_create`):
   - A's `repair_sendouts` row, ticket → `sent_out`;
   - B gets a **trade repair ticket** in B's store: customer = A as a trade
     customer (a `customers` row in B made once per partnership,
     `customers.partner_tenant_id`), items copied (description, metal,
     karat, weights, service lines), photos COPIED into B's folder (never a
     link into A's bucket), `repair_tickets.partner_sendout_id` set. B never
     receives A's customer's name, phone or ID (D1).
   - B's ticket starts at `intake`, flagged "From <A>", envelope = A's
     ticket # (searchable).
3. **B works it normally** — weigh in, quote, timers, bench stock, QA — every
   screen unchanged. Status changes on B's ticket push to A's send-out by
   trigger (`repair_sendout_sync`): received, quoted (A sees B's quote and
   approves it — D5), in work, done / ready. A sees the status and B's photos
   (copied back); A never sees B's labor or profit.
4. **Quote chain** (D5): B's quote → A marks it up (A's own price to the
   customer) → customer approves through A's Request approval → A's approval
   approves B's quote. B cannot start work before A approved (B's ticket
   stays `awaiting_approval`, rule 35's single approver).
5. **Coming back:** B marks Ready → "Ship back to A" (B's pickup, signed by
   the courier / A's driver) → A receives back (weight, photos) as in R1.
6. **Money between stores** (D3): at B's "Ship back", B's price is charged
   to A's trade account; on A's side the same amount becomes a vendor bill
   on B (A's vendor row for B made with the partnership). Paid outside Sol
   (check, Zelle, cash) and recorded on both sides; v2 = A pays B's bill by
   card through B's Stripe.
7. **Tables cross stores** — `repair_partnerships`, `repair_sendouts`
   (to_tenant_id) are read by BOTH stores: RLS on, NO policy; every read goes
   through one server module that checks the caller's store is A or B on
   that row and returns only that side's fields. No RLS policy is touched
   (rule 1).

## R4 — later

- A directory of Sol workshops that accept outside jobs (opt-in), with
  turnaround and price list — a store without a bench finds one. Possibly a
  Sol fee per job (D7).
- Messages between the two stores on a send-out (a thread on the send-out,
  like record_notes but shared by A and B).
- Customer tracking page (`/r/...` repair tracking) shows "At our workshop"
  while sent out (D2).

## Rules every phase follows

- Permissions (rule 56): `repair.send_out` (manager + clerk),
  `repair.workshop_partners` (owner / chain_admin — partnerships are a
  business relationship, like Websites), B's side uses its existing repair
  keys. Every action checks; screens hide buttons.
- Money numeric(18,4), weights numeric(10,4), shop timezone for every date.
- Nothing hard-deleted; send-outs closed, never removed.
- Bilingual slip, bag list, emails; English item descriptions (rule 27).
- Drawer (rule 24): paying a workshop in cash from the drawer goes through
  the existing vendor payment `from_drawer` — no new drawer line.
- Assistant guide (rule 67): `docs/user-guides/repair-send-out.md` new; the
  repair guides updated; What's new entry per phase.
- Data export picks up the new tables (tenant_id); partnership tokens / the
  workshop link token go in EXCLUDED_TABLES.

## Decisions for Eddy

- **D1 — What the workshop learns about the customer.** Recommended:
  nothing (ticket # + envelope #, item, work). Alternative: first name only.
- **D2 — What the customer sees.** Recommended: "At our workshop", never
  the workshop's name.
- **D3 — Money between two Sol stores.** Recommended: Sol writes the bill on
  both sides (A owes B), paid outside Sol for now.
- **D4 — Who can partner.** Recommended (as Luna Azul): Sol's superadmin
  attaches a store to a workshop in Admin; a request / approve flow between
  the two owners later (R4).
- **D5 — Quote approval.** Recommended: the workshop's quote must be
  approved by the store before work starts; the store's own approval of the
  customer's quote approves it.
- **D6 — Price list.** Recommended: the Luna Azul way for Sol workshops —
  a list price per service type + each store's own price (blank = list);
  outside workshops (R1) quote per job.
- **D7 — Is it paid?** Outside workshops (R1–R2) on every plan with Repair;
  Sol-to-Sol (R3) maybe a Pro feature or a per-job fee — your call.
- **D8 — Declared value / insurance.** Recommended: a declared value per
  item on the slip (required over an amount the store sets); Sol does not
  insure anything.

## Order of work

1. R1 (one patch, send out / receive back / vendor bill / send_out mode) —
   startable on the recommended D1, D2, D8.
2. R2 (bags + workshop link).
3. R3 after D3–D5, D7 are answered.
4. R4 when there are workshops to list.

## Eddy's answers (2026-12-19)

- D3 money: Sol writes both bills (the workshop store's Receivables, the
  sending store's Payables); paid outside Sol, recorded on both sides.
- D4 connect: the superadmin attaches a store to a workshop store in Admin
  (as Luna Azul's agencies).
- D5 quote: the sending store approves the workshop's quote before work starts.
- D7 price: free for now.
- D1 / D2 / D6 / D8: the recommended answers (built in R1).
