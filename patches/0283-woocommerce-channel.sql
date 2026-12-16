-- 0283 — Sales channels C3: WooCommerce (Eddy, 2026-12-16: "start
-- WooCommerce C3"; plan docs/superpowers/plans/2026-12-16-shopify-woocommerce.md;
-- design PLAN-2026-12-15-rfid-and-sales-channels.md PART 2 C3; rule 73).
-- C1 (0275) built the shared layer and C2 (0276) the generic functions
-- (channel_event_apply, channel_listings_link, channel_outbox_queue); this
-- adds only what WooCommerce needs. No RLS policy is added or changed.
--
-- 1. sales_channels.shop_domain holds a WooCommerce SITE ADDRESS: https,
--    lower-case host, an optional path (a store under /shop), no port, no
--    query, no trailing slash — the same rule as cleanSiteUrl()
--    (src/lib/channels/woocommerce/config.ts): change both. The unique index
--    sales_channels_domain_live (0276) keeps one site on one Sol shop.
-- 2. sales_channels.orders_polled_at: the order poll's watermark. Self-hosted
--    sites lose webhooks (security plugins, cheap hosts; WooCommerce turns a
--    webhook off after repeated failures), so every few minutes Sol reads the
--    orders MODIFIED after it (/api/cron/channel-poll) and books what it does
--    not have yet — through the same channel_order_ingest().
--
-- The keys (consumer key / secret) and Sol's webhook signing secret are in
-- the Vault (kinds woocommerce_consumer_key, woocommerce_consumer_secret,
-- woocommerce_webhook_secret), never in a table.
--
-- Rollback: ALTER TABLE sales_channels DROP CONSTRAINT
-- sales_channels_woocommerce_site, DROP COLUMN orders_polled_at;

ALTER TABLE public.sales_channels DROP CONSTRAINT IF EXISTS sales_channels_woocommerce_site;
ALTER TABLE public.sales_channels ADD CONSTRAINT sales_channels_woocommerce_site
  CHECK (kind <> 'woocommerce' OR shop_domain IS NULL
         OR shop_domain ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(/[A-Za-z0-9._~%-]+)*$');

ALTER TABLE public.sales_channels
  ADD COLUMN IF NOT EXISTS orders_polled_at timestamptz;
COMMENT ON COLUMN public.sales_channels.orders_polled_at IS
  'WooCommerce: orders modified after this moment are read by the order poll (patches/0283). NULL = from the moment it connected.';
