-- 0321 — Fix and send again a MARKETING campaign the carriers rejected (Eddy,
-- 2026-12-18: Eddy's Jewelers' campaign FAILED, USE_CASE_DESCRIPTION — the
-- description said "holiday hours", which is information, not marketing).
--
-- Twilio documents no way to edit a campaign (UsAppToPerson: create / fetch /
-- list / delete only): the failed one is DELETED at Twilio and a new one is
-- created on the SAME marketing Messaging Service; the service and the number
-- are kept. The server deletes it first (resubmitMarketing), then this
-- function — the ONLY writer that may clear marketing_campaign_sid or change a
-- submitted marketing review — and only while that campaign's status is
-- FAILED. What was rejected is kept in marketing_failed_campaigns (append-only:
-- sid, status, error, the review, when, who). The steps then run again from
-- mkt_campaign.

ALTER TABLE public.texting_setups
  ADD COLUMN IF NOT EXISTS marketing_failed_campaigns jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(marketing_failed_campaigns) = 'array' AND pg_column_size(marketing_failed_campaigns) <= 64000);

-- The guard (0310's, plus: the resubmit flag lets ONE thing through — a FAILED
-- marketing campaign cleared with its review replaced — and the failed list
-- only ever grows).
CREATE OR REPLACE FUNCTION public.texting_setups_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_col text;
  v_old text;
  v_new text;
  v_resubmit boolean := coalesce(current_setting('app.texting_marketing_resubmit', true), '') = 'on';
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'texting_setup_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'texting_setup_frozen' USING ERRCODE = 'P0001';
  END IF;

  -- The failed list only grows, and only through the resubmit.
  IF NEW.marketing_failed_campaigns IS DISTINCT FROM OLD.marketing_failed_campaigns
     AND (NOT v_resubmit
          OR jsonb_array_length(NEW.marketing_failed_campaigns) <> jsonb_array_length(OLD.marketing_failed_campaigns) + 1
          OR NOT (NEW.marketing_failed_campaigns @> OLD.marketing_failed_campaigns)) THEN
    RAISE EXCEPTION 'texting_marketing_failed_list_frozen' USING ERRCODE = 'P0001';
  END IF;

  FOREACH v_col IN ARRAY ARRAY['subaccount_sid', 'api_key_sid', 'address_sid', 'customer_profile_sid',
    'business_info_sid', 'rep1_sid', 'rep2_sid', 'address_document_sid', 'trust_product_sid',
    'messaging_profile_sid', 'brand_registration_sid', 'messaging_service_sid', 'campaign_sid',
    'phone_number_sid', 'phone_number', 'number_previous',
    'sending_switched_at', 'sending_switched_by', 'sending_previous',
    'marketing_service_sid', 'marketing_campaign_sid', 'marketing_number_sid', 'marketing_number'] LOOP
    EXECUTE format('SELECT ($1).%1$I::text, ($2).%1$I::text', v_col) INTO v_old, v_new USING OLD, NEW;
    IF v_old IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      -- The one exception: a FAILED marketing campaign cleared by the resubmit.
      IF NOT (v_col = 'marketing_campaign_sid' AND v_resubmit AND v_new IS NULL
              AND upper(coalesce(OLD.marketing_campaign_status, '')) = 'FAILED') THEN
        RAISE EXCEPTION 'texting_setup_result_frozen:%', v_col USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;

  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NOT NULL
     AND (NEW.review IS DISTINCT FROM OLD.review OR NEW.number_mode IS DISTINCT FROM OLD.number_mode) THEN
    RAISE EXCEPTION 'texting_setup_review_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
     AND (NEW.subaccount_sid IS NOT NULL OR NEW.status NOT IN ('draft', 'cancelled')) THEN
    RAISE EXCEPTION 'texting_setup_submit_frozen' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND NEW.subaccount_sid IS NOT NULL THEN
    RAISE EXCEPTION 'texting_setup_cancel_too_late' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.sending_switched_at IS NOT NULL AND OLD.sending_switched_at IS NULL AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_switch_not_approved' USING ERRCODE = 'P0001';
  END IF;

  -- Marketing: frozen once submitted (submission is written once), and only
  -- on a store whose own registration is approved — except the resubmit of a
  -- FAILED campaign.
  IF OLD.marketing_submitted_at IS NOT NULL
     AND (NEW.marketing_submitted_at IS DISTINCT FROM OLD.marketing_submitted_at
          OR NEW.marketing_submitted_by IS DISTINCT FROM OLD.marketing_submitted_by
          OR NEW.marketing_review IS DISTINCT FROM OLD.marketing_review)
     AND NOT (v_resubmit AND upper(coalesce(OLD.marketing_campaign_status, '')) = 'FAILED'
              AND NEW.marketing_campaign_sid IS NULL AND NEW.marketing_submitted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'texting_marketing_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.marketing_submitted_at IS NOT NULL AND OLD.marketing_submitted_at IS NULL AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_marketing_not_approved' USING ERRCODE = 'P0001';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_setups_guard() FROM PUBLIC, anon, authenticated;

-- The resubmit itself. p_failed_sid = the campaign the server just deleted at
-- Twilio (it must still be the recorded, FAILED one: a stale page changes
-- nothing). Answers true when written, false when the row moved on.
CREATE OR REPLACE FUNCTION public.texting_marketing_resubmit(
  p_setup uuid,
  p_failed_sid text,
  p_review jsonb,
  p_actor uuid
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row texting_setups%ROWTYPE;
BEGIN
  IF p_review IS NULL OR jsonb_typeof(p_review) <> 'object' THEN
    RAISE EXCEPTION 'texting_marketing_bad_review' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_row FROM texting_setups WHERE id = p_setup FOR UPDATE;
  IF NOT FOUND OR v_row.marketing_campaign_sid IS DISTINCT FROM p_failed_sid
     OR upper(coalesce(v_row.marketing_campaign_status, '')) <> 'FAILED' THEN
    RETURN false;
  END IF;
  PERFORM set_config('app.texting_marketing_resubmit', 'on', true);
  UPDATE texting_setups SET
    marketing_failed_campaigns = marketing_failed_campaigns || jsonb_build_array(jsonb_build_object(
      'sid', v_row.marketing_campaign_sid,
      'status', v_row.marketing_campaign_status,
      'error', v_row.marketing_last_error,
      'review', v_row.marketing_review,
      'submitted_at', v_row.marketing_submitted_at,
      'replaced_at', now(),
      'replaced_by', p_actor)),
    marketing_campaign_sid = NULL,
    marketing_campaign_status = NULL,
    marketing_review = p_review,
    marketing_submitted_at = now(),
    marketing_submitted_by = p_actor,
    marketing_status = 'running',
    marketing_steps_done = array_remove(array_remove(marketing_steps_done, 'mkt_campaign'), 'mkt_campaign_review'),
    marketing_reviewed_at = NULL,
    marketing_last_error = NULL,
    marketing_last_error_at = NULL,
    marketing_lease_until = NULL,
    updated_by = p_actor
  WHERE id = p_setup;
  PERFORM set_config('app.texting_marketing_resubmit', 'off', true);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_marketing_resubmit(uuid, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.texting_marketing_resubmit(uuid, text, jsonb, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
