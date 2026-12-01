-- ───────────────────────────────────────────────────────────────────────────
-- 0153 — FFL: the firearms acquisition & disposition book (gun log),
--        transfer in / transfer out between licensees
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0152.
--
-- Eddy, 2026-11-30: sidebar group "FFL" — Gun log, Transfer in, Transfer
-- out. The shop has no FFL yet (built ahead of the license). Entries are
-- AUTOMATIC from the counter, never deleted, corrected with a reason.
-- Transfer out = to another FFL. Per-shop switch = tenants.has_firearms
-- (0037, already hides the Firearms tile on New pawn).
--
-- Model (27 CFR 478.125(e); electronic book per ATF Rul. 2016-1 — to be
-- confirmed with ATF / counsel before the shop is licensed):
--   ffl_book — ONE LINE PER FIREARM: description (manufacturer, importer,
--   model, serial, type, caliber or gauge), acquisition (date, from whom:
--   name + address or FFL number) and disposition (date, to whom: name +
--   address + Form 4473 number, or FFL number).
--
-- Who writes it (never app code; RLS on with NO policy, like 0136/0140):
--   * pawn of a firearm          trigger on loan_collateral_items INSERT
--                                (pawn_category_slug = 'firearms')
--   * buy of a firearm           trigger on inventory_items INSERT
--                                (is_firearm, source 'bought',
--                                acquired_from_customer_id)
--   * forfeit                    NO new line: the inventory row links to the
--                                pawn's line (source_collateral_item_id)
--   * redemption                 NOT on payoff (a payoff may arrive by card
--                                online): ffl_release_redeemed() records the
--                                4473 + NICS when the gun is handed over
--   * retail sale                trigger when a firearm becomes 'sold':
--                                needs a customer and a 4473 + NICS recorded
--                                first (ffl_record_sale_check)
--   * transfer in / out          ffl_transfer_in() / ffl_transfer_out()
--   * pawn ticket voided         line marked void with a correction row
-- A firearm on the book cannot be scrapped, sent to repair stock, moved by
-- an ordinary shop transfer, or sold / held online (live sale or website).
--
-- Corrections: ffl_book_correct() only — old value, new value, reason, who,
-- when in ffl_book_corrections (append-only). A guard trigger refuses any
-- other change; DELETE is always refused.
--
-- RLS: the new tables have RLS ENABLED and NO policy (service role after
-- the role check in the app). No existing policy is touched.
--
-- Rollback (only while the book is empty):
--   DROP the triggers/functions below, DROP TABLE ffl_sale_checks,
--   ffl_book_corrections, ffl_book, ffl_transfers; ALTER TABLE ... DROP
--   the added columns; re-create public_catalog_items from patches/0080.
-- ───────────────────────────────────────────────────────────────────────────

-- ── 1. Columns ────────────────────────────────────────────────────────────
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS ffl_number       TEXT CHECK (ffl_number IS NULL OR length(btrim(ffl_number)) BETWEEN 5 AND 40),
  ADD COLUMN IF NOT EXISTS ffl_license_type TEXT CHECK (ffl_license_type IS NULL OR ffl_license_type IN ('01', '02', '03', '06', '07', '08', '09', '10', '11')),
  ADD COLUMN IF NOT EXISTS ffl_expires_on   DATE;

ALTER TABLE loan_collateral_items
  ADD COLUMN IF NOT EXISTS firearm_importer TEXT;

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS is_firearm         BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS firearm_type       TEXT CHECK (firearm_type IS NULL OR firearm_type IN ('handgun', 'rifle', 'shotgun', 'frame_receiver', 'other')),
  ADD COLUMN IF NOT EXISTS firearm_caliber    TEXT,
  ADD COLUMN IF NOT EXISTS firearm_importer   TEXT,
  ADD COLUMN IF NOT EXISTS acquired_from_customer_id UUID REFERENCES customers(id),
  ADD COLUMN IF NOT EXISTS source_collateral_item_id UUID REFERENCES loan_collateral_items(id);

