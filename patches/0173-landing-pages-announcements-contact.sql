-- 0173 — Platform admin: landing pages, announcements, Sol Pawn's contact
-- (Eddy, 2026-12-01: "look at /admin/landing-pages … same with
-- announcements … and /admin/contact", the Luna Azul screens).
--
-- PLATFORM data like crm_leads (0171): written by the superadmin under
-- /admin. RLS enabled with NO policy on every table — only the
-- service-role client, after requireSuperAdmin() (admin pages) or after the
-- signed-in user's own check (staff reading / marking read an
-- announcement). No existing policy is added or changed (rule 1).
--
--   landing_pages          every public URL Sol Pawn hands out (platform-
--                          wide, or one shop's), grouped by category.
--   announcements          a message from Sol Pawn to shops' staff: banner
--                          + bell, or bell only, or hidden (draft). EN with
--                          an optional ES version. Targets every shop, the
--                          shops with one module, or chosen shops.
--   announcement_reads     who marked which announcement read (per user).
--   platform_settings      key / value; key 'contact' = Sol Pawn's company,
--                          email, phone, WhatsApp, address, social links.

-- ── landing_pages ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.landing_pages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
  label        TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  url          TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 500 AND url ~* '^(https?://|/)'),
  category     TEXT NOT NULL DEFAULT 'other'
               CHECK (category IN ('marketing', 'account', 'portal', 'shop', 'other')),
  description  TEXT CHECK (description IS NULL OR length(description) <= 500),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_by   UUID REFERENCES auth.users(id),
  updated_by   UUID REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_landing_pages_tenant ON public.landing_pages (tenant_id);
DROP TRIGGER IF EXISTS trg_landing_pages_updated_at ON public.landing_pages;
CREATE TRIGGER trg_landing_pages_updated_at BEFORE UPDATE ON public.landing_pages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- The public routes that exist today (a shop's own store pages are listed
-- automatically from tenants on the screen, never stored here).
INSERT INTO public.landing_pages (tenant_id, label, url, category, description, sort_order)
SELECT * FROM (VALUES
  (NULL::UUID, 'Homepage',         '/',                'marketing', 'Sol Pawn marketing page (EN / ES). Signed-in users are sent to their workspace.', 10),
  (NULL::UUID, 'Log in',           '/login',           'account',   'Email + password sign-in for shop staff and the operator.',                       10),
  (NULL::UUID, 'Magic link',       '/magic-link',      'account',   'Sign in by an emailed link, no password.',                                        20),
  (NULL::UUID, 'Forgot password',  '/forgot-password', 'account',   'Sends a password reset email.',                                                   30),
  (NULL::UUID, 'Shop onboarding',  '/onboard',         'account',   'New shop claims its account: /onboard?token=<license key> (from Tenants).',       40),
  (NULL::UUID, 'Customer portal',  '/portal',          'portal',    'A shop''s customers: pawn tickets, payoffs, repairs, layaways, loyalty.',         10),
  (NULL::UUID, 'Portal sign-in',   '/portal/login',    'portal',    'Customer sign-in for the portal.',                                                20)
) AS v(tenant_id, label, url, category, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.landing_pages lp
  WHERE lp.url = v.url AND lp.tenant_id IS NULL
);

-- ── announcements ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcements (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  title_es          TEXT CHECK (title_es IS NULL OR length(title_es) <= 200),
  body              TEXT CHECK (body IS NULL OR length(body) <= 4000),
  body_es           TEXT CHECK (body_es IS NULL OR length(body_es) <= 4000),
  link_url          TEXT CHECK (link_url IS NULL OR (length(link_url) <= 500 AND link_url ~* '^(https?://|/)')),
  link_label        TEXT CHECK (link_label IS NULL OR length(link_label) <= 80),
  link_label_es     TEXT CHECK (link_label_es IS NULL OR length(link_label_es) <= 80),
  priority          TEXT NOT NULL DEFAULT 'info' CHECK (priority IN ('info', 'warning', 'urgent')),
  target_type       TEXT NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'module', 'specific')),
  target_module     TEXT CHECK (target_module IS NULL OR target_module IN ('pawn', 'repair', 'retail', 'firearms')),
  target_tenant_ids UUID[] NOT NULL DEFAULT '{}',
  display_mode      TEXT NOT NULL DEFAULT 'banner' CHECK (display_mode IN ('banner', 'bell_only', 'hidden')),
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at         TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ,
  created_by        UUID REFERENCES auth.users(id),
  updated_by        UUID REFERENCES auth.users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT announcements_module_target CHECK ((target_type = 'module') = (target_module IS NOT NULL)),
  CONSTRAINT announcements_window CHECK (starts_at IS NULL OR expires_at IS NULL OR expires_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_announcements_live ON public.announcements (created_at DESC)
  WHERE is_active AND display_mode <> 'hidden';
DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS public.announcement_reads (
  announcement_id  UUID NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_announcement_reads_user ON public.announcement_reads (user_id);

-- ── platform_settings ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES auth.users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- What the marketing page footer showed before this screen existed.
INSERT INTO public.platform_settings (key, value)
VALUES ('contact', jsonb_build_object('company', 'Rodriguez Multi Service LLC', 'email', 'hello@solpawn.com'))
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.landing_pages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings  ENABLE ROW LEVEL SECURITY;
