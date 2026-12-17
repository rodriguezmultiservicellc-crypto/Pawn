-- 0300 — the extra-location add-on (rule 76; Eddy, 2026-12-17: "build the
-- extra location for 69").
--
-- A store's plan includes `feature_limits.max_locations` locations (Chain 3,
-- the other plans 1). A location is an active, not deleted store that is not
-- a chain's head office, counted on the chain HQ (src/lib/saas/plan-locations.ts).
-- Each location above that is the add-on code 'extra_location' on the store's
-- Sol subscription, billed by the same one writer as websites, channels and
-- extra users (syncShopAddons). Its price is set on Admin > Add-ons billing;
-- while it is not set, the plan's number is a hard limit (a new or re-enabled
-- location is refused — no store is ever switched off).
--
-- This patch only lets billing_addon_prices hold the code. No row is
-- inserted: no price = not sold (Eddy saves $69 on the admin page).
--
-- Rollback: delete the 'extra_location' rows of tenant_addon_items and
-- billing_addon_prices, then put back 0291's CHECK.

ALTER TABLE public.billing_addon_prices DROP CONSTRAINT IF EXISTS billing_addon_prices_code_check;
ALTER TABLE public.billing_addon_prices ADD CONSTRAINT billing_addon_prices_code_check
  CHECK (code = 'website' OR code = 'channel' OR code = 'extra_user' OR code = 'extra_location' OR code ~ '^style:[a-z0-9-]{1,40}$');

NOTIFY pgrst, 'reload schema';
