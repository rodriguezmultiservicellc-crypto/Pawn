-- 0292 — a store type per Sol plan (Eddy, 2026-12-17: "create the store type
-- connected to the billing type").
--
-- 1. subscription_plans.store_type_id: the store type a plan's stores show
--    (side menu, Settings cards, menu colors — rule 52). NULL = none.
-- 2. tenants.store_type_follows_plan: TRUE = the store's type is its plan's
--    and moves with it; FALSE = Sol picked the type by hand on Admin >
--    Tenants (that choice is never overwritten). Existing stores that already
--    have a type are FALSE (Eddy's Jewelers keeps "Modern").
-- 3. tenant_apply_plan_store_type(tenant): the ONE writer of a following
--    store's type — its subscription's plan's type (or none). Called by the
--    triggers below and by Admin's "Follow its plan". Comp stores with no
--    subscription keep what they have.
-- 4. Triggers: a subscription row inserted / its plan changed; a plan's type
--    changed. Both catch every error as a WARNING: a menu never blocks billing.
-- 5. Six store types named after the plans, linked to them, menus starting as
--    the default (everything shown) for Eddy to edit on Admin > Store types.
--
-- Rollback: DROP the two triggers + function, the two columns; soft-delete the
-- six types (deleted_at) if no store uses them.

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS store_type_id uuid NULL REFERENCES public.store_types(id) ON DELETE SET NULL;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS store_type_follows_plan boolean NOT NULL DEFAULT true;

UPDATE public.tenants SET store_type_follows_plan = false WHERE store_type_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tenant_apply_plan_store_type(p_tenant uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_follows boolean;
  v_has_sub boolean;
  v_type uuid;
BEGIN
  SELECT store_type_follows_plan INTO v_follows FROM tenants WHERE id = p_tenant;
  IF v_follows IS DISTINCT FROM true THEN RETURN; END IF;

  SELECT true, p.store_type_id INTO v_has_sub, v_type
    FROM tenant_subscriptions s
    LEFT JOIN subscription_plans p ON p.id = s.plan_id
   WHERE s.tenant_id = p_tenant;
  IF v_has_sub IS DISTINCT FROM true THEN RETURN; END IF;

  -- A type removed (soft-deleted) is no type.
  IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM store_types WHERE id = v_type AND deleted_at IS NULL) THEN
    v_type := NULL;
  END IF;

  UPDATE tenants SET store_type_id = v_type
   WHERE id = p_tenant AND store_type_id IS DISTINCT FROM v_type;
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_apply_plan_store_type(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_apply_plan_store_type(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_subscription_plan_store_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM tenant_apply_plan_store_type(NEW.tenant_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'tenant_apply_plan_store_type(%): %', NEW.tenant_id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_subscription_plan_store_type() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tenant_subscriptions_store_type ON public.tenant_subscriptions;
CREATE TRIGGER trg_tenant_subscriptions_store_type
  AFTER INSERT OR UPDATE OF plan_id ON public.tenant_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.trg_subscription_plan_store_type();

CREATE OR REPLACE FUNCTION public.trg_plan_store_type_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
BEGIN
  BEGIN
    FOR r IN SELECT s.tenant_id FROM tenant_subscriptions s WHERE s.plan_id = NEW.id LOOP
      PERFORM tenant_apply_plan_store_type(r.tenant_id);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'plan % store type: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_plan_store_type_changed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_subscription_plans_store_type ON public.subscription_plans;
CREATE TRIGGER trg_subscription_plans_store_type
  AFTER UPDATE OF store_type_id ON public.subscription_plans
  FOR EACH ROW WHEN (OLD.store_type_id IS DISTINCT FROM NEW.store_type_id)
  EXECUTE FUNCTION public.trg_plan_store_type_changed();

-- 5. One type per active plan, named after it (skipped when a live type has the name).
INSERT INTO public.store_types (name, description)
SELECT p.name, 'The side menu of stores on the ' || p.name || ' plan.'
  FROM public.subscription_plans p
 WHERE p.is_active
   AND NOT EXISTS (SELECT 1 FROM public.store_types t WHERE t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(p.name)));

UPDATE public.subscription_plans p
   SET store_type_id = t.id
  FROM public.store_types t
 WHERE p.is_active
   AND p.store_type_id IS NULL
   AND t.deleted_at IS NULL
   AND lower(btrim(t.name)) = lower(btrim(p.name));

NOTIFY pgrst, 'reload schema';

SELECT p.code, p.name, t.name AS store_type FROM subscription_plans p LEFT JOIN store_types t ON t.id = p.store_type_id ORDER BY p.sort_order;
