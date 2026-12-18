-- 0319 — Where the AI agent transfers a caller who asks for a person
-- (Eddy, 2026-12-18: "how can I change that number"). Until now the
-- transfer_to_store tool rang the store's own phone (tenants.phone). Once the
-- store forwards that line to the AI number, a transfer there would ring the
-- AI again — so the transfer number is its own setting. NULL = the store's
-- phone, as before. Admin > Tenants > the store > Modules; it reaches Retell
-- with "Save and send to Retell". Never the AI number itself (a loop).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS retell_transfer_number text
    CHECK (retell_transfer_number IS NULL OR retell_transfer_number ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT tenants_retell_transfer_not_ai
    CHECK (retell_transfer_number IS NULL OR retell_number IS NULL OR retell_transfer_number <> retell_number);

NOTIFY pgrst, 'reload schema';
