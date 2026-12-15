-- 0251 — Sales CRM (clienteling), phase 6: automatic follow-ups (Eddy,
-- 2026-12-15; spec docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md,
-- "Automatic follow-ups (D1)" and "Settings → Sales CRM").
--
-- 1. clienteling_rules: a store's settings for the seven automatic follow-ups
--    (on / off, days, the thank-you's minimum). NO row = the rule's default
--    in FOLLOWUP_RULES (src/lib/clienteling/auto-followups.ts), so a rule
--    added later reaches every store. RLS on, NO policy.
-- 2. customer_followups: rule_key is one of the seven (CHECK); a program-made
--    follow-up keeps rule_vars (what its title is made of, so each person
--    reads it in their own language); both are written ONLY by
--    clienteling_followups_auto_create() (insert guard, flag
--    app.clienteling_auto, created_by NULL) and never change after (the 0247
--    guard + rule_vars).
-- 3. clienteling_followups_auto_create(p_tenant, p_rows): the ONE writer the
--    daily job calls. It checks every row again and inserts ON CONFLICT on the
--    partial unique index of 0243 — which PostgREST's upsert cannot name.
-- 4. tenant_copy_setup() (0176) also copies clienteling_rules and the
--    ready-made messages (clienteling_snippets): setup, no customer data.
--    Started from the LIVE body (pg_get_functiondef, 2026-12-15: md5
--    eafbd77a…, byte-identical to 0176's).
-- 5. customer_opportunities_guard() (0250, live body): won_layaway_id must
--    point at a layaway that is not deleted and not cancelled (status
--    'cancelled' or cancelled_at set — rule 47), the way 0250 made won_sale_id
--    refuse a voided sale. Only that check changed. Like 0250, it runs only
--    when the link is set or changed: links already saved are left as they are.
--
-- The seven keys are also RULE_KEYS in src/lib/clienteling/auto-followups.ts:
-- change the two CHECKs below and that list together.
--
-- Rollback: re-run 0176's tenant_copy_setup and 0247's
-- customer_followups_guard; DROP FUNCTION clienteling_followups_auto_create;
-- DROP TRIGGER trg_customer_followups_auto_guard ON customer_followups; DROP
-- FUNCTION customer_followups_auto_guard; ALTER TABLE customer_followups DROP
-- CONSTRAINT customer_followups_rule_vars, DROP CONSTRAINT
-- customer_followups_rule_key, DROP COLUMN rule_vars; DROP TABLE
-- clienteling_rules; re-run section 2 of 0250 for customer_opportunities_guard.
-- ============================================================================

-- 1. The settings ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clienteling_rules (
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  rule_key    TEXT NOT NULL CHECK (rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                                                'layaway_paid', 'wishlist', 'opportunity_stalled')),
  is_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  -- Days before / after / with nothing done. Each rule's own range is in FOLLOWUP_RULES.
  offset_days SMALLINT CHECK (offset_days IS NULL OR offset_days BETWEEN 0 AND 90),
  -- The thank-you's minimum: the sale's total less what was returned.
  min_amount  NUMERIC(18,4) CHECK (min_amount IS NULL OR (min_amount >= 0 AND min_amount < 100000000)),
  updated_by  UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, rule_key),
  -- The wish list fires the day it happens: it has no days; every other rule has them.
  CONSTRAINT clienteling_rules_days CHECK ((rule_key = 'wishlist') = (offset_days IS NULL)),
  CONSTRAINT clienteling_rules_minimum CHECK (rule_key = 'sale_thanks' OR min_amount IS NULL)
);
ALTER TABLE public.clienteling_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.clienteling_rules FROM anon, authenticated;

-- 2. Program-made follow-ups ---------------------------------------------------------
ALTER TABLE public.customer_followups ADD COLUMN IF NOT EXISTS rule_vars JSONB;
ALTER TABLE public.customer_followups DROP CONSTRAINT IF EXISTS customer_followups_rule_key;
ALTER TABLE public.customer_followups ADD CONSTRAINT customer_followups_rule_key
  CHECK (rule_key IS NULL OR rule_key IN ('birthday', 'date', 'sale_thanks', 'quote_no_answer',
                                          'layaway_paid', 'wishlist', 'opportunity_stalled'));
ALTER TABLE public.customer_followups DROP CONSTRAINT IF EXISTS customer_followups_rule_vars;
ALTER TABLE public.customer_followups ADD CONSTRAINT customer_followups_rule_vars
  CHECK ((rule_key IS NULL) = (rule_vars IS NULL)
         AND (rule_vars IS NULL OR jsonb_typeof(rule_vars) = 'object'));

-- Only clienteling_followups_auto_create() writes a rule_key, and always as the program.
CREATE OR REPLACE FUNCTION public.customer_followups_auto_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.rule_key IS NOT NULL
     AND (coalesce(current_setting('app.clienteling_auto', true), '') <> 'on' OR NEW.created_by IS NOT NULL) THEN
    RAISE EXCEPTION 'customer_followup_auto_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_followups_auto_guard ON public.customer_followups;
