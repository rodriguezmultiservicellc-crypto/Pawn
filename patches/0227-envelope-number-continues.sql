-- 0227 — "Give me the next number" continues the shop's OWN envelope numbers
-- (Eddy, 2026-12-10: typed 41133 on a repair, asked for the next number and
-- got 2).
--
-- 0188 gave the generator its own four-digit counter (0001 … 9999, then back
-- to 0001) that never looked at the numbers typed by hand. Eddy's Jewelers'
-- envelopes are one running sequence across repairs and layaways, already
-- past 41,000 (up to 8 digits). So the next number is now:
--
--   one more than the HIGHER of the counter and the highest number ever
--   written on an envelope here — repair tickets, layaways and repair drafts,
--   any status, typed or generated (whole numbers of up to 8 digits; text
--   like "A-12" is ignored) — skipping a number still in use
--   (envelope_number_in_use, 0209). It never wraps; at least four digits
--   (0002 stays 0002), up to 99999999.
--
-- A mistyped huge number moves the sequence on with it: fix the envelope on
-- the ticket / layaway, then the counter (tenant_counters 'envelope') by hand.
-- No RLS policy is touched (rule 1).

CREATE OR REPLACE FUNCTION public.envelope_number_highest(p_tenant UUID)
RETURNS BIGINT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT GREATEST(
    COALESCE((SELECT max(r.tracking_number::BIGINT) FROM repair_tickets r
               WHERE r.tenant_id = p_tenant AND r.deleted_at IS NULL
                 AND r.tracking_number ~ '^[0-9]{1,8}$'), 0),
    COALESCE((SELECT max(l.tracking_number::BIGINT) FROM layaways l
               WHERE l.tenant_id = p_tenant AND l.deleted_at IS NULL
                 AND l.tracking_number ~ '^[0-9]{1,8}$'), 0),
    COALESCE((SELECT max((d.payload->>'tracking_number')::BIGINT) FROM repair_drafts d
               WHERE d.tenant_id = p_tenant AND d.deleted_at IS NULL
                 AND (d.payload->>'tracking_number') ~ '^[0-9]{1,8}$'), 0)
  );
$$;

REVOKE ALL ON FUNCTION public.envelope_number_highest(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.envelope_number_highest(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.envelope_number_next(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n     BIGINT;
  v_tries INTEGER := 0;
BEGIN
  -- Rule 53: a signed-in caller must be staff at this shop.
  IF auth.uid() IS NOT NULL AND NOT public.my_is_staff(p_tenant_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  LOOP
    v_tries := v_tries + 1;
    IF v_tries > 10000 THEN
      RAISE EXCEPTION 'envelope_numbers_exhausted';
    END IF;

    -- The row lock on the counter serializes two clerks asking at once.
    INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
    VALUES (p_tenant_id, 'envelope', public.envelope_number_highest(p_tenant_id) + 1)
    ON CONFLICT (tenant_id, counter_name) DO UPDATE
      SET last_value = GREATEST(tenant_counters.last_value, public.envelope_number_highest(p_tenant_id)) + 1,
          updated_at = NOW()
    RETURNING last_value INTO v_n;

    IF v_n > 99999999 THEN
      RAISE EXCEPTION 'envelope_numbers_exhausted';
    END IF;

    IF NOT public.envelope_number_in_use(p_tenant_id, v_n::INTEGER) THEN
      -- lpad alone would CUT a longer number to 4 characters.
      RETURN CASE WHEN v_n < 1000 THEN lpad(v_n::TEXT, 4, '0') ELSE v_n::TEXT END;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.envelope_number_next(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.envelope_number_next(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
