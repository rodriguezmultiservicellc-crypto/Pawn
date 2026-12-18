-- 0311 — Admin > To-do (Eddy, 2026-12-17: "a todo list for features to build
-- in the admin so I can write things we want to get done and we'll go
-- through it").
--
--   admin_todos   Sol's own list of things to build: a title, notes, an area
--                 (free text: "Pawn", "POS"…), a priority and a status. Platform
--                 data — no tenant. Removed with deleted_at, never deleted.
--                 done_at is stamped by the trigger when the status becomes
--                 'done' (cleared when it leaves it).
--
-- The value lists are src/lib/admin/todos.ts AND the CHECKs here — change both.
-- RLS on, NO policy: service role after requireSuperAdmin().
--
-- Rollback: DROP TABLE public.admin_todos; DROP FUNCTION public.admin_todos_touch().

CREATE TABLE IF NOT EXISTS public.admin_todos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  notes       text CHECK (notes IS NULL OR length(notes) <= 5000),
  area        text CHECK (area IS NULL OR length(btrim(area)) BETWEEN 1 AND 60),
  priority    text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'planned', 'in_progress', 'done', 'dropped')),
  done_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES auth.users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES auth.users(id),
  deleted_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_admin_todos_live ON public.admin_todos (status, created_at) WHERE deleted_at IS NULL;
ALTER TABLE public.admin_todos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_todos FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_todos_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'admin_todo_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'admin_todo_frozen' USING ERRCODE = 'P0001';
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NEW.status = 'done' THEN
    NEW.done_at := CASE WHEN TG_OP = 'UPDATE' AND OLD.status = 'done' THEN OLD.done_at ELSE now() END;
  ELSE
    NEW.done_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_todos_touch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_admin_todos_touch ON public.admin_todos;
CREATE TRIGGER trg_admin_todos_touch
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_todos
  FOR EACH ROW EXECUTE FUNCTION public.admin_todos_touch();

NOTIFY pgrst, 'reload schema';
