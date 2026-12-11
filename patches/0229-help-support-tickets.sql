-- 0229 — Help & updates: "Report a problem" tickets + "What's new" seen
-- (Eddy, 2026-12-10: "every employee, build it"; modeled on Luna Azul's
-- /support, built again here — rule 17, nothing shared).
--
-- A staff member (permission 'help.report_problem', every role by default)
-- files a ticket from Help & updates; the platform operator (superadmin)
-- answers it on Admin > Tickets. Each ticket is a thread of messages.
--
--   support_tickets              one problem. Status / unread flags only
--                                 change; what was reported never does.
--   support_ticket_messages      the replies. Append-only (trigger).
--   support_ticket_attachments   screenshots, private bucket
--                                 `support-attachments`
--                                 (<tenant>/<ticket>/<uuid>.<ext>).
--
-- All three: RLS ON, NO policy. Read and written with the service role
-- after the app's check (requirePermission / requireSuperAdmin) — a person
-- sees only the tickets THEY filed; the superadmin sees all.
--
-- profiles.whats_new_seen = the newest "What's new" entry the person has
-- seen (the entries live in code: src/lib/help/whats-new.ts). The side menu
-- shows a dot on Help & updates while there is a newer one.

ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'support_ticket';

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS whats_new_seen TEXT;
COMMENT ON COLUMN public.profiles.whats_new_seen IS
  'Newest What''s new entry id this person has seen (src/lib/help/whats-new.ts). NULL = none (0229).';

-- ── Tickets ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref              BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id),
  created_by       UUID NOT NULL REFERENCES auth.users(id),
  category         TEXT NOT NULL CHECK (category IN ('bug', 'question', 'billing', 'feature', 'other')),
  severity         TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('low', 'normal', 'high')),
  subject          TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 200),
  description      TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 5000),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  page_url         TEXT CHECK (page_url IS NULL OR length(page_url) <= 500),
  app_version      TEXT CHECK (app_version IS NULL OR length(app_version) <= 64),
  user_agent       TEXT CHECK (user_agent IS NULL OR length(user_agent) <= 400),
  reporter_role    TEXT,
  -- The other side wrote something the person has not opened yet.
  reporter_unread  BOOLEAN NOT NULL DEFAULT FALSE,
  admin_unread     BOOLEAN NOT NULL DEFAULT TRUE,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_tickets_reporter_idx ON public.support_tickets (created_by, last_activity_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON public.support_tickets (status, last_activity_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_idx ON public.support_tickets (tenant_id);

-- What was reported is frozen; only the workflow columns move.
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
DROP TRIGGER IF EXISTS trg_support_tickets_guard ON public.support_tickets;
CREATE TRIGGER trg_support_tickets_guard
  BEFORE UPDATE OR DELETE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_tickets_guard();

-- ── Messages ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   UUID NOT NULL REFERENCES public.support_tickets(id),
  author_id   UUID NOT NULL REFERENCES auth.users(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('reporter', 'admin')),
  body        TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
  ON public.support_ticket_messages (ticket_id, created_at);

CREATE OR REPLACE FUNCTION public.support_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'support_append_only' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS trg_support_ticket_messages_append_only ON public.support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_append_only
  BEFORE UPDATE OR DELETE ON public.support_ticket_messages
  FOR EACH ROW EXECUTE FUNCTION public.support_append_only();

-- ── Screenshots ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_ticket_attachments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id  UUID NOT NULL REFERENCES public.support_tickets(id),
  -- NULL = attached to the ticket's first description.
  message_id UUID REFERENCES public.support_ticket_messages(id),
  path       TEXT NOT NULL UNIQUE,
  mime       TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 4194304),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_ticket_attachments_ticket_idx
  ON public.support_ticket_attachments (ticket_id);
DROP TRIGGER IF EXISTS trg_support_ticket_attachments_append_only ON public.support_ticket_attachments;
CREATE TRIGGER trg_support_ticket_attachments_append_only
  BEFORE UPDATE OR DELETE ON public.support_ticket_attachments
  FOR EACH ROW EXECUTE FUNCTION public.support_append_only();

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_attachments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_tickets, public.support_ticket_messages, public.support_ticket_attachments
  FROM anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('support-attachments', 'support-attachments', FALSE, 4194304,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON FUNCTION public.support_tickets_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_append_only() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
