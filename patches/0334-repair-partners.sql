-- 0334: repair handoff R3 — Sol store to Sol store (Eddy, 2026-12-19; plan
-- docs/superpowers/plans/2026-12-19-repair-handoff.md, R3, his answers:
-- D3 Sol writes both bills, paid outside Sol; D4 the superadmin connects the
-- stores; D5 the sending store approves the workshop's quote before work;
-- D7 free for now). Modeled on Luna Azul's agency → forwarder (read only).
--
-- Words: the STORE (A) took the repair from its customer; the WORKSHOP (B) is
-- another Sol store that does the work.
--
--   repair_partnerships    A ↔ B, made by Sol's superadmin. Making one gives A
--                          a vendor for B (vendors.partner_tenant_id = B, a
--                          repair workshop) and B a trade customer for A
--                          (customers.partner_tenant_id = A). B may PAUSE it
--                          (no new jobs); ending it never touches jobs sent.
--   Sending to that vendor (repair_sendout_create, unchanged signature) also
--                          opens a TRADE repair ticket in B, in the same
--                          transaction: customer = the trade customer, items
--                          copied (never A's customer — D1), envelope = A's
--                          ticket number, repair_tickets.partner_sendout_id.
--   B works it with its normal screens. Every status / quote change on B's
--                          ticket is copied onto A's send-out by trigger
--                          (partner_status, partner_quote). B's quote is
--                          approved ONLY by A (approveRepairQuote run by A's
--                          action on B's ticket; B's own Approve refuses).
--   repair_partner_ship_back()  B's "Ship back to A": B's ticket → picked_up,
--                          A's send-out → shipped_back with B's price.
--   A receives it back (repair_sendout_receive): a partner send-out can only
--                          be received once shipped back (or cancelled by B);
--                          accepted = A's RB- bill on B's vendor AND B's
--                          repair_partner_charges row (RC-######) for the SAME
--                          price, in one transaction. Paid outside Sol and
--                          recorded on B's side (repair_partner_charge_pay /
--                          _payment_void, reversal rows) and on A's (the
--                          normal vendor payment, rule 38).
--
-- Every table: RLS on, NO policy (rule 1 untouched); service role after the
-- app's check. Nothing is deleted.

-- ── Columns ───────────────────────────────────────────────────────────────
ALTER TABLE public.vendors   ADD COLUMN IF NOT EXISTS partner_tenant_id UUID REFERENCES public.tenants(id);
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS partner_tenant_id UUID REFERENCES public.tenants(id);
CREATE INDEX IF NOT EXISTS idx_vendors_partner   ON public.vendors (tenant_id, partner_tenant_id) WHERE partner_tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customers_partner ON public.customers (tenant_id, partner_tenant_id) WHERE partner_tenant_id IS NOT NULL;

