-- 0268 — Where a website came from, and websites BORN approved (Eddy,
-- 2026-12-16: Sol will get a "Create my website" button that builds the site
-- on Sol's own builder; those websites are approved at creation — approval is
-- only for a website an owner connects for an OUTSIDE developer).
--
-- 1. storefront_sites.origin
--      owner    the owner connected it for an outside developer → waits for
--               Sol's approval (patches/0265)
--      builder  made by Sol's own website builder → approved at creation
--      sandbox  a developer's test website on the demo shop (patches/0267)
--    Set at insert, never changed. `sandbox` follows the shop (trigger);
--    `builder` only through storefront_site_create_builder().
-- 2. storefront_site_create_builder() — the ONLY way a website is born
--    approved: one insert, origin 'builder', approval 'approved'
--    (approval_decided_by NULL: no person decided — Sol's builder made it).
--    The caller (the future button) checks the owner and goes through
--    changeSitesWithBilling first (an approved site is billed); it may then
--    make the site's live token on the server (storefront_tokens_guard only
--    asks for an approved site), never shown to anyone.
--
-- Rollback: DROP FUNCTION storefront_site_create_builder(UUID, UUID, TEXT,
-- TEXT[], TEXT, TEXT, TEXT, TEXT); restore storefront_sites_sandbox_guard
-- from 0267; ALTER TABLE storefront_sites DROP COLUMN origin.
-- ============================================================================

ALTER TABLE public.storefront_sites ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_origin_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_origin_check CHECK (origin IN ('owner', 'builder', 'sandbox'));
-- Demo websites existing already (ADD COLUMN fills them 'owner').
ALTER TABLE public.storefront_sites DISABLE TRIGGER USER;
UPDATE public.storefront_sites SET origin = 'sandbox' WHERE sandbox AND origin <> 'sandbox';
ALTER TABLE public.storefront_sites ENABLE TRIGGER USER;
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_origin_sandbox;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_origin_sandbox CHECK ((origin = 'sandbox') = sandbox);

-- 0267's guard + the origin (frozen; sandbox follows the shop; builder only
-- under the approval flag, i.e. through storefront_site_create_builder).
CREATE OR REPLACE FUNCTION public.storefront_sites_sandbox_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_flag BOOLEAN := current_setting('app.storefront_sandbox', true) = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.sandbox := COALESCE((SELECT t.storefront_sandbox FROM tenants t WHERE t.id = NEW.tenant_id), false);
    IF NEW.sandbox THEN
      NEW.origin := 'sandbox';
    ELSIF NEW.origin = 'sandbox' THEN
      RAISE EXCEPTION 'storefront_site_bad_origin' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.origin = 'builder' AND current_setting('app.storefront_approval', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'storefront_site_bad_origin' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.created_by IS NULL AND NOT (NEW.sandbox AND v_flag) THEN
      RAISE EXCEPTION 'storefront_site_creator_required' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.sandbox IS DISTINCT FROM OLD.sandbox OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.origin IS DISTINCT FROM OLD.origin THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND NEW.deleted_by IS NULL AND NOT v_flag THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- A website Sol's own builder made: approved at creation. p_style / p_color
-- NULL = the column defaults. The site rules (hosts, templates, style pair)
-- are the table's CHECKs and triggers, as for any site.
CREATE OR REPLACE FUNCTION public.storefront_site_create_builder(
  p_tenant_id UUID, p_actor UUID, p_name TEXT, p_hosts TEXT[], p_order_template TEXT,
  p_product_template TEXT, p_style TEXT, p_color TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'storefront_site_actor_required' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND storefront_sandbox) THEN
    RAISE EXCEPTION 'storefront_site_bad_origin' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.storefront_approval', 'on', true);
  INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, product_page_template,
                                created_by, origin, approval, approval_decided_at, style, style_variation)
  VALUES (p_tenant_id, p_name, p_hosts, p_order_template, NULLIF(btrim(COALESCE(p_product_template, '')), ''),
          p_actor, 'builder', 'approved', now(),
          COALESCE(p_style, 'luxe'), COALESCE(p_color, 'noir'))
  RETURNING id INTO v_id;
  PERFORM set_config('app.storefront_approval', 'off', true);
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.storefront_sites_sandbox_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_site_create_builder(UUID, UUID, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_site_create_builder(UUID, UUID, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
