-- ============================================================================
-- PAWN — SOL PLANS v2 + FOUNDING PRICE
-- File:    patches/0286-plans-v2-founding.sql
-- Date:    2026-12-17 (Eddy: "lets look into adding those prices and plans
--          for now, there might be changes later"; no subscribers exist)
--
-- The proposed plans of the Dec 16 pricing sheet ("Sol Jewelry Suite pricing
-- comparison.xlsx"). PRICES + LIMITS ONLY: which modules a store uses stays
-- the per-store switches (tenants.has_*) set in Admin — the plan's
-- `features` list describes the plan and gates only what it gated before
-- (portal_link, portal_own_domain, multi_shop) plus channel_sync_included
-- (Chain: no Shopify / WooCommerce add-on item).
--
--   Starter              $39   founding $19   1 user  1 location
--   Pawn                 $99   founding $59   6 users
--   Jewelry              $129  founding $79   6 users
--   Jewelry Suite        $159  founding $89   6 users
--   Jewelry + Pawn Suite $179  founding $99   6 users
--   Chain                $299  founding $149  20 users 3 locations
-- Yearly = 10 x monthly (the brief's "about 17%"), founding the same way.
-- Online catalog: every plan but Starter (Eddy, 2026-12-17).
-- Basic / Pro (the starting placeholders) are switched off, not deleted.
--
-- Founding: subscription_plans.founding_price_*_cents (+ their Stripe price
-- ids, written by the Stripe sync); tenants.founding_store, written ONLY by
-- tenant_founding_store_set() (superadmin, Admin > Billing; guard trigger,
-- flag app.founding_store_write; audited). Checkout / change-plan use the
-- founding price for a founding store (src/lib/saas/founding.ts).
-- tenant_subscriptions.founding_price = the subscription is on a founding
-- price (written by the webhook from the plan item's price).
-- ============================================================================

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS founding_price_monthly_cents     INTEGER,
  ADD COLUMN IF NOT EXISTS founding_price_yearly_cents      INTEGER,
  ADD COLUMN IF NOT EXISTS stripe_founding_price_monthly_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS stripe_founding_price_yearly_id  TEXT UNIQUE;

ALTER TABLE public.subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_founding_check;
ALTER TABLE public.subscription_plans ADD CONSTRAINT subscription_plans_founding_check CHECK (
  (founding_price_monthly_cents IS NULL OR founding_price_monthly_cents > 0)
  AND (founding_price_yearly_cents IS NULL OR founding_price_yearly_cents > 0)
);

ALTER TABLE public.tenant_subscriptions
  ADD COLUMN IF NOT EXISTS founding_price BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS founding_store        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS founding_store_set_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS founding_store_set_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.tenants_founding_store_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.founding_store, NEW.founding_store_set_by, NEW.founding_store_set_at)
     IS DISTINCT FROM (OLD.founding_store, OLD.founding_store_set_by, OLD.founding_store_set_at)
     AND current_setting('app.founding_store_write', TRUE) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'founding_store_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tenants_founding_store_guard ON public.tenants;
CREATE TRIGGER trg_tenants_founding_store_guard
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenants_founding_store_guard();

-- The ONE writer. Returns FALSE when nothing changed.
CREATE OR REPLACE FUNCTION public.tenant_founding_store_set(
  p_tenant   UUID,
  p_founding BOOLEAN,
  p_actor    UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old BOOLEAN;
BEGIN
  IF p_founding IS NULL THEN
    RAISE EXCEPTION 'founding_store_bad_value' USING ERRCODE = 'P0001';
  END IF;
  SELECT founding_store INTO v_old FROM tenants WHERE id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old = p_founding THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.founding_store_write', 'on', TRUE);
  UPDATE tenants
     SET founding_store = p_founding, founding_store_set_by = p_actor, founding_store_set_at = now()
   WHERE id = p_tenant;
  PERFORM set_config('app.founding_store_write', '', TRUE);

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'founding_store', 'tenants', p_tenant,
          jsonb_build_object('founding_store', jsonb_build_object('from', v_old, 'to', p_founding)));
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_founding_store_set(UUID, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_founding_store_set(UUID, BOOLEAN, UUID) TO service_role;

-- ── The plans ─────────────────────────────────────────────────────────────

UPDATE public.subscription_plans
   SET is_active = FALSE, is_public = FALSE, sort_order = sort_order + 100, updated_at = now()
 WHERE code IN ('basic', 'pro');

WITH base AS (
  SELECT '["customers","inventory","pos","layaway","reports","audit_log"]'::jsonb AS f
), v(code, name, description, monthly, founding, extra, users, locations, sort) AS (
  VALUES
  ('starter', 'Starter',
   'Sales and POS with in-store layaway. One user, one counter.',
   3900, 1900, '[]'::jsonb, 1, 1, 1),
  ('pawn', 'Pawn',
   'Sales + Pawn + FFL. Pawn only where the state rules are built (Florida first).',
   9900, 5900, '["pawn","ffl","online_catalog"]'::jsonb, 6, 1, 2),
  ('jewelry', 'Jewelry',
   'Sales + Repair: the counter and the repair room.',
   12900, 7900, '["repair","appraisals","online_catalog"]'::jsonb, 6, 1, 3),
  ('jewelry_suite', 'Jewelry Suite',
   'Sales + Repair + customer portal + online catalog + online layaway payments and reminders.',
   15900, 8900, '["repair","appraisals","online_catalog","customer_portal","portal_link","layaway_online","communications"]'::jsonb, 6, 1, 4),
  ('jewelry_pawn_suite', 'Jewelry + Pawn Suite',
   'Everything in Jewelry Suite + Pawn + FFL + pawn loan reminders.',
   17900, 9900, '["repair","appraisals","online_catalog","customer_portal","portal_link","layaway_online","communications","pawn","ffl","pawn_reminders"]'::jsonb, 6, 1, 5),
  ('chain', 'Chain',
   'Jewelry + Pawn Suite for up to 3 locations: rollup reporting, transfers, chain admin, priority support, Shopify / WooCommerce sync included.',
   29900, 14900, '["repair","appraisals","online_catalog","customer_portal","portal_link","layaway_online","communications","pawn","ffl","pawn_reminders","multi_shop","chain_admin","cross_shop_transfers","rollup_reporting","portal_own_domain","channel_sync_included","priority_support"]'::jsonb, 20, 3, 6)
)
INSERT INTO public.subscription_plans
  (code, name, description, price_monthly_cents, price_yearly_cents,
   founding_price_monthly_cents, founding_price_yearly_cents,
   features, feature_limits, is_active, is_public, sort_order)
SELECT v.code, v.name, v.description, v.monthly, v.monthly * 10,
       v.founding, v.founding * 10,
       (SELECT f FROM base) || v.extra,
       jsonb_build_object('max_users', v.users, 'max_locations', v.locations, 'max_active_loans', NULL),
       TRUE, TRUE, v.sort
  FROM v
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_monthly_cents = EXCLUDED.price_monthly_cents,
  price_yearly_cents = EXCLUDED.price_yearly_cents,
  founding_price_monthly_cents = EXCLUDED.founding_price_monthly_cents,
  founding_price_yearly_cents = EXCLUDED.founding_price_yearly_cents,
  features = EXCLUDED.features,
  feature_limits = EXCLUDED.feature_limits,
  is_active = TRUE,
  is_public = TRUE,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();

NOTIFY pgrst, 'reload schema';
