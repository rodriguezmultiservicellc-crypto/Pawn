-- 0273 — The customer portal on the shop's OWN address, phase P2 (Eddy,
-- 2026-12-16; plan docs/superpowers/plans/2026-12-16-portal-on-website.md).
--
-- The Chain plan's feature key `portal_own_domain`: the owner types
-- account.<their domain> on Settings → Customer portal, Sol adds it to
-- Sol's own Vercel project (rule 17) through the Vercel API, the shop adds a
-- CNAME, and once Vercel says it is verified and its HTTPS can be issued
-- the address is LIVE. The data still lives only in Sol: that host serves
-- ONLY that shop's portal (src/proxy.ts).
--
--   1. `portal_own_domain` on the Chain plan (once).
--   2. portal_domains — one address per shop (tenant_id is the key), host
--      unique. Written ONLY by the server (Settings → Customer portal
--      actions, owner / chain_admin, after the Vercel call). RLS ON, NO
--      policy: service role after the owner check. A removed address is
--      DELETED (it frees the host; the audit_log keeps the history).
--   3. public_portal_hosts — host → slug for the proxy (anon, like
--      public_custom_domains of 0079): every address on file, pending or
--      live, of an ACTIVE shop that still has the feature (complimentary
--      websites, or its plan — its subscription's, else the lowest active
--      plan, as src/lib/saas/gates.ts reads it). Pending hosts are listed
--      too, so that host never shows Sol's staff pages while waiting for
--      DNS. The rule is inline (no function): a view's function calls are
--      checked against the CALLER, and anon must not execute anything here.
--   4. A live address appearing / changing / going away fires shop.changed
--      to the shop's websites (GET /shop.portal.url changes). Caught →
--      WARNING like every ping trigger (0254 / 0256): never blocks a write.
--
-- No existing table, view or policy changes.
--
-- Rollback:
--   DROP VIEW IF EXISTS public_portal_hosts;
--   DROP TRIGGER IF EXISTS trg_portal_domains_events ON portal_domains;
--   DROP FUNCTION IF EXISTS portal_domains_events();
--   DROP TABLE IF EXISTS portal_domains;
--   UPDATE subscription_plans SET features = features - 'portal_own_domain' WHERE code = 'chain';
-- ============================================================================

-- 1. The feature key ------------------------------------------------------------------
UPDATE public.subscription_plans
   SET features = features || '["portal_own_domain"]'::JSONB,
       updated_at = now()
 WHERE code = 'chain'
   AND NOT features ? 'portal_own_domain';

-- 2. The table -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_domains (
  tenant_id        UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- Lowercase host, a SUBDOMAIN (account.example.com): a root cannot carry a
  -- CNAME. Also cleanPortalHost() in src/lib/portal/own-domain.ts — change both.
  host             TEXT NOT NULL
                   CHECK (host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$' AND length(host) <= 253),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'live')),
  -- What the shop's DNS needs, as Vercel last said it (shown on the page).
  dns_target       TEXT,
  verification     JSONB NOT NULL DEFAULT '[]'::JSONB,
  last_checked_at  TIMESTAMPTZ,
  last_error       TEXT CHECK (last_error IS NULL OR length(last_error) <= 300),
  live_at          TIMESTAMPTZ,
  created_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT portal_domains_live_at CHECK ((status = 'live') = (live_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_domains_host ON public.portal_domains (host);

ALTER TABLE public.portal_domains ENABLE ROW LEVEL SECURITY;
-- No policy on purpose (service role after the owner check).

COMMENT ON TABLE public.portal_domains IS
  'A shop''s own customer-portal address (Chain / complimentary). Server-only (RLS on, no policy). patches/0273.';

-- 3. The proxy's lookup ---------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_portal_hosts
WITH (security_invoker = false) AS
SELECT d.host, t.public_slug AS slug
  FROM public.portal_domains d
  JOIN public.tenants t ON t.id = d.tenant_id
 WHERE t.is_active = TRUE
   AND t.deleted_at IS NULL
   AND t.public_slug IS NOT NULL
   AND (
     t.website_billing_comp = TRUE
     OR EXISTS (
       SELECT 1 FROM public.tenant_subscriptions s
         JOIN public.subscription_plans p ON p.id = s.plan_id
        WHERE s.tenant_id = t.id AND p.features ? 'portal_own_domain')
     OR (
       NOT EXISTS (SELECT 1 FROM public.tenant_subscriptions s WHERE s.tenant_id = t.id)
       AND COALESCE((SELECT p.features ? 'portal_own_domain' FROM public.subscription_plans p
                      WHERE p.is_active ORDER BY p.sort_order ASC LIMIT 1), FALSE)
     )
   );

COMMENT ON VIEW public.public_portal_hosts IS
  'Own customer-portal hosts → slug, for the proxy (src/proxy.ts). Pending and live; only shops that still have portal_own_domain. patches/0273.';

GRANT SELECT ON public.public_portal_hosts TO anon, authenticated;

-- 4. The ping -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_domains_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant UUID := COALESCE(NEW.tenant_id, OLD.tenant_id);
  v_was TEXT := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'live' THEN OLD.host END;
  v_now TEXT := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'live' THEN NEW.host END;
BEGIN
  BEGIN
    IF v_was IS DISTINCT FROM v_now THEN
      PERFORM storefront_enqueue(v_tenant, 'shop.changed', 'shop', '{}'::JSONB);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'portal_domains_events: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_portal_domains_events ON public.portal_domains;
CREATE TRIGGER trg_portal_domains_events
  AFTER INSERT OR UPDATE OR DELETE ON public.portal_domains
  FOR EACH ROW EXECUTE FUNCTION public.portal_domains_events();

-- Locks (rule 53) ----------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.portal_domains_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.portal_domains FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
