-- ───────────────────────────────────────────────────────────────────────────
-- 0168 — The store page shows an item's TikTok / Instagram post (Eddy,
--        2026-12-01: "yes show the social links on the store page too")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0167. No RLS policy touched.
--
-- public_catalog_items is the allowlist the public store reads (patches/0072,
-- last redefined in 0153). Same view, same filters, same grants (CREATE OR
-- REPLACE keeps them) — only tiktok_url and instagram_url appended at the
-- end. Both are links the shop itself posted publicly, held by 0167's CHECK
-- to https on the network's own site.
--
-- Rollback: re-run the public_catalog_items definition from patches/0153
-- after DROP VIEW public_catalog_items (CREATE OR REPLACE cannot drop columns),
-- then GRANT SELECT ON public_catalog_items TO anon, authenticated, service_role.
-- ============================================================================

CREATE OR REPLACE VIEW public_catalog_items
WITH (security_invoker = false) AS
SELECT
  i.id, i.tenant_id, i.sku, i.description, i.category, i.brand, i.model,
  i.serial_number, i.metal, i.karat, i.weight_grams, i.weight_dwt,
  i.list_price, i.created_at, i.condition, i.updated_at,
  i.tiktok_url, i.instagram_url
FROM inventory_items i
JOIN tenants t ON t.id = i.tenant_id
WHERE t.public_landing_enabled = TRUE
  AND t.public_catalog_enabled = TRUE
  AND t.has_retail = TRUE
  AND t.is_active = TRUE
  AND i.status = 'available'
  AND i.reserved_order_id IS NULL
  AND i.is_hidden_from_catalog = FALSE
  AND i.is_firearm = FALSE
  AND i.list_price IS NOT NULL
  AND i.deleted_at IS NULL;
