-- ───────────────────────────────────────────────────────────────────────────
-- 0167 — TikTok and Instagram links on an inventory item (Eddy, 2026-12-01:
--        "can we add tiktok links to the inventory and instagram")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0166. No RLS policy touched.
--
-- One link per network: the post / video that shows this piece. Optional.
-- Only an https link on that network's own site (tiktok.com / instagram.com
-- or a subdomain such as vm.tiktok.com) — the CHECK keeps any other address
-- out of the column, whatever writes it. The app checks the same first, to
-- give a translated error.
--
-- Rollback:
--   ALTER TABLE public.inventory_items
--     DROP CONSTRAINT IF EXISTS inventory_items_tiktok_url_check,
--     DROP CONSTRAINT IF EXISTS inventory_items_instagram_url_check,
--     DROP COLUMN IF EXISTS tiktok_url,
--     DROP COLUMN IF EXISTS instagram_url;
-- ============================================================================

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS tiktok_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS instagram_url TEXT NULL;

ALTER TABLE public.inventory_items
  DROP CONSTRAINT IF EXISTS inventory_items_tiktok_url_check,
  ADD CONSTRAINT inventory_items_tiktok_url_check CHECK (
    tiktok_url IS NULL
    OR (length(tiktok_url) <= 500 AND tiktok_url ~* '^https://([a-z0-9-]+\.)*tiktok\.com(/[^[:space:]]*)?$')
  ),
  DROP CONSTRAINT IF EXISTS inventory_items_instagram_url_check,
  ADD CONSTRAINT inventory_items_instagram_url_check CHECK (
    instagram_url IS NULL
    OR (length(instagram_url) <= 500 AND instagram_url ~* '^https://([a-z0-9-]+\.)*instagram\.com(/[^[:space:]]*)?$')
  );

COMMENT ON COLUMN public.inventory_items.tiktok_url IS
  'https link to the TikTok post / video showing this piece (patches/0167).';
COMMENT ON COLUMN public.inventory_items.instagram_url IS
  'https link to the Instagram post / reel showing this piece (patches/0167).';
