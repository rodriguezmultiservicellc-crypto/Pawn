-- 0269 — "Create my website" (T-4; Eddy, 2026-12-16): what Sol's own website
-- builder (Tocoloro) answered when Sol asked it to build the store's website.
--
-- The button (Settings → Online store → Websites) makes a website through
-- storefront_site_create_builder() (patches/0268, born approved), makes its
-- live token on the server, and sends it ONLY to Tocoloro in
-- POST /api/sol/v1/sites. These columns keep the answer — never the token.
--
-- 1. storefront_sites.builder_result   what the last call ended in:
--      sending          a call is on its way (claims the call: a second press
--                       while it runs is refused; a claim older than 2
--                       minutes is stale — the call times out at 60 s)
--      created / exists 201 / 200 — the website is built (builder_url set)
--      unauthorized | site_suspended | catalog_off | invalid | no_address |
--      rate_limited | sol_unreachable | failed | unexpected
--                       Tocoloro answered with that error (nothing built)
--      no_answer        no answer was read (timeout / network): unknown
--    builder_result_at    when it was set
--    builder_address      live | pending (201 only: pending = the address is
--                         still being wired)
--    builder_url          the website's address Tocoloro answered (https).
--    Builder websites only (CHECK). The hosts are NOT taken from it: the
--    website sets them itself through PUT /site (T-3).
-- 2. ONE builder website per store at a time (unique index on the live
--    ones): a double click on "Create my website" can never make two.
--
-- Written by the service role after requireOwner (src/lib/storefront/
-- builder-server.ts). No function: plain columns, checked by CHECKs.
--
-- Rollback: DROP INDEX storefront_sites_one_builder; ALTER TABLE
-- storefront_sites DROP COLUMN builder_result, DROP COLUMN builder_result_at,
-- DROP COLUMN builder_address, DROP COLUMN builder_url.
-- ============================================================================

ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS builder_result TEXT,
  ADD COLUMN IF NOT EXISTS builder_result_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS builder_address TEXT,
  ADD COLUMN IF NOT EXISTS builder_url TEXT;

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_builder_result_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_builder_result_check CHECK (
    builder_result IS NULL OR (
      origin = 'builder'
      AND builder_result_at IS NOT NULL
      AND builder_result IN ('sending', 'created', 'exists', 'unauthorized', 'site_suspended', 'catalog_off',
                             'invalid', 'no_address', 'rate_limited', 'sol_unreachable', 'failed',
                             'unexpected', 'no_answer')));

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_builder_address_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_builder_address_check CHECK (
    builder_address IS NULL OR (origin = 'builder' AND builder_address IN ('live', 'pending')));

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_builder_url_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_builder_url_check CHECK (
    builder_url IS NULL OR (
      origin = 'builder'
      AND length(builder_url) <= 300
      AND builder_url ~ '^https://[a-z0-9.-]+(/[^#[:space:]]*)?$'));

CREATE UNIQUE INDEX IF NOT EXISTS storefront_sites_one_builder
  ON public.storefront_sites (tenant_id)
  WHERE origin = 'builder' AND deleted_at IS NULL;

NOTIFY pgrst, 'reload schema';
