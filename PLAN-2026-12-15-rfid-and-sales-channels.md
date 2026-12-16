# Sol Pawn — build plan: RFID (R1–R4), then Shopify and WooCommerce

Date: 2026-12-15. For: Armando. Status: DRAFT for Eddy's approval. Nothing
here is built. Written from a read of the code on 2026-12-15 (branch
feature/sol-pawn-brief, head 9623393, last patch 0246).

Eddy, 2026-12-15: "after that I want to add RFID, phases R1–R4, and the
Shopify and WooCommerce."

"After that" = after the Sales CRM (spec 2026-12-14, phases 4–6 still open).
ASSUMED: these two come before the bridal builder and salesperson-on-the-sale
projects. Eddy confirms the order before Part 1 starts.

Same level as PLAN-2026-11-13: what each part builds, what it reuses, what it
must not break, how we know it is done. Each phase gets its own task plan
under `docs/superpowers/plans/` when it is picked up.

---

## Order

| # | What | Size | Needs first |
|---|---|---|---|
| 0 | One real barcode count at the counter | S | nothing |
| R0 | Reader questions answered | S | the reader in hand |
| R1 | Tags as aliases: link, sell, count | M | 0 |
| R2 | Fast bulk count | M | R1, R0 |
| R3 | Find a piece | S | R1 |
| R4 | Receiving and transfers | S | R1, R2 |
| C0 | Channel decisions and test accounts | S | nothing (Eddy can do it during R1–R4) |
| C1 | Shared channel layer | L | C0 |
| C2 | Shopify | L | C1 |
| C3 | WooCommerce | M | C1 |
| C4 | Shopify public listing | M | C2 live at one store |

Sizes are relative (S, M, L), not time.

---

# PART 1 — RFID, phases R1–R4

The design is already written:
`docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md`. Build
from that file. This section only says what changed since and what to do
first. R5 (encode while printing) is NOT in this build: there is no RFID
printer.

## Before any RFID code

1. **Step 0 — run one real barcode count.** Progress.txt says no real case
   count has ever been run at the counter (counts were smoke-checked for
   render only). RFID sits directly on `count_add_reads` and the count page.
   Eddy counts one real case by barcode; fix what that finds first.
2. **R0 — the seven reader questions** in the spec. Eddy has ONE reader, model
   not yet written down. R1 does not depend on the answers; R2 does. Write
   the answers into the spec file.
3. **The spec's five decisions** need Eddy's answer (tags as bought, stray
   reads, companion app, collateral tags, per-store setting vs paid module).

## What changed since the spec was written (2026-12-11, head 434dcbd)

Re-check these against the spec before writing the task plan:

- Patch numbers: the spec says "next after 0237". The next free number is
  now 0247 or later. Take the number at build time.
- New sale changed (session 109): a line's price is typed in the cart and
  the difference is booked as a line discount. The RFID add-to-cart path goes
  through the same scan field; confirm it still lands on `resolveScan`.
- The inventory list gained an "Online" badge and filter (0240). The spec
  adds a "Needs RFID tag" filter and an RFID mark beside it: same place.
- `CATALOG_VERSION` moved (Sales CRM). The new key `inventory.rfid_tags`
  takes the next `since`.
- Rule 67 now applies in full: every phase ships its guide change,
  `npm run kb`, an assistant lookup for a tag, and a What's new entry.
- Sales CRM: nothing in RFID touches `clienteling_*`.

## Phases (summary; the spec has the detail)

- **R1** — `rfid_tags` table, `settings.rfid_enabled`, link / retire /
  resolve functions, lifecycle triggers, `count_add_reads` replaced in a new
  patch. `parseScan` and `resolveScan` learn a tag ID. Link a tag from the
  item page, the pawn collateral row and in bulk. New sale, counts, transfer
  check and the inventory list take a tag through the resolver.
  RLS: one new read policy on the new table — SHOW EDDY FIRST (rule 1).
