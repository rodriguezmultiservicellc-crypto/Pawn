-- 0258 — Websites add-on: ending complimentary on a store with no live Sol
-- subscription suspends its websites (Eddy, 2026-12-15: "go with your
-- recommendations"). Before this, comp off left the sites up and unbilled
-- forever; only an ENDED subscription suspended them.
--
-- "Live" = a Stripe subscription Sol can bill the add-on on: stripe_subscription_id
-- set and status not cancelled / incomplete / incomplete_expired (past_due and
-- unpaid are still live: Stripe's dunning ends them, and the
-- customer.subscription.deleted webhook suspends then). A suspended store comes
-- back when a subscription goes active / trialing (webhook) or comp is set again.
--
-- Only tenant_website_comp_set() changes; everything else in 0257 stays.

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
  v_old       BOOLEAN;
  v_reason    TEXT := btrim(COALESCE(p_reason, ''));
  v_live      BOOLEAN;
  v_suspended UUID[];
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
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM tenant_subscriptions s
       WHERE s.tenant_id = p_tenant
         AND s.stripe_subscription_id IS NOT NULL
         AND s.status::text NOT IN ('cancelled', 'incomplete', 'incomplete_expired')
    ) INTO v_live;
    IF NOT v_live THEN
      WITH upd AS (
        UPDATE storefront_sites SET billing_suspended_at = now()
         WHERE tenant_id = p_tenant AND deleted_at IS NULL AND billing_suspended_at IS NULL
        RETURNING id
      )
      SELECT array_agg(id) INTO v_suspended FROM upd;
    END IF;
  END IF;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'website_billing_comp', 'tenants', p_tenant,
          jsonb_build_object('website_billing_comp', jsonb_build_object('from', v_old, 'to', p_comp),
                             'reason', v_reason, 'by', CASE WHEN p_actor IS NULL THEN 'system' ELSE 'superadmin' END,
                             'suspended_site_ids', to_jsonb(COALESCE(v_suspended, '{}'::uuid[]))));
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_website_comp_set(UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_website_comp_set(UUID, BOOLEAN, TEXT, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
