-- 0210 — Take items off an OPEN layaway (Eddy, 2026-12-09: "a layaway has 3
-- items but only 2 are going to get returned"; "payments stay on layaway").
--
-- layaway_remove_items(), one transaction:
--   * the chosen lines are soft-deleted from the layaway's sale (rule 2: never
--     hard-deleted) and their pieces go back in stock when asked;
--   * the sale is priced again on the lines that are LEFT: the cart discount
--     keeps its share (discount × left ÷ before), and the tax is figured the
--     way the sale was — 'shop' with the tax lines the sale KEPT in
--     tax_breakdown (never today's tax_rates: the customer was quoted those,
--     rule 20), 'flat' with sales.tax_rate, exempt = 0;
--   * the money already paid STAYS on the layaway. When it is now more than
--     the new total, the extra goes back to the customer (cash, card or
--     store credit) as a NEGATIVE layaway_payments row — the drawer reads it
--     like a cancellation refund (rule 24) — and the layaway is paid off
--     (sale_complete). Store credit = an 'issue_layaway' ledger row with
--     source 'layaway_item_return' / the removal's id (rule 19).
--   * every removal is a layaway_item_removals row (what was taken off, the
--     totals before and after, the refund): append-only, RLS on, NO policy.
--
-- p_dry = TRUE answers the same numbers and writes nothing: the screen's
-- preview is the database's own math, never a copy.
--
-- Refused: not active (layaway_not_active), no line / a line not on this
-- layaway / a credit line (remove_bad_items), a total below zero after it
-- (remove_total_negative), every item (remove_all_use_cancel — that is a
-- cancel, with its fee), extra paid but no refund method (remove_refund_method),
-- store credit without a customer / module (store_credit_no_customer /
-- store_credit_disabled), card refund amount not the extra (remove_refund_mismatch).
--
-- sales_tax_quote() is split in two so the SAME math runs on today's tax lines
-- (sale_create) and on the tax lines a sale kept (here): sales_tax_quote_lines()
-- takes the tax lines; sales_tax_quote() reads tax_rates and calls it. Its
-- results do not change (dry-run checked before this was applied).

-- ── 1. One tax computation, two sources of tax lines ───────────────────────
CREATE OR REPLACE FUNCTION public.sales_tax_quote_lines(p_lines jsonb, p_qty numeric[], p_net numeric[])
 RETURNS TABLE(o_tax numeric, o_rate numeric, o_line_tax numeric[], o_breakdown jsonb)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  n          INTEGER := COALESCE(array_length(p_net, 1), 0);
  v_raw      NUMERIC[];              -- unrounded tax of each line
  v_line     NUMERIC[];              -- the same, in cents
  v_part_raw NUMERIC[] := '{}';      -- unrounded tax of each tax line
  v_part_tax NUMERIC[] := '{}';      -- the same, in cents
  v_parts    JSONB := '[]'::jsonb;
  v_rate     NUMERIC := 0;
  v_sum      NUMERIC := 0;           -- unrounded tax of the whole sale
  v_tax      NUMERIC;
  v_base     NUMERIC;
  v_taxable  NUMERIC;
  v_fix      NUMERIC;
  v_at       INTEGER;
  r          RECORD;
  i          INTEGER;
