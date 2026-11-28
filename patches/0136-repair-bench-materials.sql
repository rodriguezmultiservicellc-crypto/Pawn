-- 0136 — Bench materials: wire, solder, gold stock… issued to a technician
-- by weight, used on jobs, costed per gram (Eddy, 2026-11-28).
--
-- How it works
--   * repair_materials — the shop's list (name, last cost per gram).
--   * A manager ISSUES grams of a material to a technician at a cost per
--     gram. The technician's balance of it (repair_material_holdings) keeps
--     a weighted average cost per gram: 10 g at $60 + 10 g at $70 = 20 g at
--     $65 (Eddy: average).
--   * On a job the technician MARKS a material (repair_material_uses, open).
--     When they stop the timer or finish the job they WEIGH what is left:
--     start = their balance (the previous ending weight + anything issued
--     since), used = start - end, cost = used x average cost per gram. The
--     use closes with those numbers frozen. Cost is the shop's only — the
--     customer's quote never changes (Eddy).
--   * One material is open on ONE job of a technician at a time, so every
--     gram lands on the job that used it, however the timer stopped.
--   * A manager may TAKE BACK grams, or COUNT (weigh the technician's
--     material: the difference is a loss / gain on no job). A count is
--     refused while that material is open on a job.
--
-- Money / stock moves through the database (rule 19):
--   * repair_material_events is append-only; its BEFORE INSERT trigger is
--     the ONLY writer of repair_material_holdings (guarded by a
--     transaction-local flag). A balance can never go below 0.
--   * repair_material_uses is written only by the functions below; a closed
--     or removed use never changes again.
--   * The functions are service_role only: the app checks the role first
--     (rule 10) and passes the actor.
--
-- RLS: enabled on the four new tables with NO policy — only the service-role
-- client reads or writes them, after requireRoleInTenant. No existing policy
-- is added or changed (rule 1).
-- Grams are NUMERIC(10,4), money NUMERIC(18,4) (rule 11).

-- ── Tables ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.repair_materials (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id),
  name                TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  -- What the shop last paid per gram (pre-fills the next issue).
  last_cost_per_gram  NUMERIC(18,4) CHECK (last_cost_per_gram IS NULL OR last_cost_per_gram >= 0),
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_by          UUID REFERENCES auth.users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at          TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_materials_name
  ON public.repair_materials (tenant_id, lower(btrim(name)))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.repair_material_holdings (
  tenant_id          UUID NOT NULL REFERENCES public.tenants(id),
  material_id        UUID NOT NULL REFERENCES public.repair_materials(id),
  technician_id      UUID NOT NULL REFERENCES auth.users(id),
  grams              NUMERIC(10,4) NOT NULL DEFAULT 0 CHECK (grams >= 0),
  avg_cost_per_gram  NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (avg_cost_per_gram >= 0),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (material_id, technician_id)
);
CREATE INDEX IF NOT EXISTS idx_repair_material_holdings_tech
  ON public.repair_material_holdings (tenant_id, technician_id);

CREATE TABLE IF NOT EXISTS public.repair_material_uses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  ticket_id      UUID NOT NULL REFERENCES public.repair_tickets(id),
  material_id    UUID NOT NULL REFERENCES public.repair_materials(id),
  technician_id  UUID NOT NULL REFERENCES auth.users(id),
  opened_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  opened_by      UUID REFERENCES auth.users(id),
  -- Set when weighed; frozen after.
  closed_at      TIMESTAMPTZ,
  closed_by      UUID REFERENCES auth.users(id),
  start_grams    NUMERIC(10,4),
  end_grams      NUMERIC(10,4),
  used_grams     NUMERIC(10,4) CHECK (used_grams IS NULL OR used_grams >= 0),
  cost_per_gram  NUMERIC(18,4),
  total_cost     NUMERIC(18,4) CHECK (total_cost IS NULL OR total_cost >= 0),
  -- Unmarked while open (nothing used): removed, never weighed.
  deleted_at     TIMESTAMPTZ,
  deleted_by     UUID REFERENCES auth.users(id),
  CHECK ((closed_at IS NULL) = (used_grams IS NULL)),
  CHECK (closed_at IS NULL OR deleted_at IS NULL)
);
-- One open use of a material per technician.
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_material_uses_open
  ON public.repair_material_uses (technician_id, material_id)
  WHERE closed_at IS NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_repair_material_uses_ticket
  ON public.repair_material_uses (tenant_id, ticket_id);

