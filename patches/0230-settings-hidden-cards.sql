-- 0230 — Which cards a store's Settings page shows, set in the admin
-- (Eddy, 2026-12-10: "a control that displays the settings cards, like the
-- tool in the admin that displays the menu buttons").
--
-- Same model as the side menu (patches/0178-0180): the UNTICKED cards are
-- stored, so a card added to the program later shows everywhere until
-- someone unticks it. A store with a store type shows the TYPE's choice,
-- live; taking a store off its type copies the type's choice into the
-- store's own column. Keys are the card's link (src/lib/settings/hub-cards.ts).
--
-- DISPLAY ONLY, never a permission: the permission keys, the modules and RLS
-- stay the gates, and a hidden settings page still opens from its address.
-- Written only by the superadmin (Admin > Tenants > Menu, Admin > Store
-- types); not copied by tenant_copy_setup.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS settings_hidden_cards TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.store_types
  ADD COLUMN IF NOT EXISTS settings_hidden_cards TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.tenants.settings_hidden_cards IS
  'Settings page cards the platform operator unticked for this store (0230). Display only. Ignored while store_type_id is set.';
COMMENT ON COLUMN public.store_types.settings_hidden_cards IS
  'Settings page cards unticked for every store of this type (0230). Display only.';

NOTIFY pgrst, 'reload schema';
