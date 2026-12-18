-- 0326 — message_kind: 'appointment_reminder'
--
-- The day-before reminder of a Sales CRM appointment (patches/0327; Eddy,
-- 2026-12-19). Its own patch: a new enum value cannot be used in the
-- transaction that adds it.

ALTER TYPE public.message_kind ADD VALUE IF NOT EXISTS 'appointment_reminder';
