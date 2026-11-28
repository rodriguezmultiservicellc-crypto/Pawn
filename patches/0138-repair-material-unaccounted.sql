-- 0138 — Unaccounted bench material (Eddy, 2026-11-28: "we don't know if he
-- still has it, he could have taken it, it could have gotten lost, it could
-- still be on the table").
--
-- A shortfall is not always a loss. When less comes back (Take back) or is on
-- the scale (Count) than the technician should have, the manager may FLAG the
-- difference as unaccounted instead of keeping it on the bench or writing it
-- off:
--   * repair_material_discrepancies — one row per flag: material, technician,
--     grams, the average cost per gram at that moment, status 'open'.
--   * The grams leave the technician's bench as a 'missing' event (they are
--     not his to use on a job any more) — but it is NOT a loss yet.
--   * repair_material_resolve settles it once:
--       found_tech   — found, back on the technician's bench ('found' event,
--                      at the flagged cost: the average is recomputed like an
--                      issue);
--       found_shop   — found, back in the shop's hands (no bench move);
--       written_off  — gone: the loss, at the flagged cost.
--
-- Like 0136: the events ledger is the only writer of a balance; the functions
-- are service_role only (the app checks the role and passes the actor); the
-- new table has RLS on with NO policy. No existing RLS policy is touched.

