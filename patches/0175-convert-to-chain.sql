-- 0175 — Turn a single store into a chain (multi-store step 4, rule 51;
-- Eddy, 2026-12-01: only the superadmin adds stores).
--
-- tenant_convert_to_chain(p_shop_id, p_hq_name, p_actor): ONE transaction:
--   1. the store must be an active 'standalone' with no parent;
--   2. a new 'chain_hq' tenant is created through create_tenant_with_owner
--      (same seeding as any tenant; its contact copied from the store);
--   3. the store becomes a 'shop' under it — its id, history, numbers,
--      settings, LeadsOnline login and subscription are untouched;
--   4. every active OWNER of the store becomes chain_admin at the HQ (they
--      keep their owner role at the store), so new branches open to them
--      without a membership per branch;
--   5. an audit row on both tenants.
-- Service role only (the admin screen calls it after requireSuperAdmin()).
-- No RLS policy is added or changed (rule 1).

CREATE OR REPLACE FUNCTION public.tenant_convert_to_chain(
  p_shop_id  UUID,
  p_hq_name  TEXT,
  p_actor    UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_shop    public.tenants%ROWTYPE;
  v_hq_id   UUID;
  v_name    TEXT := btrim(coalesce(p_hq_name, ''));
  v_owners  INTEGER;
BEGIN
  IF length(v_name) < 1 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'hq_name_invalid';
  END IF;

  SELECT * INTO v_shop FROM public.tenants WHERE id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shop_not_found'; END IF;
  IF v_shop.tenant_type <> 'standalone' OR v_shop.parent_tenant_id IS NOT NULL THEN
    RAISE EXCEPTION 'shop_not_standalone';
  END IF;
  IF NOT v_shop.is_active THEN RAISE EXCEPTION 'shop_inactive'; END IF;

  SELECT c.tenant_id INTO v_hq_id
  FROM public.create_tenant_with_owner(
    p_name                 => v_name,
    p_superadmin_user_id   => p_actor,
    p_tenant_type          => 'chain_hq',
    p_address              => v_shop.address,
    p_city                 => v_shop.city,
    p_state                => coalesce(v_shop.state, 'FL'),
    p_zip                  => v_shop.zip,
    p_phone                => v_shop.phone,
    p_email                => v_shop.email,
    p_has_pawn             => v_shop.has_pawn,
    p_has_repair           => v_shop.has_repair,
    p_has_retail           => v_shop.has_retail,
    p_police_report_format => v_shop.police_report_format
  ) AS c;

  UPDATE public.tenants
     SET timezone = v_shop.timezone,
         jurisdiction_code = v_shop.jurisdiction_code
   WHERE id = v_hq_id;

  UPDATE public.tenants
     SET tenant_type = 'shop', parent_tenant_id = v_hq_id
   WHERE id = p_shop_id;

  -- The store's owners run the chain. A row the create function already
  -- made (the acting superadmin as owner) is turned into chain_admin.
  INSERT INTO public.user_tenants (user_id, tenant_id, role)
  SELECT ut.user_id, v_hq_id, 'chain_admin'
  FROM public.user_tenants ut
  WHERE ut.tenant_id = p_shop_id AND ut.role = 'owner' AND ut.is_active
  ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = 'chain_admin', is_active = TRUE;
  GET DIAGNOSTICS v_owners = ROW_COUNT;

  INSERT INTO public.audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES
    (p_shop_id, p_actor, 'update', 'tenants', p_shop_id,
     jsonb_build_object('converted_to_chain', true, 'hq_tenant_id', v_hq_id, 'from', 'standalone', 'to', 'shop')),
    (v_hq_id, p_actor, 'create', 'tenants', v_hq_id,
     jsonb_build_object('chain_hq_for', p_shop_id, 'chain_admins', v_owners));

  RETURN v_hq_id;
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_convert_to_chain(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_convert_to_chain(UUID, TEXT, UUID) TO service_role;
