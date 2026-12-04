-- 0201 — The shop's data belongs to the shop (Eddy, 2026-12-04, modeled on
-- Luna Azul's Settings → Data): the owner downloads EVERYTHING of the store
-- as one ZIP — a CSV per table and every file — at any time, and a store
-- that is closed (disabled) gets one made for it, which the superadmin hands
-- over. Nothing is ever purged: the records stay (rules 2, 13).
--
-- 1. data_export_jobs: one row per export. RLS on, NO policy — service role
--    after the role check (owner / chain_admin, or superadmin). Written by
--    src/lib/data-export/ only.
-- 2. Private bucket data-exports (<tenant>/<job>.zip): never public, read
--    by a 1-hour signed URL made on click (rule 12).
-- 3. data_export_tables(): the public tables that carry tenant_id — so a
--    table added later is exported without anyone remembering to list it.
--    service_role only (rule 53).
-- No RLS policy touched (rule 1).

CREATE TABLE IF NOT EXISTS public.data_export_jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id),
  requested_by     UUID REFERENCES auth.users(id),
  -- owner_request: Settings → Data. store_closed: the store was disabled.
  reason           TEXT NOT NULL CHECK (reason IN ('owner_request', 'store_closed')),
  status           TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  requested_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  file_path        TEXT,
  file_size_bytes  BIGINT,
  row_count        INTEGER,
  file_count       INTEGER,
  error            TEXT CHECK (error IS NULL OR length(error) <= 2000)
);
CREATE INDEX IF NOT EXISTS idx_data_export_jobs_tenant ON public.data_export_jobs (tenant_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_data_export_jobs_open ON public.data_export_jobs (status) WHERE status IN ('queued', 'running');
-- One export at a time per store.
CREATE UNIQUE INDEX IF NOT EXISTS uq_data_export_jobs_one_open
  ON public.data_export_jobs (tenant_id) WHERE status IN ('queued', 'running');
ALTER TABLE public.data_export_jobs ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public)
VALUES ('data-exports', 'data-exports', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.data_export_tables()
RETURNS TABLE (table_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.table_name::text
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
   WHERE c.table_schema = 'public'
     AND c.column_name = 'tenant_id'
     AND t.table_type = 'BASE TABLE'
   ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION public.data_export_tables() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_export_tables() TO service_role;
