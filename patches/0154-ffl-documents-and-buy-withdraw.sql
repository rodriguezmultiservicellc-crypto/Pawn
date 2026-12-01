-- ───────────────────────────────────────────────────────────────────────────
-- 0154 — FFL: license copies bucket; a buy that did not complete leaves the
--        gun log as "entered in error", never as an open line
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0153.
--
-- 1. Private bucket ffl-documents (the other licensee's license copy on a
--    transfer). Written and read ONLY with the service role after the role
--    check (like brand-assets, 0150): NO storage.objects policy is added.
-- 2. createPurchaseAction writes its pieces one by one and, if a later one
--    fails, soft-deletes the ones it wrote (withdraw). A firearm among them
--    already had its book line (0153). Soft-deleting a firearm now marks its
--    open PURCHASE line void ("Buy not completed", with a correction row);
--    soft-deleting any other firearm still on the book is refused.
-- RLS: no policy added or changed.
-- ───────────────────────────────────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ffl-documents', 'ffl-documents', FALSE, 5242880,
        ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION ffl_book_on_inventory_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_line ffl_book%ROWTYPE;
BEGIN
  IF NOT NEW.is_firearm OR NEW.deleted_at IS NULL OR OLD.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_line FROM ffl_book
   WHERE inventory_item_id = NEW.id AND disposed_on IS NULL AND voided_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF v_line.acq_kind <> 'purchase' THEN
    RAISE EXCEPTION 'ffl_firearm_status' USING ERRCODE = 'P0001',
      DETAIL = 'A firearm on the book cannot be deleted';
  END IF;
  PERFORM set_config('app.ffl_book_correct', 'on', true);
  UPDATE ffl_book SET voided_at = NOW(), void_reason = 'Buy not completed' WHERE id = v_line.id;
  PERFORM set_config('app.ffl_book_correct', 'off', true);
  INSERT INTO ffl_book_corrections (tenant_id, book_id, field, old_value, new_value, reason, user_id)
  VALUES (NEW.tenant_id, v_line.id, 'voided', NULL, 'entered in error', 'Buy not completed', auth.uid());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_on_inventory_delete ON inventory_items;
CREATE TRIGGER trg_ffl_book_on_inventory_delete AFTER UPDATE OF deleted_at ON inventory_items
FOR EACH ROW EXECUTE FUNCTION ffl_book_on_inventory_delete();

-- 3. ffl_transfer_in (0153) without a cost failed: inventory cost_basis is NOT NULL.
--    Same function, cost defaults to 0. Signature unchanged → grants kept.
--    p_items: [{manufacturer, importer, model, serial_number, firearm_type,
--    caliber, description, cost}]
CREATE OR REPLACE FUNCTION ffl_transfer_in(
  p_tenant_id UUID, p_user_id UUID, p_date DATE, p_ffl TEXT, p_name TEXT, p_address TEXT,
  p_license_path TEXT, p_carrier TEXT, p_tracking TEXT, p_notes TEXT, p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t   ffl_transfers%ROWTYPE;
  it    JSONB;
  v_inv UUID;
BEGIN
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'ffl_items_required' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO ffl_transfers (tenant_id, direction, transfer_number, transfer_date, other_ffl_number, other_name,
                             other_address, license_copy_path, carrier, tracking_number, notes, created_by)
  VALUES (p_tenant_id, 'in', 'TI-' || lpad(next_tenant_counter(p_tenant_id, 'ffl_transfer_in')::text, 6, '0'),
          COALESCE(p_date, ffl_shop_today(p_tenant_id)), btrim(p_ffl), btrim(p_name), btrim(p_address),
          p_license_path, NULLIF(btrim(COALESCE(p_carrier, '')), ''), NULLIF(btrim(COALESCE(p_tracking, '')), ''),
          NULLIF(btrim(COALESCE(p_notes, '')), ''), p_user_id)
  RETURNING * INTO v_t;

  PERFORM set_config('app.ffl_transfer', 'on', true);
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF NULLIF(btrim(COALESCE(it->>'manufacturer', '')), '') IS NULL OR NULLIF(btrim(COALESCE(it->>'model', '')), '') IS NULL THEN
      RAISE EXCEPTION 'ffl_item_incomplete' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO inventory_items (
      tenant_id, sku, sku_number, description, category, source, status, location,
      brand, model, serial_number, is_firearm, firearm_type, firearm_caliber, firearm_importer,
      acquired_at, acquired_cost, cost_basis, created_by, updated_by
    ) VALUES (
      p_tenant_id, '', 0,
      COALESCE(NULLIF(btrim(COALESCE(it->>'description', '')), ''),
               btrim(concat_ws(' ', it->>'manufacturer', it->>'model', it->>'caliber'))),
      'other', 'new_stock', 'available', 'safe',
      btrim(it->>'manufacturer'), btrim(it->>'model'), NULLIF(btrim(COALESCE(it->>'serial_number', '')), ''),
      TRUE, NULLIF(it->>'firearm_type', ''), NULLIF(btrim(COALESCE(it->>'caliber', '')), ''),
      NULLIF(btrim(COALESCE(it->>'importer', '')), ''),
      NOW(), COALESCE(NULLIF(it->>'cost', '')::numeric, 0), COALESCE(NULLIF(it->>'cost', '')::numeric, 0), p_user_id, p_user_id
    ) RETURNING id INTO v_inv;

    INSERT INTO ffl_book (
      tenant_id, line_number, manufacturer, importer, model, serial_number, firearm_type, caliber,
      acquired_on, acq_kind, acq_name, acq_address, acq_ffl_number, acq_transfer_id, inventory_item_id, created_by
    ) VALUES (
      p_tenant_id, next_tenant_counter(p_tenant_id, 'ffl_book'),
      btrim(it->>'manufacturer'), NULLIF(btrim(COALESCE(it->>'importer', '')), ''), btrim(it->>'model'),
      NULLIF(btrim(COALESCE(it->>'serial_number', '')), ''), NULLIF(it->>'firearm_type', ''),
      NULLIF(btrim(COALESCE(it->>'caliber', '')), ''),
      v_t.transfer_date, 'transfer_in', v_t.other_name, v_t.other_address, v_t.other_ffl_number, v_t.id, v_inv, p_user_id
    );
  END LOOP;
  PERFORM set_config('app.ffl_transfer', 'off', true);
  RETURN v_t.id;
END;
$$;

NOTIFY pgrst, 'reload schema';
