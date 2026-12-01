-- ───────────────────────────────────────────────────────────────────────────
-- 0161 — xPawn pawn tickets: the import as a wizard in the app
--        (Eddy, 2026-12-01: "let's do the xPawn import wizard")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0160. No RLS policy touched.
--
-- Replaces scripts/import-xpawn-loans.mjs (stage → dry-run → commit through
-- the Management API). Settings > Import > xPawn > Pawn tickets now:
--
--   1. reads Tickets / Items / PawnPayments .xls IN THE BROWSER and sends
--      whole tickets in chunks; the server maps them with the same tested
--      code (src/lib/imports/xpawn-loans.ts) and stages the result here
--      (xpawn_import_stage_add);
--   2. plans (xpawn_import_plan): what is new, what an earlier import must
--      bring up to date, what only gets REPORTED, which customers are
--      missing, the ticket numbers and the loan counter;
--   3. test-runs every batch (xpawn_import_apply, p_dry): the batch is
--      written and rolled back, so every trigger (rate cap, minimum charge,
--      term, forfeit date, police hold) is checked before anything stays;
--   4. imports the same batches for real, then xpawn_import_finish sets the
--      counter, checks the database against the files, audits, and clears
--      the staged rows.
--
-- Why batches: the API stops a statement after 8 seconds, so the 2026-11-23
-- one-transaction conversion cannot run from the app. Each batch is one
-- transaction; every row carries its legacy_ref (patches/0099), so a run
-- that stops half way is finished by running the import again.
--
-- Running it again with NEWER files (the shop keeps writing in xPawn until
-- cutover): a ticket imported before is brought up to date — new payments,
-- extensions, its closing, its status and due date — ONLY when Sol Pawn did
-- nothing to it. A ticket touched in Sol Pawn, a payment xPawn no longer
-- shows, a different amount lent, a police hold, a forfeit Sol Pawn would
-- refuse: REPORTED in the preview, never rewritten (same rule as the
-- Lightspeed layaway sync, patches/0149).
--
-- loans.updated_at: a closed imported loan keeps its real closing time
-- (CLAUDE.md rule 22 — retention and lifecycle messages read it). The
-- updated_at trigger on loans now leaves the value alone while the
-- transaction-local flag app.xpawn_import_write is on; only
-- xpawn_import_apply sets it.
--
-- New tables: RLS on, NO policy, no grant to anon / authenticated — the app
-- reads and writes them through these functions (service_role, after the
-- route's role check).
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.xpawn_import_start(uuid, uuid, jsonb),
--     public.xpawn_import_stage_add(uuid, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, integer),
--     public.xpawn_import_plan(uuid, uuid),
--     public.xpawn_import_apply(uuid, uuid, uuid, integer, integer, boolean),
--     public.xpawn_import_finish(uuid, uuid, uuid, boolean);
--   DROP TABLE IF EXISTS public.xpawn_import_events, public.xpawn_import_items,
--     public.xpawn_import_loans, public.xpawn_import_runs;
--   DROP TRIGGER trg_loans_updated_at ON loans;
--   CREATE TRIGGER trg_loans_updated_at BEFORE UPDATE ON loans
--     FOR EACH ROW EXECUTE FUNCTION update_updated_at();
--   DROP FUNCTION IF EXISTS public.loans_updated_at();
-- ============================================================================

-- ── staging ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.xpawn_import_runs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  status            TEXT NOT NULL DEFAULT 'staging'
                    CHECK (status IN ('staging', 'planned', 'applying', 'done')),
  source            JSONB NOT NULL DEFAULT '{}'::jsonb,
  skipped           JSONB NOT NULL DEFAULT '{}'::jsonb,
  skipped_open      JSONB NOT NULL DEFAULT '[]'::jsonb,
  rate_approximated INT NOT NULL DEFAULT 0,
  plan              JSONB,
  result            JSONB,
  finished_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS xpawn_import_runs_tenant ON public.xpawn_import_runs (tenant_id, created_at DESC);
COMMENT ON TABLE public.xpawn_import_runs IS
  'One run of the xPawn pawn-ticket import wizard (patches/0161). Staged rows are cleared when it finishes.';

CREATE TABLE IF NOT EXISTS public.xpawn_import_loans (
  run_id              UUID NOT NULL REFERENCES public.xpawn_import_runs(id) ON DELETE CASCADE,
  legacy_key          INT NOT NULL,
  customer_key        INT NOT NULL,
  pickup_customer_key INT,
  ticket_number       TEXT NOT NULL,
  principal           NUMERIC(18,4) NOT NULL,
  rate                NUMERIC(6,4) NOT NULL,
  min_charge          NUMERIC(18,4),
  issue_date          DATE NOT NULL,
  due_date            DATE NOT NULL,
  status              TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL,
  notes               TEXT,
  -- decided by xpawn_import_plan
  action              TEXT,
  flags               TEXT[] NOT NULL DEFAULT '{}',
  final_number        TEXT,
  current_status      TEXT,
  PRIMARY KEY (run_id, legacy_key)
);

CREATE TABLE IF NOT EXISTS public.xpawn_import_items (
  run_id                UUID NOT NULL REFERENCES public.xpawn_import_runs(id) ON DELETE CASCADE,
  legacy_key            INT NOT NULL,
  ticket_key            INT NOT NULL,
  position              INT NOT NULL,
  description           TEXT NOT NULL,
  category              TEXT NOT NULL,
  metal_type            TEXT,
  karat                 NUMERIC(4,1),
  weight_grams          NUMERIC(10,4),
  est_value             NUMERIC(18,4) NOT NULL,
  jewelry_size          TEXT,
  color                 TEXT,
  gemstone_description  TEXT,
  unique_marks          TEXT,
  pawn_category_slug    TEXT,
  pawn_subcategory_slug TEXT,
  firearm_type          TEXT,
  firearm_make          TEXT,
  firearm_model         TEXT,
  firearm_caliber       TEXT,
  firearm_serial_number TEXT,
  firearm_action_type   TEXT,
  firearm_finish        TEXT,
  electronic_brand      TEXT,
  electronic_model      TEXT,
  electronic_serial     TEXT,
  tool_brand            TEXT,
  tool_model            TEXT,
  created_at            TIMESTAMPTZ,
  PRIMARY KEY (run_id, legacy_key)
);
CREATE INDEX IF NOT EXISTS xpawn_import_items_ticket ON public.xpawn_import_items (run_id, ticket_key);

CREATE TABLE IF NOT EXISTS public.xpawn_import_events (
  run_id         UUID NOT NULL REFERENCES public.xpawn_import_runs(id) ON DELETE CASCADE,
  legacy_ref     TEXT NOT NULL,
  ticket_key     INT NOT NULL,
  event_type     TEXT NOT NULL,
  amount         NUMERIC(18,4),
  principal_paid NUMERIC(18,4) NOT NULL,
  interest_paid  NUMERIC(18,4) NOT NULL,
  fees_paid      NUMERIC(18,4) NOT NULL,
  payment_method TEXT,
  new_due_date   DATE,
  notes          TEXT,
  occurred_at    TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (run_id, legacy_ref)
);
CREATE INDEX IF NOT EXISTS xpawn_import_events_ticket ON public.xpawn_import_events (run_id, ticket_key);

ALTER TABLE public.xpawn_import_runs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xpawn_import_loans  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xpawn_import_items  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xpawn_import_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.xpawn_import_runs, public.xpawn_import_loans, public.xpawn_import_items,
              public.xpawn_import_events FROM PUBLIC, anon, authenticated;

-- ── loans.updated_at keeps the file's closing time while the import writes ─

CREATE OR REPLACE FUNCTION public.loans_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Only xpawn_import_apply turns this on (transaction-local): it writes the
  -- closing time recorded by the old system (CLAUDE.md rule 22).
  IF current_setting('app.xpawn_import_write', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loans_updated_at ON public.loans;
CREATE TRIGGER trg_loans_updated_at BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.loans_updated_at();

-- ── 1. a new run ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.xpawn_import_start(p_tenant UUID, p_actor UUID, p_source JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id UUID;
BEGIN
  -- One run at a time per shop: an unfinished run is dropped with its rows.
  DELETE FROM xpawn_import_runs WHERE tenant_id = p_tenant AND status <> 'done';
  INSERT INTO xpawn_import_runs (tenant_id, created_by, source)
  VALUES (p_tenant, p_actor, COALESCE(p_source, '{}'::jsonb))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ── 2. staged rows, one chunk of whole tickets at a time ───────────────────

CREATE OR REPLACE FUNCTION public.xpawn_import_stage_add(
  p_tenant UUID, p_run UUID,
  p_loans JSONB, p_items JSONB, p_events JSONB,
  p_skipped JSONB, p_skipped_open JSONB, p_rate_approximated INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_status TEXT;
  v_loans INT; v_items INT; v_events INT;
BEGIN
  SELECT status INTO v_status FROM xpawn_import_runs WHERE id = p_run AND tenant_id = p_tenant FOR UPDATE;
  IF v_status IS NULL THEN RAISE EXCEPTION 'xpawn_run_not_found'; END IF;
  IF v_status <> 'staging' THEN RAISE EXCEPTION 'xpawn_run_not_staging'; END IF;

  INSERT INTO xpawn_import_loans (run_id, legacy_key, customer_key, pickup_customer_key, ticket_number,
         principal, rate, min_charge, issue_date, due_date, status, created_at, updated_at, notes)
  SELECT p_run, x.legacy_key, x.customer_key, x.pickup_customer_key, x.ticket_number,
         x.principal, x.rate, x.min_charge, x.issue_date, x.due_date, x.status, x.created_at, x.updated_at, x.notes
    FROM jsonb_populate_recordset(NULL::xpawn_import_loans, COALESCE(p_loans, '[]'::jsonb)) x;
  GET DIAGNOSTICS v_loans = ROW_COUNT;

  INSERT INTO xpawn_import_items
  SELECT p_run, x.legacy_key, x.ticket_key, x.position, x.description, x.category, x.metal_type, x.karat,
         x.weight_grams, x.est_value, x.jewelry_size, x.color, x.gemstone_description, x.unique_marks,
         x.pawn_category_slug, x.pawn_subcategory_slug, x.firearm_type, x.firearm_make, x.firearm_model,
         x.firearm_caliber, x.firearm_serial_number, x.firearm_action_type, x.firearm_finish,
         x.electronic_brand, x.electronic_model, x.electronic_serial, x.tool_brand, x.tool_model, x.created_at
    FROM jsonb_populate_recordset(NULL::xpawn_import_items, COALESCE(p_items, '[]'::jsonb)) x;
  GET DIAGNOSTICS v_items = ROW_COUNT;

  INSERT INTO xpawn_import_events
  SELECT p_run, x.legacy_ref, x.ticket_key, x.event_type, x.amount, x.principal_paid, x.interest_paid,
         x.fees_paid, x.payment_method, x.new_due_date, x.notes, x.occurred_at
    FROM jsonb_populate_recordset(NULL::xpawn_import_events, COALESCE(p_events, '[]'::jsonb)) x;
  GET DIAGNOSTICS v_events = ROW_COUNT;

  UPDATE xpawn_import_runs r SET
    skipped = (
      SELECT COALESCE(jsonb_object_agg(k, COALESCE((r.skipped ->> k)::int, 0) + COALESCE((p_skipped ->> k)::int, 0)), '{}'::jsonb)
        FROM (SELECT jsonb_object_keys(r.skipped) AS k
              UNION SELECT jsonb_object_keys(COALESCE(p_skipped, '{}'::jsonb))) keys),
    skipped_open = r.skipped_open || COALESCE(p_skipped_open, '[]'::jsonb),
    rate_approximated = r.rate_approximated + COALESCE(p_rate_approximated, 0)
  WHERE r.id = p_run;

  RETURN jsonb_build_object('loans', v_loans, 'items', v_items, 'events', v_events);
END;
$$;

-- ── 3. the plan ────────────────────────────────────────────────────────────
-- action per staged ticket:
--   new               not in Sol Pawn yet → inserted
--   missing_customer  new, but its old customer is not in Sol Pawn (import
--                     the customers first, or leave these tickets out)
--   sync              imported before, xPawn has news, Sol Pawn never
--                     touched it → brought up to date
--   same              imported before, nothing new
--   kept              imported before, worked in Sol Pawn since, nothing
--                     new in xPawn → left alone
--   flag              imported before, xPawn has news that cannot be
--                     applied safely → reported only (flags say why)

CREATE OR REPLACE FUNCTION public.xpawn_import_plan(p_tenant UUID, p_run UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_status   TEXT;
  v_today    DATE := tenant_today(p_tenant);
  v_ctr_now  BIGINT;
  v_ctr_file BIGINT;
  v_newest   DATE;
  v_median   BIGINT;
  v_plan     JSONB;
BEGIN
  SELECT status INTO v_status FROM xpawn_import_runs WHERE id = p_run AND tenant_id = p_tenant FOR UPDATE;
  IF v_status IS NULL THEN RAISE EXCEPTION 'xpawn_run_not_found'; END IF;
  IF v_status NOT IN ('staging', 'planned') THEN RAISE EXCEPTION 'xpawn_run_not_staging'; END IF;

  -- Old customer key → the customer (a merged-away customer → the one kept).
  CREATE TEMP TABLE _xp_cust ON COMMIT DROP AS
  SELECT substr(c.legacy_ref, 7)::int AS k, w.id, w.deleted_at IS NOT NULL AS gone
    FROM customers c
    LEFT JOIN customer_merges m ON m.loser_id = c.id AND m.tenant_id = c.tenant_id
    JOIN customers w ON w.id = COALESCE(m.winner_id, c.id)
   WHERE c.tenant_id = p_tenant AND c.legacy_ref ~ '^xpawn:[0-9]+$';
  CREATE UNIQUE INDEX ON _xp_cust (k);

  -- What an earlier import left, and what Sol Pawn did to it since.
  CREATE TEMP TABLE _xp_have ON COMMIT DROP AS
  SELECT substr(l.legacy_ref, 14)::int AS k, l.id, l.status::text AS status, l.due_date, l.principal
    FROM loans l
   WHERE l.tenant_id = p_tenant AND l.legacy_ref ~ '^xpawn:ticket:[0-9]+$';
  CREATE UNIQUE INDEX ON _xp_have (k);
  CREATE INDEX ON _xp_have (id);

  CREATE TEMP TABLE _xp_native ON COMMIT DROP AS
  SELECT DISTINCT e.loan_id FROM loan_events e JOIN _xp_have h ON h.id = e.loan_id
   WHERE e.tenant_id = p_tenant AND e.legacy_ref IS NULL;

  CREATE TEMP TABLE _xp_hold ON COMMIT DROP AS
  SELECT DISTINCT p.loan_id FROM loan_police_holds p JOIN _xp_have h ON h.id = p.loan_id
   WHERE p.released_at IS NULL;

  -- Old-system events the files no longer show (a payment voided in xPawn since).
  CREATE TEMP TABLE _xp_gone ON COMMIT DROP AS
  SELECT h.k, count(*) AS n
    FROM loan_events e JOIN _xp_have h ON h.id = e.loan_id
   WHERE e.tenant_id = p_tenant AND e.legacy_ref LIKE 'xpawn:%'
     AND NOT EXISTS (SELECT 1 FROM xpawn_import_events s WHERE s.run_id = p_run AND s.legacy_ref = e.legacy_ref)
   GROUP BY h.k;

  CREATE TEMP TABLE _xp_newev ON COMMIT DROP AS
  SELECT s.ticket_key AS k, count(*) AS n
    FROM xpawn_import_events s
   WHERE s.run_id = p_run
     AND NOT EXISTS (SELECT 1 FROM loan_events e WHERE e.tenant_id = p_tenant AND e.legacy_ref = s.legacy_ref)
   GROUP BY 1;

  CREATE TEMP TABLE _xp_newit ON COMMIT DROP AS
  SELECT s.ticket_key AS k, count(*) AS n
    FROM xpawn_import_items s
   WHERE s.run_id = p_run
     AND NOT EXISTS (SELECT 1 FROM loan_collateral_items i
                      WHERE i.tenant_id = p_tenant AND i.legacy_ref = 'xpawn:item:' || s.legacy_key)
   GROUP BY 1;

  WITH x AS (
    SELECT s.legacy_key,
           h.k IS NOT NULL AS have,
           h.status AS have_status,
           (c.id IS NULL OR c.gone) AS cust_missing,
           n.loan_id IS NOT NULL AS native,
           (COALESCE(g.n, 0) > 0) AS gone_events,
           (h.k IS NOT NULL AND s.principal <> h.principal) AS principal_changed,
           (hd.loan_id IS NOT NULL AND s.status IN ('redeemed', 'forfeited') AND s.status <> h.status) AS held,
           (h.k IS NOT NULL AND s.status = 'forfeited' AND h.status <> 'forfeited'
              AND v_today < loan_forfeit_eligible_date(p_tenant, s.due_date)) AS early_forfeit,
           -- xPawn has news. On a ticket worked in Sol Pawn, a different
           -- status or due date is Sol Pawn's own doing, not news.
           (h.k IS NOT NULL AND (COALESCE(ne.n, 0) > 0 OR COALESCE(ni.n, 0) > 0 OR COALESCE(g.n, 0) > 0
              OR s.principal <> h.principal
              OR (n.loan_id IS NULL AND (s.status <> h.status OR s.due_date <> h.due_date)))) AS changed
      FROM xpawn_import_loans s
      LEFT JOIN _xp_have h   ON h.k = s.legacy_key
      LEFT JOIN _xp_cust c   ON c.k = s.customer_key
      LEFT JOIN _xp_native n ON n.loan_id = h.id
      LEFT JOIN _xp_hold hd  ON hd.loan_id = h.id
      LEFT JOIN _xp_gone g   ON g.k = s.legacy_key
      LEFT JOIN _xp_newev ne ON ne.k = s.legacy_key
      LEFT JOIN _xp_newit ni ON ni.k = s.legacy_key
     WHERE s.run_id = p_run
  ), y AS (
    SELECT x.*,
           CASE
             WHEN NOT x.have AND x.cust_missing THEN 'missing_customer'
             WHEN NOT x.have THEN 'new'
             WHEN x.changed AND (x.native OR x.gone_events OR x.principal_changed OR x.held OR x.early_forfeit) THEN 'flag'
             WHEN x.changed THEN 'sync'
             WHEN x.native THEN 'kept'
             ELSE 'same'
           END AS act
      FROM x
  )
  UPDATE xpawn_import_loans s SET
    action = y.act,
    current_status = y.have_status,
    flags = CASE WHEN y.act = 'flag' THEN array_remove(ARRAY[
              CASE WHEN y.native THEN 'sol_pawn_activity' END,
              CASE WHEN y.gone_events THEN 'events_gone' END,
              CASE WHEN y.principal_changed THEN 'principal_changed' END,
              CASE WHEN y.held THEN 'police_hold' END,
              CASE WHEN y.early_forfeit THEN 'forfeit_too_early' END], NULL)
            ELSE '{}'::text[] END,
    final_number = NULL
  FROM y
  WHERE s.run_id = p_run AND s.legacy_key = y.legacy_key;

  -- A number printed twice by the old system: the first ticket keeps it, a
  -- later one (or one whose number Sol Pawn already holds) gets "-<key>".
  UPDATE xpawn_import_loans s SET final_number =
         CASE WHEN d.rn = 1 AND NOT d.taken THEN s.ticket_number ELSE s.ticket_number || '-' || s.legacy_key END
    FROM (SELECT s2.legacy_key,
                 row_number() OVER (PARTITION BY s2.ticket_number ORDER BY s2.legacy_key) AS rn,
                 EXISTS (SELECT 1 FROM loans l WHERE l.tenant_id = p_tenant AND l.ticket_number = s2.ticket_number) AS taken
            FROM xpawn_import_loans s2
           WHERE s2.run_id = p_run AND s2.action IN ('new', 'missing_customer')) d
   WHERE s.run_id = p_run AND s.legacy_key = d.legacy_key;

  -- New tickets continue the shop's count: the highest number written in the
  -- files' last year, ignoring a number far above the rest of that year.
  SELECT max(issue_date) INTO v_newest FROM xpawn_import_loans WHERE run_id = p_run;
  SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY ticket_number::bigint) INTO v_median
    FROM xpawn_import_loans
   WHERE run_id = p_run AND ticket_number ~ '^[0-9]{1,12}$' AND issue_date >= v_newest - INTERVAL '1 year';
  SELECT max(ticket_number::bigint) INTO v_ctr_file
    FROM xpawn_import_loans
   WHERE run_id = p_run AND ticket_number ~ '^[0-9]{1,12}$' AND issue_date >= v_newest - INTERVAL '1 year'
     AND ticket_number::bigint <= v_median + 5000;
  SELECT last_value INTO v_ctr_now FROM tenant_counters WHERE tenant_id = p_tenant AND counter_name = 'loan_ticket';

  WITH s AS (SELECT * FROM xpawn_import_loans WHERE run_id = p_run),
       n AS (SELECT * FROM s WHERE action = 'new'),
       sy AS (SELECT * FROM s WHERE action = 'sync'),
       work AS (SELECT legacy_key, row_number() OVER (ORDER BY legacy_key) AS rn
                  FROM s WHERE action IN ('new', 'sync'))
  SELECT jsonb_build_object(
    'staged', (SELECT count(*) FROM s),
    'by_action', (SELECT COALESCE(jsonb_object_agg(action, c), '{}'::jsonb)
                    FROM (SELECT action, count(*) c FROM s GROUP BY 1) a),
    'new', jsonb_build_object(
      'loans', (SELECT count(*) FROM n),
      'items', (SELECT count(*) FROM xpawn_import_items i JOIN n ON n.legacy_key = i.ticket_key WHERE i.run_id = p_run),
      'events', (SELECT count(*) FROM xpawn_import_events e JOIN n ON n.legacy_key = e.ticket_key WHERE e.run_id = p_run),
      'principal', (SELECT COALESCE(round(sum(principal), 2), 0) FROM n),
      'open_loans', (SELECT count(*) FROM n WHERE status IN ('active', 'extended', 'partial_paid')),
      'open_principal', (SELECT COALESCE(round(sum(principal), 2), 0) FROM n WHERE status IN ('active', 'extended', 'partial_paid')),
      'by_status', (SELECT COALESCE(jsonb_object_agg(status, c), '{}'::jsonb) FROM (SELECT status, count(*) c FROM n GROUP BY 1) b),
      'first_issue', (SELECT min(issue_date) FROM n),
      'last_issue', (SELECT max(issue_date) FROM n),
      'renumbered', (SELECT count(*) FROM n WHERE final_number <> ticket_number)),
    'sync', jsonb_build_object(
      'loans', (SELECT count(*) FROM sy),
      'events', (SELECT count(*) FROM xpawn_import_events e JOIN sy ON sy.legacy_key = e.ticket_key
                  WHERE e.run_id = p_run
                    AND NOT EXISTS (SELECT 1 FROM loan_events l WHERE l.tenant_id = p_tenant AND l.legacy_ref = e.legacy_ref)),
      'money', (SELECT COALESCE(round(sum(e.principal_paid + e.interest_paid + e.fees_paid), 2), 0)
                  FROM xpawn_import_events e JOIN sy ON sy.legacy_key = e.ticket_key
                 WHERE e.run_id = p_run
                   AND NOT EXISTS (SELECT 1 FROM loan_events l WHERE l.tenant_id = p_tenant AND l.legacy_ref = e.legacy_ref)),
      'to_status', (SELECT COALESCE(jsonb_object_agg(status, c), '{}'::jsonb)
                      FROM (SELECT status, count(*) c FROM sy WHERE status <> current_status GROUP BY 1) b)),
    'sync_rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('ticket', ticket_number, 'from', current_status, 'to', status,
                                  'due_date', due_date) ORDER BY legacy_key), '[]'::jsonb)
                    FROM (SELECT * FROM sy ORDER BY legacy_key LIMIT 300) z),
    'flags', (SELECT COALESCE(jsonb_agg(jsonb_build_object('ticket', ticket_number, 'xpawn', status,
                                'sol_pawn', current_status, 'flags', flags) ORDER BY legacy_key), '[]'::jsonb)
                FROM (SELECT * FROM s WHERE action = 'flag' ORDER BY legacy_key LIMIT 300) z),
    'flag_count', (SELECT count(*) FROM s WHERE action = 'flag'),
    'missing', jsonb_build_object(
      'tickets', (SELECT count(*) FROM s WHERE action = 'missing_customer'),
      'open_tickets', (SELECT count(*) FROM s WHERE action = 'missing_customer' AND status IN ('active', 'extended', 'partial_paid')),
      'customers', (SELECT count(DISTINCT customer_key) FROM s WHERE action = 'missing_customer'),
      'list', (SELECT COALESCE(jsonb_agg(jsonb_build_object('customer_key', customer_key, 'tickets', c, 'open', o,
                                 'last_issue', li) ORDER BY o DESC, c DESC, customer_key), '[]'::jsonb)
                 FROM (SELECT customer_key, count(*) c,
                              count(*) FILTER (WHERE status IN ('active', 'extended', 'partial_paid')) o,
                              max(issue_date) li
                         FROM s WHERE action = 'missing_customer'
                        GROUP BY 1 ORDER BY 3 DESC, 2 DESC, 1 LIMIT 100) z)),
    'gone_from_files', (SELECT count(*) FROM _xp_have h
                          WHERE NOT EXISTS (SELECT 1 FROM s WHERE s.legacy_key = h.k)),
    'counter_now', v_ctr_now,
    'counter_after', GREATEST(COALESCE(v_ctr_now, 0), COALESCE(v_ctr_file, 0)),
    -- Batches of 300 tickets, by old ticket key: each is one transaction.
    'batches', (SELECT COALESCE(jsonb_agg(jsonb_build_array(lo, hi) ORDER BY lo), '[]'::jsonb)
                  FROM (SELECT min(legacy_key) lo, max(legacy_key) hi FROM work GROUP BY (rn - 1) / 300) b)
  ) INTO v_plan;

  UPDATE xpawn_import_runs SET status = 'planned', plan = v_plan WHERE id = p_run;
  RETURN v_plan || (SELECT jsonb_build_object('skipped', skipped, 'skipped_open', skipped_open,
                                              'rate_approximated', rate_approximated, 'source', source)
                      FROM xpawn_import_runs WHERE id = p_run);
