-- 0139 — How New sale shows the quick sale buttons (Eddy, 2026-11-28: "a
-- switch in settings to choose 2 different versions of showing quick sale
-- buttons").
--   'row'   — today's: small buttons in a line above the cart (default).
--   'tiles' — big square buttons, two across, in a column on the left of the
--             cart, above the Customer box.
-- Set on Settings → Quick sale by owner / chain_admin / manager (the app's
-- role check, then the service-role client — managers cannot write
-- `settings` under its RLS, the same as repair_labor_rate). No RLS policy is
-- touched.

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS pos_quick_sale_layout TEXT NOT NULL DEFAULT 'row'
    CHECK (pos_quick_sale_layout IN ('row', 'tiles'));

COMMENT ON COLUMN public.settings.pos_quick_sale_layout IS
  'New sale quick sale buttons: row (a line above the cart) or tiles (a column of big buttons left of the cart).';
