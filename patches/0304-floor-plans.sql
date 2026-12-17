-- 0304 — The store floor plan: showcases, wall cases, the vault and their
-- trays (Eddy, 2026-12-17; PLAN-2026-12-17-store-floor-plan.md, phase F1).
--
-- ONE drawing per store (tenant_id UNIQUE; a chain_hq has none). A tray IS a
-- named shelf: a piece is "in tray A1-T3" when its location is the tray's
-- case's location and lower(btrim(shelf_location)) = lower(btrim(code)) — the
-- same match count_start uses for scope_shelf, so counts and RFID need no
-- change.
--
-- All three tables: RLS ON, NO policy. Reads and writes go through the
-- service role after requireStaff / the permission 'inventory.floor_plan'.
-- The functions are service_role only (rule 53).

-- ── Tables ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.floor_plans (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT 'Sales floor'
              CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  width_ft    NUMERIC(6,1) NOT NULL CHECK (width_ft BETWEEN 5 AND 200),
  depth_ft    NUMERIC(6,1) NOT NULL CHECK (depth_ft BETWEEN 5 AND 200),
  -- Bumped by every save; a save from a page that read an older version is
  -- refused (floor_plan_changed).
  version     INTEGER NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  UUID REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS public.floor_fixtures (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_id        UUID NOT NULL REFERENCES public.floor_plans(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL
                 CHECK (kind IN ('showcase','wall_case','vault','safe','counter','door','other')),
  code           TEXT NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 20),
  name           TEXT CHECK (name IS NULL OR char_length(name) <= 80),
  -- Which inventory_location its pieces carry. A counter or a door holds none.
  location       inventory_location,
  x_ft           NUMERIC(6,1) NOT NULL CHECK (x_ft >= 0 AND x_ft * 2 = trunc(x_ft * 2)),
  y_ft           NUMERIC(6,1) NOT NULL CHECK (y_ft >= 0 AND y_ft * 2 = trunc(y_ft * 2)),
  width_ft       NUMERIC(6,1) NOT NULL CHECK (width_ft >= 0.5 AND width_ft * 2 = trunc(width_ft * 2)),
  depth_ft       NUMERIC(6,1) NOT NULL CHECK (depth_ft >= 0.5 AND depth_ft * 2 = trunc(depth_ft * 2)),
  trays_per_row  INTEGER NOT NULL DEFAULT 4 CHECK (trays_per_row BETWEEN 1 AND 20),
  position       INTEGER NOT NULL DEFAULT 0,
  deleted_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT floor_fixtures_no_place_for_counter_door
    CHECK (kind NOT IN ('counter','door') OR location IS NULL),
  CONSTRAINT floor_fixtures_not_transfer
    CHECK (location IS NULL OR location <> 'transfer')
);
CREATE UNIQUE INDEX IF NOT EXISTS floor_fixtures_code_uq
  ON public.floor_fixtures (tenant_id, lower(btrim(code))) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS floor_fixtures_plan_idx ON public.floor_fixtures (plan_id);

CREATE TABLE IF NOT EXISTS public.floor_trays (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  fixture_id  UUID NOT NULL REFERENCES public.floor_fixtures(id) ON DELETE CASCADE,
  -- = the shelf_location text of its pieces (scope_shelf is 1–60 too).
  code        TEXT NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 60),
  holds       TEXT CHECK (holds IS NULL OR char_length(holds) <= 80),
  position    INTEGER NOT NULL DEFAULT 0,
  deleted_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS floor_trays_code_uq
  ON public.floor_trays (tenant_id, lower(btrim(code))) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS floor_trays_fixture_idx ON public.floor_trays (fixture_id);

-- Finding the pieces of a tray.
CREATE INDEX IF NOT EXISTS inventory_items_shelf_idx
  ON public.inventory_items (tenant_id, lower(btrim(shelf_location)))
  WHERE deleted_at IS NULL AND shelf_location IS NOT NULL;

ALTER TABLE public.floor_plans    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.floor_fixtures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.floor_trays    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.floor_plans    FROM anon, authenticated;
REVOKE ALL ON TABLE public.floor_fixtures FROM anon, authenticated;
REVOKE ALL ON TABLE public.floor_trays    FROM anon, authenticated;

COMMENT ON TABLE public.floor_plans IS
  'One drawing per store (patches/0304). RLS on, NO policy: service role after the check.';
COMMENT ON TABLE public.floor_trays IS
  'A tray = a named shelf. Its pieces: location = the case''s location AND lower(btrim(shelf_location)) = lower(btrim(code)).';

-- ── Pieces "on hand" in a place ─────────────────────────────────────────────
-- available + held: what a tray should physically hold right now.

CREATE OR REPLACE FUNCTION public.floor_piece_on_hand(p_status inventory_status, p_deleted TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE
AS $$ SELECT p_deleted IS NULL AND p_status IN ('available','held') $$;

-- ── Save the whole drawing in one transaction ───────────────────────────────
-- p_plan = { name, width_ft, depth_ft, fixtures: [ { id?, kind, code, name,
--   location, x_ft, y_ft, width_ft, depth_ft, trays_per_row,
--   trays: [ { id?, code, holds } ] } ] }
-- A tray kept with a new code, or under a case of another location, takes its
-- pieces with it (their shelf_location / location follow). A tray or case
-- removed while pieces are in it is refused: floor_tray_has_pieces:<code>:<n>.
-- Returns the new version.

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

  -- One editor at a time: the version the page read must still be current.
  SELECT * INTO v_plan FROM floor_plans WHERE tenant_id = p_tenant FOR UPDATE;
  IF FOUND THEN
    IF v_plan.version IS DISTINCT FROM p_expect_version THEN
      RAISE EXCEPTION 'floor_plan_changed' USING ERRCODE = 'P0001';
    END IF;
    UPDATE floor_plans
       SET name = btrim(p_plan ->> 'name'),
           width_ft = (p_plan ->> 'width_ft')::numeric,
           depth_ft = (p_plan ->> 'depth_ft')::numeric,
           version = version + 1,
           updated_at = now(),
           updated_by = p_user
     WHERE id = v_plan.id
     RETURNING * INTO v_plan;
  ELSE
    IF p_expect_version IS NOT NULL AND p_expect_version <> 0 THEN
      RAISE EXCEPTION 'floor_plan_changed' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO floor_plans (tenant_id, name, width_ft, depth_ft, updated_by)
    VALUES (p_tenant, btrim(p_plan ->> 'name'), (p_plan ->> 'width_ft')::numeric,
            (p_plan ->> 'depth_ft')::numeric, p_user)
    RETURNING * INTO v_plan;
  END IF;
  v_version := v_plan.version;

  -- Work tables (dropped first: a second call in the same transaction).
  DROP TABLE IF EXISTS _fp_old, _fp_keep_fix, _fp_new_tray, _fp_moves;

  -- The trays as they are BEFORE this save, with their pieces' place.
  CREATE TEMP TABLE _fp_old ON COMMIT DROP AS
    SELECT t.id AS tray_id, t.code, f.location
      FROM floor_trays t JOIN floor_fixtures f ON f.id = t.fixture_id
     WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL AND f.deleted_at IS NULL;

  -- What the page sends: fixture ids kept, tray ids kept (with new place).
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
          -- Kept: written after the removals (codes may be swapped).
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
          -- New trays are parked deleted and switched on below, after the
          -- removals, so a code freed in this save can be reused.
          INSERT INTO _fp_new_tray VALUES (v_tray_id, btrim(v_tray ->> 'code'), v_loc);
        END IF;
        v_tpos := v_tpos + 1;
      END LOOP;
    END IF;
  END LOOP;

  -- A tray that leaves the drawing must be empty.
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

  -- Pieces of a kept tray whose code or case location changes, worked out
  -- from the OLD state before anything moves.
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

  -- Removed trays and fixtures.
  UPDATE floor_trays t SET deleted_at = now(), updated_at = now()
   WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM _fp_new_tray n WHERE n.tray_id = t.id);
  UPDATE floor_fixtures f SET deleted_at = now(), updated_at = now()
   WHERE f.tenant_id = p_tenant AND f.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM _fp_keep_fix k WHERE k.id = f.id);

  -- Codes: park every kept tray, then give each its code (swaps work).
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

