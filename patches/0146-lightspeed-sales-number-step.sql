-- ───────────────────────────────────────────────────────────────────────────
-- 0146 — Lightspeed sales import: a sale number already taken steps to -2
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0145. Append-only.
--
-- Lightspeed has used the same receipt number on two days (1644 on
-- 2024-03-23 and 2024-03-29). The mapper keys each receipt by its day
-- (legacy_ref 'lightspeed:<register>:<receipt>:<YYYY-MM-DD>') and numbers a
-- repeat -2, -3 in date order — but only within the file it reads. A file
-- that does not go back to the beginning cannot see the earlier use, so
-- sales_import_lightspeed() now steps past a sale number another sale
-- already has instead of failing the whole batch on sales' unique number.
--
-- Same function, same grants (service_role only). No RLS change.
-- Rollback: re-run 0145's CREATE OR REPLACE FUNCTION sales_import_lightspeed.
-- ============================================================================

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
  v_number TEXT;
  v_n      INTEGER;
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

    -- A sale number already taken by another sale (a file that does not
    -- start at the beginning, so the mapper could not see the earlier use):
    -- step to -2, -3 ...
    v_number := s->>'sale_number';
    v_n := 1;
    WHILE EXISTS (
      SELECT 1 FROM public.sales
       WHERE tenant_id = p_tenant_id AND sale_number = v_number
         AND legacy_ref IS DISTINCT FROM s->>'legacy_ref'
    ) LOOP
      v_n := v_n + 1;
      v_number := (s->>'sale_number') || '-' || v_n;
    END LOOP;

    INSERT INTO public.sales (
      tenant_id, legacy_ref, sale_number, sale_kind, status, channel,
      subtotal, tax_amount, tax_rate, discount_amount, total, paid_total,
      counterparty_name, notes, is_locked,
      created_at, updated_at, completed_at, voided_at, void_reason
    ) VALUES (
      p_tenant_id, s->>'legacy_ref', v_number, (s->>'sale_kind')::sale_kind,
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

COMMENT ON COLUMN public.sales.legacy_ref IS
  'Old system''s record (''lightspeed:<register>:<receipt>:<YYYY-MM-DD>''). NULL = rung in Sol Pawn. '
  'Imported sales stay out of the drawer and market data and cannot be voided / returned here.';

REVOKE ALL ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_import_lightspeed(UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- END 0146-lightspeed-sales-number-step.sql
-- ============================================================================
