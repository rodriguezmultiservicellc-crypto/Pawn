-- 0133 — Market data warehouse, revived (Eddy, 2026-11-28: "Revive it").
--
-- patches/0036 was only partly applied: the live DB has the
-- market_data_points table (from an earlier draft: its own index + policy
-- names) but NO tenants.share_market_data, NO write / search functions and
-- NO triggers — so nothing was ever recorded and /admin/market-data failed
-- ("Could not find the function market_data_search_by_embedding").
--
-- This patch adds what is missing, against TODAY's schema, and backfills.
-- It does not touch the table's existing RLS policy ("superadmin reads
-- market data", SELECT only) — rule 1. Writes stay trigger / service-role
-- only. source_tenant_id is internal: the search never returns it.
--
-- Changes from 0036's design:
--   * A data point leaves the warehouse when its transaction stops being
--     one: a pawn or sale VOIDED, a sale FULLY RETURNED, a part / buy row
--     deleted. A voided ticket is not a market price.
--   * Sales: only 'retail' and 'layaway' (a 'metal' sale is scrap to a
--     refiner, not an item price); deleted lines skipped; the amount is the
--     realized unit price after the line discount (line_total / quantity,
--     the same rule as the consignment floor, patches/0054).
--   * Pawns: the amount is the loan principal on the FIRST item (ticket
--     level, as 0036). Imported xPawn loans are included (real history).

-- ── Opt-out flag (0036 never landed it) ────────────────────────────────────
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS share_market_data BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.tenants.share_market_data IS
  'TRUE: this shop''s pawns, sales and buys feed the anonymized cross-shop '
  'market_data_points warehouse. FALSE: triggers skip it (immediately).';

