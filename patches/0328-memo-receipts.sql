-- 0328: a delivery received ON MEMO (Eddy, 2026-12-19: "lets finish memo").
--
-- Receiving → "Received on memo": the receipt records the delivery (who, what,
-- each piece's agreed cost) but OWES NOTHING — the vendor is owed piece by
-- piece, by the memo bill (MB-…) the piece's own trigger writes when it sells
-- (patches/0325). Every piece on it goes on memo with its own cost, in the
-- SAME transaction as the receipt: one with no cost refuses the whole receipt.
--
--   inventory_receipts.on_memo   set ONLY by inventory_receipt_create_memo()
--                                (guard, flag app.memo_write); never changed.
--   A memo receipt takes no payment (trigger on vendor_payment_allocations),
--   and is never paid at the counter (refused).

ALTER TABLE public.inventory_receipts
  ADD COLUMN IF NOT EXISTS on_memo BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ BEGIN
  ALTER TABLE public.inventory_receipts ADD CONSTRAINT inventory_receipts_on_memo_kind
    CHECK (NOT on_memo OR kind = 'stock');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- kind / memo_id / on_memo: written only by the memo functions.
CREATE OR REPLACE FUNCTION public.inventory_receipts_kind_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (NEW.kind = 'memo_bill' OR NEW.on_memo) AND current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
    END IF;
  ELSIF (NEW.kind, NEW.memo_id) IS DISTINCT FROM (OLD.kind, OLD.memo_id)
     OR (NEW.on_memo IS DISTINCT FROM OLD.on_memo AND (OLD.on_memo OR current_setting('app.memo_write', true) IS DISTINCT FROM 'on')) THEN
    RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

-- No payment goes on a memo receipt (its pieces' memo bills carry the money).
CREATE OR REPLACE FUNCTION public.vendor_payment_allocations_memo_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM inventory_receipts WHERE id = NEW.receipt_id AND on_memo) THEN
    RAISE EXCEPTION 'payment_invoice_memo' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_vendor_payment_allocations_memo_receipt ON public.vendor_payment_allocations;
CREATE TRIGGER trg_vendor_payment_allocations_memo_receipt
  BEFORE INSERT ON public.vendor_payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.vendor_payment_allocations_memo_receipt();

-- The receipt, then every piece on memo — one transaction.
CREATE OR REPLACE FUNCTION public.inventory_receipt_create_memo(
  p_tenant_id UUID, p_receipt JSONB, p_actor UUID, p_return_by DATE
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID;
  v_items JSONB;
  r JSONB;
BEGIN
  IF p_receipt->'payment' IS NOT NULL AND jsonb_typeof(p_receipt->'payment') <> 'null' THEN
    RAISE EXCEPTION 'memo_receipt_paid' USING ERRCODE = 'P0001';
  END IF;
  v_id := inventory_receipt_create(p_tenant_id, p_receipt, p_actor);

  PERFORM set_config('app.memo_write', 'on', true);
  UPDATE inventory_receipts SET on_memo = TRUE WHERE id = v_id AND tenant_id = p_tenant_id;
  PERFORM set_config('app.memo_write', 'off', true);

  SELECT jsonb_agg(jsonb_build_object('item_id', i.id) ORDER BY i.sku_number) INTO v_items
    FROM inventory_items i WHERE i.receipt_id = v_id AND i.tenant_id = p_tenant_id AND i.deleted_at IS NULL;
  r := memo_start(p_tenant_id, p_actor, (p_receipt->>'vendor_id')::UUID, v_items, p_return_by, NULL);
  IF jsonb_array_length(r->'skipped') > 0 THEN
    -- A piece with no cost (or anything else) stops the whole delivery.
    RAISE EXCEPTION 'memo_receipt_piece:%', r->'skipped'->0->>'why' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.inventory_receipt_create_memo(UUID, JSONB, UUID, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_receipt_create_memo(UUID, JSONB, UUID, DATE) TO service_role;
REVOKE ALL ON FUNCTION public.vendor_payment_allocations_memo_receipt() FROM PUBLIC, anon, authenticated;

-- A memo receipt entered by mistake is voided like any receipt: its pieces'
-- open memos end first ('cancelled', "receipt voided"), then the pieces are
-- removed as before. Same body as 0325's otherwise.
CREATE OR REPLACE FUNCTION public.inventory_receipt_void(
  p_tenant_id uuid, p_actor uuid, p_receipt_id uuid, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r inventory_receipts%ROWTYPE;
  v_blocked integer;
  v_deleted integer;
  m RECORD;
BEGIN
  IF nullif(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'receipt_void_reason' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM inventory_receipts
   WHERE id = p_receipt_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'receipt_not_found' USING ERRCODE = 'P0001'; END IF;
  IF r.kind = 'memo_bill' THEN RAISE EXCEPTION 'receipt_void_memo_bill' USING ERRCODE = 'P0001'; END IF;
  IF r.voided_at IS NOT NULL THEN RAISE EXCEPTION 'receipt_already_voided' USING ERRCODE = 'P0001'; END IF;
  IF r.paid_total > 0 THEN RAISE EXCEPTION 'receipt_void_paid' USING ERRCODE = 'P0001'; END IF;

  SELECT count(*) INTO v_blocked FROM inventory_items i
   WHERE i.receipt_id = r.id AND i.tenant_id = p_tenant_id AND i.deleted_at IS NULL
     AND (i.status <> 'available' OR i.reserved_order_id IS NOT NULL OR i.is_firearm);
  IF v_blocked > 0 THEN
    RAISE EXCEPTION 'receipt_void_items_moved:%', v_blocked USING ERRCODE = 'P0001';
  END IF;

  FOR m IN SELECT mm.id FROM inventory_memos mm JOIN inventory_items i ON i.memo_id = mm.id
            WHERE i.receipt_id = r.id AND i.tenant_id = p_tenant_id AND i.deleted_at IS NULL LOOP
    PERFORM memo_end(p_tenant_id, p_actor, m.id, 'cancelled', 'Receipt voided');
  END LOOP;

  UPDATE inventory_items
     SET deleted_at = now(), deleted_by = p_actor, deleted_reason = 'entered_in_error', updated_by = p_actor
   WHERE receipt_id = r.id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  PERFORM set_config('app.receipt_void', 'on', true);
  UPDATE inventory_receipts
     SET voided_at = now(), voided_by = p_actor, void_reason = left(btrim(p_reason), 500)
   WHERE id = r.id;
  PERFORM set_config('app.receipt_void', 'off', true);

  RETURN jsonb_build_object('receipt_number', r.receipt_number, 'pieces_removed', v_deleted, 'total', r.total_cost);
END $$;

NOTIFY pgrst, 'reload schema';
