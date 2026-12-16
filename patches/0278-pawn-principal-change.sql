-- patches/0278 — Change a pawn's principal the same day (Eddy, 2026-12-16:
-- "John came for a $100 loan but the collateral is worth $300 … he changes
-- his mind and wants $200 today … we would have to void and redo"). Decided:
-- managers by default, principal only.
--
-- ONLY loan_principal_change(), and only while ALL hold: a Pawn-made ticket
-- (no legacy_ref), status active, written under 24 hours ago, nothing done on
-- it but the issue (no payment, free time, void…), and its police record not
-- yet taken by LeadsOnline (no accepted submission) nor exported in a file.
-- It keeps the ticket number. The shop's minimum loan and the state's rate
-- cap for the NEW amount are checked (rule 18). One transaction:
--   loans.principal (+ principal_at_issue = the amount first handed out),
--   the 'issued' event's amount, the compliance_log intake amount (so
--   LeadsOnline gets the new amount), market data, and an append-only
--   loan_principal_changes row (old, new, why, who) the drawer reads.
-- The ticket must be printed again and signed (the ticket page asks).

BEGIN;

ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS principal_at_issue NUMERIC(18,4);
COMMENT ON COLUMN public.loans.principal_at_issue IS
  'The principal handed out when the ticket was written — set only by loan_principal_change() (NULL = principal never changed). The drawer counts THIS on the day the loan was written and each change on its own day (patches/0278).';

CREATE TABLE IF NOT EXISTS public.loan_principal_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  loan_id       UUID NOT NULL REFERENCES public.loans(id),
  old_principal NUMERIC(18,4) NOT NULL CHECK (old_principal > 0),
  new_principal NUMERIC(18,4) NOT NULL CHECK (new_principal > 0),
  -- Cash: positive = more handed to the customer (out of the drawer).
  delta         NUMERIC(18,4) GENERATED ALWAYS AS (new_principal - old_principal) STORED,
  reason        TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  changed_by    UUID NOT NULL REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT loan_principal_changes_differs CHECK (new_principal <> old_principal)
);
CREATE INDEX IF NOT EXISTS idx_loan_principal_changes_loan ON public.loan_principal_changes (loan_id, created_at);
CREATE INDEX IF NOT EXISTS idx_loan_principal_changes_tenant_time ON public.loan_principal_changes (tenant_id, created_at);
ALTER TABLE public.loan_principal_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.loan_principal_changes FROM anon, authenticated;

-- Append-only, and only through loan_principal_change().
CREATE OR REPLACE FUNCTION public.loan_principal_changes_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'loan_principal_change_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.loan_principal_change', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'loan_principal_change_function_only' USING ERRCODE = 'P0001';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_loan_principal_changes_guard ON public.loan_principal_changes;
CREATE TRIGGER trg_loan_principal_changes_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.loan_principal_changes
FOR EACH ROW EXECUTE FUNCTION public.loan_principal_changes_guard();

