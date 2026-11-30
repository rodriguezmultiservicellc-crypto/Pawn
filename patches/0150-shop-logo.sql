-- ───────────────────────────────────────────────────────────────────────────
-- 0150 — The shop's logo, on every customer document (Eddy, 2026-11-30:
--        "company logos are not in any invoice")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0149. Append-only.
--
-- tenants.logo_url existed (the public store and the customer links read
-- it) but nothing ever set it, and no printed document used it.
--
--   brand-assets            PRIVATE bucket (rule 12). One logo per shop at
--                           brand-assets/<tenant_id>/logo-<uuid>.<png|jpg>.
--                           NO storage policy: written and read only by the
--                           service role, after the role check (Settings →
--                           General: owner / chain_admin).
--   tenants.logo_path       that object's path. NULL = no logo.
--   tenants.logo_url        now set by the app to /api/shop-logo/<tenant_id>?v=<n>
--                           — a route that serves THAT shop's logo (its public
--                           brand, already on its public store page), so the
--                           bucket itself is never public.
--
-- Printed documents (receipts, repair tickets, quotes, buy receipts,
-- appraisals, pawn payment receipts) read the file with the service role and
-- embed it. The legal pawn / purchase ticket is the state form: no logo.
--
-- No RLS policy touched.
-- Rollback:
--   ALTER TABLE tenants DROP COLUMN IF EXISTS logo_path;
--   DELETE FROM storage.objects WHERE bucket_id = 'brand-assets';
--   DELETE FROM storage.buckets WHERE id = 'brand-assets';
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('brand-assets', 'brand-assets', FALSE, 1048576, ARRAY['image/png', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS logo_path TEXT;

COMMENT ON COLUMN public.tenants.logo_path IS
  'The shop''s logo in the private brand-assets bucket (<tenant_id>/logo-<uuid>.<ext>). NULL = none. '
  'Printed documents embed it; logo_url points at /api/shop-logo/<tenant_id> for public pages.';

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- END 0150-shop-logo.sql
-- ============================================================================
