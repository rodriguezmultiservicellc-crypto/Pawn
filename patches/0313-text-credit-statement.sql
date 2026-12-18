-- 0313 — The text credit statement (Settings → Text credit, patches/0310).
-- One line per top-up and per Sol adjustment; a campaign's texts (one charge
-- each in the ledger) are ONE line per campaign per day in the store's
-- timezone, with how many texts and parts. Newest first, at most p_limit
-- lines. Read-only; service role after the permission check.
--
-- Rollback: DROP FUNCTION public.text_credit_statement(uuid, integer).

CREATE OR REPLACE FUNCTION public.text_credit_statement(p_tenant uuid, p_limit integer DEFAULT 300)
RETURNS TABLE (
  kind text,
  campaign_id uuid,
  campaign_name text,
  day date,
  amount numeric,
  texts integer,
  parts integer,
  note text,
  at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH tz AS (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = t.timezone) THEN t.timezone ELSE 'UTC' END AS zone
      FROM tenants t WHERE t.id = p_tenant
  ), lines AS (
    SELECT e.kind, NULL::uuid AS campaign_id, (e.created_at AT TIME ZONE (SELECT zone FROM tz))::date AS day,
           e.amount, NULL::integer AS texts, NULL::integer AS parts, e.note, e.created_at AS at
      FROM text_credit_entries e
     WHERE e.tenant_id = p_tenant AND e.kind <> 'charge'
    UNION ALL
    SELECT 'charge', e.campaign_id, (e.created_at AT TIME ZONE (SELECT zone FROM tz))::date,
           sum(e.amount), count(*)::integer, sum(e.parts)::integer, NULL, max(e.created_at)
      FROM text_credit_entries e
     WHERE e.tenant_id = p_tenant AND e.kind = 'charge'
     GROUP BY e.campaign_id, (e.created_at AT TIME ZONE (SELECT zone FROM tz))::date
  )
  SELECT l.kind, l.campaign_id, c.name, l.day, l.amount::numeric(18,4), l.texts, l.parts, l.note, l.at
    FROM lines l
    LEFT JOIN text_campaigns c ON c.id = l.campaign_id
   ORDER BY l.at DESC
   LIMIT least(greatest(coalesce(p_limit, 300), 1), 1000)
$$;
REVOKE ALL ON FUNCTION public.text_credit_statement(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.text_credit_statement(uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
