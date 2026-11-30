-- 0144 — Pawn ticket envelope label (Eddy, 2026-11-30): "ask to print the
-- envelope label, a 3×5 label like the repair envelope label".
-- A new label kind 'pawn' (one label per pawn ticket: ticket number +
-- barcode, customer, due date, items). The built-in "Pawn envelope label"
-- prints with no setup; a shop that saves its own copy needs the kind
-- allowed here. No RLS policy touched.

ALTER TABLE public.label_templates DROP CONSTRAINT IF EXISTS label_templates_kind_check;
ALTER TABLE public.label_templates ADD CONSTRAINT label_templates_kind_check
  CHECK (kind IN ('inventory', 'collateral', 'repair', 'pawn'));
