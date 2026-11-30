-- ───────────────────────────────────────────────────────────────────────────
-- 0148 — Lightspeed import: open layaways move to Sol Pawn as LIVE layaways
--        (Eddy, 2026-11-30: "Move them to Sol Pawn now" / "we need to import
--        the layaways in the import")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0147. Append-only.
--
-- The sales import (rule 40) left Lightspeed's OPEN layaways (status LAYBY)
-- out. They now come in as ordinary active layaways the customer keeps
-- paying in Sol Pawn:
--
--   sales             sale_kind 'layaway', status 'open', NOT locked (it
--                     completes through layaway_add_payment → sale_complete
--                     like any layaway), legacy_ref = the Lightspeed receipt
--   sale_items        the Lightspeed lines (never inventory)
--   sale_payments     the payments taken IN LIGHTSPEED, legacy_ref set —
--   layaway_payments  out of the drawer (that cash is in Lightspeed's)
--   layaways          customer, total, paid so far, balance, the shop's
--                     default layaway terms counted from the day it was
--                     opened in Lightspeed
--   customers         the Sol Pawn customer the importer matched, else one
--                     created from the Lightspeed name, legacy_ref
--                     'lightspeed:customer:<code>' (found again on a re-run)
--
-- A layaway already paid in full in Lightspeed completes on import.
-- Payments taken in Sol Pawn afterwards go through layaway_add_payment as
-- always (no legacy_ref: they ARE drawer cash).
--
-- layaway_payments.legacy_ref is new: the drawer reads negative
-- layaway_payments as cancellation refunds and must skip an imported one.
--
-- Writes: ONLY layaways_import_lightspeed() (service_role, after the route's
-- role check). Re-running skips a receipt already there.
-- No RLS policy touched.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.layaways_import_lightspeed(uuid, uuid, jsonb);
--   ALTER TABLE layaway_payments DROP COLUMN IF EXISTS legacy_ref;
-- ============================================================================

ALTER TABLE public.layaway_payments ADD COLUMN IF NOT EXISTS legacy_ref TEXT;
COMMENT ON COLUMN public.layaway_payments.legacy_ref IS
  'Old system''s payment (''<sale legacy_ref>:pay:<n>''): taken in Lightspeed before the layaway moved here. '
  'NULL = taken in Sol Pawn. Never drawer cash.';

-- p_layaways: [{ legacy_ref, sale_number, created_at, subtotal, tax_amount,
--   tax_rate, total, notes,
--   customer: { id } | { legacy_ref, first_name, last_name, notes },
--   items: [...as sales_import_lightspeed],
--   payments: [{ legacy_ref, amount, payment_method, notes, occurred_at }],
--   terms: { schedule_kind, first_payment_due, final_due_date,
--            cancellation_fee_pct } }]
CREATE OR REPLACE FUNCTION public.layaways_import_lightspeed(
  p_tenant_id UUID,
  p_actor     UUID,
  p_layaways  JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  l          JSONB;
  v_cust     UUID;
  v_sale     UUID;
  v_lay      UUID;
  v_number   TEXT;
  v_n        INTEGER;
  v_paid     NUMERIC(18,4);
  v_total    NUMERIC(18,4);
  v_down     NUMERIC(18,4);
  v_added    INTEGER := 0;
  p          RECORD;
BEGIN
  IF p_tenant_id IS NULL OR jsonb_typeof(p_layaways) <> 'array' THEN
    RAISE EXCEPTION 'layaways_import_lightspeed: tenant and an array of layaways are required';
  END IF;

  FOR l IN SELECT value FROM jsonb_array_elements(p_layaways) LOOP
    IF COALESCE(l->>'legacy_ref', '') NOT LIKE 'lightspeed:%' THEN
      RAISE EXCEPTION 'layaways_import_lightspeed: bad legacy_ref %', l->>'legacy_ref';
    END IF;
    IF EXISTS (SELECT 1 FROM sales WHERE tenant_id = p_tenant_id AND legacy_ref = l->>'legacy_ref') THEN
      CONTINUE;
    END IF;

    -- The customer: the one the importer matched (this shop's), else the one
    -- an earlier run created for this Lightspeed customer, else a new one.
    v_cust := NULL;
    IF l->'customer'->>'id' IS NOT NULL THEN
      SELECT id INTO v_cust FROM customers
       WHERE id = (l->'customer'->>'id')::UUID AND tenant_id = p_tenant_id AND deleted_at IS NULL;
      IF v_cust IS NULL THEN
        RAISE EXCEPTION 'layaways_import_lightspeed: customer % is not this shop''s', l->'customer'->>'id';
      END IF;
    ELSE
      SELECT id INTO v_cust FROM customers
       WHERE tenant_id = p_tenant_id AND legacy_ref = l->'customer'->>'legacy_ref' AND deleted_at IS NULL;
      IF v_cust IS NULL THEN
        INSERT INTO customers (tenant_id, first_name, last_name, legacy_ref, import_source, notes, created_by, updated_by)
        VALUES (p_tenant_id, l->'customer'->>'first_name', l->'customer'->>'last_name',
                l->'customer'->>'legacy_ref', 'lightspeed', NULLIF(l->'customer'->>'notes', ''), p_actor, p_actor)
        RETURNING id INTO v_cust;
      END IF;
    END IF;

    -- Sale number: the receipt number, stepping past one already taken.
    v_number := l->>'sale_number';
    v_n := 1;
    WHILE EXISTS (SELECT 1 FROM sales WHERE tenant_id = p_tenant_id AND sale_number = v_number) LOOP
      v_n := v_n + 1;
      v_number := (l->>'sale_number') || '-' || v_n;
    END LOOP;

    v_total := (l->>'total')::NUMERIC;
    SELECT COALESCE(SUM(x.amount), 0) INTO v_paid
      FROM jsonb_to_recordset(COALESCE(l->'payments', '[]'::JSONB)) AS x(amount NUMERIC);

    INSERT INTO sales (
      tenant_id, legacy_ref, sale_number, sale_kind, status, channel, customer_id,
      subtotal, tax_amount, tax_rate, discount_amount, total, paid_total,
      notes, is_locked, created_at, updated_at, created_by, updated_by
    ) VALUES (
      p_tenant_id, l->>'legacy_ref', v_number, 'layaway', 'open', 'counter', v_cust,
      (l->>'subtotal')::NUMERIC, (l->>'tax_amount')::NUMERIC, (l->>'tax_rate')::NUMERIC, 0,
      v_total, v_paid, NULLIF(l->>'notes', ''), FALSE,
      (l->>'created_at')::TIMESTAMPTZ, (l->>'created_at')::TIMESTAMPTZ, p_actor, p_actor
    )
    RETURNING id INTO v_sale;

    INSERT INTO sale_items (
      sale_id, tenant_id, description, quantity, unit_price, line_discount,
      line_total, tax_amount, position, created_at, updated_at
    )
    SELECT v_sale, p_tenant_id, i.description, i.quantity, i.unit_price, i.line_discount,
           i.line_total, i.tax_amount, i.position,
           (l->>'created_at')::TIMESTAMPTZ, (l->>'created_at')::TIMESTAMPTZ
      FROM jsonb_to_recordset(COALESCE(l->'items', '[]'::JSONB)) AS i(
        position INTEGER, description TEXT, quantity NUMERIC, unit_price NUMERIC,
        line_discount NUMERIC, line_total NUMERIC, tax_amount NUMERIC);

    SELECT x.amount INTO v_down
      FROM jsonb_to_recordset(COALESCE(l->'payments', '[]'::JSONB)) AS x(amount NUMERIC, occurred_at TIMESTAMPTZ)
     ORDER BY x.occurred_at LIMIT 1;

    INSERT INTO layaways (
      tenant_id, sale_id, customer_id, status, total_due, paid_total, balance_remaining,
      schedule_kind, down_payment, first_payment_due, final_due_date, cancellation_fee_pct,
      notes, created_at, updated_at, created_by, updated_by
    ) VALUES (
      p_tenant_id, v_sale, v_cust, 'active', v_total, v_paid,
      GREATEST(0, ROUND(v_total, 2) - v_paid),
      COALESCE(l->'terms'->>'schedule_kind', 'custom'), GREATEST(0, COALESCE(v_down, 0)),
      (l->'terms'->>'first_payment_due')::DATE, (l->'terms'->>'final_due_date')::DATE,
      COALESCE((l->'terms'->>'cancellation_fee_pct')::NUMERIC, 0),
      NULLIF(l->>'notes', ''),
      (l->>'created_at')::TIMESTAMPTZ, (l->>'created_at')::TIMESTAMPTZ, p_actor, p_actor
    )
    RETURNING id INTO v_lay;

    FOR p IN
      SELECT * FROM jsonb_to_recordset(COALESCE(l->'payments', '[]'::JSONB)) AS x(
        legacy_ref TEXT, amount NUMERIC, payment_method TEXT, notes TEXT, occurred_at TIMESTAMPTZ)
    LOOP
      INSERT INTO sale_payments (sale_id, tenant_id, legacy_ref, amount, payment_method, notes, occurred_at, created_at, updated_at)
      VALUES (v_sale, p_tenant_id, p.legacy_ref, p.amount, p.payment_method::payment_method,
              NULLIF(p.notes, ''), p.occurred_at, p.occurred_at, p.occurred_at);
      INSERT INTO layaway_payments (layaway_id, tenant_id, legacy_ref, amount, payment_method, notes, occurred_at, created_at, updated_at)
      VALUES (v_lay, p_tenant_id, p.legacy_ref, p.amount, p.payment_method::payment_method,
              NULLIF(p.notes, ''), p.occurred_at, p.occurred_at, p.occurred_at);
    END LOOP;

    -- Paid in full in Lightspeed but still open there: complete it now.
    IF ROUND(v_total, 2) - v_paid <= 0 THEN
      PERFORM sale_complete(p_tenant_id, v_sale, p_actor);
    END IF;

    v_added := v_added + 1;
  END LOOP;

  RETURN v_added;
END;
$$;

REVOKE ALL ON FUNCTION public.layaways_import_lightspeed(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaways_import_lightspeed(UUID, UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- END 0148-lightspeed-open-layaways.sql
-- ============================================================================
