-- 0176 — Copy setup from one store to another in the same chain
-- (multi-store step 5, rule 51; Eddy, 2026-12-01). A new branch starts with
-- the sister store's way of working instead of an empty setup.
--
-- tenant_copy_setup(p_from, p_to, p_actor) → jsonb counts. ONE transaction.
-- Both stores must be branches ('shop') of the SAME chain HQ.
--
-- Copied (the target's own rows with the same key are UPDATED, others
-- ADDED — nothing at the target is deleted):
--   settings            an explicit list of how-the-shop-works columns
--                       (below). NEVER copied: accounts, logins and things
--                       that belong to one place — LeadsOnline, Twilio,
--                       Stripe / card reader / tips, Resend / email from,
--                       Zelle recipient, Google listing, sister sharing,
--                       default_tax_rate (the tax_rates trigger owns it).
--   tenant_loan_rates   by label + rate          tax_rates     by name + level
--   layaway_terms       by name                  label_templates by kind + name
--   repair_stages       by service + name        repair_materials by name
--   vendors             by name                  spot_price_overrides by metal + purity
--   pawn_intake_categories by parent slug + slug (parents first)
--   message_templates   by kind + language + channel
--   comm_automations    by kind
-- A copied default (loan rate, layaway term, tag layout) becomes the
-- target's default. The target keeps its own customers, stock, tickets,
-- numbers, money and everything on tenants (name, address, public store,
-- police store number, FFL).
-- Service role only (Admin > Tenants, after requireSuperAdmin()). No RLS
-- policy is added or changed (rule 1).

