-- 0206 — Staff notes on a layaway, a pawn ticket or a sale (Eddy,
-- 2026-12-07: "need a notes section in layaways, pawns and sales").
--
-- record_notes: one row per note, dated and signed by who wrote it. Its own
-- table, never a column or an event on the record itself: a posted sale is
-- locked, a printed pawn ticket's core fields freeze (rule 14), and
-- loan_events feed every payoff (rule 23) — a note must touch none of that.
--
-- Append-only: a note is never edited. It is REMOVED (deleted_at /
-- deleted_by, once) and stays in the table. Who may write / remove is a
-- permission (customers.record_notes / customers.record_notes_remove,
-- catalog 6), checked by the server actions before they write with the
-- service role. RLS on, NO policy (read through src/lib/notes/server.ts after
-- the guard).

CREATE TABLE IF NOT EXISTS public.record_notes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  record_kind  TEXT NOT NULL CHECK (record_kind IN ('layaway', 'loan', 'sale')),
  record_id    UUID NOT NULL,
  body         TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_by   UUID REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ,
  deleted_by   UUID REFERENCES auth.users(id),
  CONSTRAINT record_notes_removed_by CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_record_notes_record
  ON public.record_notes (tenant_id, record_kind, record_id, created_at DESC);

ALTER TABLE public.record_notes ENABLE ROW LEVEL SECURITY;

-- Never edited, never deleted: the only change is the one-time removal.
CREATE OR REPLACE FUNCTION public.record_notes_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'record_note_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.deleted_at IS NOT NULL
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.record_kind IS DISTINCT FROM OLD.record_kind
     OR NEW.record_id IS DISTINCT FROM OLD.record_id
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'record_note_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_notes_guard ON public.record_notes;
CREATE TRIGGER trg_record_notes_guard
BEFORE UPDATE OR DELETE ON public.record_notes
FOR EACH ROW EXECUTE FUNCTION public.record_notes_guard();

REVOKE ALL ON FUNCTION public.record_notes_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.record_notes FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
