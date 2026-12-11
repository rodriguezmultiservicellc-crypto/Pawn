-- 0233 — How-to videos (Eddy, 2026-12-10: "in Luna Azul there was a link in
-- the menu that took you to how-to videos ... I want the same here", admin at
-- /admin/tutorials; built again here — rule 17).
--
-- Platform content: the superadmin manages YouTube videos on Admin >
-- How-to videos; every staff member watches the PUBLISHED ones on
-- /help/videos (side menu "How-to videos"). One row per video, filed under a
-- topic (the list is TUTORIAL_TOPICS in src/lib/help/tutorials.ts AND the
-- CHECK below — change both). Title EN required, ES optional (blank = the
-- English one shows). Stored as the 11-character YouTube id; the admin may
-- paste any YouTube link (parsed by youtubeId()).
--
-- RLS on, NO policy: read with the service role after requireStaff() /
-- requireSuperAdmin(). Removed with deleted_at (never hard-deleted).

CREATE TABLE IF NOT EXISTS public.tutorial_videos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic          TEXT NOT NULL CHECK (topic IN (
                   'getting_started', 'customers', 'inventory', 'pawn', 'buys',
                   'pos', 'layaways', 'repair', 'reports', 'settings', 'team')),
  title_en       TEXT NOT NULL CHECK (length(btrim(title_en)) BETWEEN 1 AND 160),
  title_es       TEXT CHECK (title_es IS NULL OR length(title_es) <= 160),
  description_en TEXT CHECK (description_en IS NULL OR length(description_en) <= 1000),
  description_es TEXT CHECK (description_es IS NULL OR length(description_es) <= 1000),
  youtube_id     TEXT NOT NULL CHECK (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  sort_order     INTEGER NOT NULL DEFAULT 0,
  is_published   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     UUID REFERENCES auth.users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS tutorial_videos_topic_idx
  ON public.tutorial_videos (topic, sort_order) WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.tutorial_videos_touch()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tutorial_videos_touch ON public.tutorial_videos;
CREATE TRIGGER trg_tutorial_videos_touch
  BEFORE UPDATE ON public.tutorial_videos
  FOR EACH ROW EXECUTE FUNCTION public.tutorial_videos_touch();
REVOKE ALL ON FUNCTION public.tutorial_videos_touch() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.tutorial_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutorial_videos FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