BEGIN
  IF COALESCE(array_length(p_qty, 1), 0) <> n THEN
    RAISE EXCEPTION 'bad_tax_lines' USING ERRCODE = 'P0001';
  END IF;
  IF n > 0 THEN
    v_raw  := array_fill(0::numeric, ARRAY[n]);
    v_line := array_fill(0::numeric, ARRAY[n]);
  ELSE
    v_raw  := '{}';
    v_line := '{}';
  END IF;

  -- p_lines: [{name, level, rate, item_cap}] in the order they apply.
  FOR r IN
    SELECT e.x ->> 'name' AS name, e.x ->> 'level' AS level,
           (e.x ->> 'rate')::numeric AS rate, (e.x ->> 'item_cap')::numeric AS item_cap
      FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) WITH ORDINALITY AS e(x, ord)
     ORDER BY e.ord
  LOOP
    v_base := 0;
    FOR i IN 1..n LOOP
      v_taxable := GREATEST(0, COALESCE(p_net[i], 0));
      IF r.item_cap IS NOT NULL THEN
        v_taxable := LEAST(v_taxable, ROUND(r.item_cap * GREATEST(COALESCE(p_qty[i], 0), 0), 2));
      END IF;
      v_base   := v_base + v_taxable;
      v_raw[i] := v_raw[i] + v_taxable * r.rate;
    END LOOP;
    v_rate     := v_rate + r.rate;
    v_sum      := v_sum + v_base * r.rate;
    v_part_raw := v_part_raw || (v_base * r.rate);
    v_part_tax := v_part_tax || ROUND(v_base * r.rate, 2);
    v_parts    := v_parts || jsonb_build_object(
                    'name', r.name, 'level', r.level, 'rate', r.rate,
                    'item_cap', r.item_cap, 'taxable', v_base, 'tax', 0);
  END LOOP;

  -- One rounding, on the whole sale.
  v_tax := ROUND(v_sum, 2);

  -- The tax lines add up to it: a leftover cent goes to the largest.
  IF COALESCE(array_length(v_part_tax, 1), 0) > 0 THEN
    v_fix := v_tax - (SELECT SUM(x) FROM unnest(v_part_tax) AS x);
    IF v_fix <> 0 THEN
      SELECT u.ord INTO v_at
        FROM unnest(v_part_raw) WITH ORDINALITY AS u(x, ord)
       ORDER BY u.x DESC, u.ord ASC LIMIT 1;
      v_part_tax[v_at] := v_part_tax[v_at] + v_fix;
    END IF;
    FOR i IN 1..array_length(v_part_tax, 1) LOOP
      v_parts := jsonb_set(v_parts, ARRAY[(i - 1)::text, 'tax'], to_jsonb(v_part_tax[i]));
    END LOOP;
  END IF;

  -- So do the sale's lines.
  IF n > 0 THEN
    FOR i IN 1..n LOOP
      v_line[i] := ROUND(v_raw[i], 2);
    END LOOP;
    v_fix := v_tax - (SELECT SUM(x) FROM unnest(v_line) AS x);
    IF v_fix <> 0 THEN
      SELECT u.ord INTO v_at
        FROM unnest(v_raw) WITH ORDINALITY AS u(x, ord)
       ORDER BY u.x DESC, u.ord ASC LIMIT 1;
      v_line[v_at] := v_line[v_at] + v_fix;
    END IF;
  END IF;

  RETURN QUERY SELECT v_tax, v_rate, v_line, v_parts;
END;
$function$;

REVOKE ALL ON FUNCTION public.sales_tax_quote_lines(jsonb, numeric[], numeric[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_tax_quote_lines(jsonb, numeric[], numeric[]) TO service_role;

CREATE OR REPLACE FUNCTION public.sales_tax_quote(p_tenant_id uuid, p_qty numeric[], p_net numeric[])
 RETURNS TABLE(o_tax numeric, o_rate numeric, o_line_tax numeric[], o_breakdown jsonb)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lines JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', t.name, 'level', t.level,
                                               'rate', t.rate, 'item_cap', t.item_cap)
                            ORDER BY array_position(ARRAY['state', 'county', 'city', 'district', 'other'], t.level),
                                     t.created_at, t.id), '[]'::jsonb)
    INTO v_lines
    FROM tax_rates t
   WHERE t.tenant_id = p_tenant_id AND t.is_active AND t.deleted_at IS NULL;

  RETURN QUERY SELECT q.o_tax, q.o_rate, q.o_line_tax, q.o_breakdown
                 FROM sales_tax_quote_lines(v_lines, p_qty, p_net) q;
END;
$function$;