-- The two freezes learn the one exception (patches/0005 / compliance_log).
CREATE OR REPLACE FUNCTION public.loans_enforce_print_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.is_printed = TRUE THEN
    -- patches/0278: loan_principal_change() alone may change it (same day, before LeadsOnline).
    IF NEW.principal              IS DISTINCT FROM OLD.principal
       AND current_setting('app.loan_principal_change', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'loans.principal is immutable after the ticket is printed (loan %).', OLD.id;
    END IF;
    IF NEW.interest_rate_monthly  IS DISTINCT FROM OLD.interest_rate_monthly THEN
      RAISE EXCEPTION 'loans.interest_rate_monthly is immutable after the ticket is printed (loan %).', OLD.id;
    END IF;
    IF NEW.customer_id            IS DISTINCT FROM OLD.customer_id
       AND NOT customer_merge_repoint(OLD.customer_id, NEW.customer_id) THEN
      RAISE EXCEPTION 'loans.customer_id is immutable after the ticket is printed (loan %).', OLD.id;
    END IF;
    -- term_days + due_date are immutable EXCEPT when the new status is
    -- 'extended' (legitimate extension flow rewrites both fields). The
    -- extension server action always sets status='extended' before the
    -- UPDATE, so the trigger sees NEW.status = 'extended' and allows the
    -- due_date / term_days rewrite.
    IF NEW.status IS DISTINCT FROM 'extended' THEN
      IF NEW.term_days IS DISTINCT FROM OLD.term_days THEN
        RAISE EXCEPTION 'loans.term_days is immutable after the ticket is printed except via extension (loan %).', OLD.id;
      END IF;
      IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
        RAISE EXCEPTION 'loans.due_date is immutable after the ticket is printed except via extension (loan %).', OLD.id;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.prevent_compliance_log_modification()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'compliance_log is write-once. Rows cannot be deleted.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tenant_id         IS DISTINCT FROM OLD.tenant_id         OR
       NEW.source_table      IS DISTINCT FROM OLD.source_table      OR
       NEW.source_id         IS DISTINCT FROM OLD.source_id         OR
       NEW.event_type        IS DISTINCT FROM OLD.event_type        OR
       NEW.customer_snapshot IS DISTINCT FROM OLD.customer_snapshot OR
       NEW.items_snapshot    IS DISTINCT FROM OLD.items_snapshot    OR
       -- patches/0278: a pawn intake's amount follows loan_principal_change() (not yet sent).
       (NEW.amount IS DISTINCT FROM OLD.amount
        AND NOT (OLD.event_type = 'pawn_intake'
                 AND current_setting('app.loan_principal_change', true) = 'on')) OR
       NEW.occurred_at       IS DISTINCT FROM OLD.occurred_at       OR
       NEW.reference_number  IS DISTINCT FROM OLD.reference_number  OR
       NEW.clerk             IS DISTINCT FROM OLD.clerk             OR
       NEW.redeem_by         IS DISTINCT FROM OLD.redeem_by THEN
      RAISE EXCEPTION 'compliance_log snapshot fields are immutable. Only export bookkeeping fields may be updated.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$
;

-- 'ok' | 'not_found' | 'imported' | 'closed' | 'too_late' | 'has_activity'
-- | 'sent_to_police' | 'same_amount' | 'bad_amount' | 'below_min:<amt>'
-- | 'rate_cap:<rate>' | 'bad_reason'. p_check_only: every refusal that does
-- not depend on the new amount, nothing written (the ticket page uses it to
-- offer the button).
CREATE OR REPLACE FUNCTION public.loan_principal_change(
  p_tenant_id UUID, p_loan_id UUID, p_new_principal NUMERIC, p_reason TEXT, p_actor UUID, p_check_only BOOLEAN DEFAULT FALSE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l       loans%ROWTYPE;
  v_new   NUMERIC(18,4);
  v_min   NUMERIC;
  v_code  TEXT;
  v_cap   NUMERIC;
  v_intake UUID;
BEGIN
  SELECT * INTO l FROM loans WHERE id = p_loan_id AND tenant_id = p_tenant_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF l.legacy_ref IS NOT NULL THEN RETURN 'imported'; END IF;
  IF l.status <> 'active' THEN RETURN 'closed'; END IF;
  IF l.created_at < now() - interval '24 hours' THEN RETURN 'too_late'; END IF;
  IF EXISTS (SELECT 1 FROM loan_events e WHERE e.loan_id = l.id AND e.tenant_id = p_tenant_id
                AND e.event_type <> 'issued') THEN
    RETURN 'has_activity';
  END IF;
  SELECT c.id INTO v_intake FROM compliance_log c
   WHERE c.tenant_id = p_tenant_id AND c.source_table = 'loans' AND c.source_id = l.id
     AND c.event_type = 'pawn_intake'
   ORDER BY c.occurred_at LIMIT 1;
  IF v_intake IS NOT NULL AND (
       EXISTS (SELECT 1 FROM compliance_log c WHERE c.id = v_intake AND c.exported_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM leadsonline_submissions s WHERE s.compliance_log_id = v_intake AND s.ok)) THEN
    RETURN 'sent_to_police';
  END IF;
  IF p_check_only THEN RETURN 'ok'; END IF;

  IF p_actor IS NULL THEN RETURN 'not_found'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RETURN 'bad_reason'; END IF;
  -- Whole cents only (money is numeric(18,4), counted in cents at the counter).
  IF p_new_principal IS NULL OR p_new_principal <= 0 OR p_new_principal > 99999999
     OR p_new_principal <> round(p_new_principal, 2) THEN
    RETURN 'bad_amount';
  END IF;
  v_new := p_new_principal;
  IF v_new = l.principal THEN RETURN 'same_amount'; END IF;
  SELECT min_loan_amount INTO v_min FROM settings WHERE tenant_id = p_tenant_id;
  IF v_min IS NOT NULL AND v_new < v_min THEN RETURN 'below_min:' || to_char(v_min, 'FM999999990.00'); END IF;
  SELECT jurisdiction_code INTO v_code FROM tenants WHERE id = p_tenant_id;
  IF v_code IS NOT NULL THEN
    v_cap := jurisdiction_max_rate(v_code, v_new);
    IF v_cap IS NOT NULL AND l.interest_rate_monthly > v_cap + 0.00005 THEN
      RETURN 'rate_cap:' || round(v_cap, 4)::TEXT;
    END IF;
  END IF;

  PERFORM set_config('app.loan_principal_change', 'on', true);
  INSERT INTO loan_principal_changes (tenant_id, loan_id, old_principal, new_principal, reason, changed_by)
  VALUES (p_tenant_id, l.id, l.principal, v_new, btrim(p_reason), p_actor);
  UPDATE loans
     SET principal = v_new,
         principal_at_issue = COALESCE(principal_at_issue, l.principal),
         updated_by = p_actor
   WHERE id = l.id;
  UPDATE loan_events SET amount = v_new
   WHERE loan_id = l.id AND tenant_id = p_tenant_id AND event_type = 'issued' AND reverses_event_id IS NULL;
  IF v_intake IS NOT NULL THEN
    UPDATE compliance_log SET amount = v_new WHERE id = v_intake;
  END IF;
  PERFORM set_config('app.loan_principal_change', 'off', true);
  -- Market data keeps the loan's real amount (rule 36).
  PERFORM remove_market_data_point('loans', l.id);
  PERFORM market_data_pawn_point(l.id);
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.loan_principal_change(UUID, UUID, NUMERIC, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loan_principal_change(UUID, UUID, NUMERIC, TEXT, UUID, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.loan_principal_changes_guard() FROM PUBLIC, anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
