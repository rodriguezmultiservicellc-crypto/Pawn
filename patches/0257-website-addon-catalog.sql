-- 0257 — Websites add-on: the style catalog from Tocoloro, add-on prices, the
-- complimentary switch (plan docs/superpowers/plans/2026-12-16-website-addon-billing.md;
-- Eddy, 2026-12-15: "go with your recommendations").
--
-- 1. The style catalog, cached from Tocoloro's file (TOCOLORO_STYLE_CATALOG_URL,
--    src/lib/storefront/style-catalog-server.ts):
--    - storefront_style_catalog: ONE row (id = 1) — the version applied, when,
--      from where, the ETag, the last failed fetch.
--    - storefront_styles / storefront_style_colors: one row per style / color,
--      `removed_at` when the file stops listing it (kept: sites on it keep it).
--      The CHECKs mirror parseStyleCatalog (src/lib/storefront/style-catalog.ts)
--      — change both.
--    - Seeded with the 9 pairs Tocoloro published on 2026-12-15 (version
--      b64a21e1fdff), so everything works before the first fetch.
--    - Written ONLY by storefront_style_catalog_apply() (one transaction:
--      upsert, mark what the file left out removed, bring back what it lists
--      again). A failed fetch only writes last_error / last_error_at.
-- 2. storefront_sites: the CHECK storefront_sites_style (0256) is replaced by
--    the trigger trg_storefront_sites_style_in_catalog — a NEW site, or a
--    CHANGED (style, color), must be a live pair of the catalog; an unchanged
--    pair (even a removed one) is left alone, so a site on a removed style
--    keeps it and still saves its name. Leaving a removed style is one-way.
--    + billing_suspended_at (the subscription ended; set / cleared by the
--    billing webhook, a later task).
-- 3. billing_addon_prices: Sol's price of the website ('website') and of each
--    premium style ('style:<slug>'), numeric(18,4) whole cents (rule 11),
--    with the Stripe product and the monthly + yearly (12×) price ids.
--    tenant_addon_items: what Sol last put on the shop's Stripe subscription.
-- 4. tenants.website_billing_comp (+ _reason / _by / _at): websites are
--    complimentary for that store — written ONLY by tenant_website_comp_set()
--    (guard trigger, flag app.website_comp_write), audited; _by NULL = the
--    system. Eddy's Jewelers (9ada0b10) is set here (plan answer 1).
--
-- All new tables: RLS on, NO policy (service role after requireSuperAdmin /
-- the owner check). Functions locked FROM PUBLIC, anon, authenticated (rule 53).
--
-- Rollback: DROP TRIGGER trg_storefront_sites_style_in_catalog ON
-- storefront_sites; DROP TRIGGER trg_tenants_website_comp_guard ON tenants;
-- DROP FUNCTION storefront_sites_style_in_catalog(), tenants_website_comp_guard(),
-- tenant_website_comp_set(UUID, BOOLEAN, TEXT, UUID),
-- storefront_style_catalog_apply(JSONB, TEXT, TEXT, TEXT); DROP TABLE
-- tenant_addon_items, billing_addon_prices, storefront_style_colors,
-- storefront_styles, storefront_style_catalog; ALTER TABLE tenants DROP COLUMN
-- website_billing_comp, website_billing_comp_reason, website_billing_comp_by,
-- website_billing_comp_at; ALTER TABLE storefront_sites DROP COLUMN
-- billing_suspended_at; re-add 0256's CHECK.
-- ============================================================================

