-- 0298 — firearm buyer check-in before the visit (Eddy, 2026-12-17: "build
-- the emailed 4473").
--
-- WHAT IT IS, AND IS NOT. ATF Form 4473 says "Prepare in original only at the
-- licensed premises", and the buyer must personally complete and sign their
-- section. So this is NOT a Form 4473 and never becomes one: it is the
-- buyer's own identifying details (name, address, place and date of birth,
-- height, weight, sex, ethnicity, race, citizenship), typed by the buyer from
-- a link the store emailed (or a QR code at the counter), so the counter has
-- them ready. It asks NONE of the form's yes / no eligibility questions, takes
-- no signature, no Social Security number and no alien number. The buyer
-- still completes and signs the real Form 4473 in the store. Confirm the
-- practice with ATF or counsel before a store relies on it (rule 43).
--
--   ffl_buyer_checkins   one link for one customer. token_hash = SHA-256 of
--                        the link's code (the code itself is never stored).
--                        `answers` is written by the buyer ONCE per submit
--                        and cleared when staff close it (or 30 days after
--                        it was sent). No delete. RLS on, NO policy: service
--                        role after pawn.firearms + has_firearms, or the
--                        token on the public page.
-- Not copied by tenant_copy_setup. Left out of the data export
-- (EXCLUDED_TABLES: a live link token + answers the store was told are
-- cleared).
--
-- Rollback: DROP TABLE public.ffl_buyer_checkins.

CREATE TABLE IF NOT EXISTS public.ffl_buyer_checkins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id   uuid NOT NULL REFERENCES public.customers(id),
  token_hash    text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  language      text NOT NULL CHECK (language IN ('en', 'es')),
  status        text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'submitted', 'closed', 'cancelled')),
  emailed_to    text CHECK (emailed_to IS NULL OR length(emailed_to) <= 200),
  answers       jsonb,
  created_by    uuid REFERENCES auth.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  submitted_at  timestamptz,
  closed_at     timestamptz,
  closed_by     uuid REFERENCES auth.users(id),
  CONSTRAINT ffl_buyer_checkins_answers CHECK (answers IS NULL OR (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 8000)),
  CONSTRAINT ffl_buyer_checkins_submitted CHECK ((status = 'submitted') = (answers IS NOT NULL) OR status IN ('closed', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_ffl_buyer_checkins_customer ON public.ffl_buyer_checkins (tenant_id, customer_id, created_at DESC);
ALTER TABLE public.ffl_buyer_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ffl_buyer_checkins FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.ffl_buyer_checkins_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'ffl_buyer_checkin_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'ffl_buyer_checkin_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A closed or cancelled link never opens again and holds no answers.
  IF OLD.status IN ('closed', 'cancelled') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.answers IS NOT NULL) THEN
    RAISE EXCEPTION 'ffl_buyer_checkin_closed' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IN ('closed', 'cancelled') THEN
    NEW.answers := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_ffl_buyer_checkins_guard ON public.ffl_buyer_checkins;
CREATE TRIGGER trg_ffl_buyer_checkins_guard
  BEFORE UPDATE OR DELETE ON public.ffl_buyer_checkins
  FOR EACH ROW EXECUTE FUNCTION public.ffl_buyer_checkins_guard();

NOTIFY pgrst, 'reload schema';