CREATE TRIGGER trg_customer_followups_auto_guard
BEFORE INSERT ON public.customer_followups
FOR EACH ROW EXECUTE FUNCTION public.customer_followups_auto_guard();
REVOKE ALL ON FUNCTION public.customer_followups_auto_guard() FROM PUBLIC, anon, authenticated;

-- 0247's guard, plus: what a program-made follow-up's title is made of never changes.
CREATE OR REPLACE FUNCTION public.customer_followups_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_followup_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.first_due_on IS DISTINCT FROM OLD.first_due_on
     OR NEW.rule_key IS DISTINCT FROM OLD.rule_key
     OR NEW.occasion_key IS DISTINCT FROM OLD.occasion_key
     OR NEW.rule_vars IS DISTINCT FROM OLD.rule_vars
     OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id THEN
    RAISE EXCEPTION 'customer_followup_frozen_field' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_followup_frozen_field' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF OLD.status <> 'open' AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR NEW.action IS DISTINCT FROM OLD.action
    OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.note IS DISTINCT FROM OLD.note
    OR NEW.due_on IS DISTINCT FROM OLD.due_on
    OR NEW.due_time IS DISTINCT FROM OLD.due_time
    OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
    OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
    OR NEW.closed_by IS DISTINCT FROM OLD.closed_by
    OR NEW.outcome IS DISTINCT FROM OLD.outcome) THEN
    RAISE EXCEPTION 'customer_followup_closed' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.customer_followups_guard() FROM PUBLIC, anon, authenticated;

-- 3. The one writer of program-made follow-ups ----------------------------------------
-- p_rows: a JSON array (at most 500) of
--   { customer_id, action, title, due_on, assigned_to, rule_key, occasion_key,
--     rule_vars, opportunity_id }.
-- A row is left out when its customer is not this store's, is deleted, merged
-- or banned, or is marked "Do not contact for sales", or when its opportunity
-- is no longer open. A person who is not staff of the store becomes nobody.
-- An occasion already made is left alone. Returns how many were added.
CREATE OR REPLACE FUNCTION public.clienteling_followups_auto_create(p_tenant UUID, p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n INTEGER;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'clienteling_auto_bad_rows' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_rows) > 500 THEN
    RAISE EXCEPTION 'clienteling_auto_too_many' USING ERRCODE = 'P0001';
  END IF;
  -- Switched off (or closed) since the job read the store: nothing is added.
  IF NOT EXISTS (SELECT 1 FROM tenants t
                  WHERE t.id = p_tenant AND t.has_clienteling AND t.is_active AND t.deleted_at IS NULL) THEN
    RETURN 0;
  END IF;

  PERFORM set_config('app.clienteling_auto', 'on', true);
  INSERT INTO customer_followups
    (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to,
     rule_key, occasion_key, rule_vars, opportunity_id, created_by)
  SELECT p_tenant, r.customer_id, r.action,
         COALESCE(NULLIF(left(btrim(r.title), 120), ''), r.rule_key),
         r.due_on, r.due_on,
         CASE WHEN r.assigned_to IS NOT NULL AND clienteling_is_staff(p_tenant, r.assigned_to)
              THEN r.assigned_to END,
         r.rule_key, r.occasion_key, r.rule_vars, r.opportunity_id, NULL
    FROM jsonb_to_recordset(p_rows) AS r(
           customer_id UUID, action TEXT, title TEXT, due_on DATE, assigned_to UUID,
           rule_key TEXT, occasion_key TEXT, rule_vars JSONB, opportunity_id UUID)
    JOIN customers c
      ON c.id = r.customer_id AND c.tenant_id = p_tenant
     AND c.deleted_at IS NULL AND c.merged_into_id IS NULL AND NOT c.is_banned
   WHERE NOT EXISTS (SELECT 1 FROM customer_preferences p
                      WHERE p.customer_id = r.customer_id AND p.tenant_id = p_tenant AND p.no_followups)
     AND (r.opportunity_id IS NULL OR EXISTS (
           SELECT 1 FROM customer_opportunities o
            WHERE o.id = r.opportunity_id AND o.tenant_id = p_tenant
              AND o.customer_id = r.customer_id AND o.closed_at IS NULL))
  ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.clienteling_auto', 'off', true);
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) TO service_role;

