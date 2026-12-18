-- 0329: commissions per salesperson (Eddy, 2026-12-18 brainstorm #6; his
-- answers 2026-12-19): the CLERK WHO RANG IT earns (a layaway: who opened
-- it); a % per person, and an optional % by category for everyone that wins
-- over the person's; on the sale price after line + sale discounts, before
-- tax and shipping; retail, layaways (at payoff), repairs (at pickup), online
-- and channel sales. A void / return / reopen takes it back.
--
--   commission_rates     a person's % (user_id) OR a category's % (category:
--                        an inventory category, 'repair', or 'other' = a line
--                        with no piece). pct is a FRACTION, numeric(6,4).
--   commission_settings  who gets website / channel sales nobody rang
--                        (online_user_id; NULL = nobody). A live sale goes to
--                        the clerk who held it.
--   commission_entries   the LEDGER, append-only, written ONLY by
--                        commission_sync_sale / commission_sync_repair (flag
--                        app.commission_write). One line earns under ONE
--                        person at ONE rate, frozen at its first entry; every
--                        later change is a +/- row on its own day.
--
-- The sync works out what each line SHOULD have earned now (a completed /
-- returned sale that is not voided and not imported: the line's net × the
-- part not returned; anything else: 0) and writes the difference. A line's
-- first earning comes only when its sale completes (or a repair is picked
-- up): a rate set later never reaches back.
--
-- RLS on, NO policy, all three: the service role after the permission check
-- (team.commissions_view / _all / _rules, catalog 30).

