-- ───────────────────────────────────────────────────────────────────────────
-- 0236 — message_kind: 'repair_quote'
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0235.
--
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it, and 0237 seeds templates of this kind (same split as 0165 → 0166).
--
-- 'repair_quote' is the message "Request approval" on a repair ticket sends
-- the customer (Eddy, 2026-12-11: the button only changed the status).

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'repair_quote';
