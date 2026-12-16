# Shopify & WooCommerce channels — short plan

Date 2026-12-16. Design (detail): `PLAN-2026-12-15-rfid-and-sales-channels.md`, PART 2 (core idea,
data model, phases C1–C4, must-not-break). This file = decisions + order. Builders write the code.

## Decisions (Eddy, 2026-12-16)
1. **Pilot: Eddy's Jewelers, on the test store `x71js0-1x`** (Eddy, 2026-12-16: "use the test store x71js0-1x"). Was: (the test store `x71js0-1x` Eddy signed up, or the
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
- **C3 WooCommerce**, **C4 Shopify public listing** later.
