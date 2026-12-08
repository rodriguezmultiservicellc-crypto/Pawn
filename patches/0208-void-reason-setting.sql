-- 0208 — Voids without a reason (Eddy, 2026-12-08: "lets put 2 options:
-- first, the store doesn't need a reason to void; and for the stores that
-- have it active, give certain users like an owner or a certain manager to
-- not put a reason — a sale, an item, a pawn etc., everywhere voids need a
-- reason").
--
--   settings.void_reason_required  TRUE (the default, as before) = every
--     void / cancel / delete asks a reason. FALSE = the reason is optional
--     for everyone at that shop.
--   While it is TRUE, the permission 'settings.void_without_reason'
--   (src/lib/permissions/catalog.ts; owner / chain_admin always, managers
--   when given) makes it optional for that person.
--
-- A void with no reason typed keeps the text "No reason given" (the
-- database's own checks — layaway_payment_void, vendor_payment_void — still
-- see a reason); a delete keeps deleted_reason NULL (its CHECK allows it).
-- Written by the owner on Settings > General. Not copied by
-- tenant_copy_setup (its column list is explicit, rule 51).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS void_reason_required BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.settings.void_reason_required IS
  'TRUE: voids / cancels / deletes ask a reason (people with settings.void_without_reason may skip it). FALSE: the reason is optional at this shop. patches/0208.';

NOTIFY pgrst, 'reload schema';
