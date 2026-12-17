-- 0301 — "Set up texting": one store registered as its own business under
-- Sol (ISV) in RMS's Twilio account (Eddy, 2026-12-17; plan
-- docs/superpowers/plans/2026-12-17-sol-texting-isv.md, steps 2 + 3).
--
--   texting_setups   ONE row per store. Run by Sol's superadmin from
--                    Admin > Tenants > the store > Texting. Holds the result
--                    of every Twilio step (each SID is written ONCE and never
--                    changed — a done step is never repeated), the review
--                    form (`review`, frozen at submit), Twilio's review status
--                    for the brand and the campaign, and the last error.
--                    `steps_done` lists the finished steps in order; the next
--                    step is worked out by nextStep() in
--                    src/lib/twilio/onboarding.ts.
--
-- Secrets are NEVER here: the subaccount's auth token and the API key secret
-- Sol makes inside the subaccount live in Vault (set_tenant_secret, kinds
-- 'twilio_isv_auth_token' / 'twilio_isv_api_key_secret').
--
-- Sol acts ONLY on the subaccount recorded here (rule 17: never Luna Azul's).
-- `number_previous` keeps what an EXISTING number of RMS's main account was
-- attached to before it was moved into the store's subaccount, so it can be
-- told / undone by hand.
--
-- RLS on, NO policy: service role after requireSuperAdmin() (and the cron
-- after its secret). No delete. Not copied by tenant_copy_setup; left out of
-- the data export (EXCLUDED_TABLES: Sol's own registration, holds the EIN).
--
-- Rollback: DROP TABLE public.texting_setups; DROP FUNCTION
-- public.texting_setups_guard().

CREATE TABLE IF NOT EXISTS public.texting_setups (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  status                   text NOT NULL DEFAULT 'draft'
                           CHECK (status IN ('draft', 'running', 'waiting_review', 'approved', 'failed', 'cancelled')),
  current_step             text CHECK (current_step IS NULL OR current_step ~ '^[a-z0-9_]{1,40}$'),
  steps_done               text[] NOT NULL DEFAULT '{}',
  -- A step being run (two clicks never run the same step twice).
  lease_until              timestamptz,

  -- The review form. Editable while draft / cancelled; frozen once submitted.
  review                   jsonb,
  submitted_at             timestamptz,
  submitted_by             uuid REFERENCES auth.users(id),

  -- Results, one per step. Written once.
  subaccount_sid           text CHECK (subaccount_sid IS NULL OR subaccount_sid ~ '^AC[0-9a-f]{32}$'),
  api_key_sid              text CHECK (api_key_sid IS NULL OR api_key_sid ~ '^SK[0-9a-f]{32}$'),
  address_sid              text CHECK (address_sid IS NULL OR address_sid ~ '^AD[0-9a-f]{32}$'),
  customer_profile_sid     text CHECK (customer_profile_sid IS NULL OR customer_profile_sid ~ '^BU[0-9a-f]{32}$'),
  business_info_sid        text CHECK (business_info_sid IS NULL OR business_info_sid ~ '^IT[0-9a-f]{32}$'),
  rep1_sid                 text CHECK (rep1_sid IS NULL OR rep1_sid ~ '^IT[0-9a-f]{32}$'),
  rep2_sid                 text CHECK (rep2_sid IS NULL OR rep2_sid ~ '^IT[0-9a-f]{32}$'),
  address_document_sid     text CHECK (address_document_sid IS NULL OR address_document_sid ~ '^RD[0-9a-f]{32}$'),
  trust_product_sid        text CHECK (trust_product_sid IS NULL OR trust_product_sid ~ '^BU[0-9a-f]{32}$'),
  messaging_profile_sid    text CHECK (messaging_profile_sid IS NULL OR messaging_profile_sid ~ '^IT[0-9a-f]{32}$'),
  brand_registration_sid   text CHECK (brand_registration_sid IS NULL OR brand_registration_sid ~ '^BN[0-9a-f]{32}$'),
  messaging_service_sid    text CHECK (messaging_service_sid IS NULL OR messaging_service_sid ~ '^MG[0-9a-f]{32}$'),
  campaign_sid             text CHECK (campaign_sid IS NULL OR campaign_sid ~ '^QE[0-9a-f]{32}$'),
  phone_number_sid         text CHECK (phone_number_sid IS NULL OR phone_number_sid ~ '^PN[0-9a-f]{32}$'),
  phone_number             text CHECK (phone_number IS NULL OR phone_number ~ '^\+1[2-9][0-9]{9}$'),

  -- Buy a new local number, or move an EXISTING number of RMS's main account.
  number_mode              text CHECK (number_mode IS NULL OR number_mode IN ('buy', 'existing')),
  -- What the existing number was attached to before the move (webhook hosts,
  -- messaging service, owning account) — read-only lookup, kept for the record.
  number_previous          jsonb CHECK (number_previous IS NULL OR (jsonb_typeof(number_previous) = 'object' AND pg_column_size(number_previous) <= 4000)),

  -- Twilio's review state (read by the daily job / Continue).
  brand_status             text CHECK (brand_status IS NULL OR length(brand_status) <= 40),
  campaign_status          text CHECK (campaign_status IS NULL OR length(campaign_status) <= 40),
  reviewed_at              timestamptz,

  last_error               text CHECK (last_error IS NULL OR length(last_error) <= 1000),
  last_error_at            timestamptz,

  created_at               timestamptz NOT NULL DEFAULT now(),
  created_by               uuid REFERENCES auth.users(id),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  updated_by               uuid REFERENCES auth.users(id),

  CONSTRAINT texting_setups_review CHECK (review IS NULL OR (jsonb_typeof(review) = 'object' AND pg_column_size(review) <= 16000)),
  CONSTRAINT texting_setups_submitted CHECK ((submitted_at IS NULL) = (submitted_by IS NULL)),
  -- Anything past draft / cancelled was submitted.
  CONSTRAINT texting_setups_status_submitted CHECK (status IN ('draft', 'cancelled') OR submitted_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_texting_setups_waiting ON public.texting_setups (status) WHERE status = 'waiting_review';
ALTER TABLE public.texting_setups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.texting_setups FROM anon, authenticated;

-- Guard: no delete; tenant + creation frozen; every result SID written once;
-- the review frozen at submit; a cancelled setup holds nothing at Twilio.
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
    'phone_number_sid', 'phone_number', 'number_previous'] LOOP
    EXECUTE format('SELECT ($1).%1$I::text, ($2).%1$I::text', v_col) INTO v_old, v_new USING OLD, NEW;
    IF v_old IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      RAISE EXCEPTION 'texting_setup_result_frozen:%', v_col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- The review is frozen while submitted. A submission is taken back (back to
  -- draft, submitted_at cleared) only while nothing exists at Twilio.
  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NOT NULL
     AND (NEW.review IS DISTINCT FROM OLD.review OR NEW.number_mode IS DISTINCT FROM OLD.number_mode) THEN
    RAISE EXCEPTION 'texting_setup_review_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
     AND (NEW.subaccount_sid IS NOT NULL OR NEW.status NOT IN ('draft', 'cancelled')) THEN
    RAISE EXCEPTION 'texting_setup_submit_frozen' USING ERRCODE = 'P0001';
  END IF;

  -- Cancel only before anything was made at Twilio.
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND NEW.subaccount_sid IS NOT NULL THEN
    RAISE EXCEPTION 'texting_setup_cancel_too_late' USING ERRCODE = 'P0001';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.texting_setups_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_texting_setups_guard ON public.texting_setups;
CREATE TRIGGER trg_texting_setups_guard
  BEFORE UPDATE OR DELETE ON public.texting_setups
  FOR EACH ROW EXECUTE FUNCTION public.texting_setups_guard();

NOTIFY pgrst, 'reload schema';