-- ── Discrepancies ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.repair_material_discrepancies (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  material_id       UUID NOT NULL REFERENCES public.repair_materials(id),
  technician_id     UUID NOT NULL REFERENCES auth.users(id),
  grams             NUMERIC(10,4) NOT NULL CHECK (grams > 0),
  cost_per_gram     NUMERIC(18,4) NOT NULL CHECK (cost_per_gram >= 0),
  total_cost        NUMERIC(18,4) NOT NULL CHECK (total_cost >= 0),
  status            TEXT NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open', 'found_tech', 'found_shop', 'written_off')),
  notes             TEXT CHECK (notes IS NULL OR length(notes) <= 500),
  opened_by         UUID REFERENCES auth.users(id),
  opened_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by       UUID REFERENCES auth.users(id),
  resolved_at       TIMESTAMPTZ,
  resolution_notes  TEXT CHECK (resolution_notes IS NULL OR length(resolution_notes) <= 500),
  CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_repair_material_discrepancies_open
  ON public.repair_material_discrepancies (tenant_id, status, opened_at DESC);
ALTER TABLE public.repair_material_discrepancies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.repair_material_discrepancies FROM anon, authenticated;

-- Written only by the functions below; resolved once, then frozen.
CREATE OR REPLACE FUNCTION public.repair_material_discrepancies_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.repair_material_ledger', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_material_discrepancies_functions_only' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_material_discrepancies_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'open' THEN
      RAISE EXCEPTION 'material_discrepancy_resolved' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.grams IS DISTINCT FROM OLD.grams OR NEW.cost_per_gram IS DISTINCT FROM OLD.cost_per_gram
       OR NEW.total_cost IS DISTINCT FROM OLD.total_cost OR NEW.material_id IS DISTINCT FROM OLD.material_id
       OR NEW.technician_id IS DISTINCT FROM OLD.technician_id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      RAISE EXCEPTION 'material_discrepancy_immutable' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_repair_material_discrepancies_guard ON public.repair_material_discrepancies;
CREATE TRIGGER trg_repair_material_discrepancies_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.repair_material_discrepancies
FOR EACH ROW EXECUTE FUNCTION public.repair_material_discrepancies_guard();

-- ── Two new event kinds: missing (−) and found (+) ─────────────────────────
ALTER TABLE public.repair_material_events
  ADD COLUMN IF NOT EXISTS discrepancy_id UUID REFERENCES public.repair_material_discrepancies(id);
ALTER TABLE public.repair_material_events DROP CONSTRAINT IF EXISTS repair_material_events_kind_check;
ALTER TABLE public.repair_material_events DROP CONSTRAINT IF EXISTS repair_material_events_check;
ALTER TABLE public.repair_material_events ADD CONSTRAINT repair_material_events_kind_check
  CHECK (kind IN ('issue', 'use', 'take_back', 'count', 'missing', 'found'));
ALTER TABLE public.repair_material_events ADD CONSTRAINT repair_material_events_check CHECK (
  (kind = 'issue' AND grams_delta > 0)
  OR (kind = 'use' AND grams_delta <= 0 AND use_id IS NOT NULL AND ticket_id IS NOT NULL)
  OR (kind = 'take_back' AND grams_delta < 0)
  OR (kind = 'count' AND grams_delta <> 0)
  OR (kind = 'missing' AND grams_delta < 0 AND discrepancy_id IS NOT NULL)
  OR (kind = 'found' AND grams_delta > 0 AND discrepancy_id IS NOT NULL)
);

-- 'found' comes back at the flagged cost: averaged in like an issue.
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
  IF NEW.kind IN ('issue', 'found') THEN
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

-- ── Flag: some came back (p_grams_back), some is still with the tech
--    (p_grams_left), the rest is unaccounted. Take back: left = 0.
--    Count: back = 0, left = the scale reading. ──────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_material_flag_unaccounted(
  p_tenant_id UUID, p_material_id UUID, p_technician_id UUID,
  p_grams_back NUMERIC, p_grams_left NUMERIC, p_notes TEXT, p_actor UUID)
RETURNS UUID  -- the discrepancy
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h repair_material_holdings%ROWTYPE;
  v_back NUMERIC;
  v_left NUMERIC;
  v_missing NUMERIC;
  v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM repair_materials WHERE id = p_material_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_grams_back IS NULL OR p_grams_back < 0 OR p_grams_left IS NULL OR p_grams_left < 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM repair_material_uses
              WHERE material_id = p_material_id AND technician_id = p_technician_id
                AND closed_at IS NULL AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'material_open_on_job' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO h FROM repair_material_holdings
   WHERE material_id = p_material_id AND technician_id = p_technician_id AND tenant_id = p_tenant_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'material_not_enough' USING ERRCODE = 'P0001';
  END IF;
  v_back := ROUND(p_grams_back, 4);
  v_left := ROUND(p_grams_left, 4);
  v_missing := h.grams - v_back - v_left;
  IF v_missing <= 0 THEN
    RAISE EXCEPTION 'material_nothing_missing' USING ERRCODE = 'P0001';
  END IF;

  IF v_back > 0 THEN
    INSERT INTO repair_material_events
      (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
       cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
    VALUES
      (p_tenant_id, p_material_id, p_technician_id, 'take_back', -v_back,
       0, 0, 0, 0, 0, NULLIF(btrim(p_notes), ''), p_actor);
  END IF;

  PERFORM set_config('app.repair_material_ledger', 'on', true);
  INSERT INTO repair_material_discrepancies
    (tenant_id, material_id, technician_id, grams, cost_per_gram, total_cost, notes, opened_by)
  VALUES
    (p_tenant_id, p_material_id, p_technician_id, v_missing, h.avg_cost_per_gram,
     ROUND(v_missing * h.avg_cost_per_gram, 4), NULLIF(btrim(p_notes), ''), p_actor)
  RETURNING id INTO v_id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);

  INSERT INTO repair_material_events
    (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
     cost_delta, balance_before, balance_after, avg_cost_after, discrepancy_id, notes, performed_by)
  VALUES
    (p_tenant_id, p_material_id, p_technician_id, 'missing', -v_missing,
     0, 0, 0, 0, 0, v_id, NULLIF(btrim(p_notes), ''), p_actor);
  RETURN v_id;
END;
$$;

-- ── Resolve once ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_material_resolve(
  p_tenant_id UUID, p_discrepancy_id UUID, p_resolution TEXT, p_notes TEXT, p_actor UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d repair_material_discrepancies%ROWTYPE;
BEGIN
  IF p_resolution NOT IN ('found_tech', 'found_shop', 'written_off') THEN
    RAISE EXCEPTION 'material_resolution_invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO d FROM repair_material_discrepancies
   WHERE id = p_discrepancy_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'material_discrepancy_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF d.status <> 'open' THEN
    RAISE EXCEPTION 'material_discrepancy_resolved' USING ERRCODE = 'P0001';
  END IF;

  IF p_resolution = 'found_tech' THEN
    INSERT INTO repair_material_events
      (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
       cost_delta, balance_before, balance_after, avg_cost_after, discrepancy_id, notes, performed_by)
    VALUES
      (p_tenant_id, d.material_id, d.technician_id, 'found', d.grams,
       d.cost_per_gram, 0, 0, 0, 0, d.id, NULLIF(btrim(p_notes), ''), p_actor);
  END IF;

  PERFORM set_config('app.repair_material_ledger', 'on', true);
  UPDATE repair_material_discrepancies
     SET status = p_resolution, resolved_by = p_actor, resolved_at = now(),
         resolution_notes = NULLIF(btrim(p_notes), '')
   WHERE id = d.id;
  PERFORM set_config('app.repair_material_ledger', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.repair_material_flag_unaccounted(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_material_resolve(UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_material_flag_unaccounted(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_material_resolve(UUID, UUID, TEXT, TEXT, UUID) TO service_role;
