-- ───────────────────────────────────────────────────────────────────────────
-- 0221 — A piece's ONLINE description: shown on the online store only
--        (Eddy, 2026-12-10: "an online catalog description … in a separate
--        tab that will display on the online store only").
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0220. No RLS policy touched.
--
-- inventory_items.online_description: free text the shop writes for shoppers
-- (≤ 5,000 characters, NULL = none). The short `description` stays the
-- piece's name everywhere (tags, receipts, POS, the store's title).
--
-- public_catalog_items is the allowlist the public store reads (last defined
-- in 0168). Same view, same filters, same grants (CREATE OR REPLACE keeps
-- them) — only online_description appended at the end.
--
-- Rollback: DROP VIEW public_catalog_items; re-run 0168's definition; GRANT
-- SELECT ON public_catalog_items TO anon, authenticated, service_role;
-- ALTER TABLE inventory_items DROP COLUMN online_description.
-- ============================================================================

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS online_description TEXT
    CONSTRAINT inventory_items_online_description_len
      CHECK (online_description IS NULL OR char_length(online_description) <= 5000);

CREATE OR REPLACE VIEW public_catalog_items
WITH (security_invoker = false) AS
SELECT
  i.id, i.tenant_id, i.sku, i.description, i.category, i.brand, i.model,
  i.serial_number, i.metal, i.karat, i.weight_grams, i.weight_dwt,
  i.list_price, i.created_at, i.condition, i.updated_at,
  i.tiktok_url, i.instagram_url,
  i.online_description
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
