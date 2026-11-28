-- 0137 — Take back EVERYTHING, with the shortage recorded (Eddy, 2026-11-28:
-- "it was supposed to be 9g and returned 5, no warning or nothing").
--
-- Take back (0136) only subtracts what was handed over; the rest stays on
-- the technician's bench. When the technician is returning ALL of it, what
-- did not come back is missing: repair_material_return_all writes, in ONE
-- transaction, the take_back of what came back and a 'count' of what is
-- missing (a loss on no job, at the average cost), so the bench ends at 0.
-- Refused while the material is open on a job (weigh it there first), and
-- when more comes back than the technician holds.
-- Service role only, like 0136. No RLS policy touched.

CREATE OR REPLACE FUNCTION public.repair_material_return_all(
  p_tenant_id UUID, p_material_id UUID, p_technician_id UUID,
  p_grams_back NUMERIC, p_notes TEXT, p_actor UUID)
RETURNS NUMERIC  -- grams missing (0 when all came back)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_have NUMERIC;
  v_back NUMERIC;
  v_missing NUMERIC;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM repair_materials WHERE id = p_material_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_grams_back IS NULL OR p_grams_back < 0 THEN
    RAISE EXCEPTION 'material_grams_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM repair_material_uses
              WHERE material_id = p_material_id AND technician_id = p_technician_id
                AND closed_at IS NULL AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'material_open_on_job' USING ERRCODE = 'P0001';
  END IF;
  SELECT grams INTO v_have FROM repair_material_holdings
   WHERE material_id = p_material_id AND technician_id = p_technician_id AND tenant_id = p_tenant_id
   FOR UPDATE;
  v_have := COALESCE(v_have, 0);
  v_back := ROUND(p_grams_back, 4);
  IF v_back > v_have THEN
    RAISE EXCEPTION 'material_not_enough' USING ERRCODE = 'P0001';
  END IF;
  v_missing := v_have - v_back;

  IF v_back > 0 THEN
    INSERT INTO repair_material_events
      (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
       cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
    VALUES
      (p_tenant_id, p_material_id, p_technician_id, 'take_back', -v_back,
       0, 0, 0, 0, 0, NULLIF(btrim(p_notes), ''), p_actor);
  END IF;
  IF v_missing > 0 THEN
    INSERT INTO repair_material_events
      (tenant_id, material_id, technician_id, kind, grams_delta, cost_per_gram,
       cost_delta, balance_before, balance_after, avg_cost_after, notes, performed_by)
    VALUES
      (p_tenant_id, p_material_id, p_technician_id, 'count', -v_missing,
       0, 0, 0, 0, 0,
       'Missing on return' || COALESCE(' — ' || NULLIF(btrim(p_notes), ''), ''), p_actor);
  END IF;
  RETURN v_missing;
END;
$$;

REVOKE ALL ON FUNCTION public.repair_material_return_all(UUID, UUID, UUID, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_material_return_all(UUID, UUID, UUID, NUMERIC, TEXT, UUID) TO service_role;
