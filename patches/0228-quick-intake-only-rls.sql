-- 0228 — A person locked to Repair quick intake is NOT staff in the database
-- (Eddy, 2026-12-10: "yes close the RLS gap"; rule 1 confirmed, rule 64).
--
-- patches/0226 locked `user_tenants.quick_intake_only` people to
-- /repair/quick in the app (proxy, layouts, guards, permissions). The
-- database still counted them as staff, so the phone's sign-in could read
-- customers, loans, sales… straight through the API. From here:
--
--   * The membership helpers every policy uses — my_tenant_ids (and so
--     my_accessible_tenant_ids), my_role_in_tenant, my_is_staff, my_is_owner
--     — skip a quick_intake_only row. To RLS the person is no member there.
--   * my_quick_intake_tenant_ids() names the shops where they are locked, and
--     opens ONLY what quick intake does with their own sign-in:
--       - read that shop's `tenants` row (has_repair, the tab title);
--       - upload a photo to repair-photos/<shop>/intake/ (rule 28) —
--         insert only: no read, no update, no delete of any file;
--       - envelope_number_next() for that shop.
--     The draft itself is written with the service role after the app's
--     permission check (insertQuickRepairIntake); no repair_drafts policy.
--   * A CHECK keeps the lock off owners, chain admins and clients (the app
--     already refuses them).
--
-- Their own user_tenants / profiles rows stay readable (policies on
-- user_id / id = auth.uid()), which is how the app finds the lock.

-- ── The lock is for staff below owner only ─────────────────────────────────
ALTER TABLE public.user_tenants DROP CONSTRAINT IF EXISTS user_tenants_quick_intake_role;
ALTER TABLE public.user_tenants ADD CONSTRAINT user_tenants_quick_intake_role
  CHECK (NOT quick_intake_only OR role NOT IN ('owner', 'chain_admin', 'client'));

-- ── Membership helpers skip a locked row ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.my_tenant_ids()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT tenant_id FROM user_tenants
  WHERE user_id = auth.uid() AND is_active = TRUE
    AND NOT quick_intake_only;
$$;

CREATE OR REPLACE FUNCTION public.my_role_in_tenant(p_tenant_id UUID)
RETURNS tenant_role
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT role FROM user_tenants
  WHERE user_id = auth.uid()
    AND tenant_id = p_tenant_id
    AND is_active = TRUE
    AND NOT quick_intake_only
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.my_is_staff(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_tenants ut
    WHERE ut.user_id = auth.uid()
      AND ut.is_active = TRUE
      AND NOT ut.quick_intake_only
      AND ut.role IN ('owner','manager','pawn_clerk','repair_tech','appraiser')
      AND ut.tenant_id = p_tenant_id
  ) OR EXISTS (
    SELECT 1
    FROM user_tenants ut
    JOIN tenants t ON t.parent_tenant_id = ut.tenant_id
    WHERE ut.user_id = auth.uid()
      AND ut.is_active = TRUE
      AND ut.role = 'chain_admin'
      AND t.id = p_tenant_id
  );
$$;

CREATE OR REPLACE FUNCTION public.my_is_owner(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_tenants ut
    WHERE ut.user_id = auth.uid()
      AND ut.is_active = TRUE
      AND NOT ut.quick_intake_only
      AND ut.role = 'owner'
      AND ut.tenant_id = p_tenant_id
  ) OR EXISTS (
    SELECT 1
    FROM user_tenants ut
    JOIN tenants t ON t.parent_tenant_id = ut.tenant_id
    WHERE ut.user_id = auth.uid()
      AND ut.is_active = TRUE
      AND ut.role = 'chain_admin'
      AND t.id = p_tenant_id
  );
$$;

-- ── Where I am locked to quick intake ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.my_quick_intake_tenant_ids()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tenant_id FROM user_tenants
  WHERE user_id = auth.uid() AND is_active = TRUE AND quick_intake_only;
$$;
REVOKE ALL ON FUNCTION public.my_quick_intake_tenant_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_quick_intake_tenant_ids() TO authenticated, service_role;

-- The shop's own row (has_repair, the tab title).
DROP POLICY IF EXISTS tenants_quick_intake_read ON public.tenants;
CREATE POLICY tenants_quick_intake_read ON public.tenants FOR SELECT
  USING (id IN (SELECT public.my_quick_intake_tenant_ids()));

-- Photos taken on the phone: put into the shop's intake folder, nothing else.
DROP POLICY IF EXISTS repair_photos_quick_intake_write ON storage.objects;
CREATE POLICY repair_photos_quick_intake_write ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'repair-photos'
    AND (storage.foldername(name))[2] = 'intake'
    AND (SELECT ((storage.foldername(name))[1])::uuid) IN (SELECT public.my_quick_intake_tenant_ids())
  );

-- ── Envelope numbers: staff, or locked to quick intake at that shop ────────
-- Same as 0227 but for the caller check.
CREATE OR REPLACE FUNCTION public.envelope_number_next(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n     BIGINT;
  v_tries INTEGER := 0;
BEGIN
  -- Rule 53: a signed-in caller must be staff at this shop — or locked to
  -- Repair quick intake there (0228), which asks for envelope numbers too.
  IF auth.uid() IS NOT NULL
     AND NOT public.my_is_staff(p_tenant_id)
     AND p_tenant_id NOT IN (SELECT public.my_quick_intake_tenant_ids()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  LOOP
    v_tries := v_tries + 1;
    IF v_tries > 10000 THEN
      RAISE EXCEPTION 'envelope_numbers_exhausted';
    END IF;

    -- The row lock on the counter serializes two clerks asking at once.
    INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
    VALUES (p_tenant_id, 'envelope', public.envelope_number_highest(p_tenant_id) + 1)
    ON CONFLICT (tenant_id, counter_name) DO UPDATE
      SET last_value = GREATEST(tenant_counters.last_value, public.envelope_number_highest(p_tenant_id)) + 1,
          updated_at = NOW()
    RETURNING last_value INTO v_n;

    IF v_n > 99999999 THEN
      RAISE EXCEPTION 'envelope_numbers_exhausted';
    END IF;

    IF NOT public.envelope_number_in_use(p_tenant_id, v_n::INTEGER) THEN
      -- lpad alone would CUT a longer number to 4 characters.
      RETURN CASE WHEN v_n < 1000 THEN lpad(v_n::TEXT, 4, '0') ELSE v_n::TEXT END;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.envelope_number_next(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.envelope_number_next(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