-- ── karat is TEXT (0036's design): inventory keeps '14K' / '925', loans a
--    number — the earlier draft made it NUMERIC. The table is empty.
ALTER TABLE public.market_data_points ALTER COLUMN karat TYPE TEXT USING karat::TEXT;
-- The draft allowed 'buy_outright'; a buy's source row is the inventory
-- item it created (0036's list). Same check, the real table name.
ALTER TABLE public.market_data_points DROP CONSTRAINT IF EXISTS market_data_points_source_table_check;
ALTER TABLE public.market_data_points ADD CONSTRAINT market_data_points_source_table_check
  CHECK (source_table IN ('loans', 'sales', 'inventory_items'));

-- ── Indexes the filters use ─────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_market_data_category_date
  ON public.market_data_points(item_category, transaction_type, transaction_date);
CREATE INDEX IF NOT EXISTS idx_market_data_state
  ON public.market_data_points(state) WHERE state IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_market_data_unembedded
  ON public.market_data_points(created_at) WHERE item_embedding IS NULL;

-- ── Write / remove helpers ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.write_market_data_point(
  p_tenant_id        UUID,
  p_source_table     TEXT,
  p_source_row_id    UUID,
  p_transaction_type TEXT,
  p_amount           NUMERIC,
  p_transaction_date DATE,
  p_item_category    inventory_category,
  p_item_description TEXT,
  p_metal_type       metal_type DEFAULT NULL,
  p_karat            TEXT DEFAULT NULL,
  p_weight_grams     NUMERIC DEFAULT NULL,
  p_est_value        NUMERIC DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_share BOOLEAN;
  v_state TEXT;
BEGIN
  IF p_amount IS NULL OR p_amount < 0 OR p_transaction_date IS NULL
     OR NULLIF(btrim(p_item_description), '') IS NULL THEN
    RETURN;
  END IF;
  SELECT share_market_data, state INTO v_share, v_state
    FROM public.tenants WHERE id = p_tenant_id;
  IF v_share IS DISTINCT FROM TRUE THEN
    RETURN;
  END IF;
  INSERT INTO public.market_data_points (
    source_tenant_id, source_table, source_row_id,
    transaction_type, amount, transaction_date,
    item_category, item_description,
    metal_type, karat, weight_grams, est_value, state
  ) VALUES (
    p_tenant_id, p_source_table, p_source_row_id,
    p_transaction_type, p_amount, p_transaction_date,
    COALESCE(p_item_category, 'other'::inventory_category), btrim(p_item_description),
    p_metal_type, p_karat, p_weight_grams, p_est_value, v_state
  )
  ON CONFLICT (source_table, source_row_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_market_data_point(p_source_table TEXT, p_source_row_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.market_data_points
   WHERE source_table = p_source_table AND source_row_id = p_source_row_id;
$$;

REVOKE ALL ON FUNCTION public.write_market_data_point(UUID, TEXT, UUID, TEXT, NUMERIC, DATE, inventory_category, TEXT, metal_type, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_market_data_point(TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- ── Pawns ───────────────────────────────────────────────────────────────────
-- The loan row lands before its items, so the FIRST item's insert writes the
-- point (the loan trigger covers an item already present). Void removes it.
CREATE OR REPLACE FUNCTION public.market_data_pawn_point(p_loan_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l RECORD;
  c RECORD;
BEGIN
  SELECT id, tenant_id, principal, issue_date, status INTO l
    FROM public.loans WHERE id = p_loan_id AND deleted_at IS NULL;
  IF l.id IS NULL OR l.status = 'voided' THEN RETURN; END IF;
  SELECT description, category, metal_type, karat, weight_grams, est_value INTO c
    FROM public.loan_collateral_items
   WHERE loan_id = p_loan_id AND deleted_at IS NULL
   ORDER BY position ASC, created_at ASC
   LIMIT 1;
  IF c.description IS NULL THEN RETURN; END IF;
  PERFORM public.write_market_data_point(
    l.tenant_id, 'loans', l.id, 'pawn', l.principal, l.issue_date,
    c.category, c.description, c.metal_type, c.karat::TEXT, c.weight_grams, c.est_value);
END;
$$;
REVOKE ALL ON FUNCTION public.market_data_pawn_point(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.market_data_loan_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.market_data_pawn_point(NEW.id);
  ELSIF NEW.status = 'voided' AND OLD.status IS DISTINCT FROM 'voided' THEN
    PERFORM public.remove_market_data_point('loans', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_market_data_loan_after_insert ON public.loans;
DROP TRIGGER IF EXISTS trg_market_data_loan ON public.loans;
CREATE TRIGGER trg_market_data_loan
  AFTER INSERT OR UPDATE OF status ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.market_data_loan_trg();

CREATE OR REPLACE FUNCTION public.market_data_collateral_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.market_data_pawn_point(NEW.loan_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_market_data_collateral_after_insert ON public.loan_collateral_items;
DROP TRIGGER IF EXISTS trg_market_data_collateral ON public.loan_collateral_items;
CREATE TRIGGER trg_market_data_collateral
  AFTER INSERT ON public.loan_collateral_items
  FOR EACH ROW EXECUTE FUNCTION public.market_data_collateral_trg();

-- ── Sales (one point per line, when the sale completes) ─────────────────────
CREATE OR REPLACE FUNCTION public.market_data_sale_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v RECORD;
BEGIN
  -- Undone: voided, or every item came back.
  IF TG_OP = 'UPDATE' AND NEW.status IN ('voided', 'fully_returned')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    DELETE FROM public.market_data_points
     WHERE source_table = 'sales'
       AND source_row_id IN (SELECT id FROM public.sale_items WHERE sale_id = NEW.id);
    RETURN NEW;
  END IF;

  IF NEW.status <> 'completed' OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.sale_kind NOT IN ('retail', 'layaway') THEN RETURN NEW; END IF;

  FOR v IN
    SELECT si.id,
           CASE WHEN si.quantity IS NULL OR si.quantity <= 0 THEN si.unit_price
                ELSE ROUND(COALESCE(si.line_total, si.unit_price * si.quantity) / si.quantity, 4)
           END AS amount,
           si.description AS line_description,
           ii.description AS inv_description,
           ii.category, ii.metal, ii.karat, ii.weight_grams, ii.list_price
      FROM public.sale_items si
      LEFT JOIN public.inventory_items ii ON ii.id = si.inventory_item_id
     WHERE si.sale_id = NEW.id AND si.deleted_at IS NULL
  LOOP
    PERFORM public.write_market_data_point(
      NEW.tenant_id, 'sales', v.id, 'sale', v.amount,
      COALESCE(NEW.completed_at, NEW.created_at)::date,
      v.category, COALESCE(v.inv_description, v.line_description),
      v.metal, v.karat, v.weight_grams, v.list_price);
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_market_data_sale_after_completed ON public.sales;
DROP TRIGGER IF EXISTS trg_market_data_sale ON public.sales;
CREATE TRIGGER trg_market_data_sale
  AFTER INSERT OR UPDATE OF status ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.market_data_sale_trg();

-- ── Buys (inventory bought outright: acquired_cost is the price paid) ──────
CREATE OR REPLACE FUNCTION public.market_data_buy_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      PERFORM public.remove_market_data_point('inventory_items', NEW.id);
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.source <> 'bought' OR NEW.acquired_cost IS NULL OR NEW.acquired_cost <= 0 THEN
    RETURN NEW;
  END IF;
  PERFORM public.write_market_data_point(
    NEW.tenant_id, 'inventory_items', NEW.id, 'buy', NEW.acquired_cost, NEW.acquired_at,
    NEW.category, NEW.description, NEW.metal, NEW.karat, NEW.weight_grams, NEW.list_price);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_market_data_buy_after_insert ON public.inventory_items;
DROP TRIGGER IF EXISTS trg_market_data_buy ON public.inventory_items;
CREATE TRIGGER trg_market_data_buy
  AFTER INSERT OR UPDATE OF deleted_at ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.market_data_buy_trg();

-- ── Admin search (vector similarity + filters; never source_tenant_id) ─────
CREATE OR REPLACE FUNCTION public.market_data_search_by_embedding(
  p_query     vector(1536),
  p_threshold FLOAT DEFAULT 0.3,
  p_category  TEXT DEFAULT NULL,
  p_state     TEXT DEFAULT NULL,
  p_since     DATE DEFAULT NULL,
  p_limit     INTEGER DEFAULT 5000
)
RETURNS TABLE (
  id                 UUID,
  transaction_type   TEXT,
  amount             NUMERIC,
  transaction_date   DATE,
  item_description   TEXT,
  item_category      inventory_category,
  state              TEXT,
  similarity         FLOAT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT mdp.id, mdp.transaction_type, mdp.amount, mdp.transaction_date,
         mdp.item_description, mdp.item_category, mdp.state,
         1 - (mdp.item_embedding <=> p_query) AS similarity
    FROM public.market_data_points mdp
   WHERE mdp.item_embedding IS NOT NULL
     AND (mdp.item_embedding <=> p_query) <= p_threshold
     AND (p_category IS NULL OR mdp.item_category::TEXT = p_category)
     AND (p_state IS NULL OR mdp.state = p_state)
     AND (p_since IS NULL OR mdp.transaction_date >= p_since)
   ORDER BY mdp.item_embedding <=> p_query ASC
   LIMIT p_limit;
$$;

-- Called only by the superadmin action through the service-role client.
REVOKE ALL ON FUNCTION public.market_data_search_by_embedding(vector, FLOAT, TEXT, TEXT, DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_data_search_by_embedding(vector, FLOAT, TEXT, TEXT, DATE, INTEGER) TO service_role;

-- ── Backfill: every standing pawn, completed retail / layaway sale, buy ────
SELECT public.market_data_pawn_point(l.id)
  FROM public.loans l
 WHERE l.deleted_at IS NULL AND l.status <> 'voided';

DO $$
DECLARE s RECORD;
BEGIN
  FOR s IN
    SELECT id, tenant_id, completed_at, created_at FROM public.sales
     WHERE status = 'completed' AND deleted_at IS NULL AND sale_kind IN ('retail', 'layaway')
  LOOP
    PERFORM public.write_market_data_point(
      s.tenant_id, 'sales', v.id, 'sale', v.amount,
      COALESCE(s.completed_at, s.created_at)::date,
      v.category, COALESCE(v.inv_description, v.line_description),
      v.metal, v.karat, v.weight_grams, v.list_price)
    FROM (
      SELECT si.id,
             CASE WHEN si.quantity IS NULL OR si.quantity <= 0 THEN si.unit_price
                  ELSE ROUND(COALESCE(si.line_total, si.unit_price * si.quantity) / si.quantity, 4)
             END AS amount,
             si.description AS line_description, ii.description AS inv_description,
             ii.category, ii.metal, ii.karat, ii.weight_grams, ii.list_price
        FROM public.sale_items si
        LEFT JOIN public.inventory_items ii ON ii.id = si.inventory_item_id
       WHERE si.sale_id = s.id AND si.deleted_at IS NULL
    ) v;
  END LOOP;
END $$;

SELECT public.write_market_data_point(
  i.tenant_id, 'inventory_items', i.id, 'buy', i.acquired_cost, i.acquired_at,
  i.category, i.description, i.metal, i.karat, i.weight_grams, i.list_price)
  FROM public.inventory_items i
 WHERE i.source = 'bought' AND i.deleted_at IS NULL AND i.acquired_cost > 0;
