-- ───────────────────────────────────────────────────────────────────────────
-- 0149 — Lightspeed import: keep the moved layaways in step with Lightspeed
--        (Eddy, 2026-11-30: "update the layaways too with the new payments
--        and balances — we are not ready to roll out")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0148. Append-only.
--
-- While the shop tests Sol Pawn, Lightspeed stays the book for layaways.
-- Each import of a newer sales export brings every layaway that moved here
-- (patches/0148) up to date:
--
--   * payments taken in Lightspeed since → added (sale_payments AND
--     layaway_payments, legacy_ref set: never drawer cash), paid / balance
--     move, and a layaway paid off completes (sale_complete, as at the
--     counter)
--   * voided in Lightspeed → the layaway is cancelled and its sale voided.
--     Any refund was given in Lightspeed: nothing is written for the drawer.
--
-- Nothing else is changed: a different total, a payment Lightspeed no
-- longer shows, a payment taken in Sol Pawn — the importer only REPORTS
-- those (money is never rewritten by an import).
--
-- Writes: ONLY layaways_sync_lightspeed() (service_role, after the route's
-- role check). A payment already there (same legacy_ref) is never added twice.
-- No RLS policy touched.
--
-- Rollback: DROP FUNCTION IF EXISTS public.layaways_sync_lightspeed(uuid, uuid, jsonb);
-- ============================================================================

-- p_sync: [{ legacy_ref (the sale's), cancel: bool,
--            payments: [{ legacy_ref, amount, payment_method, notes, occurred_at }] }]
-- Returns { payments, completed, cancelled }.
CREATE OR REPLACE FUNCTION public.layaways_sync_lightspeed(
  p_tenant_id UUID,
  p_actor     UUID,
  p_sync      JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  x         JSONB;
  v_sale    sales%ROWTYPE;
  v_lay     layaways%ROWTYPE;
  p         RECORD;
  v_added   NUMERIC(18,4);
  n_pay     INTEGER := 0;
  n_done    INTEGER := 0;
  n_cancel  INTEGER := 0;
BEGIN
  IF p_tenant_id IS NULL OR jsonb_typeof(p_sync) <> 'array' THEN
    RAISE EXCEPTION 'layaways_sync_lightspeed: tenant and an array are required';
  END IF;

  FOR x IN SELECT value FROM jsonb_array_elements(p_sync) LOOP
    SELECT * INTO v_sale FROM sales
     WHERE tenant_id = p_tenant_id AND legacy_ref = x->>'legacy_ref' AND deleted_at IS NULL
       FOR UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT * INTO v_lay FROM layaways
     WHERE tenant_id = p_tenant_id AND sale_id = v_sale.id AND deleted_at IS NULL
       FOR UPDATE;
    -- Only a layaway that moved here, and still open.
    IF NOT FOUND OR v_lay.status <> 'active' THEN CONTINUE; END IF;

    v_added := 0;
    FOR p IN
      SELECT * FROM jsonb_to_recordset(COALESCE(x->'payments', '[]'::JSONB)) AS y(
        legacy_ref TEXT, amount NUMERIC, payment_method TEXT, notes TEXT, occurred_at TIMESTAMPTZ)
    LOOP
      IF p.legacy_ref NOT LIKE 'lightspeed:%' OR p.amount = 0 THEN CONTINUE; END IF;
      IF EXISTS (SELECT 1 FROM sale_payments WHERE tenant_id = p_tenant_id AND sale_id = v_sale.id AND legacy_ref = p.legacy_ref) THEN
        CONTINUE;
      END IF;
      INSERT INTO sale_payments (sale_id, tenant_id, legacy_ref, amount, payment_method, notes, occurred_at, created_at, updated_at, performed_by)
      VALUES (v_sale.id, p_tenant_id, p.legacy_ref, p.amount, p.payment_method::payment_method,
              NULLIF(p.notes, ''), p.occurred_at, p.occurred_at, p.occurred_at, p_actor);
      INSERT INTO layaway_payments (layaway_id, tenant_id, legacy_ref, amount, payment_method, notes, occurred_at, created_at, updated_at, performed_by)
      VALUES (v_lay.id, p_tenant_id, p.legacy_ref, p.amount, p.payment_method::payment_method,
              NULLIF(p.notes, ''), p.occurred_at, p.occurred_at, p.occurred_at, p_actor);
      v_added := v_added + p.amount;
      n_pay := n_pay + 1;
    END LOOP;

    IF v_added <> 0 THEN
      UPDATE layaways
         SET paid_total = paid_total + v_added,
             balance_remaining = GREATEST(0, ROUND(total_due, 2) - (paid_total + v_added)),
             updated_by = p_actor
       WHERE id = v_lay.id
       RETURNING * INTO v_lay;
      UPDATE sales SET paid_total = paid_total + v_added, updated_by = p_actor WHERE id = v_sale.id;
    END IF;

    IF COALESCE((x->>'cancel')::BOOLEAN, FALSE) THEN
      UPDATE layaways SET status = 'cancelled', cancelled_at = NOW(), updated_by = p_actor
       WHERE id = v_lay.id;
      UPDATE sales
         SET status = 'voided', is_locked = TRUE, voided_at = NOW(), updated_by = p_actor,
             void_reason = 'Layaway voided in Lightspeed (seen by the sales import).'
       WHERE id = v_sale.id;
      n_cancel := n_cancel + 1;
    ELSIF v_lay.balance_remaining <= 0 THEN
      PERFORM sale_complete(p_tenant_id, v_sale.id, p_actor);
      n_done := n_done + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('payments', n_pay, 'completed', n_done, 'cancelled', n_cancel);
END;
$$;

REVOKE ALL ON FUNCTION public.layaways_sync_lightspeed(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.layaways_sync_lightspeed(UUID, UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- END 0149-lightspeed-layaway-sync.sql
-- ============================================================================
