-- 0339: shipping labels L1 + L2 — buy a domestic label at the counter through
-- EasyPost, print it, ring it up (Eddy, 2026-12-19; plan
-- docs/superpowers/plans/2026-12-19-shipping-labels.md, D1-D5 answered:
-- RMS's EasyPost account, Eddy's Jewelers only, never taxed, no commission,
-- default markup $1.00 changeable per store).
--
--   tenants.has_shipping_labels   the switch (Admin > Tenants > Modules), off.
--   shipping_label_settings       one row per store: default markup, PDF / ZPL,
--                                 saved boxes, ship-from (blank = the store's).
--   shipping_labels               one row from the moment rates are fetched.
--   sale_items.shipping_label_id  the sale line that rang a label up.
--   storage 'shipping-labels'     private: <tenant>/<label id>.pdf|zpl
--
-- status:  rated → purchasing → purchased → in_transit → delivered | returned
--          | failure;  purchased → refund_requested → voided
--
-- Money and status are written ONLY by the functions below (guard trigger,
-- flag app.shipping_label_write): what EasyPost says goes in through
-- shipping_label_apply(); total_charged = cost + markup is worked out HERE.
-- A label is rung up ONLY by shipping_label_ring_up(): an OPEN retail sale of
-- one untaxed line (flat rate 0 — the sales tax report counts it as a sale
-- with no tax), paid and completed on the sale page like any open sale.
-- commission_sync_sale skips a label line (D4: a pass-through).
--
-- RLS on, NO policy (rule 1 untouched): service role after the permission
-- check (src/lib/shipping/). Additive: nothing running today reads these;
-- commission_sync_sale is the same function plus one condition.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_shipping_labels BOOLEAN NOT NULL DEFAULT FALSE;

-- ── Settings ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.shipping_label_settings (
  tenant_id      UUID PRIMARY KEY REFERENCES public.tenants(id),
  default_markup NUMERIC(18,4) NOT NULL DEFAULT 1 CHECK (default_markup >= 0 AND default_markup <= 1000),
  label_format   TEXT NOT NULL DEFAULT 'PDF' CHECK (label_format IN ('PDF', 'ZPL')),
  -- [ { name, length, width, height } ] inches, ≤ 30 (parseBoxPresets).
  box_presets    JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(box_presets) = 'array' AND jsonb_array_length(box_presets) <= 30),
  from_name      TEXT CHECK (from_name IS NULL OR length(from_name) <= 100),
  from_company   TEXT CHECK (from_company IS NULL OR length(from_company) <= 100),
  from_street1   TEXT CHECK (from_street1 IS NULL OR length(from_street1) <= 100),
  from_street2   TEXT CHECK (from_street2 IS NULL OR length(from_street2) <= 100),
  from_city      TEXT CHECK (from_city IS NULL OR length(from_city) <= 60),
  from_state     TEXT CHECK (from_state IS NULL OR from_state ~ '^[A-Z]{2}$'),
  from_zip       TEXT CHECK (from_zip IS NULL OR from_zip ~ '^\d{5}(-?\d{4})?$'),
  from_phone     TEXT CHECK (from_phone IS NULL OR length(from_phone) <= 30),
  updated_by     UUID REFERENCES auth.users(id),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.shipping_label_settings ENABLE ROW LEVEL SECURITY;

-- ── Labels ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.shipping_labels (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id),
  customer_id            UUID NOT NULL REFERENCES public.customers(id),
  created_by             UUID REFERENCES auth.users(id),
  status                 TEXT NOT NULL DEFAULT 'rated' CHECK (status IN (
                           'rated', 'purchasing', 'purchased', 'in_transit', 'delivered',
                           'returned', 'failure', 'refund_requested', 'voided')),
  -- Ship-from / ship-to as sent to EasyPost (verified).
  from_name    TEXT, from_company TEXT, from_street1 TEXT NOT NULL, from_street2 TEXT,
  from_city    TEXT NOT NULL, from_state TEXT NOT NULL, from_zip TEXT NOT NULL, from_phone TEXT,
  to_name      TEXT, to_company TEXT, to_street1 TEXT NOT NULL, to_street2 TEXT,
  to_city      TEXT NOT NULL, to_state TEXT NOT NULL, to_zip TEXT NOT NULL, to_phone TEXT, to_email TEXT,
  weight_oz    NUMERIC(8,1) NOT NULL CHECK (weight_oz > 0 AND weight_oz <= 2400),
  length_in    NUMERIC(6,2) CHECK (length_in IS NULL OR (length_in > 0 AND length_in <= 120)),
  width_in     NUMERIC(6,2) CHECK (width_in IS NULL OR (width_in > 0 AND width_in <= 120)),
  height_in    NUMERIC(6,2) CHECK (height_in IS NULL OR (height_in > 0 AND height_in <= 120)),
  -- The rates EasyPost offered (shown again on the label page).
  rates        JSONB NOT NULL DEFAULT '[]'::jsonb,
  label_format TEXT NOT NULL DEFAULT 'PDF' CHECK (label_format IN ('PDF', 'ZPL')),
  easypost_shipment_id TEXT NOT NULL CHECK (length(easypost_shipment_id) BETWEEN 1 AND 80),
  easypost_mode        TEXT NOT NULL CHECK (easypost_mode IN ('test', 'production')),
  easypost_rate_id     TEXT,
  easypost_tracker_id  TEXT,
  carrier      TEXT,
  service      TEXT,
  tracking_code TEXT,
  tracking_status        TEXT,
  tracking_status_detail TEXT,
  est_delivery_date      TIMESTAMPTZ,
  last_tracking_at       TIMESTAMPTZ,
  -- Money: the carrier's price (EasyPost's selected_rate after the buy), the
  -- store's markup, and what the customer pays.
  label_cost    NUMERIC(18,4) CHECK (label_cost IS NULL OR label_cost >= 0),
  markup        NUMERIC(18,4) CHECK (markup IS NULL OR markup >= 0),
  total_charged NUMERIC(18,4) CHECK (total_charged IS NULL OR total_charged >= 0),
  refund_status TEXT,
  label_storage_path TEXT,
  label_source_url   TEXT,
  purchased_at        TIMESTAMPTZ,
  refund_requested_at TIMESTAMPTZ,
  voided_at           TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shipping_labels_bought CHECK (
    status IN ('rated', 'purchasing')
    OR (tracking_code IS NOT NULL AND label_cost IS NOT NULL AND markup IS NOT NULL
        AND total_charged = label_cost + markup AND purchased_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_labels_shipment ON public.shipping_labels (easypost_shipment_id);
CREATE INDEX IF NOT EXISTS idx_shipping_labels_tenant ON public.shipping_labels (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipping_labels_customer ON public.shipping_labels (customer_id);
ALTER TABLE public.shipping_labels ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS shipping_label_id UUID REFERENCES public.shipping_labels(id);
CREATE INDEX IF NOT EXISTS idx_sale_items_shipping_label ON public.sale_items (shipping_label_id)
  WHERE shipping_label_id IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shipping-labels', 'shipping-labels', FALSE, 5242880, ARRAY['application/pdf', 'text/plain', 'image/png'])
ON CONFLICT (id) DO NOTHING;

-- ── Guard: a new row is 'rated' with no money; after that only the functions
-- write status / money / tracking; never deleted.
CREATE OR REPLACE FUNCTION public.shipping_labels_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shipping_label_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'rated' OR NEW.label_cost IS NOT NULL OR NEW.markup IS NOT NULL
       OR NEW.total_charged IS NOT NULL OR NEW.tracking_code IS NOT NULL OR NEW.purchased_at IS NOT NULL THEN
      RAISE EXCEPTION 'shipping_label_bad_insert' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF coalesce(current_setting('app.shipping_label_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'shipping_label_write_refused' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.customer_id <> OLD.customer_id
     OR NEW.easypost_shipment_id <> OLD.easypost_shipment_id OR NEW.easypost_mode <> OLD.easypost_mode THEN
    RAISE EXCEPTION 'shipping_label_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A voided label never moves again.
  IF OLD.status = 'voided' AND NEW.status <> 'voided' THEN
    RAISE EXCEPTION 'shipping_label_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- The markup is set by the claim and never changes once bought.
  IF OLD.status NOT IN ('rated', 'purchasing') AND NEW.markup IS DISTINCT FROM OLD.markup THEN
    RAISE EXCEPTION 'shipping_label_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_shipping_labels_guard ON public.shipping_labels;
CREATE TRIGGER trg_shipping_labels_guard BEFORE INSERT OR UPDATE OR DELETE ON public.shipping_labels
  FOR EACH ROW EXECUTE FUNCTION public.shipping_labels_guard();

-- sale_items.shipping_label_id is set ONLY by shipping_label_ring_up.
CREATE OR REPLACE FUNCTION public.sale_items_shipping_label_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.shipping_label_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.shipping_label_id IS DISTINCT FROM OLD.shipping_label_id) THEN
    IF coalesce(current_setting('app.shipping_label_write', true), '') <> 'on' THEN
      RAISE EXCEPTION 'shipping_label_write_refused' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sale_items_shipping_label_guard ON public.sale_items;
CREATE TRIGGER trg_sale_items_shipping_label_guard BEFORE INSERT OR UPDATE OF shipping_label_id ON public.sale_items
  FOR EACH ROW EXECUTE FUNCTION public.sale_items_shipping_label_guard();

-- ── Writers ────────────────────────────────────────────────────────────────

-- Claim a rated label for ONE buy: rated → purchasing, markup set. NULL row =
-- not rated any more (another buy, or bought).
CREATE OR REPLACE FUNCTION public.shipping_label_claim(p_tenant UUID, p_id UUID, p_markup NUMERIC)
RETURNS SETOF public.shipping_labels LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_markup IS NULL OR p_markup < 0 OR p_markup > 1000 THEN
    RAISE EXCEPTION 'shipping_label_bad_markup' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.shipping_label_write', 'on', true);
  RETURN QUERY
    UPDATE shipping_labels SET status = 'purchasing', markup = round(p_markup, 2)
     WHERE id = p_id AND tenant_id = p_tenant AND status = 'rated'
    RETURNING *;
  PERFORM set_config('app.shipping_label_write', 'off', true);
END $$;

-- A buy that EasyPost refused: purchasing → rated again.
CREATE OR REPLACE FUNCTION public.shipping_label_release(p_tenant UUID, p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM set_config('app.shipping_label_write', 'on', true);
  UPDATE shipping_labels SET status = 'rated', markup = NULL
   WHERE id = p_id AND tenant_id = p_tenant AND status = 'purchasing';
  PERFORM set_config('app.shipping_label_write', 'off', true);
END $$;

-- What EasyPost says about the shipment now (buy, void, refresh, webhook).
-- p_bought: the shipment has a label. The cost is EasyPost's selected_rate;
-- total_charged = cost + markup is worked out here. A label bought by an
-- earlier try that crashed (still rated / purchasing) gets the store's
-- default markup when it has none.
CREATE OR REPLACE FUNCTION public.shipping_label_apply(
  p_tenant UUID, p_id UUID, p_status TEXT, p_bought BOOLEAN,
  p_cost NUMERIC, p_carrier TEXT, p_service TEXT, p_rate_id TEXT, p_tracking_code TEXT,
  p_tracker_id TEXT, p_tracking_status TEXT, p_tracking_detail TEXT, p_est_delivery TIMESTAMPTZ,
  p_refund_status TEXT
) RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l shipping_labels%ROWTYPE;
  v_markup NUMERIC;
BEGIN
  IF p_status NOT IN ('rated', 'purchasing', 'purchased', 'in_transit', 'delivered',
                      'returned', 'failure', 'refund_requested', 'voided') THEN
    RAISE EXCEPTION 'shipping_label_bad_status' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO l FROM shipping_labels WHERE id = p_id AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shipping_label_not_found' USING ERRCODE = 'P0002'; END IF;
  IF l.status = 'voided' THEN RETURN 'voided'; END IF;

  PERFORM set_config('app.shipping_label_write', 'on', true);
  IF p_bought THEN
    IF p_cost IS NULL OR p_cost < 0 OR coalesce(p_tracking_code, '') = '' THEN
      RAISE EXCEPTION 'shipping_label_bad_purchase' USING ERRCODE = 'P0001';
    END IF;
    v_markup := coalesce(l.markup,
      (SELECT default_markup FROM shipping_label_settings WHERE tenant_id = p_tenant), 1);
    UPDATE shipping_labels SET
      status = p_status,
      label_cost = round(p_cost, 2),
      markup = v_markup,
      total_charged = round(p_cost, 2) + v_markup,
      carrier = p_carrier, service = p_service, easypost_rate_id = p_rate_id,
      tracking_code = p_tracking_code,
      easypost_tracker_id = coalesce(p_tracker_id, easypost_tracker_id),
      tracking_status = coalesce(p_tracking_status, tracking_status),
      tracking_status_detail = coalesce(p_tracking_detail, tracking_status_detail),
      est_delivery_date = coalesce(p_est_delivery, est_delivery_date),
      refund_status = coalesce(p_refund_status, refund_status),
      purchased_at = coalesce(purchased_at, now()),
      refund_requested_at = CASE WHEN p_status IN ('refund_requested', 'voided') THEN coalesce(refund_requested_at, now()) ELSE refund_requested_at END,
      voided_at = CASE WHEN p_status = 'voided' THEN coalesce(voided_at, now()) ELSE voided_at END,
      last_tracking_at = now()
    WHERE id = p_id;
  ELSE
    -- Not bought on EasyPost's side: a claim that never reached a buy.
    UPDATE shipping_labels SET status = 'rated', markup = NULL, last_tracking_at = now()
     WHERE id = p_id AND status IN ('rated', 'purchasing');
  END IF;
  PERFORM set_config('app.shipping_label_write', 'off', true);
  SELECT status INTO l.status FROM shipping_labels WHERE id = p_id;
  RETURN l.status;
END $$;

-- Our copy of the label file (written once).
CREATE OR REPLACE FUNCTION public.shipping_label_set_file(p_tenant UUID, p_id UUID, p_path TEXT, p_source_url TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_path IS NOT NULL AND p_path !~ ('^' || p_tenant::text || '/[0-9a-f-]{36}\.(pdf|zpl|png)$') THEN
    RAISE EXCEPTION 'shipping_label_bad_path' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.shipping_label_write', 'on', true);
  UPDATE shipping_labels
     SET label_storage_path = coalesce(label_storage_path, p_path),
         label_source_url = coalesce(p_source_url, label_source_url)
   WHERE id = p_id AND tenant_id = p_tenant;
  PERFORM set_config('app.shipping_label_write', 'off', true);
END $$;

-- The live sale line of a label: on a sale that is not voided.
CREATE OR REPLACE FUNCTION public.shipping_label_sale_of(p_label UUID)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id FROM sale_items si JOIN sales s ON s.id = si.sale_id
   WHERE si.shipping_label_id = p_label AND si.deleted_at IS NULL
     AND s.status <> 'voided' AND s.voided_at IS NULL
   ORDER BY si.created_at DESC LIMIT 1
$$;

-- Ring a bought label up: an OPEN retail sale with one untaxed line at the
-- label's price, for its customer, on the open POS register. Paid and
-- completed on the sale page. Refused while it is already on a live sale.
CREATE OR REPLACE FUNCTION public.shipping_label_ring_up(
  p_tenant UUID, p_user UUID, p_session UUID, p_id UUID, p_description TEXT
) RETURNS TABLE(o_sale_id UUID, o_sale_number TEXT, o_total NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l shipping_labels%ROWTYPE;
  v_sale UUID;
  v_number TEXT;
  v_total NUMERIC;
BEGIN
  SELECT * INTO l FROM shipping_labels WHERE id = p_id AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shipping_label_not_found' USING ERRCODE = 'P0002'; END IF;
  IF l.status IN ('rated', 'purchasing', 'refund_requested', 'voided') OR l.total_charged IS NULL THEN
    RAISE EXCEPTION 'shipping_label_not_ringable' USING ERRCODE = 'P0001';
  END IF;
  IF l.total_charged <= 0 THEN
    RAISE EXCEPTION 'shipping_label_nothing_to_charge' USING ERRCODE = 'P0001';
  END IF;
  IF shipping_label_sale_of(p_id) IS NOT NULL THEN
    RAISE EXCEPTION 'shipping_label_already_rung' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(btrim(p_description), '') = '' OR length(p_description) > 200 THEN
    RAISE EXCEPTION 'bad_line' USING ERRCODE = 'P0001';
  END IF;

  SELECT c.o_sale_id, c.o_sale_number, c.o_total INTO v_sale, v_number, v_total
    FROM sale_create(p_tenant, p_user, p_session, 'retail'::sale_kind, l.customer_id,
                     0, 0, NULL,
                     jsonb_build_array(jsonb_build_object(
                       'description', p_description, 'quantity', 1,
                       'unit_price', l.total_charged, 'line_discount', 0)),
                     'flat', NULL, NULL) c;

  PERFORM set_config('app.shipping_label_write', 'on', true);
  UPDATE sale_items SET shipping_label_id = p_id WHERE sale_id = v_sale AND tenant_id = p_tenant;
  PERFORM set_config('app.shipping_label_write', 'off', true);

  RETURN QUERY SELECT v_sale, v_number, v_total;
END $$;

REVOKE ALL ON FUNCTION public.shipping_label_claim(UUID, UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_label_release(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_label_apply(UUID, UUID, TEXT, BOOLEAN, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_label_set_file(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_label_sale_of(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_label_ring_up(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_label_claim(UUID, UUID, NUMERIC) TO service_role;
GRANT EXECUTE ON FUNCTION public.shipping_label_release(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.shipping_label_apply(UUID, UUID, TEXT, BOOLEAN, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.shipping_label_set_file(UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.shipping_label_sale_of(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.shipping_label_ring_up(UUID, UUID, UUID, UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.shipping_labels_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sale_items_shipping_label_guard() FROM PUBLIC, anon, authenticated;

-- ── Commissions (rule 88, D4): a label line never earns ─────────────────────
-- Same function as 0329, plus `AND si.shipping_label_id IS NULL` (and in the
-- discount share).
CREATE OR REPLACE FUNCTION public.commission_sync_sale(p_sale_id UUID, p_first_ok BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s sales%ROWTYPE;
  li RECORD;
  v_counts BOOLEAN;
  v_sum_lines NUMERIC;
  v_net NUMERIC;
  v_target_basis NUMERIC;
  v_have_basis NUMERIC;
  v_have_amount NUMERIC;
  v_user UUID;
  v_rate NUMERIC;
  v_cat TEXT;
  v_target_amount NUMERIC;
  v_reason TEXT;
BEGIN
  SELECT * INTO s FROM sales WHERE id = p_sale_id;
  IF NOT FOUND THEN RETURN; END IF;
  v_counts := s.status IN ('completed', 'partial_returned', 'fully_returned')
              AND s.voided_at IS NULL AND s.legacy_ref IS NULL;
  -- The sale-level discount is shared over the lines by their totals (shipping left out).
  SELECT coalesce(sum(line_total), 0) INTO v_sum_lines FROM sale_items
   WHERE sale_id = s.id AND deleted_at IS NULL AND NOT (inventory_item_id IS NULL AND description = 'Shipping')
     AND shipping_label_id IS NULL;

  PERFORM set_config('app.commission_write', 'on', true);
  FOR li IN
    SELECT si.*, ii.category::text AS piece_category
      FROM sale_items si LEFT JOIN inventory_items ii ON ii.id = si.inventory_item_id
     WHERE si.sale_id = s.id AND NOT (si.inventory_item_id IS NULL AND si.description = 'Shipping')
       AND si.shipping_label_id IS NULL
  LOOP
    SELECT coalesce(sum(basis), 0), coalesce(sum(amount), 0) INTO v_have_basis, v_have_amount
      FROM commission_entries WHERE sale_item_id = li.id;
    -- The frozen earner / rate of this line, if it ever earned.
    SELECT user_id, rate, category INTO v_user, v_rate, v_cat
      FROM commission_entries WHERE sale_item_id = li.id ORDER BY created_at, id LIMIT 1;
    IF NOT FOUND THEN
      IF NOT p_first_ok OR NOT v_counts THEN CONTINUE; END IF;
      v_user := commission_earner_of_sale(s);
      v_cat := coalesce(li.piece_category, 'other');
      v_rate := commission_rate_for(s.tenant_id, v_user, v_cat);
      IF v_user IS NULL OR v_rate IS NULL OR v_rate <= 0 THEN CONTINUE; END IF;
    END IF;

    IF v_counts AND li.deleted_at IS NULL AND li.quantity > 0 THEN
      v_net := li.line_total - CASE WHEN v_sum_lines > 0 THEN s.discount_amount * li.line_total / v_sum_lines ELSE 0 END;
      v_target_basis := round(greatest(v_net, 0) * (li.quantity - li.returned_qty) / li.quantity, 2);
    ELSE
      v_target_basis := 0;
    END IF;
    v_target_amount := round(v_target_basis * v_rate, 2);
    IF v_target_amount = v_have_amount AND v_target_basis = v_have_basis THEN CONTINUE; END IF;

    v_reason := CASE
      WHEN v_target_basis > v_have_basis AND v_have_basis = 0 AND NOT EXISTS (SELECT 1 FROM commission_entries WHERE sale_item_id = li.id) THEN 'earned'
      WHEN v_target_basis > v_have_basis THEN 'restored'
      WHEN s.voided_at IS NOT NULL OR s.status = 'voided' THEN 'voided'
      WHEN s.status = 'open' THEN 'reopened'
      WHEN li.returned_qty > 0 THEN 'returned'
      ELSE 'adjusted' END;
    INSERT INTO commission_entries (tenant_id, user_id, source, sale_id, sale_item_id, category, reason, basis, rate, amount)
    VALUES (s.tenant_id, v_user, 'sale', s.id, li.id, v_cat, v_reason,
            v_target_basis - v_have_basis, v_rate, v_target_amount - v_have_amount);
  END LOOP;
  PERFORM set_config('app.commission_write', 'off', true);
END $$;