CREATE TABLE IF NOT EXISTS public.commission_rates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  user_id     UUID REFERENCES auth.users(id),
  category    TEXT CHECK (category IS NULL OR category ~ '^[a-z_]{1,40}$'),
  pct         NUMERIC(6,4) NOT NULL CHECK (pct >= 0 AND pct <= 1),
  updated_by  UUID REFERENCES auth.users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT commission_rates_one_key CHECK ((user_id IS NULL) <> (category IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_rates_user ON public.commission_rates (tenant_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_rates_category ON public.commission_rates (tenant_id, category) WHERE category IS NOT NULL;
ALTER TABLE public.commission_rates ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.commission_settings (
  tenant_id       UUID PRIMARY KEY REFERENCES public.tenants(id),
  online_user_id  UUID REFERENCES auth.users(id),
  updated_by      UUID REFERENCES auth.users(id),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.commission_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.commission_entries (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  user_id           UUID NOT NULL REFERENCES auth.users(id),
  source            TEXT NOT NULL CHECK (source IN ('sale', 'repair')),
  sale_id           UUID REFERENCES public.sales(id),
  sale_item_id      UUID REFERENCES public.sale_items(id),
  repair_ticket_id  UUID REFERENCES public.repair_tickets(id),
  category          TEXT,
  reason            TEXT NOT NULL CHECK (reason IN ('earned', 'returned', 'voided', 'reopened', 'restored', 'adjusted')),
  basis             NUMERIC(18,4) NOT NULL,
  rate              NUMERIC(6,4) NOT NULL CHECK (rate >= 0 AND rate <= 1),
  amount            NUMERIC(18,4) NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT commission_entries_target CHECK (
    (source = 'sale' AND sale_id IS NOT NULL AND sale_item_id IS NOT NULL AND repair_ticket_id IS NULL)
    OR (source = 'repair' AND repair_ticket_id IS NOT NULL AND sale_id IS NULL AND sale_item_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_commission_entries_when ON public.commission_entries (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_commission_entries_user ON public.commission_entries (tenant_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_commission_entries_line ON public.commission_entries (sale_item_id) WHERE sale_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_commission_entries_repair ON public.commission_entries (repair_ticket_id) WHERE repair_ticket_id IS NOT NULL;
ALTER TABLE public.commission_entries ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.commission_entries_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'commission_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.commission_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'commission_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_commission_entries_guard ON public.commission_entries;
CREATE TRIGGER trg_commission_entries_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.commission_entries
  FOR EACH ROW EXECUTE FUNCTION public.commission_entries_guard();

-- The rate for a person on a line of this category: the category's % wins,
-- else the person's %, else none (NULL = no commission).
CREATE OR REPLACE FUNCTION public.commission_rate_for(p_tenant UUID, p_user UUID, p_category TEXT)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT pct FROM commission_rates WHERE tenant_id = p_tenant AND category = p_category),
    (SELECT pct FROM commission_rates WHERE tenant_id = p_tenant AND user_id = p_user))
$$;

-- Who earns a sale: who rang it; a live sale's holder; else the store's
-- online person; else nobody.
CREATE OR REPLACE FUNCTION public.commission_earner_of_sale(p_sale sales)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    p_sale.created_by,
    (SELECT o.created_by FROM online_orders o WHERE o.sale_id = p_sale.id AND o.created_by IS NOT NULL ORDER BY o.created_at LIMIT 1),
    (SELECT s.online_user_id FROM commission_settings s WHERE s.tenant_id = p_sale.tenant_id))
$$;

CREATE OR REPLACE FUNCTION public.commission_sync_sale(p_sale_id UUID, p_first_ok BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s sales%ROWTYPE;
  li RECORD;
  v_counts BOOLEAN;
  v_sum_lines NUMERIC;
  v_net NUMERIC;
  v_target_basis NUMERIC;
  v_have_basis NUMERIC;
  v_have_amount NUMERIC;
  v_user UUID;
  v_rate NUMERIC;
  v_cat TEXT;
  v_target_amount NUMERIC;
  v_reason TEXT;
BEGIN
  SELECT * INTO s FROM sales WHERE id = p_sale_id;
  IF NOT FOUND THEN RETURN; END IF;
  v_counts := s.status IN ('completed', 'partial_returned', 'fully_returned')
              AND s.voided_at IS NULL AND s.legacy_ref IS NULL;
  -- The sale-level discount is shared over the lines by their totals (shipping left out).
  SELECT coalesce(sum(line_total), 0) INTO v_sum_lines FROM sale_items
   WHERE sale_id = s.id AND deleted_at IS NULL AND NOT (inventory_item_id IS NULL AND description = 'Shipping');

  PERFORM set_config('app.commission_write', 'on', true);
  FOR li IN
    SELECT si.*, ii.category::text AS piece_category
      FROM sale_items si LEFT JOIN inventory_items ii ON ii.id = si.inventory_item_id
     WHERE si.sale_id = s.id AND NOT (si.inventory_item_id IS NULL AND si.description = 'Shipping')
  LOOP
    SELECT coalesce(sum(basis), 0), coalesce(sum(amount), 0) INTO v_have_basis, v_have_amount
      FROM commission_entries WHERE sale_item_id = li.id;
    -- The frozen earner / rate of this line, if it ever earned.
    SELECT user_id, rate, category INTO v_user, v_rate, v_cat
      FROM commission_entries WHERE sale_item_id = li.id ORDER BY created_at, id LIMIT 1;
    IF NOT FOUND THEN
      IF NOT p_first_ok OR NOT v_counts THEN CONTINUE; END IF;
      v_user := commission_earner_of_sale(s);
      v_cat := coalesce(li.piece_category, 'other');
      v_rate := commission_rate_for(s.tenant_id, v_user, v_cat);
      IF v_user IS NULL OR v_rate IS NULL OR v_rate <= 0 THEN CONTINUE; END IF;
    END IF;

    IF v_counts AND li.deleted_at IS NULL AND li.quantity > 0 THEN
      v_net := li.line_total - CASE WHEN v_sum_lines > 0 THEN s.discount_amount * li.line_total / v_sum_lines ELSE 0 END;
      v_target_basis := round(greatest(v_net, 0) * (li.quantity - li.returned_qty) / li.quantity, 2);
    ELSE
      v_target_basis := 0;
    END IF;
    v_target_amount := round(v_target_basis * v_rate, 2);
    IF v_target_amount = v_have_amount AND v_target_basis = v_have_basis THEN CONTINUE; END IF;

    v_reason := CASE
      WHEN v_target_basis > v_have_basis AND v_have_basis = 0 AND NOT EXISTS (SELECT 1 FROM commission_entries WHERE sale_item_id = li.id) THEN 'earned'
      WHEN v_target_basis > v_have_basis THEN 'restored'
      WHEN s.voided_at IS NOT NULL OR s.status = 'voided' THEN 'voided'
      WHEN s.status = 'open' THEN 'reopened'
      WHEN li.returned_qty > 0 THEN 'returned'
      ELSE 'adjusted' END;
    INSERT INTO commission_entries (tenant_id, user_id, source, sale_id, sale_item_id, category, reason, basis, rate, amount)
    VALUES (s.tenant_id, v_user, 'sale', s.id, li.id, v_cat, v_reason,
            v_target_basis - v_have_basis, v_rate, v_target_amount - v_have_amount);
  END LOOP;
  PERFORM set_config('app.commission_write', 'off', true);
END $$;

-- A repair earns the work's price when picked up (quote_amount, before tax),
-- for whoever took it in; leaving 'picked_up' takes it back.
CREATE OR REPLACE FUNCTION public.commission_sync_repair(p_ticket_id UUID, p_first_ok BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t repair_tickets%ROWTYPE;
  v_target_basis NUMERIC;
  v_have_basis NUMERIC;
  v_have_amount NUMERIC;
  v_user UUID;
  v_rate NUMERIC;
  v_target_amount NUMERIC;
BEGIN
  SELECT * INTO t FROM repair_tickets WHERE id = p_ticket_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT coalesce(sum(basis), 0), coalesce(sum(amount), 0) INTO v_have_basis, v_have_amount
    FROM commission_entries WHERE repair_ticket_id = t.id;
  SELECT user_id, rate INTO v_user, v_rate FROM commission_entries WHERE repair_ticket_id = t.id ORDER BY created_at, id LIMIT 1;
  IF NOT FOUND THEN
    IF NOT p_first_ok THEN RETURN; END IF;
    v_user := t.created_by;
    v_rate := commission_rate_for(t.tenant_id, v_user, 'repair');
    IF v_user IS NULL OR v_rate IS NULL OR v_rate <= 0 THEN RETURN; END IF;
  END IF;
  v_target_basis := CASE WHEN t.status = 'picked_up' AND t.deleted_at IS NULL THEN round(greatest(coalesce(t.quote_amount, 0), 0), 2) ELSE 0 END;
  v_target_amount := round(v_target_basis * v_rate, 2);
  IF v_target_amount = v_have_amount AND v_target_basis = v_have_basis THEN RETURN; END IF;
  PERFORM set_config('app.commission_write', 'on', true);
  INSERT INTO commission_entries (tenant_id, user_id, source, repair_ticket_id, category, reason, basis, rate, amount)
  VALUES (t.tenant_id, v_user, 'repair', t.id, 'repair',
          CASE WHEN v_target_basis > v_have_basis THEN (CASE WHEN v_have_basis = 0 THEN 'earned' ELSE 'restored' END) ELSE 'voided' END,
          v_target_basis - v_have_basis, v_rate, v_target_amount - v_have_amount);
  PERFORM set_config('app.commission_write', 'off', true);
END $$;

-- ── The triggers: commissions never block a sale ─────────────────────────────
CREATE OR REPLACE FUNCTION public.commission_on_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM commission_sync_sale(NEW.id, OLD.status = 'open' AND NEW.status = 'completed');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'commission sync failed for sale %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_commission_on_sale ON public.sales;
CREATE TRIGGER trg_commission_on_sale
  AFTER UPDATE OF status, voided_at ON public.sales
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.voided_at IS DISTINCT FROM NEW.voided_at)
  EXECUTE FUNCTION public.commission_on_sale();

CREATE OR REPLACE FUNCTION public.commission_on_sale_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM commission_sync_sale(NEW.sale_id, FALSE);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'commission sync failed for sale %: %', NEW.sale_id, SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_commission_on_sale_item ON public.sale_items;
CREATE TRIGGER trg_commission_on_sale_item
  AFTER UPDATE OF returned_qty, deleted_at ON public.sale_items
  FOR EACH ROW WHEN (OLD.returned_qty IS DISTINCT FROM NEW.returned_qty OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION public.commission_on_sale_item();

CREATE OR REPLACE FUNCTION public.commission_on_repair()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM commission_sync_repair(NEW.id, NEW.status = 'picked_up' AND OLD.status IS DISTINCT FROM 'picked_up');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'commission sync failed for repair %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_commission_on_repair ON public.repair_tickets;
CREATE TRIGGER trg_commission_on_repair
  AFTER UPDATE OF status, deleted_at ON public.repair_tickets
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION public.commission_on_repair();

REVOKE ALL ON FUNCTION public.commission_entries_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_rate_for(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_earner_of_sale(sales) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_sync_sale(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_sync_repair(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_on_sale() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_on_sale_item() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commission_on_repair() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