-- 1. The catalog --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_style_catalog (
  id            SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  version       TEXT NOT NULL CHECK (length(btrim(version)) BETWEEN 1 AND 100),
  -- When a file was last APPLIED (NULL = only the seed so far).
  fetched_at    TIMESTAMPTZ,
  -- When Tocoloro last answered (200 applied or 304 not modified).
  checked_at    TIMESTAMPTZ,
  source_url    TEXT,
  etag          TEXT CHECK (etag IS NULL OR length(etag) <= 200),
  last_error    TEXT CHECK (last_error IS NULL OR length(last_error) <= 500),
  last_error_at TIMESTAMPTZ,
  CONSTRAINT storefront_style_catalog_error CHECK ((last_error IS NULL) = (last_error_at IS NULL))
);
ALTER TABLE public.storefront_style_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_style_catalog FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.storefront_styles (
  slug              TEXT PRIMARY KEY CHECK (slug ~ '^[a-z0-9-]{1,40}$'),
  name_en           TEXT NOT NULL CHECK (length(name_en) BETWEEN 1 AND 60),
  name_es           TEXT CHECK (name_es IS NULL OR length(name_es) BETWEEN 1 AND 60),
  description_en    TEXT CHECK (description_en IS NULL OR length(description_en) BETWEEN 1 AND 400),
  description_es    TEXT CHECK (description_es IS NULL OR length(description_es) BETWEEN 1 AND 400),
  preview_image_url TEXT CHECK (preview_image_url IS NULL OR (preview_image_url ~ '^https://' AND length(preview_image_url) <= 500)),
  demo_url          TEXT CHECK (demo_url IS NULL OR (demo_url ~ '^https://' AND length(demo_url) <= 500)),
  premium_hint      BOOLEAN NOT NULL DEFAULT FALSE,
  sort              INTEGER NOT NULL DEFAULT 0,
  removed_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.storefront_styles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_styles FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.storefront_style_colors (
  style_slug TEXT NOT NULL REFERENCES public.storefront_styles(slug),
  slug       TEXT NOT NULL CHECK (slug ~ '^[a-z0-9-]{1,40}$'),
  name_en    TEXT NOT NULL CHECK (length(name_en) BETWEEN 1 AND 60),
  name_es    TEXT CHECK (name_es IS NULL OR length(name_es) BETWEEN 1 AND 60),
  -- [background, accent]
  swatch     TEXT[] NOT NULL CHECK (
    cardinality(swatch) = 2 AND swatch[1] ~ '^#[0-9a-f]{6}$' AND swatch[2] ~ '^#[0-9a-f]{6}$'),
  sort       INTEGER NOT NULL DEFAULT 0,
  removed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (style_slug, slug)
);
ALTER TABLE public.storefront_style_colors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_style_colors FROM anon, authenticated;

-- The seed: Tocoloro's file of 2026-12-15 (also src/lib/storefront/style-catalog.fixture.json
-- and STYLE_PAIRS in styles.ts — styles.test.ts checks the 9 pairs).
INSERT INTO public.storefront_style_catalog (id, version) VALUES (1, 'seed-0257')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.storefront_styles
  (slug, name_en, name_es, description_en, description_es, preview_image_url, demo_url, premium_hint, sort)
