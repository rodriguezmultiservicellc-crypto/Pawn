-- 0331: repair send-outs to an OUTSIDE workshop (Eddy, 2026-12-19: "not all
-- stores have a repair department; some send their repairs to other stores to
-- fix and get them back" — plan docs/superpowers/plans/2026-12-19-repair-handoff.md,
-- phase R1, on the recommended answers D1 / D2 / D6 / D8).
--
-- The customer's ticket never leaves the store. What leaves is a SEND-OUT:
--
--   vendors.is_repair_workshop / workshop_turnaround_days / workshop_net_days
--                        a vendor the store sends repairs to (rule 38's vendors,
--                        so the bill is paid like any vendor bill).
--   settings.repair_workshop_mode   in_house (default) | send_out | both.
--   repair_sendouts      one trip of some of a ticket's items to a workshop:
--                        SO-######, work asked, expected back, declared value,
--                        the workshop's quote and final price, how it ENDED.
--   repair_sendout_items each item on the trip: weight out (required), weight
--                        back (required when it comes back).
--   repair_ticket_photos.sendout_id + kinds sendout_out / sendout_back.
--   inventory_receipts.kind 'repair_bill' (+ sendout_id): RB-######, what the
--                        store owes the workshop for an accepted send-out.
--
-- How a send-out ends (status):
--   out       at the workshop
--   returned  back and accepted: the bill is written (final price > 0)
--   rejected  back, the work is not right: no bill; the store may send again
--   damaged   back damaged: no bill, a note says what happened
--   lost      never came back (closed with a note)
--   cancelled entered by mistake, the item never left (closed with a note)
--
-- While any item of a ticket is out, the ticket cannot move to tech_qa,
-- ready, picked_up, abandoned or voided, and no timer starts on it (a store
-- never hands over or works on what it does not have). Its OTHER statuses
-- (quote, approval) move as usual: a workshop's quote often comes while the
-- piece is there.
--
-- Written ONLY by repair_sendout_create / _update / _receive / _close
-- (flag app.repair_sendout_write; service role after 'repair.send_out').
-- RLS on, NO policy (rule 1 untouched). Nothing is deleted.

-- ── Enum values (used only at run time by the functions below) ─────────────
ALTER TYPE repair_photo_kind ADD VALUE IF NOT EXISTS 'sendout_out';
ALTER TYPE repair_photo_kind ADD VALUE IF NOT EXISTS 'sendout_back';
ALTER TYPE repair_event_type ADD VALUE IF NOT EXISTS 'sent_out';
ALTER TYPE repair_event_type ADD VALUE IF NOT EXISTS 'workshop_returned';

-- ── The workshop (a vendor) and the store's mode ──────────────────────────
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS is_repair_workshop       BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS workshop_turnaround_days INTEGER,
  ADD COLUMN IF NOT EXISTS workshop_net_days        INTEGER;
DO $$ BEGIN
  ALTER TABLE public.vendors ADD CONSTRAINT vendors_workshop_days
    CHECK ((workshop_turnaround_days IS NULL OR workshop_turnaround_days BETWEEN 1 AND 365)
       AND (workshop_net_days IS NULL OR workshop_net_days BETWEEN 1 AND 365));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS repair_workshop_mode TEXT NOT NULL DEFAULT 'in_house';
