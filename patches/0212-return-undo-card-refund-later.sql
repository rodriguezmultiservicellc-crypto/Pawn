-- 0212 — Card refunds go at the end of the shop's day, and a return can be
-- undone (Eddy, 2026-12-09: R-000001's $140 went to the card at once and
-- could not be taken back — "build the undo a return"; "when returning back
-- to a card let's leave it to the end of the day in case we need to cancel").
--
-- 1. return_card_refunds: the card part of a return, waiting. Written when
--    the return is issued (send_after = the end of the shop's day, in its
--    timezone); the hourly job /api/cron/return-card-refunds sends what is
--    due to Stripe: sent (refunded = all) or failed (what Stripe refunded,
--    the error). Undoing the return the same day cancels it: nothing ever
--    went to the card. RLS on, NO policy: service role after the guard.
--
-- 2. return_undo(): one transaction, owner / manager (the app checks
--    'pos.return_undo'). The return becomes 'voided' (voided_at / _by,
--    void_reason) and keeps `repaid` = how the money came back:
--      - a card refund still waiting is CANCELED — a {"method":"card",
--        "amount":x,"canceled":true} line, so the drawer nets it out;
--      - store credit given is taken back (a 'clawback' ledger row, source
--        'return_undo'); refused when the customer already spent it;
--      - everything else that went back (cash / check / other, a card refund
--        already sent) is collected again: the clerk's lines, each way once,
--        adding up exactly to it.
--    The pieces go back to 'sold' (refused when a restocked piece is no
--    longer available), returned_qty and the sale's returned_total / status
--    go back. Refused: a consignment reversal (the consignor's balance moved)
--    and loyalty points taken back — as for reopening a layaway (0205).
--
-- No RLS change on existing tables.

-- ── returns: undo fields ──────────────────────────────────────────────────
ALTER TABLE public.returns
  ADD COLUMN IF NOT EXISTS voided_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS voided_by   UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS repaid      JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.returns DROP CONSTRAINT IF EXISTS returns_void_fields;
ALTER TABLE public.returns ADD CONSTRAINT returns_void_fields
  CHECK ((status = 'voided') = (voided_at IS NOT NULL));

COMMENT ON COLUMN public.returns.repaid IS
  'Undone return (patches/0212): how the money came back, [{method, amount}] + a {"method":"card","amount":x,"canceled":true} line for a card refund canceled before it was sent.';

-- ── 1. The card part, waiting for the end of the day ──────────────────────
CREATE TABLE IF NOT EXISTS public.return_card_refunds (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  return_id         UUID NOT NULL UNIQUE REFERENCES public.returns(id),
  sale_id           UUID NOT NULL REFERENCES public.sales(id),
  amount            NUMERIC(18,4) NOT NULL CHECK (amount > 0),
  status            TEXT NOT NULL DEFAULT 'scheduled'
                    CHECK (status IN ('scheduled', 'sending', 'sent', 'failed', 'canceled')),
  send_after        TIMESTAMPTZ,   -- set by the trigger below; CHECK keeps it required
  refunded          NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  stripe_refund_ids TEXT[] NOT NULL DEFAULT '{}',
  error             TEXT CHECK (error IS NULL OR length(error) <= 500),
  sent_at           TIMESTAMPTZ,
  canceled_at       TIMESTAMPTZ,
  canceled_by       UUID REFERENCES auth.users(id),
  created_by        UUID REFERENCES auth.users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.return_card_refunds ALTER COLUMN send_after DROP NOT NULL;
ALTER TABLE public.return_card_refunds DROP CONSTRAINT IF EXISTS return_card_refunds_send_after_set;
ALTER TABLE public.return_card_refunds ADD CONSTRAINT return_card_refunds_send_after_set CHECK (send_after IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_return_card_refunds_due
  ON public.return_card_refunds (send_after) WHERE status = 'scheduled';
ALTER TABLE public.return_card_refunds ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.return_card_refunds IS
  'The card part of a return, sent to Stripe at the end of the shop''s day (patches/0212). RLS on, NO policy.';

-- The end of the shop's day, in its timezone, when none was given.
CREATE OR REPLACE FUNCTION public.return_card_refunds_send_after()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tz TEXT;
BEGIN
  IF NEW.send_after IS NULL THEN
    SELECT COALESCE(NULLIF(timezone, ''), 'America/New_York') INTO v_tz FROM tenants WHERE id = NEW.tenant_id;
    NEW.send_after := ((date_trunc('day', NOW() AT TIME ZONE v_tz) + INTERVAL '1 day') AT TIME ZONE v_tz);
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_return_card_refunds_send_after ON public.return_card_refunds;
CREATE TRIGGER trg_return_card_refunds_send_after
  BEFORE INSERT ON public.return_card_refunds
  FOR EACH ROW EXECUTE FUNCTION public.return_card_refunds_send_after();

-- ── 2. return_undo ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.return_undo(
  p_tenant_id uuid, p_user_id uuid, p_return_id uuid, p_reason text, p_repaid jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ret      returns%ROWTYPE;
  v_sale     sales%ROWTYPE;
  v_card     return_card_refunds%ROWTYPE;
  v_reason   TEXT := btrim(COALESCE(p_reason, ''));
  v_line     JSONB;
  v_card_out NUMERIC := 0;   -- card money that really left (or will not be canceled)
  v_canceled NUMERIC := 0;   -- card refund canceled before it was sent
  v_credit   NUMERIC := 0;   -- store credit to take back
  v_collect  NUMERIC := 0;   -- what the customer hands back
  v_sum      NUMERIC := 0;
  v_n        INTEGER;
  v_bal      NUMERIC;
  v_ev_id    UUID;
  v_repaid   JSONB;
  v_new_ret  NUMERIC;
  r          RECORD;
BEGIN
  IF length(v_reason) < 1 THEN
    RAISE EXCEPTION 'void_reason_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_ret FROM returns
   WHERE id = p_return_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'return_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_ret.status <> 'issued' THEN
    RAISE EXCEPTION 'return_already_undone' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_sale FROM sales WHERE id = v_ret.sale_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF v_sale.status NOT IN ('partial_returned', 'fully_returned', 'completed') THEN
    RAISE EXCEPTION 'return_undo_sale_state' USING ERRCODE = 'P0001';
  END IF;

  -- What the return set off that an undo cannot simply take back.
  IF EXISTS (SELECT 1 FROM consignment_payables cp JOIN return_items ri ON ri.id = cp.return_item_id
              WHERE ri.return_id = v_ret.id AND cp.kind = 'reversal') THEN
    RAISE EXCEPTION 'return_undo_consignment' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM loyalty_events WHERE source_kind = 'return' AND source_id = v_ret.id AND kind = 'earn_clawback') THEN
    RAISE EXCEPTION 'return_undo_loyalty' USING ERRCODE = 'P0001';
  END IF;

  -- The card part: still waiting = cancel it; sent / failed = what left.
  SELECT * INTO v_card FROM return_card_refunds WHERE return_id = v_ret.id FOR UPDATE;
  FOR v_line IN SELECT e FROM jsonb_array_elements(v_ret.refunds) AS e LOOP
    IF v_line ->> 'method' = 'card' THEN
      IF v_card.id IS NULL THEN
        v_card_out := v_card_out + (v_line ->> 'amount')::numeric;   -- before 0212: sent at once
      ELSIF v_card.status = 'scheduled' THEN
        v_canceled := v_canceled + (v_line ->> 'amount')::numeric;
      ELSIF v_card.status = 'sending' THEN
        RAISE EXCEPTION 'return_undo_card_sending' USING ERRCODE = 'P0001';
      ELSE
        v_card_out := v_card_out + ROUND(v_card.refunded, 2);
        v_canceled := v_canceled + GREATEST(0, (v_line ->> 'amount')::numeric - ROUND(v_card.refunded, 2));
      END IF;
    ELSIF v_line ->> 'method' = 'store_credit' THEN
      v_credit := v_credit + (v_line ->> 'amount')::numeric;
    ELSE
      v_collect := v_collect + (v_line ->> 'amount')::numeric;
    END IF;
  END LOOP;
  v_collect := v_collect + v_card_out;

  -- The clerk's lines: each way once, cents, > 0, exactly what is collected.
  IF jsonb_typeof(COALESCE(p_repaid, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'return_undo_repaid_bad' USING ERRCODE = 'P0001';
  END IF;
  SELECT COUNT(*), COALESCE(SUM((e ->> 'amount')::numeric), 0) INTO v_n, v_sum
    FROM jsonb_array_elements(COALESCE(p_repaid, '[]'::jsonb)) AS e;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p_repaid, '[]'::jsonb)) AS e
              WHERE NOT (e ? 'method') OR jsonb_typeof(e -> 'amount') <> 'number'
                 OR (e ->> 'method') NOT IN ('cash', 'card', 'check', 'other')
                 OR (e ->> 'amount')::numeric <= 0
                 OR (e ->> 'amount')::numeric <> ROUND((e ->> 'amount')::numeric, 2))
     OR (SELECT COUNT(DISTINCT e ->> 'method') FROM jsonb_array_elements(COALESCE(p_repaid, '[]'::jsonb)) AS e) <> v_n THEN
    RAISE EXCEPTION 'return_undo_repaid_bad' USING ERRCODE = 'P0001';
  END IF;
  IF v_sum <> ROUND(v_collect, 2) THEN
    RAISE EXCEPTION 'return_undo_repaid_sum' USING ERRCODE = 'P0001';
  END IF;

  -- Store credit given on the return comes off the customer's balance.
  IF v_credit > 0 THEN
    IF v_sale.customer_id IS NULL THEN
      RAISE EXCEPTION 'return_undo_credit_spent' USING ERRCODE = 'P0001';
    END IF;
    SELECT store_credit_balance INTO v_bal FROM customers
     WHERE id = v_sale.customer_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF COALESCE(v_bal, 0) < v_credit THEN
      RAISE EXCEPTION 'return_undo_credit_spent' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO store_credit_events (
      tenant_id, customer_id, kind, amount_delta, source_kind, source_id, reason, performed_by
    ) VALUES (
      p_tenant_id, v_sale.customer_id, 'clawback', -v_credit, 'return_undo', v_ret.id,
      'Return ' || COALESCE(v_ret.return_number, '') || ' undone', p_user_id
    )
    RETURNING id INTO v_ev_id;
  END IF;

  -- The pieces leave the shelf again; the sale's lines are sold again.
  FOR r IN
    SELECT ri.quantity, ri.restock, si.id AS sale_item_id, si.returned_qty, si.inventory_item_id
      FROM return_items ri JOIN sale_items si ON si.id = ri.sale_item_id
     WHERE ri.return_id = v_ret.id AND ri.deleted_at IS NULL
  LOOP
    IF r.restock AND r.inventory_item_id IS NOT NULL THEN
      UPDATE inventory_items SET status = 'sold', updated_by = p_user_id
       WHERE id = r.inventory_item_id AND tenant_id = p_tenant_id
         AND status = 'available' AND reserved_order_id IS NULL AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'return_undo_item_moved' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    UPDATE sale_items SET returned_qty = GREATEST(0, returned_qty - r.quantity)
     WHERE id = r.sale_item_id;
  END LOOP;

  v_new_ret := GREATEST(0, v_sale.returned_total - v_ret.total);
  UPDATE sales
     SET returned_total = v_new_ret,
         status = CASE WHEN v_new_ret <= 0 THEN 'completed'::sale_status ELSE 'partial_returned'::sale_status END,
         updated_by = p_user_id
   WHERE id = v_sale.id;

  IF v_card.id IS NOT NULL AND v_card.status IN ('scheduled', 'failed') THEN
    UPDATE return_card_refunds
       SET status = CASE WHEN status = 'scheduled' THEN 'canceled' ELSE status END,
           canceled_at = NOW(), canceled_by = p_user_id
     WHERE id = v_card.id;
  END IF;

  v_repaid := COALESCE(p_repaid, '[]'::jsonb);
  IF v_canceled > 0 THEN
    v_repaid := v_repaid || jsonb_build_array(jsonb_build_object('method', 'card', 'amount', ROUND(v_canceled, 2), 'canceled', true));
  END IF;
  IF v_credit > 0 THEN
    v_repaid := v_repaid || jsonb_build_array(jsonb_build_object('method', 'store_credit', 'amount', ROUND(v_credit, 2)));
  END IF;

  UPDATE returns
     SET status = 'voided', voided_at = NOW(), voided_by = p_user_id,
         void_reason = v_reason, repaid = v_repaid
   WHERE id = v_ret.id;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant_id, p_user_id, 'return_undo', 'returns', v_ret.id,
          jsonb_build_object('return_number', v_ret.return_number, 'sale_id', v_sale.id,
                             'total', v_ret.total, 'reason', v_reason, 'repaid', v_repaid,
                             'card_canceled', v_canceled, 'store_credit_taken_back', v_credit,
                             'store_credit_event_id', v_ev_id));

  RETURN jsonb_build_object('return_id', v_ret.id, 'sale_id', v_sale.id, 'repaid', v_repaid,
                            'card_canceled', v_canceled, 'collected', v_collect, 'credit', v_credit);
END;
$function$;

REVOKE ALL ON FUNCTION public.return_undo(uuid, uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.return_undo(uuid, uuid, uuid, text, jsonb) TO service_role;
