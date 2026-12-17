-- ============================================================================
-- PAWN — "FOUNDING" BECOMES THE PROMOTIONAL PRICE: 6 MONTHS, KEPT FOR TWO REVIEWS
-- File:    patches/0289-promo-price.sql
-- Date:    2026-12-17 (Eddy: "lets not call it founding stores but a
--          promotional price and those stores to keep the price in 6 months
--          we want a capterra and a website review")
--
-- Renames 0286 / 0288 (nobody had used them) and adds the clock:
--   subscription_plans.promo_price_{monthly,yearly}_cents (+ stripe_promo_price_*)
--   tenants.promo_price (+ _set_by / _set_at)            — the store pays promo prices
--   tenant_subscriptions.promo_price                    — the subscription is on one
--   platform_settings 'promo' = {"name": "Promotional 2027", "per_state": 20,
--     "months": 6, "open_until": "2027-12-31"} — Eddy: "promotional 2027", open
--     all 2027: no store is put on it after open_until (the shop's own day),
--     and a store not yet subscribed by then pays list (promoApplies, TS).
--   tenants.promo_started_at — the 6 months start the day the store's
--     subscription first lands on a promo price (the webhook,
--     tenant_promo_start); NULL while it has not subscribed.
--   tenants.promo_review_capterra_at / _by, promo_review_website_at / _by —
--     the two reviews, recorded by the superadmin (Admin > Billing).
-- Rules: promo for `months` from promo_started_at. With BOTH reviews the store
-- keeps it for life while subscribed (its subscription ending ends it, 0288).
-- Without both, the daily job /api/cron/promo-expiry moves the subscription to
-- the list price (no proration) and turns the promo off (reason promo_ended).
-- Every write of these columns: tenant_promo_price_set / tenant_promo_start /
-- tenant_promo_review_set only (guard flag app.promo_price_write), audited.
-- ============================================================================

-- ── Renames ────────────────────────────────────────────────────────────────
ALTER TABLE public.subscription_plans RENAME COLUMN founding_price_monthly_cents TO promo_price_monthly_cents;
ALTER TABLE public.subscription_plans RENAME COLUMN founding_price_yearly_cents TO promo_price_yearly_cents;
ALTER TABLE public.subscription_plans RENAME COLUMN stripe_founding_price_monthly_id TO stripe_promo_price_monthly_id;
ALTER TABLE public.subscription_plans RENAME COLUMN stripe_founding_price_yearly_id TO stripe_promo_price_yearly_id;
ALTER TABLE public.subscription_plans RENAME CONSTRAINT subscription_plans_founding_check TO subscription_plans_promo_check;

ALTER TABLE public.tenant_subscriptions RENAME COLUMN founding_price TO promo_price;

DROP TRIGGER IF EXISTS trg_tenants_founding_store_guard ON public.tenants;
DROP FUNCTION IF EXISTS public.tenants_founding_store_guard();
DROP FUNCTION IF EXISTS public.tenant_founding_store_set(UUID, BOOLEAN, UUID, TEXT);

ALTER TABLE public.tenants RENAME COLUMN founding_store TO promo_price;
ALTER TABLE public.tenants RENAME COLUMN founding_store_set_by TO promo_price_set_by;
ALTER TABLE public.tenants RENAME COLUMN founding_store_set_at TO promo_price_set_at;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS promo_started_at          TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_review_capterra_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_review_capterra_by  UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS promo_review_website_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_review_website_by   UUID REFERENCES auth.users(id);

INSERT INTO public.platform_settings (key, value)
SELECT 'promo', jsonb_build_object('name', 'Promotional 2027', 'per_state', COALESCE((value->>'per_state')::int, 20), 'months', 6, 'open_until', '2027-12-31')
  FROM public.platform_settings WHERE key = 'founding'
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.platform_settings (key, value)
VALUES ('promo', '{"name": "Promotional 2027", "per_state": 20, "months": 6, "open_until": "2027-12-31"}'::jsonb)
ON CONFLICT (key) DO NOTHING;
DELETE FROM public.platform_settings WHERE key = 'founding';

-- ── Guard ──────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tenants_promo_price_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.promo_price, NEW.promo_price_set_by, NEW.promo_price_set_at, NEW.promo_started_at,
      NEW.promo_review_capterra_at, NEW.promo_review_capterra_by,
      NEW.promo_review_website_at, NEW.promo_review_website_by)
     IS DISTINCT FROM
     (OLD.promo_price, OLD.promo_price_set_by, OLD.promo_price_set_at, OLD.promo_started_at,
      OLD.promo_review_capterra_at, OLD.promo_review_capterra_by,
      OLD.promo_review_website_at, OLD.promo_review_website_by)
     AND current_setting('app.promo_price_write', TRUE) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'promo_price_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tenants_promo_price_guard ON public.tenants;
CREATE TRIGGER trg_tenants_promo_price_guard
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenants_promo_price_guard();

-- ── Writers ────────────────────────────────────────────────────────────────

-- On / off. On: refused without a state, or past the state's limit (per-state
-- advisory lock). Off: the clock is cleared (a store put back on starts a new
-- 6 months); the reviews stay on record.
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
         promo_started_at = CASE WHEN p_on THEN promo_started_at ELSE NULL END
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
REVOKE ALL ON FUNCTION public.tenant_promo_price_set(UUID, BOOLEAN, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_promo_price_set(UUID, BOOLEAN, UUID, TEXT) TO service_role;

-- The 6 months start (the webhook, when the subscription first lands on a
-- promo price). Once: a later call changes nothing. Only for a promo store.
CREATE OR REPLACE FUNCTION public.tenant_promo_start(p_tenant UUID, p_at TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_done BOOLEAN;
BEGIN
  PERFORM set_config('app.promo_price_write', 'on', TRUE);
  UPDATE tenants SET promo_started_at = COALESCE(p_at, now())
   WHERE id = p_tenant AND promo_price AND promo_started_at IS NULL AND deleted_at IS NULL;
  v_done := FOUND;
  PERFORM set_config('app.promo_price_write', '', TRUE);
  IF v_done THEN
    INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
    VALUES (p_tenant, NULL, 'promo_price', 'tenants', p_tenant,
            jsonb_build_object('promo_started_at', COALESCE(p_at, now()), 'reason', 'subscribed'));
  END IF;
  RETURN v_done;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_promo_start(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_promo_start(UUID, TIMESTAMPTZ) TO service_role;

-- A review received (or taken back). p_kind: 'capterra' | 'website'.
CREATE OR REPLACE FUNCTION public.tenant_promo_review_set(
  p_tenant UUID,
  p_kind   TEXT,
  p_on     BOOLEAN,
  p_actor  UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old TIMESTAMPTZ;
BEGIN
  IF p_kind NOT IN ('capterra', 'website') OR p_on IS NULL THEN
    RAISE EXCEPTION 'promo_review_bad_value' USING ERRCODE = 'P0001';
  END IF;
  SELECT CASE WHEN p_kind = 'capterra' THEN promo_review_capterra_at ELSE promo_review_website_at END
    INTO v_old FROM tenants WHERE id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF (v_old IS NOT NULL) = p_on THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.promo_price_write', 'on', TRUE);
  IF p_kind = 'capterra' THEN
    UPDATE tenants SET promo_review_capterra_at = CASE WHEN p_on THEN now() END,
                       promo_review_capterra_by = CASE WHEN p_on THEN p_actor END
     WHERE id = p_tenant;
  ELSE
    UPDATE tenants SET promo_review_website_at = CASE WHEN p_on THEN now() END,
                       promo_review_website_by = CASE WHEN p_on THEN p_actor END
     WHERE id = p_tenant;
  END IF;
  PERFORM set_config('app.promo_price_write', '', TRUE);

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'promo_review', 'tenants', p_tenant,
          jsonb_build_object('review', p_kind, 'received', p_on));
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_promo_review_set(UUID, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_promo_review_set(UUID, TEXT, BOOLEAN, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
