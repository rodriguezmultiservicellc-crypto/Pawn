-- 0183 — A shop's OWN Stripe account takes online payments too (Eddy,
-- 2026-12-02: "Eddy's Jewelers has its own Stripe account").
--
-- Until now settings.stripe_charge_mode = 'own_key' (0087) ran only the
-- counter's card reader; online payments (pawn payoff and layaway links,
-- the website store, live sale) needed a Connect account. Now they run on
-- the shop's own account as well:
--
--   stripe_own_account_id          the account (acct_…) the saved own key
--                                  belongs to — read from Stripe when the
--                                  key is saved. Online sessions record it,
--                                  and the shop's webhook checks it.
--   stripe_own_webhook_endpoint_id the webhook endpoint Sol Pawn created ON
--                                  that account for
--                                  /api/stripe/webhook/shop/<tenant_id>; its
--                                  signing secret is the tenant's Vault
--                                  secret 'stripe_webhook_secret'. NULL = no
--                                  endpoint → online payments stay off (a
--                                  payment nobody would record is never
--                                  offered).
--
-- Both are written only by the card-reader settings actions (service role,
-- after requireOwner). settings RLS unchanged (rule 1). Account-specific:
-- NOT added to tenant_copy_setup's column list (0176).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS stripe_own_account_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_own_webhook_endpoint_id TEXT NULL;

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_stripe_own_account_id_shape;
ALTER TABLE public.settings
  ADD CONSTRAINT settings_stripe_own_account_id_shape CHECK (
    stripe_own_account_id IS NULL OR stripe_own_account_id ~ '^acct_[A-Za-z0-9]+$'
  );
ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_stripe_own_webhook_endpoint_id_shape;
ALTER TABLE public.settings
  ADD CONSTRAINT settings_stripe_own_webhook_endpoint_id_shape CHECK (
    stripe_own_webhook_endpoint_id IS NULL OR stripe_own_webhook_endpoint_id ~ '^we_[A-Za-z0-9]+$'
  );

COMMENT ON COLUMN public.settings.stripe_own_account_id IS
  'own_key mode: the Stripe account (acct_…) the shop''s own key belongs to. Online sessions record it; the shop webhook checks it.';
COMMENT ON COLUMN public.settings.stripe_own_webhook_endpoint_id IS
  'own_key mode: the webhook endpoint Sol Pawn created on the shop''s account (/api/stripe/webhook/shop/<tenant>). NULL = online payments off.';
