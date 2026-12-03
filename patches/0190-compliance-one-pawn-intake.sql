-- 0190 — At most one police intake row per pawn ticket (Eddy, 2026-12-03).
--
-- An imported xPawn ticket that the old program never uploaded to LeadsOnline
-- can now be reported late from Sol Pawn (Settings > LeadsOnline > "Report
-- tickets the old system missed", src/lib/leadsonline/late-report.ts). That
-- writes the ticket's 'pawn_intake' row after the fact. This index makes sure
-- a ticket can never get two intake rows — two would mean two police reports.
-- Same shape as uq_compliance_log_pawn_void (patches/0108).

CREATE UNIQUE INDEX IF NOT EXISTS uq_compliance_log_pawn_intake
  ON compliance_log (source_id) WHERE event_type = 'pawn_intake';
