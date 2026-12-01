-- ───────────────────────────────────────────────────────────────────────────
-- 0155 — inventory_category gains 'firearm'
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0154, and BEFORE 0156 in a
-- separate run: Postgres does not allow a new enum value to be used in the
-- transaction that adds it.
--
-- Eddy, 2026-11-30: "in inventory add firearm category". Until now a
-- firearm was filed as 'other' and known only by is_firearm (0153).
-- No RLS policy touched. Rollback: an enum value cannot be dropped; 0156's
-- trigger is what gives it meaning.
-- ───────────────────────────────────────────────────────────────────────────

ALTER TYPE inventory_category ADD VALUE IF NOT EXISTS 'firearm';
