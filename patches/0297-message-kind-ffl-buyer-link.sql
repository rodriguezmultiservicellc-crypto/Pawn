-- 0297 — message_kind: 'ffl_buyer_link'
--
-- The email that carries a firearm buyer's check-in link (patches/0298): the
-- buyer enters their own identifying details before the visit. Built by the
-- server (fixed words EN / ES + the link), sent through dispatchMessage as a
-- server-written message — it has no template. Its own patch: a new enum
-- value cannot be used in the transaction that adds it.

ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'ffl_buyer_link';
