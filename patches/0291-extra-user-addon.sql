-- 0291 — the extra-user add-on (rule 76; Eddy, 2026-12-17: "build the user
-- billing control").
--
-- A store's plan includes `feature_limits.max_users` plan users (active staff;
-- never the phone locked to quick intake, portal customers, inactive members
-- or Sol's superadmin — src/lib/saas/plan-users.ts). Each user above that is
-- the add-on code 'extra_user' on the store's Sol subscription, billed by the
-- same one writer as websites and channels (syncShopAddons). Its price is set
-- on Admin > Websites billing; while it is not set, the plan's number is a
-- hard limit (a new user is refused — nobody is ever switched off).
--
-- This patch only lets billing_addon_prices hold the code (tenant_addon_items
-- references it). No row is inserted: no price = not sold.
--
-- Rollback: delete the 'extra_user' rows of tenant_addon_items and
-- billing_addon_prices, then put back 0275's CHECK.

ALTER TABLE public.billing_addon_prices DROP CONSTRAINT IF EXISTS billing_addon_prices_code_check;
ALTER TABLE public.billing_addon_prices ADD CONSTRAINT billing_addon_prices_code_check
  CHECK (code = 'website' OR code = 'channel' OR code = 'extra_user' OR code ~ '^style:[a-z0-9-]{1,40}$');

NOTIFY pgrst, 'reload schema';
