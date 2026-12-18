-- 0306 — Floor plan F3: fill a tray by reads (Eddy, 2026-12-17: "build F3,
-- fill a tray with RFID").
--
-- floor_place_piece puts ONE piece in a tray: its location becomes the case's
-- location and its shelf_location the tray's code — the same text match as
-- count_start's scope_shelf (rule 81), so nothing else changes. Only a piece
-- on hand (available or held) may be placed: a sold or scrapped piece has
-- left the floor. A piece already in that tray answers 'already' and is not
-- written. The app reads the tag / barcode (resolveScan, rule 71) and checks
-- the permission 'inventory.floor_plan' first; this function is service role
-- only.

CREATE OR REPLACE FUNCTION public.floor_place_piece(
  p_tenant UUID,
  p_user UUID,
  p_tray UUID,
  p_item UUID
) RETURNS TABLE (
  result TEXT,
  from_location inventory_location,
  from_shelf TEXT,
  to_location inventory_location,
  tray_code TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code   TEXT;
  v_loc    inventory_location;
  v_status inventory_status;
  v_del    TIMESTAMPTZ;
  v_from_l inventory_location;
  v_from_s TEXT;
BEGIN
  SELECT t.code, f.location INTO v_code, v_loc
    FROM floor_trays t JOIN floor_fixtures f ON f.id = t.fixture_id AND f.deleted_at IS NULL
   WHERE t.id = p_tray AND t.tenant_id = p_tenant AND t.deleted_at IS NULL;
  IF v_code IS NULL OR v_loc IS NULL THEN
    RAISE EXCEPTION 'floor_tray_not_found' USING ERRCODE = 'P0001';
  END IF;

  SELECT i.status, i.deleted_at, i.location, i.shelf_location
    INTO v_status, v_del, v_from_l, v_from_s
    FROM inventory_items i
   WHERE i.id = p_item AND i.tenant_id = p_tenant
   FOR UPDATE;
  IF NOT FOUND OR v_del IS NOT NULL THEN
    RAISE EXCEPTION 'floor_piece_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT floor_piece_on_hand(v_status, v_del) THEN
    RAISE EXCEPTION 'floor_piece_not_on_hand:%', v_status USING ERRCODE = 'P0001';
  END IF;

  IF v_from_l = v_loc AND v_from_s IS NOT NULL AND lower(btrim(v_from_s)) = lower(btrim(v_code)) THEN
    RETURN QUERY SELECT 'already'::TEXT, v_from_l, v_from_s, v_loc, v_code;
    RETURN;
  END IF;

  UPDATE inventory_items
     SET location = v_loc, shelf_location = v_code, updated_by = p_user
   WHERE id = p_item AND tenant_id = p_tenant;

  RETURN QUERY SELECT 'placed'::TEXT, v_from_l, v_from_s, v_loc, v_code;
END;
$$;
REVOKE ALL ON FUNCTION public.floor_place_piece(UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.floor_place_piece(UUID, UUID, UUID, UUID) TO service_role;