- **R2** — RFID mode on the count page: batches, local de-duplication, stray
  reads held aside. Companion app only if R0 proves keyboard mode cannot
  count a full case.
- **R3** — Find with reader, and a find list.
- **R4** — Tag pieces on a vendor receipt; transfer check by one sweep.

## Done when

- A linked tag adds its piece to New sale.
- A case count closes clean on RFID reads alone, and a count mixing barcode
  and RFID reads of the same piece shows it once.
- A 300-piece case counts without typing and matches a barcode count.
- A sold piece's tag, read in a later count, comes out as unexpected.

---

# PART 2 — Shopify and WooCommerce

## Why

Jewel Linker (softlinkersolutions.com), the closest competitor, sells
Shopify and WooCommerce sync at $80–$100 a month. A shop that already sells
on either will not move its website to switch POS. Sol's own online store
stays; this is for shops that already have one.

## What exists today (do not rebuild)

| Piece | Where | State |
|---|---|---|
| Sol's own online store | `/s/<slug>`, `online_orders`, `online_order_reserve()` / `online_order_paid()` (0077–0079) | Built. |
| Sale money in the database | `sale_create()`, `sale_complete()`, `sale_add_payment()` (0076, rule 19) | Built. Every channel sale must end here. |
| `sales.channel` | `counter`, `online` | Built. Gains two values. |
| What may be shown publicly | view `public_catalog_items` (available, priced, not hidden) (0072) | Built. The publish gate reuses it. |
| Product data for a feed | `src/lib/store/feed-data.ts`, stable image route `/s/<slug>/img/<photo>` | Built. Reuse the mapping and the image URLs. |
| Per-store secrets | `src/lib/secrets/vault.ts` (0033) | Built. Channel tokens go here. |
| Cron logging | `withCronLog`, `CRON_JOBS` (rule 66) | Built. |
| eBay | `src/lib/ebay/*`, `ebay_listings`, `tenant_ebay_credentials` (0015) | STUBBED. Every network call is faked. Not a working pattern to copy; do not extend it in this build. |
| Inventory "Online" badge | 0240 | Built. Shows channel listings too. |

Not present: any Shopify or WooCommerce code, any generic channel table, any
single place that fires when a piece stops being available.

## Core idea

**Sol is the master. A channel is a mirror with a cash register.**

- Stock, price, description and photos are edited in Sol and pushed out.
  Edits made in Shopify or WooCommerce to a linked product are overwritten on
  the next push (the screen says so).
- An order paid on the channel comes back and becomes a normal Sol sale
  through the same database functions the counter uses, with
  `sales.channel = 'shopify' | 'woocommerce'`.
- The channel collects the money, in the shop's own Shopify or WooCommerce
  payment account. Sol records it as a non-cash payment outside the drawer.
  Sol never charges a card for a channel order.

## The one hard problem: selling the same piece twice

Almost every piece is one of a kind. Sol cannot reserve a piece inside
Shopify's or WooCommerce's checkout the way `online_order_reserve()` does on
its own store. So:

1. **Push "gone" fast.** The moment a piece stops being available in Sol
   (sold, layaway, buy hold, reserved by Sol's own store, live-sale hold,
   transfer, deleted), its quantity on every channel is set to 0 through the
   outbox, within seconds, not on a nightly job.
2. **Never sell twice silently.** When a channel order arrives for a piece
   that is no longer available, NO sale is created. The order lands in a
   "Needs attention" list: "Sold at the counter at 3:14 pm. Refund this order
   in Shopify." Staff are alerted like a new online order.
