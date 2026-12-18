-- 0325: memo inventory from vendors (Eddy, 2026-12-18 brainstorm #8; his
-- answers 2026-12-19: a reminder at the return-by date and staff press
-- Return — Sol never pulls a piece by itself; a sold memo piece is owed on
-- the vendor's terms counted from the SALE day).
--
-- A memo piece is ON the floor but is the VENDOR's until it sells.
--
--   inventory_memos      one row per memo spell of a piece: vendor, the
--                        agreed cost, return-by date, and how it ENDED
--                        (sold | returned | bought | cancelled). Append-only
--                        but for the end columns, written once (guard).
--   inventory_items.memo_id   the piece's OPEN memo. Written ONLY by the memo
--                        functions (flag app.memo_write) and by the piece's
--                        own status trigger below.
--   inventory_receipts.kind   'stock' (a delivery, as before) | 'memo_bill'
--                        (what a sold — or bought — memo piece costs; MB-######,
--                        one piece, no lines). It is paid like any vendor bill
--                        (rule 38); only this patch's functions write one, and
--                        inventory_receipt_void refuses it.
--   vendors.memo_terms / memo_net_days   the vendor's terms for memo bills.
--
-- Every way a piece sells ends in status 'sold' (counter, layaway payoff,
-- online settle, channel ingest), so the bill is written by the piece's
-- status trigger, never by a sell path. A sale undone (void, return with
-- restock, layaway reopened: sold → available / held) voids the bill when
-- NOTHING is paid on it and puts the piece back on memo (a new memo row);
-- once anything is paid, the piece stays the shop's.
--
-- While on memo a piece may only be available, held or sold: no scrap,
-- transfer, repair use, delete or consignment (it is not the shop's).
--
-- RLS: inventory_memos on, NO policy (service role after the permission
-- check, 'inventory.memo'). No existing policy is touched (rule 1).

-- ── Vendor terms for memo bills ───────────────────────────────────────────
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS memo_terms    TEXT NOT NULL DEFAULT 'due_on_receipt',
  ADD COLUMN IF NOT EXISTS memo_net_days INTEGER;
DO $$ BEGIN
  ALTER TABLE public.vendors ADD CONSTRAINT vendors_memo_terms
    CHECK (memo_terms IN ('due_on_receipt', 'net')
           AND (memo_terms = 'net') = (memo_net_days IS NOT NULL)
           AND (memo_net_days IS NULL OR memo_net_days BETWEEN 1 AND 365));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── The memo ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.inventory_memos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  item_id         UUID NOT NULL REFERENCES public.inventory_items(id),
  vendor_id       UUID NOT NULL REFERENCES public.vendors(id),
  cost            NUMERIC(18,4) NOT NULL CHECK (cost > 0),
  return_by       DATE,
  notes           TEXT CHECK (notes IS NULL OR length(notes) <= 500),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_by      UUID REFERENCES auth.users(id),
  -- 'sale_undone' = put back on memo by the database when its sale was undone.
  started_how     TEXT NOT NULL DEFAULT 'marked' CHECK (started_how IN ('marked', 'sale_undone')),
  ended_at        TIMESTAMPTZ,
  ended_by        UUID REFERENCES auth.users(id),
  end_kind        TEXT CHECK (end_kind IN ('sold', 'returned', 'bought', 'cancelled')),
  end_note        TEXT CHECK (end_note IS NULL OR length(end_note) <= 500),
  bill_id         UUID REFERENCES public.inventory_receipts(id),
  sale_id         UUID REFERENCES public.sales(id),
  CONSTRAINT inventory_memos_end_shape CHECK (
    (ended_at IS NULL) = (end_kind IS NULL)
    AND (bill_id IS NULL OR end_kind IN ('sold', 'bought'))
    AND (end_kind NOT IN ('sold', 'bought') OR bill_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_memos_open
  ON public.inventory_memos (item_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_memos_tenant_open
  ON public.inventory_memos (tenant_id, vendor_id, return_by) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_memos_item ON public.inventory_memos (item_id, started_at DESC);
ALTER TABLE public.inventory_memos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS memo_id UUID REFERENCES public.inventory_memos(id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_memo ON public.inventory_items (tenant_id) WHERE memo_id IS NOT NULL;

ALTER TABLE public.inventory_receipts
  ADD COLUMN IF NOT EXISTS kind    TEXT NOT NULL DEFAULT 'stock',
  ADD COLUMN IF NOT EXISTS memo_id UUID REFERENCES public.inventory_memos(id);
DO $$ BEGIN
  ALTER TABLE public.inventory_receipts ADD CONSTRAINT inventory_receipts_kind
    CHECK (kind IN ('stock', 'memo_bill') AND (kind = 'memo_bill') = (memo_id IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_receipts_memo ON public.inventory_receipts (memo_id) WHERE memo_id IS NOT NULL;

-- ── Guards ────────────────────────────────────────────────────────────────
-- A memo row: identity frozen; cost / return_by / notes change only while
-- open; the end columns are written once. Never deleted.
CREATE OR REPLACE FUNCTION public.inventory_memos_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.item_id, NEW.vendor_id, NEW.started_at, NEW.started_by, NEW.started_how)
       IS DISTINCT FROM (OLD.tenant_id, OLD.item_id, OLD.vendor_id, OLD.started_at, OLD.started_by, OLD.started_how) THEN
      RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.ended_at IS NOT NULL THEN
      RAISE EXCEPTION 'memo_ended' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_memos_guard ON public.inventory_memos;
CREATE TRIGGER trg_inventory_memos_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_memos
  FOR EACH ROW EXECUTE FUNCTION public.inventory_memos_guard();

-- kind / memo_id on a receipt: only at insert, only by these functions.
CREATE OR REPLACE FUNCTION public.inventory_receipts_kind_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind = 'memo_bill' AND current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
    END IF;
  ELSIF (NEW.kind, NEW.memo_id) IS DISTINCT FROM (OLD.kind, OLD.memo_id) THEN
    RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_receipts_kind_guard ON public.inventory_receipts;
CREATE TRIGGER trg_inventory_receipts_kind_guard
  BEFORE INSERT OR UPDATE ON public.inventory_receipts
  FOR EACH ROW EXECUTE FUNCTION public.inventory_receipts_kind_guard();

-- The shop's calendar day of a moment (tenants.timezone, rule 18).
CREATE OR REPLACE FUNCTION public.memo_shop_day(p_tenant UUID, p_at TIMESTAMPTZ)
RETURNS DATE LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (p_at AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = p_tenant
$$;

-- Write the memo bill (sold or bought) and end the memo. Caller holds the
-- flag and the piece row; returns the bill id.
CREATE OR REPLACE FUNCTION public.memo_write_bill(
  p_memo inventory_memos, p_end_kind TEXT, p_actor UUID, p_sale UUID, p_note TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v vendors%ROWTYPE;
  v_day DATE := memo_shop_day(p_memo.tenant_id, now());
  v_bill UUID;
  v_number BIGINT;
BEGIN
  SELECT * INTO v FROM vendors WHERE id = p_memo.vendor_id;
  v_number := next_tenant_counter(p_memo.tenant_id, 'memo_bill');
  INSERT INTO inventory_receipts
    (tenant_id, receipt_number, vendor_id, received_on, notes, total_cost, item_count,
     terms, net_days, due_on, created_by, kind, memo_id)
  VALUES
    (p_memo.tenant_id, 'MB-' || lpad(v_number::TEXT, 6, '0'), p_memo.vendor_id, v_day,
     NULLIF(btrim(coalesce(p_note, '')), ''), p_memo.cost, 1,
     v.memo_terms, v.memo_net_days,
     CASE WHEN v.memo_terms = 'net' THEN v_day + v.memo_net_days ELSE v_day END,
     p_actor, 'memo_bill', p_memo.id)
  RETURNING id INTO v_bill;
  UPDATE inventory_memos
     SET ended_at = now(), ended_by = p_actor, end_kind = p_end_kind, bill_id = v_bill,
         sale_id = p_sale, end_note = left(NULLIF(btrim(coalesce(p_note, '')), ''), 500)
   WHERE id = p_memo.id;
  RETURN v_bill;
END $$;

-- The piece: memo_id only through the memo functions; what a memo piece may
-- become; the bill when it sells; back on memo when the sale is undone.
CREATE OR REPLACE FUNCTION public.inventory_items_memo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m inventory_memos%ROWTYPE;
  b inventory_receipts%ROWTYPE;
  v_sale UUID;
  v_new UUID;
  v_flag BOOLEAN := current_setting('app.memo_write', true) = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.memo_id IS NOT NULL THEN
      RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.memo_id IS DISTINCT FROM OLD.memo_id AND NOT v_flag THEN
    RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.memo_id IS NOT NULL AND NEW.memo_id IS NOT DISTINCT FROM OLD.memo_id THEN
    -- Not the shop's: no delete, consignment or status other than the
    -- three (Return to vendor goes through memo_return, with the flag).
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      RAISE EXCEPTION 'memo_piece_delete' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.consignor_id IS NOT NULL THEN
      RAISE EXCEPTION 'memo_piece_consigned' USING ERRCODE = 'P0001';
    END IF;
    -- The cost IS the memo's agreed cost: changed only on the memo (memo_edit).
    IF NEW.cost_basis IS DISTINCT FROM OLD.cost_basis AND NOT v_flag THEN
      RAISE EXCEPTION 'memo_piece_cost' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status NOT IN ('available', 'held', 'sold') AND NOT v_flag THEN
      RAISE EXCEPTION 'memo_piece_status:%', NEW.status USING ERRCODE = 'P0001';
    END IF;

    -- Sold: the vendor is owed. Every sell path ends here.
    IF NEW.status = 'sold' AND OLD.status IS DISTINCT FROM 'sold' THEN
      SELECT * INTO m FROM inventory_memos WHERE id = OLD.memo_id FOR UPDATE;
      SELECT si.sale_id INTO v_sale FROM sale_items si
       WHERE si.inventory_item_id = NEW.id AND si.deleted_at IS NULL
       ORDER BY si.created_at DESC LIMIT 1;
      PERFORM set_config('app.memo_write', 'on', true);
      PERFORM memo_write_bill(m, 'sold', NEW.updated_by, v_sale, NULL);
      PERFORM set_config('app.memo_write', CASE WHEN v_flag THEN 'on' ELSE 'off' END, true);
      NEW.memo_id := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- A sale undone: was this piece's LAST memo ended by that sale?
  IF OLD.status = 'sold' AND NEW.status IN ('available', 'held') AND NEW.memo_id IS NULL THEN
    SELECT * INTO m FROM inventory_memos WHERE item_id = NEW.id ORDER BY started_at DESC LIMIT 1;
    IF FOUND AND m.end_kind = 'sold' THEN
      SELECT * INTO b FROM inventory_receipts WHERE id = m.bill_id FOR UPDATE;
      IF b.voided_at IS NULL AND b.paid_total = 0 THEN
        PERFORM set_config('app.receipt_void', 'on', true);
        UPDATE inventory_receipts
           SET voided_at = now(), voided_by = NEW.updated_by,
               void_reason = 'Sale undone: the piece is back on memo'
         WHERE id = b.id;
        PERFORM set_config('app.receipt_void', 'off', true);
        PERFORM set_config('app.memo_write', 'on', true);
        INSERT INTO inventory_memos
          (tenant_id, item_id, vendor_id, cost, return_by, notes, started_by, started_how)
        VALUES
          (m.tenant_id, m.item_id, m.vendor_id, m.cost, m.return_by, m.notes, NEW.updated_by, 'sale_undone')
        RETURNING id INTO v_new;
        PERFORM set_config('app.memo_write', CASE WHEN v_flag THEN 'on' ELSE 'off' END, true);
        NEW.memo_id := v_new;
      END IF;
      -- Something paid: the shop bought it; it stays the shop's.
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_items_memo ON public.inventory_items;
CREATE TRIGGER trg_inventory_items_memo
  BEFORE INSERT OR UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_items_memo();

-- A memo bill is voided only by the database (a sale undone).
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
  IF r.kind = 'memo_bill' THEN RAISE EXCEPTION 'receipt_void_memo_bill' USING ERRCODE = 'P0001'; END IF;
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

-- ── The writers (service role, after 'inventory.memo') ────────────────────
-- Put pieces on memo. Each item: { item_id, cost?, return_by? } (cost
-- defaults to the piece's cost_basis). Refused per piece, never half a
-- piece: the answer lists what was marked and what was skipped and why.
CREATE OR REPLACE FUNCTION public.memo_start(
  p_tenant UUID, p_actor UUID, p_vendor UUID, p_items JSONB, p_return_by DATE, p_notes TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  it JSONB;
  i inventory_items%ROWTYPE;
  v_cost NUMERIC;
  v_ret DATE;
  v_id UUID;
  v_marked JSONB := '[]'::jsonb;
  v_skipped JSONB := '[]'::jsonb;
  v_why TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vendors WHERE id = p_vendor AND tenant_id = p_tenant AND deleted_at IS NULL AND is_active) THEN
    RAISE EXCEPTION 'memo_vendor_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 500 THEN
    RAISE EXCEPTION 'memo_items_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 500 THEN
    RAISE EXCEPTION 'memo_notes_too_long' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.memo_write', 'on', true);
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO i FROM inventory_items
     WHERE id = (it->>'item_id')::UUID AND tenant_id = p_tenant FOR UPDATE;
    v_why := NULL;
    IF NOT FOUND OR i.deleted_at IS NOT NULL THEN v_why := 'not_found';
    ELSIF i.memo_id IS NOT NULL THEN v_why := 'already_memo';
    ELSIF i.status <> 'available' THEN v_why := 'status_' || i.status::TEXT;
    ELSIF i.consignor_id IS NOT NULL THEN v_why := 'consigned';
    ELSIF i.reserved_order_id IS NOT NULL THEN v_why := 'reserved';
    ELSIF i.is_firearm THEN v_why := 'firearm';
    END IF;
    v_cost := round(coalesce(NULLIF(it->>'cost', '')::NUMERIC, i.cost_basis), 2);
    IF v_why IS NULL AND (v_cost IS NULL OR v_cost <= 0) THEN v_why := 'no_cost'; END IF;
    IF v_why IS NOT NULL THEN
      v_skipped := v_skipped || jsonb_build_object('item_id', it->>'item_id', 'sku', i.sku, 'why', v_why);
      CONTINUE;
    END IF;
    v_ret := coalesce(NULLIF(it->>'return_by', '')::DATE, p_return_by);
    INSERT INTO inventory_memos (tenant_id, item_id, vendor_id, cost, return_by, notes, started_by)
    VALUES (p_tenant, i.id, p_vendor, v_cost, v_ret, NULLIF(btrim(coalesce(p_notes, '')), ''), p_actor)
    RETURNING id INTO v_id;
    UPDATE inventory_items SET memo_id = v_id, cost_basis = v_cost, updated_by = p_actor WHERE id = i.id;
    v_marked := v_marked || jsonb_build_object('item_id', i.id, 'sku', i.sku, 'memo_id', v_id, 'cost', v_cost);
  END LOOP;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('marked', v_marked, 'skipped', v_skipped);
END $$;

-- Change the cost / return-by / notes of an open memo (the piece unsold).
CREATE OR REPLACE FUNCTION public.memo_edit(
  p_tenant UUID, p_actor UUID, p_memo UUID, p_cost NUMERIC, p_return_by DATE, p_notes TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m inventory_memos%ROWTYPE;
  v_cost NUMERIC := round(p_cost, 2);
BEGIN
  SELECT * INTO m FROM inventory_memos WHERE id = p_memo AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'memo_not_found' USING ERRCODE = 'P0001'; END IF;
  IF m.ended_at IS NOT NULL THEN RAISE EXCEPTION 'memo_ended' USING ERRCODE = 'P0001'; END IF;
  IF v_cost IS NULL OR v_cost <= 0 THEN RAISE EXCEPTION 'memo_cost_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 500 THEN RAISE EXCEPTION 'memo_notes_too_long' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.memo_write', 'on', true);
  UPDATE inventory_memos SET cost = v_cost, return_by = p_return_by, notes = NULLIF(btrim(coalesce(p_notes, '')), '')
   WHERE id = m.id;
  UPDATE inventory_items SET cost_basis = v_cost, updated_by = p_actor WHERE id = m.item_id;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('old', jsonb_build_object('cost', m.cost, 'return_by', m.return_by, 'notes', m.notes),
                            'new', jsonb_build_object('cost', v_cost, 'return_by', p_return_by, 'notes', p_notes));
END $$;

-- End an open memo: 'returned' (the piece went back to the vendor: status
-- 'returned'), 'bought' (the shop buys it now: a memo bill, the piece stays),
-- 'cancelled' (marked by mistake: the piece stays, nothing owed).
CREATE OR REPLACE FUNCTION public.memo_end(
  p_tenant UUID, p_actor UUID, p_memo UUID, p_kind TEXT, p_note TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m inventory_memos%ROWTYPE;
  i inventory_items%ROWTYPE;
  v_bill UUID;
BEGIN
  IF p_kind NOT IN ('returned', 'bought', 'cancelled') THEN
    RAISE EXCEPTION 'memo_end_kind_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_note IS NOT NULL AND length(p_note) > 500 THEN RAISE EXCEPTION 'memo_notes_too_long' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO m FROM inventory_memos WHERE id = p_memo AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'memo_not_found' USING ERRCODE = 'P0001'; END IF;
  IF m.ended_at IS NOT NULL THEN RAISE EXCEPTION 'memo_ended' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO i FROM inventory_items WHERE id = m.item_id FOR UPDATE;
  IF p_kind = 'returned' AND (i.status <> 'available' OR i.reserved_order_id IS NOT NULL) THEN
    -- Held for a layaway / an order, or sold: it is not on the shelf to send back.
    RAISE EXCEPTION 'memo_return_not_in_stock:%', i.status USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.memo_write', 'on', true);
  IF p_kind = 'bought' THEN
    v_bill := memo_write_bill(m, 'bought', p_actor, NULL, p_note);
  ELSE
    UPDATE inventory_memos SET ended_at = now(), ended_by = p_actor, end_kind = p_kind,
           end_note = left(NULLIF(btrim(coalesce(p_note, '')), ''), 500)
     WHERE id = m.id;
  END IF;
  UPDATE inventory_items
     SET memo_id = NULL, updated_by = p_actor,
         status = CASE WHEN p_kind = 'returned' THEN 'returned'::inventory_status ELSE status END
   WHERE id = i.id;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('item_id', i.id, 'sku', i.sku, 'kind', p_kind, 'bill_id', v_bill, 'cost', m.cost);
END $$;

REVOKE ALL ON FUNCTION public.memo_start(UUID, UUID, UUID, JSONB, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_edit(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_end(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_write_bill(inventory_memos, TEXT, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_shop_day(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_memos_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_receipts_kind_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_items_memo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.memo_start(UUID, UUID, UUID, JSONB, DATE, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.memo_edit(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.memo_end(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