VALUES
  ('luxe', 'Luxe', 'Luxe',
   'Dark and quiet: serif type, soft gold and photos framed in an arch.',
   'Oscuro y sereno: letra con serifa, dorado suave y fotos enmarcadas en un arco.',
   'https://soljewelrysuite.com/templates/sol/demos/luxe.webp', 'https://luxe.soljewelrysuite.com', FALSE, 0),
  ('modern', 'Modern', 'Modern',
   'Light and clean: lots of white space, one simple typeface and big rounded photos.',
   'Claro y limpio: mucho espacio en blanco, una sola letra sencilla y fotos grandes redondeadas.',
   'https://soljewelrysuite.com/templates/sol/demos/modern.webp', 'https://modern.soljewelrysuite.com', FALSE, 1),
  ('deals', 'Deals', 'Deals',
   'Bold and loud: heavy type, a strong brand color, prices first, and buy, sell and loan up front.',
   'Fuerte y llamativo: letra gruesa, un color de marca intenso, los precios primero, y comprar, vender y empeñar al frente.',
   'https://soljewelrysuite.com/templates/sol/demos/deals.webp', 'https://deals.soljewelrysuite.com', FALSE, 2)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.storefront_style_colors (style_slug, slug, name_en, name_es, swatch, sort) VALUES
  ('luxe', 'noir', 'Noir', 'Negro', ARRAY['#0b0a09', '#c8a35a'], 0),
  ('luxe', 'ivory', 'Ivory', 'Marfil', ARRAY['#f7f3ec', '#9c7733'], 1),
  ('luxe', 'emerald', 'Emerald', 'Esmeralda', ARRAY['#0c1f19', '#c9a45c'], 2),
  ('modern', 'white', 'White', 'Blanco', ARRAY['#ffffff', '#0c0a09'], 0),
  ('modern', 'sand', 'Sand', 'Arena', ARRAY['#faf6f0', '#b5532d'], 1),
  ('modern', 'mist', 'Mist', 'Neblina', ARRAY['#f7f9fb', '#2b5fd9'], 2),
  ('deals', 'classic', 'Classic', 'Clásico', ARRAY['#ffd400', '#e10600'], 0),
  ('deals', 'royal', 'Royal', 'Real', ARRAY['#1747d4', '#ffd400'], 1),
  ('deals', 'green', 'Green', 'Verde', ARRAY['#0f8a3c', '#ffd400'], 2)
ON CONFLICT (style_slug, slug) DO NOTHING;

-- The ONE writer of the catalog. p_styles = catalogForDatabase() (style-catalog.ts):
-- [{ slug, name_en, name_es, description_en, description_es, premium,
--    preview_image_url, demo_url, sort, colors: [{ slug, name_en, name_es, swatch, sort }] }].
CREATE OR REPLACE FUNCTION public.storefront_style_catalog_apply(
  p_styles     JSONB,
  p_version    TEXT,
  p_source_url TEXT,
  p_etag       TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_styles_removed  INTEGER;
  v_colors_removed  INTEGER;
  v_styles          INTEGER;
  v_colors          INTEGER;
BEGIN
  IF p_styles IS NULL OR jsonb_typeof(p_styles) <> 'array' OR jsonb_array_length(p_styles) = 0 THEN
    RAISE EXCEPTION 'style_catalog_empty' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_styles) > 50 THEN
    RAISE EXCEPTION 'style_catalog_too_big' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_styles) s
             WHERE jsonb_typeof(s->'colors') IS DISTINCT FROM 'array'
                OR jsonb_array_length(s->'colors') NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'style_catalog_bad_colors' USING ERRCODE = 'P0001';
  END IF;

  -- One apply at a time.
  PERFORM 1 FROM storefront_style_catalog WHERE id = 1 FOR UPDATE;

  INSERT INTO storefront_styles AS t
    (slug, name_en, name_es, description_en, description_es, preview_image_url, demo_url, premium_hint, sort, removed_at, updated_at)
  SELECT s->>'slug', s->>'name_en', s->>'name_es', s->>'description_en', s->>'description_es',
         s->>'preview_image_url', s->>'demo_url', COALESCE((s->>'premium')::BOOLEAN, FALSE),
         COALESCE((s->>'sort')::INTEGER, 0), NULL, now()
    FROM jsonb_array_elements(p_styles) s
  ON CONFLICT (slug) DO UPDATE SET
    name_en = EXCLUDED.name_en, name_es = EXCLUDED.name_es,
    description_en = EXCLUDED.description_en, description_es = EXCLUDED.description_es,
    preview_image_url = EXCLUDED.preview_image_url, demo_url = EXCLUDED.demo_url,
    premium_hint = EXCLUDED.premium_hint, sort = EXCLUDED.sort, removed_at = NULL, updated_at = now();
  GET DIAGNOSTICS v_styles = ROW_COUNT;

  INSERT INTO storefront_style_colors AS t (style_slug, slug, name_en, name_es, swatch, sort, removed_at, updated_at)
  SELECT s->>'slug', c->>'slug', c->>'name_en', c->>'name_es',
         ARRAY(SELECT jsonb_array_elements_text(c->'swatch')),
         COALESCE((c->>'sort')::INTEGER, 0), NULL, now()
    FROM jsonb_array_elements(p_styles) s, jsonb_array_elements(s->'colors') c
  ON CONFLICT (style_slug, slug) DO UPDATE SET
    name_en = EXCLUDED.name_en, name_es = EXCLUDED.name_es, swatch = EXCLUDED.swatch,
    sort = EXCLUDED.sort, removed_at = NULL, updated_at = now();
  GET DIAGNOSTICS v_colors = ROW_COUNT;

  -- What the file no longer lists: removed, kept (sites on it keep it).
  UPDATE storefront_styles SET removed_at = now(), updated_at = now()
   WHERE removed_at IS NULL
     AND slug NOT IN (SELECT s->>'slug' FROM jsonb_array_elements(p_styles) s);
  GET DIAGNOSTICS v_styles_removed = ROW_COUNT;

  UPDATE storefront_style_colors SET removed_at = now(), updated_at = now()
   WHERE removed_at IS NULL
     AND (style_slug, slug) NOT IN (
       SELECT s->>'slug', c->>'slug'
         FROM jsonb_array_elements(p_styles) s, jsonb_array_elements(s->'colors') c);
  GET DIAGNOSTICS v_colors_removed = ROW_COUNT;

  UPDATE storefront_style_catalog
     SET version = p_version, fetched_at = now(), checked_at = now(), source_url = p_source_url,
         etag = NULLIF(btrim(COALESCE(p_etag, '')), ''), last_error = NULL, last_error_at = NULL
   WHERE id = 1;

  RETURN jsonb_build_object('styles', v_styles, 'colors', v_colors,
                            'styles_removed', v_styles_removed, 'colors_removed', v_colors_removed);