-- 4. Copy setup also copies the Sales CRM's setup ----------------------------------------
-- 0176's function (rule 51), plus clienteling_rules (by rule key) and the
-- ready-made messages (by title; a removed one never). Nothing else changed.
-- Variables stay v_src / v_dst: a one-letter name collides with a table alias.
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
--   clienteling_rules   by rule key              clienteling_snippets by title (0251)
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
  n_crm_rules INT := 0; n_snippets INT := 0;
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

  -- ── Sales CRM (0251): the automatic follow-ups' settings, then the ready-made messages ──
  INSERT INTO public.clienteling_rules (tenant_id, rule_key, is_enabled, offset_days, min_amount, updated_by)
  SELECT v_dst, s.rule_key, s.is_enabled, s.offset_days, s.min_amount, p_actor
    FROM public.clienteling_rules s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, rule_key)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days,
                min_amount = EXCLUDED.min_amount, updated_by = p_actor, updated_at = now();
  GET DIAGNOSTICS n_crm_rules = ROW_COUNT;

  UPDATE public.clienteling_snippets t
     SET body_en = s.body_en, body_es = s.body_es, is_active = s.is_active, updated_by = p_actor
    FROM public.clienteling_snippets s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND lower(btrim(t.title)) = lower(btrim(s.title));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n;
  INSERT INTO public.clienteling_snippets (tenant_id, title, body_en, body_es, is_active, created_by, updated_by)
  SELECT v_dst, s.title, s.body_en, s.body_es, s.is_active, p_actor, p_actor
    FROM public.clienteling_snippets s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.clienteling_snippets t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL
                        AND lower(btrim(t.title)) = lower(btrim(s.title)));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n_snippets + n;

  INSERT INTO public.audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (v_dst, p_actor, 'update', 'settings', v_dst, jsonb_build_object(
    'copied_setup_from', v_src, 'settings_columns', cardinality(v_cols),
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets));

  RETURN jsonb_build_object(
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) TO service_role;

-- 5. A won opportunity's layaway is a live layaway -------------------------------------
-- 0250's function (the LIVE body, md5 47520a56…), plus: won_layaway_id refuses a
-- deleted or cancelled layaway. Nothing else changed.
CREATE OR REPLACE FUNCTION public.customer_opportunities_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_opportunity_no_delete' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.stage IN ('won', 'lost') THEN
      RAISE EXCEPTION 'customer_opportunity_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id AND c.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'customer_opportunity_wrong_store' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'customer_opportunity_frozen_field' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      SELECT EXISTS (
        SELECT 1 FROM customers c
         WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
           AND c.tenant_id = OLD.tenant_id
      ) INTO v_merged;
      IF NOT v_merged THEN
        RAISE EXCEPTION 'customer_opportunity_frozen_field' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF OLD.stage IN ('won', 'lost') THEN
      IF NEW.stage IS DISTINCT FROM OLD.stage
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.kind IS DISTINCT FROM OLD.kind
         OR NEW.estimated_value IS DISTINCT FROM OLD.estimated_value
         OR NEW.expected_on IS DISTINCT FROM OLD.expected_on
         OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
         OR NEW.source IS DISTINCT FROM OLD.source
         OR NEW.details IS DISTINCT FROM OLD.details
         OR NEW.custom_quote_id IS DISTINCT FROM OLD.custom_quote_id
         OR NEW.won_sale_id IS DISTINCT FROM OLD.won_sale_id
         OR NEW.won_layaway_id IS DISTINCT FROM OLD.won_layaway_id
         OR NEW.lost_reason IS DISTINCT FROM OLD.lost_reason
         OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
         OR NEW.closed_by IS DISTINCT FROM OLD.closed_by THEN
        RAISE EXCEPTION 'customer_opportunity_closed' USING ERRCODE = 'P0001';
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    -- Open until now. Closing is stamped here; an open one is never stamped.
    IF NEW.stage IN ('won', 'lost') THEN
      NEW.closed_at := now();
      NEW.closed_by := NEW.updated_by;
    ELSE
      NEW.closed_at := NULL;
      NEW.closed_by := NULL;
    END IF;
  END IF;

  -- The owner is someone who can hold a customer at this store.
  IF NEW.owner_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.owner_id IS DISTINCT FROM OLD.owner_id)
     AND NOT clienteling_is_staff(NEW.tenant_id, NEW.owner_id) THEN
    RAISE EXCEPTION 'customer_opportunity_owner_not_staff' USING ERRCODE = 'P0001';
  END IF;

  -- A link points at THIS store's record of THIS customer.
  IF NEW.custom_quote_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.custom_quote_id IS DISTINCT FROM OLD.custom_quote_id)
     AND NOT EXISTS (SELECT 1 FROM custom_quotes q
                      WHERE q.id = NEW.custom_quote_id AND q.tenant_id = NEW.tenant_id
                        AND q.customer_id = NEW.customer_id) THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.won_sale_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.won_sale_id IS DISTINCT FROM OLD.won_sale_id)
     AND NOT EXISTS (SELECT 1 FROM sales s
                      WHERE s.id = NEW.won_sale_id AND s.tenant_id = NEW.tenant_id
                        AND s.customer_id = NEW.customer_id
                        AND s.deleted_at IS NULL AND s.voided_at IS NULL
                        -- A cancelled layaway (cash, store credit or moved, rule 47) leaves its
                        -- sale 'voided' with voided_at EMPTY: the status counts too (as 0249).
                        AND s.status <> 'voided') THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.won_layaway_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.won_layaway_id IS DISTINCT FROM OLD.won_layaway_id)
     AND NOT EXISTS (SELECT 1 FROM layaways l
                      WHERE l.id = NEW.won_layaway_id AND l.tenant_id = NEW.tenant_id
                        AND l.customer_id = NEW.customer_id
                        -- Not a deleted or cancelled layaway (rule 47; 0251). A cancel
                        -- stamps both status and cancelled_at: either one counts.
                        AND l.deleted_at IS NULL AND l.cancelled_at IS NULL
                        AND l.status <> 'cancelled') THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_opportunities_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
