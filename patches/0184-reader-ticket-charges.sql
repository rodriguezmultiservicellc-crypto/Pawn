-- 0184 — The card reader takes pawn and layaway payments (Eddy, 2026-12-02:
-- "build the reader for layaway and pawn payments").
--
-- How it works
--   * A sale's reader charge writes a PENDING sale_payments row first and
--     settles it later (0071 / 0086). A pawn or layaway payment cannot: a
--     pawn payment is priced and written by the app (planPayment →
--     commitPayment, rule 25) and a layaway payment by layaway_add_payment
--     (rule 46), and neither has a "pending" state.
--   * So the REQUEST waits here while the card is on the reader:
--     reader_charges (one row per PaymentIntent). Nothing is booked on the
--     ticket until Stripe says the card was approved.
--   * Approved → whoever sees it first (the counter's status check or the
--     payment_intent.succeeded webhook) CLAIMS the row (pending → booking,
--     one UPDATE ... WHERE status = 'pending') and books the payment through
--     the normal path, then marks it booked with the payment it wrote. The
--     other one finds it no longer pending and does nothing.
--   * The card was charged but the payment could not be written (the ticket
--     changed meanwhile, the layaway was paid off …) → status 'not_booked'
--     with the reason; staff record it or refund it in Stripe.
--   * Cancelled at the counter → 'canceled' (the PaymentIntent is cancelled).
--
-- RLS: enabled with NO policy — service role after the role check, like
-- 0136 / 0140. No existing policy is added or changed (rule 1).
-- Money NUMERIC(18,4).

CREATE TABLE IF NOT EXISTS public.reader_charges (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
  kind                     TEXT NOT NULL CHECK (kind IN ('loan_payment', 'layaway_payment')),
  loan_id                  UUID REFERENCES public.loans(id),
  layaway_id               UUID REFERENCES public.layaways(id),
  amount                   NUMERIC(18,4) NOT NULL CHECK (amount > 0),
  -- What the clerk asked for (loan: periods / new_due_date / notes;
  -- layaway: notes). Priced again by the server when it is booked.
  request                  JSONB NOT NULL DEFAULT '{}'::jsonb,
  stripe_payment_intent_id TEXT NOT NULL UNIQUE,
  reader_id                TEXT,
  status                   TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'booking', 'booked', 'not_booked', 'canceled')),
  booked_loan_event_id     UUID REFERENCES public.loan_events(id),
  booked_layaway_payment_id UUID REFERENCES public.layaway_payments(id),
  booked_via               TEXT CHECK (booked_via IS NULL OR booked_via IN ('counter', 'webhook')),
  error                    TEXT CHECK (error IS NULL OR length(error) <= 500),
  card_brand               TEXT,
  card_last4               TEXT CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$'),
  created_by               UUID NOT NULL REFERENCES auth.users(id),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT reader_charges_target CHECK (
    (kind = 'loan_payment'    AND loan_id IS NOT NULL AND layaway_id IS NULL) OR
    (kind = 'layaway_payment' AND layaway_id IS NOT NULL AND loan_id IS NULL)
  ),
  CONSTRAINT reader_charges_booked CHECK (
    status <> 'booked' OR booked_loan_event_id IS NOT NULL OR booked_layaway_payment_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_reader_charges_loan    ON public.reader_charges (loan_id)    WHERE loan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reader_charges_layaway ON public.reader_charges (layaway_id) WHERE layaway_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reader_charges_open    ON public.reader_charges (tenant_id, status)
  WHERE status IN ('pending', 'booking', 'not_booked');

CREATE OR REPLACE FUNCTION public.reader_charges_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_at := now();
  -- The money and what it is for never change after the charge started.
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.loan_id IS DISTINCT FROM OLD.loan_id OR NEW.layaway_id IS DISTINCT FROM OLD.layaway_id
     OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.request IS DISTINCT FROM OLD.request
     OR NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'reader_charge_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A finished charge stays finished (booked / canceled). not_booked may
  -- still become booked once staff record the payment.
  IF OLD.status IN ('booked', 'canceled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'reader_charge_finished' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_reader_charges_touch ON public.reader_charges;
CREATE TRIGGER trg_reader_charges_touch BEFORE UPDATE ON public.reader_charges
  FOR EACH ROW EXECUTE FUNCTION public.reader_charges_touch();

CREATE OR REPLACE FUNCTION public.reader_charges_no_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'reader_charge_no_delete' USING ERRCODE = 'P0001';
END $$;

DROP TRIGGER IF EXISTS trg_reader_charges_no_delete ON public.reader_charges;
CREATE TRIGGER trg_reader_charges_no_delete BEFORE DELETE ON public.reader_charges
  FOR EACH ROW EXECUTE FUNCTION public.reader_charges_no_delete();

ALTER TABLE public.reader_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reader_charges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reader_charges TO service_role;
REVOKE ALL ON FUNCTION public.reader_charges_touch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reader_charges_no_delete() FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.reader_charges IS
  'A pawn / layaway payment waiting on the card reader (0184). Booked through the normal payment path only after Stripe approves the card; claimed once (pending → booking).';

NOTIFY pgrst, 'reload schema';