3. **Say it plainly.** A small window remains (a customer already in the
   channel's checkout). It cannot be closed from our side. The guide and the
   settings page say so.

A piece with a quantity (rule 62, several pieces of one item) pushes its real
available count.

## Data model (shared layer, C1)

New tables, all with `tenant_id`, RLS ON. Writes through SECURITY DEFINER
functions (the 0075 / 0078 pattern). Any new policy is SHOWN TO EDDY FIRST
(rule 1). No existing policy is edited. Money `numeric(18,4)`.

- `sales_channels` — one connection: `kind` (`shopify` | `woocommerce`),
  `shop_domain` / `site_url`, `status` (`connected`, `error`, `disconnected`),
  `location_ref` (Shopify location), settings (publish new pieces
  automatically yes/no, price source, what happens to an unlinked order
  line), `last_ok_at`, `last_error`. Tokens are in the vault, never here.
- `channel_listings` — one Sol item on one channel: `inventory_item_id`,
  `remote_product_id`, `remote_variant_id`, `remote_inventory_item_id`,
  `status` (`pending`, `live`, `ended`, `error`), `last_pushed_at`,
  `pushed_hash` (so an unchanged piece is not pushed again), `last_error`.
  UNIQUE (channel, inventory item).
- `channel_outbox` — work to send: `kind` (`upsert_product`, `set_quantity`,
  `end_listing`), `listing_id`, `attempts`, `next_try_at`, `done_at`,
  `last_error`. Written by triggers and actions; drained by the worker.
- `channel_events` — every inbound webhook, raw body, remote event id
  (UNIQUE per channel so a repeat delivery is ignored), signature result,
  `processed_at`, `outcome`.
- `channel_orders` — one remote order: remote id and number, customer
  contact, totals as the channel reported them (items, discount, shipping,
  tax), `status` (`new`, `sale_created`, `needs_attention`, `ignored`),
  `attention_reason`, `sale_id`.
- `channel_order_items` — remote line, the `inventory_item_id` it resolved
  to (or NULL), price, quantity.

**One hook for "left available".** Today nothing central fires when a piece
stops being sellable. Add ONE database trigger on `inventory_items` (status,
`reserved_order_id`, `deleted_at`, quantity) that queues `set_quantity` for
every live listing of that item. Every path that sells or holds a piece is
then covered without touching each path. The plan of 2026-11-13 noted that a
counter sale does not end an eBay listing today; when eBay is de-stubbed it
subscribes to this same hook.

**One function for an incoming order**, `channel_order_ingest()`:
locks the pieces, checks each is still available and in the publish view,
then either creates and completes the sale (`sale_create` →
`sale_complete`, one payment of the store's "Shopify" / "WooCommerce"
payment type) or marks the order `needs_attention`. Never half of each.

## What gets published

A piece is published to a channel only when ALL are true: it is in
`public_catalog_items` (available, priced, not hidden), the channel is
connected, and the piece is switched on for that channel (per piece, with a
bulk action on the inventory list and an optional "publish new pieces
automatically" setting).

Field map (reuse `feed-data.ts`): title, description, price, SKU, photos (the
stable image route), category → product type, metal / karat / weight / stones
→ tags and description, condition. No cost, no consignor, no customer.

## Phases

### C0 — decisions and accounts (Eddy)

UPDATE 2026-12-15: Eddy signed up for a Shopify store to test against:
handle `x71js0-1x` (admin https://admin.shopify.com/store/x71js0-1x, so the
shop domain should be `x71js0-1x.myshopify.com` — confirm in the store's
Settings > Domains). It is a regular store sign-up, not yet confirmed as a
Partner development store: check whether its trial limits test orders. No
app, token or product exists on it yet. No WooCommerce test site yet.

Checked on shopify.dev 2026-12-15: since January 1, 2026 a custom app can no
longer be created inside the store admin (Settings > Apps > Develop apps).
The app is created in the Shopify DEV DASHBOARD and installed on the store;
no permanent token is shown — the app gets its token through an OAuth /
client-credentials flow. So decision 3's "store by store" route is still a
Dev Dashboard app with a real token flow, not a pasted token. The app's
client ID and secret go in Vercel env / the vault, never in a chat or a file
in this repo.

1. Does Eddy's Jewelers itself use Shopify or WooCommerce? If not, which
   store is the pilot? Without a real pilot store this is built against test
   stores only.
2. A Shopify Partner account and a development store. A WooCommerce test
   site.
3. Decisions 1–6 at the end of this file.

### C1 — shared channel layer

1. The tables, the "left available" trigger, `channel_order_ingest()`.
2. The outbox worker: `/api/cron/channel-outbox` (`withCronLog`,
   `CRON_JOBS`, `vercel.json` — rule 66) with retry and backoff, PLUS a
   direct kick after a counter sale so "gone" does not wait for the next run.
   Vercel cron frequency on the current plan decides how short the wait can
   be without the kick: CHECK before promising a number.
3. One interface, `ChannelAdapter` (`upsertProduct`, `setQuantity`,
   `endListing`, `verifyWebhook`, `parseOrder`), with a FAKE adapter so the
   whole flow is unit-tested with no network.
4. Screens: Settings → Integrations → a card per channel (connect, status,
   last error, **Test connection**); inventory list bulk **Publish to…** /
   **Remove from…**; item page Online tab shows each channel's listing and
   last error; `/pos/online-orders` gains channel orders and the **Needs
   attention** list.
5. `sales.channel` gains `shopify`, `woocommerce`. Daily register and sales
   reports show them as their own lines, outside the cash count (as `online`
   does today).
6. Permissions (rule 56): `integrations.channels` (connect, settings) and
   reuse the online-orders permission for the queue.

Done when: with the fake adapter, a counter sale queues quantity 0 within
the same request; a fake order for an available piece becomes a completed
sale; a fake order for a sold piece becomes Needs attention and no sale.

### C2 — Shopify

Checked on shopify.dev on 2026-12-15:
- New public apps must use the GraphQL Admin API only; REST is legacy.
- Expiring offline access tokens are required for new public apps since
  April 1, 2026, and for all public apps from January 1, 2027. Build the
  refresh from day one.
- An IP allowlist is required for public apps, with ASN support for
  serverless hosting. Sol runs on Vercel: work out what Vercel's outbound
  addresses mean for this BEFORE choosing public distribution.
- Inventory writes use `inventorySetQuantities` with compare-and-swap
  (`changeFromQuantity`). Use it: it is exactly the "do not overwrite a
  quantity that changed under you" guard this design needs.

From memory, VERIFY in the docs before building: OAuth install flow and
scopes (products, inventory, orders); webhook HMAC header and topics
(`orders/create`, `orders/cancelled`, `refunds/create`, `products/delete`,
`app/uninstalled`); the three mandatory privacy webhooks for public apps;
how distribution works for an app used by a handful of stores that is not in
the App Store.

Build:
1. Connect: OAuth, tokens in the vault, pick the Shopify location Sol stock
   maps to.
2. Push: product + variant create / update, photos, quantity, end listing
   (set to draft, do not delete — the shop's product page history stays).
3. Webhooks in: `/api/webhooks/shopify`, signature checked, raw body stored
   in `channel_events`, then `channel_order_ingest()`.
4. **Link existing products**: a store that already has products in Shopify
   matches them to Sol pieces by SKU; unmatched ones are listed, not
   guessed.
5. Nightly reconcile: compare live listings with Sol; report drift (a
   product edited or deleted in Shopify, a quantity that does not match).

Done when, on a development store: a piece published from Sol appears with
photos and price; selling it at the counter shows it sold out on the site
without anyone touching Shopify; a Shopify order becomes a completed Sol
sale with the right tax, shipping and discount, outside the cash drawer; the
same webhook delivered twice creates one sale.

### C3 — WooCommerce

Checked on developer.woocommerce.com on 2026-12-15: the current REST API is
v3 (`/wp-json/wc/v3/`); authentication is a consumer key and secret over
HTTPS (Basic auth), generated in WooCommerce → Settings → Advanced → REST
API with read/write permission; a webhooks API exists; WordPress permalinks
must not be "Plain".

From memory, VERIFY: the webhook signature header and how it is computed;
that WooCommerce disables a webhook after repeated failed deliveries.

Build (same adapter interface, so most of C1 is reused):
1. Connect: the shop pastes site address, consumer key and secret. **Test
   connection** checks HTTPS, the API version, write permission and
   permalinks, and says which one failed in plain words.
2. Push: simple products with `manage_stock` on and `stock_quantity`.
3. Orders in: webhook `order.created` / `order.updated`, AND a polling
   fallback every run (orders modified since the last one). These are
   self-hosted sites: webhooks get blocked by security plugins and cheap
   hosts. The poll is what makes it dependable.
4. Link existing products by SKU; nightly reconcile, as Shopify.

Done when: the same four checks as Shopify pass on a test site, and an order
placed while the webhook is switched off still arrives through the poll.

### C4 — Shopify public listing

Only after C2 is live at one real store. App Store review, the privacy
webhooks, the listing page, billing decision (Sol bills the shop itself, not
through Shopify — verify this is allowed for the chosen distribution).

## Must not break

- Pledged collateral and held pieces are never published. The gate is the
  public view, re-checked in `channel_order_ingest()`; the channel is not
  trusted.
- Rule 19: channel sales go through `sale_create` / `sale_complete`. No
  app-side arithmetic on totals.
- Consignment: accrual happens in `sale_complete` as at the counter. A
  channel discount code that takes a consigned piece below its floor price →
  Needs attention, not a sale.
- A banned customer matched by email or phone: the order is already paid, so
  it cannot be refused. It goes to Needs attention for a manager.
- Tax: Sol records the tax the channel collected. It does not recompute it
  and does not push Sol's tax rates to the channel.
- Sol's own store keeps working beside a channel: a piece reserved on
  `/s/<slug>` pushes quantity 0 to Shopify / WooCommerce, and the reverse.
- Storage stays private: channels fetch photos from the stable image route.
- Rule 6 (EN + ES), rule 8 / 10 (tenant + permission), audit on connect,
  disconnect, publish, remove; rule 67 (new guide `shopify-woocommerce.md`,
  `npm run kb`, an assistant lookup for a channel order, What's new).
- Local dev writes to the live shop: database functions are dry-run in a
  rolled-back transaction; channel calls are made only against test stores.

## Not in this build

- Refunds and returns coming back automatically. A refund made in the
  channel shows as Needs attention; staff run the Sol return by hand.
- Two-way product editing (channel → Sol).
- Variants with options (sizes), collections, discount rules pushed from Sol.
- Shipping labels and pushing tracking numbers back to the channel.
- Importing a channel's whole product list as new Sol inventory (see
  decision 4).
- De-stubbing eBay. It gets the "left available" hook for free when done.
- Square, Clover, Etsy, Ecwid.

## Decisions for Eddy

1. **Pilot store.** Which real store connects first, and on which platform?
2. **Shopify first or WooCommerce first?** Recommended: Shopify first
   (larger share of jewelry sites), WooCommerce second (simpler to connect,
   harder to keep dependable).
3. **Shopify distribution.** Public app (review, IP allowlist, privacy
   webhooks; any store can install) or connect store by store without a
   listing at first? Recommended: store by store for the pilot, public
   listing as C4.
4. **A shop that already has 500 products on its site.** Link by SKU only
   (recommended for version one), or also import the unmatched ones as new
   Sol inventory?
5. **Publish new pieces automatically**, or only what staff tick?
   Recommended: staff tick; the automatic setting is there but off.
6. **Price.** Part of the retail module, or a paid add-on per connected
   channel?

## Not verified

- No Shopify or WooCommerce call was made. Everything above is from their
  public docs (items marked "checked") or from memory (marked "VERIFY").
- Whether Vercel's outbound addresses can satisfy Shopify's allowlist rule.
- How often Vercel cron may run on the current plan.
- Whether any current or prospective Sol store uses either platform.
- The reader's model and behaviour (R0).
