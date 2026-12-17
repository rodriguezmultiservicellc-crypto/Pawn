-- 0293 — each store's personal "review on our website" link (Promotional
-- 2027, rule 76; Tocoloro's reviews API, channel T-11, 2026-12-17).
--
-- Tocoloro makes a NEW link every time it is asked and kills the earlier
-- one, so Sol keeps ONE link per store here and asks again only near its
-- expiry (src/lib/saas/website-review-server.ts, the only writer — service
-- role). Platform data about a store: RLS on, NO policy. Not in the data
-- export (spec.ts EXCLUDED_TABLES): it is Sol's, not the store's.
--
-- Rollback: DROP TABLE public.promo_review_invites.

CREATE TABLE IF NOT EXISTS public.promo_review_invites (
  tenant_id   uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  url         text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  expires_at  timestamptz NOT NULL,
  locale      text NOT NULL CHECK (locale IN ('en', 'es')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promo_review_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.promo_review_invites FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
