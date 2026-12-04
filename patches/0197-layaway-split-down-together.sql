-- 0197 — Split on a layaway's DOWN PAYMENT and on PAY TOGETHER (Eddy,
-- 2026-12-04: "add split to pay together and the down payment too").
-- Builds on 0196 (payment types, tender_set / tender_check, layaway_add_tenders).
--
-- 1. layaway_create_tenders(... same as layaway_create ..., p_down_lines)
--    = layaway_create with NO down payment, then the down payment's tenders
--    through layaway_add_tenders (notes 'down_payment'), and
--    layaways.down_payment = what they paid — ONE transaction: a refused
--    tender leaves no layaway, no stock hold. layaway_create itself is not
--    changed (single-method down payments keep using it).
--
-- 2. layaway_add_payments_tenders(tenant, user, customer, lines, tenders,
--    notes) = Pay together paid with several tenders. lines: [{layaway_id,
--    amount}] (this customer's, as layaway_add_payments checks); tenders: the
--    APPLIED amounts (planTenders), which must add up to the lines to the
--    cent. The tenders are spread over the layaways in layaway order (the
--    same lock order as layaway_add_payments): each piece is ONE
--    layaway_add_payment with that tender's type / reference / card slip,
--    every piece in one payment_group_id (one receipt for the visit, rule
--    46). Returns what layaway_add_payments returns, one entry per layaway.
--    The card READER is never a tender here: the screen books these first
--    and sends what is left to the reader as its own Pay together charge.

-- ── 1. Down payment ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_create_tenders(
  p_tenant_id uuid, p_user_id uuid, p_register_session_id uuid, p_customer_id uuid,
  p_tax_rate numeric, p_discount numeric, p_notes text, p_items jsonb,
  p_schedule_kind text, p_first_payment_due date, p_final_due_date date,
  p_cancellation_fee numeric, p_tax_mode text, p_tax_exempt_reason text,
  p_tax_exempt_certificate text, p_down_lines jsonb
)
RETURNS TABLE(o_sale_id uuid, o_layaway_id uuid, o_layaway_number text, o_total numeric, o_completed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_c     RECORD;
  v_r     jsonb;
  v_down  numeric := 0;
  v_done  boolean := false;
  v_p     jsonb;
BEGIN
  IF p_down_lines IS NULL OR jsonb_typeof(p_down_lines) <> 'array' OR jsonb_array_length(p_down_lines) = 0 THEN
    RAISE EXCEPTION 'no_tenders' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_c FROM layaway_create(
    p_tenant_id, p_user_id, p_register_session_id, p_customer_id, p_tax_rate, p_discount,
    p_notes, p_items, p_schedule_kind, 0, 'cash', p_first_payment_due, p_final_due_date,
    p_cancellation_fee, p_tax_mode, p_tax_exempt_reason, p_tax_exempt_certificate);

  SELECT COALESCE(sum(ROUND((x ->> 'amount')::numeric, 2)), 0) INTO v_down
    FROM jsonb_array_elements(p_down_lines) x;
  IF v_down > v_c.o_total THEN
    RAISE EXCEPTION 'payment_exceeds_balance' USING ERRCODE = 'P0001';
  END IF;

  v_r := layaway_add_tenders(p_tenant_id, v_c.o_layaway_id, p_user_id, p_down_lines, 'down_payment');
  FOR v_p IN SELECT x FROM jsonb_array_elements(v_r -> 'payments') x LOOP
    v_done := v_done OR COALESCE((v_p ->> 'completed')::boolean, false);
  END LOOP;

  UPDATE layaways SET down_payment = v_down
   WHERE id = v_c.o_layaway_id AND tenant_id = p_tenant_id;

  RETURN QUERY SELECT v_c.o_sale_id, v_c.o_layaway_id, v_c.o_layaway_number, v_c.o_total, v_done;
END;
$$;
REVOKE ALL ON FUNCTION public.layaway_create_tenders(uuid, uuid, uuid, uuid, numeric, numeric, text, jsonb, text, date, date, numeric, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_create_tenders(uuid, uuid, uuid, uuid, numeric, numeric, text, jsonb, text, date, date, numeric, text, text, text, jsonb) TO service_role;

-- ── 2. Pay together, several tenders ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.layaway_add_payments_tenders(
  p_tenant_id uuid, p_user_id uuid, p_customer_id uuid,
  p_lines jsonb, p_tenders jsonb, p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group   uuid := gen_random_uuid();
  v_n       int;
  v_lines_c bigint;
  v_tend_c  bigint;
  v_line    jsonb;
  v_lay_id  uuid;
  v_need    bigint;
  v_t       jsonb[];
  v_left    bigint[];
  v_i       int := 1;
  v_piece   bigint;
  v_method  payment_method;
  v_status  card_present_status;
  v_entry   text;
  v_r       RECORD;
  v_out     jsonb := '[]'::jsonb;
  v_last    RECORD;
  v_k       int;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'no_layaways' USING ERRCODE = 'P0001';
  END IF;
  IF p_tenders IS NULL OR jsonb_typeof(p_tenders) <> 'array' OR jsonb_array_length(p_tenders) = 0 THEN
    RAISE EXCEPTION 'no_tenders' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(DISTINCT x ->> 'layaway_id') INTO v_n FROM jsonb_array_elements(p_lines) x;
  IF v_n <> jsonb_array_length(p_lines) THEN
    RAISE EXCEPTION 'duplicate_layaway' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) x
     WHERE NOT EXISTS (
       SELECT 1 FROM layaways l
        WHERE l.id = (x ->> 'layaway_id')::uuid
          AND l.tenant_id = p_tenant_id
          AND l.customer_id = p_customer_id
          AND l.deleted_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'layaway_not_this_customer' USING ERRCODE = 'P0001';
  END IF;

  -- Whole cents on both sides; they must match exactly.
  SELECT sum(ROUND((x ->> 'amount')::numeric * 100))::bigint INTO v_lines_c FROM jsonb_array_elements(p_lines) x;
  SELECT sum(ROUND((x ->> 'amount')::numeric * 100))::bigint INTO v_tend_c FROM jsonb_array_elements(p_tenders) x;
  IF v_lines_c IS NULL OR v_lines_c <= 0 OR v_tend_c IS DISTINCT FROM v_lines_c THEN
    RAISE EXCEPTION 'tenders_do_not_match' USING ERRCODE = 'P0001';
  END IF;

  -- Each tender checked once (method, amount, type, reference, card slip).
  FOR v_line IN SELECT x FROM jsonb_array_elements(p_tenders) x LOOP
    v_method := tender_check(p_tenant_id, v_line);
    IF v_method = 'card' AND COALESCE(v_line ->> 'last4', '') !~ '^[0-9]{4}$' THEN
      RAISE EXCEPTION 'card_slip_required' USING ERRCODE = 'P0001';
    END IF;
    v_t := v_t || v_line;
    v_left := v_left || ROUND((v_line ->> 'amount')::numeric * 100)::bigint;
  END LOOP;

  FOR v_line IN
    SELECT x FROM jsonb_array_elements(p_lines) x ORDER BY (x ->> 'layaway_id')
  LOOP
    v_lay_id := (v_line ->> 'layaway_id')::uuid;
    v_need := ROUND((v_line ->> 'amount')::numeric * 100)::bigint;
    v_k := 0;
    WHILE v_need > 0 LOOP
      WHILE v_left[v_i] = 0 LOOP v_i := v_i + 1; END LOOP;
      v_piece := LEAST(v_need, v_left[v_i]);
      v_method := (v_t[v_i] ->> 'method')::payment_method;
      v_entry := CASE WHEN v_method = 'card' THEN 'external' END;
      v_status := CASE WHEN v_method = 'card' THEN 'succeeded'::card_present_status ELSE 'not_used'::card_present_status END;
      PERFORM tender_set(v_t[v_i] || jsonb_build_object('card_entry', COALESCE(v_entry, '')));
      SELECT * INTO v_r FROM layaway_add_payment(
        p_tenant_id, v_lay_id, p_user_id, v_piece / 100.0, v_method, v_status, NULL, NULL, p_notes);
      PERFORM tender_set(NULL);
      UPDATE layaway_payments SET payment_group_id = v_group WHERE id = v_r.o_payment_id;
      v_last := v_r;
      v_k := v_k + 1;
      v_need := v_need - v_piece;
      v_left[v_i] := v_left[v_i] - v_piece;
    END LOOP;
    v_out := v_out || jsonb_build_object(
      'layaway_id', v_lay_id,
      'payment_id', v_last.o_payment_id,
      'amount', ROUND((v_line ->> 'amount')::numeric, 2),
      'paid_total', v_last.o_paid_total,
      'balance', v_last.o_balance,
      'completed', v_last.o_completed,
      'pieces', v_k);
  END LOOP;

  RETURN jsonb_build_object('group_id', v_group, 'payments', v_out);
END;
$$;
REVOKE ALL ON FUNCTION public.layaway_add_payments_tenders(uuid, uuid, uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaway_add_payments_tenders(uuid, uuid, uuid, jsonb, jsonb, text) TO service_role;
