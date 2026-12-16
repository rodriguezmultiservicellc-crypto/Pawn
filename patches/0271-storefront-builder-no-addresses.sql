-- 0271 — A "Create my website" website starts with NO addresses (patches/0270
-- made them optional): the builder (Tocoloro) registers its own hosts, order
-- page and product page through PUT /site right after it builds the site
-- (T-3 / T-4), so Sol never guesses them. storefront_site_create_builder()
-- now takes an empty / blank order page as none (NULL) and NULL hosts as an
-- empty list — same signature, same checks otherwise.
--
-- Rollback: re-run storefront_site_create_builder() from 0268.
-- ============================================================================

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
  VALUES (p_tenant_id, p_name, COALESCE(p_hosts, '{}'::TEXT[]),
          NULLIF(btrim(COALESCE(p_order_template, '')), ''),
          NULLIF(btrim(COALESCE(p_product_template, '')), ''),
          p_actor, 'builder', 'approved', now(),
          COALESCE(p_style, 'luxe'), COALESCE(p_color, 'noir'))
  RETURNING id INTO v_id;
  PERFORM set_config('app.storefront_approval', 'off', true);
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.storefront_site_create_builder(UUID, UUID, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_site_create_builder(UUID, UUID, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
