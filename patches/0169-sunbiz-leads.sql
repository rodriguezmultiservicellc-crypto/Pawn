-- 0169 — Sunbiz leads: new Florida business filings whose name matches the
-- platform's keywords (pawn, jewelry, gold…), for the superadmin to sell
-- Sol Pawn to (Eddy, 2026-12-01: "the same as Luna Azul's leads section").
--
-- Source: the Florida Division of Corporations public SFTP daily corporate
-- files (yyyymmddc.txt, fixed-width) — read by src/lib/sunbiz/ once a day
-- (/api/cron/sunbiz-sync) or on "Sync now".
--
-- PLATFORM data, not a shop's: no tenant_id. RLS enabled with NO policy —
-- only the service-role client reads or writes, after requireSuperAdmin().
-- No existing policy is added or changed (rule 1).

CREATE TABLE IF NOT EXISTS public.sunbiz_leads (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sunbiz document number: one lead per entity, however often it re-files
  -- (reinstatements show up in the daily files too).
  doc_number         TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  status_code        TEXT,
  filing_type        TEXT,
  principal_address  TEXT,
  principal_city     TEXT,
  principal_state    TEXT,
  principal_zip      TEXT,
  mailing_address    TEXT,
  mailing_city       TEXT,
  file_date          DATE,
  source_file        TEXT NOT NULL,
  matched_keywords   TEXT[] NOT NULL DEFAULT '{}',
  lead_status        TEXT NOT NULL DEFAULT 'new'
                     CHECK (lead_status IN ('new', 'contacted', 'converted', 'dismissed')),
  notes              TEXT CHECK (notes IS NULL OR length(notes) <= 4000),
  updated_by         UUID REFERENCES auth.users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sunbiz_leads_created ON public.sunbiz_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sunbiz_leads_status ON public.sunbiz_leads (lead_status);

-- One row per daily file read: the sync skips files already here, so missed
-- days are caught up and a re-run never reads a file twice.
CREATE TABLE IF NOT EXISTS public.sunbiz_processed_files (
  filename        TEXT PRIMARY KEY,
  processed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  records_count   INTEGER NOT NULL DEFAULT 0,
  matched_count   INTEGER NOT NULL DEFAULT 0,
  inserted_count  INTEGER NOT NULL DEFAULT 0
);

-- The one settings row: which catalog keywords are on, extra plain-text
-- terms, and the first day of files to read (the server keeps ~4.5 years).
CREATE TABLE IF NOT EXISTS public.sunbiz_lead_settings (
  id               BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enabled_labels   TEXT[] NOT NULL DEFAULT ARRAY['pawn', 'jewelry', 'joyeria', 'empeno'],
  custom_terms     TEXT[] NOT NULL DEFAULT '{}',
  sync_start_date  DATE NOT NULL DEFAULT DATE '2026-11-01'
                   CHECK (sync_start_date >= DATE '2022-01-01'),
  updated_by       UUID REFERENCES auth.users(id),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.sunbiz_lead_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.sunbiz_leads           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sunbiz_processed_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sunbiz_lead_settings   ENABLE ROW LEVEL SECURITY;
