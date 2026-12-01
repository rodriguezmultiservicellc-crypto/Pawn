-- ───────────────────────────────────────────────────────────────────────────
-- 0157 — Police hold on a pawn ticket
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0156.
--
-- Eddy, 2026-12-01: "add to pawns a police hold — the item can't be pulled
-- or redeemed if the item is in police hold; we need the officer badge of
-- the officer doing the hold and jurisdiction".
--
--   loan_police_holds  one row per hold: agency / jurisdiction + badge
--                      (required), officer name, case number, notes,
--                      optionally the one item it names; who placed it and
--                      when; released_* set ONCE (who, when, why).
--   While a ticket has an active hold, a DB trigger refuses status
--   'redeemed' (payoff, Redeem, online payoff) and 'forfeited' (pull):
--   loan_police_hold. Interest payments and extensions still go through —
--   the customer can keep the loan current.
--   Holds are never deleted or edited: a mistake is released with a reason.
--
-- RLS: the new table has RLS ENABLED and NO policy — written only by the
-- two functions below (service role, after the app's role check), read with
-- the admin client. No existing policy touched.
--
-- Rollback: DROP TRIGGER trg_loans_police_hold ON loans;
--   DROP FUNCTION loans_police_hold_guard(), police_hold_place(...),
--   police_hold_release(...), loan_police_holds_guard();
--   DROP TABLE loan_police_holds;
-- ───────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS loan_police_holds (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  loan_id             UUID NOT NULL REFERENCES loans(id),
  collateral_item_id  UUID REFERENCES loan_collateral_items(id),
  agency              TEXT NOT NULL CHECK (length(btrim(agency)) BETWEEN 2 AND 160),
  badge_number        TEXT NOT NULL CHECK (length(btrim(badge_number)) BETWEEN 1 AND 40),
  officer_name        TEXT CHECK (officer_name IS NULL OR length(officer_name) <= 120),
  case_number         TEXT CHECK (case_number IS NULL OR length(case_number) <= 80),
  notes               TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  placed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  placed_by           UUID REFERENCES auth.users(id),
  released_at         TIMESTAMPTZ,
  released_by         UUID REFERENCES auth.users(id),
  release_reason      TEXT,
  CHECK (released_at IS NULL OR length(btrim(COALESCE(release_reason, ''))) >= 3)
);

CREATE INDEX IF NOT EXISTS idx_loan_police_holds_active
  ON loan_police_holds (loan_id) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_loan_police_holds_tenant
  ON loan_police_holds (tenant_id, placed_at DESC);

ALTER TABLE loan_police_holds ENABLE ROW LEVEL SECURITY;

-- Placed rows never change, except the release, written once. Never deleted.
CREATE OR REPLACE FUNCTION loan_police_holds_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'police_hold_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.released_at IS NOT NULL
     OR (NEW.tenant_id, NEW.loan_id, NEW.collateral_item_id, NEW.agency, NEW.badge_number, NEW.officer_name,
         NEW.case_number, NEW.notes, NEW.placed_at, NEW.placed_by)
        IS DISTINCT FROM
        (OLD.tenant_id, OLD.loan_id, OLD.collateral_item_id, OLD.agency, OLD.badge_number, OLD.officer_name,
         OLD.case_number, OLD.notes, OLD.placed_at, OLD.placed_by) THEN
    RAISE EXCEPTION 'police_hold_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loan_police_holds_guard ON loan_police_holds;
CREATE TRIGGER trg_loan_police_holds_guard BEFORE UPDATE OR DELETE ON loan_police_holds
FOR EACH ROW EXECUTE FUNCTION loan_police_holds_guard();

-- A held ticket is neither redeemed nor pulled (forfeited).
CREATE OR REPLACE FUNCTION loans_police_hold_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('redeemed', 'forfeited') AND NEW.status IS DISTINCT FROM OLD.status
     AND EXISTS (SELECT 1 FROM loan_police_holds h WHERE h.loan_id = NEW.id AND h.released_at IS NULL) THEN
    RAISE EXCEPTION 'loan_police_hold' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loans_police_hold ON loans;
CREATE TRIGGER trg_loans_police_hold BEFORE UPDATE OF status ON loans
FOR EACH ROW EXECUTE FUNCTION loans_police_hold_guard();

-- Place a hold. Refusals: loan_not_open, item_not_on_ticket.
CREATE OR REPLACE FUNCTION police_hold_place(
  p_tenant_id UUID, p_user_id UUID, p_loan_id UUID, p_item_id UUID,
  p_agency TEXT, p_badge TEXT, p_officer TEXT, p_case TEXT, p_notes TEXT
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
  IF p_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM loan_collateral_items WHERE id = p_item_id AND loan_id = p_loan_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'item_not_on_ticket' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO loan_police_holds (tenant_id, loan_id, collateral_item_id, agency, badge_number, officer_name,
                                 case_number, notes, placed_by)
  VALUES (p_tenant_id, p_loan_id, p_item_id, btrim(p_agency), btrim(p_badge),
          NULLIF(btrim(COALESCE(p_officer, '')), ''), NULLIF(btrim(COALESCE(p_case, '')), ''),
          NULLIF(btrim(COALESCE(p_notes, '')), ''), p_user_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Release a hold, with the reason. Refusal: hold_not_active.
CREATE OR REPLACE FUNCTION police_hold_release(
  p_tenant_id UUID, p_user_id UUID, p_hold_id UUID, p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_loan UUID;
BEGIN
  UPDATE loan_police_holds
     SET released_at = NOW(), released_by = p_user_id, release_reason = btrim(p_reason)
   WHERE id = p_hold_id AND tenant_id = p_tenant_id AND released_at IS NULL
  RETURNING loan_id INTO v_loan;
  IF v_loan IS NULL THEN
    RAISE EXCEPTION 'hold_not_active' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_loan;
END;
$$;

REVOKE ALL ON FUNCTION police_hold_place(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION police_hold_release(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION police_hold_place(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION police_hold_release(UUID, UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
