-- patches/0280 — Automatic follow-up when a customer hearts a piece on the
-- shop's website or Sol's online store (Eddy, 2026-12-16, "2 and then 1"):
-- rule 'website_heart' (RULE_KEYS in src/lib/clienteling/auto-followups.ts —
-- change all three lists). It fires the day it happens, like 'wishlist', so it
-- has no days. Occasion key `heart:<wish id>`: one follow-up per heart.

BEGIN;

ALTER TABLE public.clienteling_rules DROP CONSTRAINT IF EXISTS clienteling_rules_rule_key_check;
ALTER TABLE public.clienteling_rules ADD CONSTRAINT clienteling_rules_rule_key_check
  CHECK (rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                      'layaway_paid', 'wishlist', 'opportunity_stalled', 'website_heart'));
ALTER TABLE public.clienteling_rules DROP CONSTRAINT IF EXISTS clienteling_rules_days;
ALTER TABLE public.clienteling_rules ADD CONSTRAINT clienteling_rules_days
  CHECK ((rule_key IN ('wishlist', 'website_heart')) = (offset_days IS NULL));

ALTER TABLE public.customer_followups DROP CONSTRAINT IF EXISTS customer_followups_rule_key;
ALTER TABLE public.customer_followups ADD CONSTRAINT customer_followups_rule_key
  CHECK (rule_key IS NULL OR rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                                          'layaway_paid', 'wishlist', 'opportunity_stalled', 'website_heart'));

COMMIT;
NOTIFY pgrst, 'reload schema';
