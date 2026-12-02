-- 0174 — Bring a customer over from a sister store (multi-store step 3,
-- rule 51; Eddy, 2026-12-01: "each store has their own list of customers
-- but can port from another store").
--
-- A sister store = another store with the SAME owner (owner membership at
-- both, or chain_admin at their HQ). Sharing is OFF until the owner turns it
-- on, and BOTH stores must have it on. Bringing a customer over is a COPY
-- (identity, ID details, ID scan images): the original record, its history,
-- notes, store credit, loyalty, text consent, portal login and banned flag
-- stay with the store that wrote them. The app does the copy with the
-- service role after its own checks (src/lib/customers/sister-store-server.ts).
--
--   settings.sister_customer_sharing   the store's switch (owner / chain_admin).
--   customer_store_copies              append-only log of every copy. RLS on,
--                                      NO policy (service role after the
--                                      role check). No existing policy is
--                                      added or changed (rule 1).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS sister_customer_sharing BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.customer_store_copies (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  from_customer_id  UUID NOT NULL REFERENCES public.customers(id),
  to_tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  to_customer_id    UUID NOT NULL REFERENCES public.customers(id),
  via               TEXT NOT NULL CHECK (via IN ('scan', 'lookup')),
  files_copied      INTEGER NOT NULL DEFAULT 0 CHECK (files_copied >= 0),
  created_by        UUID REFERENCES auth.users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_store_copies_two_stores CHECK (from_tenant_id <> to_tenant_id)
);
CREATE INDEX IF NOT EXISTS idx_customer_store_copies_to ON public.customer_store_copies (to_tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_store_copies_from ON public.customer_store_copies (from_customer_id);

-- Append-only: a copy that happened stays recorded.
CREATE OR REPLACE FUNCTION public.customer_store_copies_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'customer_store_copies_append_only';
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_store_copies_append_only ON public.customer_store_copies;
CREATE TRIGGER trg_customer_store_copies_append_only
  BEFORE UPDATE OR DELETE ON public.customer_store_copies
  FOR EACH ROW EXECUTE FUNCTION public.customer_store_copies_append_only();

ALTER TABLE public.customer_store_copies ENABLE ROW LEVEL SECURITY;