DO $$ BEGIN
  ALTER TABLE public.settings ADD CONSTRAINT settings_repair_workshop_mode
    CHECK (repair_workshop_mode IN ('in_house', 'send_out', 'both'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── The send-out ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.repair_sendouts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  ticket_id       UUID NOT NULL REFERENCES public.repair_tickets(id),
  vendor_id       UUID NOT NULL REFERENCES public.vendors(id),
  sendout_number  TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'out'
                  CHECK (status IN ('out', 'returned', 'rejected', 'damaged', 'lost', 'cancelled')),
  work_requested  TEXT CHECK (work_requested IS NULL OR length(work_requested) <= 1000),
  expected_back   DATE,
  declared_value  NUMERIC(18,4) CHECK (declared_value IS NULL OR declared_value >= 0),
  quote           NUMERIC(18,4) CHECK (quote IS NULL OR quote >= 0),
  final_cost      NUMERIC(18,4) CHECK (final_cost IS NULL OR final_cost >= 0),
  bill_id         UUID REFERENCES public.inventory_receipts(id),
  -- Sent again after a rejected / damaged return: the trip before.
  previous_id     UUID REFERENCES public.repair_sendouts(id),
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_by         UUID REFERENCES auth.users(id),
  ended_at        TIMESTAMPTZ,
  ended_by        UUID REFERENCES auth.users(id),
  end_note        TEXT CHECK (end_note IS NULL OR length(end_note) <= 500),
  CONSTRAINT repair_sendouts_end_shape CHECK (
    (status = 'out') = (ended_at IS NULL)
    AND (bill_id IS NULL OR status = 'returned')
    AND (status NOT IN ('damaged', 'lost', 'cancelled') OR end_note IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_sendouts_number ON public.repair_sendouts (tenant_id, sendout_number);
CREATE INDEX IF NOT EXISTS idx_repair_sendouts_ticket ON public.repair_sendouts (ticket_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_repair_sendouts_open
  ON public.repair_sendouts (tenant_id, expected_back) WHERE status = 'out';
CREATE INDEX IF NOT EXISTS idx_repair_sendouts_vendor ON public.repair_sendouts (vendor_id, sent_at DESC);
ALTER TABLE public.repair_sendouts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.repair_sendout_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  sendout_id    UUID NOT NULL REFERENCES public.repair_sendouts(id),
  line_item_id  UUID NOT NULL REFERENCES public.repair_ticket_line_items(id),
  weight_out    NUMERIC(10,4) NOT NULL CHECK (weight_out > 0),
  weight_back   NUMERIC(10,4) CHECK (weight_back IS NULL OR weight_back > 0),
  UNIQUE (sendout_id, line_item_id)
);
CREATE INDEX IF NOT EXISTS idx_repair_sendout_items_line ON public.repair_sendout_items (line_item_id);
ALTER TABLE public.repair_sendout_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.repair_ticket_photos
  ADD COLUMN IF NOT EXISTS sendout_id UUID REFERENCES public.repair_sendouts(id);
CREATE INDEX IF NOT EXISTS idx_repair_photos_sendout
  ON public.repair_ticket_photos (sendout_id) WHERE sendout_id IS NOT NULL;

-- ── The workshop's bill ───────────────────────────────────────────────────
ALTER TABLE public.inventory_receipts
  ADD COLUMN IF NOT EXISTS sendout_id UUID REFERENCES public.repair_sendouts(id);
ALTER TABLE public.inventory_receipts DROP CONSTRAINT IF EXISTS inventory_receipts_kind;
ALTER TABLE public.inventory_receipts ADD CONSTRAINT inventory_receipts_kind
  CHECK (kind IN ('stock', 'memo_bill', 'repair_bill')
         AND (kind = 'memo_bill') = (memo_id IS NOT NULL)
         AND (kind = 'repair_bill') = (sendout_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_receipts_sendout
  ON public.inventory_receipts (sendout_id) WHERE sendout_id IS NOT NULL;

-- kind / memo_id / sendout_id / on_memo: written only by their functions
-- (0328's body + the repair bill).
CREATE OR REPLACE FUNCTION public.inventory_receipts_kind_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (NEW.kind = 'memo_bill' OR NEW.on_memo) AND current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.kind = 'repair_bill' AND current_setting('app.repair_sendout_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'repair_bill_guarded' USING ERRCODE = 'P0001';
    END IF;
  ELSIF (NEW.kind, NEW.memo_id, NEW.sendout_id) IS DISTINCT FROM (OLD.kind, OLD.memo_id, OLD.sendout_id)
     OR (NEW.on_memo IS DISTINCT FROM OLD.on_memo AND (OLD.on_memo OR current_setting('app.memo_write', true) IS DISTINCT FROM 'on')) THEN
    RAISE EXCEPTION 'memo_bill_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

-- ── Guards ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_sendouts_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.repair_sendout_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_sendout_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.ticket_id, NEW.vendor_id, NEW.sendout_number, NEW.sent_at, NEW.sent_by, NEW.previous_id)
       IS DISTINCT FROM (OLD.tenant_id, OLD.ticket_id, OLD.vendor_id, OLD.sendout_number, OLD.sent_at, OLD.sent_by, OLD.previous_id) THEN
      RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status <> 'out' THEN
      RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_sendouts_guard ON public.repair_sendouts;
CREATE TRIGGER trg_repair_sendouts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.repair_sendouts
  FOR EACH ROW EXECUTE FUNCTION public.repair_sendouts_guard();

CREATE OR REPLACE FUNCTION public.repair_sendout_items_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.repair_sendout_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_sendout_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND ((NEW.sendout_id, NEW.line_item_id, NEW.weight_out) IS DISTINCT FROM (OLD.sendout_id, OLD.line_item_id, OLD.weight_out)
                           OR OLD.weight_back IS NOT NULL) THEN
    RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_sendout_items_guard ON public.repair_sendout_items;
CREATE TRIGGER trg_repair_sendout_items_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.repair_sendout_items
  FOR EACH ROW EXECUTE FUNCTION public.repair_sendout_items_guard();

-- A ticket with something at a workshop is not finished, handed over or closed.
CREATE OR REPLACE FUNCTION public.repair_ticket_at_workshop(p_ticket UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM repair_sendouts WHERE ticket_id = p_ticket AND status = 'out')
$$;

CREATE OR REPLACE FUNCTION public.repair_tickets_workshop_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('tech_qa', 'ready', 'picked_up', 'abandoned', 'voided')
     AND repair_ticket_at_workshop(NEW.id) THEN
    RAISE EXCEPTION 'repair_at_workshop' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND repair_ticket_at_workshop(NEW.id) THEN
    RAISE EXCEPTION 'repair_at_workshop' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_tickets_workshop_guard ON public.repair_tickets;
CREATE TRIGGER trg_repair_tickets_workshop_guard
  BEFORE UPDATE ON public.repair_tickets
  FOR EACH ROW EXECUTE FUNCTION public.repair_tickets_workshop_guard();

CREATE OR REPLACE FUNCTION public.repair_time_logs_workshop_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF repair_ticket_at_workshop(NEW.ticket_id) THEN
    RAISE EXCEPTION 'repair_at_workshop' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_time_logs_workshop_guard ON public.repair_time_logs;
CREATE TRIGGER trg_repair_time_logs_workshop_guard
  BEFORE INSERT ON public.repair_time_logs
  FOR EACH ROW EXECUTE FUNCTION public.repair_time_logs_workshop_guard();

-- ── Photos of a send-out (paths already confirmed by the app, rule 28) ─────
CREATE OR REPLACE FUNCTION public.repair_sendout_add_photos(
  s repair_sendouts, p_actor UUID, p_kind TEXT, p_photos JSONB
) RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ph JSONB;
  v_pos INTEGER;
  v_n INTEGER := 0;
BEGIN
  IF p_photos IS NULL OR jsonb_typeof(p_photos) <> 'array' THEN RETURN 0; END IF;
  IF jsonb_array_length(p_photos) > 12 THEN RAISE EXCEPTION 'repair_sendout_photos_invalid' USING ERRCODE = 'P0001'; END IF;
  SELECT coalesce(max(position), -1) + 1 INTO v_pos FROM repair_ticket_photos WHERE ticket_id = s.ticket_id;
  FOR ph IN SELECT * FROM jsonb_array_elements(p_photos) LOOP
    IF coalesce(ph->>'path', '') NOT LIKE s.tenant_id::TEXT || '/intake/%' THEN
      RAISE EXCEPTION 'repair_sendout_photos_invalid' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO repair_ticket_photos (ticket_id, tenant_id, storage_path, kind, position, uploaded_by, line_item_id, sendout_id)
    VALUES (s.ticket_id, s.tenant_id, ph->>'path', p_kind::repair_photo_kind, v_pos, p_actor,
            NULLIF(ph->>'line_item_id', '')::UUID, s.id);
    v_pos := v_pos + 1;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- ── The writers (service role, after 'repair.send_out') ───────────────────
-- p_items: [ { line_item_id, weight_out } ]; p_photos: [ { path, line_item_id? } ].
CREATE OR REPLACE FUNCTION public.repair_sendout_create(
  p_tenant UUID, p_actor UUID, p_ticket UUID, p_vendor UUID, p_items JSONB,
  p_work TEXT, p_expected_back DATE, p_declared_value NUMERIC, p_quote NUMERIC,
  p_previous UUID, p_photos JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t repair_tickets%ROWTYPE;
  v vendors%ROWTYPE;
  it JSONB;
  li repair_ticket_line_items%ROWTYPE;
  s repair_sendouts%ROWTYPE;
  prev repair_sendouts%ROWTYPE;
  v_w NUMERIC;
  v_back DATE := p_expected_back;
  v_day DATE := memo_shop_day(p_tenant, now());
BEGIN
  SELECT * INTO t FROM repair_tickets WHERE id = p_ticket AND tenant_id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_ticket_not_found' USING ERRCODE = 'P0001'; END IF;
  IF t.status IN ('tech_qa', 'ready', 'picked_up', 'abandoned', 'voided') THEN
    RAISE EXCEPTION 'repair_sendout_ticket_status:%', t.status USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v FROM vendors WHERE id = p_vendor AND tenant_id = p_tenant AND deleted_at IS NULL AND is_active;
  IF NOT FOUND OR NOT v.is_repair_workshop THEN RAISE EXCEPTION 'repair_sendout_workshop_not_found' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'repair_sendout_items_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_work IS NOT NULL AND length(p_work) > 1000 THEN RAISE EXCEPTION 'repair_sendout_text_too_long' USING ERRCODE = 'P0001'; END IF;
  IF (p_declared_value IS NOT NULL AND p_declared_value < 0) OR (p_quote IS NOT NULL AND p_quote < 0) THEN
    RAISE EXCEPTION 'repair_sendout_amount_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_back IS NULL AND v.workshop_turnaround_days IS NOT NULL THEN v_back := v_day + v.workshop_turnaround_days; END IF;
  IF v_back IS NOT NULL AND v_back < v_day THEN RAISE EXCEPTION 'repair_sendout_back_in_past' USING ERRCODE = 'P0001'; END IF;
  IF p_previous IS NOT NULL THEN
    SELECT * INTO prev FROM repair_sendouts WHERE id = p_previous AND ticket_id = t.id;
    IF NOT FOUND OR prev.status NOT IN ('rejected', 'damaged') THEN
      RAISE EXCEPTION 'repair_sendout_previous_invalid' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM set_config('app.repair_sendout_write', 'on', true);
  INSERT INTO repair_sendouts
    (tenant_id, ticket_id, vendor_id, sendout_number, work_requested, expected_back,
     declared_value, quote, previous_id, sent_by)
  VALUES
    (p_tenant, t.id, v.id, 'SO-' || lpad(next_tenant_counter(p_tenant, 'repair_sendout')::TEXT, 6, '0'),
     NULLIF(btrim(coalesce(p_work, '')), ''), v_back,
     round(p_declared_value, 2), round(p_quote, 2), p_previous, p_actor)
  RETURNING * INTO s;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO li FROM repair_ticket_line_items
     WHERE id = NULLIF(it->>'line_item_id', '')::UUID AND ticket_id = t.id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_items_invalid' USING ERRCODE = 'P0001'; END IF;
    IF EXISTS (SELECT 1 FROM repair_sendout_items si JOIN repair_sendouts so ON so.id = si.sendout_id
                WHERE si.line_item_id = li.id AND so.status = 'out' AND so.id <> s.id) THEN
      RAISE EXCEPTION 'repair_sendout_item_already_out:%', li.line_index USING ERRCODE = 'P0001';
    END IF;
    v_w := round(NULLIF(it->>'weight_out', '')::NUMERIC, 4);
    IF v_w IS NULL OR v_w <= 0 THEN RAISE EXCEPTION 'repair_sendout_weight_required:%', li.line_index USING ERRCODE = 'P0001'; END IF;
    INSERT INTO repair_sendout_items (tenant_id, sendout_id, line_item_id, weight_out)
    VALUES (p_tenant, s.id, li.id, v_w);
  END LOOP;

  PERFORM repair_sendout_add_photos(s, p_actor, 'sendout_out', p_photos);
  PERFORM set_config('app.repair_sendout_write', 'off', true);

  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, amount, performed_by)
  VALUES (t.id, p_tenant, 'sent_out', s.sendout_number || ' → ' || v.name, s.quote, p_actor);

  RETURN jsonb_build_object('id', s.id, 'number', s.sendout_number, 'expected_back', v_back);
END $$;

-- While out: the workshop's quote and the expected-back date.
CREATE OR REPLACE FUNCTION public.repair_sendout_update(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_quote NUMERIC, p_expected_back DATE
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
BEGIN
  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;
  IF p_quote IS NOT NULL AND p_quote < 0 THEN RAISE EXCEPTION 'repair_sendout_amount_invalid' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts SET quote = round(p_quote, 2), expected_back = p_expected_back WHERE id = s.id;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  RETURN jsonb_build_object('old', jsonb_build_object('quote', s.quote, 'expected_back', s.expected_back),
                            'new', jsonb_build_object('quote', round(p_quote, 2), 'expected_back', p_expected_back));
END $$;

-- It came back. p_outcome: returned (accepted; a bill when p_final_cost > 0) |
-- rejected (the work is not right) | damaged (note required). Every item is
-- weighed back: p_items [ { line_item_id, weight_back } ].
CREATE OR REPLACE FUNCTION public.repair_sendout_receive(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_outcome TEXT, p_items JSONB,
  p_final_cost NUMERIC, p_note TEXT, p_photos JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
  v vendors%ROWTYPE;
  si repair_sendout_items%ROWTYPE;
  v_w NUMERIC;
  v_cost NUMERIC := round(p_final_cost, 2);
  v_note TEXT := left(NULLIF(btrim(coalesce(p_note, '')), ''), 500);
  v_day DATE := memo_shop_day(p_tenant, now());
  v_bill UUID;
  v_bill_number TEXT;
BEGIN
  IF p_outcome NOT IN ('returned', 'rejected', 'damaged') THEN
    RAISE EXCEPTION 'repair_sendout_outcome_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_outcome = 'damaged' AND v_note IS NULL THEN RAISE EXCEPTION 'repair_sendout_note_required' USING ERRCODE = 'P0001'; END IF;
  IF p_note IS NOT NULL AND length(p_note) > 500 THEN RAISE EXCEPTION 'repair_sendout_text_too_long' USING ERRCODE = 'P0001'; END IF;
  IF v_cost IS NOT NULL AND v_cost < 0 THEN RAISE EXCEPTION 'repair_sendout_amount_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_outcome <> 'returned' AND coalesce(v_cost, 0) > 0 THEN RAISE EXCEPTION 'repair_sendout_cost_only_returned' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v FROM vendors WHERE id = s.vendor_id;

  PERFORM set_config('app.repair_sendout_write', 'on', true);
  FOR si IN SELECT * FROM repair_sendout_items WHERE sendout_id = s.id LOOP
    SELECT round(NULLIF(e->>'weight_back', '')::NUMERIC, 4) INTO v_w
      FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
     WHERE e->>'line_item_id' = si.line_item_id::TEXT LIMIT 1;
    IF v_w IS NULL OR v_w <= 0 THEN RAISE EXCEPTION 'repair_sendout_weight_back_required' USING ERRCODE = 'P0001'; END IF;
    UPDATE repair_sendout_items SET weight_back = v_w WHERE id = si.id;
  END LOOP;

  IF p_outcome = 'returned' AND coalesce(v_cost, 0) > 0 THEN
    v_bill_number := 'RB-' || lpad(next_tenant_counter(p_tenant, 'repair_bill')::TEXT, 6, '0');
    INSERT INTO inventory_receipts
      (tenant_id, receipt_number, vendor_id, received_on, notes, total_cost, item_count,
       terms, net_days, due_on, created_by, kind, sendout_id)
    VALUES
      (p_tenant, v_bill_number, s.vendor_id, v_day, s.sendout_number, v_cost,
       (SELECT count(*) FROM repair_sendout_items WHERE sendout_id = s.id),
       CASE WHEN v.workshop_net_days IS NULL THEN 'due_on_receipt' ELSE 'net' END, v.workshop_net_days,
       v_day + coalesce(v.workshop_net_days, 0), p_actor, 'repair_bill', s.id)
    RETURNING id INTO v_bill;
  END IF;

  UPDATE repair_sendouts
     SET status = p_outcome, final_cost = v_cost, bill_id = v_bill,
         ended_at = now(), ended_by = p_actor, end_note = v_note
   WHERE id = s.id;
  PERFORM repair_sendout_add_photos(s, p_actor, 'sendout_back', p_photos);
  PERFORM set_config('app.repair_sendout_write', 'off', true);

  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, amount, performed_by)
  VALUES (s.ticket_id, p_tenant, 'workshop_returned',
          s.sendout_number || ' ' || p_outcome || CASE WHEN v_note IS NULL THEN '' ELSE ': ' || v_note END,
          v_cost, p_actor);

  RETURN jsonb_build_object('status', p_outcome, 'bill_id', v_bill, 'bill_number', v_bill_number, 'ticket_id', s.ticket_id);
END $$;

-- Closed without coming back: lost (never came back) | cancelled (entered by
-- mistake, the item never left). A note is required.
CREATE OR REPLACE FUNCTION public.repair_sendout_close(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_kind TEXT, p_note TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
  v_note TEXT := left(NULLIF(btrim(coalesce(p_note, '')), ''), 500);
BEGIN
  IF p_kind NOT IN ('lost', 'cancelled') THEN RAISE EXCEPTION 'repair_sendout_outcome_invalid' USING ERRCODE = 'P0001'; END IF;
  IF v_note IS NULL THEN RAISE EXCEPTION 'repair_sendout_note_required' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts SET status = p_kind, ended_at = now(), ended_by = p_actor, end_note = v_note WHERE id = s.id;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, performed_by)
  VALUES (s.ticket_id, p_tenant, 'workshop_returned', s.sendout_number || ' ' || p_kind || ': ' || v_note, p_actor);
  RETURN jsonb_build_object('status', p_kind, 'ticket_id', s.ticket_id);
END $$;

REVOKE ALL ON FUNCTION public.repair_sendout_create(UUID, UUID, UUID, UUID, JSONB, TEXT, DATE, NUMERIC, NUMERIC, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_update(UUID, UUID, UUID, NUMERIC, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_receive(UUID, UUID, UUID, TEXT, JSONB, NUMERIC, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_close(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_add_photos(repair_sendouts, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendouts_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_items_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_tickets_workshop_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_time_logs_workshop_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_sendout_create(UUID, UUID, UUID, UUID, JSONB, TEXT, DATE, NUMERIC, NUMERIC, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_update(UUID, UUID, UUID, NUMERIC, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_receive(UUID, UUID, UUID, TEXT, JSONB, NUMERIC, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_close(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
-- repair_ticket_at_workshop keeps its EXECUTE: the guards run under every
-- writer of repair_tickets / repair_time_logs, a staff sign-in included
-- (it reads only "is something out", never a row).

NOTIFY pgrst, 'reload schema';
