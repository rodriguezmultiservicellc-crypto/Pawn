-- ───────────────────────────────────────────────────────────────────────────
-- 0244 — message_kind: 'clienteling_message'
-- ───────────────────────────────────────────────────────────────────────────
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it (same split as 0165 → 0166 and 0236 → 0237).
--
-- 'clienteling_message' is a text or email a salesperson TYPED to a customer
-- from the Sales CRM (phase 3). It has no template: dispatchMessage sends it
-- as written (rule 39 still decides whether it may go at all).

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'clienteling_message';
