-- 0234 — System health (Eddy, 2026-12-10: "create your version" of Luna
-- Azul's /admin/health).
--
--   cron_runs     one row per call of a scheduled job (src/app/api/cron/*),
--                 written by withCronLog() (src/lib/cron/log.ts): when, how
--                 long, the HTTP status it answered, a short error. Before this
--                 nothing recorded whether a job ran. Kept 14 days (the daily
--                 health check removes older rows — a log, not a record).
--   health_runs   one row per checkup (the daily cron, or "Run a checkup now"
--                 on Admin > System health): how many checks were critical /
--                 warning and every result. Emailed to Sol Pawn's contact
--                 when something is critical.
--
-- Platform data: no tenant_id. RLS on, NO policy — service role only, after
-- requireSuperAdmin() or the cron secret.

CREATE TABLE IF NOT EXISTS public.cron_runs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job         TEXT NOT NULL CHECK (length(job) BETWEEN 1 AND 80),
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  http_status INTEGER,
  ok          BOOLEAN,
  duration_ms INTEGER,
  error       TEXT CHECK (error IS NULL OR length(error) <= 500)
);
CREATE INDEX IF NOT EXISTS cron_runs_job_idx ON public.cron_runs (job, started_at DESC);
CREATE INDEX IF NOT EXISTS cron_runs_started_idx ON public.cron_runs (started_at);

CREATE TABLE IF NOT EXISTS public.health_runs (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ran_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  source   TEXT NOT NULL CHECK (source IN ('cron', 'manual')),
  critical INTEGER NOT NULL DEFAULT 0,
  warning  INTEGER NOT NULL DEFAULT 0,
  results  JSONB NOT NULL,
  alerted  BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS health_runs_ran_idx ON public.health_runs (ran_at DESC);

ALTER TABLE public.cron_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cron_runs, public.health_runs FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
