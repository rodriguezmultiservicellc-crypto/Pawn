-- 0307 — Switch a store's sending to the number "Set up texting" registered
-- (Eddy, 2026-12-17: "yes build the switch to the new texting number").
--
-- Until now an approved setup left sending alone: the store kept the Twilio
-- login typed in Settings > Communications (Eddy's Jewelers: Luna Azul's
-- account …27fb, from +18132965797 — rule 17's open exception).
-- texting_switch_sending() moves sending to the store's OWN subaccount in ONE
-- transaction: the subaccount's auth token (Vault 'twilio_isv_auth_token')
-- becomes the store's 'twilio_auth_token', and settings get the subaccount
-- SID, its Messaging Service (which holds the registered number) and that
-- number. What was there before is kept on the setup row
-- (sending_previous — SIDs and numbers only, never a token), and the switch
-- is written once. The app checks the number at Twilio first and the
-- superadmin presses the button; this function is service role only.
--
-- Refused: setup not approved, campaign not VERIFIED, already switched, a
-- piece of the setup missing, the subaccount's token missing, or two-way
-- texting on (its webhook points at the OLD number — turn it off first, rule 77).

ALTER TABLE public.texting_setups
  ADD COLUMN IF NOT EXISTS sending_switched_at timestamptz,
  ADD COLUMN IF NOT EXISTS sending_switched_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS sending_previous    jsonb
    CHECK (sending_previous IS NULL OR (jsonb_typeof(sending_previous) = 'object' AND pg_column_size(sending_previous) <= 2000));

-- The guard: the switch is written once (the same rule as every result SID).
CREATE OR REPLACE FUNCTION public.texting_setups_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_col text;
  v_old text;
  v_new text;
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

  FOREACH v_col IN ARRAY ARRAY['subaccount_sid', 'api_key_sid', 'address_sid', 'customer_profile_sid',
    'business_info_sid', 'rep1_sid', 'rep2_sid', 'address_document_sid', 'trust_product_sid',
    'messaging_profile_sid', 'brand_registration_sid', 'messaging_service_sid', 'campaign_sid',
    'phone_number_sid', 'phone_number', 'number_previous',
    'sending_switched_at', 'sending_switched_by', 'sending_previous'] LOOP
    EXECUTE format('SELECT ($1).%1$I::text, ($2).%1$I::text', v_col) INTO v_old, v_new USING OLD, NEW;
    IF v_old IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      RAISE EXCEPTION 'texting_setup_result_frozen:%', v_col USING ERRCODE = 'P0001';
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

  -- A switch only on an approved setup.
  IF NEW.sending_switched_at IS NOT NULL AND OLD.sending_switched_at IS NULL AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_switch_not_approved' USING ERRCODE = 'P0001';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_setups_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.texting_switch_sending(
  p_tenant UUID,
  p_user UUID,
  p_check_only BOOLEAN DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r       texting_setups%ROWTYPE;
  s       settings%ROWTYPE;
  v_token TEXT;
  v_prev  jsonb;
BEGIN
  SELECT * INTO r FROM texting_setups WHERE tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'texting_switch_no_setup' USING ERRCODE = 'P0001';
  END IF;
  IF r.sending_switched_at IS NOT NULL THEN
    RAISE EXCEPTION 'texting_switch_already' USING ERRCODE = 'P0001';
  END IF;
  IF r.status <> 'approved' THEN
    RAISE EXCEPTION 'texting_switch_not_approved' USING ERRCODE = 'P0001';
  END IF;
  IF upper(coalesce(r.campaign_status, '')) <> 'VERIFIED' THEN
    RAISE EXCEPTION 'texting_switch_campaign' USING ERRCODE = 'P0001';
  END IF;
  IF r.subaccount_sid IS NULL OR r.messaging_service_sid IS NULL OR r.phone_number IS NULL THEN
    RAISE EXCEPTION 'texting_switch_incomplete' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO s FROM settings WHERE tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'texting_switch_no_settings' USING ERRCODE = 'P0001';
  END IF;
  IF s.text_inbox_enabled THEN
    RAISE EXCEPTION 'texting_switch_inbox_on' USING ERRCODE = 'P0001';
  END IF;

  v_token := get_tenant_secret(p_tenant, 'twilio_isv_auth_token');
  IF v_token IS NULL OR length(v_token) = 0 THEN
    RAISE EXCEPTION 'texting_switch_no_token' USING ERRCODE = 'P0001';
  END IF;

  v_prev := jsonb_build_object(
    'account_sid', s.twilio_account_sid,
    'sms_from', s.twilio_sms_from,
    'phone_number', s.twilio_phone_number,
    'messaging_service_sid', s.twilio_messaging_service_sid
  );
  IF p_check_only THEN
    RETURN v_prev;
  END IF;

  PERFORM set_tenant_secret(p_tenant, 'twilio_auth_token', v_token);
  UPDATE settings
     SET twilio_account_sid = r.subaccount_sid,
         twilio_messaging_service_sid = r.messaging_service_sid,
         twilio_phone_number = r.phone_number,
         twilio_sms_from = r.phone_number
   WHERE tenant_id = p_tenant;
  UPDATE texting_setups
     SET sending_switched_at = now(),
         sending_switched_by = p_user,
         sending_previous = v_prev,
         updated_by = p_user
   WHERE id = r.id;
  RETURN v_prev;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_switch_sending(UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.texting_switch_sending(UUID, UUID, BOOLEAN) TO service_role;
