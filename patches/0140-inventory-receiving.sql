-- 0140 — Inventory receiving: vendors + receipts (Eddy, 2026-11-29).
--
-- "An inventory wizard for receiving: select vendor, item description, cost
-- at X per gram or per piece, or a group at X per gram."
--
-- How it works
--   * vendors — the shop's list of suppliers (inventory_items.source_vendor
--     keeps the vendor's NAME as text, as before, so tags and old screens
--     still read it).
--   * inventory_receipts — one delivery from a vendor (invoice #, the day it
--     came in). Number RCV-000001 per shop (tenant_counters
--     'inventory_receipt').
--   * inventory_receipt_lines — a cost group inside the delivery, one way of
--     pricing:
--       piece       every piece costs `rate`.
--       gram        every piece costs its weight x `rate`.
--       group_gram  the group costs group_grams x `rate`, split over its
--                   pieces by weight (equal shares when the pieces were not
--                   weighed one by one) — Eddy: each piece its own item.
--   * Every piece is its own inventory_items row (own SKU, tag), source
--     'new_stock', status 'available', cost_basis = acquired_cost = its cost,
--     linked by receipt_id / receipt_line_id.
--
-- inventory_receipt_create() writes the receipt, its groups and every item
-- in ONE transaction and checks the money itself: a piece's cost must be
-- what its group's pricing gives (gram: weight x rate to the cent; a group's
-- pieces must add up to the group cost exactly). The app figures the split
-- (src/lib/inventory/receiving.ts) and the database refuses one that does
-- not add up. Cents: costs are whole cents (the split is to the cent).
--
-- RLS: enabled on the three new tables with NO policy — only the
-- service-role client reads or writes them, after requireRoleInTenant
-- (owner / chain_admin / manager). No existing policy is added or changed
-- (rule 1). The function is service_role only. Money NUMERIC(18,4), grams
-- NUMERIC(10,4) (rule 11).

-- ── Tables ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vendors (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  name          TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  contact_name  TEXT CHECK (contact_name IS NULL OR length(contact_name) <= 120),
  phone         TEXT CHECK (phone IS NULL OR length(phone) <= 40),
  email         TEXT CHECK (email IS NULL OR length(email) <= 200),
  notes         TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_by    UUID REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendors_name
  ON public.vendors (tenant_id, lower(btrim(name)))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.inventory_receipts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  receipt_number  TEXT NOT NULL,
  vendor_id       UUID NOT NULL REFERENCES public.vendors(id),
  invoice_number  TEXT CHECK (invoice_number IS NULL OR length(invoice_number) <= 80),
  received_on     DATE NOT NULL,
  notes           TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  total_cost      NUMERIC(18,4) NOT NULL CHECK (total_cost >= 0),
  item_count      INTEGER NOT NULL CHECK (item_count > 0),
  created_by      UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_receipts_number
  ON public.inventory_receipts (tenant_id, receipt_number);
CREATE INDEX IF NOT EXISTS idx_inventory_receipts_tenant
  ON public.inventory_receipts (tenant_id, received_on DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_receipts_vendor
  ON public.inventory_receipts (vendor_id);

CREATE TABLE IF NOT EXISTS public.inventory_receipt_lines (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  receipt_id   UUID NOT NULL REFERENCES public.inventory_receipts(id),
  position     INTEGER NOT NULL CHECK (position >= 0),
  pricing      TEXT NOT NULL CHECK (pricing IN ('piece', 'gram', 'group_gram')),
  -- Per piece (piece) or per gram (gram, group_gram).
  rate         NUMERIC(18,4) NOT NULL CHECK (rate >= 0),
  -- group_gram only: the weight the group was priced on.
  group_grams  NUMERIC(10,4) CHECK (group_grams IS NULL OR group_grams > 0),
  line_cost    NUMERIC(18,4) NOT NULL CHECK (line_cost >= 0),
  item_count   INTEGER NOT NULL CHECK (item_count > 0),
  label        TEXT CHECK (label IS NULL OR length(label) <= 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((pricing = 'group_gram') = (group_grams IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_inventory_receipt_lines_receipt
  ON public.inventory_receipt_lines (receipt_id, position);

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS receipt_id      UUID REFERENCES public.inventory_receipts(id),
  ADD COLUMN IF NOT EXISTS receipt_line_id UUID REFERENCES public.inventory_receipt_lines(id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_receipt
  ON public.inventory_items (receipt_id) WHERE receipt_id IS NOT NULL;

ALTER TABLE public.vendors                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_receipts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_receipt_lines ENABLE ROW LEVEL SECURITY;

-- ── The one writer of a receipt ────────────────────────────────────────────
-- p_receipt:
--   { vendor_id, invoice_number?, received_on 'YYYY-MM-DD', notes?,
--     lines: [ { pricing, rate, group_grams?, label?,
--                items: [ { description, category, metal?, karat?,
--                           weight_grams?, cost, list_price?, location?,
--                           shelf_location?, notes? } ] } ] }
-- Returns the receipt id.
CREATE OR REPLACE FUNCTION public.inventory_receipt_create(
  p_tenant_id UUID, p_receipt JSONB, p_actor UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vendor       vendors%ROWTYPE;
  v_receipt_id   UUID;
  v_number       BIGINT;
  v_received_on  DATE;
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
  IF jsonb_typeof(p_receipt->'lines') <> 'array' OR jsonb_array_length(p_receipt->'lines') = 0 THEN
    RAISE EXCEPTION 'receipt_no_items' USING ERRCODE = 'P0001';
  END IF;

  v_number := next_tenant_counter(p_tenant_id, 'inventory_receipt');
  INSERT INTO inventory_receipts
    (tenant_id, receipt_number, vendor_id, invoice_number, received_on, notes,
     total_cost, item_count, created_by)
  VALUES
    (p_tenant_id, 'RCV-' || lpad(v_number::TEXT, 6, '0'), v_vendor.id,
     NULLIF(btrim(p_receipt->>'invoice_number'), ''), v_received_on,
     NULLIF(btrim(p_receipt->>'notes'), ''), 0, 1, p_actor)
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
    v_line_cost := CASE v_pricing
      WHEN 'group_gram' THEN ROUND(v_group_grams * v_rate, 2)
      ELSE 0  -- the sum of its pieces, set below
    END;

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
  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.inventory_receipt_create(UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_receipt_create(UUID, JSONB, UUID) TO service_role;