REVOKE ALL ON FUNCTION public.sales_tax_quote(uuid, numeric[], numeric[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_tax_quote(uuid, numeric[], numeric[]) TO service_role;

-- ── 2. The record of each removal ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.layaway_item_removals (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  layaway_id      UUID NOT NULL REFERENCES public.layaways(id),
  sale_id         UUID NOT NULL REFERENCES public.sales(id),
  sale_item_ids   UUID[] NOT NULL,
  reason          TEXT NOT NULL,
  restock         BOOLEAN NOT NULL,
  merchandise     NUMERIC(18,4) NOT NULL,   -- line totals taken off
  total_before    NUMERIC(18,4) NOT NULL,
  total_after     NUMERIC(18,4) NOT NULL,
  paid_before     NUMERIC(18,4) NOT NULL,
  refund          NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (refund >= 0),
  refund_method   TEXT CHECK (refund_method IN ('cash', 'card', 'store_credit')),
  refund_payment_id UUID REFERENCES public.layaway_payments(id),
  store_credit_event_id UUID,
  completed       BOOLEAN NOT NULL DEFAULT FALSE,
  performed_by    UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT layaway_item_removals_refund_method CHECK ((refund > 0) = (refund_method IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_layaway_item_removals_layaway
  ON public.layaway_item_removals (layaway_id, created_at);
ALTER TABLE public.layaway_item_removals ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.layaway_item_removals IS
  'Items taken off an open layaway (patches/0210). Written ONLY by layaway_remove_items(); append-only. RLS on, NO policy: service role after the permission check.';

CREATE OR REPLACE FUNCTION public.layaway_item_removals_block_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'layaway_item_removals_append_only' USING ERRCODE = 'P0001';
END;
$function$;
DROP TRIGGER IF EXISTS trg_layaway_item_removals_append_only ON public.layaway_item_removals;
CREATE TRIGGER trg_layaway_item_removals_append_only
  BEFORE UPDATE OR DELETE ON public.layaway_item_removals
  FOR EACH ROW EXECUTE FUNCTION public.layaway_item_removals_block_mutation();

-- ── 3. layaway_remove_items ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_remove_items(
  p_tenant_id uuid, p_user_id uuid, p_layaway_id uuid, p_sale_item_ids uuid[],
  p_reason text, p_restock boolean, p_refund_method text, p_dry boolean DEFAULT FALSE,
  p_card_refunded numeric DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lay       layaways%ROWTYPE;
  v_sale      sales%ROWTYPE;
  v_ids       UUID[];
  v_n_all     INTEGER;
  v_n_take    INTEGER;
  v_sub_old   NUMERIC(18,4);
  v_taken     NUMERIC(18,4);
  v_sub_new   NUMERIC(18,4);
  v_disc_new  NUMERIC(18,4);
  v_taxable   NUMERIC(18,4);
  v_tax_new   NUMERIC(18,4);
  v_total_new NUMERIC(18,4);
  v_paid      NUMERIC(18,4);
  v_refund    NUMERIC(18,4) := 0;
  v_balance   NUMERIC(18,4);
  v_mode      TEXT;
  v_lines     JSONB;
  v_qty       NUMERIC[];
  v_net       NUMERIC[];
  v_pos       UUID[];
  v_line_tax  NUMERIC[];
  v_breakdown JSONB;
  v_fix       NUMERIC;
  v_method    TEXT := NULLIF(btrim(COALESCE(p_refund_method, '')), '');
  v_reason    TEXT := btrim(COALESCE(p_reason, ''));
  v_removal   UUID := gen_random_uuid();
  v_pay_id    UUID;
  v_ev_id     UUID;
  v_done      BOOLEAN := FALSE;
  v_no        TEXT;
  i           INTEGER;
BEGIN
  SELECT * INTO v_lay FROM layaways
   WHERE id = p_layaway_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'layaway_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_lay.status <> 'active' THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_sale FROM sales WHERE id = v_lay.sale_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF v_sale.status <> 'open' OR v_sale.is_locked THEN
    RAISE EXCEPTION 'layaway_not_active' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_sale_item_ids) AS x WHERE x IS NOT NULL;
  IF v_ids IS NULL THEN
    RAISE EXCEPTION 'remove_bad_items' USING ERRCODE = 'P0001';
  END IF;
  -- An ITEM is a line with a positive quantity. A layaway moved from
  -- Lightspeed (rule 40) also carries its credit / return lines (negative
  -- quantity): they are never taken off alone, and stay with what is left.
  SELECT COUNT(*) FILTER (WHERE quantity > 0),
         COUNT(*) FILTER (WHERE id = ANY (v_ids) AND quantity > 0),
         COALESCE(SUM(line_total), 0), COALESCE(SUM(line_total) FILTER (WHERE id = ANY (v_ids)), 0)
    INTO v_n_all, v_n_take, v_sub_old, v_taken
    FROM sale_items
   WHERE sale_id = v_sale.id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF v_n_take <> array_length(v_ids, 1) THEN
    RAISE EXCEPTION 'remove_bad_items' USING ERRCODE = 'P0001';
  END IF;
  IF v_n_take >= v_n_all THEN
    RAISE EXCEPTION 'remove_all_use_cancel' USING ERRCODE = 'P0001';
  END IF;

  -- The sale again, on the lines that are left.
  v_sub_new  := v_sub_old - v_taken;
  IF v_sub_new < 0 THEN
    -- A credit line bigger than the items left: that is a cancel.
    RAISE EXCEPTION 'remove_total_negative' USING ERRCODE = 'P0001';
  END IF;
  v_disc_new := CASE WHEN v_sub_old > 0
                     THEN ROUND(LEAST(COALESCE(v_sale.discount_amount, 0), v_sub_old) * v_sub_new / v_sub_old, 2)
                     ELSE 0 END;
  v_taxable  := GREATEST(0, v_sub_new - v_disc_new);
  v_mode := CASE WHEN v_sale.tax_exempt THEN 'exempt'
                 WHEN v_sale.tax_breakdown IS NOT NULL THEN 'shop'
                 ELSE 'flat' END;

  IF v_mode = 'shop' THEN
    -- Spread the discount over the lines left, to the cent (as sale_create).
    SELECT array_agg(id ORDER BY position, id), array_agg(quantity ORDER BY position, id),
           array_agg(line_total - CASE WHEN v_sub_new > 0
                                       THEN ROUND(LEAST(v_disc_new, v_sub_new) * line_total / v_sub_new, 2)
                                       ELSE 0 END ORDER BY position, id)
      INTO v_pos, v_qty, v_net
      FROM sale_items
     WHERE sale_id = v_sale.id AND tenant_id = p_tenant_id AND deleted_at IS NULL
       AND NOT (id = ANY (v_ids));
    v_fix := v_taxable - (SELECT COALESCE(SUM(x), 0) FROM unnest(v_net) AS x);
    IF v_fix <> 0 THEN
      SELECT u.ord INTO i
        FROM unnest(v_net) WITH ORDINALITY AS u(x, ord)
       ORDER BY u.x DESC, u.ord ASC LIMIT 1;
      v_net[i] := GREATEST(0, v_net[i] + v_fix);
    END IF;
    -- The tax lines the sale KEPT (rule 20), never today's.
    SELECT COALESCE(jsonb_agg(jsonb_build_object('name', e.x -> 'name', 'level', e.x -> 'level',
                                                 'rate', e.x -> 'rate', 'item_cap', e.x -> 'item_cap')
                              ORDER BY e.ord), '[]'::jsonb)
      INTO v_lines
      FROM jsonb_array_elements(v_sale.tax_breakdown) WITH ORDINALITY AS e(x, ord);
    SELECT q.o_tax, q.o_line_tax, q.o_breakdown INTO v_tax_new, v_line_tax, v_breakdown
      FROM sales_tax_quote_lines(v_lines, v_qty, v_net) q;
  ELSIF v_mode = 'exempt' THEN
    v_tax_new := 0;
  ELSE
    v_tax_new := ROUND(v_taxable * COALESCE(v_sale.tax_rate, 0), 2);
  END IF;
  v_total_new := v_taxable + v_tax_new;

  v_paid   := ROUND(v_lay.paid_total, 2);
  v_refund := GREATEST(0, v_paid - ROUND(v_total_new, 2));
  v_balance := GREATEST(0, ROUND(v_total_new, 2) - (v_paid - v_refund));

  IF p_dry THEN
    RETURN jsonb_build_object(
      'merchandise', v_taken, 'subtotal_after', v_sub_new,
      'discount_before', COALESCE(v_sale.discount_amount, 0), 'discount_after', v_disc_new,
      'tax_before', v_sale.tax_amount, 'tax_after', v_tax_new,
      'total_before', v_sale.total, 'total_after', v_total_new,
      'paid', v_paid, 'refund', v_refund, 'balance_after', v_balance,
      'completes', v_balance <= 0);
  END IF;

  IF length(v_reason) < 1 THEN
    RAISE EXCEPTION 'void_reason_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_refund > 0 THEN
    IF v_method IS NULL OR v_method NOT IN ('cash', 'card', 'store_credit') THEN
      RAISE EXCEPTION 'remove_refund_method' USING ERRCODE = 'P0001';
    END IF;
    IF v_method = 'card' AND ROUND(COALESCE(p_card_refunded, -1), 2) <> v_refund THEN
      RAISE EXCEPTION 'remove_refund_mismatch' USING ERRCODE = 'P0001';
    END IF;
    IF v_method = 'store_credit' THEN
      IF v_lay.customer_id IS NULL THEN
        RAISE EXCEPTION 'store_credit_no_customer' USING ERRCODE = 'P0001';
      END IF;
      IF NOT COALESCE((SELECT store_credit_enabled FROM settings WHERE tenant_id = p_tenant_id), FALSE) THEN
        RAISE EXCEPTION 'store_credit_disabled' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  ELSE
    v_method := NULL;
  END IF;

  -- The lines leave the sale (soft delete), their pieces go back in stock.
  UPDATE sale_items SET deleted_at = NOW()
   WHERE sale_id = v_sale.id AND tenant_id = p_tenant_id AND id = ANY (v_ids) AND deleted_at IS NULL;
  IF COALESCE(p_restock, FALSE) THEN
    UPDATE inventory_items it
       SET status = 'available', updated_by = p_user_id
      FROM sale_items si
     WHERE si.id = ANY (v_ids) AND si.sale_id = v_sale.id
       AND it.id = si.inventory_item_id AND it.tenant_id = p_tenant_id
       AND it.status = 'held';
  END IF;
  IF v_mode = 'shop' THEN
    FOR i IN 1..COALESCE(array_length(v_pos, 1), 0) LOOP
      UPDATE sale_items SET tax_amount = v_line_tax[i] WHERE id = v_pos[i];
    END LOOP;
  END IF;

  UPDATE sales
     SET subtotal = v_sub_new, discount_amount = v_disc_new, tax_amount = v_tax_new,
         total = v_total_new,
         tax_breakdown = CASE WHEN v_mode = 'shop' THEN v_breakdown ELSE tax_breakdown END,
         paid_total = paid_total - v_refund, updated_by = p_user_id
   WHERE id = v_sale.id;

  SELECT COALESCE(NULLIF(v_lay.layaway_number, ''), v_sale.sale_number, '') INTO v_no;

  IF v_refund > 0 THEN
    IF v_method = 'store_credit' THEN
      PERFORM 1 FROM customers WHERE id = v_lay.customer_id AND tenant_id = p_tenant_id FOR UPDATE;
      PERFORM set_config('app.layaway_to_credit', 'on', true);
    END IF;
    INSERT INTO layaway_payments (
      layaway_id, tenant_id, amount, payment_method, card_present_status, notes, performed_by
    ) VALUES (
      v_lay.id, p_tenant_id, -v_refund, v_method::payment_method, 'not_used',
      'item_return_refund', p_user_id
    )
    RETURNING id INTO v_pay_id;
    IF v_method = 'store_credit' THEN
      PERFORM set_config('app.layaway_to_credit', 'off', true);
      INSERT INTO store_credit_events (
        tenant_id, customer_id, kind, amount_delta, source_kind, source_id, reason, performed_by
      ) VALUES (
        p_tenant_id, v_lay.customer_id, 'issue_layaway', v_refund, 'layaway_item_return', v_removal,
        'Layaway ' || v_no || ' item returned', p_user_id
      )
      RETURNING id INTO v_ev_id;
    END IF;
  END IF;

  UPDATE layaways
     SET total_due = v_total_new,
         paid_total = paid_total - v_refund,
         balance_remaining = GREATEST(0, ROUND(v_total_new, 2) - (paid_total - v_refund)),
         updated_by = p_user_id
   WHERE id = v_lay.id
   RETURNING * INTO v_lay;

  IF v_lay.balance_remaining <= 0 THEN
    PERFORM sale_complete(p_tenant_id, v_sale.id, p_user_id);
    v_done := TRUE;
  END IF;

  INSERT INTO layaway_item_removals (
    id, tenant_id, layaway_id, sale_id, sale_item_ids, reason, restock, merchandise,
    total_before, total_after, paid_before, refund, refund_method, refund_payment_id,
    store_credit_event_id, completed, performed_by
  ) VALUES (
    v_removal, p_tenant_id, v_lay.id, v_sale.id, v_ids, v_reason, COALESCE(p_restock, FALSE), v_taken,
    v_sale.total, v_total_new, v_paid, v_refund, v_method, v_pay_id,
    v_ev_id, v_done, p_user_id
  );

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'layaway_remove_items', 'layaways', v_lay.id,
          jsonb_build_object('removal_id', v_removal, 'sale_item_ids', to_jsonb(v_ids),
                             'reason', v_reason, 'restock', COALESCE(p_restock, FALSE),
                             'merchandise', v_taken, 'total_before', v_sale.total, 'total_after', v_total_new,
                             'tax_before', v_sale.tax_amount, 'tax_after', v_tax_new,
                             'paid_before', v_paid, 'refund', v_refund, 'refund_method', v_method,
                             'refund_payment_id', v_pay_id, 'store_credit_event_id', v_ev_id,
                             'completed', v_done));

  RETURN jsonb_build_object(
    'removal_id', v_removal, 'merchandise', v_taken,
    'total_before', v_sale.total, 'total_after', v_total_new,
    'paid', v_paid, 'refund', v_refund, 'refund_method', v_method,
    'balance_after', CASE WHEN v_done THEN 0 ELSE v_lay.balance_remaining END,
    'completes', v_done, 'customer_id', v_lay.customer_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.layaway_remove_items(uuid, uuid, uuid, uuid[], text, boolean, text, boolean, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_remove_items(uuid, uuid, uuid, uuid[], text, boolean, text, boolean, numeric) TO service_role;
