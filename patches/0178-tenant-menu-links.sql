-- 0178 — Which links a store's side menu shows (Eddy, 2026-12-02: "a page
-- for every store in the admin where I check what links show in the menu").
--
-- tenants.menu_hidden_links holds the links the platform operator UNTICKED
-- for that store on Admin > Tenants > Menu (/admin/tenants/<id>/menu). It is
-- the list of HIDDEN links, not the shown ones, so a link added to the
-- program later shows in every store until someone unticks it.
--
-- An entry is the link's path as the staff sidebar writes it ('/pawn/new',
-- '/reports'); the list of valid ones is MENU_LINKS in
-- src/lib/nav/menu-links.ts, and the save action refuses anything else.
--
-- This only hides a link in the menu. It is NOT a permission: the module
-- switches (has_pawn, has_repair, has_retail, has_firearms), the roles and
-- RLS stay the gates, and a hidden page still opens from its address.
--
-- Written only by the superadmin's server action (service role, after
-- requireSuperAdmin()). Staff read it with the rest of their tenant row
-- (tenants_select, unchanged). tenants has no UPDATE policy, so nobody
-- writes it through the API. No RLS policy is added or changed (rule 1).
-- Not copied by tenant_copy_setup (0176): a branch starts with the full menu.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS menu_hidden_links TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.tenants.menu_hidden_links IS
  'Sidebar links hidden for this store (paths, see src/lib/nav/menu-links.ts). Display only — not a permission. Set on Admin > Tenants > Menu.';
