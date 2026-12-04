-- 0200 — Soft-delete a store (Eddy, 2026-12-04: "soft delete all the
-- disabled stores"). Rule 44's pattern for a tenant: soft, with a reason,
-- undoable. Nothing of the store is removed — its tickets, customers, money,
-- audit and police history stay (rules 2, 13, 15); it only leaves every list.
--
-- * deleted_at / deleted_by / deleted_reason on tenants.
-- * A deleted store is never active: it must be disabled first, and it is
--   enabled again only after it is restored (CHECK below).
-- * Written by the superadmin's deleteTenantAction / restoreTenantAction
--   (service role, after requireSuperAdmin), audited on the store.
-- No RLS policy touched (rule 1).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS deleted_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by     UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS deleted_reason TEXT CHECK (deleted_reason IS NULL OR length(deleted_reason) BETWEEN 1 AND 500);

DO $$ BEGIN
  ALTER TABLE public.tenants
    ADD CONSTRAINT tenants_deleted_is_inactive CHECK (deleted_at IS NULL OR is_active = FALSE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.tenants
    ADD CONSTRAINT tenants_deleted_has_reason CHECK ((deleted_at IS NULL) = (deleted_reason IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
