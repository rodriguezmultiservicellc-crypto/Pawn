-- 0305 — Floor plan F2 (PLAN-2026-12-17-store-floor-plan.md): count a tray
-- from the drawing, each tray's last count, and the pieces whose shelf name is
-- not on the plan (Eddy, 2026-12-17: "build F2, count a tray from the floor
-- plan").
--
-- count_start / count_sessions are NOT changed: "Count this tray" is a case
-- count with scope_location = the case's location and scope_shelf = the
-- tray's code. A tray's number is its AVAILABLE pieces — exactly what that
-- count expects (count_start expects status 'available').

-- How many days a tray's last count stays "recent" (colors on the drawing).
ALTER TABLE public.floor_plans
  ADD COLUMN IF NOT EXISTS count_stale_days INTEGER NOT NULL DEFAULT 30
    CHECK (count_stale_days BETWEEN 1 AND 365);

-- ── floor_plan_save: also keeps count_stale_days ────────────────────────────
-- Same function as 0304; only the plan row's update / insert gained the column.

CREATE OR REPLACE FUNCTION public.floor_plan_save(
  p_tenant UUID,
  p_user UUID,
  p_expect_version INTEGER,
  p_plan JSONB
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type     tenant_type;
  v_plan     floor_plans%ROWTYPE;
  v_version  INTEGER;
  v_fix      JSONB;
  v_tray     JSONB;
  v_fix_id   UUID;
  v_tray_id  UUID;
  v_loc      inventory_location;
  v_fpos     INTEGER := 0;
  v_tpos     INTEGER;
  v_bad      RECORD;
  v_stale    INTEGER;
BEGIN
  SELECT tenant_type INTO v_type FROM tenants WHERE id = p_tenant AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'floor_plan_no_store' USING ERRCODE = 'P0001'; END IF;
  IF v_type = 'chain_hq' THEN RAISE EXCEPTION 'floor_plan_chain_hq' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_plan -> 'fixtures') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'floor_plan_bad' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_plan -> 'fixtures') > 200 THEN
    RAISE EXCEPTION 'floor_plan_too_big' USING ERRCODE = 'P0001';
  END IF;
  v_stale := COALESCE((p_plan ->> 'count_stale_days')::int, 30);

  SELECT * INTO v_plan FROM floor_plans WHERE tenant_id = p_tenant FOR UPDATE;
  IF FOUND THEN
    IF v_plan.version IS DISTINCT FROM p_expect_version THEN
      RAISE EXCEPTION 'floor_plan_changed' USING ERRCODE = 'P0001';
    END IF;
    UPDATE floor_plans
       SET name = btrim(p_plan ->> 'name'),
           width_ft = (p_plan ->> 'width_ft')::numeric,
           depth_ft = (p_plan ->> 'depth_ft')::numeric,
           count_stale_days = v_stale,
           version = version + 1,
           updated_at = now(),
           updated_by = p_user
     WHERE id = v_plan.id
     RETURNING * INTO v_plan;
  ELSE
    IF p_expect_version IS NOT NULL AND p_expect_version <> 0 THEN
      RAISE EXCEPTION 'floor_plan_changed' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO floor_plans (tenant_id, name, width_ft, depth_ft, count_stale_days, updated_by)
    VALUES (p_tenant, btrim(p_plan ->> 'name'), (p_plan ->> 'width_ft')::numeric,
            (p_plan ->> 'depth_ft')::numeric, v_stale, p_user)
    RETURNING * INTO v_plan;
  END IF;
  v_version := v_plan.version;

  DROP TABLE IF EXISTS _fp_old, _fp_keep_fix, _fp_new_tray, _fp_moves;

  CREATE TEMP TABLE _fp_old ON COMMIT DROP AS
    SELECT t.id AS tray_id, t.code, f.location
      FROM floor_trays t JOIN floor_fixtures f ON f.id = t.fixture_id
     WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL AND f.deleted_at IS NULL;

  CREATE TEMP TABLE _fp_keep_fix (id UUID PRIMARY KEY) ON COMMIT DROP;
  CREATE TEMP TABLE _fp_new_tray (tray_id UUID PRIMARY KEY, code TEXT, location inventory_location) ON COMMIT DROP;

  FOR v_fix IN SELECT * FROM jsonb_array_elements(p_plan -> 'fixtures') LOOP
    v_fix_id := NULLIF(v_fix ->> 'id', '')::uuid;
    v_loc := NULLIF(v_fix ->> 'location', '')::inventory_location;
    IF v_fix_id IS NOT NULL THEN
      UPDATE floor_fixtures
         SET kind = v_fix ->> 'kind',
             code = btrim(v_fix ->> 'code'),
             name = NULLIF(btrim(COALESCE(v_fix ->> 'name', '')), ''),
             location = v_loc,
             x_ft = (v_fix ->> 'x_ft')::numeric,
             y_ft = (v_fix ->> 'y_ft')::numeric,
             width_ft = (v_fix ->> 'width_ft')::numeric,
             depth_ft = (v_fix ->> 'depth_ft')::numeric,
             trays_per_row = COALESCE((v_fix ->> 'trays_per_row')::int, 4),
             position = v_fpos,
             updated_at = now()
       WHERE id = v_fix_id AND tenant_id = p_tenant AND plan_id = v_plan.id AND deleted_at IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'floor_plan_bad' USING ERRCODE = 'P0001'; END IF;
    ELSE
      INSERT INTO floor_fixtures (tenant_id, plan_id, kind, code, name, location,
                                  x_ft, y_ft, width_ft, depth_ft, trays_per_row, position)
      VALUES (p_tenant, v_plan.id, v_fix ->> 'kind', btrim(v_fix ->> 'code'),
              NULLIF(btrim(COALESCE(v_fix ->> 'name', '')), ''), v_loc,
              (v_fix ->> 'x_ft')::numeric, (v_fix ->> 'y_ft')::numeric,
              (v_fix ->> 'width_ft')::numeric, (v_fix ->> 'depth_ft')::numeric,
              COALESCE((v_fix ->> 'trays_per_row')::int, 4), v_fpos)
      RETURNING id INTO v_fix_id;
    END IF;
    INSERT INTO _fp_keep_fix VALUES (v_fix_id);
    v_fpos := v_fpos + 1;

    IF jsonb_typeof(v_fix -> 'trays') = 'array' AND jsonb_array_length(v_fix -> 'trays') > 0 THEN
      IF v_loc IS NULL THEN
        RAISE EXCEPTION 'floor_trays_need_location:%', btrim(v_fix ->> 'code') USING ERRCODE = 'P0001';
      END IF;
      IF jsonb_array_length(v_fix -> 'trays') > 100 THEN
        RAISE EXCEPTION 'floor_plan_too_big' USING ERRCODE = 'P0001';
      END IF;
      v_tpos := 0;
      FOR v_tray IN SELECT * FROM jsonb_array_elements(v_fix -> 'trays') LOOP
        v_tray_id := NULLIF(v_tray ->> 'id', '')::uuid;
        IF v_tray_id IS NOT NULL THEN
          IF NOT EXISTS (SELECT 1 FROM _fp_old WHERE tray_id = v_tray_id) THEN
            RAISE EXCEPTION 'floor_plan_bad' USING ERRCODE = 'P0001';
          END IF;
          INSERT INTO _fp_new_tray VALUES (v_tray_id, btrim(v_tray ->> 'code'), v_loc);
          UPDATE floor_trays
             SET fixture_id = v_fix_id,
                 holds = NULLIF(btrim(COALESCE(v_tray ->> 'holds', '')), ''),
                 position = v_tpos,
                 updated_at = now()
           WHERE id = v_tray_id;
        ELSE
          INSERT INTO floor_trays (tenant_id, fixture_id, code, holds, position, deleted_at)
          VALUES (p_tenant, v_fix_id, btrim(v_tray ->> 'code'),
                  NULLIF(btrim(COALESCE(v_tray ->> 'holds', '')), ''), v_tpos, now())
          RETURNING id INTO v_tray_id;
          INSERT INTO _fp_new_tray VALUES (v_tray_id, btrim(v_tray ->> 'code'), v_loc);
        END IF;
        v_tpos := v_tpos + 1;
      END LOOP;
    END IF;
  END LOOP;

  SELECT o.code, count(i.id) AS n INTO v_bad
    FROM _fp_old o
    JOIN inventory_items i
      ON i.tenant_id = p_tenant
     AND i.location = o.location
     AND lower(btrim(i.shelf_location)) = lower(btrim(o.code))
     AND floor_piece_on_hand(i.status, i.deleted_at)
   WHERE NOT EXISTS (SELECT 1 FROM _fp_new_tray n WHERE n.tray_id = o.tray_id)
   GROUP BY o.code
   ORDER BY o.code
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'floor_tray_has_pieces:%:%', v_bad.code, v_bad.n USING ERRCODE = 'P0001';
  END IF;

  CREATE TEMP TABLE _fp_moves ON COMMIT DROP AS
    SELECT i.id AS piece_id, n.code AS new_code, n.location AS new_location
      FROM _fp_old o
      JOIN _fp_new_tray n ON n.tray_id = o.tray_id
      JOIN inventory_items i
        ON i.tenant_id = p_tenant
       AND i.location = o.location
       AND lower(btrim(i.shelf_location)) = lower(btrim(o.code))
       AND floor_piece_on_hand(i.status, i.deleted_at)
     WHERE o.code IS DISTINCT FROM n.code OR o.location IS DISTINCT FROM n.location;

  UPDATE floor_trays t SET deleted_at = now(), updated_at = now()
   WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM _fp_new_tray n WHERE n.tray_id = t.id);
  UPDATE floor_fixtures f SET deleted_at = now(), updated_at = now()
   WHERE f.tenant_id = p_tenant AND f.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM _fp_keep_fix k WHERE k.id = f.id);

  UPDATE floor_trays t SET deleted_at = now()
    FROM _fp_new_tray n WHERE n.tray_id = t.id;
  UPDATE floor_trays t SET code = n.code, deleted_at = NULL, updated_at = now()
    FROM _fp_new_tray n WHERE n.tray_id = t.id;

  UPDATE inventory_items i
     SET shelf_location = m.new_code, location = m.new_location, updated_by = p_user
    FROM _fp_moves m
   WHERE i.id = m.piece_id;

  RETURN v_version;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'floor_code_taken' USING ERRCODE = 'P0001';
  WHEN invalid_text_representation OR check_violation OR not_null_violation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'floor_plan_bad' USING ERRCODE = 'P0001';
