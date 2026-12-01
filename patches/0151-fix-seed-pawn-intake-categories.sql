-- ───────────────────────────────────────────────────────────────────────────
-- 0151 — [BUG] creating a shop failed: the pawn-category seed names a unique
--        index that no longer exists
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0150. Append-only.
--
-- Found 2026-11-30 creating a test shop: create_tenant_with_owner →
-- tenant_after_insert_seed_pic → seed_pawn_intake_categories() raised
-- "there is no unique or exclusion constraint matching the ON CONFLICT
-- specification". patches/0038 replaced UNIQUE (tenant_id, slug) with the
-- sub-category-aware index pawn_intake_categories_tenant_parent_slug
-- (tenant_id, COALESCE(parent_id, '00000000-…'), slug), but the seed still
-- said ON CONFLICT (tenant_id, slug) — so NO new shop could be created
-- (Admin → Tenants → New included) since 0038.
--
-- The seed now names the current index's expression. Same rows, same
-- idempotence. No RLS change.
-- Rollback: none needed (the old body cannot run).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.seed_pawn_intake_categories(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Idempotent — skips slugs already seeded at the top level (parent NULL).
  -- The conflict target is pawn_intake_categories_tenant_parent_slug
  -- (patches/0038), expression and all.
  INSERT INTO public.pawn_intake_categories
    (tenant_id, slug, label, icon, sort_order, requires_ffl)
  VALUES
    (p_tenant_id, 'jewelry',     'Jewelry',     'Diamond',      10, FALSE),
    (p_tenant_id, 'electronics', 'Electronics', 'DeviceMobile', 20, FALSE),
    (p_tenant_id, 'firearms',    'Firearms',    'Gun',          30, TRUE),
    (p_tenant_id, 'tools',       'Tools',       'Wrench',       40, FALSE),
    (p_tenant_id, 'general',     'General',     'Package',      50, FALSE)
  ON CONFLICT (tenant_id, (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)), slug) DO NOTHING;
END;
$function$;

-- ============================================================================
-- END 0151-fix-seed-pawn-intake-categories.sql
-- ============================================================================