CREATE TABLE IF NOT EXISTS public.repair_material_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  material_id     UUID NOT NULL REFERENCES public.repair_materials(id),
  technician_id   UUID NOT NULL REFERENCES auth.users(id),
  kind            TEXT NOT NULL CHECK (kind IN ('issue', 'use', 'take_back', 'count')),
  grams_delta     NUMERIC(10,4) NOT NULL,
  -- issue: what the shop paid per gram; otherwise the average at the time
  -- (set by the trigger).
  cost_per_gram   NUMERIC(18,4) NOT NULL CHECK (cost_per_gram >= 0),
  cost_delta      NUMERIC(18,4) NOT NULL,
  balance_before  NUMERIC(10,4) NOT NULL,
  balance_after   NUMERIC(10,4) NOT NULL CHECK (balance_after >= 0),
  avg_cost_after  NUMERIC(18,4) NOT NULL,
  use_id          UUID REFERENCES public.repair_material_uses(id),
  ticket_id       UUID REFERENCES public.repair_tickets(id),
  notes           TEXT CHECK (notes IS NULL OR length(notes) <= 500),
  performed_by    UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'issue' AND grams_delta > 0)
    OR (kind = 'use' AND grams_delta <= 0 AND use_id IS NOT NULL AND ticket_id IS NOT NULL)
    OR (kind = 'take_back' AND grams_delta < 0)
    OR (kind = 'count' AND grams_delta <> 0)
  )
);
CREATE INDEX IF NOT EXISTS idx_repair_material_events_recent
  ON public.repair_material_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_repair_material_events_holding
  ON public.repair_material_events (material_id, technician_id, created_at DESC);

ALTER TABLE public.repair_materials         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_material_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_material_uses     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_material_events   ENABLE ROW LEVEL SECURITY;

-- ── The ledger is the only writer of a balance ─────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_material_event_apply()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h repair_material_holdings%ROWTYPE;
BEGIN
  PERFORM set_config('app.repair_material_ledger', 'on', true);
  INSERT INTO repair_material_holdings (tenant_id, material_id, technician_id)
  VALUES (NEW.tenant_id, NEW.material_id, NEW.technician_id)
  ON CONFLICT (material_id, technician_id) DO NOTHING;
  SELECT * INTO h
    FROM repair_material_holdings
   WHERE material_id = NEW.material_id AND technician_id = NEW.technician_id
   FOR UPDATE;
  IF h.tenant_id <> NEW.tenant_id THEN
    RAISE EXCEPTION 'material_wrong_tenant' USING ERRCODE = 'P0001';
  END IF;

  NEW.balance_before := h.grams;
  NEW.balance_after := h.grams + NEW.grams_delta;
  IF NEW.balance_after < 0 THEN
    RAISE EXCEPTION 'material_not_enough' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.kind = 'issue' THEN
    -- Weighted average of what was left and what came in.
    NEW.avg_cost_after := ROUND(
      (h.grams * h.avg_cost_per_gram + NEW.grams_delta * NEW.cost_per_gram) / NEW.balance_after, 4);
  ELSE
    NEW.cost_per_gram := h.avg_cost_per_gram;
    NEW.avg_cost_after := h.avg_cost_per_gram;
  END IF;
  NEW.cost_delta := ROUND(NEW.grams_delta * NEW.cost_per_gram, 4);

  UPDATE repair_material_holdings
     SET grams = NEW.balance_after,
         avg_cost_per_gram = NEW.avg_cost_after,
         updated_at = now()
   WHERE material_id = NEW.material_id AND technician_id = NEW.technician_id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_repair_material_event_apply ON public.repair_material_events;
