-- ============================================================================
-- PAWN — FOUNDING STORES: A LIMIT PER STATE, KEPT FOR LIFE WHILE SUBSCRIBED
-- File:    patches/0288-founding-limit.sql
-- Date:    2026-12-17 (Eddy: "20 per state", "for life while subscribed",
--          "that plan's founding price" on an upgrade or downgrade)
--
-- 1. platform_settings 'founding' = {"per_state": 20}: how many stores of one
--    state (tenants.jurisdiction_code) may be founding at once. Edited on
--    Admin > Billing. Missing / unreadable = 20.
-- 2. tenant_founding_store_set() takes a reason (audited) and, when turning a
--    store ON, refuses:
--      founding_store_no_state      — the store has no jurisdiction (state)
--      founding_store_limit:<state>:<n> — the state already has n founding stores
--    under a per-state advisory lock, so two switches at once cannot pass 20.
-- 3. The price is kept for life WHILE SUBSCRIBED: the webhook for the store's
--    CURRENT subscription ending turns the flag off (reason
--    'subscription_ended'); a store that comes back pays list price, and its
--    place in the state's 20 is free again. A plan change keeps the founding
--    price of the new plan (planPrice — no change here).
-- ============================================================================

INSERT INTO public.platform_settings (key, value)
VALUES ('founding', '{"per_state": 20}'::jsonb)
ON CONFLICT (key) DO NOTHING;

DROP FUNCTION IF EXISTS public.tenant_founding_store_set(UUID, BOOLEAN, UUID);

CREATE OR REPLACE FUNCTION public.tenant_founding_store_set(
  p_tenant   UUID,
  p_founding BOOLEAN,
  p_actor    UUID,
  p_reason   TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old   BOOLEAN;
  v_state TEXT;
  v_cap   INTEGER;
  v_count INTEGER;
BEGIN
  IF p_founding IS NULL THEN
    RAISE EXCEPTION 'founding_store_bad_value' USING ERRCODE = 'P0001';
  END IF;
  SELECT founding_store, jurisdiction_code INTO v_old, v_state
    FROM tenants WHERE id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old = p_founding THEN
    RETURN FALSE;
  END IF;

  IF p_founding THEN
    IF v_state IS NULL OR btrim(v_state) = '' THEN
      RAISE EXCEPTION 'founding_store_no_state' USING ERRCODE = 'P0001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('founding_store:' || v_state));
    SELECT CASE WHEN (value->>'per_state') ~ '^[0-9]{1,4}$' THEN (value->>'per_state')::int END
      INTO v_cap FROM platform_settings WHERE key = 'founding';
    v_cap := COALESCE(v_cap, 20);
    SELECT count(*) INTO v_count FROM tenants
     WHERE founding_store AND deleted_at IS NULL AND jurisdiction_code = v_state AND id <> p_tenant;
    IF v_count >= v_cap THEN
      RAISE EXCEPTION 'founding_store_limit:%:%', v_state, v_cap USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM set_config('app.founding_store_write', 'on', TRUE);
  UPDATE tenants
     SET founding_store = p_founding, founding_store_set_by = p_actor, founding_store_set_at = now()
   WHERE id = p_tenant;
  PERFORM set_config('app.founding_store_write', '', TRUE);

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'founding_store', 'tenants', p_tenant,
          jsonb_build_object('founding_store', jsonb_build_object('from', v_old, 'to', p_founding),
                             'state', v_state,
                             'reason', COALESCE(NULLIF(btrim(p_reason), ''), CASE WHEN p_actor IS NULL THEN 'system' ELSE 'superadmin' END)));
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_founding_store_set(UUID, BOOLEAN, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_founding_store_set(UUID, BOOLEAN, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
