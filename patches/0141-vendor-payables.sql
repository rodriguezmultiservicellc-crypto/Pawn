-- 0141 — What the shop owes its vendors (Eddy, 2026-11-29): "some invoices
-- are paid and some are owed — keep track of what is owed to vendors and
-- what invoices have been paid."
--
-- How it works
--   * A receipt (0140) gets TERMS: 'due_on_receipt' or 'net' (net_days),
--     and a due date (received_on + net_days). Paid at the counter = a
--     payment recorded with the receipt, in the same transaction.
--   * vendor_payments — money paid to a vendor (date, method, check # /
--     reference). One payment can pay several of that vendor's invoices, in
--     full or in part: vendor_payment_allocations. A payment is never
--     edited or deleted; a mistake is VOIDED (reason, who, when), which
--     takes its allocations off the invoices.
--   * inventory_receipts.paid_total is what has been paid on an invoice.
--     It is written ONLY by vendor_payment_record / vendor_payment_void
--     (guard trigger, transaction-local flag). Balance = total_cost -
--     paid_total; an allocation can never take an invoice past its total.
--   * Cash (Eddy: ask each time): a cash payment says whether it was TAKEN
--     FROM THE REGISTER DRAWER (from_drawer). Those, and only those, are
--     cash out of the drawer (loadDrawerCash, rule 24); a void of one counts
--     back on the day of the void (as a pawn payment's reversal, rule 23).
--
-- RLS: enabled on the two new tables with NO policy — service-role reads
-- after the role check (owner / chain_admin / manager), like 0140. No
-- existing policy is added or changed (rule 1). Money NUMERIC(18,4).

-- ── Terms + paid on receipts ──────────────────────────────────────────────
ALTER TABLE public.inventory_receipts
  ADD COLUMN IF NOT EXISTS terms      TEXT NOT NULL DEFAULT 'due_on_receipt'
    CHECK (terms IN ('due_on_receipt', 'net')),
  ADD COLUMN IF NOT EXISTS net_days   INTEGER CHECK (net_days IS NULL OR net_days BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS due_on     DATE,
  ADD COLUMN IF NOT EXISTS paid_total NUMERIC(18,4) NOT NULL DEFAULT 0;
UPDATE public.inventory_receipts SET due_on = received_on WHERE due_on IS NULL;
ALTER TABLE public.inventory_receipts ALTER COLUMN due_on SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE public.inventory_receipts ADD CONSTRAINT inventory_receipts_terms_days
    CHECK ((terms = 'net') = (net_days IS NOT NULL));
  ALTER TABLE public.inventory_receipts ADD CONSTRAINT inventory_receipts_paid_range
    CHECK (paid_total >= 0 AND paid_total <= total_cost);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_inventory_receipts_open
  ON public.inventory_receipts (tenant_id, vendor_id, due_on)
  WHERE deleted_at IS NULL AND paid_total < total_cost;

-- ── Payments ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vendor_payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  payment_number  TEXT NOT NULL,
  vendor_id       UUID NOT NULL REFERENCES public.vendors(id),
  paid_on         DATE NOT NULL,
  amount          NUMERIC(18,4) NOT NULL CHECK (amount > 0),
  method          TEXT NOT NULL CHECK (method IN ('cash', 'check', 'card', 'transfer', 'other')),
  reference       TEXT CHECK (reference IS NULL OR length(reference) <= 80),
  -- Cash taken out of the open register drawer (Eddy: ask each time).
  from_drawer     BOOLEAN NOT NULL DEFAULT FALSE,
  notes           TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  created_by      UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at       TIMESTAMPTZ,
  voided_by       UUID REFERENCES auth.users(id),
  void_reason     TEXT CHECK (void_reason IS NULL OR length(void_reason) <= 500),
  CHECK (NOT from_drawer OR method = 'cash'),
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_payments_number
  ON public.vendor_payments (tenant_id, payment_number);
CREATE INDEX IF NOT EXISTS idx_vendor_payments_vendor
  ON public.vendor_payments (tenant_id, vendor_id, paid_on DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_payments_drawer
  ON public.vendor_payments (tenant_id, created_at) WHERE from_drawer;

CREATE TABLE IF NOT EXISTS public.vendor_payment_allocations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  payment_id  UUID NOT NULL REFERENCES public.vendor_payments(id),
  receipt_id  UUID NOT NULL REFERENCES public.inventory_receipts(id),
  amount      NUMERIC(18,4) NOT NULL CHECK (amount > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payment_id, receipt_id)
);
CREATE INDEX IF NOT EXISTS idx_vendor_payment_allocations_receipt
  ON public.vendor_payment_allocations (receipt_id);

ALTER TABLE public.vendor_payments            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_payment_allocations ENABLE ROW LEVEL SECURITY;

-- Payments and allocations are append-only: a payment row changes only to
-- be voided (once), an allocation never.
CREATE OR REPLACE FUNCTION public.vendor_payments_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'vendor_payment_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'vendor_payment_allocations' THEN
    RAISE EXCEPTION 'vendor_payment_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.voided_at IS NOT NULL
     OR (NEW.tenant_id, NEW.payment_number, NEW.vendor_id, NEW.paid_on, NEW.amount, NEW.method,
         NEW.reference, NEW.from_drawer, NEW.notes, NEW.created_by, NEW.created_at)
        IS DISTINCT FROM
        (OLD.tenant_id, OLD.payment_number, OLD.vendor_id, OLD.paid_on, OLD.amount, OLD.method,
         OLD.reference, OLD.from_drawer, OLD.notes, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'vendor_payment_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_vendor_payments_guard ON public.vendor_payments;
CREATE TRIGGER trg_vendor_payments_guard
  BEFORE UPDATE OR DELETE ON public.vendor_payments
  FOR EACH ROW EXECUTE FUNCTION public.vendor_payments_guard();
DROP TRIGGER IF EXISTS trg_vendor_payment_allocations_guard ON public.vendor_payment_allocations;
CREATE TRIGGER trg_vendor_payment_allocations_guard
  BEFORE UPDATE OR DELETE ON public.vendor_payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.vendor_payments_guard();

-- paid_total is written only by the payment functions.
CREATE OR REPLACE FUNCTION public.inventory_receipts_paid_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.paid_total IS DISTINCT FROM OLD.paid_total
     AND current_setting('app.vendor_ap_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'receipt_paid_total_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_inventory_receipts_paid_guard ON public.inventory_receipts;
CREATE TRIGGER trg_inventory_receipts_paid_guard
  BEFORE UPDATE ON public.inventory_receipts
  FOR EACH ROW EXECUTE FUNCTION public.inventory_receipts_paid_guard();

-- ── Record a payment ──────────────────────────────────────────────────────
-- p_payment: { vendor_id, paid_on, amount, method, reference?, from_drawer?,
--              notes?, allocations: [ { receipt_id, amount } ] }
-- The allocations must add up to the amount, each to an open invoice of
-- that vendor, never more than what is left on it. Returns the payment id.
CREATE OR REPLACE FUNCTION public.vendor_payment_record(
  p_tenant_id UUID, p_payment JSONB, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vendor_id  UUID := (p_payment->>'vendor_id')::UUID;
  v_amount     NUMERIC := ROUND((p_payment->>'amount')::NUMERIC, 2);
  v_method     TEXT := p_payment->>'method';
  v_drawer     BOOLEAN := COALESCE((p_payment->>'from_drawer')::BOOLEAN, FALSE);
  v_paid_on    DATE := (p_payment->>'paid_on')::DATE;
  v_id         UUID;
  v_number     BIGINT;
  v_alloc      JSONB;
  v_rec        inventory_receipts%ROWTYPE;
  v_part       NUMERIC;
  v_sum        NUMERIC := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vendors WHERE id = v_vendor_id AND tenant_id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'payment_vendor_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'payment_amount_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_paid_on IS NULL THEN
    RAISE EXCEPTION 'payment_date_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_method NOT IN ('cash', 'check', 'card', 'transfer', 'other') THEN
    RAISE EXCEPTION 'payment_method_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_drawer AND v_method <> 'cash' THEN
    RAISE EXCEPTION 'payment_drawer_cash_only' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_payment->'allocations') <> 'array' OR jsonb_array_length(p_payment->'allocations') = 0 THEN
    RAISE EXCEPTION 'payment_no_invoices' USING ERRCODE = 'P0001';
  END IF;

  v_number := next_tenant_counter(p_tenant_id, 'vendor_payment');
  INSERT INTO vendor_payments
    (tenant_id, payment_number, vendor_id, paid_on, amount, method, reference, from_drawer, notes, created_by)
  VALUES
    (p_tenant_id, 'VP-' || lpad(v_number::TEXT, 6, '0'), v_vendor_id, v_paid_on, v_amount, v_method,
     NULLIF(btrim(p_payment->>'reference'), ''), v_drawer, NULLIF(btrim(p_payment->>'notes'), ''), p_actor)
  RETURNING id INTO v_id;

  PERFORM set_config('app.vendor_ap_write', 'on', true);
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_payment->'allocations') LOOP
    v_part := ROUND((v_alloc->>'amount')::NUMERIC, 2);
    IF v_part IS NULL OR v_part <= 0 THEN
      RAISE EXCEPTION 'payment_allocation_invalid' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO v_rec FROM inventory_receipts
     WHERE id = (v_alloc->>'receipt_id')::UUID AND tenant_id = p_tenant_id
       AND vendor_id = v_vendor_id AND deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'payment_invoice_not_found' USING ERRCODE = 'P0001';
    END IF;
    IF v_rec.paid_total + v_part > v_rec.total_cost THEN
      RAISE EXCEPTION 'payment_more_than_owed' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO vendor_payment_allocations (tenant_id, payment_id, receipt_id, amount)
    VALUES (p_tenant_id, v_id, v_rec.id, v_part);
    UPDATE inventory_receipts SET paid_total = paid_total + v_part WHERE id = v_rec.id;
    v_sum := v_sum + v_part;
  END LOOP;
  PERFORM set_config('app.vendor_ap_write', 'off', true);

  IF v_sum <> v_amount THEN
    RAISE EXCEPTION 'payment_allocations_mismatch' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_id;
END;
$$;

-- ── Void a payment ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.vendor_payment_void(
  p_tenant_id UUID, p_payment_id UUID, p_reason TEXT, p_actor UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pay vendor_payments%ROWTYPE;
BEGIN
  IF NULLIF(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'payment_void_reason_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_pay FROM vendor_payments
   WHERE id = p_payment_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_pay.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'payment_already_voided' USING ERRCODE = 'P0001';
  END IF;
  UPDATE vendor_payments
     SET voided_at = now(), voided_by = p_actor, void_reason = btrim(p_reason)
   WHERE id = p_payment_id;
  PERFORM set_config('app.vendor_ap_write', 'on', true);
  UPDATE inventory_receipts r
     SET paid_total = r.paid_total - a.amount
    FROM vendor_payment_allocations a
   WHERE a.payment_id = p_payment_id AND r.id = a.receipt_id;
  PERFORM set_config('app.vendor_ap_write', 'off', true);
END;
$$;

-- ── Receiving with terms (replaces 0140's) ─────────────────────────────────
-- p_receipt as in 0140, plus: terms ('due_on_receipt' | 'net'), net_days,
-- and an optional payment { method, reference?, from_drawer?, paid_on? }
-- = paid in full at the counter.
CREATE OR REPLACE FUNCTION public.inventory_receipt_create(
  p_tenant_id UUID, p_receipt JSONB, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vendor       vendors%ROWTYPE;
  v_receipt_id   UUID;
  v_number       BIGINT;
  v_received_on  DATE;
  v_terms        TEXT := COALESCE(NULLIF(p_receipt->>'terms', ''), 'due_on_receipt');
  v_net_days     INTEGER := NULLIF(p_receipt->>'net_days', '')::INTEGER;
  v_line         JSONB;
  v_item         JSONB;
  v_line_id      UUID;
  v_pos          INTEGER := 0;
  v_pricing      TEXT;
  v_rate         NUMERIC;
  v_group_grams  NUMERIC;
  v_line_cost    NUMERIC;
  v_sum          NUMERIC;
  v_count        INTEGER;
  v_cost         NUMERIC;
  v_weight       NUMERIC;
  v_total        NUMERIC := 0;
  v_items        INTEGER := 0;
  v_pay          JSONB := p_receipt->'payment';
BEGIN
  SELECT * INTO v_vendor FROM vendors
   WHERE id = (p_receipt->>'vendor_id')::UUID AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'receipt_vendor_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_vendor.is_active THEN
    RAISE EXCEPTION 'receipt_vendor_inactive' USING ERRCODE = 'P0001';
  END IF;
  v_received_on := (p_receipt->>'received_on')::DATE;
  IF v_received_on IS NULL THEN
    RAISE EXCEPTION 'receipt_date_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_terms NOT IN ('due_on_receipt', 'net') THEN
    RAISE EXCEPTION 'receipt_terms_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_terms = 'net' AND (v_net_days IS NULL OR v_net_days NOT BETWEEN 1 AND 365) THEN
    RAISE EXCEPTION 'receipt_terms_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_terms <> 'net' THEN v_net_days := NULL; END IF;
  IF jsonb_typeof(p_receipt->'lines') <> 'array' OR jsonb_array_length(p_receipt->'lines') = 0 THEN
    RAISE EXCEPTION 'receipt_no_items' USING ERRCODE = 'P0001';
  END IF;

  v_number := next_tenant_counter(p_tenant_id, 'inventory_receipt');
  INSERT INTO inventory_receipts
    (tenant_id, receipt_number, vendor_id, invoice_number, received_on, notes,
     total_cost, item_count, terms, net_days, due_on, created_by)
  VALUES
    (p_tenant_id, 'RCV-' || lpad(v_number::TEXT, 6, '0'), v_vendor.id,
     NULLIF(btrim(p_receipt->>'invoice_number'), ''), v_received_on,
     NULLIF(btrim(p_receipt->>'notes'), ''), 0, 1, v_terms, v_net_days,
     v_received_on + COALESCE(v_net_days, 0), p_actor)
  RETURNING id INTO v_receipt_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_receipt->'lines') LOOP
    v_pricing := v_line->>'pricing';
    v_rate := ROUND((v_line->>'rate')::NUMERIC, 4);
    v_group_grams := ROUND(NULLIF(v_line->>'group_grams', '')::NUMERIC, 4);
    IF v_pricing NOT IN ('piece', 'gram', 'group_gram') THEN
      RAISE EXCEPTION 'receipt_pricing_invalid' USING ERRCODE = 'P0001';
    END IF;
    IF v_rate IS NULL OR v_rate < 0 THEN
      RAISE EXCEPTION 'receipt_rate_invalid' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_typeof(v_line->'items') <> 'array' OR jsonb_array_length(v_line->'items') = 0 THEN
      RAISE EXCEPTION 'receipt_line_no_items' USING ERRCODE = 'P0001';
    END IF;
    IF v_pricing = 'group_gram' THEN
      IF v_group_grams IS NULL OR v_group_grams <= 0 THEN
        RAISE EXCEPTION 'receipt_group_grams_required' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      v_group_grams := NULL;
    END IF;

    v_count := jsonb_array_length(v_line->'items');
    v_line_cost := CASE v_pricing WHEN 'group_gram' THEN ROUND(v_group_grams * v_rate, 2) ELSE 0 END;

    INSERT INTO inventory_receipt_lines
      (tenant_id, receipt_id, position, pricing, rate, group_grams, line_cost, item_count, label)
    VALUES
      (p_tenant_id, v_receipt_id, v_pos, v_pricing, v_rate, v_group_grams, v_line_cost, v_count,
       NULLIF(btrim(v_line->>'label'), ''))
    RETURNING id INTO v_line_id;
    v_pos := v_pos + 1;
    v_sum := 0;

    FOR v_item IN SELECT * FROM jsonb_array_elements(v_line->'items') LOOP
      v_cost := (v_item->>'cost')::NUMERIC;
      v_weight := ROUND(NULLIF(v_item->>'weight_grams', '')::NUMERIC, 4);
      IF v_cost IS NULL OR v_cost < 0 OR v_cost <> ROUND(v_cost, 2) THEN
        RAISE EXCEPTION 'receipt_cost_invalid' USING ERRCODE = 'P0001';
      END IF;
      IF v_weight IS NOT NULL AND v_weight <= 0 THEN
        RAISE EXCEPTION 'receipt_weight_invalid' USING ERRCODE = 'P0001';
      END IF;
      IF v_pricing = 'piece' AND v_cost <> ROUND(v_rate, 2) THEN
        RAISE EXCEPTION 'receipt_cost_mismatch' USING ERRCODE = 'P0001';
      END IF;
      IF v_pricing = 'gram' THEN
        IF v_weight IS NULL THEN
          RAISE EXCEPTION 'receipt_weight_required' USING ERRCODE = 'P0001';
        END IF;
        IF v_cost <> ROUND(v_weight * v_rate, 2) THEN
          RAISE EXCEPTION 'receipt_cost_mismatch' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      IF NULLIF(btrim(v_item->>'description'), '') IS NULL THEN
        RAISE EXCEPTION 'receipt_description_required' USING ERRCODE = 'P0001';
      END IF;

      INSERT INTO inventory_items
        (tenant_id, sku, sku_number, description, category, metal, karat,
         weight_grams, cost_basis, acquired_cost, acquired_at, list_price,
         source, source_vendor, status, location, shelf_location, notes,
         receipt_id, receipt_line_id, created_by, updated_by)
      VALUES
        (p_tenant_id, '', 0, btrim(v_item->>'description'),
         COALESCE(NULLIF(v_item->>'category', ''), 'other')::inventory_category,
         NULLIF(v_item->>'metal', '')::metal_type,
         NULLIF(btrim(v_item->>'karat'), ''),
         v_weight, v_cost, v_cost, v_received_on,
         ROUND(NULLIF(v_item->>'list_price', '')::NUMERIC, 2),
         'new_stock', v_vendor.name, 'available',
         COALESCE(NULLIF(v_item->>'location', ''), 'case')::inventory_location,
         NULLIF(btrim(v_item->>'shelf_location'), ''),
         NULLIF(btrim(v_item->>'notes'), ''),
         v_receipt_id, v_line_id, p_actor, p_actor);

      v_sum := v_sum + v_cost;
    END LOOP;

    IF v_pricing = 'group_gram' THEN
      IF v_sum <> v_line_cost THEN
        RAISE EXCEPTION 'receipt_group_split_mismatch' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      UPDATE inventory_receipt_lines SET line_cost = v_sum WHERE id = v_line_id;
    END IF;
    v_total := v_total + v_sum;
    v_items := v_items + v_count;
  END LOOP;

  UPDATE inventory_receipts SET total_cost = v_total, item_count = v_items
   WHERE id = v_receipt_id;

  -- Paid at the counter: one payment for the whole invoice.
  IF v_pay IS NOT NULL AND jsonb_typeof(v_pay) = 'object' AND v_total > 0 THEN
    PERFORM vendor_payment_record(p_tenant_id, jsonb_build_object(
      'vendor_id', v_vendor.id,
      'paid_on', COALESCE(NULLIF(v_pay->>'paid_on', ''), v_received_on::TEXT),
      'amount', v_total,
      'method', v_pay->>'method',
      'reference', v_pay->>'reference',
      'from_drawer', COALESCE((v_pay->>'from_drawer')::BOOLEAN, FALSE),
      'allocations', jsonb_build_array(jsonb_build_object('receipt_id', v_receipt_id, 'amount', v_total))
    ), p_actor);
  END IF;
  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_payment_record(UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vendor_payment_void(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_receipt_create(UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_payment_record(UUID, JSONB, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.vendor_payment_void(UUID, UUID, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_receipt_create(UUID, JSONB, UUID) TO service_role;
