-- 0222 — Customer alerts (Eddy, 2026-12-10: "a customer attention warning …
-- a message comes up when customer name gets pulled for a layaway pawn repair
-- sale and wont let do the transaction unless overrided by owner or manager
-- or a person with that privilege").
--
-- customer_alerts: messages on a customer that come up when the customer is
-- picked for a transaction. `blocks` = the transaction is refused unless a
-- person holding 'customers.alert_override' overrides it; otherwise it is a
-- warning the clerk reads and closes. `applies_to` = which transactions it
-- comes up on. The banned flag (customers.is_banned) counts as a blocking
-- alert on every transaction (src/lib/customers/alerts.ts).
--
-- Append-only: an alert is never edited, only REMOVED once (removed_at /
-- removed_by). Its customer changes only when the customer is merged into
-- another (the alerts follow the kept customer, trigger below).
--
-- customer_alert_overrides: one row per override — which blocking alerts it
-- covered (alert_ids + banned), for which transaction (kind), who asked, who
-- approved (themselves, or a manager's PIN at the clerk's screen), why. The
-- transaction's server action accepts it for 30 minutes and stamps used_at +
-- record_id once.
--
-- Both: RLS on, NO policy — service role after the permission check
-- (src/lib/customers/alerts-server.ts).

CREATE TABLE IF NOT EXISTS public.customer_alerts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id  UUID NOT NULL REFERENCES public.customers(id),
  body         TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  blocks       BOOLEAN NOT NULL DEFAULT FALSE,
  applies_to   TEXT[] NOT NULL DEFAULT ARRAY['pawn','buy','layaway','sale','repair']::TEXT[],
  created_by   UUID REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at   TIMESTAMPTZ,
  removed_by   UUID REFERENCES auth.users(id),
  CONSTRAINT customer_alerts_applies_to CHECK (
    cardinality(applies_to) >= 1
    AND applies_to <@ ARRAY['pawn','buy','layaway','sale','repair']::TEXT[]
  ),
  CONSTRAINT customer_alerts_removed_by CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_customer_alerts_customer
  ON public.customer_alerts (tenant_id, customer_id, created_at DESC);

ALTER TABLE public.customer_alerts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.customer_alerts_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_alert_append_only' USING ERRCODE = 'P0001';
  END IF;
  -- A merge moves the alert to the kept customer, nothing else.
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
    ) INTO v_merged;
    IF NOT v_merged
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.blocks IS DISTINCT FROM OLD.blocks
       OR NEW.applies_to IS DISTINCT FROM OLD.applies_to
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.removed_at IS DISTINCT FROM OLD.removed_at
       OR NEW.removed_by IS DISTINCT FROM OLD.removed_by THEN
      RAISE EXCEPTION 'customer_alert_append_only' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  -- Otherwise the only change is the one-time removal.
  IF OLD.removed_at IS NOT NULL
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.blocks IS DISTINCT FROM OLD.blocks
     OR NEW.applies_to IS DISTINCT FROM OLD.applies_to
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.removed_at IS NULL THEN
    RAISE EXCEPTION 'customer_alert_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_alerts_guard ON public.customer_alerts;
CREATE TRIGGER trg_customer_alerts_guard
BEFORE UPDATE OR DELETE ON public.customer_alerts
FOR EACH ROW EXECUTE FUNCTION public.customer_alerts_guard();

-- A merged customer's alerts follow the customer that was kept
-- (merge_customers sets merged_into_id first, patches/0091).
CREATE OR REPLACE FUNCTION public.customer_alerts_follow_merge()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id THEN
    UPDATE customer_alerts SET customer_id = NEW.merged_into_id
     WHERE customer_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_alerts_follow_merge ON public.customers;
CREATE TRIGGER trg_customer_alerts_follow_merge
AFTER UPDATE OF merged_into_id ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.customer_alerts_follow_merge();

CREATE TABLE IF NOT EXISTS public.customer_alert_overrides (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id   UUID NOT NULL REFERENCES public.customers(id),
  kind          TEXT NOT NULL CHECK (kind IN ('pawn','buy','layaway','sale','repair')),
  alert_ids     UUID[] NOT NULL DEFAULT '{}',
  banned        BOOLEAN NOT NULL DEFAULT FALSE,
  reason        TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  requested_by  UUID NOT NULL REFERENCES auth.users(id),
  approved_by   UUID NOT NULL REFERENCES auth.users(id),
  via           TEXT NOT NULL CHECK (via IN ('self','pin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at       TIMESTAMPTZ,
  record_id     UUID,
  CONSTRAINT customer_alert_overrides_used CHECK ((used_at IS NULL) = (record_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_customer_alert_overrides_customer
  ON public.customer_alert_overrides (tenant_id, customer_id, created_at DESC);

ALTER TABLE public.customer_alert_overrides ENABLE ROW LEVEL SECURITY;

-- Never deleted; the only change is stamping it used, once.
CREATE OR REPLACE FUNCTION public.customer_alert_overrides_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_alert_override_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.used_at IS NOT NULL
     OR NEW.used_at IS NULL
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.alert_ids IS DISTINCT FROM OLD.alert_ids
     OR NEW.banned IS DISTINCT FROM OLD.banned
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.via IS DISTINCT FROM OLD.via
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_alert_override_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_alert_overrides_guard ON public.customer_alert_overrides;
CREATE TRIGGER trg_customer_alert_overrides_guard
BEFORE UPDATE OR DELETE ON public.customer_alert_overrides
FOR EACH ROW EXECUTE FUNCTION public.customer_alert_overrides_guard();

REVOKE ALL ON FUNCTION public.customer_alerts_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_alerts_follow_merge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_alert_overrides_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.customer_alerts FROM anon, authenticated;
REVOKE ALL ON TABLE public.customer_alert_overrides FROM anon, authenticated;
GRANT ALL ON TABLE public.customer_alerts, public.customer_alert_overrides TO service_role;

NOTIFY pgrst, 'reload schema';
