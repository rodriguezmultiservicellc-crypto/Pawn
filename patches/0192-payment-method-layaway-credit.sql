-- 0192 — A payment type for money MOVED from one layaway to another (Eddy,
-- 2026-12-03: "a customer has 2 layaways and doesn't want one of them … move
-- the credit of the payments from one layaway to the other, and in some cases
-- have a fee for cancelling the other layaway").
--
-- 'layaway_credit' is not money that came in or went out of a drawer: it is
-- the customer's own payments, moved. It is NOT a drawer tender (DRAWER_TENDERS
-- leaves it out, like store_credit), never a choice on a payment screen
-- (paymentMethodSchema leaves it out), and written ONLY by layaway_cancel_move()
-- (patches/0193). Its own file: a new enum value cannot be used in the same
-- transaction that adds it.

ALTER TYPE payment_method ADD VALUE IF NOT EXISTS 'layaway_credit';
