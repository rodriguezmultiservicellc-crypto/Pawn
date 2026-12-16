-- 0256 — Storefront API v1: the website's style, chosen in Sol (Eddy,
-- 2026-12-15: "i want to select the site template like noir in the manage
-- website").
--
-- The website builder (Tocoloro) has three store styles, each in three
-- colors. The shop picks one on Settings → Online store → Websites; the
-- website reads it in GET /api/storefront/v1/shop as
-- "site": { "style", "color" } for the calling token's site (both always
-- set). The column of the color is style_variation; the API and the code
-- call it color, as Tocoloro does.
--
-- 1. storefront_sites.style + style_variation, NOT NULL, default luxe / noir.
--    The CHECK lists the 9 pairs — also STYLE_PAIRS in
--    src/lib/storefront/styles.ts: change both.
-- 2. A change of either sends shop.changed to THAT site only (when it has a
--    webhook): AFTER UPDATE OF style, style_variation, row level (one site
--    per write), WHEN the pair moved. Like every ping trigger (0254 / 0255)
--    the whole body is caught → WARNING: a ping never fails the write.
--    storefront_sites_guard (0253) is unchanged: a live site's style may
--    change, a deleted site stays frozen.
--
-- Rollback: DROP TRIGGER trg_storefront_site_style_events ON
-- storefront_sites; DROP FUNCTION storefront_site_style_events(); ALTER
-- TABLE storefront_sites DROP CONSTRAINT storefront_sites_style, DROP COLUMN
-- style_variation, DROP COLUMN style.
-- ============================================================================

-- 1. The columns ------------------------------------------------------------------
ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS style TEXT NOT NULL DEFAULT 'luxe',
  ADD COLUMN IF NOT EXISTS style_variation TEXT NOT NULL DEFAULT 'noir';

-- Also STYLE_PAIRS in src/lib/storefront/styles.ts — change both.
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_style;
ALTER TABLE public.storefront_sites ADD CONSTRAINT storefront_sites_style CHECK (
  (style, style_variation) IN (
    ('luxe', 'noir'), ('luxe', 'ivory'), ('luxe', 'emerald'),
    ('modern', 'white'), ('modern', 'sand'), ('modern', 'mist'),
    ('deals', 'classic'), ('deals', 'royal'), ('deals', 'green')));

-- 2. The ping ---------------------------------------------------------------------
-- storefront_enqueue (0255) writes only for a live site with a webhook, and
-- folds into a shop.changed already waiting for that site.
CREATE OR REPLACE FUNCTION public.storefront_site_style_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM storefront_enqueue(NEW.tenant_id, 'shop.changed', 'shop', '{}'::JSONB, NEW.id);
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_site_style_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_site_style_events ON public.storefront_sites;
CREATE TRIGGER trg_storefront_site_style_events
  AFTER UPDATE OF style, style_variation ON public.storefront_sites
  FOR EACH ROW
  WHEN (OLD.style IS DISTINCT FROM NEW.style OR OLD.style_variation IS DISTINCT FROM NEW.style_variation)
  EXECUTE FUNCTION public.storefront_site_style_events();

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_site_style_events() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
