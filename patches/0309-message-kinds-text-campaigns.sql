-- 0309 — message_kind values for text campaigns (patches/0310).
--
--   'campaign_text'          one text of a store's campaign to one customer,
--                            sent as written through dispatchCampaignText
--                            (src/lib/comms/dispatch.ts) — no template.
--   'saas_text_credit_low'   Sol → the store's owners: the text credit balance
--                            fell under the store's low-balance line.
--
-- Its own patch: a new enum value cannot be used in the transaction that
-- adds it.

ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'campaign_text';
ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'saas_text_credit_low';
