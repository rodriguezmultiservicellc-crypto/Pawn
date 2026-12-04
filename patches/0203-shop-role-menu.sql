-- 0203 — Which side-menu links a ROLE shows (Eddy, 2026-12-04: "in Settings >
-- Roles I want to add also access to the side menu … I don't want Blanca to
-- see System tools").
--
-- shop_roles.menu_hidden_links = the menu keys (src/lib/nav/menu-links.ts,
-- MENU_LINKS) the owner UNTICKED for that role on Settings > Roles. Hidden,
-- not shown, is stored — the same shape as tenants.menu_hidden_links
-- (patches/0178): a link added to the program later shows for every role
-- until someone unticks it. A group's own key ('#system-tools') hides the
-- whole group.
--
-- The menu a person sees = the store's menu (Admin > Tenants > Menu) minus
-- their role's hidden links. Owner / chain_admin have no shop role: they see
-- the store's menu. Display only — permissions, roles and RLS stay the gates.
--
-- Written only by saveRoleAction (service role after requireOwner); the app
-- cleans the list against MENU_LINKS. shop_roles keeps RLS on with NO policy.
-- No policy touched (rule 1).

ALTER TABLE public.shop_roles
  ADD COLUMN IF NOT EXISTS menu_hidden_links TEXT[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shop_roles_menu_hidden_len') THEN
    ALTER TABLE public.shop_roles
      ADD CONSTRAINT shop_roles_menu_hidden_len CHECK (cardinality(menu_hidden_links) <= 200);
  END IF;
END $$;
