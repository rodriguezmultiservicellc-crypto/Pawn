-- 0274 — Storefront API: drop the two overloads 0259 kept without a site
-- (Eddy, 2026-12-16: the app that sends p_site_id has been live for hours).
--
-- 0259 kept 0253's storefront_items_page / storefront_quote WITHOUT p_site_id
-- only for the app deployed before it; they failed closed once any live site
-- of the shop showed less than 'all'. Every caller now sends the calling site
-- (src/lib/storefront/reads-server.ts → storefront_items_page(p_site_id, …),
-- checkout-server.ts → storefront_quote(p_site_id, …)), and no database
-- function calls either one (pg_proc.prosrc checked 2026-12-16).
-- storefront_reserve and storefront_sold_item never had a site-less version.
--
-- Dropped:
--   storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC,
--                         TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER)
--   storefront_quote(UUID, TEXT[], TEXT, TEXT)
-- Kept (unchanged): the p_site_id versions of both.
--
-- Rollback: re-run the two "OLD" functions of 0259 (sections 3 and 4) and
-- their REVOKE / GRANT lines.
-- ============================================================================

DROP FUNCTION IF EXISTS public.storefront_items_page(
  UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.storefront_quote(UUID, TEXT[], TEXT, TEXT);

NOTIFY pgrst, 'reload schema';
