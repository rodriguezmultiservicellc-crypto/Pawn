-- 0281 — "Saved a piece online" right away (Eddy, 2026-12-16: "notify me
-- right away for those too").
--
-- A heart from a shopper who IS a customer goes straight onto that customer's
-- wish list (patches/0277 / 0279) — nothing told staff until the next
-- morning's follow-up. The staff layout now shows a banner of the website /
-- online-store wishes added since the person last pressed "Got it" at this
-- store. This column is that moment, per person per store.
--
-- Default now(): existing rows (and every new membership) start "seen up to
-- now", so nothing old floods the banner. Written only by the app's
-- markHeartsSeenAction (service role, after the Sales CRM check, the
-- person's own row). No RLS change.

ALTER TABLE public.user_tenants
  ADD COLUMN IF NOT EXISTS website_wishes_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

COMMENT ON COLUMN public.user_tenants.website_wishes_seen_at IS
  'Website / online-store wishes added after this moment show in the person''s "saved a piece" banner at this store (patches/0281). Set by "Got it".';
