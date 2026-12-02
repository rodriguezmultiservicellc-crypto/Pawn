-- 0186 — Pawn "Pay together" (several tickets of one customer, patches/0112)
-- on the card reader (Eddy, 2026-12-02: "build pawn pay together on the
-- reader too").
--
-- reader_charges (0184 / 0185) gets a fourth kind, 'loan_group_payment':
-- the request is the tickets [{loan_id, amount, periods, new_due_date}] of
-- one customer (customer_id); booked = the visit's loan_events.payment_group_id
-- (booked_payment_group_id). The payments are priced and written by the app
-- (planPayment → commitPayment, rule 25), so no database function changes.
--
-- No RLS policy is added or changed (rule 1).

ALTER TABLE public.reader_charges DROP CONSTRAINT IF EXISTS reader_charges_kind_check;
ALTER TABLE public.reader_charges ADD CONSTRAINT reader_charges_kind_check
  CHECK (kind IN ('loan_payment', 'layaway_payment', 'layaway_group_payment', 'loan_group_payment'));

ALTER TABLE public.reader_charges DROP CONSTRAINT IF EXISTS reader_charges_target;
ALTER TABLE public.reader_charges ADD CONSTRAINT reader_charges_target CHECK (
  (kind = 'loan_payment'          AND loan_id IS NOT NULL AND layaway_id IS NULL AND customer_id IS NULL) OR
  (kind = 'layaway_payment'       AND layaway_id IS NOT NULL AND loan_id IS NULL AND customer_id IS NULL) OR
  (kind IN ('layaway_group_payment', 'loan_group_payment')
                                  AND customer_id IS NOT NULL AND loan_id IS NULL AND layaway_id IS NULL)
);

NOTIFY pgrst, 'reload schema';
