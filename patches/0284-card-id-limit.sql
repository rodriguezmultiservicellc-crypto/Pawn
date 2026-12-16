-- 0284 — Card payments over a limit need the customer's ID (Eddy, 2026-12-16:
-- "limits the sale amount through a credit or debit card without id … any
-- sale over 200 … has to be present or scanned to continue … to prevent
-- chargebacks and if there is a chargeback we have proof of the customer,
-- and maybe ask for the customer details as well after a certain amount").
--
-- settings.card_id_min_amount — a counter CARD payment (reader, card machine,
--   the card part of a split, a card payment type) of this amount or more
--   needs a customer whose ID is on file and current. NULL = off.
-- settings.card_details_min_amount — from this amount the customer's phone
--   and full address must be on file too. NULL = off; never below the first.
--   Only what goes on the CARD counts (Eddy: cash + card = the card part).
--
-- card_id_checks — the chargeback evidence. One row per card payment that
--   was over the limit, written when it is taken: who the customer was and
--   their ID AS IT WAS (evidence, frozen), who took it, the amount, and the
--   payment it covered. Or a manager OVERRIDE (permission
--   'pos.card_id_override', the person signed in or a counter PIN), written
--   before the payment and taken by the clerk who asked within 30 minutes,
--   once, for an amount up to the one approved.
--   Append-only: an override row may get used_at / record_id / payment_ref
--   ONCE; nothing else changes and nothing is deleted. RLS on, NO policy —
--   service role after the check (src/lib/pos/card-id-server.ts).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS card_id_min_amount      NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS card_details_min_amount NUMERIC(18,4);

ALTER TABLE public.settings DROP CONSTRAINT IF EXISTS settings_card_id_limits;
ALTER TABLE public.settings ADD CONSTRAINT settings_card_id_limits CHECK (
  (card_id_min_amount IS NULL OR card_id_min_amount > 0)
  AND (card_details_min_amount IS NULL OR (
        card_details_min_amount > 0
        AND card_id_min_amount IS NOT NULL
        AND card_details_min_amount >= card_id_min_amount))
);

CREATE TABLE IF NOT EXISTS public.card_id_checks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('sale', 'layaway', 'loan', 'repair')),
  card_amount    NUMERIC(18,4) NOT NULL CHECK (card_amount > 0),
  id_limit       NUMERIC(18,4) NOT NULL,
  details_limit  NUMERIC(18,4),
  how            TEXT NOT NULL CHECK (how IN ('id_on_file', 'override')),
  customer_id    UUID REFERENCES public.customers(id),
  evidence       JSONB NOT NULL DEFAULT '{}'::jsonb,
  checked_by     UUID NOT NULL REFERENCES auth.users(id),
  approved_by    UUID REFERENCES auth.users(id),
  via            TEXT CHECK (via IN ('self', 'pin')),
  reason         TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  record_id      UUID,
  payment_ref    TEXT CHECK (payment_ref IS NULL OR length(payment_ref) <= 200),
  used_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT card_id_checks_override CHECK (
    (how = 'override') = (approved_by IS NOT NULL AND via IS NOT NULL)
  ),
  CONSTRAINT card_id_checks_on_file CHECK (
    how <> 'id_on_file' OR (customer_id IS NOT NULL AND used_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_card_id_checks_open_overrides
  ON public.card_id_checks (tenant_id, checked_by, created_at DESC)
  WHERE how = 'override' AND used_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_card_id_checks_record
  ON public.card_id_checks (tenant_id, record_id);
CREATE INDEX IF NOT EXISTS idx_card_id_checks_customer
  ON public.card_id_checks (tenant_id, customer_id, created_at DESC);

ALTER TABLE public.card_id_checks ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.card_id_checks_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'card_id_check_append_only' USING ERRCODE = 'P0001';
  END IF;
  -- UPDATE: only an unused override, only to stamp what it let through.
  IF OLD.used_at IS NOT NULL
     OR NEW.used_at IS NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.card_amount IS DISTINCT FROM OLD.card_amount
     OR NEW.id_limit IS DISTINCT FROM OLD.id_limit
     OR NEW.details_limit IS DISTINCT FROM OLD.details_limit
     OR NEW.how IS DISTINCT FROM OLD.how
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.evidence IS DISTINCT FROM OLD.evidence
     OR NEW.checked_by IS DISTINCT FROM OLD.checked_by
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.via IS DISTINCT FROM OLD.via
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'card_id_check_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_card_id_checks_guard ON public.card_id_checks;
CREATE TRIGGER trg_card_id_checks_guard
  BEFORE UPDATE OR DELETE ON public.card_id_checks
  FOR EACH ROW EXECUTE FUNCTION public.card_id_checks_guard();

REVOKE ALL ON FUNCTION public.card_id_checks_guard() FROM PUBLIC, anon, authenticated;
