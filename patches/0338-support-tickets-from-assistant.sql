-- 0338: a problem report the ASSISTANT filed (Eddy, 2026-12-19: a clerk could
-- not save a repair ticket and did not know why — "can the user ask the
-- assistant … the assistant … determines what is wrong and if it can't find a
-- problem then create a ticket?").
--
-- The assistant reads what is on the person's screen (as text: the fields,
-- what is in them, the greyed-out buttons, the messages). When it cannot
-- find the cause it files a "Report a problem" ticket FOR the person, with
-- that reading attached, so Sol sees what the person was looking at.
--
--   source                     'form' (the person filled Report a problem) |
--                              'assistant' (filed by the assistant for them)
--   assistant_conversation_id  the chat it came from — ONE report per chat
--                              (unique index), so a retry never files two
--   screen_text                what was on the screen (never emailed; shown
--                              to Sol on Admin > Tickets and to the reporter)
--
-- All three are part of what was reported: frozen by the guard like the
-- description. Additive only; the code running today sets none of them
-- (the defaults keep every existing insert working).

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'assistant')),
  ADD COLUMN IF NOT EXISTS assistant_conversation_id UUID REFERENCES public.assistant_conversations(id),
  ADD COLUMN IF NOT EXISTS screen_text TEXT CHECK (screen_text IS NULL OR length(screen_text) <= 12000);
ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_assistant_source;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_assistant_source CHECK (assistant_conversation_id IS NULL OR source = 'assistant');
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_assistant_conversation
  ON public.support_tickets (assistant_conversation_id) WHERE assistant_conversation_id IS NOT NULL;
-- "How many did the assistant file for this person today?" (the daily limit).
CREATE INDEX IF NOT EXISTS support_tickets_assistant_idx
  ON public.support_tickets (created_by, created_at DESC) WHERE source = 'assistant';

CREATE OR REPLACE FUNCTION public.support_tickets_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'support_ticket_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.ref IS DISTINCT FROM OLD.ref
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.severity IS DISTINCT FROM OLD.severity
     OR NEW.subject IS DISTINCT FROM OLD.subject
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.page_url IS DISTINCT FROM OLD.page_url
     OR NEW.app_version IS DISTINCT FROM OLD.app_version
     OR NEW.user_agent IS DISTINCT FROM OLD.user_agent
     OR NEW.reporter_role IS DISTINCT FROM OLD.reporter_role
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.assistant_conversation_id IS DISTINCT FROM OLD.assistant_conversation_id
     OR NEW.screen_text IS DISTINCT FROM OLD.screen_text
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'support_ticket_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := NOW();
  IF NEW.status IN ('resolved', 'closed') AND OLD.status NOT IN ('resolved', 'closed') THEN
    NEW.resolved_at := NOW();
  ELSIF NEW.status IN ('open', 'in_progress') THEN
    NEW.resolved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.support_tickets_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
