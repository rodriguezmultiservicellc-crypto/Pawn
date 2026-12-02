-- 0177 — Close the function grants that "REVOKE ... FROM PUBLIC" left open
-- (code check 2026-12-02).
--
-- WHAT WAS WRONG
--   Supabase's default privileges GRANT EXECUTE on every new function in
--   `public` to `anon` and `authenticated` BY NAME. The early patches (0001,
--   0017, 0033, 0034, 0037, 0038, 0061) locked their SECURITY DEFINER
--   functions with "REVOKE ALL ... FROM PUBLIC" only — which takes nothing
--   away from a role that holds its own grant. So these stayed callable with
--   the site's PUBLIC key (POST /rest/v1/rpc/<name>), no sign-in needed:
--     get_tenant_secret        read any shop's Vault secret (Twilio token,
--                              LeadsOnline password, Stripe key, eBay tokens)
--     set_tenant_secret        replace or erase one
--     delete_tenant_cascade    delete a shop
--     create_tenant_with_owner create a shop and name its owner
--     consume_google_reviews_quota, seed_pawn_intake_*, next_tenant_counter
--   Confirmed live on 2026-12-02 with a harmless call (a random tenant id):
--   get_tenant_secret answered 200 to the anon key. A shop's tenant id is not
--   a secret (it is in its public logo URL, /api/shop-logo/<tenant_id>).
--   Patches from 0175 on already write "FROM PUBLIC, anon, authenticated";
--   this brings the old functions to the same rule.
--
-- WHAT THIS DOES (no table, no row, NO RLS POLICY is touched — rule 1)
--   1. Service-role only (every caller in src/ uses the admin client after
--      its role check, or is another SECURITY DEFINER function / trigger):
--      get_tenant_secret, set_tenant_secret, consume_google_reviews_quota,
--      create_tenant_with_owner, delete_tenant_cascade,
--      seed_default_repair_stages, seed_pawn_intake_categories,
--      seed_pawn_intake_subcategories.
--   2. next_tenant_counter: `anon` loses it. `authenticated` must keep it —
--      the number triggers on loans / sales / inventory / … run as the staff
--      member who inserts the row — so the function now refuses a signed-in
--      caller who is not staff of THAT shop (the same test the tables' RLS
--      makes). Before, any signed-in account, a portal customer included,
--      could push another shop's PT- / BT- / sale numbers forward (rule 45).
--   3. claim_tenant_with_license_key: `anon` loses it, and a signed-in caller
--      can only claim for THEMSELVES (it took the user id on trust).
--   4. customer_merge_repoint: `anon` loses it (staff triggers still use it).
--   5. search_path pinned on the three functions touched here that had none.
--
-- LEFT AS FOUND, on purpose: my_tenant_ids / my_chain_tenant_ids /
--   my_accessible_tenant_ids / my_role_in_tenant / my_is_staff / my_is_owner /
--   get_my_customer_id (the RLS helpers — every policy calls them as the
--   signed-in user; they have no search_path, to be pinned WITH Eddy, rule 1),
--   and the read-only helpers tenant_today / tenant_grace_days /
--   tenant_buy_hold_days / loan_forfeit_eligible_date / jurisdiction_max_rate
--   and the token pages' custom_quote_public / repair_public_ticket.
--
-- Undo: GRANT EXECUTE ON FUNCTION <name>(<args>) TO anon, authenticated;

-- ── 1. Service role only ───────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.get_tenant_secret(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_tenant_secret(UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.set_tenant_secret(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_tenant_secret(UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.consume_google_reviews_quota(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_google_reviews_quota(UUID, TEXT, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.create_tenant_with_owner(
  TEXT, UUID, UUID, UUID, tenant_type, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT,
  BOOLEAN, BOOLEAN, BOOLEAN, police_report_format
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_tenant_with_owner(
  TEXT, UUID, UUID, UUID, tenant_type, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT,
  BOOLEAN, BOOLEAN, BOOLEAN, police_report_format
) TO service_role;
ALTER FUNCTION public.create_tenant_with_owner(
  TEXT, UUID, UUID, UUID, tenant_type, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT,
  BOOLEAN, BOOLEAN, BOOLEAN, police_report_format
) SET search_path = public, extensions, pg_temp;

REVOKE ALL ON FUNCTION public.delete_tenant_cascade(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_tenant_cascade(UUID) TO service_role;
ALTER FUNCTION public.delete_tenant_cascade(UUID) SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.seed_default_repair_stages(UUID, service_type, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_default_repair_stages(UUID, service_type, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.seed_pawn_intake_categories(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_pawn_intake_categories(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.seed_pawn_intake_subcategories(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_pawn_intake_subcategories(UUID) TO service_role;

-- ── 2. Ticket / sale / SKU numbers ─────────────────────────────────────────
-- Body is 0017's, plus the caller check. auth.uid() is NULL for the service
-- role, crons and SQL run by a SECURITY DEFINER function on the service
-- role's behalf — those were already gated in app code and pass as before.
CREATE OR REPLACE FUNCTION public.next_tenant_counter(
  p_tenant_id     UUID,
  p_counter_name  TEXT
) RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE v_value BIGINT;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.my_is_staff(p_tenant_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
  VALUES (p_tenant_id, p_counter_name, 1)
  ON CONFLICT (tenant_id, counter_name) DO UPDATE
    SET last_value = tenant_counters.last_value + 1,
        updated_at = NOW()
  RETURNING last_value INTO v_value;
  RETURN v_value;
END;
$$;

REVOKE ALL ON FUNCTION public.next_tenant_counter(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_tenant_counter(UUID, TEXT) TO authenticated, service_role;

-- ── 3. License key claim: for yourself only ────────────────────────────────
-- Body is 0056's, plus the caller check and a pinned search_path.
CREATE OR REPLACE FUNCTION public.claim_tenant_with_license_key(
  p_user_id      UUID,
  p_license_key  TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_tenant_id FROM tenants
  WHERE license_key = p_license_key AND is_active = TRUE;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or already-used license key.';
  END IF;

  INSERT INTO user_tenants (user_id, tenant_id, role)
  VALUES (p_user_id, v_tenant_id, 'owner')
  ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = 'owner', is_active = TRUE;

  -- Sanctioned privilege-column write; TRUE = transaction-local.
  PERFORM set_config('app.profile_privilege_write', 'on', TRUE);
  UPDATE profiles SET tenant_id = v_tenant_id WHERE id = p_user_id;
  PERFORM set_config('app.profile_privilege_write', 'off', TRUE);

  -- Consume the key.
  UPDATE tenants SET license_key = NULL WHERE id = v_tenant_id;

  RETURN v_tenant_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_tenant_with_license_key(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_tenant_with_license_key(UUID, TEXT) TO authenticated, service_role;

-- ── 4. Merge helper: staff triggers only ───────────────────────────────────
REVOKE ALL ON FUNCTION public.customer_merge_repoint(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_merge_repoint(UUID, UUID) TO authenticated, service_role;
