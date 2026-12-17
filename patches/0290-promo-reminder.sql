-- ============================================================================
-- PAWN — PROMO: AN EMAIL A MONTH BEFORE THE 6 MONTHS END
-- File:    patches/0290-promo-reminder.sql
-- Date:    2026-12-17 (Eddy: "add the email reminder a month before the promo ends")
--
-- message_kind 'saas_promo_ending': the owners (owner / chain_admin) of a store
-- on the promo, still in its months and WITHOUT both reviews, get ONE email
-- 30 days before the months end (the daily job /api/cron/promo-expiry), in
-- their language, saying which review is missing (+ the review links of
-- platform_settings 'promo', when set). tenants.promo_reminded_at = sent;
-- written ONLY by tenant_promo_reminded() (guard flag app.promo_price_write),
-- cleared when the promo is turned off (a store put back on is reminded again).
-- ============================================================================

ALTER TYPE message_kind ADD VALUE IF NOT EXISTS 'saas_promo_ending';

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS promo_reminded_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.tenants_promo_price_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.promo_price, NEW.promo_price_set_by, NEW.promo_price_set_at, NEW.promo_started_at,
      NEW.promo_review_capterra_at, NEW.promo_review_capterra_by,
      NEW.promo_review_website_at, NEW.promo_review_website_by, NEW.promo_reminded_at)
     IS DISTINCT FROM
     (OLD.promo_price, OLD.promo_price_set_by, OLD.promo_price_set_at, OLD.promo_started_at,
      OLD.promo_review_capterra_at, OLD.promo_review_capterra_by,
      OLD.promo_review_website_at, OLD.promo_review_website_by, OLD.promo_reminded_at)
     AND current_setting('app.promo_price_write', TRUE) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'promo_price_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- The reminder went out. Once; only for a store on the promo.
CREATE OR REPLACE FUNCTION public.tenant_promo_reminded(p_tenant UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_done BOOLEAN;
BEGIN
  PERFORM set_config('app.promo_price_write', 'on', TRUE);
  UPDATE tenants SET promo_reminded_at = now()
   WHERE id = p_tenant AND promo_price AND promo_reminded_at IS NULL AND deleted_at IS NULL;
  v_done := FOUND;
  PERFORM set_config('app.promo_price_write', '', TRUE);
  RETURN v_done;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_promo_reminded(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_promo_reminded(UUID) TO service_role;

-- Same as 0289, plus: turning the promo off clears promo_reminded_at.
CREATE OR REPLACE FUNCTION public.tenant_promo_price_set(
  p_tenant UUID,
  p_on     BOOLEAN,
  p_actor  UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old   BOOLEAN;
  v_state TEXT;
  v_tz    TEXT;
  v_cap   INTEGER;
  v_count INTEGER;
  v_until DATE;
BEGIN
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'promo_price_bad_value' USING ERRCODE = 'P0001';
  END IF;
  SELECT promo_price, jurisdiction_code, timezone INTO v_old, v_state, v_tz
    FROM tenants WHERE id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old = p_on THEN
    RETURN FALSE;
  END IF;

  IF p_on THEN
    IF v_state IS NULL OR btrim(v_state) = '' THEN
      RAISE EXCEPTION 'promo_price_no_state' USING ERRCODE = 'P0001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('promo_price:' || v_state));
    SELECT CASE WHEN (value->>'per_state') ~ '^[0-9]{1,4}$' THEN (value->>'per_state')::int END,
           CASE WHEN (value->>'open_until') ~ '^\d{4}-\d{2}-\d{2}$' THEN (value->>'open_until')::date END
      INTO v_cap, v_until FROM platform_settings WHERE key = 'promo';
    v_cap := COALESCE(v_cap, 20);
    IF v_until IS NOT NULL AND (now() AT TIME ZONE COALESCE(NULLIF(v_tz, ''), 'America/New_York'))::date > v_until THEN
      RAISE EXCEPTION 'promo_price_closed:%', v_until USING ERRCODE = 'P0001';
    END IF;
    SELECT count(*) INTO v_count FROM tenants
     WHERE promo_price AND deleted_at IS NULL AND jurisdiction_code = v_state AND id <> p_tenant;
    IF v_count >= v_cap THEN
      RAISE EXCEPTION 'promo_price_limit:%:%', v_state, v_cap USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM set_config('app.promo_price_write', 'on', TRUE);
  UPDATE tenants
     SET promo_price = p_on, promo_price_set_by = p_actor, promo_price_set_at = now(),
         promo_started_at = CASE WHEN p_on THEN promo_started_at ELSE NULL END,
         promo_reminded_at = CASE WHEN p_on THEN promo_reminded_at ELSE NULL END
   WHERE id = p_tenant;
  PERFORM set_config('app.promo_price_write', '', TRUE);

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'promo_price', 'tenants', p_tenant,
          jsonb_build_object('promo_price', jsonb_build_object('from', v_old, 'to', p_on),
                             'state', v_state,
                             'reason', COALESCE(NULLIF(btrim(p_reason), ''), CASE WHEN p_actor IS NULL THEN 'system' ELSE 'superadmin' END)));
  RETURN TRUE;
END;
$$;

NOTIFY pgrst, 'reload schema';