END;
$$;

-- 2. Sites: a new or changed pair must be a live pair of the catalog --------------
ALTER TABLE public.storefront_sites ADD COLUMN IF NOT EXISTS billing_suspended_at TIMESTAMPTZ;

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_style;

CREATE OR REPLACE FUNCTION public.storefront_sites_style_in_catalog()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- An unchanged pair is left alone — even a removed one (the site keeps it).
  IF TG_OP = 'UPDATE' AND NEW.style IS NOT DISTINCT FROM OLD.style
     AND NEW.style_variation IS NOT DISTINCT FROM OLD.style_variation THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM storefront_style_colors c
      JOIN storefront_styles s ON s.slug = c.style_slug
     WHERE c.style_slug = NEW.style AND c.slug = NEW.style_variation
       AND c.removed_at IS NULL AND s.removed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'storefront_style_unknown' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_sites_style_in_catalog ON public.storefront_sites;
CREATE TRIGGER trg_storefront_sites_style_in_catalog
  BEFORE INSERT OR UPDATE ON public.storefront_sites
  FOR EACH ROW EXECUTE FUNCTION public.storefront_sites_style_in_catalog();

-- 3. Prices and what is on Stripe ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_addon_prices (
  code                    TEXT PRIMARY KEY CHECK (code = 'website' OR code ~ '^style:[a-z0-9-]{1,40}$'),
  -- Monthly; a yearly subscription is billed 12 × (plan answer 3). Whole cents (rule 11).
  amount_monthly          NUMERIC(18,4) NOT NULL CHECK (amount_monthly >= 0 AND amount_monthly = round(amount_monthly, 2)),
  stripe_product_id       TEXT,
  stripe_price_monthly_id TEXT,
  stripe_price_yearly_id  TEXT,
  updated_by              UUID REFERENCES auth.users(id),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.billing_addon_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.billing_addon_prices FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.tenant_addon_items (
  tenant_id                   UUID NOT NULL REFERENCES public.tenants(id),
  code                        TEXT NOT NULL REFERENCES public.billing_addon_prices(code),
  stripe_subscription_item_id TEXT,
  stripe_price_id             TEXT,
  quantity                    INTEGER NOT NULL CHECK (quantity >= 0),
  synced_at                   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, code)
);
ALTER TABLE public.tenant_addon_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tenant_addon_items FROM anon, authenticated;

