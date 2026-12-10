-- 0224 — Chain warnings: one store warns the other stores of its chain about
-- a customer (Eddy, 2026-12-10: "we have a multi agency warning in luna azul
-- … same chain only, build it"). Modeled on Luna Azul's client flags
-- (Phase 37), limited to ONE chain (rule 51: the same parent_tenant_id).
--
--   chain_customer_flags ......... a store's warning about a customer, with
--                                  the identity it matches on, frozen at
--                                  filing (ID number, phone, email, name).
--                                  pending → approved (by the chain's
--                                  chain_admin or the superadmin) | rejected;
--                                  approved → revoked. Approved = a BLOCKING
--                                  customer alert on every transaction at
--                                  every store of the chain where a customer
--                                  matches (src/lib/customers/chain-flags*).
--   chain_customer_flag_acks ..... which store saw it, for which customer.
--   chain_customer_flag_reviews .. a store asks for it to be looked at again;
--                                  accepted = the flag is revoked.
--
-- The one place stores of a chain see each other's customer data, and only
-- the frozen identity + reason of an APPROVED flag. All three tables: RLS
-- on, NO policy — service role after the role check, never through a
-- browser client. No existing policy is touched.

CREATE TABLE IF NOT EXISTS public.chain_customer_flags (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id            UUID NOT NULL REFERENCES public.tenants(id),
  source_tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  source_customer_id  UUID REFERENCES public.customers(id),
  flagged_by          UUID NOT NULL REFERENCES auth.users(id),
  reason              TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  full_name           TEXT NOT NULL CHECK (length(full_name) <= 200),
  date_of_birth       DATE,
  -- Normalized by the app (chain-flags.ts): ID upper-case without spaces or
  -- dashes, phone = its last 10 digits, email lower-case.
  id_number           TEXT CHECK (id_number IS NULL OR length(id_number) BETWEEN 3 AND 40),
  phone               TEXT CHECK (phone IS NULL OR phone ~ '^[0-9]{10}$'),
  email               TEXT CHECK (email IS NULL OR length(email) <= 320),
  status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  reviewed_by         UUID REFERENCES auth.users(id),
  reviewed_at         TIMESTAMPTZ,
  review_notes        TEXT CHECK (review_notes IS NULL OR length(review_notes) <= 1000),
  revoked_by          UUID REFERENCES auth.users(id),
  revoked_at          TIMESTAMPTZ,
  revoke_notes        TEXT CHECK (revoke_notes IS NULL OR length(revoke_notes) <= 1000),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chain_customer_flags_identity CHECK (
    id_number IS NOT NULL OR phone IS NOT NULL OR email IS NOT NULL
  ),
  CONSTRAINT chain_customer_flags_reviewed CHECK (
    (status = 'pending') = (reviewed_at IS NULL)
  ),
  CONSTRAINT chain_customer_flags_revoked CHECK (
    (status = 'revoked') = (revoked_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_chain_flags_chain_status
  ON public.chain_customer_flags (chain_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chain_flags_id_number
  ON public.chain_customer_flags (chain_id, id_number) WHERE status = 'approved' AND id_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chain_flags_phone
  ON public.chain_customer_flags (chain_id, phone) WHERE status = 'approved' AND phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chain_flags_email
  ON public.chain_customer_flags (chain_id, email) WHERE status = 'approved' AND email IS NOT NULL;

ALTER TABLE public.chain_customer_flags ENABLE ROW LEVEL SECURITY;

-- The filing never changes; only the status moves, forward, once per step.
CREATE OR REPLACE FUNCTION public.chain_customer_flags_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'chain_flag_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.chain_id IS DISTINCT FROM OLD.chain_id
     OR NEW.source_tenant_id IS DISTINCT FROM OLD.source_tenant_id
     OR NEW.flagged_by IS DISTINCT FROM OLD.flagged_by
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.full_name IS DISTINCT FROM OLD.full_name
     OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     OR NEW.id_number IS DISTINCT FROM OLD.id_number
     OR NEW.phone IS DISTINCT FROM OLD.phone
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     -- the source customer may only go away (merged / deleted elsewhere: SET NULL)
     OR (NEW.source_customer_id IS DISTINCT FROM OLD.source_customer_id AND NEW.source_customer_id IS NOT NULL) THEN
    RAISE EXCEPTION 'chain_flag_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected'))
    OR (OLD.status = 'approved' AND NEW.status = 'revoked')
  ) THEN
    RAISE EXCEPTION 'chain_flag_bad_status' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'pending' AND (
       NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
    OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
    OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
  ) THEN
    RAISE EXCEPTION 'chain_flag_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'chain_flag_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chain_customer_flags_guard ON public.chain_customer_flags;
CREATE TRIGGER trg_chain_customer_flags_guard
BEFORE UPDATE OR DELETE ON public.chain_customer_flags
FOR EACH ROW EXECUTE FUNCTION public.chain_customer_flags_guard();

CREATE TABLE IF NOT EXISTS public.chain_customer_flag_acks (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flag_id          UUID NOT NULL REFERENCES public.chain_customer_flags(id),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id),
  customer_id      UUID NOT NULL REFERENCES public.customers(id),
  acknowledged_by  UUID NOT NULL REFERENCES auth.users(id),
  acknowledged_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (flag_id, tenant_id, customer_id)
);
ALTER TABLE public.chain_customer_flag_acks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.chain_customer_flag_reviews (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flag_id               UUID NOT NULL REFERENCES public.chain_customer_flags(id),
  requesting_tenant_id  UUID NOT NULL REFERENCES public.tenants(id),
  requested_by          UUID NOT NULL REFERENCES auth.users(id),
  notes                 TEXT NOT NULL CHECK (length(btrim(notes)) BETWEEN 1 AND 1000),
  status                TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  reviewed_by           UUID REFERENCES auth.users(id),
  reviewed_at           TIMESTAMPTZ,
  review_notes          TEXT CHECK (review_notes IS NULL OR length(review_notes) <= 1000),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chain_flag_reviews_reviewed CHECK ((status = 'pending') = (reviewed_at IS NULL))
);
-- One open request per flag per store.
CREATE UNIQUE INDEX IF NOT EXISTS uq_chain_flag_reviews_open
  ON public.chain_customer_flag_reviews (flag_id, requesting_tenant_id) WHERE status = 'pending';
ALTER TABLE public.chain_customer_flag_reviews ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.chain_customer_flag_reviews_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending'
     OR NEW.flag_id IS DISTINCT FROM OLD.flag_id
     OR NEW.requesting_tenant_id IS DISTINCT FROM OLD.requesting_tenant_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'chain_flag_review_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chain_customer_flag_reviews_guard ON public.chain_customer_flag_reviews;
CREATE TRIGGER trg_chain_customer_flag_reviews_guard
BEFORE UPDATE OR DELETE ON public.chain_customer_flag_reviews
FOR EACH ROW EXECUTE FUNCTION public.chain_customer_flag_reviews_guard();

REVOKE ALL ON FUNCTION public.chain_customer_flags_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chain_customer_flag_reviews_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.chain_customer_flags, public.chain_customer_flag_acks, public.chain_customer_flag_reviews
  FROM anon, authenticated;
GRANT ALL ON TABLE public.chain_customer_flags, public.chain_customer_flag_acks, public.chain_customer_flag_reviews
  TO service_role;

NOTIFY pgrst, 'reload schema';
