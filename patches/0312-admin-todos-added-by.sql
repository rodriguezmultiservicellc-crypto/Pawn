-- 0312 — Admin > To-do: who added an item (Eddy, 2026-12-17: "I want it
-- visible to you too — instead of me asking you what's next, you'll put
-- things to do there and read it when progress is resumed").
--
--   added_by_kind   'admin'  = written by a person on Admin > To-do
--                   'claude' = written by the Claude session working on Sol
--                              (scripts/todos.mjs add)
-- The list is read at every session resume (scripts/todos.mjs list).
--
-- Rollback: ALTER TABLE public.admin_todos DROP COLUMN added_by_kind.

ALTER TABLE public.admin_todos
  ADD COLUMN IF NOT EXISTS added_by_kind text NOT NULL DEFAULT 'admin'
    CHECK (added_by_kind IN ('admin', 'claude'));

NOTIFY pgrst, 'reload schema';
