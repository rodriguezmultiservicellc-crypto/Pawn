-- 0315 — Leave a person out of a DRAFT campaign's list (Eddy, 2026-12-18:
-- "I want to see the customers being sent … it says 2 but it should be 1").
-- The draft page now lists who will get it; "Leave out" takes one person off
-- before the campaign starts. Only a draft (nothing sent, nothing charged), so
-- the row is simply removed; building the list again brings everyone back.

CREATE OR REPLACE FUNCTION public.text_campaign_leave_out(p_tenant uuid, p_campaign uuid, p_recipient uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM text_campaigns WHERE id = p_campaign AND tenant_id = p_tenant AND status = 'draft' FOR UPDATE) THEN
    RAISE EXCEPTION 'text_campaign_not_draft' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_campaign_write', 'on', true);
  DELETE FROM text_campaign_recipients
   WHERE id = p_recipient AND campaign_id = p_campaign AND tenant_id = p_tenant AND status = 'queued';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.text_campaign_write', 'off', true);
  RETURN v_n = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_leave_out(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_leave_out(uuid, uuid, uuid) TO service_role;
