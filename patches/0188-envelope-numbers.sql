-- 0188 — Envelope numbers for repair tickets, and a generator for repairs and
-- layaways (Eddy, 2026-12-02: "an extra control number … when doing a repair
-- envelope … if they don't have one generate a 4 digit number for them that
-- will increase automatically … and for layaways also").
--
-- 1. repair_tickets.tracking_number: the same field layaways got in 0181 —
--    the shop's own label for the envelope the pieces are in. Free text, up to
--    40 characters, trimmed; NULL = none. NOT unique (one customer's tickets
--    may share an envelope). Typed on New repair (a popup asks for it when it
--    is empty) or later on the ticket page; shown and searched on the Repair
--    list. Not money, not a legal record, never on the customer's page; not
--    covered by the ticket lock (repair_tickets_enforce_lock) on purpose.
--
-- 2. envelope_number_next(tenant): ONE counter for repairs AND layaways
--    (tenant_counters 'envelope'), so two generated envelopes in the same safe
--    never carry the same number. Always four digits: 0001 … 9999, then back
--    to 0001. A number is skipped while it is on an OPEN repair ticket (not
--    picked up / abandoned / voided) or an ACTIVE layaway, typed or generated
--    ("42" typed by hand blocks 0042). A number handed out and never saved is
--    simply not used — gaps are harmless.
--
-- No RLS policy is touched (rule 1). The column is written through the
-- existing repair_tickets RLS; every change is audited by the app.

-- ── 1. The column ────────────────────────────────────────────────────────────
ALTER TABLE public.repair_tickets
  ADD COLUMN IF NOT EXISTS tracking_number TEXT NULL;

ALTER TABLE public.repair_tickets
  DROP CONSTRAINT IF EXISTS repair_tickets_tracking_number_shape;
ALTER TABLE public.repair_tickets
  ADD CONSTRAINT repair_tickets_tracking_number_shape CHECK (
    tracking_number IS NULL
    OR (length(tracking_number) BETWEEN 1 AND 40 AND tracking_number = btrim(tracking_number))
  );

CREATE INDEX IF NOT EXISTS repair_tickets_tracking_number_idx
  ON public.repair_tickets (tenant_id, lower(tracking_number))
  WHERE tracking_number IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN public.repair_tickets.tracking_number IS
  'The shop''s own envelope / tracking number for the ticket. Free text, not unique, internal only.';

-- ── 2. The generator ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.envelope_number_in_use(p_tenant UUID, p_n INTEGER)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM repair_tickets r
     WHERE r.tenant_id = p_tenant
       AND r.deleted_at IS NULL
       AND r.status NOT IN ('picked_up', 'abandoned', 'voided')
       AND r.tracking_number ~ '^[0-9]{1,9}$'
       AND r.tracking_number::INTEGER = p_n
  ) OR EXISTS (
    SELECT 1 FROM layaways l
     WHERE l.tenant_id = p_tenant
       AND l.deleted_at IS NULL
       AND l.status = 'active'
       AND l.tracking_number ~ '^[0-9]{1,9}$'
       AND l.tracking_number::INTEGER = p_n
  );
$$;

REVOKE ALL ON FUNCTION public.envelope_number_in_use(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.envelope_number_in_use(UUID, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.envelope_number_next(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n     INTEGER;
  v_tries INTEGER := 0;
BEGIN
  -- Rule 53: a signed-in caller must be staff at this shop.
  IF auth.uid() IS NOT NULL AND NOT public.my_is_staff(p_tenant_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  LOOP
    v_tries := v_tries + 1;
    IF v_tries > 9999 THEN
      RAISE EXCEPTION 'envelope_numbers_exhausted';
    END IF;

    -- The row lock on the counter serializes two clerks asking at once.
    INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
    VALUES (p_tenant_id, 'envelope', 1)
    ON CONFLICT (tenant_id, counter_name) DO UPDATE
      SET last_value = CASE WHEN tenant_counters.last_value >= 9999 THEN 1
                            ELSE tenant_counters.last_value + 1 END,
          updated_at = NOW()
    RETURNING last_value INTO v_n;

    IF NOT public.envelope_number_in_use(p_tenant_id, v_n) THEN
      RETURN lpad(v_n::TEXT, 4, '0');
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.envelope_number_next(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.envelope_number_next(UUID) TO authenticated, service_role;
