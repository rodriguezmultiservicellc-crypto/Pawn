-- ───────────────────────────────────────────────────────────────────────────
-- 0158 — A firearm ticket is redeemed only after the 4473 + NICS
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0157.
--
-- Eddy, 2026-12-01: "when picking a firearm this needs to be filled out
-- first before allowing redeem". 0153 let the ticket be redeemed and asked
-- for the Form 4473 + NICS afterwards (ffl_release_redeemed). Now:
--
--   ffl_redemption_checks  the pledgor's Form 4473 + NICS transaction
--                          number, recorded on the OPEN ticket
--                          (ffl_record_redemption_check, service role).
--   Trigger on loans → 'redeemed': if the ticket still has firearms on the
--   gun log (in pawn, not disposed, not void) it needs an unused check;
--   the lines are disposed to the pledgor (kind 'redemption') with those
--   numbers in the same transaction, and the check is marked used.
--   Without one: ffl_4473_required.
--   ffl_release_redeemed stays for tickets redeemed before this patch.
--
-- RLS: new table RLS ENABLED with NO policy. No existing policy touched.
-- Rollback: DROP TRIGGER trg_loans_ffl_redemption ON loans;
--   DROP FUNCTION loans_ffl_redemption(), ffl_record_redemption_check(...);
--   DROP TABLE ffl_redemption_checks;
-- ───────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS ffl_redemption_checks (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  loan_id                 UUID NOT NULL REFERENCES loans(id),
  form_4473_number        TEXT NOT NULL CHECK (length(btrim(form_4473_number)) BETWEEN 1 AND 40),
  nics_transaction_number TEXT NOT NULL CHECK (length(btrim(nics_transaction_number)) BETWEEN 1 AND 40),
  checked_by              UUID REFERENCES auth.users(id),
  checked_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at                 TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ffl_redemption_checks_open
  ON ffl_redemption_checks (loan_id) WHERE used_at IS NULL;
ALTER TABLE ffl_redemption_checks ENABLE ROW LEVEL SECURITY;

-- Record the pledgor's 4473 + NICS on an open ticket that has a firearm.
CREATE OR REPLACE FUNCTION ffl_record_redemption_check(
  p_tenant_id UUID, p_user_id UUID, p_loan_id UUID, p_form_4473 TEXT, p_nics TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM loans WHERE id = p_loan_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
                   AND status IN ('active', 'extended', 'partial_paid')) THEN
    RAISE EXCEPTION 'loan_not_open' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ffl_book WHERE tenant_id = p_tenant_id AND acq_loan_id = p_loan_id
                   AND disposed_on IS NULL AND voided_at IS NULL AND inventory_item_id IS NULL) THEN
    RAISE EXCEPTION 'ffl_nothing_to_release' USING ERRCODE = 'P0001';
  END IF;
  IF length(btrim(COALESCE(p_form_4473, ''))) NOT BETWEEN 1 AND 40
     OR length(btrim(COALESCE(p_nics, ''))) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'ffl_4473_required' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO ffl_redemption_checks (tenant_id, loan_id, form_4473_number, nics_transaction_number, checked_by)
  VALUES (p_tenant_id, p_loan_id, btrim(p_form_4473), btrim(p_nics), p_user_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Redeeming a ticket with a firearm on the book: the check, then the disposition.
CREATE OR REPLACE FUNCTION loans_ffl_redemption()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_check ffl_redemption_checks%ROWTYPE;
BEGIN
  IF NEW.status <> 'redeemed' OR OLD.status = 'redeemed' THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ffl_book WHERE acq_loan_id = NEW.id AND disposed_on IS NULL
                   AND voided_at IS NULL AND inventory_item_id IS NULL) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_check FROM ffl_redemption_checks
   WHERE loan_id = NEW.id AND used_at IS NULL
   ORDER BY checked_at DESC LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ffl_4473_required' USING ERRCODE = 'P0001';
  END IF;
  UPDATE ffl_redemption_checks SET used_at = NOW() WHERE id = v_check.id;
  UPDATE ffl_book SET
    disposed_on = ffl_shop_today(NEW.tenant_id), disp_kind = 'redemption',
    disp_name = ffl_customer_name(NEW.customer_id), disp_address = ffl_customer_address(NEW.customer_id),
    form_4473_number = v_check.form_4473_number, nics_transaction_number = v_check.nics_transaction_number,
    disp_loan_id = NEW.id, disp_customer_id = NEW.customer_id,
    disposed_by = COALESCE(auth.uid(), v_check.checked_by)
   WHERE acq_loan_id = NEW.id AND disposed_on IS NULL AND voided_at IS NULL AND inventory_item_id IS NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loans_ffl_redemption ON loans;
CREATE TRIGGER trg_loans_ffl_redemption AFTER UPDATE OF status ON loans
FOR EACH ROW EXECUTE FUNCTION loans_ffl_redemption();

REVOKE ALL ON FUNCTION ffl_record_redemption_check(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ffl_record_redemption_check(UUID, UUID, UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
