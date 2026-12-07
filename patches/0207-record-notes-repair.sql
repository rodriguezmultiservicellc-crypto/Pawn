-- 0207 — Staff notes on repair tickets too (Eddy, 2026-12-07: "add notes to
-- repair tickets too"). record_notes (patches/0206) takes record_kind
-- 'repair'. The repair page's old one-line note field (an event on the
-- ticket's timeline, refused once the ticket locked) is replaced by the
-- Notes section; notes already written stay on the timeline.

ALTER TABLE public.record_notes DROP CONSTRAINT IF EXISTS record_notes_record_kind_check;
ALTER TABLE public.record_notes ADD CONSTRAINT record_notes_record_kind_check
  CHECK (record_kind IN ('layaway', 'loan', 'sale', 'repair'));

NOTIFY pgrst, 'reload schema';
