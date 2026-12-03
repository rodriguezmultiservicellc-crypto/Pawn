-- 0189 — Several registers per shop, each with its own drawer (Eddy,
-- 2026-12-02: "some stores might have the pawn cash separate from the pos —
-- 1 register for what is pos and another for pawns like Eddy's Jewelers").
--
-- registers: a shop's drawers. Each one takes a fixed set of CASH SOURCES —
-- the kinds of money that go into or out of it:
--   pos          sales, returns, layaway payments and refunds
--   repair       repair deposits and pickups
--   consignment  consignor payouts
--   pawn         loans handed out, pawn payments, voided loans
--   buys         buys paid out
--   vendor       vendor payments taken from the drawer
-- Every source belongs to exactly ONE active register of the shop, so two
-- drawers open at the same time never count the same money: a register's
-- expected cash is its opening count plus the movements of ITS sources while
-- its session was open (loadDrawerTenders + maskTenders in the app).
--
-- register_sessions gets register_id; one open session per REGISTER (was per
-- shop). Closing gives the session a closure number (tenant_counters
-- 'register_closure') and keeps the count: tenders (expected / counted per
-- payment type), denominations, closing_float (cash left for tomorrow) and
-- cash_to_bank.
--
-- Registers are written ONLY by registers_save() (one transaction: every
-- source on exactly one active register; no change while a drawer is open).
-- RLS on with NO policy: read with the service role after the role check.
-- No existing policy is touched (rule 1).
--
-- Eddy's Jewelers (real 9ada0b10 and TEST 1abc8070): "POS" = pos, repair,
-- consignment; "Pawn" = pawn, buys, vendor (Eddy, 2026-12-02: "Repairs POS,
-- buys Pawn"). Every other shop: one "Register" with everything. Existing
-- sessions (the open ones included) belong to the POS / only register.

-- ── 1. registers ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.registers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  cash_sources  TEXT[] NOT NULL DEFAULT '{}',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by    UUID REFERENCES auth.users(id),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by    UUID REFERENCES auth.users(id),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT registers_name_shape CHECK (length(btrim(name)) BETWEEN 1 AND 40 AND name = btrim(name)),
  CONSTRAINT registers_sources_known CHECK (
    cash_sources <@ ARRAY['pos', 'repair', 'consignment', 'pawn', 'buys', 'vendor']::TEXT[]
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS registers_tenant_name_uniq
  ON public.registers (tenant_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS registers_tenant_idx
  ON public.registers (tenant_id, sort_order) WHERE deleted_at IS NULL;

ALTER TABLE public.registers ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_registers_updated_at ON public.registers;
CREATE TRIGGER trg_registers_updated_at BEFORE UPDATE ON public.registers
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- A source on two active registers would be counted in two drawers.
CREATE OR REPLACE FUNCTION public.registers_sources_disjoint()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_active AND NEW.deleted_at IS NULL THEN
    PERFORM 1 FROM registers r
     WHERE r.tenant_id = NEW.tenant_id AND r.id <> NEW.id
       AND r.is_active AND r.deleted_at IS NULL
       AND r.cash_sources && NEW.cash_sources;
    IF FOUND THEN
      RAISE EXCEPTION 'register_source_taken' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_registers_sources_disjoint ON public.registers;
CREATE CONSTRAINT TRIGGER trg_registers_sources_disjoint
AFTER INSERT OR UPDATE ON public.registers
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.registers_sources_disjoint();

-- ── 2. register_sessions: per register, and what the close counted ──────────
ALTER TABLE public.register_sessions
  ADD COLUMN IF NOT EXISTS register_id     UUID REFERENCES public.registers(id),
  ADD COLUMN IF NOT EXISTS closure_number  BIGINT,
  ADD COLUMN IF NOT EXISTS tenders         JSONB,
  ADD COLUMN IF NOT EXISTS denominations   JSONB,
  ADD COLUMN IF NOT EXISTS closing_float   NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS cash_to_bank    NUMERIC(18,4);

COMMENT ON COLUMN public.register_sessions.tenders IS
  'At close: {"cash"|"card"|"check"|"transfer"|"other": {"expected": n, "counted": n}} for this register''s sources.';
COMMENT ON COLUMN public.register_sessions.denominations IS
  'At close, when the cash was counted by denomination: {"0.01": qty, …, "100": qty}.';

-- ── 3. Every shop gets its registers; sessions move onto them ───────────────
-- Eddy's Jewelers (real + TEST): POS + Pawn.
INSERT INTO public.registers (tenant_id, name, cash_sources, sort_order)
SELECT t.id, v.name, v.sources, v.ord
  FROM public.tenants t
 CROSS JOIN (VALUES ('POS',  ARRAY['pos', 'repair', 'consignment']::TEXT[], 0),
                    ('Pawn', ARRAY['pawn', 'buys', 'vendor']::TEXT[],         1)) AS v(name, sources, ord)
 WHERE t.id IN ('9ada0b10-2166-4c97-8c41-cafed63ae232', '1abc8070-0797-4740-8dea-70cbb16060fe')
   AND NOT EXISTS (SELECT 1 FROM public.registers r WHERE r.tenant_id = t.id);

-- Everyone else: one register with every source.
INSERT INTO public.registers (tenant_id, name, cash_sources, sort_order)
SELECT t.id, 'Register', ARRAY['pos', 'repair', 'consignment', 'pawn', 'buys', 'vendor']::TEXT[], 0
  FROM public.tenants t
 WHERE NOT EXISTS (SELECT 1 FROM public.registers r WHERE r.tenant_id = t.id);

-- Existing sessions belong to the register that takes POS money.
UPDATE public.register_sessions s
   SET register_id = r.id
  FROM public.registers r
 WHERE s.register_id IS NULL
   AND r.tenant_id = s.tenant_id
   AND 'pos' = ANY (r.cash_sources);

ALTER TABLE public.register_sessions ALTER COLUMN register_id SET NOT NULL;

-- A new shop starts with one register that takes everything.
CREATE OR REPLACE FUNCTION public.tenants_default_register()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO registers (tenant_id, name, cash_sources)
  VALUES (NEW.id, 'Register', ARRAY['pos', 'repair', 'consignment', 'pawn', 'buys', 'vendor']::TEXT[]);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tenants_default_register() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tenants_default_register ON public.tenants;
CREATE TRIGGER trg_tenants_default_register AFTER INSERT ON public.tenants
FOR EACH ROW EXECUTE FUNCTION public.tenants_default_register();

-- ── 4. One open session per register ────────────────────────────────────────
DROP INDEX IF EXISTS public.uniq_register_sessions_one_open_per_tenant;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_register_sessions_one_open_per_register
  ON public.register_sessions (register_id)
  WHERE status = 'open' AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.register_sessions_block_double_open()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- The register must be this shop's, and in use.
  PERFORM 1 FROM registers r
   WHERE r.id = NEW.register_id AND r.tenant_id = NEW.tenant_id
     AND r.is_active AND r.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'register_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'open' THEN
    PERFORM 1 FROM register_sessions s
     WHERE s.register_id = NEW.register_id AND s.status = 'open' AND s.deleted_at IS NULL;
    IF FOUND THEN
      RAISE EXCEPTION 'session_already_open' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ── 5. Closure number, given once when the session closes ───────────────────
CREATE OR REPLACE FUNCTION public.register_sessions_closure_number()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.register_id IS DISTINCT FROM OLD.register_id THEN
    RAISE EXCEPTION 'register_session_register_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.closure_number IS DISTINCT FROM OLD.closure_number THEN
    RAISE EXCEPTION 'register_closure_number_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'open' AND NEW.status = 'closed' THEN
    INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
    VALUES (NEW.tenant_id, 'register_closure', 1)
    ON CONFLICT (tenant_id, counter_name) DO UPDATE
      SET last_value = tenant_counters.last_value + 1, updated_at = NOW()
    RETURNING last_value INTO NEW.closure_number;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.register_sessions_closure_number() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_register_sessions_closure_number ON public.register_sessions;
CREATE TRIGGER trg_register_sessions_closure_number
BEFORE UPDATE ON public.register_sessions
FOR EACH ROW EXECUTE FUNCTION public.register_sessions_closure_number();

-- ── 6. registers_save: the ONLY writer of registers ──────────────────────────
-- p_rows: [{ "id": uuid|null, "name": text, "cash_sources": [..], "is_active": bool }]
-- in the order to show. Rows of the shop not listed are left as they are
-- (never deleted here). Refused while any drawer of the shop is open, and
-- unless every source ends up on exactly one active register.
CREATE OR REPLACE FUNCTION public.registers_save(p_tenant_id UUID, p_user_id UUID, p_rows JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row   JSONB;
  v_ord   INTEGER := 0;
  v_id    UUID;
  v_src   TEXT[];
  v_all   TEXT[] := ARRAY['pos', 'repair', 'consignment', 'pawn', 'buys', 'vendor'];
  v_s     TEXT;
  v_n     INTEGER;
BEGIN
  PERFORM 1 FROM register_sessions
   WHERE tenant_id = p_tenant_id AND status = 'open' AND deleted_at IS NULL;
  IF FOUND THEN
    RAISE EXCEPTION 'registers_session_open' USING ERRCODE = 'P0001';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_src := ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_row->'cash_sources', '[]'::JSONB)));
    v_id := NULLIF(v_row->>'id', '')::UUID;
    IF v_id IS NULL THEN
      INSERT INTO registers (tenant_id, name, cash_sources, sort_order, is_active, created_by, updated_by)
      VALUES (p_tenant_id, btrim(v_row->>'name'), v_src, v_ord,
              COALESCE((v_row->>'is_active')::BOOLEAN, TRUE), p_user_id, p_user_id);
    ELSE
      UPDATE registers
         SET name = btrim(v_row->>'name'), cash_sources = v_src, sort_order = v_ord,
             is_active = COALESCE((v_row->>'is_active')::BOOLEAN, TRUE), updated_by = p_user_id
       WHERE id = v_id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'register_not_found' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    v_ord := v_ord + 1;
  END LOOP;

  -- Every source on exactly one active register.
  FOREACH v_s IN ARRAY v_all LOOP
    SELECT count(*) INTO v_n FROM registers
     WHERE tenant_id = p_tenant_id AND is_active AND deleted_at IS NULL
       AND v_s = ANY (cash_sources);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'register_source_unassigned:%', v_s USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM registers
   WHERE tenant_id = p_tenant_id AND is_active AND deleted_at IS NULL;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'register_none_active' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.registers_save(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registers_save(UUID, UUID, JSONB) TO service_role;
