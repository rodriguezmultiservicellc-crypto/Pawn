-- 0235 — The assistant: an in-app help chat for staff (Eddy, 2026-12-10:
-- "a chat bot like the one in luna azul but better"; built again here —
-- rule 17).
--
-- It answers "how do I…" from the user guides in docs/user-guides (compiled
-- into the app — NOT a table), may look up this store's own records the way
-- the header search does, and never writes anything to a store's books.
-- What IS stored:
--   tenants.has_assistant     the per-store switch (Admin > Assistant; off
--                             by default — every answer costs Sol Pawn money)
--   assistant_conversations   one chat of one person at one store
--   assistant_messages        every question and answer, with what the
--                             answer used (guides, lookups), what it cost
--                             (tokens), whether the assistant said it could
--                             not answer (`unanswered`, + what was missing)
--                             and the person's thumbs up / down
--   assistant_kb_entries      extra knowledge the superadmin adds between
--                             releases (platform-wide, no tenant_id)
-- The model, the daily cap per store and the memory length live in
-- platform_settings 'assistant' (src/lib/assistant/config.ts).
--
-- All three tables: RLS on, NO policy — the service role, after the
-- permission check ('help.assistant') or requireSuperAdmin().
-- A message is never edited or deleted: only its feedback and its review
-- stamp may change (trigger).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_assistant BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.assistant_conversations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id),
  user_id             UUID NOT NULL REFERENCES auth.users(id),
  lang                TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'es')),
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_conversations_user_idx
  ON public.assistant_conversations (user_id, tenant_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.assistant_messages (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id     UUID NOT NULL REFERENCES public.assistant_conversations(id),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id),
  role                TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content             TEXT NOT NULL CHECK (length(content) <= 12000),
  -- The page the person was on when they asked (a path on this site).
  page_path           TEXT CHECK (page_path IS NULL OR length(page_path) <= 200),
  -- What the answer used.
  guides_read         TEXT[] NOT NULL DEFAULT '{}',
  tools_used          TEXT[] NOT NULL DEFAULT '{}',
  -- The assistant said it could not answer, and what it was missing.
  unanswered          BOOLEAN NOT NULL DEFAULT FALSE,
  missing_topic       TEXT CHECK (missing_topic IS NULL OR length(missing_topic) <= 500),
  -- What it cost.
  model               TEXT,
  input_tokens        INTEGER NOT NULL DEFAULT 0,
  output_tokens       INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens   INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens  INTEGER NOT NULL DEFAULT 0,
  -- The person's verdict on an answer: 1 helped, -1 did not.
  feedback            SMALLINT CHECK (feedback IN (-1, 1)),
  feedback_at         TIMESTAMPTZ,
  -- The superadmin looked at it (Admin > Assistant).
  reviewed_at         TIMESTAMPTZ,
  reviewed_by         UUID REFERENCES auth.users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_messages_conversation_idx
  ON public.assistant_messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS assistant_messages_tenant_day_idx
  ON public.assistant_messages (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS assistant_messages_review_idx
  ON public.assistant_messages (created_at DESC)
  WHERE role = 'assistant' AND reviewed_at IS NULL AND (unanswered OR feedback = -1);

CREATE OR REPLACE FUNCTION public.assistant_messages_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'assistant_messages_append_only';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.page_path IS DISTINCT FROM OLD.page_path
     OR NEW.guides_read IS DISTINCT FROM OLD.guides_read
     OR NEW.tools_used IS DISTINCT FROM OLD.tools_used
     OR NEW.unanswered IS DISTINCT FROM OLD.unanswered
     OR NEW.missing_topic IS DISTINCT FROM OLD.missing_topic
     OR NEW.model IS DISTINCT FROM OLD.model
     OR NEW.input_tokens IS DISTINCT FROM OLD.input_tokens
     OR NEW.output_tokens IS DISTINCT FROM OLD.output_tokens
     OR NEW.cache_read_tokens IS DISTINCT FROM OLD.cache_read_tokens
     OR NEW.cache_write_tokens IS DISTINCT FROM OLD.cache_write_tokens
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'assistant_messages_append_only';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_assistant_messages_guard ON public.assistant_messages;
CREATE TRIGGER trg_assistant_messages_guard
  BEFORE UPDATE OR DELETE ON public.assistant_messages
  FOR EACH ROW EXECUTE FUNCTION public.assistant_messages_guard();
REVOKE ALL ON FUNCTION public.assistant_messages_guard() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.assistant_kb_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  body        TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 6000),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_by  UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION public.assistant_kb_entries_touch()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_assistant_kb_entries_touch ON public.assistant_kb_entries;
CREATE TRIGGER trg_assistant_kb_entries_touch
  BEFORE UPDATE ON public.assistant_kb_entries
  FOR EACH ROW EXECUTE FUNCTION public.assistant_kb_entries_touch();
REVOKE ALL ON FUNCTION public.assistant_kb_entries_touch() FROM PUBLIC, anon, authenticated;

-- What the assistant cost, by store and day (Admin > Assistant > Usage).
-- 200,000+ rows one day: summed in the database, never read whole.
CREATE OR REPLACE FUNCTION public.assistant_usage(p_since TIMESTAMPTZ)
RETURNS TABLE (
  tenant_id UUID,
  model TEXT,
  answers BIGINT,
  unanswered BIGINT,
  thumbs_up BIGINT,
  thumbs_down BIGINT,
  input_tokens BIGINT,
  output_tokens BIGINT,
  cache_read_tokens BIGINT,
  cache_write_tokens BIGINT
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT m.tenant_id, m.model,
         count(*),
         count(*) FILTER (WHERE m.unanswered),
         count(*) FILTER (WHERE m.feedback = 1),
         count(*) FILTER (WHERE m.feedback = -1),
         coalesce(sum(m.input_tokens), 0), coalesce(sum(m.output_tokens), 0),
         coalesce(sum(m.cache_read_tokens), 0), coalesce(sum(m.cache_write_tokens), 0)
  FROM assistant_messages m
  WHERE m.role = 'assistant' AND m.created_at >= p_since
  GROUP BY m.tenant_id, m.model
$$;
REVOKE ALL ON FUNCTION public.assistant_usage(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_usage(TIMESTAMPTZ) TO service_role;

ALTER TABLE public.assistant_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_kb_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_conversations FROM anon, authenticated;
REVOKE ALL ON public.assistant_messages FROM anon, authenticated;
REVOKE ALL ON public.assistant_kb_entries FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
