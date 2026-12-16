-- ───────────────────────────────────────────────────────────────────────────
-- 0266 — message_kind: 'storefront_sandbox_verify'
-- ───────────────────────────────────────────────────────────────────────────
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it (same split as 0264 → 0265).
--
-- 'storefront_sandbox_verify' is the platform email with the one-time link a
-- developer opens to get a Storefront API SANDBOX token (patches/0267). Logged
-- against the demo shop, never a real store.

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'storefront_sandbox_verify';