COMMENT ON COLUMN inventory_items.is_firearm IS
  'A firearm: it has a line in ffl_book (patches/0153). brand / model / serial_number are its manufacturer / model / serial.';
COMMENT ON COLUMN inventory_items.acquired_from_customer_id IS
  'Who sold it to the shop (a buy). Required for a firearm buy: it is the book''s "acquired from".';
COMMENT ON COLUMN inventory_items.source_collateral_item_id IS
  'The pawn collateral item a forfeited piece came from. Links a forfeited firearm to its book line.';

-- loan_collateral_items.firearm_type allows handgun|rifle|shotgun|other (0041);
-- the book also knows a bare frame / receiver.
ALTER TABLE loan_collateral_items DROP CONSTRAINT IF EXISTS loan_collateral_items_firearm_type_chk;
ALTER TABLE loan_collateral_items ADD CONSTRAINT loan_collateral_items_firearm_type_chk
  CHECK (firearm_type IS NULL OR firearm_type IN ('handgun', 'rifle', 'shotgun', 'frame_receiver', 'other'));

-- ── 2. Tables ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ffl_transfers (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  direction           TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  transfer_number     TEXT NOT NULL,
  transfer_date       DATE NOT NULL,
  other_ffl_number    TEXT NOT NULL CHECK (length(btrim(other_ffl_number)) BETWEEN 5 AND 40),
  other_name          TEXT NOT NULL CHECK (length(btrim(other_name)) BETWEEN 1 AND 200),
  other_address       TEXT NOT NULL CHECK (length(btrim(other_address)) BETWEEN 1 AND 400),
  license_copy_path   TEXT,
  carrier             TEXT,
  tracking_number     TEXT,
  notes               TEXT,
  created_by          UUID REFERENCES auth.users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, transfer_number)
);

