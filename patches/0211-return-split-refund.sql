-- 0211 — A return can go back more than one way (Eddy, 2026-12-09: a layaway
-- moved from Lightspeed was paid $50 in Lightspeed + $143.50 on the reader;
-- Stripe can only give back the $143.50 — "build the split refund").
--
-- returns.refunds = what went back, one line per way:
--   [{"method": "card", "amount": 143.50}, {"method": "other", "amount": 50.00}]
-- method: cash | card | check | other | store_credit (refundMethodSchema),
-- each at most once; amount > 0, cents. The lines add up to refunded_total
-- (what really went back — a card refund Stripe stopped part way records
-- only what it refunded). refund_method stays: the FIRST line's method.
--
-- The money of a return is read from these lines (the drawer, rule 24) —
-- never from refund_method + total again.
--
-- No RLS change: the lines live on the returns row (its policies as they are).

ALTER TABLE public.returns ADD COLUMN IF NOT EXISTS refunds JSONB;

UPDATE public.returns
   SET refunds = jsonb_build_array(jsonb_build_object('method', refund_method::text, 'amount', ROUND(refunded_total, 2)))
 WHERE refunds IS NULL AND refunded_total > 0;
UPDATE public.returns SET refunds = '[]'::jsonb WHERE refunds IS NULL;

ALTER TABLE public.returns ALTER COLUMN refunds SET NOT NULL;

COMMENT ON COLUMN public.returns.refunds IS
  'How the refund went back, one line per way: [{method, amount}] (patches/0211). Adds up to refunded_total; refund_method = the first line. The drawer reads these lines.';

CREATE OR REPLACE FUNCTION public.returns_refunds_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_sum NUMERIC := 0;
  v_n   INTEGER;
  v_bad INTEGER;
BEGIN
  IF jsonb_typeof(NEW.refunds) <> 'array' THEN
    RAISE EXCEPTION 'return_refunds_bad' USING ERRCODE = 'P0001';
  END IF;
  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE NOT (e ? 'method') OR NOT (e ? 'amount')
                            OR jsonb_typeof(e -> 'amount') <> 'number'
                            OR (e ->> 'method') NOT IN ('cash', 'card', 'check', 'other', 'store_credit')
                            OR (e ->> 'amount')::numeric <= 0
                            OR (e ->> 'amount')::numeric <> ROUND((e ->> 'amount')::numeric, 2)),
         COALESCE(SUM((e ->> 'amount')::numeric) FILTER (WHERE jsonb_typeof(e -> 'amount') = 'number'), 0)
    INTO v_n, v_bad, v_sum
    FROM jsonb_array_elements(NEW.refunds) AS e;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'return_refunds_bad' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT COUNT(DISTINCT e ->> 'method') FROM jsonb_array_elements(NEW.refunds) AS e) <> v_n THEN
    RAISE EXCEPTION 'return_refunds_bad' USING ERRCODE = 'P0001';
  END IF;
  IF v_sum <> ROUND(NEW.refunded_total, 2) THEN
    RAISE EXCEPTION 'return_refunds_sum' USING ERRCODE = 'P0001';
  END IF;
  IF v_n > 0 AND (NEW.refunds -> 0 ->> 'method') <> NEW.refund_method::text THEN
    RAISE EXCEPTION 'return_refunds_bad' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_returns_refunds_check ON public.returns;
CREATE TRIGGER trg_returns_refunds_check
  BEFORE INSERT OR UPDATE OF refunds, refunded_total, refund_method ON public.returns
  FOR EACH ROW EXECUTE FUNCTION public.returns_refunds_check();
