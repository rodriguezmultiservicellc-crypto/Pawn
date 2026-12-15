-- 0252 — Sales CRM (clienteling), phase 6: what the code review found, fixed
-- (2026-12-15; CLAUDE.md rule 68, "Automatic follow-ups"). Before the daily job
-- (/api/cron/clienteling-followups) ever ran.
--
-- 1. A birthday once a year, merge or not. The key is
--    birthday:<customer id>:<year>; a merge moves the merged customer's open
--    follow-ups to the kept customer WITHOUT changing the key (0247 freezes
--    it), so next morning the kept customer's own key was free and a second
--    birthday follow-up was added. clienteling_followups_auto_create() now
--    skips a birthday row when that customer already has a 'birthday'
--    follow-up of the same year (any status).
-- 2. An opportunity going cold: skipped when the opportunity has an OPEN
--    follow-up at write time (one may have been added after the job read).
-- 3. Turning a rule back on does not catch up the days it was off.
--    clienteling_rules.enabled_at = the moment the rule last went from OFF to
--    ON (trigger; NULL = on since the store switch: a new row is a rule that
--    was on by default, so an insert never stamps it — only off → on does).
--    tenants.clienteling_on_since = the moment the store switch last went ON
--    (trigger; clienteling_enabled_at keeps the FIRST time and is not
--    changed). The job's window starts at the later of the two
--    (src/lib/clienteling/auto-followups.ts, windowStart).
--
-- Both functions started from their LIVE bodies (pg_get_functiondef,
-- 2026-12-15): clienteling_followups_auto_create md5 ff566a5b…,
-- tenants_clienteling_stamp md5 2ef40e5f…. Only the marked parts changed.
--
-- Rollback: re-run section 3 of 0251 (clienteling_followups_auto_create) and
-- section 1 of 0241 (tenants_clienteling_stamp); DROP TRIGGER
-- trg_clienteling_rules_enabled_at ON clienteling_rules; DROP FUNCTION
-- clienteling_rules_enabled_at; ALTER TABLE clienteling_rules DROP COLUMN
-- enabled_at; ALTER TABLE tenants DROP COLUMN clienteling_on_since.
-- ============================================================================

-- 1. When the store switch last went on -----------------------------------------
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS clienteling_on_since TIMESTAMPTZ;
-- Stores on today: on since the first time (2026-12-15: one store, never turned off).
UPDATE public.tenants
   SET clienteling_on_since = clienteling_enabled_at
 WHERE has_clienteling AND clienteling_on_since IS NULL AND clienteling_enabled_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tenants_clienteling_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.has_clienteling AND NEW.clienteling_enabled_at IS NULL THEN
    NEW.clienteling_enabled_at := now();
  END IF;
  -- 0252: the moment it last went from off to on (the first time included).
  IF NEW.has_clienteling
     AND (TG_OP = 'INSERT' OR NOT OLD.has_clienteling OR NEW.clienteling_on_since IS NULL) THEN
    NEW.clienteling_on_since := now();
  END IF;
  RETURN NEW;
END;
$function$;

-- 2. When a rule last went on ------------------------------------------------------
ALTER TABLE public.clienteling_rules ADD COLUMN IF NOT EXISTS enabled_at TIMESTAMPTZ;

-- Written only here: off → on stamps now(); anything else keeps what was there.
-- An insert is NULL — a rule with no row was on by default, since the store switch.
CREATE OR REPLACE FUNCTION public.clienteling_rules_enabled_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.enabled_at := NULL;
  ELSIF NEW.is_enabled AND NOT OLD.is_enabled THEN
    NEW.enabled_at := now();
  ELSE
    NEW.enabled_at := OLD.enabled_at;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_clienteling_rules_enabled_at ON public.clienteling_rules;
CREATE TRIGGER trg_clienteling_rules_enabled_at
BEFORE INSERT OR UPDATE ON public.clienteling_rules
FOR EACH ROW EXECUTE FUNCTION public.clienteling_rules_enabled_at();
REVOKE ALL ON FUNCTION public.clienteling_rules_enabled_at() FROM PUBLIC, anon, authenticated;

-- 3. The one writer of program-made follow-ups ---------------------------------------
-- 0251's function (LIVE body), plus the two checks marked 0252.
CREATE OR REPLACE FUNCTION public.clienteling_followups_auto_create(p_tenant uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n INTEGER;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'clienteling_auto_bad_rows' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_rows) > 500 THEN
    RAISE EXCEPTION 'clienteling_auto_too_many' USING ERRCODE = 'P0001';
  END IF;
  -- Switched off (or closed) since the job read the store: nothing is added.
  IF NOT EXISTS (SELECT 1 FROM tenants t
                  WHERE t.id = p_tenant AND t.has_clienteling AND t.is_active AND t.deleted_at IS NULL) THEN
    RETURN 0;
  END IF;

  PERFORM set_config('app.clienteling_auto', 'on', true);
  INSERT INTO customer_followups
    (tenant_id, customer_id, action, title, due_on, first_due_on, assigned_to,
     rule_key, occasion_key, rule_vars, opportunity_id, created_by)
  SELECT p_tenant, r.customer_id, r.action,
         COALESCE(NULLIF(left(btrim(r.title), 120), ''), r.rule_key),
         r.due_on, r.due_on,
         CASE WHEN r.assigned_to IS NOT NULL AND clienteling_is_staff(p_tenant, r.assigned_to)
              THEN r.assigned_to END,
         r.rule_key, r.occasion_key, r.rule_vars, r.opportunity_id, NULL
    FROM jsonb_to_recordset(p_rows) AS r(
           customer_id UUID, action TEXT, title TEXT, due_on DATE, assigned_to UUID,
           rule_key TEXT, occasion_key TEXT, rule_vars JSONB, opportunity_id UUID)
    JOIN customers c
      ON c.id = r.customer_id AND c.tenant_id = p_tenant
     AND c.deleted_at IS NULL AND c.merged_into_id IS NULL AND NOT c.is_banned
   WHERE NOT EXISTS (SELECT 1 FROM customer_preferences p
                      WHERE p.customer_id = r.customer_id AND p.tenant_id = p_tenant AND p.no_followups)
     AND (r.opportunity_id IS NULL OR EXISTS (
           SELECT 1 FROM customer_opportunities o
            WHERE o.id = r.opportunity_id AND o.tenant_id = p_tenant
              AND o.customer_id = r.customer_id AND o.closed_at IS NULL))
     -- 0252: one birthday a year per customer. A merge moves the merged
     -- customer's follow-up here under ITS key (birthday:<merged id>:<year>):
     -- the year is the key's last part, whoever's id is in it.
     AND (r.rule_key IS DISTINCT FROM 'birthday' OR NOT EXISTS (
           SELECT 1 FROM customer_followups f
            WHERE f.tenant_id = p_tenant AND f.customer_id = r.customer_id
              AND f.rule_key = 'birthday'
              AND regexp_replace(f.occasion_key, '^.*:', '') = regexp_replace(r.occasion_key, '^.*:', '')))
     -- 0252: an opportunity that has an open follow-up NOW is not going cold.
     AND (r.rule_key IS DISTINCT FROM 'opportunity_stalled' OR NOT EXISTS (
           SELECT 1 FROM customer_followups f
            WHERE f.tenant_id = p_tenant AND f.opportunity_id = r.opportunity_id
              AND f.status = 'open'))
  ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.clienteling_auto', 'off', true);
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clienteling_followups_auto_create(UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
