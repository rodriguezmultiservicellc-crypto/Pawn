# RFID inventory control — design spec (PLAN-2026-11-13 Phase 2b, widened)

Date: 2026-12-11. Status: DRAFT for Eddy's approval. Nothing here is built.
Written from a read of the code on 2026-12-11 (branch feature/sol-pawn-brief,
head 434dcbd). Replaces the "Phase 2b" section of
PLAN-2026-11-13-tags-rfid-storefront.md; everything else in that plan stands.

## What Eddy asked for (2026-12-11)

An RFID inventory control program: count, sell, and the rest. First version
covers all four jobs:

1. Count cases and the pawn vault by waving a reader.
2. Sell at the register: a reader at the counter adds the piece to New sale.
3. Encode tags when printing.
4. Find a piece, and use RFID on receiving and store transfers.

Hardware on hand today: ONE RFID READER (model not yet written down), no RFID
printer. That fact shapes the order of work below: jobs 1, 2 and 4 can ship on
the reader alone; job 3 needs a printer and comes last.

## What already exists (do not rebuild)

| Piece | Where | State |
|---|---|---|
| Count sessions: case, vault, transfer | patches/0075, src/lib/counts/*, /inventory/counts | Built. No real count run at the counter yet. |
| One intake for reads | POST /api/counts/{id}/reads | Built. Already accepts `source: 'rfid'`, batches up to 500. |
| Exceptions, settle, shrinkage report | count_findings / count_close, /reports/counts | Built. |
| Scan parsing and lookup | src/lib/labels/scan.ts, resolve.ts, src/app/(staff)/scan-actions.ts | Built for SKU, sku number, PT-n-p, PT-n, RT-n. |
| Scan fields | New sale (Cart.tsx), inventory list, transfers new + check by scan | Built, barcode only. |
| ZPL tag renderer + direct print | src/lib/labels/zpl.ts, zebra.ts (Zebra Browser Print) | Built. zpl.ts was written so an RFID write command can be added without touching geometry. |
| Permissions | `inventory.count`, `inventory.count_resolve` in src/lib/permissions/catalog.ts | Built. |

Not present anywhere: an `rfid_tags` table, an `rfid_enabled` setting, any EPC
handling. `grep -i rfid` finds only comments and the `'rfid'` read source.

## Core idea

**A tag is an alias for a code the app already understands.** One new table
maps a chip's ID (EPC) to an inventory item or a pledged item. Every place
that takes a barcode calls the same resolver, so once the resolver knows
tags, counts, sales, transfers and the inventory list all take RFID with no
change to their own logic. A piece read once by barcode and once by RFID is
ONE read.

## Step R0 — test the reader Eddy has (no code first)

Write the answers into this file before R2 starts. R1 does not depend on them.

**Answer (2026-12-16):** an ACS ACR122U — NFC (13.56 MHz), PC/SC, touch
range, one tag at a time, no keyboard mode. R1 therefore takes tag IDs of
8–64 hex (NFC UIDs are 8 / 14 / 20 hex) and asks the tag table first for any
hex code; a small Windows helper (`/downloads/sol-nfc-reader.zip`) types the
UID + Enter into the box with the cursor. Bulk sweeps (R2) need a UHF reader.

1. Brand and model. Handheld, pad/desktop, or fixed?
2. Does it have a keyboard (HID) mode that types each EPC + Enter into a
   browser field with nothing installed? (If yes, R1 works on day one.)
3. In keyboard mode, how many tags per second, and does it repeat the same
   tag over and over? (Decides whether a 300-piece case is practical that
   way, and how hard the page must de-duplicate.)
4. Can read power be turned down? At low power on the counter, does it read
   only the piece on the pad, or also the case beside it?
5. Other outputs: Bluetooth serial, USB serial, vendor SDK (Android / iOS /
   Windows)? Does it report signal strength (RSSI)? Needed for a real
   "getting warmer" locator and for fast bulk counts.
6. Tag type: which jewelry tags does it read well on gold and in a closed
   showcase? Metal and tight piles are the known weak points of UHF tags;
   test with real pieces, not loose tags.
7. What does a factory tag contain? Is every EPC already unique out of the
   box? (Decides whether "link a tag" can use tags as bought.)

## Data model (one patch, next number after 0237)

### Table `rfid_tags`
- `id`, `tenant_id` (FK tenants, cascade), `epc TEXT` — upper-case hex,
  16–64 chars, `UNIQUE (tenant_id, epc)`.
- `inventory_item_id` / `collateral_item_id` — exactly one set (same XOR
  check as `count_expected`).
- `status`: `active | retired | lost`. At most one ACTIVE tag per item
  (partial unique index).
- `origin`: `linked` (a bought tag paired by reading it) or `encoded`
  (written by our printer).
- `linked_by`, `linked_at`, `retired_by`, `retired_at`, `retire_reason`
  (`sold | redeemed | deleted | replaced | manual`), timestamps.

### Settings
- `settings.rfid_enabled BOOLEAN DEFAULT false` (module flag, off by default).
  Off never hides an existing tag link; it only hides the RFID controls.

### Functions (SECURITY DEFINER, service_role only, app guards first — the
0075 pattern)
- `rfid_link_tag(tenant, user, epc, inventory_item_id, collateral_item_id)`
  — refuses an EPC that is active on another item (error token names the
  item so the screen can say "this tag is on INV-000123"); retires the
  item's previous active tag as `replaced`.
- `rfid_retire_tag(tenant, user, tag_id, reason)`.
- `rfid_resolve(tenant, codes TEXT[])` → for each code: the canonical code
  (SKU, or PT-n-p) plus item ids and tag status. STABLE, read only.
- `count_add_reads` is REPLACED (new patch, never an edit of 0075): each
  incoming code is passed through the tag table first and stored under its
  canonical code, so `UNIQUE (session_id, code)` keeps barcode + RFID reads
  of one piece as one row. A retired or unknown tag is stored as read and
  comes out as `unexpected` with new reasons `retired_tag` / `unknown_tag`.

### Lifecycle triggers
- Inventory item becomes `sold`, `scrapped` or soft-deleted → its tag is
  retired. A return that restocks the piece re-activates the same tag if it
  is still the item's latest tag; otherwise the piece shows "needs RFID tag".
- Loan redeemed → the collateral tags are retired.
- Forfeiture → the collateral's tag is RE-POINTED to the new inventory item
  inside the forfeiture transaction. Nothing is retagged.
- Layaway, buy hold, transfer in flight → tag stays active.

### RLS (rule 1 — SHOW EDDY BEFORE APPLYING)
- `rfid_tags_staff_read`: SELECT for staff of the tenant.
- No INSERT / UPDATE / DELETE policy. All writes go through the functions.
- No existing policy is touched.

### Privacy rule (carried from the plan)
The chip holds an opaque ID only. No price, customer, loan or SKU is ever
written to a chip, because anyone with a reader can read it.

### Permissions (rule 56)
- New key `inventory.rfid_tags` — link, replace, retire a tag (managers and
  pawn clerks by default). Counting stays under `inventory.count`.

## Phases

### R1 — Tags as aliases (reader only, keyboard mode)
Ships jobs 1, 2 and 4 in their simple form.

1. Patch above (table, setting, functions, triggers, RLS).
2. `parseScan()` gains `{ kind: 'rfid'; epc }` for 16–64 hex characters
   (a digits-only code of 12 or fewer stays an inventory number, so the two
   cannot collide; pin this in scan.test).
3. `resolveScan()` looks the EPC up in `rfid_tags` and returns the same
   `inventory` / `collateral` result it returns for a barcode.
4. **Link a tag** (works with tags exactly as bought):
   - Item page: **Link RFID tag** → "Read the tag now" → reads one EPC →
     saved. Shows the linked tag, with **Replace** and **Remove**.
   - Pawn ticket collateral row and vendor receiving lines: same control.
   - Bulk: Inventory → **Tag pieces**: scan the barcode tag, then read the
     RFID tag, repeat. For tagging existing stock quickly.
   - If more than one EPC arrives during a link, nothing is saved: "Two tags
     were read. Move the others away."
5. Inventory list: filter **Needs RFID tag**; the item row shows a small
   RFID mark when linked.
6. New sale: an EPC in the scan field adds the piece like a barcode does.
   A read of a piece already in the cart is ignored. A read of a piece
   that is not available says why (held, sold, pledged).
7. Counts, transfer check, inventory list scan: work through the resolver.
8. Settings → Tags: an **RFID** card — turn RFID on, **Test read** (shows
   what the reader types and whether it is a known tag).

Done when: a tag linked to a piece adds it to New sale; a case count closes
clean using RFID reads only; a count mixing barcode and RFID reads of the
same piece shows it once.

### R2 — Fast bulk count
The existing count page beeps and posts per scan. A reader that sweeps a
case sends hundreds of reads in seconds.

1. Count page **RFID mode** (shown when `rfid_enabled`): the page collects
   reads, drops repeats locally, and posts a batch about once a second
   (cap 500, already enforced). One soft tick per NEW piece, not per read.
   Big live numbers: Expected / Seen / Left.
2. **Stray reads.** A sweep of case 3 will pick up case 4. In RFID mode a
   read of a piece that belongs to ANOTHER location is listed under
   "Read from nearby" and is NOT written as an exception unless the clerk
   presses **These are in this case**. (Barcode scans keep today's
   behaviour: a deliberate scan is always recorded.) — DECISION 2.
3. Vault audit: same mode. A missing pledge still blocks the close without
   a note; nothing about that rule changes.
4. If R0 says keyboard mode is too slow: a small companion (Android app, or
   Web Serial / Web Bluetooth in Chrome if the reader supports it) whose
   one job is to POST batches to `/api/counts/{id}/reads`, signed in as the
   employee. Built ONLY if R0 shows the need. — DECISION 3.

Done when: a 300-piece case counts without typing and matches a barcode
count of the same case.

### R3 — Find a piece
1. Item page and each "missing" row of a count: **Find with reader**.
2. The find screen listens for that one EPC and ignores every other read.
   Keyboard mode: shows found / not found and a reads-per-second bar (more
   reads = closer). With an SDK reader that reports signal strength: a
   proper nearer / farther meter.
3. **Find list**: pick several pieces (for example all missing from a
   count, or an online order's pieces) and walk the store; each one ticks
   off when read.

### R4 — Receiving and transfers
1. Vendor receipt: after pieces are created, **Tag these pieces** runs the
   bulk link from R1 down the receipt's lines.
2. Transfers: ship and receive check by a single sweep of the box (uses R2's
   RFID mode on the `transfer` count kind).

### R5 — Encode while printing (needs an RFID tag printer; not owned yet)
1. `renderZplLabel()` gains an optional `rfid: { epc }` argument that adds
   the printer's RFID write command to the same label. Geometry untouched.
   The exact ZPL RFID commands are to be taken from the chosen printer's
   manual at build time, not from memory.
2. The app generates the EPC: opaque, random, unique per tenant; inserted
   in `rfid_tags` (`origin = 'encoded'`) in the same action that sends the
   job. If the printer reports a failed write, the row is removed.
3. Print dialogs get **Encode RFID** (on by default when the stock is an
   RFID stock). Label templates gain an "RFID stock" flag.
4. Verify step: after a bulk print, read the tags once; any printed piece
   whose tag does not read is listed for reprint.

Done when: a tag printed and encoded in one pass is found by a count.

## Out of scope for this version
- Door / exit alarm gates (fixed readers, a different install).
- Always-on smart showcases with a reader in every case.
- RFID on repair envelopes (ask again after R4 if the back room wants it).
- Writing anything other than the opaque ID to a chip.

## Rules every phase follows (from CLAUDE.md)
- Rule 1: new RLS policies shown to Eddy first; no existing policy edited.
- Rule 8 / 10: tenant scoping and a permission guard on every action.
- Rule 6: every new string in en.ts and es.ts.
- Rule 56: permission key, not role lists.
- Rule 67: guide updated (`inventory-counts-transfers-spot.md`,
  `inventory-items.md`, `pos-new-sale.md`, `inventory-receiving.md`,
  `settings-store-setup.md`; a new `rfid-tags.md`), `npm run kb`, an
  assistant lookup for a tag, and a What's new entry.
- Audit: link, replace, retire write `audit_log`. Individual reads do not.
- Migrations append-only; `npm run db:types` after the patch.
- Local dev writes to the LIVE shop: test database functions in a
  rolled-back transaction, as the earlier patches did.
- Unit tests (vitest): parseScan EPC cases, resolver, the lifecycle rules,
  count de-duplication across barcode and RFID.

## Decisions for Eddy
1. **Tags as bought, or only tags we encode?** Recommended: allow both.
   "Link a tag" on bought tags lets the shop start today with the reader
   alone; encoding arrives with the printer (R5).
2. **Stray reads in a bulk count** — hold them aside as "Read from nearby"
   (recommended), or record every one as an exception?
3. **Companion app** — approve building one only if R0 shows keyboard mode
   cannot count a full case?
4. **Collateral tags** — tag pledged items in the vault too (recommended for
   the vault audit), or inventory only in version one?
5. **Which stores get it** — a per-store setting (as specced), or also a
   paid add-on module in Admin > Tenants like `has_assistant`?

## Not verified
- The reader's model, modes, speed and range (R0).
- Any RFID printer or its ZPL RFID commands (R5).
- How well any jewelry RFID tag reads on gold or inside a closed case.
- Whether factory tags arrive with unique EPCs.
- No RFID code was run; this spec is from reading the code only.

## Task order for the build session
1. R0 answers recorded here (Eddy + reader in hand).
2. Patch: table, setting, functions, triggers, RLS → show Eddy → apply.
3. scan.ts / resolve.ts + tests.
4. Link control (item page), then bulk Tag pieces.
5. New sale + inventory list + Settings card.
6. Guides, kb, What's new. Checkpoint commit = end of R1.
7. R2, R3, R4 each as its own commit with its guide changes.
8. R5 when a printer is chosen.

## Eddy's answers (2026-12-16)
1. Both: bought tags linked by reading, and encoded tags later (R5).
2. Stray reads held aside as "Read from nearby".
3. Companion app: decided after R0.
4. Collateral (vault) tagged too.
5. Per-store switch, off by default, not billed.
RLS changed: `rfid_tags` RLS on with NO policy (service role after the check), so no policy needs approval.
Build plan: docs/superpowers/plans/2026-12-16-rfid-r1-r4.md.