-- ── Pieces per tray ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.floor_plan_summary(p_tenant UUID)
RETURNS TABLE (tray_id UUID, pieces INTEGER, cost_value NUMERIC)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.id, count(i.id)::int, COALESCE(sum(i.cost_basis), 0)
    FROM floor_trays t
    JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
    LEFT JOIN inventory_items i
      ON i.tenant_id = p_tenant
     AND i.location = f.location
     AND i.shelf_location IS NOT NULL
     AND lower(btrim(i.shelf_location)) = lower(btrim(t.code))
     AND floor_piece_on_hand(i.status, i.deleted_at)
   WHERE t.tenant_id = p_tenant AND t.deleted_at IS NULL
   GROUP BY t.id
$$;
REVOKE ALL ON FUNCTION public.floor_plan_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_plan_summary(UUID) TO service_role;

-- The pieces in one tray (at most 500, newest first).
CREATE OR REPLACE FUNCTION public.floor_tray_pieces(p_tenant UUID, p_tray UUID)
RETURNS TABLE (id UUID, sku TEXT, description TEXT, status inventory_status, list_price NUMERIC)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.id, i.sku, i.description, i.status, i.list_price
    FROM floor_trays t
    JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
    JOIN inventory_items i
      ON i.tenant_id = p_tenant
     AND i.location = f.location
     AND i.shelf_location IS NOT NULL
     AND lower(btrim(i.shelf_location)) = lower(btrim(t.code))
     AND floor_piece_on_hand(i.status, i.deleted_at)
   WHERE t.id = p_tray AND t.tenant_id = p_tenant AND t.deleted_at IS NULL
   ORDER BY i.created_at DESC
   LIMIT 500
$$;
REVOKE ALL ON FUNCTION public.floor_tray_pieces(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_tray_pieces(UUID, UUID) TO service_role;