CREATE OR REPLACE FUNCTION public.tenant_copy_setup(
  p_from   UUID,
  p_to     UUID,
  p_actor  UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_src UUID := p_from;
  v_dst UUID := p_to;
  v_from public.tenants%ROWTYPE;
  v_to   public.tenants%ROWTYPE;
  v_cols TEXT[] := ARRAY[
    'abandoned_repair_days', 'buy_hold_period_days', 'grace_period_days',
    'collections_slight_days', 'collections_very_days',
    'consignment_enabled', 'consignment_default_commission_pct',
    'custom_quote_default_deposit_pct', 'custom_quote_default_margin_pct',
    'custom_quote_expiry_days', 'custom_quote_labor_rate',
    'custom_quote_min_margin_pct', 'custom_quote_show_cost_breakdown',
    'dashboard_spot_display_pct', 'default_currency',
    'default_loan_interest_rate', 'default_loan_term_days', 'loan_full_periods',
    'min_loan_amount', 'inventory_target_margin_pct', 'live_hold_hours',
    'loyalty_enabled', 'loyalty_earn_rate_loan_interest', 'loyalty_earn_rate_retail',
    'loyalty_redemption_rate', 'loyalty_referral_bonus',
    'ofac_screening_enabled', 'purge_deleted_customer_files',
    'online_order_max', 'online_pickup_enabled', 'online_reservation_minutes',
    'online_ship_enabled', 'ship_flat_rate', 'ship_free_over', 'ship_signature_over',
    'orocut_style_names', 'pawn_ticket_backpage', 'pawn_ticket_print_reverse',
    'pos_quick_sale_layout', 'repair_labor_rate', 'repair_ready_auto_notify',
    'store_accent_color', 'store_credit_enabled', 'store_credit_expiry_days',
    'store_return_policy_en', 'store_return_policy_es',
    'store_shipping_policy_en', 'store_shipping_policy_es',
    'store_tagline_en', 'store_tagline_es', 'tag_cost_code', 'zelle_hold_hours'
  ];
  v_set TEXT;
  n_rates INT := 0; n_tax INT := 0; n_terms INT := 0; n_labels INT := 0;
  n_stages INT := 0; n_mat INT := 0; n_vendors INT := 0; n_spot INT := 0;
  n_cats INT := 0; n_tpl INT := 0; n_auto INT := 0; n INT;
BEGIN
  IF v_src IS NULL OR v_dst IS NULL OR v_src = v_dst THEN RAISE EXCEPTION 'copy_setup_same_store'; END IF;
  SELECT * INTO v_from FROM public.tenants WHERE id = v_src;
  SELECT * INTO v_to FROM public.tenants WHERE id = v_dst FOR UPDATE;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN RAISE EXCEPTION 'copy_setup_not_found'; END IF;
  IF v_from.tenant_type <> 'shop' OR v_to.tenant_type <> 'shop'
     OR v_from.parent_tenant_id IS DISTINCT FROM v_to.parent_tenant_id
     OR v_to.parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'copy_setup_not_same_chain';
  END IF;

  -- ── settings (explicit list; a column that is not there is skipped) ──
  SELECT string_agg(format('%I = src.%I', c.column_name, c.column_name), ', ')
    INTO v_set
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'settings'
     AND c.column_name = ANY (v_cols);
  INSERT INTO public.settings (tenant_id) VALUES (v_dst) ON CONFLICT (tenant_id) DO NOTHING;
  EXECUTE format('UPDATE public.settings s SET %s FROM public.settings src
                   WHERE s.tenant_id = $1 AND src.tenant_id = $2', v_set) USING v_dst, v_src;

  -- ── loan rates ──
  IF EXISTS (SELECT 1 FROM public.tenant_loan_rates WHERE tenant_id = v_src AND is_default AND is_active) THEN
    UPDATE public.tenant_loan_rates SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.tenant_loan_rates t
     SET description = s.description, min_monthly_charge = s.min_monthly_charge,
         sort_order = s.sort_order, is_default = s.is_default, updated_by = p_actor
    FROM public.tenant_loan_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND s.is_active AND t.is_active
     AND t.label = s.label AND t.rate_monthly = s.rate_monthly;
  INSERT INTO public.tenant_loan_rates (tenant_id, label, rate_monthly, min_monthly_charge, description, sort_order, is_default, is_active, created_by)
  SELECT v_dst, s.label, s.rate_monthly, s.min_monthly_charge, s.description, s.sort_order, s.is_default, TRUE, p_actor
    FROM public.tenant_loan_rates s
   WHERE s.tenant_id = v_src AND s.is_active
     AND NOT EXISTS (SELECT 1 FROM public.tenant_loan_rates t
                      WHERE t.tenant_id = v_dst AND t.is_active AND t.label = s.label AND t.rate_monthly = s.rate_monthly);
  GET DIAGNOSTICS n_rates = ROW_COUNT;

  -- ── tax lines (the trigger keeps settings.default_tax_rate) ──
  UPDATE public.tax_rates t
     SET rate = s.rate, item_cap = s.item_cap, is_active = s.is_active, updated_by = p_actor
    FROM public.tax_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name AND t.level = s.level;
  INSERT INTO public.tax_rates (tenant_id, name, level, rate, item_cap, is_active, created_by)
  SELECT v_dst, s.name, s.level, s.rate, s.item_cap, s.is_active, p_actor
    FROM public.tax_rates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.tax_rates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name AND t.level = s.level);
  GET DIAGNOSTICS n_tax = ROW_COUNT;

  -- ── layaway terms ──
  IF EXISTS (SELECT 1 FROM public.layaway_terms WHERE tenant_id = v_src AND is_default AND deleted_at IS NULL) THEN
    UPDATE public.layaway_terms SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.layaway_terms t
     SET term_days = s.term_days, down_payment_pct = s.down_payment_pct,
         first_payment_days = s.first_payment_days, schedule_kind = s.schedule_kind,
         cancellation_fee_pct = s.cancellation_fee_pct, position = s.position,
         is_active = s.is_active, is_default = s.is_default, updated_by = p_actor
    FROM public.layaway_terms s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name;
  INSERT INTO public.layaway_terms (tenant_id, name, term_days, down_payment_pct, first_payment_days, schedule_kind,
                                    cancellation_fee_pct, position, is_active, is_default, created_by)
  SELECT v_dst, s.name, s.term_days, s.down_payment_pct, s.first_payment_days, s.schedule_kind,
         s.cancellation_fee_pct, s.position, s.is_active, s.is_default, p_actor
    FROM public.layaway_terms s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.layaway_terms t WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name);
  GET DIAGNOSTICS n_terms = ROW_COUNT;

  -- ── tag layouts ──
  UPDATE public.label_templates t SET is_default = FALSE
   WHERE t.tenant_id = v_dst AND t.is_default AND t.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.label_templates s
                  WHERE s.tenant_id = v_src AND s.kind = t.kind AND s.is_default AND s.deleted_at IS NULL);
  UPDATE public.label_templates t
     SET width_in = s.width_in, height_in = s.height_in, gap_in = s.gap_in, dpi = s.dpi,
         layout = s.layout, fields = s.fields, barcode_payload = s.barcode_payload, is_default = s.is_default
    FROM public.label_templates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.kind = s.kind AND t.name = s.name;
  INSERT INTO public.label_templates (tenant_id, kind, name, width_in, height_in, gap_in, dpi, layout, fields,
                                      barcode_payload, is_default, created_by)
  SELECT v_dst, s.kind, s.name, s.width_in, s.height_in, s.gap_in, s.dpi, s.layout, s.fields,
         s.barcode_payload, s.is_default, p_actor
    FROM public.label_templates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.label_templates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.kind = s.kind AND t.name = s.name);
  GET DIAGNOSTICS n_labels = ROW_COUNT;

  -- ── repair stages ──
  UPDATE public.repair_stages t
     SET name_es = s.name_es, percent = s.percent, maps_to_statuses = s.maps_to_statuses,
         sort_order = s.sort_order, is_active = s.is_active, updated_by = p_actor
    FROM public.repair_stages s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src
     AND t.name_en = s.name_en AND t.service_type IS NOT DISTINCT FROM s.service_type;
  INSERT INTO public.repair_stages (tenant_id, service_type, name_en, name_es, percent, maps_to_statuses, sort_order, is_active, created_by)
  SELECT v_dst, s.service_type, s.name_en, s.name_es, s.percent, s.maps_to_statuses, s.sort_order, s.is_active, p_actor
    FROM public.repair_stages s
   WHERE s.tenant_id = v_src
     AND NOT EXISTS (SELECT 1 FROM public.repair_stages t
                      WHERE t.tenant_id = v_dst AND t.name_en = s.name_en
                        AND t.service_type IS NOT DISTINCT FROM s.service_type);
  GET DIAGNOSTICS n_stages = ROW_COUNT;

  -- ── bench materials (the list and last cost; no one's balance) ──
  INSERT INTO public.repair_materials (tenant_id, name, last_cost_per_gram, is_active, created_by)
  SELECT v_dst, s.name, s.last_cost_per_gram, s.is_active, p_actor
    FROM public.repair_materials s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.repair_materials t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_mat = ROW_COUNT;

  -- ── vendors ──
  INSERT INTO public.vendors (tenant_id, name, contact_name, phone, email, notes, is_active, created_by)
  SELECT v_dst, s.name, s.contact_name, s.phone, s.email, s.notes, s.is_active, p_actor
    FROM public.vendors s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.vendors t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_vendors = ROW_COUNT;

  -- ── metal price adjustments ──
  INSERT INTO public.spot_price_overrides (tenant_id, metal_type, purity, multiplier, sell_multiplier, updated_by)
  SELECT v_dst, s.metal_type, s.purity, s.multiplier, s.sell_multiplier, p_actor
    FROM public.spot_price_overrides s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, metal_type, purity)
  DO UPDATE SET multiplier = EXCLUDED.multiplier, sell_multiplier = EXCLUDED.sell_multiplier, updated_by = p_actor;
  GET DIAGNOSTICS n_spot = ROW_COUNT;

  -- ── pawn categories: top level first, then children under the same parent slug ──
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, NULL, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
   WHERE s.tenant_id = v_src AND s.parent_id IS NULL AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n;
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, tp.id, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
    JOIN public.pawn_intake_categories sp ON sp.id = s.parent_id
    JOIN public.pawn_intake_categories tp ON tp.tenant_id = v_dst AND tp.parent_id IS NULL AND tp.slug = sp.slug
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n_cats + n;

  -- ── message templates + automatic messages ──
  INSERT INTO public.message_templates (tenant_id, kind, language, channel, subject, body, whatsapp_content_sid, is_enabled, created_by)
  SELECT v_dst, s.kind, s.language, s.channel, s.subject, s.body, s.whatsapp_content_sid, s.is_enabled, p_actor
    FROM public.message_templates s WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, kind, language, channel)
  DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body,
                whatsapp_content_sid = EXCLUDED.whatsapp_content_sid,
                is_enabled = EXCLUDED.is_enabled, deleted_at = NULL, updated_by = p_actor;
  GET DIAGNOSTICS n_tpl = ROW_COUNT;

  INSERT INTO public.comm_automations (tenant_id, kind, is_enabled, offset_days, updated_by)
  SELECT v_dst, s.kind, s.is_enabled, s.offset_days, p_actor FROM public.comm_automations s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, kind)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days, updated_by = p_actor;
  GET DIAGNOSTICS n_auto = ROW_COUNT;

  INSERT INTO public.audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (v_dst, p_actor, 'update', 'settings', v_dst, jsonb_build_object(
    'copied_setup_from', v_src, 'settings_columns', cardinality(v_cols),
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto));

  RETURN jsonb_build_object(
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto);
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) TO service_role;
