-- 0332: UNDO on Memo stock (Eddy, 2026-12-19: "after I choose returned to
-- vendor, bought it or changed, I want an undo button in case I made a
-- mistake").
--
-- Nothing is erased (rule 2): an undo is a new fact.
--
--   Undo an END (returned | bought | cancelled) = memo_end_undo():
--     the ended memo is stamped undone_at / undone_by / undone_to (write-once)
--     and a NEW memo row puts the piece back on memo (started_how 'undo'),
--     same vendor, cost, return-by and notes. Refused unless nothing happened
--     since: it is the piece's latest memo, not undone already, the piece is
--     not deleted and is still where the end left it —
--       returned  → the piece is still 'returned' (goes back to 'available')
--       bought    → the piece is available / held, its MB- bill unpaid and
--                   not voided (the bill is VOIDED: "Undone: back on memo")
--       cancelled → the piece is available / held, on no other memo
--     A memo ended by a SALE is undone by undoing the sale (patches/0325).
--
--   Undo a CHANGE = memo_edit_undo(): every memo_edit now writes an
--     inventory_memo_edits row (old / new); the LATEST not-undone change of
--     an OPEN memo can be undone, which puts the old values back (cost →
--     cost_basis too) and stamps the change undone.
--
-- RLS: inventory_memo_edits on, NO policy (service role after
-- 'inventory.memo'). No existing policy is touched (rule 1).

ALTER TABLE public.inventory_memos
  ADD COLUMN IF NOT EXISTS undone_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS undone_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS undone_to UUID REFERENCES public.inventory_memos(id);
ALTER TABLE public.inventory_memos DROP CONSTRAINT IF EXISTS inventory_memos_started_how_check;
ALTER TABLE public.inventory_memos ADD CONSTRAINT inventory_memos_started_how_check
  CHECK (started_how IN ('marked', 'sale_undone', 'undo'));
DO $$ BEGIN
  ALTER TABLE public.inventory_memos ADD CONSTRAINT inventory_memos_undone_shape
    CHECK ((undone_at IS NULL) = (undone_to IS NULL) AND (undone_at IS NULL OR ended_at IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.inventory_memo_edits (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id),
  memo_id    UUID NOT NULL REFERENCES public.inventory_memos(id),
  old        JSONB NOT NULL,
  new        JSONB NOT NULL,
  edited_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_by  UUID REFERENCES auth.users(id),
  undone_at  TIMESTAMPTZ,
  undone_by  UUID REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_memo_edits_memo ON public.inventory_memo_edits (memo_id, edited_at DESC);
ALTER TABLE public.inventory_memo_edits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.inventory_memo_edits_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001'; END IF;
  IF current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (
       (NEW.tenant_id, NEW.memo_id, NEW.old, NEW.new, NEW.edited_at, NEW.edited_by)
         IS DISTINCT FROM (OLD.tenant_id, OLD.memo_id, OLD.old, OLD.new, OLD.edited_at, OLD.edited_by)
       OR OLD.undone_at IS NOT NULL) THEN
    RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_memo_edits_guard ON public.inventory_memo_edits;
CREATE TRIGGER trg_inventory_memo_edits_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_memo_edits
  FOR EACH ROW EXECUTE FUNCTION public.inventory_memo_edits_guard();

-- An ended memo: only the undo stamp may be written, once (0325's guard + it).
CREATE OR REPLACE FUNCTION public.inventory_memos_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.memo_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.item_id, NEW.vendor_id, NEW.started_at, NEW.started_by, NEW.started_how)
       IS DISTINCT FROM (OLD.tenant_id, OLD.item_id, OLD.vendor_id, OLD.started_at, OLD.started_by, OLD.started_how) THEN
      RAISE EXCEPTION 'memo_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.ended_at IS NOT NULL THEN
      -- The undo stamp, once, and nothing else.
      IF OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL
         AND current_setting('app.memo_undo', true) = 'on'
         AND (NEW.cost, NEW.return_by, NEW.notes, NEW.ended_at, NEW.ended_by, NEW.end_kind, NEW.end_note, NEW.bill_id, NEW.sale_id)
             IS NOT DISTINCT FROM (OLD.cost, OLD.return_by, OLD.notes, OLD.ended_at, OLD.ended_by, OLD.end_kind, OLD.end_note, OLD.bill_id, OLD.sale_id) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'memo_ended' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.undone_at IS NOT NULL THEN RAISE EXCEPTION 'memo_guarded' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- memo_edit (0325) + the change row, so it can be undone.
CREATE OR REPLACE FUNCTION public.memo_edit(
  p_tenant UUID, p_actor UUID, p_memo UUID, p_cost NUMERIC, p_return_by DATE, p_notes TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m inventory_memos%ROWTYPE;
  v_cost NUMERIC := round(p_cost, 2);
  v_notes TEXT := NULLIF(btrim(coalesce(p_notes, '')), '');
  v_old JSONB;
  v_new JSONB;
  v_edit UUID;
BEGIN
  SELECT * INTO m FROM inventory_memos WHERE id = p_memo AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'memo_not_found' USING ERRCODE = 'P0001'; END IF;
  IF m.ended_at IS NOT NULL THEN RAISE EXCEPTION 'memo_ended' USING ERRCODE = 'P0001'; END IF;
  IF v_cost IS NULL OR v_cost <= 0 THEN RAISE EXCEPTION 'memo_cost_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 500 THEN RAISE EXCEPTION 'memo_notes_too_long' USING ERRCODE = 'P0001'; END IF;
  v_old := jsonb_build_object('cost', m.cost, 'return_by', m.return_by, 'notes', m.notes);
  v_new := jsonb_build_object('cost', v_cost, 'return_by', p_return_by, 'notes', v_notes);
  PERFORM set_config('app.memo_write', 'on', true);
  UPDATE inventory_memos SET cost = v_cost, return_by = p_return_by, notes = v_notes WHERE id = m.id;
  UPDATE inventory_items SET cost_basis = v_cost, updated_by = p_actor WHERE id = m.item_id;
  INSERT INTO inventory_memo_edits (tenant_id, memo_id, old, new, edited_by)
  VALUES (p_tenant, m.id, v_old, v_new, p_actor) RETURNING id INTO v_edit;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('edit_id', v_edit, 'old', v_old, 'new', v_new);
END $$;

-- Undo the latest change of an open memo.
CREATE OR REPLACE FUNCTION public.memo_edit_undo(p_tenant UUID, p_actor UUID, p_edit UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e inventory_memo_edits%ROWTYPE;
  m inventory_memos%ROWTYPE;
  v_cost NUMERIC;
BEGIN
  SELECT * INTO e FROM inventory_memo_edits WHERE id = p_edit AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'memo_undo_not_found' USING ERRCODE = 'P0001'; END IF;
  IF e.undone_at IS NOT NULL THEN RAISE EXCEPTION 'memo_undo_done' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO m FROM inventory_memos WHERE id = e.memo_id FOR UPDATE;
  IF m.ended_at IS NOT NULL THEN RAISE EXCEPTION 'memo_undo_later' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM inventory_memo_edits x WHERE x.memo_id = m.id AND x.undone_at IS NULL
               AND (x.edited_at, x.id) > (e.edited_at, e.id)) THEN
    RAISE EXCEPTION 'memo_undo_later' USING ERRCODE = 'P0001';
  END IF;
  v_cost := (e.old->>'cost')::NUMERIC;
  PERFORM set_config('app.memo_write', 'on', true);
  UPDATE inventory_memos
     SET cost = v_cost, return_by = NULLIF(e.old->>'return_by', '')::DATE, notes = e.old->>'notes'
   WHERE id = m.id;
  UPDATE inventory_items SET cost_basis = v_cost, updated_by = p_actor WHERE id = m.item_id;
  UPDATE inventory_memo_edits SET undone_at = now(), undone_by = p_actor WHERE id = e.id;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('memo_id', m.id, 'item_id', m.item_id, 'restored', e.old, 'undid', e.new);
END $$;

-- Undo returned / bought / cancelled: the piece back on memo.
CREATE OR REPLACE FUNCTION public.memo_end_undo(p_tenant UUID, p_actor UUID, p_memo UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m inventory_memos%ROWTYPE;
  i inventory_items%ROWTYPE;
  b inventory_receipts%ROWTYPE;
  v_new UUID;
BEGIN
  SELECT * INTO m FROM inventory_memos WHERE id = p_memo AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'memo_undo_not_found' USING ERRCODE = 'P0001'; END IF;
  IF m.ended_at IS NULL OR m.end_kind NOT IN ('returned', 'bought', 'cancelled') THEN
    RAISE EXCEPTION 'memo_undo_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF m.undone_at IS NOT NULL THEN RAISE EXCEPTION 'memo_undo_done' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO i FROM inventory_items WHERE id = m.item_id FOR UPDATE;
  IF i.deleted_at IS NOT NULL OR i.memo_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM inventory_memos x WHERE x.item_id = m.item_id AND x.started_at > m.started_at) THEN
    RAISE EXCEPTION 'memo_undo_later' USING ERRCODE = 'P0001';
  END IF;
  IF m.end_kind = 'returned' AND i.status <> 'returned' THEN
    RAISE EXCEPTION 'memo_undo_piece:%', i.status USING ERRCODE = 'P0001';
  END IF;
  IF m.end_kind IN ('bought', 'cancelled') AND i.status NOT IN ('available', 'held') THEN
    RAISE EXCEPTION 'memo_undo_piece:%', i.status USING ERRCODE = 'P0001';
  END IF;
  IF m.end_kind = 'bought' THEN
    SELECT * INTO b FROM inventory_receipts WHERE id = m.bill_id FOR UPDATE;
    IF b.voided_at IS NOT NULL OR b.paid_total > 0 THEN
      RAISE EXCEPTION 'memo_undo_bill_paid' USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.receipt_void', 'on', true);
    UPDATE inventory_receipts
       SET voided_at = now(), voided_by = p_actor, void_reason = 'Undone: the piece is back on memo'
     WHERE id = b.id;
    PERFORM set_config('app.receipt_void', 'off', true);
  END IF;

  PERFORM set_config('app.memo_write', 'on', true);
  INSERT INTO inventory_memos (tenant_id, item_id, vendor_id, cost, return_by, notes, started_by, started_how)
  VALUES (m.tenant_id, m.item_id, m.vendor_id, m.cost, m.return_by, m.notes, p_actor, 'undo')
  RETURNING id INTO v_new;
  PERFORM set_config('app.memo_undo', 'on', true);
  UPDATE inventory_memos SET undone_at = now(), undone_by = p_actor, undone_to = v_new WHERE id = m.id;
  PERFORM set_config('app.memo_undo', 'off', true);
  UPDATE inventory_items
     SET memo_id = v_new, cost_basis = m.cost, updated_by = p_actor,
         status = CASE WHEN m.end_kind = 'returned' THEN 'available'::inventory_status ELSE status END
   WHERE id = i.id;
  PERFORM set_config('app.memo_write', 'off', true);
  RETURN jsonb_build_object('item_id', i.id, 'sku', i.sku, 'undid', m.end_kind, 'memo_id', v_new, 'bill_voided', b.receipt_number);
END $$;

REVOKE ALL ON FUNCTION public.memo_edit_undo(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_end_undo(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.memo_edit(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_memo_edits_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.memo_edit_undo(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.memo_end_undo(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.memo_edit(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
