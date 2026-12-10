-- 0226 — A person who can only use Repair quick intake (Eddy, 2026-12-10:
-- "a user ... always logged in ... for the phone only for the repair
-- /repair/quick").
--
--   user_tenants.quick_intake_only   set by the owner on the employee page.
--     The app sends this person to /repair/quick from every staff page
--     (proxy + staff layout) and refuses every role check
--     (requireRoleInTenant), so a phone left signed in shows nothing but
--     the intake. Their permissions come from their role as usual
--     ('repair.quick_intake').
--
-- user_tenants is written only with the service role (its one policy is
-- SELECT), so the person cannot clear the flag themselves. No RLS policy is
-- added or changed.

ALTER TABLE public.user_tenants
  ADD COLUMN IF NOT EXISTS quick_intake_only BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.user_tenants.quick_intake_only IS
  'Quick intake only (patches/0226): this person opens nothing but /repair/quick at this shop.';

NOTIFY pgrst, 'reload schema';
