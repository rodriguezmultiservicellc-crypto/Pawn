-- 0270 — A website's addresses are OPTIONAL (Eddy, 2026-12-16: "how would a
-- regular owner of a store know that" — he was refused for an empty Order
-- page address while adding his website).
--
-- The owner adds a website with its NAME only (+ style and pieces). Its web
-- addresses, order page and product page are set by the website itself
-- through PUT /api/storefront/v1/site (T-3) once it has its token — or typed
-- by the owner under "Advanced". Until then:
--   hosts = '{}' (empty), order_page_template = NULL, product_page_template
--   = NULL. Order messages link to Sol's own order page (orderLinkFor falls
--   back on a NULL template), and POST /checkout refuses every return_url
--   (bad_return_url: no registered host).
--
-- 1. hosts: empty OR storefront_hosts_ok (1-5 valid, distinct — unchanged
--    for a non-empty list).
-- 2. order_page_template: nullable; when set, storefront_template_ok as
--    before (https, on one of the hosts, {token} once) — so it cannot be set
--    without hosts.
-- 3. product_page_template: unchanged (already optional).
-- The CHECK helpers storefront_hosts_ok / storefront_template_ok are NOT
-- changed (cleanSiteAddresses mirrors them for what IS typed).
--
-- Rollback (only once every site has addresses again):
--   ALTER TABLE storefront_sites DROP CONSTRAINT storefront_sites_hosts_check,
--     ADD CONSTRAINT storefront_sites_hosts_check CHECK (storefront_hosts_ok(hosts));
--   ALTER TABLE storefront_sites DROP CONSTRAINT storefront_sites_order_template,
--     ADD CONSTRAINT storefront_sites_order_template CHECK
--       (storefront_template_ok(order_page_template, hosts, '{token}'));
--   ALTER TABLE storefront_sites ALTER COLUMN order_page_template SET NOT NULL;
-- ============================================================================

ALTER TABLE public.storefront_sites ALTER COLUMN order_page_template DROP NOT NULL;

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_hosts_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_hosts_check CHECK (cardinality(hosts) = 0 OR public.storefront_hosts_ok(hosts));

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_order_template;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_order_template CHECK (
    order_page_template IS NULL OR public.storefront_template_ok(order_page_template, hosts, '{token}'));

NOTIFY pgrst, 'reload schema';
