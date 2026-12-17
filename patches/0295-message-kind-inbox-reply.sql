-- 0295 — message_kind: 'inbox_reply'
--
-- A text a person at the shop TYPED in the text inbox, answering a customer
-- (two-way texting, patches/0296). Sent as written through
-- dispatchInboxReply (src/lib/comms/dispatch.ts) — it has no template.
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it.

ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'inbox_reply';
