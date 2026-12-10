-- 0220: void a receipt (Eddy, 2026-12-09: the cameo RCV-000006 — its piece
-- was deleted, the $50 still showed owed to Quality Gold).
--
-- inventory_receipt_void(tenant, actor, receipt, reason) — ONLY writer of the
-- void columns (flag app.receipt_void). Allowed while:
--   * nothing is paid on it (paid_total = 0: void the vendor payments first),
--   * every piece still on it is in stock: status 'available', not held for
--     an order, not a firearm (the gun log decides those, rule 43).
-- Then: its live pieces are soft-deleted ('entered_in_error', by the actor),
-- the receipt is VOIDED (voided_at / voided_by / void_reason) and owes
-- nothing. A voided receipt never changes again, takes no payment, and its
-- pieces cannot be restored.

ALTER TABLE public.inventory_receipts
  ADD COLUMN IF NOT EXISTS voided_at   timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by   uuid,
  ADD COLUMN IF NOT EXISTS void_reason text;
ALTER TABLE public.inventory_receipts
  ADD CONSTRAINT inventory_receipts_void_shape
  CHECK ((voided_at IS NULL) = (void_reason IS NULL) AND (void_reason IS NULL OR length(void_reason) BETWEEN 1 AND 500));

-- Void columns only through the function; a voided receipt is frozen.
CREATE OR REPLACE FUNCTION public.inventory_receipts_void_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'receipt_voided' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.voided_at IS DISTINCT FROM OLD.voided_at
      OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
      OR NEW.void_reason IS DISTINCT FROM OLD.void_reason)
     AND current_setting('app.receipt_void', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'receipt_void_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_receipts_void_guard ON public.inventory_receipts;
CREATE TRIGGER trg_inventory_receipts_void_guard
  BEFORE UPDATE ON public.inventory_receipts
  FOR EACH ROW EXECUTE FUNCTION public.inventory_receipts_void_guard();

-- No payment goes on a voided receipt.
CREATE OR REPLACE FUNCTION public.vendor_payment_allocations_voided_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM inventory_receipts WHERE id = NEW.receipt_id AND voided_at IS NOT NULL) THEN
    RAISE EXCEPTION 'payment_invoice_voided' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_vendor_payment_allocations_voided_receipt ON public.vendor_payment_allocations;
CREATE TRIGGER trg_vendor_payment_allocations_voided_receipt
  BEFORE INSERT ON public.vendor_payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.vendor_payment_allocations_voided_receipt();

-- A piece of a voided receipt is not restored (it was never received).
CREATE OR REPLACE FUNCTION public.inventory_restore_receipt_voided()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL AND NEW.receipt_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM inventory_receipts WHERE id = NEW.receipt_id AND voided_at IS NOT NULL) THEN
    RAISE EXCEPTION 'inventory_restore_receipt_voided' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_restore_receipt_voided ON public.inventory_items;
CREATE TRIGGER trg_inventory_restore_receipt_voided
  BEFORE UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_restore_receipt_voided();

CREATE OR REPLACE FUNCTION public.inventory_receipt_void(
  p_tenant_id uuid, p_actor uuid, p_receipt_id uuid, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r inventory_receipts%ROWTYPE;
  v_blocked integer;
  v_deleted integer;
BEGIN
  IF nullif(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'receipt_void_reason' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM inventory_receipts
   WHERE id = p_receipt_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'receipt_not_found' USING ERRCODE = 'P0001'; END IF;
  IF r.voided_at IS NOT NULL THEN RAISE EXCEPTION 'receipt_already_voided' USING ERRCODE = 'P0001'; END IF;
  IF r.paid_total > 0 THEN RAISE EXCEPTION 'receipt_void_paid' USING ERRCODE = 'P0001'; END IF;

  SELECT count(*) INTO v_blocked FROM inventory_items i
   WHERE i.receipt_id = r.id AND i.tenant_id = p_tenant_id AND i.deleted_at IS NULL
     AND (i.status <> 'available' OR i.reserved_order_id IS NOT NULL OR i.is_firearm);
  IF v_blocked > 0 THEN
    RAISE EXCEPTION 'receipt_void_items_moved:%', v_blocked USING ERRCODE = 'P0001';
  END IF;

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

REVOKE ALL ON FUNCTION public.inventory_receipt_void(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_receipt_void(uuid, uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.inventory_receipts_void_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vendor_payment_allocations_voided_receipt() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_restore_receipt_voided() FROM PUBLIC, anon, authenticated;
