-- ───────────────────────────────────────────────────────────────────────────
-- 0147 — Lightspeed sales import: the key carries the time it was rung
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0146. Append-only.
--
-- A dry run of Eddy's Jewelers' full export (2026-11-30) found Lightspeed
-- reused receipt numbers on the SAME day in early 2024 (1626 twice on
-- 2024-03-23: a $490.20 chain and a $10.75 repair). Keyed by day, the second
-- would have been skipped as "already imported". The key is now the moment
-- it was rung: 'lightspeed:<register>:<receipt>:<YYYY-MM-DD HH:MM:SS>'.
-- No sale had been imported yet, so nothing to convert.
--
-- Comment only. No RLS change. Rollback: nothing to undo.
-- ============================================================================

COMMENT ON COLUMN public.sales.legacy_ref IS
  'Old system''s record (''lightspeed:<register>:<receipt>:<YYYY-MM-DD HH:MM:SS>'', the shop''s wall clock). '
  'NULL = rung in Sol Pawn. Imported sales stay out of the drawer and market data and cannot be voided / returned here.';

-- ============================================================================
-- END 0147-lightspeed-sales-ref-time.sql
-- ============================================================================
