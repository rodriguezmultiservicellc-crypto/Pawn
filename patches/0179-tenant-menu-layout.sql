-- 0179 — A store's side menu, laid out by the platform operator (Eddy,
-- 2026-12-02: "make the menu page a WYSIWYG so when I need something changed
-- I don't have to ask").
--
-- tenants.menu_layout is the store's own ORDER, GROUPING, DIVIDERS and
-- LABELS for the staff side menu, edited on Admin > Tenants > Menu
-- (/admin/tenants/<id>/menu) next to a live preview. NULL = the program's
-- default menu. Shape (version 1, checked and cleaned by
-- cleanMenuLayout() in src/lib/nav/menu-layout.ts before every save, and
-- again by resolveMenuLayout() on every read):
--   { "v": 1,
--     "blocks": [ { "key": "/dashboard" },
--                 { "key": "#pawns", "children": ["/pawn/new", "/pawn"] },
--                 { "key": "---" } ],                -- a divider
--     "labels": { "/pawn": { "en": "Tickets", "es": "Boletas" } } }
-- A link added to the program later, and missing from a saved layout, is
-- put in at its default place — a store never loses a new link.
--
-- Which links are HIDDEN stays in tenants.menu_hidden_links (0178).
--
-- Display only, like 0178: not a permission. The module switches, the
-- roles and RLS stay the gates; a hidden or moved page still opens from its
-- address. Written only by the superadmin's server action (service role,
-- after requireSuperAdmin()). Staff read it with the rest of their tenant
-- row (tenants_select, unchanged). No RLS policy is added or changed
-- (rule 1). Not copied by tenant_copy_setup (0176).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS menu_layout JSONB NULL;

ALTER TABLE public.tenants
  DROP CONSTRAINT IF EXISTS tenants_menu_layout_shape;
ALTER TABLE public.tenants
  ADD CONSTRAINT tenants_menu_layout_shape CHECK (
    menu_layout IS NULL
    OR (
      jsonb_typeof(menu_layout) = 'object'
      AND jsonb_typeof(menu_layout -> 'blocks') = 'array'
      AND pg_column_size(menu_layout) < 65536
    )
  );

COMMENT ON COLUMN public.tenants.menu_layout IS
  'Side menu order / groups / dividers / labels for this store (see src/lib/nav/menu-layout.ts). NULL = default. Display only — not a permission. Set on Admin > Tenants > Menu.';
