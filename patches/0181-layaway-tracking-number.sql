-- 0181 — A layaway's tracking number (Eddy, 2026-12-02: "an external
-- tracking number like the envelope number where the layaway is").
--
-- layaways.tracking_number is the shop's own label for where the layaway's
-- pieces are kept (the envelope number). Typed when the layaway is opened
-- (New sale > Layaway) or later on the layaway page; shown and searchable on
-- the Layaways list. Free text, up to 40 characters, trimmed; NULL = none.
-- NOT unique: one customer's layaways may share an envelope.
--
-- Not money and not a legal record: it never reaches the customer's page,
-- the sales reports or the drawer. Written by staff through the existing
-- layaways RLS (no policy changed, rule 1); every change is audited by the
-- app.

ALTER TABLE public.layaways
  ADD COLUMN IF NOT EXISTS tracking_number TEXT NULL;

ALTER TABLE public.layaways
  DROP CONSTRAINT IF EXISTS layaways_tracking_number_shape;
ALTER TABLE public.layaways
  ADD CONSTRAINT layaways_tracking_number_shape CHECK (
    tracking_number IS NULL
    OR (length(tracking_number) BETWEEN 1 AND 40 AND tracking_number = btrim(tracking_number))
  );

CREATE INDEX IF NOT EXISTS layaways_tracking_number_idx
  ON public.layaways (tenant_id, lower(tracking_number))
  WHERE tracking_number IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN public.layaways.tracking_number IS
  'The shop''s own tracking number for the layaway (e.g. the envelope it is kept in). Free text, not unique, internal only.';