CREATE TRIGGER trg_repair_material_event_apply
BEFORE INSERT ON public.repair_material_events
FOR EACH ROW EXECUTE FUNCTION public.repair_material_event_apply();

CREATE OR REPLACE FUNCTION public.repair_material_events_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'repair_material_events_append_only' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS trg_repair_material_events_append_only ON public.repair_material_events;
CREATE TRIGGER trg_repair_material_events_append_only
BEFORE UPDATE OR DELETE ON public.repair_material_events
FOR EACH ROW EXECUTE FUNCTION public.repair_material_events_append_only();

CREATE OR REPLACE FUNCTION public.repair_material_holdings_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.repair_material_ledger', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_material_holdings_ledger_only'
      USING ERRCODE = 'P0001',
            DETAIL = 'A bench balance changes only through repair_material_events.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS trg_repair_material_holdings_guard ON public.repair_material_holdings;
CREATE TRIGGER trg_repair_material_holdings_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.repair_material_holdings
FOR EACH ROW EXECUTE FUNCTION public.repair_material_holdings_guard();

-- A closed or removed use is frozen; a use is never deleted. Only the
-- functions below (flag on) write uses.
CREATE OR REPLACE FUNCTION public.repair_material_uses_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.repair_material_ledger', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_material_uses_functions_only' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_material_uses_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.closed_at IS NOT NULL OR OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'material_use_closed' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.ticket_id IS DISTINCT FROM OLD.ticket_id
       OR NEW.material_id IS DISTINCT FROM OLD.material_id
       OR NEW.technician_id IS DISTINCT FROM OLD.technician_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      RAISE EXCEPTION 'material_use_immutable' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_repair_material_uses_guard ON public.repair_material_uses;
CREATE TRIGGER trg_repair_material_uses_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.repair_material_uses
FOR EACH ROW EXECUTE FUNCTION public.repair_material_uses_guard();

-- A material a technician still holds cannot be switched off or removed.
CREATE OR REPLACE FUNCTION public.repair_materials_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.is_active = FALSE AND OLD.is_active = TRUE)
     OR (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) THEN
    IF EXISTS (SELECT 1 FROM repair_material_holdings
                WHERE material_id = OLD.id AND grams > 0) THEN
      RAISE EXCEPTION 'material_still_on_bench' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'material_immutable' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_repair_materials_guard ON public.repair_materials;
CREATE TRIGGER trg_repair_materials_guard
BEFORE UPDATE ON public.repair_materials
FOR EACH ROW EXECUTE FUNCTION public.repair_materials_guard();

-- ── Helpers ────────────────────────────────────────────────────────────────
-- The material must be this shop's, live and active.
CREATE OR REPLACE FUNCTION public.repair_material_check(p_tenant_id UUID, p_material_id UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM repair_materials
                  WHERE id = p_material_id AND tenant_id = p_tenant_id
                    AND deleted_at IS NULL AND is_active) THEN
    RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- The technician is active staff at this shop.