CREATE TABLE IF NOT EXISTS ffl_book (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  line_number         INTEGER NOT NULL,
  -- Description
  manufacturer        TEXT,
  importer            TEXT,
  model               TEXT,
  serial_number       TEXT,
  firearm_type        TEXT CHECK (firearm_type IS NULL OR firearm_type IN ('handgun', 'rifle', 'shotgun', 'frame_receiver', 'other')),
  caliber             TEXT,
  -- Acquisition
  acquired_on         DATE NOT NULL,
  acq_kind            TEXT NOT NULL CHECK (acq_kind IN ('pawn', 'purchase', 'transfer_in')),
  acq_name            TEXT NOT NULL,
  acq_address         TEXT,
  acq_ffl_number      TEXT,
  acq_loan_id         UUID REFERENCES loans(id),
  acq_collateral_item_id UUID UNIQUE REFERENCES loan_collateral_items(id),
  acq_transfer_id     UUID REFERENCES ffl_transfers(id),
  acq_customer_id     UUID REFERENCES customers(id),
  -- The piece in stock (bought, forfeited, transferred in); NULL while pawned.
  inventory_item_id   UUID UNIQUE REFERENCES inventory_items(id),
  -- Disposition
  disposed_on         DATE,
  disp_kind           TEXT CHECK (disp_kind IS NULL OR disp_kind IN ('redemption', 'sale', 'transfer_out')),
  disp_name           TEXT,
  disp_address        TEXT,
  disp_ffl_number     TEXT,
  form_4473_number    TEXT,
  nics_transaction_number TEXT,
  disp_loan_id        UUID REFERENCES loans(id),
  disp_sale_id        UUID REFERENCES sales(id),
  disp_transfer_id    UUID REFERENCES ffl_transfers(id),
  disp_customer_id    UUID REFERENCES customers(id),
  disposed_by         UUID REFERENCES auth.users(id),
  -- Entered in error (e.g. the pawn ticket was voided): kept, marked void.
  voided_at           TIMESTAMPTZ,
  void_reason         TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by          UUID REFERENCES auth.users(id),
  UNIQUE (tenant_id, line_number),
  CHECK (acq_kind <> 'transfer_in' OR acq_ffl_number IS NOT NULL),
  CHECK (disposed_on IS NULL OR (disp_kind IS NOT NULL AND disp_name IS NOT NULL)),
  CHECK (disp_kind IS DISTINCT FROM 'transfer_out' OR disp_ffl_number IS NOT NULL),
  CHECK (disp_kind IS NULL OR disp_kind = 'transfer_out' OR form_4473_number IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_ffl_book_open   ON ffl_book (tenant_id, line_number) WHERE disposed_on IS NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ffl_book_serial ON ffl_book (tenant_id, lower(serial_number));
CREATE INDEX IF NOT EXISTS idx_ffl_book_loan   ON ffl_book (acq_loan_id) WHERE acq_loan_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ffl_book_corrections (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  book_id     UUID NOT NULL REFERENCES ffl_book(id),
  field       TEXT NOT NULL,
  old_value   TEXT,
  new_value   TEXT,
  reason      TEXT NOT NULL CHECK (length(btrim(reason)) >= 3),
  user_id     UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ffl_book_corrections_book ON ffl_book_corrections (book_id, created_at);

-- A 4473 + NICS done BEFORE ringing up a firearm (the sale trigger uses it).
CREATE TABLE IF NOT EXISTS ffl_sale_checks (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id),
  customer_id         UUID NOT NULL REFERENCES customers(id),
  form_4473_number    TEXT NOT NULL CHECK (length(btrim(form_4473_number)) BETWEEN 1 AND 40),
  nics_transaction_number TEXT NOT NULL CHECK (length(btrim(nics_transaction_number)) BETWEEN 1 AND 40),
  checked_by          UUID REFERENCES auth.users(id),
  checked_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at             TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ffl_sale_checks_open ON ffl_sale_checks (inventory_item_id) WHERE used_at IS NULL;

ALTER TABLE ffl_transfers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE ffl_book             ENABLE ROW LEVEL SECURITY;
ALTER TABLE ffl_book_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE ffl_sale_checks      ENABLE ROW LEVEL SECURITY;

-- ── 3. Helpers ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ffl_shop_today(p_tenant_id UUID)
RETURNS DATE
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT (NOW() AT TIME ZONE COALESCE((SELECT timezone FROM tenants WHERE id = p_tenant_id), 'America/New_York'))::date;
$$;

CREATE OR REPLACE FUNCTION ffl_customer_name(p_customer_id UUID)
RETURNS TEXT
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT btrim(concat_ws(' ', c.first_name, NULLIF(btrim(COALESCE(c.middle_name, '')), ''), c.last_name))
    FROM customers c WHERE c.id = p_customer_id;
$$;

CREATE OR REPLACE FUNCTION ffl_customer_address(p_customer_id UUID)
RETURNS TEXT
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(btrim(concat_ws(', ',
           NULLIF(btrim(concat_ws(' ', c.address1, c.address2)), ''),
           NULLIF(btrim(COALESCE(c.city, '')), ''),
           NULLIF(btrim(concat_ws(' ', c.state, c.zip)), ''))), '')
    FROM customers c WHERE c.id = p_customer_id;
$$;

-- ── 4. The book guard: append + set-once disposition; corrections only via
--      ffl_book_correct (flag app.ffl_book_correct) ──────────────────────
CREATE OR REPLACE FUNCTION ffl_book_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ffl_book_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.ffl_book_correct', true) = 'on' THEN
    RETURN NEW;
  END IF;
  -- Description and acquisition never change outside a correction.
  IF (NEW.tenant_id, NEW.line_number, NEW.manufacturer, NEW.importer, NEW.model, NEW.serial_number,
      NEW.firearm_type, NEW.caliber, NEW.acquired_on, NEW.acq_kind, NEW.acq_name, NEW.acq_address,
      NEW.acq_ffl_number, NEW.acq_loan_id, NEW.acq_collateral_item_id, NEW.acq_transfer_id,
      NEW.acq_customer_id, NEW.created_at, NEW.created_by, NEW.voided_at, NEW.void_reason)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.line_number, OLD.manufacturer, OLD.importer, OLD.model, OLD.serial_number,
      OLD.firearm_type, OLD.caliber, OLD.acquired_on, OLD.acq_kind, OLD.acq_name, OLD.acq_address,
      OLD.acq_ffl_number, OLD.acq_loan_id, OLD.acq_collateral_item_id, OLD.acq_transfer_id,
      OLD.acq_customer_id, OLD.created_at, OLD.created_by, OLD.voided_at, OLD.void_reason) THEN
    RAISE EXCEPTION 'ffl_book_use_correction' USING ERRCODE = 'P0001';
  END IF;
  -- The stock link is set once.
  IF OLD.inventory_item_id IS NOT NULL AND NEW.inventory_item_id IS DISTINCT FROM OLD.inventory_item_id THEN
    RAISE EXCEPTION 'ffl_book_use_correction' USING ERRCODE = 'P0001';
  END IF;
  -- The disposition is written once.
  IF OLD.disposed_on IS NOT NULL AND
     (NEW.disposed_on, NEW.disp_kind, NEW.disp_name, NEW.disp_address, NEW.disp_ffl_number,
      NEW.form_4473_number, NEW.nics_transaction_number, NEW.disp_loan_id, NEW.disp_sale_id,
      NEW.disp_transfer_id, NEW.disp_customer_id, NEW.disposed_by)
     IS DISTINCT FROM
     (OLD.disposed_on, OLD.disp_kind, OLD.disp_name, OLD.disp_address, OLD.disp_ffl_number,
      OLD.form_4473_number, OLD.nics_transaction_number, OLD.disp_loan_id, OLD.disp_sale_id,
      OLD.disp_transfer_id, OLD.disp_customer_id, OLD.disposed_by) THEN
    RAISE EXCEPTION 'ffl_book_use_correction' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.voided_at IS NOT NULL AND NEW.disposed_on IS NOT NULL AND OLD.disposed_on IS NULL THEN
    RAISE EXCEPTION 'ffl_book_line_void' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_guard ON ffl_book;
CREATE TRIGGER trg_ffl_book_guard BEFORE UPDATE OR DELETE ON ffl_book
FOR EACH ROW EXECUTE FUNCTION ffl_book_guard();

CREATE OR REPLACE FUNCTION ffl_corrections_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ffl_book_append_only' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS trg_ffl_corrections_append_only ON ffl_book_corrections;
CREATE TRIGGER trg_ffl_corrections_append_only BEFORE UPDATE OR DELETE ON ffl_book_corrections
FOR EACH ROW EXECUTE FUNCTION ffl_corrections_append_only();

-- ── 5. Acquisition: a firearm pawned ──────────────────────────────────────
CREATE OR REPLACE FUNCTION ffl_book_on_pawn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_loan loans%ROWTYPE;
BEGIN
  IF NEW.pawn_category_slug IS DISTINCT FROM 'firearms' OR NEW.legacy_ref IS NOT NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_loan FROM loans WHERE id = NEW.loan_id;
  IF v_loan.legacy_ref IS NOT NULL THEN
    RETURN NEW;  -- imported tickets were booked by the old system
  END IF;
  INSERT INTO ffl_book (
    tenant_id, line_number, manufacturer, importer, model, serial_number, firearm_type, caliber,
    acquired_on, acq_kind, acq_name, acq_address, acq_loan_id, acq_collateral_item_id, acq_customer_id,
    created_by
  ) VALUES (
    NEW.tenant_id, next_tenant_counter(NEW.tenant_id, 'ffl_book'),
    NULLIF(btrim(COALESCE(NEW.firearm_make, '')), ''), NULLIF(btrim(COALESCE(NEW.firearm_importer, '')), ''),
    NULLIF(btrim(COALESCE(NEW.firearm_model, '')), ''), NULLIF(btrim(COALESCE(NEW.firearm_serial_number, '')), ''),
    NEW.firearm_type, NULLIF(btrim(COALESCE(NEW.firearm_caliber, '')), ''),
    COALESCE(v_loan.issue_date, ffl_shop_today(NEW.tenant_id)), 'pawn',
    ffl_customer_name(v_loan.customer_id), ffl_customer_address(v_loan.customer_id),
    v_loan.id, NEW.id, v_loan.customer_id, auth.uid()
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_on_pawn ON loan_collateral_items;
CREATE TRIGGER trg_ffl_book_on_pawn AFTER INSERT ON loan_collateral_items
FOR EACH ROW EXECUTE FUNCTION ffl_book_on_pawn();

-- ── 6. Inventory rows: buy (acquisition) and forfeit (link) ───────────────
CREATE OR REPLACE FUNCTION ffl_book_on_inventory_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT NEW.is_firearm THEN
    RETURN NEW;
  END IF;

  IF NEW.source = 'pawn_forfeit' THEN
    -- The firearm was booked when it was pawned: point its line at the stock row.
    UPDATE ffl_book SET inventory_item_id = NEW.id
     WHERE tenant_id = NEW.tenant_id AND acq_collateral_item_id = NEW.source_collateral_item_id
       AND inventory_item_id IS NULL AND disposed_on IS NULL AND voided_at IS NULL;
    IF NOT FOUND AND NEW.source_collateral_item_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM ffl_book WHERE acq_collateral_item_id = NEW.source_collateral_item_id) THEN
      RAISE EXCEPTION 'ffl_book_line_closed' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.source = 'bought' THEN
    IF NEW.acquired_from_customer_id IS NULL THEN
      RAISE EXCEPTION 'ffl_seller_required' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO ffl_book (
      tenant_id, line_number, manufacturer, importer, model, serial_number, firearm_type, caliber,
      acquired_on, acq_kind, acq_name, acq_address, acq_customer_id, inventory_item_id, created_by
    ) VALUES (
      NEW.tenant_id, next_tenant_counter(NEW.tenant_id, 'ffl_book'),
      NULLIF(btrim(COALESCE(NEW.brand, '')), ''), NULLIF(btrim(COALESCE(NEW.firearm_importer, '')), ''),
      NULLIF(btrim(COALESCE(NEW.model, '')), ''), NULLIF(btrim(COALESCE(NEW.serial_number, '')), ''),
      NEW.firearm_type, NULLIF(btrim(COALESCE(NEW.firearm_caliber, '')), ''),
      ffl_shop_today(NEW.tenant_id), 'purchase',
      ffl_customer_name(NEW.acquired_from_customer_id), ffl_customer_address(NEW.acquired_from_customer_id),
      NEW.acquired_from_customer_id, NEW.id, auth.uid()
    );
    RETURN NEW;
  END IF;

  -- Any other way in (transfer in writes its own line inside ffl_transfer_in).
  IF current_setting('app.ffl_transfer', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'ffl_use_transfer_in' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_on_inventory_insert ON inventory_items;
CREATE TRIGGER trg_ffl_book_on_inventory_insert AFTER INSERT ON inventory_items
FOR EACH ROW EXECUTE FUNCTION ffl_book_on_inventory_insert();

-- ── 7. Inventory status of a firearm: sale = disposition; nothing else
--      may take it off the book; never online ──────────────────────────────
CREATE OR REPLACE FUNCTION ffl_book_on_inventory_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_line  ffl_book%ROWTYPE;
  v_sale  UUID;
  v_cust  UUID;
  v_check ffl_sale_checks%ROWTYPE;
BEGIN
  IF NOT NEW.is_firearm AND NOT OLD.is_firearm THEN
    RETURN NEW;
  END IF;
  IF OLD.is_firearm AND NOT NEW.is_firearm THEN
    RAISE EXCEPTION 'ffl_book_use_correction' USING ERRCODE = 'P0001';
  END IF;

  -- Never on the website or a live sale: it cannot be shipped to a buyer.
  IF NEW.reserved_order_id IS NOT NULL AND OLD.reserved_order_id IS NULL THEN
    RAISE EXCEPTION 'firearm_not_online' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_line FROM ffl_book
   WHERE inventory_item_id = NEW.id AND disposed_on IS NULL AND voided_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;  -- already disposed (e.g. a return back to stock is a new acquisition — not modelled)
  END IF;

  IF NEW.status = 'sold' THEN
    -- The sale that sold it: the newest open line pointing at this piece.
    SELECT si.sale_id, s.customer_id INTO v_sale, v_cust
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE si.inventory_item_id = NEW.id AND s.tenant_id = NEW.tenant_id
     ORDER BY s.created_at DESC LIMIT 1;
    IF v_cust IS NULL THEN
      RAISE EXCEPTION 'ffl_customer_required' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO v_check FROM ffl_sale_checks
     WHERE inventory_item_id = NEW.id AND customer_id = v_cust AND used_at IS NULL
     ORDER BY checked_at DESC LIMIT 1
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ffl_4473_required' USING ERRCODE = 'P0001';
    END IF;
    UPDATE ffl_sale_checks SET used_at = NOW() WHERE id = v_check.id;
    UPDATE ffl_book SET
      disposed_on = ffl_shop_today(NEW.tenant_id), disp_kind = 'sale',
      disp_name = ffl_customer_name(v_cust), disp_address = ffl_customer_address(v_cust),
      form_4473_number = v_check.form_4473_number, nics_transaction_number = v_check.nics_transaction_number,
      disp_sale_id = v_sale, disp_customer_id = v_cust, disposed_by = COALESCE(auth.uid(), v_check.checked_by)
     WHERE id = v_line.id;
    RETURN NEW;
  END IF;

  IF NEW.status = 'transferred' AND current_setting('app.ffl_transfer', true) = 'on' THEN
    RETURN NEW;  -- ffl_transfer_out writes the disposition itself
  END IF;

  -- held (layaway / buy hold) and back to available are stock moves, not dispositions.
  IF NEW.status IN ('available', 'held') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'ffl_firearm_status' USING ERRCODE = 'P0001',
    DETAIL = format('%s → %s needs an FFL transfer or a sale with a 4473', OLD.status, NEW.status);
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_on_inventory_update ON inventory_items;
CREATE TRIGGER trg_ffl_book_on_inventory_update AFTER UPDATE OF status, reserved_order_id, is_firearm ON inventory_items
FOR EACH ROW EXECUTE FUNCTION ffl_book_on_inventory_update();

-- ── 8. Pawn ticket voided: its firearm lines are marked void ──────────────
CREATE OR REPLACE FUNCTION ffl_book_on_loan_void()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r RECORD;
BEGIN
  IF NEW.status <> 'voided' OR OLD.status = 'voided' THEN
    RETURN NEW;
  END IF;
  PERFORM set_config('app.ffl_book_correct', 'on', true);
  FOR r IN SELECT id FROM ffl_book WHERE acq_loan_id = NEW.id AND disposed_on IS NULL AND voided_at IS NULL LOOP
    UPDATE ffl_book SET voided_at = NOW(), void_reason = 'Pawn ticket voided' WHERE id = r.id;
    INSERT INTO ffl_book_corrections (tenant_id, book_id, field, old_value, new_value, reason, user_id)
    VALUES (NEW.tenant_id, r.id, 'voided', NULL, 'entered in error', 'Pawn ticket voided', auth.uid());
  END LOOP;
  PERFORM set_config('app.ffl_book_correct', 'off', true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ffl_book_on_loan_void ON loans;
CREATE TRIGGER trg_ffl_book_on_loan_void AFTER UPDATE OF status ON loans
FOR EACH ROW EXECUTE FUNCTION ffl_book_on_loan_void();

-- ── 9. Staff functions (service_role; the app checks the role first) ──────

-- The redeemed customer takes the gun: 4473 + NICS, disposition to them.
CREATE OR REPLACE FUNCTION ffl_release_redeemed(
  p_tenant_id UUID, p_user_id UUID, p_loan_id UUID, p_form_4473 TEXT, p_nics TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_loan loans%ROWTYPE;
  n INTEGER;
BEGIN
  SELECT * INTO v_loan FROM loans WHERE id = p_loan_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR v_loan.status <> 'redeemed' THEN
    RAISE EXCEPTION 'ffl_loan_not_redeemed' USING ERRCODE = 'P0001';
  END IF;
  IF length(btrim(COALESCE(p_form_4473, ''))) NOT BETWEEN 1 AND 40
     OR length(btrim(COALESCE(p_nics, ''))) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'ffl_4473_required' USING ERRCODE = 'P0001';
  END IF;
  UPDATE ffl_book SET
    disposed_on = ffl_shop_today(p_tenant_id), disp_kind = 'redemption',
    disp_name = ffl_customer_name(v_loan.customer_id), disp_address = ffl_customer_address(v_loan.customer_id),
    form_4473_number = btrim(p_form_4473), nics_transaction_number = btrim(p_nics),
    disp_loan_id = v_loan.id, disp_customer_id = v_loan.customer_id, disposed_by = p_user_id
   WHERE tenant_id = p_tenant_id AND acq_loan_id = v_loan.id
     AND disposed_on IS NULL AND voided_at IS NULL AND inventory_item_id IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RAISE EXCEPTION 'ffl_nothing_to_release' USING ERRCODE = 'P0001';
  END IF;
  RETURN n;
END;
$$;

-- Before ringing up a firearm: the buyer's 4473 + NICS.
CREATE OR REPLACE FUNCTION ffl_record_sale_check(
  p_tenant_id UUID, p_user_id UUID, p_item_id UUID, p_customer_id UUID, p_form_4473 TEXT, p_nics TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inventory_items WHERE id = p_item_id AND tenant_id = p_tenant_id
                   AND is_firearm AND status IN ('available', 'held') AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'ffl_item_not_for_sale' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND tenant_id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'ffl_customer_required' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO ffl_sale_checks (tenant_id, inventory_item_id, customer_id, form_4473_number, nics_transaction_number, checked_by)
  VALUES (p_tenant_id, p_item_id, p_customer_id, btrim(p_form_4473), btrim(p_nics), p_user_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Receive firearms from another licensee. p_items: [{manufacturer, importer,
-- model, serial_number, firearm_type, caliber, description, cost}]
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
      NOW(), NULLIF(it->>'cost', '')::numeric, NULLIF(it->>'cost', '')::numeric, p_user_id, p_user_id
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

-- Ship firearms in stock to another licensee.
CREATE OR REPLACE FUNCTION ffl_transfer_out(
  p_tenant_id UUID, p_user_id UUID, p_date DATE, p_ffl TEXT, p_name TEXT, p_address TEXT,
  p_license_path TEXT, p_carrier TEXT, p_tracking TEXT, p_notes TEXT, p_item_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t   ffl_transfers%ROWTYPE;
  v_ids UUID[];
  v_n   INTEGER;
BEGIN
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_ids FROM unnest(p_item_ids) x WHERE x IS NOT NULL;
  v_n := COALESCE(array_length(v_ids, 1), 0);
  IF v_n NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'ffl_items_required' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM inventory_items WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
  IF (SELECT COUNT(*) FROM inventory_items i
       JOIN ffl_book b ON b.inventory_item_id = i.id AND b.disposed_on IS NULL AND b.voided_at IS NULL
      WHERE i.id = ANY (v_ids) AND i.tenant_id = p_tenant_id AND i.is_firearm
        AND i.status = 'available' AND i.reserved_order_id IS NULL AND i.deleted_at IS NULL) <> v_n THEN
    RAISE EXCEPTION 'ffl_item_not_for_sale' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO ffl_transfers (tenant_id, direction, transfer_number, transfer_date, other_ffl_number, other_name,
                             other_address, license_copy_path, carrier, tracking_number, notes, created_by)
  VALUES (p_tenant_id, 'out', 'TO-' || lpad(next_tenant_counter(p_tenant_id, 'ffl_transfer_out')::text, 6, '0'),
          COALESCE(p_date, ffl_shop_today(p_tenant_id)), btrim(p_ffl), btrim(p_name), btrim(p_address),
          p_license_path, NULLIF(btrim(COALESCE(p_carrier, '')), ''), NULLIF(btrim(COALESCE(p_tracking, '')), ''),
          NULLIF(btrim(COALESCE(p_notes, '')), ''), p_user_id)
  RETURNING * INTO v_t;

  UPDATE ffl_book SET
    disposed_on = v_t.transfer_date, disp_kind = 'transfer_out', disp_name = v_t.other_name,
    disp_address = v_t.other_address, disp_ffl_number = v_t.other_ffl_number,
    disp_transfer_id = v_t.id, disposed_by = p_user_id
   WHERE inventory_item_id = ANY (v_ids) AND disposed_on IS NULL AND voided_at IS NULL;

  PERFORM set_config('app.ffl_transfer', 'on', true);
  UPDATE inventory_items SET status = 'transferred', updated_by = p_user_id WHERE id = ANY (v_ids);
  PERFORM set_config('app.ffl_transfer', 'off', true);
  RETURN v_t.id;
END;
$$;

-- A correction: old value, new value, reason. Owner / manager (app check).
CREATE OR REPLACE FUNCTION ffl_book_correct(
  p_tenant_id UUID, p_user_id UUID, p_book_id UUID, p_field TEXT, p_value TEXT, p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old TEXT;
  v_new TEXT := NULLIF(btrim(COALESCE(p_value, '')), '');
BEGIN
  IF p_field NOT IN ('manufacturer', 'importer', 'model', 'serial_number', 'firearm_type', 'caliber',
                     'acq_name', 'acq_address', 'acq_ffl_number', 'disp_name', 'disp_address',
                     'disp_ffl_number', 'form_4473_number', 'nics_transaction_number') THEN
    RAISE EXCEPTION 'ffl_bad_field' USING ERRCODE = 'P0001';
  END IF;
  IF length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'ffl_reason_required' USING ERRCODE = 'P0001';
  END IF;
  EXECUTE format('SELECT %I::text FROM ffl_book WHERE id = $1 AND tenant_id = $2', p_field)
    INTO v_old USING p_book_id, p_tenant_id;
  IF NOT EXISTS (SELECT 1 FROM ffl_book WHERE id = p_book_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'ffl_line_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_old IS NOT DISTINCT FROM v_new THEN
    RETURN;
  END IF;
  PERFORM set_config('app.ffl_book_correct', 'on', true);
  EXECUTE format('UPDATE ffl_book SET %I = $1 WHERE id = $2', p_field) USING v_new, p_book_id;
  PERFORM set_config('app.ffl_book_correct', 'off', true);
  INSERT INTO ffl_book_corrections (tenant_id, book_id, field, old_value, new_value, reason, user_id)
  VALUES (p_tenant_id, p_book_id, p_field, v_old, v_new, btrim(p_reason), p_user_id);
END;
$$;

-- ── 10. The website never lists a firearm ─────────────────────────────────
-- Same columns as patches/0080; only "AND i.is_firearm = FALSE" added.
CREATE OR REPLACE VIEW public_catalog_items
WITH (security_invoker = false) AS
SELECT
  i.id, i.tenant_id, i.sku, i.description, i.category, i.brand, i.model,
  i.serial_number, i.metal, i.karat, i.weight_grams, i.weight_dwt,
  i.list_price, i.created_at, i.condition, i.updated_at
FROM inventory_items i
JOIN tenants t ON t.id = i.tenant_id
WHERE t.public_landing_enabled = TRUE
  AND t.public_catalog_enabled = TRUE
  AND t.has_retail = TRUE
  AND t.is_active = TRUE
  AND i.status = 'available'
  AND i.reserved_order_id IS NULL
  AND i.is_hidden_from_catalog = FALSE
  AND i.is_firearm = FALSE
  AND i.list_price IS NOT NULL
  AND i.deleted_at IS NULL;

-- ── Grants ────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION ffl_release_redeemed(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ffl_record_sale_check(UUID, UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ffl_transfer_in(UUID, UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ffl_transfer_out(UUID, UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ffl_book_correct(UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ffl_release_redeemed(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION ffl_record_sale_check(UUID, UUID, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION ffl_transfer_in(UUID, UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION ffl_transfer_out(UUID, UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]) TO service_role;
GRANT EXECUTE ON FUNCTION ffl_book_correct(UUID, UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
