-- ───────────────────────────────────────────────────────────────────────────
-- 0162 — The shop chooses where its ticket numbers continue
--        (Eddy, 2026-12-01: "i need to add a start number for pawns like 16000")
--        + drop the old xPawn holding schema (Eddy: "yes remove xpawn_stage")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0161. No RLS policy touched.
--
-- Settings > Ticket numbers sets the NEXT pawn ticket (PT-) and the next buy
-- (BT-) number. Both are tenant_counters rows ('loan_ticket', 'buy_ticket');
-- the next ticket takes last_value + 1, so "next = 16000" stores 15999.
--
-- The function refuses a number that is already printed (at or below the
-- highest PT- / BT- number on file — two tickets must never share one) and
-- one above 999999: tickets print six digits (LPAD(…, 6)) and a seventh
-- would be cut off, repeating an old number. A LOWER number is allowed when
-- nothing above it was printed. The counter row is locked while it checks,
-- so a ticket issued at the same moment is never handed a number twice.
--
-- Writes: ONLY ticket_counter_set_next() (service_role, after the action's
-- role check), with an audit_log row. The xPawn import still raises the pawn
-- counter to xPawn's last number, never lowers it (GREATEST, patches/0161).
--
-- xpawn_stage: the holding schema of the retired scripts/import-xpawn-loans.mjs
-- (a copy of the files already loaded on 2026-11-23). Nothing depends on it.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.ticket_counter_status(uuid),
--     public.ticket_counter_set_next(uuid, text, bigint, uuid);
--   (xpawn_stage is not restored: re-stage from the files if ever needed.)
-- ============================================================================

DROP SCHEMA IF EXISTS xpawn_stage CASCADE;

CREATE OR REPLACE FUNCTION public.ticket_counter_highest_used(p_tenant UUID, p_counter TEXT)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE p_counter
    WHEN 'loan_ticket' THEN (
      SELECT max(substring(ticket_number FROM '^PT-([0-9]{1,12})$')::bigint)
        FROM loans WHERE tenant_id = p_tenant AND ticket_number ~ '^PT-[0-9]{1,12}$')
    WHEN 'buy_ticket' THEN (
      SELECT max(substring(reference_number FROM '^BT-([0-9]{1,12})$')::bigint)
        FROM compliance_log WHERE tenant_id = p_tenant AND reference_number ~ '^BT-[0-9]{1,12}$')
  END
$$;

CREATE OR REPLACE FUNCTION public.ticket_counter_status(p_tenant UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(c, jsonb_build_object(
           'next', COALESCE((SELECT last_value FROM tenant_counters
                              WHERE tenant_id = p_tenant AND counter_name = c), 0) + 1,
           'highest_used', ticket_counter_highest_used(p_tenant, c)))
    FROM unnest(ARRAY['loan_ticket', 'buy_ticket']) AS c
$$;

CREATE OR REPLACE FUNCTION public.ticket_counter_set_next(
  p_tenant UUID, p_counter TEXT, p_next BIGINT, p_actor UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_before BIGINT;
  v_used   BIGINT;
BEGIN
  IF p_counter NOT IN ('loan_ticket', 'buy_ticket') THEN
    RAISE EXCEPTION 'ticket_counter_unknown';
  END IF;
  IF p_next IS NULL OR p_next < 1 OR p_next > 999999 THEN
    RAISE EXCEPTION 'ticket_number_out_of_range';
  END IF;

  -- Lock the counter: a ticket issued now waits until this is done.
  INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
  VALUES (p_tenant, p_counter, 0)
  ON CONFLICT (tenant_id, counter_name) DO NOTHING;
  SELECT last_value INTO v_before FROM tenant_counters
   WHERE tenant_id = p_tenant AND counter_name = p_counter
   FOR UPDATE;

  v_used := ticket_counter_highest_used(p_tenant, p_counter);
  IF v_used IS NOT NULL AND p_next <= v_used THEN
    RAISE EXCEPTION 'ticket_number_used:%', v_used;
  END IF;

  UPDATE tenant_counters SET last_value = p_next - 1, updated_at = now()
   WHERE tenant_id = p_tenant AND counter_name = p_counter;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'update', 'tenant_counters', NULL,
          jsonb_build_object('counter', p_counter, 'next_before', v_before + 1, 'next_after', p_next,
                             'highest_used', v_used));

  RETURN jsonb_build_object('counter', p_counter, 'next', p_next, 'next_before', v_before + 1);
END;
$$;

REVOKE ALL ON FUNCTION public.ticket_counter_highest_used(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ticket_counter_status(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ticket_counter_set_next(UUID, TEXT, BIGINT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_counter_highest_used(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ticket_counter_status(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ticket_counter_set_next(UUID, TEXT, BIGINT, UUID) TO service_role;
