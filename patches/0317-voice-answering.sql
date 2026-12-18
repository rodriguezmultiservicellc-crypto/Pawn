-- 0317 — AI phone answering through Retell AI (Eddy, 2026-12-18: "install
-- retell ai like luna azul"; modeled on Luna Azul's Phase 1, built again here
-- — rule 17). Decisions (Eddy, same day): RMS's Retell account, like Twilio
-- (Sol verifies Retell's webhooks with that account's webhook key, Vercel
-- RETELL_API_KEY, server only); version 1 = screen calls + take messages; a
-- paid add-on 'voice_answering', price set later (blank = not billed).
--
-- Each store with it gets its OWN Retell agent and number, set up in Retell
-- and recorded here by the superadmin (Admin > Tenants > the store > Modules).
-- The agent's webhook is /api/webhooks/retell/<tenant id>; an event counts
-- only when its agent is THIS store's agent and the store has the switch on.
--
-- phone_calls: one row per Retell call (retell_call_id unique), written ONLY
-- by phone_call_record() (the webhook; call_ended first, call_analyzed fills
-- in the transcript and message). Staff mark a call handled
-- (phone_call_handled). RLS on, NO policy: service role after the permission
-- check ('customers.phone_calls').

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_voice_answering boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS retell_agent_id text
    CHECK (retell_agent_id IS NULL OR retell_agent_id ~ '^[A-Za-z0-9_-]{6,100}$'),
  ADD COLUMN IF NOT EXISTS retell_number text
    CHECK (retell_number IS NULL OR retell_number ~ '^\+[1-9][0-9]{7,14}$');