-- 4. Complimentary ------------------------------------------------------------------
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS website_billing_comp BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS website_billing_comp_reason TEXT,
  ADD COLUMN IF NOT EXISTS website_billing_comp_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS website_billing_comp_at TIMESTAMPTZ;
ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_website_billing_comp;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_website_billing_comp CHECK (
  NOT website_billing_comp
  OR (length(btrim(COALESCE(website_billing_comp_reason, ''))) BETWEEN 3 AND 500 AND website_billing_comp_at IS NOT NULL));

CREATE OR REPLACE FUNCTION public.tenants_website_comp_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.website_billing_comp, NEW.website_billing_comp_reason, NEW.website_billing_comp_by, NEW.website_billing_comp_at)
     IS DISTINCT FROM
     (OLD.website_billing_comp, OLD.website_billing_comp_reason, OLD.website_billing_comp_by, OLD.website_billing_comp_at)
     AND current_setting('app.website_comp_write', TRUE) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'website_comp_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tenants_website_comp_guard ON public.tenants;
CREATE TRIGGER trg_tenants_website_comp_guard
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenants_website_comp_guard();

-- The ONE writer of the comp. p_actor NULL = the system. A change that changes
-- nothing writes nothing. Turning it on lifts a billing suspension (a comp
-- store is never suspended).
CREATE OR REPLACE FUNCTION public.tenant_website_comp_set(
  p_tenant UUID,
  p_comp   BOOLEAN,
  p_reason TEXT,
  p_actor  UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old    BOOLEAN;
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
  IF p_comp IS NULL THEN
    RAISE EXCEPTION 'website_comp_bad_value' USING ERRCODE = 'P0001';
  END IF;
  IF length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'website_comp_reason_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT website_billing_comp INTO v_old FROM tenants WHERE id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old = p_comp THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.website_comp_write', 'on', TRUE);
  UPDATE tenants
     SET website_billing_comp = p_comp, website_billing_comp_reason = v_reason,
         website_billing_comp_by = p_actor, website_billing_comp_at = now()
   WHERE id = p_tenant;
  PERFORM set_config('app.website_comp_write', '', TRUE);

  IF p_comp THEN
    UPDATE storefront_sites SET billing_suspended_at = NULL
     WHERE tenant_id = p_tenant AND deleted_at IS NULL AND billing_suspended_at IS NOT NULL;
  END IF;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'website_billing_comp', 'tenants', p_tenant,
          jsonb_build_object('website_billing_comp', jsonb_build_object('from', v_old, 'to', p_comp),
                             'reason', v_reason, 'by', CASE WHEN p_actor IS NULL THEN 'system' ELSE 'superadmin' END));
  RETURN TRUE;
END;
$$;

-- Eddy's Jewelers: websites complimentary (plan answer 1).
SELECT public.tenant_website_comp_set(
  '9ada0b10-2166-4c97-8c41-cafed63ae232', TRUE,
  'Eddy, 2026-12-15: Eddy''s Jewelers websites are complimentary (website add-on plan, answer 1). Set by patches/0257.',
  NULL)
WHERE EXISTS (SELECT 1 FROM public.tenants WHERE id = '9ada0b10-2166-4c97-8c41-cafed63ae232');

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_style_catalog_apply(JSONB, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sites_style_in_catalog() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tenants_website_comp_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tenant_website_comp_set(UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_style_catalog_apply(JSONB, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.tenant_website_comp_set(UUID, BOOLEAN, TEXT, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