ALTER TABLE public.repair_tickets ADD COLUMN IF NOT EXISTS partner_sendout_id UUID REFERENCES public.repair_sendouts(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_tickets_partner_sendout
  ON public.repair_tickets (partner_sendout_id) WHERE partner_sendout_id IS NOT NULL;

ALTER TABLE public.repair_sendouts
  ADD COLUMN IF NOT EXISTS partner_ticket_id  UUID REFERENCES public.repair_tickets(id),
  ADD COLUMN IF NOT EXISTS partner_status     TEXT,
  ADD COLUMN IF NOT EXISTS partner_quote      NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS partner_price      NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS partner_updated_at TIMESTAMPTZ;
DO $$ BEGIN
  ALTER TABLE public.repair_sendouts ADD CONSTRAINT repair_sendouts_partner_shape CHECK (
    (partner_ticket_id IS NULL) = (partner_status IS NULL)
    AND (partner_status IS NULL OR partner_status IN
         ('sent', 'quoted', 'awaiting_approval', 'in_work', 'ready', 'shipped_back', 'cancelled'))
    AND (partner_price IS NULL OR partner_price >= 0)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Partnerships ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.repair_partnerships (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  workshop_tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  store_vendor_id      UUID NOT NULL REFERENCES public.vendors(id),
  workshop_customer_id UUID NOT NULL REFERENCES public.customers(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by           UUID REFERENCES auth.users(id),
  paused_at            TIMESTAMPTZ,
  paused_by            UUID REFERENCES auth.users(id),
  ended_at             TIMESTAMPTZ,
  ended_by             UUID REFERENCES auth.users(id),
  end_reason           TEXT CHECK (end_reason IS NULL OR length(end_reason) BETWEEN 3 AND 500),
  CONSTRAINT repair_partnerships_two_stores CHECK (store_tenant_id <> workshop_tenant_id),
  CONSTRAINT repair_partnerships_end_shape CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_partnerships_live
  ON public.repair_partnerships (store_tenant_id, workshop_tenant_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_repair_partnerships_workshop ON public.repair_partnerships (workshop_tenant_id);
ALTER TABLE public.repair_partnerships ENABLE ROW LEVEL SECURITY;

-- ── What the workshop store is owed (its Receivables) ──────────────────────
CREATE TABLE IF NOT EXISTS public.repair_partner_charges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),          -- the workshop (B)
  partnership_id  UUID REFERENCES public.repair_partnerships(id),
  store_tenant_id UUID NOT NULL REFERENCES public.tenants(id),          -- who owes it (A)
  customer_id     UUID NOT NULL REFERENCES public.customers(id),        -- B's trade customer for A
  ticket_id       UUID NOT NULL REFERENCES public.repair_tickets(id),   -- B's trade ticket
  sendout_id      UUID NOT NULL REFERENCES public.repair_sendouts(id),  -- A's send-out
  charge_number   TEXT NOT NULL,
  amount          NUMERIC(18,4) NOT NULL CHECK (amount > 0),
  paid_total      NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
  charged_on      DATE NOT NULL,
  due_on          DATE NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID REFERENCES auth.users(id),
  CONSTRAINT repair_partner_charges_paid CHECK (paid_total <= amount)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_partner_charges_number ON public.repair_partner_charges (tenant_id, charge_number);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_partner_charges_sendout ON public.repair_partner_charges (sendout_id);
CREATE INDEX IF NOT EXISTS idx_repair_partner_charges_open ON public.repair_partner_charges (tenant_id, due_on);
ALTER TABLE public.repair_partner_charges ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.repair_partner_charge_payments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id),
  charge_id        UUID NOT NULL REFERENCES public.repair_partner_charges(id),
  amount           NUMERIC(18,4) NOT NULL CHECK (amount <> 0),
  method           TEXT NOT NULL CHECK (method IN ('cash', 'check', 'transfer', 'card', 'other')),
  paid_on          DATE NOT NULL,
  reference        TEXT CHECK (reference IS NULL OR length(reference) <= 120),
  voids_payment_id UUID REFERENCES public.repair_partner_charge_payments(id),
  void_reason      TEXT CHECK (void_reason IS NULL OR length(void_reason) <= 500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES auth.users(id),
  -- A payment is positive; its void is ONE negative row pointing at it.
  CONSTRAINT repair_partner_payments_shape CHECK (
    (voids_payment_id IS NULL AND amount > 0 AND void_reason IS NULL)
    OR (voids_payment_id IS NOT NULL AND amount < 0 AND void_reason IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_partner_payments_void
  ON public.repair_partner_charge_payments (voids_payment_id) WHERE voids_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_repair_partner_payments_charge ON public.repair_partner_charge_payments (charge_id, created_at);
ALTER TABLE public.repair_partner_charge_payments ENABLE ROW LEVEL SECURITY;

-- ── Guards ────────────────────────────────────────────────────────────────
-- Partnership / charge / payment rows: only the functions below (flag), never deleted.
CREATE OR REPLACE FUNCTION public.repair_partner_rows_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_partner_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.repair_partner_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_partner_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- Nested IFs: PL/pgSQL does not short-circuit, and each table has its own columns.
    IF TG_TABLE_NAME = 'repair_partnerships' THEN
      IF (NEW.store_tenant_id, NEW.workshop_tenant_id, NEW.store_vendor_id, NEW.workshop_customer_id, NEW.created_at, NEW.created_by)
           IS DISTINCT FROM (OLD.store_tenant_id, OLD.workshop_tenant_id, OLD.store_vendor_id, OLD.workshop_customer_id, OLD.created_at, OLD.created_by)
         OR OLD.ended_at IS NOT NULL THEN
        RAISE EXCEPTION 'repair_partner_append_only' USING ERRCODE = 'P0001';
      END IF;
    ELSIF TG_TABLE_NAME = 'repair_partner_charges' THEN
      IF (NEW.tenant_id, NEW.store_tenant_id, NEW.ticket_id, NEW.sendout_id, NEW.charge_number, NEW.amount, NEW.charged_on, NEW.due_on)
           IS DISTINCT FROM (OLD.tenant_id, OLD.store_tenant_id, OLD.ticket_id, OLD.sendout_id, OLD.charge_number, OLD.amount, OLD.charged_on, OLD.due_on) THEN
        RAISE EXCEPTION 'repair_partner_append_only' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      RAISE EXCEPTION 'repair_partner_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_partnerships_guard ON public.repair_partnerships;
CREATE TRIGGER trg_repair_partnerships_guard BEFORE INSERT OR UPDATE OR DELETE ON public.repair_partnerships
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_rows_guard();
DROP TRIGGER IF EXISTS trg_repair_partner_charges_guard ON public.repair_partner_charges;
CREATE TRIGGER trg_repair_partner_charges_guard BEFORE INSERT OR UPDATE OR DELETE ON public.repair_partner_charges
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_rows_guard();
DROP TRIGGER IF EXISTS trg_repair_partner_payments_guard ON public.repair_partner_charge_payments;
CREATE TRIGGER trg_repair_partner_payments_guard BEFORE INSERT OR UPDATE OR DELETE ON public.repair_partner_charge_payments
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_rows_guard();

-- vendors / customers.partner_tenant_id: written only by the partnership
-- function. A live partnership's trade customer is never deleted or merged
-- (the workshop's next job would have nobody to go on).
CREATE OR REPLACE FUNCTION public.repair_partner_link_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.partner_tenant_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.partner_tenant_id IS DISTINCT FROM OLD.partner_tenant_id) THEN
    IF current_setting('app.repair_partner_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'repair_partner_guarded' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- Nested: PL/pgSQL does not short-circuit, and vendors have no merged_into_id.
  IF TG_TABLE_NAME = 'customers' AND TG_OP = 'UPDATE' THEN
    IF OLD.partner_tenant_id IS NOT NULL
       AND ((NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) OR (NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS NULL))
       AND EXISTS (SELECT 1 FROM repair_partnerships WHERE workshop_customer_id = OLD.id AND ended_at IS NULL) THEN
      RAISE EXCEPTION 'repair_partner_customer_in_use' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_vendors_partner_guard ON public.vendors;
CREATE TRIGGER trg_vendors_partner_guard BEFORE INSERT OR UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_link_guard();
DROP TRIGGER IF EXISTS trg_customers_partner_guard ON public.customers;
CREATE TRIGGER trg_customers_partner_guard BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_link_guard();

-- repair_tickets.partner_sendout_id: set on insert by repair_partner_open_job only, never changed.
CREATE OR REPLACE FUNCTION public.repair_tickets_partner_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.partner_sendout_id IS NOT NULL
     AND current_setting('app.repair_partner_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_partner_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.partner_sendout_id IS DISTINCT FROM OLD.partner_sendout_id THEN
    RAISE EXCEPTION 'repair_partner_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_tickets_partner_guard ON public.repair_tickets;
CREATE TRIGGER trg_repair_tickets_partner_guard BEFORE INSERT OR UPDATE ON public.repair_tickets
  FOR EACH ROW EXECUTE FUNCTION public.repair_tickets_partner_guard();

-- ── B's ticket → A's send-out (status + quote), while the send-out is out ──
CREATE OR REPLACE FUNCTION public.repair_partner_status_of(p_status TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_status
    WHEN 'intake' THEN 'sent'
    WHEN 'quoted' THEN 'quoted'
    WHEN 'awaiting_approval' THEN 'awaiting_approval'
    WHEN 'ready' THEN 'ready'
    WHEN 'picked_up' THEN 'shipped_back'
    WHEN 'voided' THEN 'cancelled'
    WHEN 'abandoned' THEN 'cancelled'
    ELSE 'in_work' END
$$;

CREATE OR REPLACE FUNCTION public.repair_partner_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_prev TEXT := coalesce(current_setting('app.repair_sendout_write', true), 'off');
BEGIN
  IF NEW.partner_sendout_id IS NULL
     OR (NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.quote_amount IS NOT DISTINCT FROM OLD.quote_amount) THEN
    RETURN NEW;
  END IF;
  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts
     SET partner_status = repair_partner_status_of(NEW.status::TEXT),
         partner_quote = round(NEW.quote_amount, 2),
         quote = coalesce(round(NEW.quote_amount, 2), quote),
         partner_updated_at = now()
   WHERE id = NEW.partner_sendout_id AND status = 'out';
  PERFORM set_config('app.repair_sendout_write', v_prev, true);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_partner_sync ON public.repair_tickets;
CREATE TRIGGER trg_repair_partner_sync AFTER UPDATE ON public.repair_tickets
  FOR EACH ROW EXECUTE FUNCTION public.repair_partner_sync();

-- ── Partnerships: made / ended by Sol's superadmin, paused by the workshop ──
CREATE OR REPLACE FUNCTION public.repair_partnership_create(p_actor UUID, p_store UUID, p_workshop UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a tenants%ROWTYPE;
  b tenants%ROWTYPE;
  v_mode TEXT;
  v_vendor UUID;
  v_customer UUID;
  v_name TEXT;
  v_id UUID;
BEGIN
  IF p_store = p_workshop THEN RAISE EXCEPTION 'repair_partner_same_store' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM tenants WHERE id = p_store AND deleted_at IS NULL AND is_active;
  SELECT * INTO b FROM tenants WHERE id = p_workshop AND deleted_at IS NULL AND is_active;
  IF a.id IS NULL OR b.id IS NULL OR a.tenant_type = 'chain_hq' OR b.tenant_type = 'chain_hq' THEN
    RAISE EXCEPTION 'repair_partner_store_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT a.has_repair OR NOT b.has_repair THEN RAISE EXCEPTION 'repair_partner_repair_off' USING ERRCODE = 'P0001'; END IF;
  SELECT repair_workshop_mode INTO v_mode FROM settings WHERE tenant_id = b.id;
  IF coalesce(v_mode, 'in_house') = 'send_out' THEN RAISE EXCEPTION 'repair_partner_workshop_no_bench' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM repair_partnerships WHERE store_tenant_id = a.id AND workshop_tenant_id = b.id AND ended_at IS NULL) THEN
    RAISE EXCEPTION 'repair_partner_exists' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.repair_partner_write', 'on', true);

  -- A's vendor for B (reused when an earlier partnership made one).
  SELECT id INTO v_vendor FROM vendors
   WHERE tenant_id = a.id AND partner_tenant_id = b.id AND deleted_at IS NULL ORDER BY created_at LIMIT 1;
  IF v_vendor IS NULL THEN
    v_name := left(coalesce(NULLIF(btrim(b.dba), ''), b.name), 110);
    IF EXISTS (SELECT 1 FROM vendors WHERE tenant_id = a.id AND deleted_at IS NULL AND lower(btrim(name)) = lower(btrim(v_name))) THEN
      v_name := v_name || ' (Sol)';
    END IF;
    IF EXISTS (SELECT 1 FROM vendors WHERE tenant_id = a.id AND deleted_at IS NULL AND lower(btrim(name)) = lower(btrim(v_name))) THEN
      v_name := v_name || ' ' || left(b.id::TEXT, 4);
    END IF;
    INSERT INTO vendors (tenant_id, name, phone, email, is_repair_workshop, partner_tenant_id, created_by)
    VALUES (a.id, v_name, b.phone, b.email, TRUE, b.id, p_actor)
    RETURNING id INTO v_vendor;
  ELSE
    UPDATE vendors SET is_repair_workshop = TRUE, is_active = TRUE, updated_at = now() WHERE id = v_vendor;
  END IF;

  -- B's trade customer for A (reused the same way).
  SELECT id INTO v_customer FROM customers
   WHERE tenant_id = b.id AND partner_tenant_id = a.id AND deleted_at IS NULL AND merged_into_id IS NULL
   ORDER BY created_at LIMIT 1;
  IF v_customer IS NULL THEN
    INSERT INTO customers (tenant_id, first_name, last_name, phone, partner_tenant_id, created_by)
    VALUES (b.id, 'Partner store', left(coalesce(NULLIF(btrim(a.dba), ''), a.name), 120), a.phone, a.id, p_actor)
    RETURNING id INTO v_customer;
  END IF;

  INSERT INTO repair_partnerships (store_tenant_id, workshop_tenant_id, store_vendor_id, workshop_customer_id, created_by)
  VALUES (a.id, b.id, v_vendor, v_customer, p_actor)
  RETURNING id INTO v_id;
  PERFORM set_config('app.repair_partner_write', 'off', true);
  RETURN jsonb_build_object('id', v_id, 'vendor_id', v_vendor, 'customer_id', v_customer);
END $$;

CREATE OR REPLACE FUNCTION public.repair_partnership_end(p_actor UUID, p_id UUID, p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p repair_partnerships%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(coalesce(p_reason, '')), '');
BEGIN
  IF v_reason IS NULL OR length(v_reason) < 3 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'repair_partner_reason_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO p FROM repair_partnerships WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_partner_not_found' USING ERRCODE = 'P0001'; END IF;
  IF p.ended_at IS NOT NULL THEN RAISE EXCEPTION 'repair_partner_ended' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.repair_partner_write', 'on', true);
  UPDATE repair_partnerships SET ended_at = now(), ended_by = p_actor, end_reason = v_reason WHERE id = p.id;
  PERFORM set_config('app.repair_partner_write', 'off', true);
  RETURN jsonb_build_object('id', p.id, 'store', p.store_tenant_id, 'workshop', p.workshop_tenant_id);
END $$;

-- The WORKSHOP pauses (no new jobs from that store) or takes jobs again.
CREATE OR REPLACE FUNCTION public.repair_partnership_pause(p_tenant UUID, p_actor UUID, p_id UUID, p_paused BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p repair_partnerships%ROWTYPE;
BEGIN
  SELECT * INTO p FROM repair_partnerships WHERE id = p_id AND workshop_tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_partner_not_found' USING ERRCODE = 'P0001'; END IF;
  IF p.ended_at IS NOT NULL THEN RAISE EXCEPTION 'repair_partner_ended' USING ERRCODE = 'P0001'; END IF;
  IF (p.paused_at IS NOT NULL) = p_paused THEN RETURN jsonb_build_object('changed', false); END IF;
  PERFORM set_config('app.repair_partner_write', 'on', true);
  UPDATE repair_partnerships
     SET paused_at = CASE WHEN p_paused THEN now() END, paused_by = CASE WHEN p_paused THEN p_actor END
   WHERE id = p.id;
  PERFORM set_config('app.repair_partner_write', 'off', true);
  RETURN jsonb_build_object('changed', true);
END $$;

-- ── Opening the job at the workshop (called by repair_sendout_create) ─────
-- The caller holds app.repair_sendout_write. Returns the workshop ticket and
-- which of its items is which of A's (for copying photos).
CREATE OR REPLACE FUNCTION public.repair_partner_open_job(
  s repair_sendouts, t repair_tickets, v vendors, p_actor UUID
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p repair_partnerships%ROWTYPE;
  a tenants%ROWTYPE;
  b tenants%ROWTYPE;
  li RECORD;
  v_ticket UUID;
  v_line UUID;
  v_i INTEGER := 0;
  v_lines JSONB := '[]'::jsonb;
  v_first service_type;
  v_items TEXT;
  v_store TEXT;
BEGIN
  SELECT * INTO p FROM repair_partnerships
   WHERE store_tenant_id = s.tenant_id AND workshop_tenant_id = v.partner_tenant_id AND ended_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_partner_not_connected' USING ERRCODE = 'P0001'; END IF;
  IF p.paused_at IS NOT NULL THEN RAISE EXCEPTION 'repair_partner_paused' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO b FROM tenants WHERE id = p.workshop_tenant_id AND is_active AND deleted_at IS NULL AND has_repair;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_partner_workshop_off' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p.workshop_customer_id AND deleted_at IS NULL AND merged_into_id IS NULL) THEN
    RAISE EXCEPTION 'repair_partner_workshop_off' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM tenants WHERE id = s.tenant_id;
  v_store := coalesce(NULLIF(btrim(a.dba), ''), a.name);

  SELECT l.service_type INTO v_first
    FROM repair_sendout_items si JOIN repair_ticket_line_items l ON l.id = si.line_item_id
   WHERE si.sendout_id = s.id ORDER BY l.line_index LIMIT 1;
  SELECT string_agg(l.title, '; ' ORDER BY l.line_index) INTO v_items
    FROM repair_sendout_items si JOIN repair_ticket_line_items l ON l.id = si.line_item_id
   WHERE si.sendout_id = s.id;

  PERFORM set_config('app.repair_partner_write', 'on', true);
  INSERT INTO repair_tickets
    (tenant_id, customer_id, title, item_description, description, service_type, status,
     promised_date, tracking_number, partner_sendout_id)
  VALUES
    (b.id, p.workshop_customer_id, left('From ' || v_store, 200), left(coalesce(v_items, '—'), 1000),
     s.work_requested, v_first, 'intake', s.expected_back,
     left(coalesce(t.ticket_number, s.sendout_number), 40), s.id)
  RETURNING id INTO v_ticket;
  PERFORM set_config('app.repair_partner_write', 'off', true);

  FOR li IN
    SELECT l.*, si.weight_out FROM repair_sendout_items si JOIN repair_ticket_line_items l ON l.id = si.line_item_id
     WHERE si.sendout_id = s.id ORDER BY l.line_index
  LOOP
    v_i := v_i + 1;
    INSERT INTO repair_ticket_line_items
      (tenant_id, ticket_id, line_index, item_type, title, service_type, karat, dimension, weight_grams, work_needed)
    VALUES
      (b.id, v_ticket, v_i, li.item_type, li.title, li.service_type, li.karat, li.dimension, li.weight_out, li.work_needed)
    RETURNING id INTO v_line;
    v_lines := v_lines || jsonb_build_object('from', li.id, 'to', v_line);
  END LOOP;

  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, new_status, notes)
  VALUES (v_ticket, b.id, 'intake', 'intake', left('From ' || v_store || ' · ' || s.sendout_number, 500));
  -- The trade customer is a store, not a person: no automatic texts / emails.
  PERFORM auto_message_hold_set(b.id, 'repair', v_ticket, TRUE, 'Job from a partner store', NULL);

  UPDATE repair_sendouts
     SET partner_ticket_id = v_ticket, partner_status = 'sent', partner_updated_at = now()
   WHERE id = s.id;
  RETURN jsonb_build_object('ticket_id', v_ticket, 'tenant_id', b.id, 'lines', v_lines);
END $$;

-- ── repair_sendout_create (0331 + a partner workshop opens its job) ───────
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
  v_partner JSONB;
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
     -- A Sol workshop quotes in its own Sol: its quote arrives by itself.
     round(p_declared_value, 2), CASE WHEN v.partner_tenant_id IS NULL THEN round(p_quote, 2) END, p_previous, p_actor)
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
  IF v.partner_tenant_id IS NOT NULL THEN
    v_partner := repair_partner_open_job(s, t, v, p_actor);
  END IF;
  PERFORM set_config('app.repair_sendout_write', 'off', true);

  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, amount, performed_by)
  VALUES (t.id, p_tenant, 'sent_out', s.sendout_number || ' → ' || v.name, s.quote, p_actor);

  RETURN jsonb_build_object('id', s.id, 'number', s.sendout_number, 'expected_back', v_back, 'partner', v_partner);
END $$;

-- ── While out: a Sol workshop's quote comes from its ticket, never typed ──
CREATE OR REPLACE FUNCTION public.repair_sendout_update(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_quote NUMERIC, p_expected_back DATE
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
  v_quote NUMERIC;
BEGIN
  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;
  IF p_quote IS NOT NULL AND p_quote < 0 THEN RAISE EXCEPTION 'repair_sendout_amount_invalid' USING ERRCODE = 'P0001'; END IF;
  v_quote := CASE WHEN s.partner_ticket_id IS NULL THEN round(p_quote, 2) ELSE s.quote END;
  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts SET quote = v_quote, expected_back = p_expected_back WHERE id = s.id;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  RETURN jsonb_build_object('old', jsonb_build_object('quote', s.quote, 'expected_back', s.expected_back),
                            'new', jsonb_build_object('quote', v_quote, 'expected_back', p_expected_back));
END $$;

-- ── The workshop ships it back (B's side) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.repair_partner_ship_back(p_tenant UUID, p_actor UUID, p_ticket UUID, p_note TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t repair_tickets%ROWTYPE;
  s repair_sendouts%ROWTYPE;
  a tenants%ROWTYPE;
  v_price NUMERIC;
  v_note TEXT := left(NULLIF(btrim(coalesce(p_note, '')), ''), 500);
  v_to TEXT;
BEGIN
  SELECT * INTO t FROM repair_tickets WHERE id = p_ticket AND tenant_id = p_tenant AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR t.partner_sendout_id IS NULL THEN RAISE EXCEPTION 'repair_partner_not_partner_job' USING ERRCODE = 'P0001'; END IF;
  IF t.status <> 'ready' THEN RAISE EXCEPTION 'repair_partner_not_ready' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM repair_sendouts WHERE id = t.partner_sendout_id FOR UPDATE;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_partner_sendout_closed' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM tenants WHERE id = s.tenant_id;
  v_to := coalesce(NULLIF(btrim(a.dba), ''), a.name);
  v_price := round(coalesce(t.quote_amount, 0), 2);

  UPDATE repair_tickets
     SET status = 'picked_up', picked_up_at = now(), is_locked = TRUE,
         pickup_by_name = left('Shipped back to ' || v_to, 120),
         balance_due = greatest(v_price - coalesce(t.deposit_amount, 0) - coalesce(t.paid_amount, 0), 0),
         updated_by = p_actor
   WHERE id = t.id;   -- the sync trigger marks A's send-out shipped_back
  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, new_status, notes, performed_by)
  VALUES (t.id, p_tenant, 'pickup', 'picked_up',
          left('Shipped back to ' || v_to || CASE WHEN v_note IS NULL THEN '' ELSE ' — ' || v_note END, 500), p_actor);

  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts SET partner_price = v_price, partner_updated_at = now() WHERE id = s.id;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  RETURN jsonb_build_object('sendout_id', s.id, 'store_tenant_id', s.tenant_id, 'store_ticket_id', s.ticket_id, 'price', v_price);
END $$;

-- ── repair_sendout_receive (0331 + a Sol workshop's price and both bills) ─
CREATE OR REPLACE FUNCTION public.repair_sendout_receive(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_outcome TEXT, p_items JSONB,
  p_final_cost NUMERIC, p_note TEXT, p_photos JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
  v vendors%ROWTYPE;
  si repair_sendout_items%ROWTYPE;
  bt repair_tickets%ROWTYPE;
  p repair_partnerships%ROWTYPE;
  v_w NUMERIC;
  v_cost NUMERIC := round(p_final_cost, 2);
  v_note TEXT := left(NULLIF(btrim(coalesce(p_note, '')), ''), 500);
  v_day DATE := memo_shop_day(p_tenant, now());
  v_bill UUID;
  v_bill_number TEXT;
  v_charge UUID;
  v_charge_number TEXT;
  v_b_day DATE;
BEGIN
  IF p_outcome NOT IN ('returned', 'rejected', 'damaged') THEN
    RAISE EXCEPTION 'repair_sendout_outcome_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_outcome = 'damaged' AND v_note IS NULL THEN RAISE EXCEPTION 'repair_sendout_note_required' USING ERRCODE = 'P0001'; END IF;
  IF p_note IS NOT NULL AND length(p_note) > 500 THEN RAISE EXCEPTION 'repair_sendout_text_too_long' USING ERRCODE = 'P0001'; END IF;
  IF v_cost IS NOT NULL AND v_cost < 0 THEN RAISE EXCEPTION 'repair_sendout_amount_invalid' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v FROM vendors WHERE id = s.vendor_id;

  -- A Sol workshop: only once it shipped it back (or cancelled the job), and
  -- the price is the one it charged — never typed here.
  IF s.partner_ticket_id IS NOT NULL THEN
    IF s.partner_status NOT IN ('shipped_back', 'cancelled') THEN
      RAISE EXCEPTION 'repair_partner_not_shipped' USING ERRCODE = 'P0001';
    END IF;
    v_cost := CASE WHEN p_outcome = 'returned' AND s.partner_status = 'shipped_back' THEN coalesce(s.partner_price, 0) ELSE NULL END;
  END IF;
  IF p_outcome <> 'returned' AND coalesce(v_cost, 0) > 0 THEN RAISE EXCEPTION 'repair_sendout_cost_only_returned' USING ERRCODE = 'P0001'; END IF;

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

    -- The other side of the same bill: what the workshop store is owed.
    IF s.partner_ticket_id IS NOT NULL THEN
      SELECT * INTO bt FROM repair_tickets WHERE id = s.partner_ticket_id;
      SELECT * INTO p FROM repair_partnerships
       WHERE store_tenant_id = s.tenant_id AND workshop_tenant_id = bt.tenant_id
       ORDER BY (ended_at IS NULL) DESC, created_at DESC LIMIT 1;
      v_b_day := memo_shop_day(bt.tenant_id, now());
      v_charge_number := 'RC-' || lpad(next_tenant_counter(bt.tenant_id, 'repair_partner_charge')::TEXT, 6, '0');
      PERFORM set_config('app.repair_partner_write', 'on', true);
      INSERT INTO repair_partner_charges
        (tenant_id, partnership_id, store_tenant_id, customer_id, ticket_id, sendout_id, charge_number,
         amount, charged_on, due_on, created_by)
      VALUES
        (bt.tenant_id, p.id, s.tenant_id, bt.customer_id, bt.id, s.id, v_charge_number,
         v_cost, v_b_day, v_b_day + coalesce(v.workshop_net_days, 0), p_actor)
      RETURNING id INTO v_charge;
      PERFORM set_config('app.repair_partner_write', 'off', true);
      INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, amount)
      VALUES (bt.id, bt.tenant_id, 'note', 'Received by the store — ' || v_charge_number, v_cost);
    END IF;
  END IF;

  UPDATE repair_sendouts
     SET status = p_outcome, final_cost = v_cost, bill_id = v_bill,
         ended_at = now(), ended_by = p_actor, end_note = v_note
   WHERE id = s.id;
  PERFORM repair_sendout_add_photos(s, p_actor, 'sendout_back', p_photos);
  PERFORM set_config('app.repair_sendout_write', 'off', true);

  IF s.partner_ticket_id IS NOT NULL AND p_outcome <> 'returned' THEN
    SELECT * INTO bt FROM repair_tickets WHERE id = s.partner_ticket_id;
    INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes)
    VALUES (bt.id, bt.tenant_id, 'note',
            left('The store marked it ' || p_outcome || CASE WHEN v_note IS NULL THEN '' ELSE ': ' || v_note END, 500));
  END IF;

  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, amount, performed_by)
  VALUES (s.ticket_id, p_tenant, 'workshop_returned',
          s.sendout_number || ' ' || p_outcome || CASE WHEN v_note IS NULL THEN '' ELSE ': ' || v_note END,
          v_cost, p_actor);

  RETURN jsonb_build_object('status', p_outcome, 'bill_id', v_bill, 'bill_number', v_bill_number,
                            'ticket_id', s.ticket_id, 'charge_number', v_charge_number);
END $$;

-- ── repair_sendout_close (0331 + the workshop's ticket) ───────────────────
-- cancelled: the piece never left — the workshop's ticket is voided, only
-- while the workshop has not weighed anything in. lost: the workshop's ticket
-- is left as it is (a note is written on it).
CREATE OR REPLACE FUNCTION public.repair_sendout_close(
  p_tenant UUID, p_actor UUID, p_sendout UUID, p_kind TEXT, p_note TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s repair_sendouts%ROWTYPE;
  bt repair_tickets%ROWTYPE;
  v_note TEXT := left(NULLIF(btrim(coalesce(p_note, '')), ''), 500);
BEGIN
  IF p_kind NOT IN ('lost', 'cancelled') THEN RAISE EXCEPTION 'repair_sendout_outcome_invalid' USING ERRCODE = 'P0001'; END IF;
  IF v_note IS NULL THEN RAISE EXCEPTION 'repair_sendout_note_required' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM repair_sendouts WHERE id = p_sendout AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_sendout_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'out' THEN RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001'; END IF;

  IF s.partner_ticket_id IS NOT NULL THEN
    SELECT * INTO bt FROM repair_tickets WHERE id = s.partner_ticket_id FOR UPDATE;
    IF p_kind = 'cancelled' AND bt.status NOT IN ('voided') THEN
      IF bt.status <> 'intake' OR EXISTS (
           SELECT 1 FROM repair_ticket_line_items WHERE ticket_id = bt.id AND deleted_at IS NULL AND received_at IS NOT NULL) THEN
        RAISE EXCEPTION 'repair_partner_started' USING ERRCODE = 'P0001';
      END IF;
      UPDATE repair_tickets SET status = 'voided', is_locked = TRUE WHERE id = bt.id;
      INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, new_status, notes)
      VALUES (bt.id, bt.tenant_id, 'void', 'voided', left('Cancelled by the store: ' || v_note, 500));
    ELSIF p_kind = 'lost' THEN
      INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes)
      VALUES (bt.id, bt.tenant_id, 'note', left('The store marked it lost: ' || v_note, 500));
    END IF;
  END IF;

  PERFORM set_config('app.repair_sendout_write', 'on', true);
  UPDATE repair_sendouts SET status = p_kind, ended_at = now(), ended_by = p_actor, end_note = v_note WHERE id = s.id;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  INSERT INTO repair_ticket_events (ticket_id, tenant_id, event_type, notes, performed_by)
  VALUES (s.ticket_id, p_tenant, 'workshop_returned', s.sendout_number || ' ' || p_kind || ': ' || v_note, p_actor);
  RETURN jsonb_build_object('status', p_kind, 'ticket_id', s.ticket_id);
END $$;

-- ── What the workshop is paid (recorded on its side; paid outside Sol) ────
CREATE OR REPLACE FUNCTION public.repair_partner_charge_pay(
  p_tenant UUID, p_actor UUID, p_charge UUID, p_amount NUMERIC, p_method TEXT, p_paid_on DATE, p_reference TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c repair_partner_charges%ROWTYPE;
  v_amount NUMERIC := round(p_amount, 2);
  v_id UUID;
BEGIN
  IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'repair_partner_amount_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_method NOT IN ('cash', 'check', 'transfer', 'card', 'other') THEN RAISE EXCEPTION 'repair_partner_method_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_paid_on IS NULL OR p_paid_on > memo_shop_day(p_tenant, now()) THEN RAISE EXCEPTION 'repair_partner_date_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_reference IS NOT NULL AND length(p_reference) > 120 THEN RAISE EXCEPTION 'repair_partner_text_too_long' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO c FROM repair_partner_charges WHERE id = p_charge AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'repair_partner_charge_not_found' USING ERRCODE = 'P0001'; END IF;
  IF v_amount > c.amount - c.paid_total THEN RAISE EXCEPTION 'repair_partner_over_balance' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.repair_partner_write', 'on', true);
  INSERT INTO repair_partner_charge_payments (tenant_id, charge_id, amount, method, paid_on, reference, created_by)
  VALUES (p_tenant, c.id, v_amount, p_method, p_paid_on, NULLIF(btrim(coalesce(p_reference, '')), ''), p_actor)
  RETURNING id INTO v_id;
  UPDATE repair_partner_charges SET paid_total = paid_total + v_amount WHERE id = c.id;
  PERFORM set_config('app.repair_partner_write', 'off', true);
  RETURN jsonb_build_object('id', v_id, 'charge', c.charge_number, 'paid_total', c.paid_total + v_amount);
END $$;

CREATE OR REPLACE FUNCTION public.repair_partner_charge_payment_void(
  p_tenant UUID, p_actor UUID, p_payment UUID, p_reason TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  pay repair_partner_charge_payments%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(coalesce(p_reason, '')), '');
  v_id UUID;
BEGIN
  IF v_reason IS NULL OR length(v_reason) > 500 THEN RAISE EXCEPTION 'repair_partner_reason_required' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO pay FROM repair_partner_charge_payments WHERE id = p_payment AND tenant_id = p_tenant;
  IF NOT FOUND OR pay.voids_payment_id IS NOT NULL THEN RAISE EXCEPTION 'repair_partner_payment_not_found' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM repair_partner_charge_payments WHERE voids_payment_id = pay.id) THEN
    RAISE EXCEPTION 'repair_partner_payment_voided' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM repair_partner_charges WHERE id = pay.charge_id FOR UPDATE;
  PERFORM set_config('app.repair_partner_write', 'on', true);
  INSERT INTO repair_partner_charge_payments (tenant_id, charge_id, amount, method, paid_on, voids_payment_id, void_reason, created_by)
  VALUES (p_tenant, pay.charge_id, -pay.amount, pay.method, memo_shop_day(p_tenant, now()), pay.id, v_reason, p_actor)
  RETURNING id INTO v_id;
  UPDATE repair_partner_charges SET paid_total = paid_total - pay.amount WHERE id = pay.charge_id;
  PERFORM set_config('app.repair_partner_write', 'off', true);
  RETURN jsonb_build_object('id', v_id, 'amount', pay.amount);
END $$;

-- ── Grants ────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.repair_partner_rows_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partner_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partnership_create(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partnership_end(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partnership_pause(UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partner_open_job(repair_sendouts, repair_tickets, vendors, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partner_ship_back(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partner_charge_pay(UUID, UUID, UUID, NUMERIC, TEXT, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_partner_charge_payment_void(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_create(UUID, UUID, UUID, UUID, JSONB, TEXT, DATE, NUMERIC, NUMERIC, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_update(UUID, UUID, UUID, NUMERIC, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_receive(UUID, UUID, UUID, TEXT, JSONB, NUMERIC, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_close(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_partnership_create(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_partnership_end(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_partnership_pause(UUID, UUID, UUID, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_partner_ship_back(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_partner_charge_pay(UUID, UUID, UUID, NUMERIC, TEXT, DATE, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_partner_charge_payment_void(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_create(UUID, UUID, UUID, UUID, JSONB, TEXT, DATE, NUMERIC, NUMERIC, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_update(UUID, UUID, UUID, NUMERIC, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_receive(UUID, UUID, UUID, TEXT, JSONB, NUMERIC, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_sendout_close(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
-- repair_partner_link_guard / repair_tickets_partner_guard / repair_partner_status_of
-- keep EXECUTE: they run under every writer of vendors / customers / repair_tickets,
-- a staff sign-in included (they read only the row being written and a flag).

NOTIFY pgrst, 'reload schema';