CREATE OR REPLACE FUNCTION public.repair_material_check_tech(p_tenant_id UUID, p_technician_id UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM user_tenants
                  WHERE tenant_id = p_tenant_id AND user_id = p_technician_id AND is_active) THEN
    RAISE EXCEPTION 'material_tech_not_found' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- ── Manager: issue / take back / count ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_material_issue(
  p_tenant_id UUID, p_material_id UUID, p_technician_id UUID,
  p_grams NUMERIC, p_cost_per_gram NUMERIC, p_notes TEXT, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM repair_material_check(p_tenant_id, p_material_id);
  PERFORM repair_material_check_tech(p_tenant_id, p_technician_id);
  IF p_grams IS NULL OR ROUND(p_grams, 4) <= 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_cost_per_gram IS NULL OR p_cost_per_gram < 0 THEN
    RAISE EXCEPTION 'material_cost_invalid' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO repair_material_events
    (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
     cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
  VALUES
    (p_tenant_id, p_material_id, p_technician_id, 'issue', ROUND(p_grams, 4),
     ROUND(p_cost_per_gram, 4), 0, 0, 0, 0, NULLIF(btrim(p_notes), ''), p_actor)
  RETURNING id INTO v_id;
  UPDATE repair_materials SET last_cost_per_gram = ROUND(p_cost_per_gram, 4)
   WHERE id = p_material_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.repair_material_take_back(
  p_tenant_id UUID, p_material_id UUID, p_technician_id UUID,
  p_grams NUMERIC, p_notes TEXT, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM repair_materials WHERE id = p_material_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_grams IS NULL OR ROUND(p_grams, 4) <= 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO repair_material_events
    (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
     cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
  VALUES
    (p_tenant_id, p_material_id, p_technician_id, 'take_back', -ROUND(p_grams, 4),
     0, 0, 0, 0, 0, NULLIF(btrim(p_notes), ''), p_actor)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- The scale reading of what the technician has. NULL when it matches.
CREATE OR REPLACE FUNCTION public.repair_material_count(
  p_tenant_id UUID, p_material_id UUID, p_technician_id UUID,
  p_weighed_grams NUMERIC, p_notes TEXT, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_have NUMERIC;
  v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM repair_materials WHERE id = p_material_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_weighed_grams IS NULL OR p_weighed_grams < 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  -- Open on a job: that job's use would be counted as a loss.
  IF EXISTS (SELECT 1 FROM repair_material_uses
              WHERE material_id = p_material_id AND technician_id = p_technician_id
                AND closed_at IS NULL AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'material_open_on_job' USING ERRCODE = 'P0001';
  END IF;
  SELECT grams INTO v_have FROM repair_material_holdings
   WHERE material_id = p_material_id AND technician_id = p_technician_id AND tenant_id = p_tenant_id;
  v_have := COALESCE(v_have, 0);
  IF ROUND(p_weighed_grams, 4) = v_have THEN
    RETURN NULL;
  END IF;
  INSERT INTO repair_material_events
    (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
     cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
  VALUES
    (p_tenant_id, p_material_id, p_technician_id, 'count', ROUND(p_weighed_grams, 4) - v_have,
     0, 0, 0, 0, 0, NULLIF(btrim(p_notes), ''), p_actor)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ── Technician: mark / unmark / weigh ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_material_mark(
  p_tenant_id UUID, p_ticket_id UUID, p_material_id UUID,
  p_technician_id UUID, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ticket RECORD;
  v_open RECORD;
  v_have NUMERIC;
  v_id UUID;
BEGIN
  SELECT id, status, is_locked INTO v_ticket FROM repair_tickets
   WHERE id = p_ticket_id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_ticket.is_locked OR v_ticket.status IN ('picked_up', 'abandoned', 'voided') THEN
    RAISE EXCEPTION 'ticket_closed' USING ERRCODE = 'P0001';
  END IF;
  PERFORM repair_material_check(p_tenant_id, p_material_id);

  SELECT u.id, u.ticket_id, t.ticket_number INTO v_open
    FROM repair_material_uses u JOIN repair_tickets t ON t.id = u.ticket_id
   WHERE u.material_id = p_material_id AND u.technician_id = p_technician_id
     AND u.closed_at IS NULL AND u.deleted_at IS NULL;
  IF FOUND THEN
    IF v_open.ticket_id = p_ticket_id THEN
      RETURN v_open.id;
    END IF;
    RAISE EXCEPTION 'material_open_elsewhere'
      USING ERRCODE = 'P0001', DETAIL = COALESCE(v_open.ticket_number, '');
  END IF;

  SELECT grams INTO v_have FROM repair_material_holdings
   WHERE material_id = p_material_id AND technician_id = p_technician_id AND tenant_id = p_tenant_id;
  IF COALESCE(v_have, 0) <= 0 THEN
    RAISE EXCEPTION 'material_none_on_bench' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.repair_material_ledger', 'on', true);
  INSERT INTO repair_material_uses (tenant_id, ticket_id, material_id, technician_id, opened_by)
  VALUES (p_tenant_id, p_ticket_id, p_material_id, p_technician_id, p_actor)
  RETURNING id INTO v_id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.repair_material_unmark(
  p_tenant_id UUID, p_use_id UUID, p_actor UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u repair_material_uses%ROWTYPE;
BEGIN
  SELECT * INTO u FROM repair_material_uses
   WHERE id = p_use_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'material_use_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF u.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'material_use_closed' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.repair_material_ledger', 'on', true);
  UPDATE repair_material_uses SET deleted_at = now(), deleted_by = p_actor WHERE id = p_use_id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);
END;
$$;

-- What is left on the scale. Start = the technician's balance now.
CREATE OR REPLACE FUNCTION public.repair_material_weigh(
  p_tenant_id UUID, p_use_id UUID, p_end_grams NUMERIC, p_actor UUID)
RETURNS TABLE (o_start_grams NUMERIC, o_used_grams NUMERIC, o_cost_per_gram NUMERIC, o_total_cost NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u repair_material_uses%ROWTYPE;
  v_start NUMERIC;
  v_end NUMERIC;
  v_used NUMERIC;
  v_cpg NUMERIC;
  v_cost NUMERIC;
BEGIN
  SELECT * INTO u FROM repair_material_uses
   WHERE id = p_use_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'material_use_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF u.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'material_use_closed' USING ERRCODE = 'P0001';
  END IF;
  IF p_end_grams IS NULL OR p_end_grams < 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  v_end := ROUND(p_end_grams, 4);

  SELECT grams INTO v_start FROM repair_material_holdings
   WHERE material_id = u.material_id AND technician_id = u.technician_id
   FOR UPDATE;
  v_start := COALESCE(v_start, 0);
  IF v_end > v_start THEN
    RAISE EXCEPTION 'material_weight_above_start'
      USING ERRCODE = 'P0001', DETAIL = v_start::TEXT;
  END IF;
  v_used := v_start - v_end;

  INSERT INTO repair_material_events
    (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
     cost_delta, balance_before, balance_after, avg_cost_after, use_id, ticket_id, performed_by)
  VALUES
    (p_tenant_id, u.material_id, u.technician_id, 'use', -v_used,
     0, 0, 0, 0, 0, u.id, u.ticket_id, p_actor)
  RETURNING cost_per_gram, -cost_delta INTO v_cpg, v_cost;

  PERFORM set_config('app.repair_material_ledger', 'on', true);
  UPDATE repair_material_uses
     SET closed_at = now(), closed_by = p_actor,
         start_grams = v_start, end_grams = v_end, used_grams = v_used,
         cost_per_gram = v_cpg, total_cost = v_cost
   WHERE id = u.id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);

  RETURN QUERY SELECT v_start, v_used, v_cpg, v_cost;
END;
$$;

-- ── Privileges: service_role only ──────────────────────────────────────────
REVOKE ALL ON FUNCTION public.repair_material_event_apply() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.repair_material_check(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_check_tech(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_issue(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_take_back(UUID, UUID, UUID, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_count(UUID, UUID, UUID, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_mark(UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_unmark(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_weigh(UUID, UUID, NUMERIC, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_material_issue(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_take_back(UUID, UUID, UUID, NUMERIC, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_count(UUID, UUID, UUID, NUMERIC, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_mark(UUID, UUID, UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_unmark(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_weigh(UUID, UUID, NUMERIC, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_check(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_check_tech(UUID, UUID) TO service_role;
REVOKE ALL ON public.repair_materials, public.repair_material_holdings,
              public.repair_material_uses, public.repair_material_events
  FROM anon, authenticated;
