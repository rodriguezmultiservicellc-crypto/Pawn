-- 0171 — Sales CRM for Sol Pawn's own prospects (Eddy, 2026-12-01: "add a
-- button that adds the lead to a CRM leads manager — sales dates, calls,
-- dates flyers sent, any contact, anything a reputable leads CRM has").
--
-- PLATFORM data like sunbiz_leads (0169): the shops Sol Pawn sells to, not
-- a shop's customers. No tenant_id. RLS enabled with NO policy — only the
-- service-role client, after requireSuperAdmin(). No existing policy is
-- added or changed (rule 1).
--
--   crm_leads       one prospect (company + contact, stage, owner, value,
--                   next follow-up). From a Sunbiz lead ("Add to CRM",
--                   sunbiz_lead_id, one CRM lead per Sunbiz lead) or typed.
--   crm_activities  the timeline: calls, emails, texts, flyers, mailers,
--                   visits, meetings, demos, notes, the sale, stage changes.
--                   Never edited; a mistake is removed with deleted_at.
--   crm_tasks       follow-ups with a due time, done or not.
-- Money NUMERIC(18,4) (rule 11).

CREATE TABLE IF NOT EXISTS public.crm_leads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sunbiz_lead_id       UUID UNIQUE REFERENCES public.sunbiz_leads(id) ON DELETE SET NULL,
  company_name         TEXT NOT NULL CHECK (length(btrim(company_name)) BETWEEN 1 AND 200),
  contact_name         TEXT CHECK (contact_name IS NULL OR length(contact_name) <= 120),
  contact_title        TEXT CHECK (contact_title IS NULL OR length(contact_title) <= 80),
  phone                TEXT CHECK (phone IS NULL OR length(phone) <= 40),
  email                TEXT CHECK (email IS NULL OR length(email) <= 200),
  website              TEXT CHECK (website IS NULL OR length(website) <= 300),
  address              TEXT CHECK (address IS NULL OR length(address) <= 300),
  city                 TEXT CHECK (city IS NULL OR length(city) <= 100),
  state                TEXT CHECK (state IS NULL OR length(state) <= 40),
  zip                  TEXT CHECK (zip IS NULL OR length(zip) <= 20),
  source               TEXT NOT NULL DEFAULT 'manual'
                       CHECK (source IN ('sunbiz', 'manual', 'referral', 'walk_in', 'trade_show', 'website', 'other')),
  stage                TEXT NOT NULL DEFAULT 'new'
                       CHECK (stage IN ('new', 'contacted', 'qualified', 'demo', 'proposal', 'negotiation', 'won', 'lost')),
  stage_changed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  priority             TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  owner_id             UUID REFERENCES auth.users(id),
  estimated_value      NUMERIC(18,4) CHECK (estimated_value IS NULL OR estimated_value >= 0),
  expected_close_date  DATE,
  next_follow_up_at    TIMESTAMPTZ,
  won_at               DATE,
  won_amount           NUMERIC(18,4) CHECK (won_amount IS NULL OR won_amount >= 0),
  lost_reason          TEXT CHECK (lost_reason IS NULL OR length(lost_reason) <= 500),
  do_not_contact       BOOLEAN NOT NULL DEFAULT FALSE,
  tags                 TEXT[] NOT NULL DEFAULT '{}',
  notes                TEXT CHECK (notes IS NULL OR length(notes) <= 8000),
  created_by           UUID REFERENCES auth.users(id),
  updated_by           UUID REFERENCES auth.users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON public.crm_leads (stage) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_follow_up ON public.crm_leads (next_follow_up_at) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.crm_activities (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id       UUID NOT NULL REFERENCES public.crm_leads(id),
  kind          TEXT NOT NULL CHECK (kind IN (
                  'call', 'email', 'text', 'flyer', 'mailer', 'visit', 'meeting', 'demo',
                  'note', 'sale', 'stage_change')),
  direction     TEXT CHECK (direction IS NULL OR direction IN ('outbound', 'inbound')),
  outcome       TEXT CHECK (outcome IS NULL OR outcome IN (
                  'connected', 'voicemail', 'no_answer', 'busy', 'wrong_number',
                  'interested', 'not_interested', 'callback', 'sent', 'delivered', 'returned')),
  subject       TEXT CHECK (subject IS NULL OR length(subject) <= 200),
  body          TEXT CHECK (body IS NULL OR length(body) <= 8000),
  occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_min  INTEGER CHECK (duration_min IS NULL OR duration_min BETWEEN 0 AND 1440),
  amount        NUMERIC(18,4) CHECK (amount IS NULL OR amount >= 0),
  from_stage    TEXT,
  to_stage      TEXT,
  created_by    UUID REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  deleted_by    UUID REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_activities_lead ON public.crm_activities (lead_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id      UUID NOT NULL REFERENCES public.crm_leads(id),
  title        TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  due_at       TIMESTAMPTZ NOT NULL,
  assigned_to  UUID REFERENCES auth.users(id),
  done_at      TIMESTAMPTZ,
  done_by      UUID REFERENCES auth.users(id),
  created_by   UUID REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_open ON public.crm_tasks (due_at) WHERE done_at IS NULL AND deleted_at IS NULL;

ALTER TABLE public.crm_leads      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tasks      ENABLE ROW LEVEL SECURITY;