END;
$$;

-- ── 4. one batch (p_dry: written, checked by every trigger, rolled back) ───

CREATE OR REPLACE FUNCTION public.xpawn_import_apply(
  p_tenant UUID, p_run UUID, p_actor UUID, p_from INT, p_to INT, p_dry BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_status TEXT;
  v_term   INT;
  v_loans  INT := 0; v_items INT := 0; v_events INT := 0; v_synced INT := 0;
  r        RECORD;
BEGIN
  SELECT status INTO v_status FROM xpawn_import_runs WHERE id = p_run AND tenant_id = p_tenant FOR UPDATE;
  IF v_status IS NULL THEN RAISE EXCEPTION 'xpawn_run_not_found'; END IF;
  IF v_status NOT IN ('planned', 'applying') THEN RAISE EXCEPTION 'xpawn_run_not_planned'; END IF;

  -- Loan term: the jurisdiction's (rule 18); 30 only when it sets none — the old system's period.
  SELECT COALESCE(j.max_term_days, j.min_term_days, 30) INTO v_term
    FROM tenants t LEFT JOIN jurisdictions j ON j.code = t.jurisdiction_code
   WHERE t.id = p_tenant;

  CREATE TEMP TABLE IF NOT EXISTS _xp_cust (k INT PRIMARY KEY, id UUID, name TEXT) ON COMMIT DROP;
  TRUNCATE _xp_cust;
  INSERT INTO _xp_cust
  SELECT substr(c.legacy_ref, 7)::int, w.id, NULLIF(trim(concat_ws(' ', w.first_name, w.last_name)), '')
    FROM customers c
    LEFT JOIN customer_merges m ON m.loser_id = c.id AND m.tenant_id = c.tenant_id
    JOIN customers w ON w.id = COALESCE(m.winner_id, c.id)
   WHERE c.tenant_id = p_tenant AND c.legacy_ref ~ '^xpawn:[0-9]+$' AND w.deleted_at IS NULL;

  BEGIN
    PERFORM set_config('app.xpawn_import_write', 'on', true);

    INSERT INTO loans (tenant_id, customer_id, ticket_number, principal, interest_rate_monthly,
                       min_monthly_charge, term_days, issue_date, due_date, status, is_printed,
                       printed_at, notes, created_at, updated_at, legacy_ref)
    SELECT p_tenant, c.id, s.final_number, s.principal, s.rate, s.min_charge, v_term,
           s.issue_date, s.due_date, s.status::loan_status, TRUE, s.created_at, s.notes,
           s.created_at, s.updated_at, 'xpawn:ticket:' || s.legacy_key
      FROM xpawn_import_loans s JOIN _xp_cust c ON c.k = s.customer_key
     WHERE s.run_id = p_run AND s.action = 'new' AND s.legacy_key BETWEEN p_from AND p_to
       AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.tenant_id = p_tenant
                          AND l.legacy_ref = 'xpawn:ticket:' || s.legacy_key)
     ORDER BY s.legacy_key;
    GET DIAGNOSTICS v_loans = ROW_COUNT;

    CREATE TEMP TABLE IF NOT EXISTS _xp_loan (k INT PRIMARY KEY, id UUID, status TEXT, due_date DATE) ON COMMIT DROP;
    TRUNCATE _xp_loan;
    INSERT INTO _xp_loan
    SELECT s.legacy_key, l.id, l.status::text, l.due_date
      FROM xpawn_import_loans s
      JOIN loans l ON l.tenant_id = p_tenant AND l.legacy_ref = 'xpawn:ticket:' || s.legacy_key
     WHERE s.run_id = p_run AND s.action IN ('new', 'sync') AND s.legacy_key BETWEEN p_from AND p_to;

    INSERT INTO loan_collateral_items (loan_id, tenant_id, description, category, metal_type, karat,
           weight_grams, est_value, position, created_at, pawn_category_slug, pawn_subcategory_slug,
           firearm_make, firearm_model, firearm_caliber, firearm_serial_number, firearm_type,
           firearm_action_type, firearm_finish, electronic_brand, electronic_model, electronic_serial,
           tool_brand, tool_model, jewelry_size, color, gemstone_description, unique_marks, legacy_ref)
    SELECT l.id, p_tenant, i.description, i.category::inventory_category, i.metal_type::metal_type, i.karat,
           i.weight_grams, i.est_value, i.position, COALESCE(i.created_at, s.created_at),
           i.pawn_category_slug, i.pawn_subcategory_slug,
           i.firearm_make, i.firearm_model, i.firearm_caliber, i.firearm_serial_number, i.firearm_type,
           i.firearm_action_type, i.firearm_finish, i.electronic_brand, i.electronic_model, i.electronic_serial,
           i.tool_brand, i.tool_model, i.jewelry_size, i.color, i.gemstone_description, i.unique_marks,
           'xpawn:item:' || i.legacy_key
      FROM xpawn_import_items i
      JOIN _xp_loan l ON l.k = i.ticket_key
      JOIN xpawn_import_loans s ON s.run_id = p_run AND s.legacy_key = i.ticket_key
     WHERE i.run_id = p_run
       AND NOT EXISTS (SELECT 1 FROM loan_collateral_items x WHERE x.tenant_id = p_tenant
                          AND x.legacy_ref = 'xpawn:item:' || i.legacy_key)
     ORDER BY i.ticket_key, i.position;
    GET DIAGNOSTICS v_items = ROW_COUNT;

    -- Who picked the pledge up, when it was not the customer on the ticket.
    INSERT INTO loan_events (loan_id, tenant_id, event_type, amount, principal_paid, interest_paid,
           fees_paid, payment_method, new_due_date, notes, performed_by, occurred_at, legacy_ref)
    SELECT l.id, p_tenant, e.event_type::loan_event_type, e.amount, e.principal_paid, e.interest_paid,
           e.fees_paid, e.payment_method::payment_method, e.new_due_date,
           CASE WHEN e.event_type = 'redemption' AND s.pickup_customer_key IS NOT NULL
                     AND s.pickup_customer_key <> s.customer_key
                THEN concat_ws(' · ',
                       'Picked up by ' || COALESCE(p.name,
                         'another person (old customer #' || s.pickup_customer_key || ', not on file)'),
                       e.notes)
                ELSE e.notes END,
           NULL, e.occurred_at, e.legacy_ref
      FROM xpawn_import_events e
      JOIN _xp_loan l ON l.k = e.ticket_key
      JOIN xpawn_import_loans s ON s.run_id = p_run AND s.legacy_key = e.ticket_key
      LEFT JOIN _xp_cust p ON p.k = s.pickup_customer_key
     WHERE e.run_id = p_run
       AND NOT EXISTS (SELECT 1 FROM loan_events x WHERE x.tenant_id = p_tenant AND x.legacy_ref = e.legacy_ref)
     ORDER BY e.ticket_key, e.occurred_at;
    GET DIAGNOSTICS v_events = ROW_COUNT;

    -- Tickets imported before: status, due date and last change as xPawn has
    -- them now. A due date moves only with status 'extended' (print
    -- immutability, as the extension at the counter does), then the status
    -- the file says.
    FOR r IN
      SELECT s.legacy_key, s.status, s.due_date, s.updated_at, l.id, l.status AS cur_status, l.due_date AS cur_due
        FROM xpawn_import_loans s JOIN _xp_loan l ON l.k = s.legacy_key
       WHERE s.run_id = p_run AND s.action = 'sync' AND s.legacy_key BETWEEN p_from AND p_to
    LOOP
      IF r.due_date IS DISTINCT FROM r.cur_due THEN
        UPDATE loans SET status = 'extended', due_date = r.due_date WHERE id = r.id;
      END IF;
      UPDATE loans SET status = r.status::loan_status, updated_at = r.updated_at WHERE id = r.id;
      v_synced := v_synced + 1;
    END LOOP;

    IF p_dry THEN
      RAISE EXCEPTION 'xpawn_dry_run' USING ERRCODE = 'XP001';
    END IF;
  EXCEPTION WHEN SQLSTATE 'XP001' THEN
    NULL; -- the test run: everything above is rolled back, the counts stay
  END;
  PERFORM set_config('app.xpawn_import_write', 'off', true);

  IF NOT p_dry THEN
    UPDATE xpawn_import_runs SET status = 'applying' WHERE id = p_run AND status = 'planned';
  END IF;

  RETURN jsonb_build_object('dry', p_dry, 'loans', v_loans, 'items', v_items, 'events', v_events, 'synced', v_synced);
