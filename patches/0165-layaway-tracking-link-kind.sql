-- 0165 — message_kind 'layaway_tracking_link' (Eddy, 2026-12-01: "theres a
-- customer link in pawn but there is none in layaways").
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it, and 0166 seeds templates of this kind.

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'layaway_tracking_link';
