-- 0324 — RingCentral phone system (Eddy, 2026-12-18: "add the ring central like
-- luna azul"; modeled on Luna Azul's RC1-RC4, read only, built again here —
-- rule 17).
--
-- The store's OWN RingCentral account (unlike Retell / Twilio, never RMS's):
-- the owner pastes the client id of the store's RingCentral app, its client
-- secret and a JWT credential (Settings → Phone system). The client id is a
-- plain column; the secret, the JWT and the webhook verification token live
-- ONLY in Vault (kinds ringcentral_client_secret / ringcentral_jwt /
-- ringcentral_webhook_token).
--
-- tenants.has_phone_system = the switch (Admin > Tenants > Modules, off by
-- default). Not billed: the store pays RingCentral itself.
--
-- Calls: the store's RingCentral calls go in the SAME phone_calls table as the
-- AI-answered ones (source 'ringcentral', one row per telephony session), so
-- Messaging → Calls lists both. Written ONLY by phone_call_rc_event() (the
-- webhook, after the verification token matched): forward-only (ringing →
-- answered → completed / missed) because RingCentral's events arrive out of
-- order, and a call first seen from the caller's leg as 'outbound' is turned
-- 'inbound' once (never back).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_phone_system boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ringcentral_client_id text
    CHECK (ringcentral_client_id IS NULL OR ringcentral_client_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  ADD COLUMN IF NOT EXISTS ringcentral_identity text
    CHECK (ringcentral_identity IS NULL OR length(ringcentral_identity) <= 200),
  ADD COLUMN IF NOT EXISTS ringcentral_subscription_id text
    CHECK (ringcentral_subscription_id IS NULL OR length(ringcentral_subscription_id) BETWEEN 4 AND 100),
  ADD COLUMN IF NOT EXISTS ringcentral_subscription_expires_at timestamptz;

-- ── phone_calls takes RingCentral sessions ──────────────────────────────
ALTER TABLE public.phone_calls ALTER COLUMN retell_call_id DROP NOT NULL;
ALTER TABLE public.phone_calls
  ADD COLUMN IF NOT EXISTS rc_session_id text CHECK (rc_session_id IS NULL OR length(rc_session_id) BETWEEN 4 AND 120),
  ADD COLUMN IF NOT EXISTS answered_at timestamptz;

ALTER TABLE public.phone_calls DROP CONSTRAINT IF EXISTS phone_calls_source_check;
ALTER TABLE public.phone_calls ADD CONSTRAINT phone_calls_source_check CHECK (source IN ('retell', 'ringcentral'));
ALTER TABLE public.phone_calls DROP CONSTRAINT IF EXISTS phone_calls_status_check;
ALTER TABLE public.phone_calls ADD CONSTRAINT phone_calls_status_check
  CHECK (status IN ('ringing', 'answered', 'completed', 'missed'));
ALTER TABLE public.phone_calls DROP CONSTRAINT IF EXISTS phone_calls_source_ids;
ALTER TABLE public.phone_calls ADD CONSTRAINT phone_calls_source_ids CHECK (
  (source = 'retell' AND retell_call_id IS NOT NULL AND rc_session_id IS NULL)
  OR (source = 'ringcentral' AND rc_session_id IS NOT NULL AND retell_call_id IS NULL)
);
-- A Retell call is only ever finished (ringing / answered are RingCentral's live states).
ALTER TABLE public.phone_calls DROP CONSTRAINT IF EXISTS phone_calls_retell_status;
ALTER TABLE public.phone_calls ADD CONSTRAINT phone_calls_retell_status
  CHECK (source <> 'retell' OR status IN ('completed', 'missed'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_phone_calls_rc_session
  ON public.phone_calls (tenant_id, rc_session_id) WHERE rc_session_id IS NOT NULL;

-- The guard: same flag, the ids and the source frozen (NULL-safe now).
CREATE OR REPLACE FUNCTION public.phone_calls_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'phone_calls_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF coalesce(current_setting('app.phone_call_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'phone_calls_by_function' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id <> OLD.tenant_id
                           OR NEW.source <> OLD.source
                           OR NEW.retell_call_id IS DISTINCT FROM OLD.retell_call_id
                           OR NEW.rc_session_id IS DISTINCT FROM OLD.rc_session_id) THEN
    RAISE EXCEPTION 'phone_calls_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_calls_guard() FROM PUBLIC, anon, authenticated;

-- The ONE live customer of the store with this 10-digit phone (phone or
-- alternate phone), else NULL.
CREATE OR REPLACE FUNCTION public.phone_call_customer_of(p_tenant uuid, p_key text)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(c.id::text)::uuid END
    FROM customers c
   WHERE p_key ~ '^[0-9]{10}$'
     AND c.tenant_id = p_tenant AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
     AND (text_phone_key(c.phone) = p_key OR text_phone_key(c.phone_alt) = p_key);
$$;
REVOKE ALL ON FUNCTION public.phone_call_customer_of(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_call_customer_of(uuid, text) TO service_role;

-- The RingCentral webhook's one writer. p_step: ringing | answered | ended |
-- voicemail (the app maps RingCentral's status codes — rcStepOf, change both).
-- 'ended' = completed when the call was answered, else missed; 'voicemail' =
-- missed. Returns the call's id, or NULL when the store does not have the
-- phone system on (nothing written).
CREATE OR REPLACE FUNCTION public.phone_call_rc_event(
  p_tenant uuid,
  p_session text,
  p_direction text,
  p_from text,
  p_to text,
  p_step text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rank_of CONSTANT jsonb := '{"ringing":0,"answered":1,"completed":2,"missed":2}';
  v_row phone_calls%ROWTYPE;
  v_id uuid;
  v_status text;
  v_key text;
  v_fix boolean;
  v_adv boolean;
  v_now timestamptz := now();
BEGIN
  IF p_direction NOT IN ('inbound', 'outbound') OR p_step NOT IN ('ringing', 'answered', 'ended', 'voicemail') THEN
    RAISE EXCEPTION 'phone_call_rc_bad_event' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant AND has_phone_system) THEN
    RETURN NULL;
  END IF;

  v_key := text_phone_key(CASE WHEN p_direction = 'outbound' THEN p_to ELSE p_from END);
  PERFORM set_config('app.phone_call_write', 'on', true);

  -- First sighting.
  v_status := CASE p_step WHEN 'ringing' THEN 'ringing' WHEN 'answered' THEN 'answered' ELSE 'missed' END;
  INSERT INTO phone_calls (tenant_id, source, rc_session_id, direction, from_number, to_number, phone_key, customer_id,
                           status, started_at, answered_at, ended_at)
  VALUES (p_tenant, 'ringcentral', p_session, p_direction, left(p_from, 40), left(p_to, 40), v_key,
          phone_call_customer_of(p_tenant, v_key), v_status, v_now,
          CASE WHEN v_status = 'answered' THEN v_now END,
          CASE WHEN v_status = 'missed' THEN v_now END)
  ON CONFLICT (tenant_id, rc_session_id) WHERE rc_session_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM set_config('app.phone_call_write', 'off', true);
    RETURN v_id;
  END IF;

  SELECT * INTO v_row FROM phone_calls
   WHERE tenant_id = p_tenant AND rc_session_id = p_session
   FOR UPDATE;

  v_status := CASE p_step
                WHEN 'ringing' THEN 'ringing'
                WHEN 'answered' THEN 'answered'
                WHEN 'voicemail' THEN 'missed'
                ELSE CASE WHEN v_row.answered_at IS NOT NULL THEN 'completed' ELSE 'missed' END
              END;
  v_adv := (v_rank_of ->> v_status)::int > (v_rank_of ->> v_row.status)::int;
  v_fix := p_direction = 'inbound' AND v_row.direction = 'outbound';

  IF v_adv OR v_fix THEN
    UPDATE phone_calls SET
      status      = CASE WHEN v_adv THEN v_status ELSE status END,
      answered_at = CASE WHEN v_adv AND v_status = 'answered' AND answered_at IS NULL THEN v_now ELSE answered_at END,
      ended_at    = CASE WHEN v_adv AND v_status IN ('completed', 'missed') THEN v_now ELSE ended_at END,
      duration_s  = CASE WHEN v_adv AND v_status = 'completed' AND answered_at IS NOT NULL
                         THEN greatest(0, round(extract(epoch FROM v_now - answered_at)))::int
                         ELSE duration_s END,
      direction   = CASE WHEN v_fix THEN 'inbound' ELSE direction END,
      from_number = CASE WHEN v_fix THEN left(p_from, 40) ELSE from_number END,
      to_number   = CASE WHEN v_fix THEN left(p_to, 40) ELSE to_number END,
      phone_key   = CASE WHEN v_fix THEN v_key ELSE phone_key END,
      customer_id = CASE WHEN v_fix THEN phone_call_customer_of(p_tenant, v_key) ELSE customer_id END
    WHERE id = v_row.id;
  END IF;
  PERFORM set_config('app.phone_call_write', 'off', true);
  RETURN v_row.id;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_call_rc_event(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_call_rc_event(uuid, text, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
