-- 0272 — The customer portal from the shop's website, phase P1 (Eddy,
-- 2026-12-16; plan docs/superpowers/plans/2026-12-16-portal-on-website.md).
--
-- The feature key `portal_link`: the shop's website may show a "My account"
-- button to Sol's portal, branded for the shop (GET /shop.portal.url,
-- /portal/login?shop=<slug>). Pro and Chain carry it; Basic does not.
-- Read through loadPortalAccess() (src/lib/portal/access-server.ts): a shop
-- whose websites are complimentary (tenants.website_billing_comp, rule 70 —
-- Eddy's Jewelers) gets every portal feature whatever its plan.
--
-- Data only: no table, column, function or policy changes. Each plan gets the
-- key once (a re-run adds nothing).
--
-- Rollback:
--   UPDATE subscription_plans SET features = features - 'portal_link'
--    WHERE code IN ('pro', 'chain');
-- ============================================================================

UPDATE public.subscription_plans
   SET features = features || '["portal_link"]'::JSONB,
       updated_at = now()
 WHERE code IN ('pro', 'chain')
   AND NOT features ? 'portal_link';