-- One agent answers for one store only.
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_retell_agent ON public.tenants (retell_agent_id) WHERE retell_agent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.phone_calls (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  source          text NOT NULL DEFAULT 'retell' CHECK (source IN ('retell')),
  retell_call_id  text NOT NULL CHECK (length(retell_call_id) BETWEEN 4 AND 120),
  direction       text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  from_number     text CHECK (from_number IS NULL OR length(from_number) <= 40),
  to_number       text CHECK (to_number IS NULL OR length(to_number) <= 40),
  phone_key       text CHECK (phone_key IS NULL OR phone_key ~ '^[0-9]{10}$'),
  customer_id     uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status          text NOT NULL CHECK (status IN ('completed', 'missed')),
  started_at      timestamptz NOT NULL,
  ended_at        timestamptz,
  duration_s      integer CHECK (duration_s IS NULL OR duration_s >= 0),
  transcript      text CHECK (transcript IS NULL OR length(transcript) <= 60000),
  summary         text CHECK (summary IS NULL OR length(summary) <= 4000),
  caller_name     text CHECK (caller_name IS NULL OR length(caller_name) <= 200),
  message_taken   text CHECK (message_taken IS NULL OR length(message_taken) <= 4000),
  escalated       boolean NOT NULL DEFAULT false,
  analyzed        boolean NOT NULL DEFAULT false,
  handled_at      timestamptz,
  handled_by      uuid REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT phone_calls_retell_id UNIQUE (retell_call_id),
  CONSTRAINT phone_calls_handled CHECK ((handled_at IS NULL) = (handled_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_phone_calls_tenant ON public.phone_calls (tenant_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_phone_calls_open ON public.phone_calls (tenant_id) WHERE handled_at IS NULL AND message_taken IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_phone_calls_customer ON public.phone_calls (customer_id) WHERE customer_id IS NOT NULL;
ALTER TABLE public.phone_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.phone_calls FROM anon, authenticated;

-- Writes only through the functions below (flag); never deleted but with the store.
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
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id <> OLD.tenant_id OR NEW.retell_call_id <> OLD.retell_call_id) THEN
    RAISE EXCEPTION 'phone_calls_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_calls_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_phone_calls_guard ON public.phone_calls;
CREATE TRIGGER trg_phone_calls_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.phone_calls
  FOR EACH ROW EXECUTE FUNCTION public.phone_calls_guard();

-- The webhook's one writer. Idempotent per Retell call: the first event
-- inserts, a later one fills in what it brings (never blanks what is there).
-- The customer is matched once, by the caller's last 10 digits, ONLY when
-- exactly one live customer of the store has that phone.
CREATE OR REPLACE FUNCTION public.phone_call_record(
  p_tenant uuid,
  p_call_id text,
  p_direction text,
  p_from text,
  p_to text,
  p_status text,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_duration_s integer,
  p_transcript text,
  p_summary text,
  p_caller_name text,
  p_message text,
  p_escalated boolean,
  p_analyzed boolean
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ext text := CASE WHEN p_direction = 'outbound' THEN p_to ELSE p_from END;
  v_key text := text_phone_key(v_ext);
  v_customer uuid;
  v_id uuid;
BEGIN
  IF v_key IS NOT NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN min(c.id::text)::uuid END INTO v_customer
      FROM customers c
     WHERE c.tenant_id = p_tenant AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
       AND text_phone_key(c.phone) = v_key;
  END IF;
  PERFORM set_config('app.phone_call_write', 'on', true);
  INSERT INTO phone_calls (tenant_id, retell_call_id, direction, from_number, to_number, phone_key, customer_id,
                           status, started_at, ended_at, duration_s, transcript, summary, caller_name,
                           message_taken, escalated, analyzed)
  VALUES (p_tenant, p_call_id, p_direction, left(p_from, 40), left(p_to, 40), v_key, v_customer,
          p_status, p_started_at, p_ended_at, p_duration_s, left(p_transcript, 60000), left(p_summary, 4000),
          left(p_caller_name, 200), left(p_message, 4000), coalesce(p_escalated, false), coalesce(p_analyzed, false))
  ON CONFLICT (retell_call_id) DO UPDATE
     SET status        = EXCLUDED.status,
         ended_at      = coalesce(EXCLUDED.ended_at, phone_calls.ended_at),
         duration_s    = coalesce(EXCLUDED.duration_s, phone_calls.duration_s),
         transcript    = coalesce(EXCLUDED.transcript, phone_calls.transcript),
         summary       = coalesce(EXCLUDED.summary, phone_calls.summary),
         caller_name   = coalesce(EXCLUDED.caller_name, phone_calls.caller_name),
         message_taken = coalesce(EXCLUDED.message_taken, phone_calls.message_taken),
         escalated     = phone_calls.escalated OR EXCLUDED.escalated,
         analyzed      = phone_calls.analyzed OR EXCLUDED.analyzed
   WHERE phone_calls.tenant_id = p_tenant
  RETURNING id INTO v_id;
  PERFORM set_config('app.phone_call_write', 'off', true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_call_record(uuid, text, text, text, text, text, timestamptz, timestamptz, integer, text, text, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_call_record(uuid, text, text, text, text, text, timestamptz, timestamptz, integer, text, text, text, text, boolean, boolean) TO service_role;

-- Staff mark a call handled (or open again). Returns false when nothing changed.
CREATE OR REPLACE FUNCTION public.phone_call_handled(p_tenant uuid, p_call uuid, p_actor uuid, p_handled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n integer;
BEGIN
  PERFORM set_config('app.phone_call_write', 'on', true);
  UPDATE phone_calls
     SET handled_at = CASE WHEN p_handled THEN now() END,
         handled_by = CASE WHEN p_handled THEN p_actor END
   WHERE id = p_call AND tenant_id = p_tenant
     AND (handled_at IS NULL) = p_handled;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.phone_call_write', 'off', true);
  RETURN v_n = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_call_handled(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_call_handled(uuid, uuid, uuid, boolean) TO service_role;

-- The add-on.
ALTER TABLE public.billing_addon_prices DROP CONSTRAINT IF EXISTS billing_addon_prices_code_check;
ALTER TABLE public.billing_addon_prices ADD CONSTRAINT billing_addon_prices_code_check
  CHECK (code = 'website' OR code = 'channel' OR code = 'extra_user' OR code = 'extra_location'
         OR code = 'two_way_texting' OR code = 'voice_answering' OR code ~ '^style:[a-z0-9-]{1,40}$');

NOTIFY pgrst, 'reload schema';
