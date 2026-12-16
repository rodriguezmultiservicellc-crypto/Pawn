-- 0260 — Storefront API v1: the website registers its own webhook (Eddy,
-- 2026-12-16: "the system should be able to connect everything itself" — the
-- website registers its webhook, Eddy copies nothing; Tocoloro S-5).
--
-- PUT /api/storefront/v1/webhook saves the address on the token's site and
-- answers a NEW signing secret (Vault, never stored here); DELETE clears it.
-- Settings → Online store → Websites keeps its own box, editable by the owner.
--
-- 1. storefront_sites.webhook_set_by: who set the address now on file —
--    'owner' (Settings) or 'site' (the website, through the API). NULL exactly
--    when there is no address (CHECK). Rows with an address today were set on
--    Settings: 'owner'. Written only by src/lib/storefront/webhook-server.ts.
--    No trigger fires on it (the style / pieces triggers are UPDATE OF their
--    own columns).
--
-- Rollback: ALTER TABLE storefront_sites DROP CONSTRAINT
-- storefront_sites_webhook_set_by_pair, DROP COLUMN webhook_set_by.
-- ============================================================================

ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS webhook_set_by TEXT
    CONSTRAINT storefront_sites_webhook_set_by CHECK (webhook_set_by IN ('owner', 'site'));

-- A deleted site is frozen (storefront_sites_guard refuses any update): it is
-- left as it is, and the pair rule holds for live sites only.
UPDATE public.storefront_sites SET webhook_set_by = 'owner'
 WHERE webhook_url IS NOT NULL AND webhook_set_by IS NULL AND deleted_at IS NULL;

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_webhook_set_by_pair;
ALTER TABLE public.storefront_sites ADD CONSTRAINT storefront_sites_webhook_set_by_pair
  CHECK (deleted_at IS NOT NULL OR (webhook_url IS NULL) = (webhook_set_by IS NULL));

NOTIFY pgrst, 'reload schema';
