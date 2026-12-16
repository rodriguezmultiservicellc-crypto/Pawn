-- ───────────────────────────────────────────────────────────────────────────
-- 0264 — message_kind: 'storefront_site_approval'
-- ───────────────────────────────────────────────────────────────────────────
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it (same split as 0244 → 0245).
--
-- 'storefront_site_approval' is the platform email that tells a shop's owner
-- Sol approved or declined their website going live (patches/0265).

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'storefront_site_approval';
