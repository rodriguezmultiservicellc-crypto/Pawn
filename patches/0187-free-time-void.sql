-- 0187 — Voiding free time, like a payment (Eddy, 2026-12-02: "pawn 15455
-- free time was given and now I need to void it — add a void just like the
-- payments").
--
-- Free time (patches/0101) is ONE 'extension' row: interest_waived > 0 (the
-- interest forgiven) + new_due_date / previous_due_date (the move). It is
-- never edited or deleted. Voiding it writes a REVERSAL, as a payment void
-- does (0104): a second 'extension' row pointing at it (reverses_event_id)
-- with the waived interest NEGATED and the due date moving back
-- (new_due_date = the date before the free time, previous_due_date = the
-- free time's date). For what is owed both rows are ignored
-- (lib/pawn/math.liveEvents): the gift never happened.
--
-- The guard (loan_events_check_reversal) now takes two kinds of reversal:
--   - a payment, exactly as before;
--   - free time: an 'extension' with interest_waived > 0, of the same loan,
--     not imported, not itself a reversal, voided once (unique index), the
--     reversal carrying exactly -interest_waived and no money.
-- A negative interest_waived is allowed ONLY on such a reversal.
--
-- Who may void (owner / chain_admin / manager) is checked by the server
-- action, like giving free time. No RLS policy is touched (rule 1).

ALTER TABLE loan_events DROP CONSTRAINT IF EXISTS loan_events_interest_waived_check;
ALTER TABLE loan_events ADD CONSTRAINT loan_events_interest_waived_check
  CHECK (interest_waived >= 0 OR reverses_event_id IS NOT NULL);

CREATE OR REPLACE FUNCTION loan_events_check_reversal()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  o loan_events%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.reverses_event_id IS DISTINCT FROM OLD.reverses_event_id THEN
      RAISE EXCEPTION 'payment_void_immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.reverses_event_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO o FROM loan_events WHERE id = NEW.reverses_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment_void_not_found' USING ERRCODE = 'check_violation';
  END IF;
  IF o.loan_id <> NEW.loan_id OR o.tenant_id <> NEW.tenant_id THEN
    RAISE EXCEPTION 'payment_void_other_loan' USING ERRCODE = 'check_violation';
  END IF;
  IF o.reverses_event_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment_void_of_a_void' USING ERRCODE = 'check_violation';
  END IF;
  IF o.legacy_ref IS NOT NULL THEN
    RAISE EXCEPTION 'payment_void_imported' USING ERRCODE = 'check_violation';
  END IF;

  -- Free time (0101): an extension that forgave interest.
  IF o.event_type = 'extension' AND o.interest_waived > 0 THEN
    IF NEW.event_type <> 'extension'
       OR NEW.interest_waived <> -o.interest_waived
       OR NEW.principal_paid <> 0 OR NEW.interest_paid <> 0 OR NEW.fees_paid <> 0
       OR COALESCE(NEW.amount, 0) <> 0 THEN
      RAISE EXCEPTION 'free_time_void_not_exact' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF o.event_type <> 'payment' OR NEW.event_type <> 'payment' THEN
    RAISE EXCEPTION 'payment_void_not_a_payment' USING ERRCODE = 'check_violation';
  END IF;
  IF o.stripe_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'payment_void_online' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.principal_paid <> -o.principal_paid
     OR NEW.interest_paid <> -o.interest_paid
     OR NEW.fees_paid <> -o.fees_paid
     OR COALESCE(NEW.amount, 0) <> -COALESCE(o.amount, 0) THEN
    RAISE EXCEPTION 'payment_void_not_exact' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION loan_events_check_reversal() FROM PUBLIC, anon, authenticated;

COMMENT ON COLUMN loan_events.reverses_event_id IS
  'Set on the row that VOIDS a payment (0104) or free time (0187): the event it undoes. The row carries that event''s money (or waived interest) negated. For the payoff both rows are ignored (lib/pawn/math.liveEvents); for reports by date both count, each on its own day.';
