-- 0191 — Shop roles and per-person extras (Eddy, 2026-12-03: "look how luna
-- does roles … the role tree, what someone can do" → "yes build it, per-person
-- extras").
--
-- WHAT A PERSON CAN DO is now a set of PERMISSION KEYS ("pawn.void_payment",
-- "pos.see_cost", …). The list of keys, their groups and their starting
-- defaults live in code: src/lib/permissions/catalog.ts. The database keeps
-- only what a shop CHANGED:
--
--   shop_roles      a shop's roles. Each is built on a BASE ROLE (manager,
--                   pawn_clerk, repair_tech, appraiser) — the tenant_role the
--                   person keeps in user_tenants.role, which every RLS policy
--                   still reads. `standard_base` set = the shop's edited copy
--                   of a standard role (one per base role); NULL = a role the
--                   shop made. `permissions` = the keys it grants;
--                   `catalog_version` = the catalog it was saved against (a key
--                   added to the program later starts at its default).
--   user_tenants.shop_role_id       the person's role at THIS shop (NULL =
--                                   the standard role of their base role).
--   user_tenants.extra_permissions  keys given to this one person on top of
--                                   their role.
--
-- Owner and chain_admin always have every key; they are not shop roles.
-- A role can only be given keys its base role is allowed by RLS
-- (catalog.ts `grant`): checked by the app on save AND when resolving.
--
-- Written only by the app's service role after requirePermission('team.manage')
-- (shop_roles: RLS on, NO policy; user_tenants already has no write policy).
-- No existing policy is touched (rule 1).

-- ── 0. key shape ─────────────────────────────────────────────────────────────
-- "group.action", lowercase. Which keys exist is the catalog's business (code).
CREATE OR REPLACE FUNCTION public.permission_keys_valid(p_keys TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM unnest(p_keys) k WHERE k !~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'
  )
$$;

-- ── 1. shop_roles ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.shop_roles (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT,
  base_role        tenant_role NOT NULL,
  standard_base    tenant_role,
  permissions      TEXT[] NOT NULL DEFAULT '{}',
  catalog_version  INTEGER NOT NULL DEFAULT 1,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by       UUID REFERENCES auth.users(id),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by       UUID REFERENCES auth.users(id),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT shop_roles_name_shape CHECK (length(btrim(name)) BETWEEN 1 AND 40 AND name = btrim(name)),
  CONSTRAINT shop_roles_description_len CHECK (description IS NULL OR length(description) <= 200),
  CONSTRAINT shop_roles_base_staff CHECK (base_role IN ('manager', 'pawn_clerk', 'repair_tech', 'appraiser')),
  CONSTRAINT shop_roles_standard_matches CHECK (standard_base IS NULL OR standard_base = base_role),
  CONSTRAINT shop_roles_keys_shape CHECK (permission_keys_valid(permissions))
);

CREATE UNIQUE INDEX IF NOT EXISTS shop_roles_tenant_name_uniq
  ON public.shop_roles (tenant_id, lower(name)) WHERE deleted_at IS NULL;
-- One edited copy of each standard role per shop.
CREATE UNIQUE INDEX IF NOT EXISTS shop_roles_tenant_standard_uniq
  ON public.shop_roles (tenant_id, standard_base) WHERE standard_base IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE public.shop_roles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_shop_roles_updated_at ON public.shop_roles;
CREATE TRIGGER trg_shop_roles_updated_at BEFORE UPDATE ON public.shop_roles
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- A role's base never changes (people on it keep user_tenants.role = base),
-- and a role people are on cannot be deleted.
CREATE OR REPLACE FUNCTION public.shop_roles_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.base_role IS DISTINCT FROM OLD.base_role
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.standard_base IS DISTINCT FROM OLD.standard_base THEN
    RAISE EXCEPTION 'shop_role_base_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    PERFORM 1 FROM user_tenants ut WHERE ut.shop_role_id = NEW.id;
    IF FOUND THEN
      RAISE EXCEPTION 'shop_role_in_use' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shop_roles_guard ON public.shop_roles;
CREATE TRIGGER trg_shop_roles_guard BEFORE UPDATE ON public.shop_roles
FOR EACH ROW EXECUTE FUNCTION public.shop_roles_guard();

-- ── 2. user_tenants: the person's role here + their extras ──────────────────
ALTER TABLE public.user_tenants
  ADD COLUMN IF NOT EXISTS shop_role_id UUID REFERENCES public.shop_roles(id),
  ADD COLUMN IF NOT EXISTS extra_permissions TEXT[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_tenants_extra_keys_shape') THEN
    ALTER TABLE public.user_tenants ADD CONSTRAINT user_tenants_extra_keys_shape CHECK (permission_keys_valid(extra_permissions));
  END IF;
END $$;

-- A shop role belongs to the same shop and matches the person's base role
-- (user_tenants.role — what RLS reads). Owner / chain_admin / client have
-- no shop role and no extras.
CREATE OR REPLACE FUNCTION public.user_tenants_shop_role_check()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role shop_roles%ROWTYPE;
BEGIN
  IF NEW.role NOT IN ('manager', 'pawn_clerk', 'repair_tech', 'appraiser') THEN
    NEW.shop_role_id := NULL;
    NEW.extra_permissions := '{}';
    RETURN NEW;
  END IF;
  IF NEW.shop_role_id IS NOT NULL THEN
    SELECT * INTO v_role FROM shop_roles WHERE id = NEW.shop_role_id;
    IF NOT FOUND OR v_role.tenant_id <> NEW.tenant_id OR v_role.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'shop_role_not_found' USING ERRCODE = 'P0001';
    END IF;
    IF v_role.base_role <> NEW.role THEN
      RAISE EXCEPTION 'shop_role_base_mismatch' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_tenants_shop_role_check ON public.user_tenants;
CREATE TRIGGER trg_user_tenants_shop_role_check
BEFORE INSERT OR UPDATE OF role, shop_role_id, extra_permissions ON public.user_tenants
FOR EACH ROW EXECUTE FUNCTION public.user_tenants_shop_role_check();

REVOKE ALL ON FUNCTION public.shop_roles_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.user_tenants_shop_role_check() FROM PUBLIC, anon, authenticated;
