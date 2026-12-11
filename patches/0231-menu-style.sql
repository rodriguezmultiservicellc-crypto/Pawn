-- 0231 — A store's side-menu LOOK: colors + font (Eddy, 2026-12-10:
-- "change the menu style, different colors, font types"; chose themes AND
-- free colors + a font list).
--
-- { bg, text, active, font } — see src/lib/nav/menu-style.ts, which checks it
-- is readable (WCAG contrast) before it is saved. NULL = the app's own navy &
-- gold. Same model as menu_layout (patches/0179-0180): a store with a store
-- type shows the TYPE's style, live; leaving a type copies it. Display only.
-- Written only by the superadmin (Admin > Tenants > Menu, Admin > Store
-- types); not copied by tenant_copy_setup.

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS menu_style JSONB;
ALTER TABLE public.store_types ADD COLUMN IF NOT EXISTS menu_style JSONB;

COMMENT ON COLUMN public.tenants.menu_style IS
  'Side menu colors + font {bg,text,active,font} (0231). NULL = default. Ignored while store_type_id is set.';
COMMENT ON COLUMN public.store_types.menu_style IS
  'Side menu colors + font for every store of this type (0231). NULL = default.';

NOTIFY pgrst, 'reload schema';
