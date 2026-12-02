-- 0180 — Store types (Eddy, 2026-12-02: "a list of store types … I have a
-- store type called tiktoker and only certain menu items get clicked … and in
-- the future it also changes other features").
--
-- A store type is a named profile the platform operator keeps (Admin >
-- Store types). Today it carries a side MENU: which links are hidden
-- (menu_hidden_links, like tenants.menu_hidden_links in 0178) and how the
-- menu is laid out (menu_layout, same shape as tenants.menu_layout in 0179,
-- cleaned by cleanMenuLayout() in src/lib/nav/menu-layout.ts). Later
-- features hang off the same row.
--
-- tenants.store_type_id points a store at its type. While it is set, the
-- store's menu IS the type's menu, live: editing the TikToker menu changes
-- every TikToker store. Taking a store off its type copies the type's menu
-- into the store's own columns, so nothing on screen jumps.
--
-- Platform data: no tenant_id. RLS on with NO policy — read and written with
-- the service role after requireSuperAdmin() (admin pages), or after the
-- staff check in the staff layout (to draw the sidebar). Display only, like
-- 0178: never a permission. A type in use cannot be deleted (FK RESTRICT +
-- the app refuses first); deleting is soft (deleted_at).
-- No existing RLS policy is touched (rule 1).

CREATE TABLE IF NOT EXISTS public.store_types (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name               TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  description        TEXT NULL CHECK (description IS NULL OR length(description) <= 300),
  menu_hidden_links  TEXT[] NOT NULL DEFAULT '{}',
  menu_layout        JSONB NULL CHECK (
    menu_layout IS NULL
    OR (
      jsonb_typeof(menu_layout) = 'object'
      AND jsonb_typeof(menu_layout -> 'blocks') = 'array'
      AND pg_column_size(menu_layout) < 65536
    )
  ),
  created_by         UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ NULL
);

-- One live type per name (case and spaces around it ignored).
CREATE UNIQUE INDEX IF NOT EXISTS store_types_name_live
  ON public.store_types (lower(btrim(name)))
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_store_types_updated_at ON public.store_types;
CREATE TRIGGER trg_store_types_updated_at BEFORE UPDATE ON public.store_types
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.store_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_types FROM PUBLIC, anon, authenticated;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS store_type_id UUID NULL
    REFERENCES public.store_types(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS tenants_store_type_id_idx
  ON public.tenants (store_type_id) WHERE store_type_id IS NOT NULL;

COMMENT ON TABLE public.store_types IS
  'Store types / profiles (Admin > Store types). Carry a side menu today; more features later. Platform data, RLS on with no policy.';
COMMENT ON COLUMN public.tenants.store_type_id IS
  'The store''s type (store_types). While set, its side menu is the type''s menu. Display only — not a permission.';
