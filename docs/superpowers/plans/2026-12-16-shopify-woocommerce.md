# Shopify & WooCommerce channels — short plan

Date 2026-12-16. Design (detail): `PLAN-2026-12-15-rfid-and-sales-channels.md`, PART 2 (core idea,
data model, phases C1–C4, must-not-break). This file = decisions + order. Builders write the code.

## Decisions (Eddy, 2026-12-16)
1. **Pilot: Eddy's Jewelers Corp. (9ada0b10) on the Shopify store `mtcrvv-be` ("My Store"), connected 2026-12-16** — the app "Sol Jewelry Suite" lives in that store's own Dev Dashboard organization (custom app, no review); `x71js0-1x` was dropped (another Shopify account). Before: (Eddy, 2026-12-16: "use the test store x71js0-1x"). Was: (the test store `x71js0-1x` Eddy signed up, or the
   real one — confirm before C2 goes live) connects first.
2. **Shopify first**, WooCommerce second.
3. **Existing products: link by SKU only.** Matches link; the rest are listed for staff, never guessed,
   never imported.
4. **Price: a paid add-on per connected channel**, like websites (rule 70): one more add-on code
   (e.g. `channel`) × connected channels, priced on Admin; Eddy's Jewelers complimentary (its existing
   comp). Same billing writer (`syncShopAddons`), no proration.
5. Defaults taken (not asked): Shopify connects store by store (a Dev Dashboard app with a real token
   flow, not the App Store — public listing is C4); publishing is per piece by staff tick, the
   "publish new pieces automatically" setting exists but is OFF.
6. Sol is the master (stock, price, text, photos pushed out; channel edits overwritten). A channel
   order becomes a Sol sale through `sale_create` / `sale_complete` only; a piece no longer available
   → Needs attention, never a sale. "Gone" pushed within seconds through the outbox.

## Order
- **C1 shared layer** (no network): tables (sales_channels, channel_listings, channel_outbox,
  channel_events, channel_orders, channel_order_items — RLS on, NO policy), the ONE "left
  available" trigger on inventory_items, `channel_order_ingest()`, outbox worker cron (rule 66) +
  direct kick after a counter sale, `ChannelAdapter` with a FAKE adapter, screens (Settings →
  Integrations card per channel, inventory bulk Publish to / Remove from, item page listings,
  Online orders: channel orders + Needs attention), `sales.channel` gains shopify / woocommerce
  (reports + daily register outside the cash count), permission `integrations.channels`, billing
  add-on code.
- **C2 Shopify** — needs from Eddy: a Shopify Dev Dashboard app (client id + secret on Vercel), the
  store domain. GraphQL Admin API only, expiring offline tokens with refresh from day one,
  `inventorySetQuantities` compare-and-swap, webhooks with HMAC, link by SKU, nightly reconcile.
  **Built 2026-12-16 (patches/0276, rule 73's Shopify bullets).** Eddy's setup steps are in the C2
  report (Dev Dashboard app, App URL `<app>/api/channels/shopify/launch`, redirect
  `<app>/api/channels/shopify/callback`, scopes write_products, write_inventory, read_locations,
  read_orders, write_publications; env SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET).
  **TODO (Eddy decides): multi-unit pieces.** Today every Sol PIECE is its own Shopify product at
  quantity 1 / 0, even when several pieces are "the same item" (rule 62's `same_item_key`). Open
  question: push ONE product per item with the grouped count ("Qty available") instead? That changes
  linking (one Shopify variant ↔ many pieces), the order booking (which piece a line takes) and the
  compare-and-swap base. Not coded — decide before C4.
  **Open before go-live:** custom apps installed on a store OUTSIDE the app owner's organization
  need an IP allowlist (Dev Dashboard → Settings → IP allowlist; Vercel has no static IPs → the
  ASN option) — required for new installs from 2026-11-20 and all installs from 2027-01-01.
  Distribution beyond one store (custom distribution = one store / one Plus org) is C4.
- **C3 WooCommerce — built 2026-12-16 (patches/0283, rule 73's WooCommerce bullets).** Not yet tried against a real WooCommerce site: Eddy needs a test site (any WordPress + WooCommerce on https, permalinks not Plain, a Read/Write REST key).
- **C4 Shopify public listing** later.
