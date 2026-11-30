-- ───────────────────────────────────────────────────────────────────────────
-- 0145 — Lightspeed sales history import (Eddy, 2026-11-30: "create a sales
--        import tool for Lightspeed sales like the inventory one")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0144. Append-only.
--
-- The Sales import (/pos/sales/import → /api/imports/sales) loads the
-- Lightspeed Retail (X-Series) sales export as ordinary, LOCKED sales — like
-- an imported loan (rule 22), an imported sale remembers where it came from:
--
--   sales.legacy_ref           'lightspeed:<register>:<receipt>'
--   sale_payments.legacy_ref   '<sale legacy_ref>:pay:<n>'
--
-- NULL = written in Sol Pawn. What an imported sale is kept out of:
--   * the drawer (loadDrawerCash / the POS open-drawer card filter on
--     legacy_ref IS NULL): that cash went into Lightspeed's drawer;
--   * the market data warehouse (this patch): Lightspeed lines carry no item
--     facts (no category / metal / weight) — they are not market prices;
--   * void / return in Sol Pawn (the app refuses): the sale lives in
--     Lightspeed; a void there is mirrored by the next import.
-- It DOES count in the sales and sales-tax reports: it is the shop's sales.
--
-- A Lightspeed refund is a sale with negative lines and a NEGATIVE payment
-- (the money handed back). sale_payments.amount stays > 0 for everything
-- written in Sol Pawn; only an imported payment may be negative.
--
-- Writes: ONLY sales_import_lightspeed() (service_role, after the route's
-- role check). Re-running skips every legacy_ref already there.
--
-- No RLS policy touched.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.sales_import_lightspeed(uuid, jsonb);
--   DROP TRIGGER IF EXISTS trg_sales_legacy_ref_write_once ON public.sales;
--   DROP FUNCTION IF EXISTS public.sales_legacy_ref_write_once();
--   ALTER TABLE sale_payments DROP CONSTRAINT sale_payments_amount_check,
--     ADD CONSTRAINT sale_payments_amount_check CHECK (amount > 0);
--   DROP INDEX IF EXISTS uq_sales_legacy_ref;
--   ALTER TABLE sale_payments DROP COLUMN IF EXISTS legacy_ref;
--   ALTER TABLE sales DROP COLUMN IF EXISTS legacy_ref;
--   (and 0133's market_data_sale_trg body)
-- ============================================================================

ALTER TABLE public.sales         ADD COLUMN IF NOT EXISTS legacy_ref TEXT;
ALTER TABLE public.sale_payments ADD COLUMN IF NOT EXISTS legacy_ref TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_legacy_ref
  ON public.sales (tenant_id, legacy_ref)
  WHERE legacy_ref IS NOT NULL;

COMMENT ON COLUMN public.sales.legacy_ref IS
  'Old system''s record (''lightspeed:<register>:<receipt>''). NULL = rung in Sol Pawn. '
  'Imported sales stay out of the drawer and market data and cannot be voided / returned here.';
COMMENT ON COLUMN public.sale_payments.legacy_ref IS
  'Old system''s payment (''<sale legacy_ref>:pay:<n>''). NULL = taken in Sol Pawn. '
  'Only an imported payment may be negative (a Lightspeed refund).';

-- ── An imported payment may be a refund (negative); never zero ────────────
ALTER TABLE public.sale_payments DROP CONSTRAINT IF EXISTS sale_payments_amount_check;
ALTER TABLE public.sale_payments ADD CONSTRAINT sale_payments_amount_check
  CHECK (amount > 0 OR (legacy_ref IS NOT NULL AND amount <> 0));

-- ── legacy_ref is written once, at insert ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.sales_legacy_ref_write_once()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.legacy_ref IS DISTINCT FROM OLD.legacy_ref THEN
    RAISE EXCEPTION 'sales.legacy_ref cannot change (sale %).', OLD.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_legacy_ref_write_once ON public.sales;
CREATE TRIGGER trg_sales_legacy_ref_write_once
  BEFORE UPDATE OF legacy_ref ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.sales_legacy_ref_write_once();

-- ── Market data: imported sales are not market prices ─────────────────────
-- 0133's body, with the legacy_ref early return first.
CREATE OR REPLACE FUNCTION public.market_data_sale_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v RECORD;
BEGIN
  -- Imported (Lightspeed) history: no item facts, never a data point.
  IF NEW.legacy_ref IS NOT NULL THEN RETURN NEW; END IF;

  -- Undone: voided, or every item came back.
  IF TG_OP = 'UPDATE' AND NEW.status IN ('voided', 'fully_returned')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    DELETE FROM public.market_data_points
     WHERE source_table = 'sales'
       AND source_row_id IN (SELECT id FROM public.sale_items WHERE sale_id = NEW.id);
    RETURN NEW;
  END IF;

  IF NEW.status <> 'completed' OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.sale_kind NOT IN ('retail', 'layaway') THEN RETURN NEW; END IF;

  FOR v IN
    SELECT si.id,
           CASE WHEN si.quantity IS NULL OR si.quantity <= 0 THEN si.unit_price
                ELSE ROUND(COALESCE(si.line_total, si.unit_price * si.quantity) / si.quantity, 4)
           END AS amount,
           si.description AS line_description,
           ii.description AS inv_description,
           ii.category, ii.metal, ii.karat, ii.weight_grams, ii.list_price
      FROM public.sale_items si
      LEFT JOIN public.inventory_items ii ON ii.id = si.inventory_item_id
     WHERE si.sale_id = NEW.id AND si.deleted_at IS NULL
  LOOP
    PERFORM public.write_market_data_point(
      NEW.tenant_id, 'sales', v.id, 'sale', v.amount,
      COALESCE(NEW.completed_at, NEW.created_at)::date,
      v.category, COALESCE(v.inv_description, v.line_description),
      v.metal, v.karat, v.weight_grams, v.list_price);
  END LOOP;
  RETURN NEW;
END;
$$;

-- ── The importer: one batch of sales, each with its lines and payments ────
-- p_sales: [{ legacy_ref, sale_number, sale_kind, status, channel,
--   subtotal, tax_amount, tax_rate, total, paid_total, counterparty_name,
--   notes, created_at, completed_at, voided_at, void_reason,
--   items: [{ position, description, quantity, unit_price, line_discount,
--             line_total, tax_amount }],
--   payments: [{ legacy_ref, amount, payment_method, notes, occurred_at }] }]
-- A sale whose legacy_ref is already there is skipped WITH its lines and
-- payments. One call = one transaction. Returns how many sales were added.
CREATE OR REPLACE FUNCTION public.sales_import_lightspeed(p_tenant_id UUID, p_sales JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  s        JSONB;
  v_id     UUID;
  v_added  INTEGER := 0;
BEGIN
  IF p_tenant_id IS NULL OR jsonb_typeof(p_sales) <> 'array' THEN
    RAISE EXCEPTION 'sales_import_lightspeed: tenant and an array of sales are required';
  END IF;

  FOR s IN SELECT value FROM jsonb_array_elements(p_sales) LOOP
    IF COALESCE(s->>'legacy_ref', '') NOT LIKE 'lightspeed:%' THEN
      RAISE EXCEPTION 'sales_import_lightspeed: bad legacy_ref %', s->>'legacy_ref';
    END IF;
    IF (s->>'status') NOT IN ('completed', 'voided') THEN
      RAISE EXCEPTION 'sales_import_lightspeed: only completed or voided sales are imported (%)', s->>'legacy_ref';
    END IF;

    INSERT INTO public.sales (
      tenant_id, legacy_ref, sale_number, sale_kind, status, channel,
      subtotal, tax_amount, tax_rate, discount_amount, total, paid_total,
      counterparty_name, notes, is_locked,
      created_at, updated_at, completed_at, voided_at, void_reason
    ) VALUES (
      p_tenant_id, s->>'legacy_ref', s->>'sale_number', (s->>'sale_kind')::sale_kind,
      (s->>'status')::sale_status, s->>'channel',
      (s->>'subtotal')::NUMERIC, (s->>'tax_amount')::NUMERIC, (s->>'tax_rate')::NUMERIC, 0,
      (s->>'total')::NUMERIC, (s->>'paid_total')::NUMERIC,
      NULLIF(s->>'counterparty_name', ''), NULLIF(s->>'notes', ''), TRUE,
      (s->>'created_at')::TIMESTAMPTZ, (s->>'created_at')::TIMESTAMPTZ,
      (s->>'completed_at')::TIMESTAMPTZ, (s->>'voided_at')::TIMESTAMPTZ,
      NULLIF(s->>'void_reason', '')
    )
    ON CONFLICT (tenant_id, legacy_ref) WHERE legacy_ref IS NOT NULL DO NOTHING
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN CONTINUE; END IF;
    v_added := v_added + 1;

    INSERT INTO public.sale_items (
      sale_id, tenant_id, description, quantity, unit_price, line_discount,
      line_total, tax_amount, position, created_at, updated_at
    )
    SELECT v_id, p_tenant_id, i.description, i.quantity, i.unit_price, i.line_discount,
           i.line_total, i.tax_amount, i.position,
           (s->>'created_at')::TIMESTAMPTZ, (s->>'created_at')::TIMESTAMPTZ
      FROM jsonb_to_recordset(COALESCE(s->'items', '[]'::JSONB)) AS i(
        position INTEGER, description TEXT, quantity NUMERIC, unit_price NUMERIC,
        line_discount NUMERIC, line_total NUMERIC, tax_amount NUMERIC);

    INSERT INTO public.sale_payments (
      sale_id, tenant_id, legacy_ref, amount, payment_method, notes,
      occurred_at, created_at, updated_at
    )
    SELECT v_id, p_tenant_id, p.legacy_ref, p.amount, p.payment_method::payment_method,
           NULLIF(p.notes, ''), p.occurred_at, p.occurred_at, p.occurred_at
      FROM jsonb_to_recordset(COALESCE(s->'payments', '[]'::JSONB)) AS p(
        legacy_ref TEXT, amount NUMERIC, payment_method TEXT, notes TEXT, occurred_at TIMESTAMPTZ);
  END LOOP;

  RETURN v_added;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- END 0145-lightspeed-sales-import.sql
-- ============================================================================
