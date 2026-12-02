-- 0182 — No automatic messages about imported pawn tickets until cutover
-- (Eddy, 2026-12-02, decision #4 of the 12-02 code check: "go with your
-- recommendation").
--
-- Eddy's Jewelers still runs on xPawn: the imported tickets (loans.legacy_ref,
-- rule 22) are copies of a book that keeps changing in xPawn. A reminder or
-- an overdue notice built from Sol Pawn's copy can be wrong (a payment taken
-- in xPawn yesterday is not here), so automatic messages about them wait.
--
-- settings.hold_imported_loan_messages: while TRUE (the default — safe for
-- every shop; one without imported tickets is not affected), an AUTOMATIC
-- message about a pawn ticket with a legacy_ref is refused by
-- dispatchMessage (reason 'held', no log row), exactly like a ticket's own
-- hold (rule 39). A message a clerk sends by hand still goes. The shop turns
-- it OFF at cutover (Settings > Communications, owner / chain_admin).
--
-- Place-specific: NOT added to tenant_copy_setup's column list (0176).
-- settings RLS unchanged (rule 1); read with the service role (rule 53).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS hold_imported_loan_messages BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.settings.hold_imported_loan_messages IS
  'While TRUE, no AUTOMATIC message goes out about an imported pawn ticket (loans.legacy_ref) — the old system is still the live book. Turn off at cutover.';
