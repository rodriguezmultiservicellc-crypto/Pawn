-- 0209 — Repair quick intake from a phone (Eddy, 2026-12-08: "get the
-- envelope number first then take images … the repair will continue on the
-- computer").
--
-- 1. A repair draft may be saved WITHOUT a customer: the phone writes only the
--    envelope number and the item photos; the computer picks the customer when
--    it continues the draft (New repair ticket refuses to open a ticket without
--    one, as before). No RLS change.
-- 2. A number written on an open repair draft is IN USE: the generated
--    envelope numbers skip it, like an open repair ticket or an active layaway,
--    so no other envelope gets that number before the ticket is opened.

ALTER TABLE repair_drafts ALTER COLUMN customer_id DROP NOT NULL;

COMMENT ON COLUMN repair_drafts.customer_id IS
  'NULL = a quick intake from a phone (envelope number + photos, patches/0209); the computer picks the customer.';

CREATE OR REPLACE FUNCTION public.envelope_number_in_use(p_tenant UUID, p_n INTEGER)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM repair_tickets r
     WHERE r.tenant_id = p_tenant
       AND r.deleted_at IS NULL
       AND r.status NOT IN ('picked_up', 'abandoned', 'voided')
       AND r.tracking_number ~ '^[0-9]{1,9}$'
       AND r.tracking_number::INTEGER = p_n
  ) OR EXISTS (
    SELECT 1 FROM layaways l
     WHERE l.tenant_id = p_tenant
       AND l.deleted_at IS NULL
       AND l.status = 'active'
       AND l.tracking_number ~ '^[0-9]{1,9}$'
       AND l.tracking_number::INTEGER = p_n
  ) OR EXISTS (
    SELECT 1 FROM repair_drafts d
     WHERE d.tenant_id = p_tenant
       AND d.deleted_at IS NULL
       AND (d.payload->>'tracking_number') ~ '^[0-9]{1,9}$'
       AND (d.payload->>'tracking_number')::INTEGER = p_n
  );
$$;

REVOKE ALL ON FUNCTION public.envelope_number_in_use(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.envelope_number_in_use(UUID, INTEGER) TO service_role;

NOTIFY pgrst, 'reload schema';