END;
$$;
REVOKE ALL ON FUNCTION public.floor_plan_save(UUID, UUID, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_plan_save(UUID, UUID, INTEGER, JSONB) TO service_role;

-- ── Per tray: available pieces + the last closed / the open tray count ──────
-- A tray count = a case count of the tray's location and code, no category.

DROP FUNCTION IF EXISTS public.floor_plan_summary(UUID);
CREATE FUNCTION public.floor_plan_summary(p_tenant UUID)
RETURNS TABLE (
  tray_id UUID,
  pieces INTEGER,
  cost_value NUMERIC,
  last_count_id UUID,
  last_count_number TEXT,
  last_count_at TIMESTAMPTZ,
  last_expected INTEGER,
  last_missing INTEGER,
  last_unexpected INTEGER,
  open_count_id UUID
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.id,
         (SELECT count(*)::int FROM inventory_items i
           WHERE i.tenant_id = p_tenant AND i.deleted_at IS NULL AND i.status = 'available'
             AND i.location = f.location AND i.shelf_location IS NOT NULL
             AND lower(btrim(i.shelf_location)) = lower(btrim(t.code))),
         (SELECT COALESCE(sum(i.cost_basis), 0) FROM inventory_items i
           WHERE i.tenant_id = p_tenant AND i.deleted_at IS NULL AND i.status = 'available'
             AND i.location = f.location AND i.shelf_location IS NOT NULL
             AND lower(btrim(i.shelf_location)) = lower(btrim(t.code))),
         lc.id, lc.count_number, lc.closed_at, lc.expected_count, lc.missing_count, lc.unexpected_count,
         oc.id
    FROM floor_trays t
    JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT s.id, s.count_number, s.closed_at, s.expected_count, s.missing_count, s.unexpected_count
        FROM count_sessions s
       WHERE s.tenant_id = p_tenant AND s.deleted_at IS NULL AND s.kind = 'case'
         AND s.status = 'closed' AND s.scope_category IS NULL
         AND s.scope_location = f.location
         AND lower(btrim(s.scope_shelf)) = lower(btrim(t.code))
       ORDER BY s.closed_at DESC
       LIMIT 1
    ) lc ON TRUE
    LEFT JOIN LATERAL (
      SELECT s.id
        FROM count_sessions s
       WHERE s.tenant_id = p_tenant AND s.deleted_at IS NULL AND s.kind = 'case'
         AND s.status = 'open' AND s.scope_category IS NULL
         AND s.scope_location = f.location
         AND lower(btrim(s.scope_shelf)) = lower(btrim(t.code))
       ORDER BY s.started_at DESC
       LIMIT 1
    ) oc ON TRUE
   WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.floor_plan_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_plan_summary(UUID) TO service_role;

-- ── Pieces whose shelf name is not on the plan ──────────────────────────────
-- On hand (available + held), a shelf name, and no tray of the same location
-- with that code. Grouped by location + the name as written most often.

CREATE OR REPLACE FUNCTION public.floor_unplaced(p_tenant UUID)
RETURNS TABLE (location inventory_location, shelf_key TEXT, shelf TEXT, pieces INTEGER)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.location,
         lower(btrim(i.shelf_location)) AS shelf_key,
         mode() WITHIN GROUP (ORDER BY btrim(i.shelf_location)) AS shelf,
         count(*)::int
    FROM inventory_items i
   WHERE i.tenant_id = p_tenant
     AND floor_piece_on_hand(i.status, i.deleted_at)
     AND i.shelf_location IS NOT NULL AND btrim(i.shelf_location) <> ''
     AND NOT EXISTS (
       SELECT 1 FROM floor_trays t
         JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
        WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL
          AND f.location = i.location
          AND lower(btrim(t.code)) = lower(btrim(i.shelf_location)))
   GROUP BY i.location, lower(btrim(i.shelf_location))
   ORDER BY count(*) DESC, 2
   LIMIT 500
$$;
REVOKE ALL ON FUNCTION public.floor_unplaced(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_unplaced(UUID) TO service_role;

-- Move every on-hand piece of one (location, shelf name) group into a tray.
-- Refused when the tray is not this store's. Returns how many moved.

CREATE OR REPLACE FUNCTION public.floor_move_pieces(
  p_tenant UUID,
  p_user UUID,
  p_location inventory_location,
  p_shelf_key TEXT,
  p_tray UUID
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code TEXT;
  v_loc  inventory_location;
  v_n    INTEGER;
BEGIN
  SELECT t.code, f.location INTO v_code, v_loc
    FROM floor_trays t JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
   WHERE t.id = p_tray AND t.tenant_id = p_tenant AND t.deleted_at IS NULL;
  IF v_code IS NULL OR v_loc IS NULL THEN
    RAISE EXCEPTION 'floor_tray_not_found' USING ERRCODE = 'P0001';
  END IF;

  UPDATE inventory_items i
     SET location = v_loc, shelf_location = v_code, updated_by = p_user
   WHERE i.tenant_id = p_tenant
     AND floor_piece_on_hand(i.status, i.deleted_at)
     AND i.location = p_location
     AND i.shelf_location IS NOT NULL
     AND lower(btrim(i.shelf_location)) = lower(btrim(p_shelf_key));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.floor_move_pieces(UUID, UUID, inventory_location, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_move_pieces(UUID, UUID, inventory_location, TEXT, UUID) TO service_role;