END;
$$;

-- ── 5. finish: counter, the check against the files, audit, clean up ───────

CREATE OR REPLACE FUNCTION public.xpawn_import_finish(p_tenant UUID, p_run UUID, p_actor UUID, p_leave_out BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_run      xpawn_import_runs%ROWTYPE;
  v_left     INT;
  v_expected JSONB;
  v_actual   JSONB;
  v_ok       BOOLEAN;
  v_result   JSONB;
BEGIN
  SELECT * INTO v_run FROM xpawn_import_runs WHERE id = p_run AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'xpawn_run_not_found'; END IF;
  IF v_run.status NOT IN ('planned', 'applying') THEN RAISE EXCEPTION 'xpawn_run_not_planned'; END IF;

  -- Every batch must have run.
  SELECT count(*) INTO v_left FROM xpawn_import_loans s
   WHERE s.run_id = p_run AND s.action = 'new'
     AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.tenant_id = p_tenant AND l.legacy_ref = 'xpawn:ticket:' || s.legacy_key);
  IF v_left > 0 THEN RAISE EXCEPTION 'xpawn_batches_missing:%', v_left; END IF;

  INSERT INTO tenant_counters (tenant_id, counter_name, last_value)
  VALUES (p_tenant, 'loan_ticket', (v_run.plan ->> 'counter_after')::bigint)
  ON CONFLICT (tenant_id, counter_name) DO UPDATE
    SET last_value = GREATEST(tenant_counters.last_value, EXCLUDED.last_value), updated_at = now();

  -- The check: for every ticket that is now as xPawn has it (new, brought up
  -- to date, or already the same), the database holds exactly what the files
  -- say — counts and money.
  CREATE TEMP TABLE _xp_v ON COMMIT DROP AS
  SELECT s.*, l.id AS loan_id, l.status::text AS db_status
    FROM xpawn_import_loans s
    LEFT JOIN loans l ON l.tenant_id = p_tenant AND l.legacy_ref = 'xpawn:ticket:' || s.legacy_key
   WHERE s.run_id = p_run AND s.action IN ('new', 'sync', 'same');
  CREATE INDEX ON _xp_v (legacy_key);
  CREATE INDEX ON _xp_v (loan_id);

  SELECT jsonb_build_object(
    'loans', count(*),
    'principal', COALESCE(round(sum(principal), 2), 0),
    'open_loans', count(*) FILTER (WHERE status IN ('active', 'extended', 'partial_paid')),
    'items', (SELECT count(*) FROM xpawn_import_items i JOIN _xp_v v ON v.legacy_key = i.ticket_key WHERE i.run_id = p_run),
    'events', (SELECT count(*) FROM xpawn_import_events e JOIN _xp_v v ON v.legacy_key = e.ticket_key WHERE e.run_id = p_run),
    'principal_paid', (SELECT COALESCE(round(sum(e.principal_paid), 2), 0) FROM xpawn_import_events e JOIN _xp_v v ON v.legacy_key = e.ticket_key WHERE e.run_id = p_run),
    'interest_paid', (SELECT COALESCE(round(sum(e.interest_paid), 2), 0) FROM xpawn_import_events e JOIN _xp_v v ON v.legacy_key = e.ticket_key WHERE e.run_id = p_run),
    'fees_paid', (SELECT COALESCE(round(sum(e.fees_paid), 2), 0) FROM xpawn_import_events e JOIN _xp_v v ON v.legacy_key = e.ticket_key WHERE e.run_id = p_run)
  ) INTO v_expected FROM _xp_v;

  SELECT jsonb_build_object(
    'loans', count(*) FILTER (WHERE loan_id IS NOT NULL),
    'principal', (SELECT COALESCE(round(sum(l.principal), 2), 0) FROM loans l JOIN _xp_v v ON v.loan_id = l.id),
    'open_loans', count(*) FILTER (WHERE db_status IN ('active', 'extended', 'partial_paid')),
    'items', (SELECT count(*) FROM loan_collateral_items i JOIN _xp_v v ON v.loan_id = i.loan_id
               WHERE i.legacy_ref LIKE 'xpawn:item:%'),
    'events', (SELECT count(*) FROM loan_events e JOIN _xp_v v ON v.loan_id = e.loan_id WHERE e.legacy_ref LIKE 'xpawn:%'),
    'principal_paid', (SELECT COALESCE(round(sum(e.principal_paid), 2), 0) FROM loan_events e JOIN _xp_v v ON v.loan_id = e.loan_id WHERE e.legacy_ref LIKE 'xpawn:%'),
    'interest_paid', (SELECT COALESCE(round(sum(e.interest_paid), 2), 0) FROM loan_events e JOIN _xp_v v ON v.loan_id = e.loan_id WHERE e.legacy_ref LIKE 'xpawn:%'),
    'fees_paid', (SELECT COALESCE(round(sum(e.fees_paid), 2), 0) FROM loan_events e JOIN _xp_v v ON v.loan_id = e.loan_id WHERE e.legacy_ref LIKE 'xpawn:%')
  ) INTO v_actual FROM _xp_v;

  v_ok := v_expected = v_actual
          AND NOT EXISTS (SELECT 1 FROM _xp_v WHERE db_status IS DISTINCT FROM status);

  v_result := jsonb_build_object(
    'ok', v_ok,
    'expected', v_expected,
    'actual', v_actual,
    'status_differs', (SELECT count(*) FROM _xp_v WHERE db_status IS DISTINCT FROM status),
    'new', v_run.plan -> 'new',
    'sync', v_run.plan -> 'sync',
    'flag_count', v_run.plan -> 'flag_count',
    'missing', (v_run.plan -> 'missing') - 'list',
    'left_out_missing_customers', COALESCE(p_leave_out, false),
    'counter', (SELECT last_value FROM tenant_counters WHERE tenant_id = p_tenant AND counter_name = 'loan_ticket'),
    'compliance_rows_written', 0
  );

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (p_tenant, p_actor, 'import', 'loans', NULL,
          jsonb_build_object('source', 'xpawn', 'run_id', p_run, 'files', v_run.source,
                             'skipped', v_run.skipped, 'rate_approximated', v_run.rate_approximated,
                             'result', v_result));

  UPDATE xpawn_import_runs SET status = 'done', result = v_result, finished_at = now() WHERE id = p_run;
  -- The staged rows are only a copy of the files: kept when the check
  -- failed (to look at), cleared otherwise.
  IF v_ok THEN
    DELETE FROM xpawn_import_events WHERE run_id = p_run;
    DELETE FROM xpawn_import_items WHERE run_id = p_run;
    DELETE FROM xpawn_import_loans WHERE run_id = p_run;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.xpawn_import_start(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.xpawn_import_stage_add(UUID, UUID, JSONB, JSONB, JSONB, JSONB, JSONB, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.xpawn_import_plan(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.xpawn_import_apply(UUID, UUID, UUID, INT, INT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.xpawn_import_finish(UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xpawn_import_start(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.xpawn_import_stage_add(UUID, UUID, JSONB, JSONB, JSONB, JSONB, JSONB, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.xpawn_import_plan(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.xpawn_import_apply(UUID, UUID, UUID, INT, INT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.xpawn_import_finish(UUID, UUID, UUID, BOOLEAN) TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.xpawn_import_runs, public.xpawn_import_loans,
      public.xpawn_import_items, public.xpawn_import_events TO service_role;
