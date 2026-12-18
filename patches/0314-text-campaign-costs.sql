-- 0314 — Text campaign COST CHECK (Eddy, 2026-12-18: "the first campaign in
-- Luna Azul cost me money: the price was found by trial and error").
--
-- 1. Sol's rate per SMS part goes to $0.025 (Eddy: "use 0.025"). A campaign
--    already started keeps the rate frozen on it (none had started).
-- 2. What TWILIO says about each campaign text, read back by the hourly job
--    /api/cron/text-campaign-costs (src/lib/campaigns/cost-server.ts):
--    its part count (num_segments), its price (Twilio reports it negative; kept
--    as a positive cost) and its final status. Written ONLY by
--    text_campaign_cost_record(), once per text.
-- 3. text_cost_days: Twilio's own totals per store and UTC day (Usage Records,
--    categories sms-outbound and sms-messages-carrierfees). Carrier fees are
--    NOT in a message's price — Twilio bills them as their own usage line —
--    so a campaign's share of a day's carrier fees is worked out from these
--    (src/lib/campaigns/costs.ts). RLS on, NO policy: service role only.
--
-- Admin > Text credit shows, per campaign: what the store paid, what Twilio
-- charged, the margin, and parts Twilio counted differently. Stores never see
-- Sol's cost.

UPDATE public.platform_settings
   SET value = jsonb_set(value, '{rate_per_part}', '"0.0250"'::jsonb)
 WHERE key = 'text_credit';

ALTER TABLE public.text_campaign_recipients
  ADD COLUMN IF NOT EXISTS twilio_parts    integer CHECK (twilio_parts IS NULL OR twilio_parts BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS twilio_price    numeric(18,4) CHECK (twilio_price IS NULL OR twilio_price >= 0),
  ADD COLUMN IF NOT EXISTS twilio_status   text CHECK (twilio_status IS NULL OR length(twilio_status) <= 30),
  ADD COLUMN IF NOT EXISTS cost_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_text_campaign_recipients_cost_due
  ON public.text_campaign_recipients (sent_at)
  WHERE cost_checked_at IS NULL AND status IN ('sent', 'unknown');

-- One text's answer from Twilio, written once. p_status 'no_sid' / 'not_found'
-- = nothing to read (a text whose answer was lost, or Twilio does not know it).
CREATE OR REPLACE FUNCTION public.text_campaign_cost_record(
  p_recipient_id uuid,
  p_parts integer,
  p_price numeric,
  p_status text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n integer;
BEGIN
  IF p_price IS NOT NULL AND p_price < 0 THEN
    RAISE EXCEPTION 'text_cost_price_negative' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.text_campaign_write', 'on', true);
  UPDATE text_campaign_recipients
     SET twilio_parts = p_parts,
         twilio_price = round(p_price, 4),
         twilio_status = left(p_status, 30),
         cost_checked_at = now()
   WHERE id = p_recipient_id
     AND status IN ('sent', 'unknown')
     AND cost_checked_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.text_campaign_write', '', true);
  RETURN v_n = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_cost_record(uuid, integer, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_cost_record(uuid, integer, numeric, text) TO service_role;

CREATE TABLE IF NOT EXISTS public.text_cost_days (
  tenant_id           uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  day                 date NOT NULL,
  outbound_count      integer CHECK (outbound_count IS NULL OR outbound_count >= 0),
  outbound_count_unit text CHECK (outbound_count_unit IS NULL OR length(outbound_count_unit) <= 30),
  outbound_price      numeric(18,4) CHECK (outbound_price IS NULL OR outbound_price >= 0),
  carrier_fees        numeric(18,4) CHECK (carrier_fees IS NULL OR carrier_fees >= 0),
  checked_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, day)
);
ALTER TABLE public.text_cost_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_cost_days FROM anon, authenticated;

-- The campaign texts of the last days that still wait for Twilio's answer
-- (the job reads each one back). With the message's Twilio SID.
CREATE OR REPLACE FUNCTION public.text_campaign_cost_due(p_before timestamptz, p_limit integer)
RETURNS TABLE (recipient_id uuid, tenant_id uuid, sent_at timestamptz, twilio_sid text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.id, r.tenant_id, r.sent_at, m.provider_id
    FROM text_campaign_recipients r
    LEFT JOIN message_log m ON m.id = r.message_log_id
   WHERE r.cost_checked_at IS NULL
     AND r.status IN ('sent', 'unknown')
     AND r.sent_at IS NOT NULL
     AND r.sent_at < p_before
   ORDER BY r.sent_at, r.id
   LIMIT greatest(1, least(p_limit, 1000));
$$;
REVOKE ALL ON FUNCTION public.text_campaign_cost_due(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_cost_due(timestamptz, integer) TO service_role;

-- Every (store, UTC day) campaign texts went out on since p_since, with when
-- Twilio's usage of that day was last read (NULL = never).
CREATE OR REPLACE FUNCTION public.text_cost_days_due(p_since timestamptz)
RETURNS TABLE (tenant_id uuid, day date, checked_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT x.tenant_id, x.day, d.checked_at
    FROM (SELECT DISTINCT r.tenant_id, (r.sent_at AT TIME ZONE 'UTC')::date AS day
            FROM text_campaign_recipients r
           WHERE r.status IN ('sent', 'unknown') AND r.sent_at >= p_since) x
    LEFT JOIN text_cost_days d ON d.tenant_id = x.tenant_id AND d.day = x.day
   ORDER BY x.day, x.tenant_id;
$$;
REVOKE ALL ON FUNCTION public.text_cost_days_due(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_cost_days_due(timestamptz) TO service_role;

-- Each campaign started since p_since, its texts added up per UTC day
-- (src/lib/campaigns/costs.ts campaignCost). Texts = sent or no answer read.
CREATE OR REPLACE FUNCTION public.text_campaign_cost_rows(p_since timestamptz)
RETURNS TABLE (
  campaign_id uuid, tenant_id uuid, day date,
  texts integer, checked integer,
  charged numeric, charged_checked numeric, twilio_price numeric,
  checked_parts integer, undercounted integer, overcounted integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.campaign_id, r.tenant_id, (r.sent_at AT TIME ZONE 'UTC')::date,
         count(*)::int,
         count(*) FILTER (WHERE r.cost_checked_at IS NOT NULL)::int,
         coalesce(sum(r.charged), 0),
         coalesce(sum(r.charged) FILTER (WHERE r.cost_checked_at IS NOT NULL), 0),
         coalesce(sum(r.twilio_price) FILTER (WHERE r.cost_checked_at IS NOT NULL), 0),
         coalesce(sum(coalesce(r.twilio_parts, r.parts)) FILTER (WHERE r.cost_checked_at IS NOT NULL), 0)::int,
         count(*) FILTER (WHERE r.twilio_parts > r.parts)::int,
         count(*) FILTER (WHERE r.twilio_parts < r.parts)::int
    FROM text_campaign_recipients r
    JOIN text_campaigns c ON c.id = r.campaign_id
   WHERE c.started_at >= p_since
     AND r.status IN ('sent', 'unknown')
     AND r.sent_at IS NOT NULL
   GROUP BY 1, 2, 3;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_cost_rows(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_campaign_cost_rows(timestamptz) TO service_role;
