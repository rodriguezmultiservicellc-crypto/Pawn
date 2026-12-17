# Sol — build plan: store floor plan (showcases and trays)

Date: 2026-12-17. For: Armando. Status: DRAFT for Eddy's approval. Nothing
here is built. Written from a read of CLAUDE.md, the counts and RFID guides,
the RFID plan of 2026-12-16 and patches 0003 / 0067 / 0075 (branch
feature/sol-pawn-brief, head 54a6ede3, last patch 0303). The `src` code was
NOT read.

Eddy, 2026-12-17: "I want to create a floor plan that is editable with the
showcases and where the trays of the items are, to use with the RFID tags."
Then: "I want it inside Sol, 1 for store."

A clickable sample of the editor exists (Eddy has the link: "Showcase floor
plan"). It shows the drawing, drag / resize, the tray table and a count
view. It is a picture of the idea, not code to copy: it keeps its own data
and its "expected" numbers are typed by hand. In Sol they come from stock.

Same level as the other PLAN files: what it builds, what it reuses, what it
must not break, how we know it is done. A task plan goes under
`docs/superpowers/plans/` when it is picked up.

---

## What it is

One drawing per store of the sales floor and back room: showcases, wall
cases, the vault or safe, counters, the door. Each case holds trays. Each
tray is a place a piece lives. From the drawing, staff see what is in each
tray, start a count of a case or a tray, see which trays counted clean, and
find where a piece is.

## What exists today (do not rebuild)

| Piece | Where | State |
|---|---|---|
| A piece's place | `inventory_items.location` (enum `inventory_location`, 0003) + `inventory_items.shelf_location` TEXT (0067) | Built. Shelf / tray is free text. |
| Case count scoped to a place | `count_start(..., location, shelf, category, ...)`, `count_sessions.scope_location` / `scope_shelf` (0075). Shelf is matched lower-case, trimmed. | Built. |
| Count page, exceptions, report | `/inventory/counts`, `src/lib/counts/*`, `/reports/counts` | Built. |
| RFID tags as aliases | `rfid_tags`, `rfid_resolve`, `count_add_reads` (0261, rule 71) | R1 built. R2–R4 open. |
| One store = one tenant | `tenants` (`shop` / `standalone`; `chain_hq` has no floor) | Built. |
| Permissions | rule 56, the catalog | Built. Gains one key. |

Not present: any table for cases or trays, any drawing, any list of valid
shelf names.

## Core idea

**A tray is a named shelf. The tray's code IS the `shelf_location` text.**

A case on the drawing carries one `inventory_location` value (Case, Safe,
Vault, Display...). A tray carries a code, for example `A1-T3`. A piece is
"in tray A1-T3" when its `location` matches the case and its
`shelf_location` equals the code. So:

- Counts need NO change. "Count this tray" is `count_start` with that
  location and that shelf. "Count this case" is one count per tray, or the
  location alone (decision 3).
- RFID needs NO change. A read resolves to a piece; the piece already says
  which tray it belongs to. A sweep of tray 3 that picks up tray 4 lands in
  "Read from nearby" exactly as the RFID plan says.
- A store with no drawing works exactly as today.
- How many pieces a tray "should" hold is not typed. It is the count of
  available pieces whose place is that tray.

"1 for store": one plan per tenant, UNIQUE on `tenant_id`. Each branch of a
chain draws its own. A `chain_hq` tenant has none. A chain admin sees a
branch's plan by opening that branch, like everything else.

## Data model

One patch, next free number at build time (0304 or later). All tables carry
`tenant_id`, RLS ON with NO policy (the pattern since 0123): reads and
writes go through the service role after `requireStaff` and the permission
check. No policy to approve, so rule 1 is not touched. Confirm with Eddy if
that changes.

- `floor_plans` — one per store: `tenant_id` UNIQUE, `name`, `width_ft`,
  `depth_ft` (numeric, 5–200), `updated_by`, `updated_at`.
- `floor_fixtures` — one thing on the floor: `plan_id`, `kind`
  (`showcase`, `wall_case`, `vault`, `safe`, `counter`, `door`, `other`),
  `code` (short, UNIQUE per tenant, e.g. `A1`), `name`, `location`
  (`inventory_location`, NULL for a counter or a door), `x_ft`, `y_ft`,
  `width_ft`, `depth_ft` (numeric, half-foot steps), `trays_per_row`,
  `deleted_at`.
- `floor_trays` — `fixture_id`, `code` (UNIQUE per tenant on
  `lower(btrim(code))`, 1–60 like `scope_shelf`), `holds` (free text:
  "Rings", "Chains 14K"), `position` (order inside the case), `deleted_at`.

Functions (SECURITY DEFINER, service_role only, rule 53):

- `floor_plan_save(tenant, user, plan jsonb)` — the whole drawing in one
  transaction: room, fixtures, trays. Refuses a duplicate code.
- `floor_tray_rename(tenant, user, tray, new_code)` — changes the tray's
  code AND `shelf_location` of every piece in it, in one transaction.
  Without this a rename silently empties the tray.
- `floor_tray_remove(tenant, user, tray)` — refused while pieces are in it
  ("Move the 12 pieces first"), or moves them to "no tray" on a confirmed
  second call (decision 4).
- `floor_plan_summary(tenant)` — per tray: pieces in it, cost value, the
  last CLOSED case count whose scope is that tray (date, missing, not
  expected).

`tenant_copy_setup`: NOT copied. A drawing is one building. (Decision 5.)

Existing free text: a piece whose `shelf_location` matches no tray code is
shown in a side list, "Pieces with a shelf name that is not on the plan",
grouped by the text, with one action: "Make this a tray" or "Move to tray…".
Nothing is rewritten on its own.

## Screens

`/inventory/floor-plan`, side menu Inventory → Floor plan.

**View** (anyone who can see inventory):
- The drawing. Each tray shows its code and how many pieces are in it.
- Click a tray: the pieces in it (the inventory list, filtered), its last
  count, and **Count this tray** (opens Start a count already filled).
- Click a case: its trays, totals, **Count this case**.
- A switch, **Last count**: trays colored clean / had differences / never
  counted / not counted in N days (N a store setting, default 30). Color
  plus a word or a mark, not color alone.
- Search a piece by number, SKU or tag read: its tray is highlighted. This
  is the R3 "find" entry point for a piece that is where it should be.

**Edit** (permission `inventory.floor_plan`, managers by default; owner and
chain admin always):
- Drag to move, drag the corner to resize, half-foot snap, rotate,
  duplicate, delete. Add showcase / wall case / vault / safe / counter /
  door. Room name and size.
- Per case: name, code, type, which Location it is, trays per row.
- Per tray: code, what it holds. Add, remove, reorder.
- **Save** writes the whole plan through `floor_plan_save`. Leaving with
  unsaved changes asks first. One editor at a time is enough: a save on a
  plan changed by someone else since it was opened is refused with "Reload".

**Item page and receiving**: when the store has a plan, **Shelf / tray**
becomes a pick list of the trays for the chosen Location, with "Other…" for
free text (decision 2). The stored value is still the text.

**Fill a tray** (needs RFID R1, which is built): pick a tray, then read or
scan pieces; each one's `location` and `shelf_location` are set to that
tray. This is how a store gets its pieces into trays without opening 300
item pages. Audited per piece. Permission `inventory.floor_plan` plus the
existing right to edit an item.

## Phases

| # | What | Size | Needs first |
|---|---|---|---|
| F1 | Tables, save function, the editor, View with piece counts | M | nothing |
| F2 | Count from the drawing, Last count colors, pick list on the item page, the "not on the plan" list, tray rename / remove | M | F1 |
| F3 | Fill a tray by reads, find a piece on the drawing | S | F2, RFID R1 |

F1 and F2 do not depend on any open RFID phase. F3's sweep speed depends on
RFID R2 and on a UHF reader; with the ACR122U it is one tap per piece.

## Must not break

- `count_start` and `count_sessions` are not changed. No count function is
  replaced by this build.
- A store without a plan: the item page, receiving and Start a count look
  and behave exactly as today.
- Rule 1: no policy added or edited. Rule 53: functions are service_role
  only.
- Rule 6: every string EN + ES.
- Rule 56: `inventory.floor_plan` is a permission key in the catalog, with
  a catalog version bump; never a role list in the page.
- Rule 62: a piece with a quantity sits in one tray; its quantity is what
  the tray shows.
- Rule 67: a new guide `floor-plan.md`, the counts and inventory guides
  updated, `npm run kb`, a What's new entry, in the same commit as each
  phase. The assistant gets a lookup "where is piece X" only if it can read
  with the person's own access; with no policy on the new tables it reads
  the piece's own location and shelf, which already answers it.
- Transfers: a piece that leaves for another store keeps today's behavior
  (location Transfer). At the receiving store its shelf text will not match
  a tray there; it shows in "not on the plan" until someone places it.
- Pawn: the vault can be drawn, but pledged collateral has no shelf field
  today. Vault audit stays whole-vault. Trays for collateral are not in
  this build.

## Done when

- A manager draws a 30 × 20 ft room with three cases and a vault, saves,
  reloads, and it is the same.
- A second store of the same chain opens Floor plan and sees an empty plan,
  not the first store's.
- Renaming tray A1-T3 to A1-C keeps its pieces in it.
- **Count this tray** opens a case count that expects exactly the pieces the
  tray showed, and after it closes the tray shows that count's result.
- A piece moved to another tray on its item page moves on the drawing.
- With RFID on: Fill a tray, read five tags, and those five pieces are in
  that tray.

## Not in this build

- A tag on the tray itself (tap the tray to open it). `rfid_tags` points at
  a piece XOR a pledged item; a tray would be a third target. Worth doing
  with the NFC reader, but it is its own change to rule 71. (Decision 6.)
- Trays for pledged collateral in the vault.
- Live "what is in the case right now" from fixed readers (already excluded
  in the RFID design).
- Walls, angles other than 90°, several floors, a background image of a
  real blueprint.
- Showing the drawing on the customer-facing store or the TV display.

## Decisions for Eddy

1. **Which plans get it** (rule 76): every paid plan, or Pro and up?
   Recommended: every paid plan for the drawing; nothing here costs to run.
2. **Shelf / tray on the item page once a plan exists**: pick list only, or
   pick list plus free text? Recommended: pick list plus "Other…", so a
   drawer under the counter that nobody drew still has a name.
3. **Count this case**: one count per tray (clean results per tray, more
   closes), or one count for the whole case with trays as a breakdown? One
   count for the whole case needs a small change to how a count is scoped
   (a list of shelves instead of one). Recommended for version one: per
   tray, plus the existing whole-Location count.
4. **Removing a tray that has pieces**: refuse, or move them to "no tray"
   after a confirm? Recommended: refuse.
5. **New store from a copy of another** (`tenant_copy_setup`): copy the
   drawing or start empty? Recommended: start empty.
6. **Tray tags**: wanted as the next step after F3?
7. **Who may edit**: managers by default, as written?

## Not verified

- The `src` code: how the item page, receiving form and Start a count are
  built, and where the side menu and the permission catalog are edited.
- Whether the staff layout has room for a wide drawing on the counter PC's
  screen and how the page should behave on a tablet.
- How many stores already use Shelf / tray text, and how consistent it is.
  One query on `inventory_items.shelf_location` per tenant answers it and
  sizes the "not on the plan" list.
- The sample was loaded once and a case selected. Its drag, save and count
  view were not exercised.

## Sample data shape (from the sample's JSON, for reference only)

```json
{ "units": "ft",
  "room": { "name": "Sales floor", "w": 30, "h": 20 },
  "cases": [ { "code": "A1", "name": "Front case 1", "type": "showcase",
               "x": 4, "y": 12, "width": 6, "depth": 2, "traysPerRow": 5,
               "trays": [ { "code": "A1-T1", "holds": "Rings" } ] } ] }
```
