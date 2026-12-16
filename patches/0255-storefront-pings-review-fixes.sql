-- 0255 — Storefront API v1, phase B: what the code review of 0254 found
-- (Eddy, 2026-12-15). Every replaced function started from its live body
-- (pg_get_functiondef = 0254's text). Nothing was queued when this ran (no
-- site had a webhook): the guard below refuses to run otherwise.
--
-- 1. The inventory, photo, stone and order triggers are STATEMENT-level
--    (AFTER … REFERENCING OLD TABLE AS sf_old NEW TABLE AS sf_new; one
--    trigger per event, Postgres allows a transition table on one event
--    only, and no UPDATE OF column list — the columns are compared in the
--    body). One BEGIN … EXCEPTION block per STATEMENT, not per row: a bulk
--    write (a 200-piece receipt, an import, a bulk price change) at a shop
--    with a webhook takes ONE subtransaction, not one per row (> 64 per
--    transaction overflows the subtransaction cache and slows the whole
--    database). The whole body is still caught → WARNING: a ping never
--    fails the write; a shop with no live site with a webhook inserts
--    nothing; "on the website" is still storefront_item_listed +
--    storefront_tenant_listed; the order trigger still pings only a site's
--    own orders whose status changed. The tenants / settings triggers stay
--    row-level (one row per write) and unchanged.
-- 2. ONE waiting ping per (site, piece): the key is ping_key ('sku:<sku>',
--    'order:<token>', 'shop') and the unique index is (site_id,
--    dedupe_key) — no longer per type — so available → sold → back to stock
--    leaves ONE row whose type is the latest (item.changed never replaces a
--    waiting item.available: storefront_coalesce_type). A ping that failed
--    waits again under its key (newer changes fold into it — and then it
--    gets a NEW id, since the site may have seen the old one and dedupes on
--    it; a ping never posted keeps its id); one a newer ping of the same
--    thing replaces is deleted; a waiting ping is not claimed while an older
--    one of the same thing is being sent. So the pings of one piece / order
--    reach the site in order.
-- 3. shop.changed never waits on another transaction: its waiting key is
--    'shop:<transaction id>' (a transaction that changes tenants AND
--    settings still makes one), skipped when a waiting one exists; the
--    claim folds duplicates. Before, a tenants update and a settings update
--    of one shop in two transactions could deadlock on the shared 'shop'
--    row.
-- 4. Tries: `attempts` counts POSTs only (the claim no longer adds one);
--    `first_tried_at` = the first time Sol tried to reach the site for the
--    ping (a POST, or the site found down in that run). Given up 24 h after
--    the FIRST TRY — not after the change, so a long backlog is not dropped
--    unsent — or 7 days after the change whatever happened. A claimed row
--    whose run died (lease ran out) is given up past 24 h, else waits again.
-- 5. storefront_events_claim_site(): the cron keeps draining a site that
--    answers 2xx while its run has time (src/lib/storefront/deliver.ts).
--
-- Rollback: re-run 0254's sections 2 (index), 3 (storefront_enqueue), 4
-- (inventory / part / order functions + triggers) and 5; DROP TRIGGER
-- trg_storefront_inventory_ins / _upd / _del ON inventory_items,
-- trg_storefront_photo_ins / _upd / _del ON inventory_item_photos,
-- trg_storefront_stone_ins / _upd / _del ON inventory_item_stones,
-- trg_storefront_order_upd ON online_orders; DROP FUNCTION
-- storefront_events_claim_site, storefront_events_tidy,
-- storefront_coalesce_type, storefront_restore_key,
-- storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN, TEXT);
-- DROP INDEX uq_storefront_events_waiting_key, idx_storefront_events_ping,
-- idx_storefront_events_site_due; ALTER TABLE storefront_events DROP COLUMN
-- ping_key, DROP COLUMN first_tried_at.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.storefront_events WHERE delivered_at IS NULL AND failed_at IS NULL) THEN
    RAISE EXCEPTION '0255: storefront_events has waiting pings — deliver or give them up first';
  END IF;
END $$;

-- 1. The outbox --------------------------------------------------------------------
ALTER TABLE public.storefront_events
  ADD COLUMN IF NOT EXISTS ping_key TEXT,
  ADD COLUMN IF NOT EXISTS first_tried_at TIMESTAMPTZ;
UPDATE public.storefront_events
   SET ping_key = CASE type WHEN 'shop.changed' THEN 'shop'
                            WHEN 'order.updated' THEN 'order:' || COALESCE(data->>'order_token', '')
                            ELSE 'sku:' || COALESCE(data->>'sku', '') END
 WHERE ping_key IS NULL;
ALTER TABLE public.storefront_events ALTER COLUMN ping_key SET NOT NULL;
ALTER TABLE public.storefront_events DROP CONSTRAINT IF EXISTS storefront_events_ping_key;
ALTER TABLE public.storefront_events ADD CONSTRAINT storefront_events_ping_key
  CHECK (ping_key = 'shop' OR ping_key ~ '^(sku|order):');

DROP INDEX IF EXISTS public.uq_storefront_events_waiting;
CREATE UNIQUE INDEX IF NOT EXISTS uq_storefront_events_waiting_key
  ON public.storefront_events (site_id, dedupe_key)
  WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storefront_events_ping
  ON public.storefront_events (site_id, ping_key)
  WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storefront_events_site_due
  ON public.storefront_events (site_id, next_attempt_at, created_at)
  WHERE delivered_at IS NULL AND failed_at IS NULL;

-- 2. Helpers ----------------------------------------------------------------------
-- A newer change of the same thing: its type wins, except that "changed"
-- never hides a waiting "available" (the site has not got the piece yet).
CREATE OR REPLACE FUNCTION public.storefront_coalesce_type(p_waiting TEXT, p_new TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_waiting = 'item.available' AND p_new = 'item.changed' THEN p_waiting ELSE p_new END
$$;

-- The waiting key of a ping that goes back to waiting (a failed try, a run
-- that died). shop.changed keys are never shared between transactions.
CREATE OR REPLACE FUNCTION public.storefront_restore_key(p_ping_key TEXT, p_id UUID)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_ping_key = 'shop' THEN 'shop:r:' || p_id::TEXT ELSE p_ping_key END
$$;

-- One waiting ping per (site, ping key) for every live site with a webhook
-- of the shop (or only p_site_id). p_key is the ping key: 'shop',
-- 'sku:<sku>' or 'order:<token>'. Used by the tenants / settings triggers.
CREATE OR REPLACE FUNCTION public.storefront_enqueue(p_tenant_id UUID, p_type TEXT, p_key TEXT, p_data JSONB, p_site_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
  SELECT p_tenant_id, s.id, p_type, p_key,
         CASE WHEN p_key = 'shop' THEN 'shop:' || pg_current_xact_id()::TEXT ELSE p_key END, p_data
    FROM storefront_sites s
   WHERE s.tenant_id = p_tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
     AND (p_site_id IS NULL OR s.id = p_site_id)
     -- A shop.changed already waiting (not being sent) covers this one.
     AND NOT (p_key = 'shop' AND EXISTS (
           SELECT 1 FROM storefront_events w
            WHERE w.site_id = s.id AND w.ping_key = 'shop' AND w.dedupe_key LIKE 'shop:%'
              AND w.delivered_at IS NULL AND w.failed_at IS NULL))
  ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
  DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data
$$;

-- 3. Statement-level triggers ------------------------------------------------------
-- The ping of a piece: rows (tenant, type, sku, data, ord); within one
-- statement the higher ord wins for a sku (available 3 > changed 2 >
-- unavailable 1: the piece's final state).
CREATE OR REPLACE FUNCTION public.storefront_inventory_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    -- Cheapest gate first: no live site with a webhook anywhere = nothing to do.
    IF NOT EXISTS (SELECT 1 FROM storefront_sites WHERE deleted_at IS NULL AND webhook_url IS NOT NULL) THEN
      RETURN NULL;
    END IF;

    IF TG_OP = 'INSERT' THEN
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, n.sku)
             n.tenant_id, s.id, 'item.available', 'sku:' || n.sku, 'sku:' || n.sku, jsonb_build_object('sku', n.sku)
        FROM sf_new n
        JOIN storefront_sites s ON s.tenant_id = n.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE n.sku IS NOT NULL AND storefront_item_listed(n) AND storefront_tenant_listed(n.tenant_id)
       ORDER BY s.id, n.sku
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;

    ELSIF TG_OP = 'DELETE' THEN
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, o.sku)
             o.tenant_id, s.id, 'item.unavailable', 'sku:' || o.sku, 'sku:' || o.sku,
             jsonb_build_object('sku', o.sku, 'state', 'removed')
        FROM sf_old o
        JOIN storefront_sites s ON s.tenant_id = o.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE o.sku IS NOT NULL AND storefront_item_listed(o) AND storefront_tenant_listed(o.tenant_id)
       ORDER BY s.id, o.sku
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;

    ELSE
      WITH shops AS (
        -- The shops of this statement that have a live site with a webhook AND are on the website.
        SELECT t.tenant_id
          FROM (SELECT DISTINCT n.tenant_id FROM sf_new n) t
         WHERE EXISTS (SELECT 1 FROM storefront_sites s
                        WHERE s.tenant_id = t.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL)
           AND storefront_tenant_listed(t.tenant_id)
      ), pairs AS (
        SELECT n.tenant_id, o.sku AS old_sku, n.sku AS new_sku,
               storefront_item_listed(o) AS was_listed, storefront_item_listed(n) AS is_listed,
               n.deleted_at AS n_deleted_at, n.status AS n_status, n.reserved_order_id AS n_reserved,
               (n.description, n.online_description, n.category, n.brand, n.model, n.metal, n.karat,
                n.weight_grams, n.weight_dwt, n.list_price, n.condition, n.tiktok_url, n.instagram_url)
                 IS DISTINCT FROM
               (o.description, o.online_description, o.category, o.brand, o.model, o.metal, o.karat,
                o.weight_grams, o.weight_dwt, o.list_price, o.condition, o.tiktok_url, o.instagram_url) AS fields_changed
          FROM sf_new n
          JOIN sf_old o ON o.id = n.id
         WHERE n.tenant_id IN (SELECT tenant_id FROM shops)
      ), pings AS (
        SELECT p.tenant_id, 'item.unavailable'::TEXT AS type, p.old_sku AS sku,
               jsonb_build_object('sku', p.old_sku, 'state', CASE
                 WHEN p.new_sku IS DISTINCT FROM p.old_sku OR p.n_deleted_at IS NOT NULL THEN 'removed'
                 WHEN p.n_status = 'sold' THEN 'sold'
                 WHEN p.n_status = 'available' AND p.n_reserved IS NOT NULL THEN 'reserved'
                 ELSE 'removed' END) AS data,
               1 AS ord
          FROM pairs p
         WHERE p.was_listed AND (NOT p.is_listed OR p.new_sku IS DISTINCT FROM p.old_sku)
        UNION ALL
        SELECT p.tenant_id, 'item.available', p.new_sku, jsonb_build_object('sku', p.new_sku), 3
          FROM pairs p
         WHERE p.is_listed AND (NOT p.was_listed OR p.new_sku IS DISTINCT FROM p.old_sku)
        UNION ALL
        SELECT p.tenant_id, 'item.changed', p.new_sku, jsonb_build_object('sku', p.new_sku), 2
          FROM pairs p
         WHERE p.is_listed AND p.was_listed AND p.new_sku IS NOT DISTINCT FROM p.old_sku AND p.fields_changed
      )
      INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
      SELECT DISTINCT ON (s.id, g.sku)
             g.tenant_id, s.id, g.type, 'sku:' || g.sku, 'sku:' || g.sku, g.data
        FROM pings g
        JOIN storefront_sites s ON s.tenant_id = g.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
       WHERE g.sku IS NOT NULL
       ORDER BY s.id, g.sku, g.ord DESC
      ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
      DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_inventory_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_inventory_events ON public.inventory_items;
DROP TRIGGER IF EXISTS trg_storefront_inventory_ins ON public.inventory_items;
DROP TRIGGER IF EXISTS trg_storefront_inventory_upd ON public.inventory_items;
DROP TRIGGER IF EXISTS trg_storefront_inventory_del ON public.inventory_items;
CREATE TRIGGER trg_storefront_inventory_ins
  AFTER INSERT ON public.inventory_items REFERENCING NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_inventory_events();
CREATE TRIGGER trg_storefront_inventory_upd
  AFTER UPDATE ON public.inventory_items REFERENCING OLD TABLE AS sf_old NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_inventory_events();
CREATE TRIGGER trg_storefront_inventory_del
  AFTER DELETE ON public.inventory_items REFERENCING OLD TABLE AS sf_old
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_inventory_events();

-- Photos / stones added, changed or removed on pieces on the website: one
-- item.changed per piece.
CREATE OR REPLACE FUNCTION public.storefront_item_part_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_items UUID[] := '{}';
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM storefront_sites WHERE deleted_at IS NULL AND webhook_url IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_items || COALESCE(array_agg(DISTINCT n.item_id), '{}') INTO v_items FROM sf_new n;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      SELECT v_items || COALESCE(array_agg(DISTINCT o.item_id), '{}') INTO v_items FROM sf_old o;
    END IF;
    IF cardinality(v_items) = 0 THEN
      RETURN NULL;
    END IF;
    INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
    SELECT DISTINCT ON (s.id, i.sku)
           i.tenant_id, s.id, 'item.changed', 'sku:' || i.sku, 'sku:' || i.sku, jsonb_build_object('sku', i.sku)
      FROM inventory_items i
      JOIN storefront_sites s ON s.tenant_id = i.tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
     WHERE i.id = ANY (v_items) AND i.sku IS NOT NULL
       AND storefront_item_listed(i) AND storefront_tenant_listed(i.tenant_id)
     ORDER BY s.id, i.sku
    ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
    DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = storefront_coalesce_type(e.type, EXCLUDED.type), data = EXCLUDED.data;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_item_part_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_photo_events ON public.inventory_item_photos;
DROP TRIGGER IF EXISTS trg_storefront_photo_ins ON public.inventory_item_photos;
DROP TRIGGER IF EXISTS trg_storefront_photo_upd ON public.inventory_item_photos;
DROP TRIGGER IF EXISTS trg_storefront_photo_del ON public.inventory_item_photos;
CREATE TRIGGER trg_storefront_photo_ins
  AFTER INSERT ON public.inventory_item_photos REFERENCING NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();
CREATE TRIGGER trg_storefront_photo_upd
  AFTER UPDATE ON public.inventory_item_photos REFERENCING OLD TABLE AS sf_old NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();
CREATE TRIGGER trg_storefront_photo_del
  AFTER DELETE ON public.inventory_item_photos REFERENCING OLD TABLE AS sf_old
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();
DROP TRIGGER IF EXISTS trg_storefront_stone_events ON public.inventory_item_stones;
DROP TRIGGER IF EXISTS trg_storefront_stone_ins ON public.inventory_item_stones;
DROP TRIGGER IF EXISTS trg_storefront_stone_upd ON public.inventory_item_stones;
DROP TRIGGER IF EXISTS trg_storefront_stone_del ON public.inventory_item_stones;
CREATE TRIGGER trg_storefront_stone_ins
  AFTER INSERT ON public.inventory_item_stones REFERENCING NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();
CREATE TRIGGER trg_storefront_stone_upd
  AFTER UPDATE ON public.inventory_item_stones REFERENCING OLD TABLE AS sf_old NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();
CREATE TRIGGER trg_storefront_stone_del
  AFTER DELETE ON public.inventory_item_stones REFERENCING OLD TABLE AS sf_old
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_item_part_events();

-- A site's order whose status moved (to ITS site only). Sol's own store and
-- live sales have no storefront_site_id and are left out in the body (a
-- statement trigger takes no WHEN and no UPDATE OF list).
CREATE OR REPLACE FUNCTION public.storefront_order_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM storefront_sites WHERE deleted_at IS NULL AND webhook_url IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    INSERT INTO storefront_events AS e (tenant_id, site_id, type, ping_key, dedupe_key, data)
    SELECT DISTINCT ON (s.id, n.public_token)
           n.tenant_id, s.id, 'order.updated', 'order:' || n.public_token, 'order:' || n.public_token,
           jsonb_build_object('order_token', n.public_token, 'status', storefront_order_status(n.status))
      FROM sf_new n
      JOIN sf_old o ON o.id = n.id
      JOIN storefront_sites s ON s.id = n.storefront_site_id AND s.tenant_id = n.tenant_id
                             AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
     WHERE n.storefront_site_id IS NOT NULL AND n.public_token IS NOT NULL
       AND o.status IS DISTINCT FROM n.status
     ORDER BY s.id, n.public_token
    ON CONFLICT (site_id, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
    DO UPDATE SET id = CASE WHEN e.attempts > 0 THEN gen_random_uuid() ELSE e.id END, type = EXCLUDED.type, data = EXCLUDED.data;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_order_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_order_events ON public.online_orders;
DROP TRIGGER IF EXISTS trg_storefront_order_upd ON public.online_orders;
CREATE TRIGGER trg_storefront_order_upd
  AFTER UPDATE ON public.online_orders REFERENCING OLD TABLE AS sf_old NEW TABLE AS sf_new
  FOR EACH STATEMENT EXECUTE FUNCTION public.storefront_order_events();

-- 4. Delivery ---------------------------------------------------------------------
-- Housekeeping before a claim: ended rows > 7 days go; a waiting ping a
-- newer one of the same thing replaces goes (never one being sent); a
-- claimed ping whose run died (lease ran out) is given up 24 h after its
-- first try (or its change, if never tried), else waits again under its key;
-- anything 7 days old is given up.
CREATE OR REPLACE FUNCTION public.storefront_events_tidy()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM storefront_events WHERE COALESCE(delivered_at, failed_at) < now() - interval '7 days';

  DELETE FROM storefront_events x
   WHERE x.delivered_at IS NULL AND x.failed_at IS NULL
     AND (x.leased_until IS NULL OR x.leased_until < now())
     AND EXISTS (SELECT 1 FROM storefront_events y
                  WHERE y.site_id = x.site_id AND y.ping_key = x.ping_key AND y.id <> x.id
                    AND y.delivered_at IS NULL AND y.failed_at IS NULL
                    AND (y.created_at, y.id) > (x.created_at, x.id));

  UPDATE storefront_events
     SET failed_at = now(), leased_until = NULL, last_error = 'run_died'
   WHERE delivered_at IS NULL AND failed_at IS NULL AND leased_until < now()
     AND COALESCE(first_tried_at, created_at) < now() - interval '24 hours';

  UPDATE storefront_events
     SET leased_until = NULL, dedupe_key = storefront_restore_key(ping_key, id)
   WHERE delivered_at IS NULL AND failed_at IS NULL AND leased_until < now();

  UPDATE storefront_events
     SET failed_at = now(), last_error = 'expired'
   WHERE delivered_at IS NULL AND failed_at IS NULL AND leased_until IS NULL
     AND created_at < now() - interval '7 days';
END;
$$;

-- Up to p_limit due pings, at most p_per_site of any one site (so a slow or
-- busy site never fills a run), leased 2 minutes, key renamed so new changes
-- queue a fresh ping. Never a ping while an older one of the same thing is
-- being sent. `attempts` is NOT counted here (storefront_event_done counts
-- the POSTs).
CREATE OR REPLACE FUNCTION public.storefront_events_claim(p_limit INTEGER, p_per_site INTEGER)
RETURNS SETOF public.storefront_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit    INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_per_site INTEGER := LEAST(GREATEST(COALESCE(p_per_site, 5), 1), 50);
BEGIN
  PERFORM storefront_events_tidy();
  RETURN QUERY
  WITH ranked AS (
    SELECT e.id, e.next_attempt_at, e.created_at,
           row_number() OVER (PARTITION BY e.site_id ORDER BY e.next_attempt_at, e.created_at) AS rn
      FROM storefront_events e
     WHERE e.delivered_at IS NULL AND e.failed_at IS NULL AND e.next_attempt_at <= now()
       AND (e.leased_until IS NULL OR e.leased_until < now())
       AND NOT EXISTS (SELECT 1 FROM storefront_events f
                        WHERE f.site_id = e.site_id AND f.ping_key = e.ping_key AND f.id <> e.id
                          AND f.delivered_at IS NULL AND f.failed_at IS NULL AND f.leased_until >= now())
  ), due AS (
    SELECT e.id FROM storefront_events e
     WHERE e.id IN (SELECT r.id FROM ranked r WHERE r.rn <= v_per_site
                     ORDER BY r.next_attempt_at, r.created_at LIMIT v_limit)
       AND e.delivered_at IS NULL AND e.failed_at IS NULL
       AND (e.leased_until IS NULL OR e.leased_until < now())
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE storefront_events e
       SET leased_until = now() + interval '2 minutes',
           dedupe_key = 'claimed:' || e.id::TEXT
      FROM due
     WHERE e.id = due.id
    RETURNING e.*
  )
  SELECT * FROM claimed;
END;
$$;

-- More due pings of ONE site (the cron drains a site that answers 2xx while
-- its run has time). Same rules as the claim.
CREATE OR REPLACE FUNCTION public.storefront_events_claim_site(p_site_id UUID, p_limit INTEGER)
RETURNS SETOF public.storefront_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT e.id FROM storefront_events e
     WHERE e.site_id = p_site_id
       AND e.delivered_at IS NULL AND e.failed_at IS NULL AND e.next_attempt_at <= now()
       AND (e.leased_until IS NULL OR e.leased_until < now())
       AND NOT EXISTS (SELECT 1 FROM storefront_events f
                        WHERE f.site_id = e.site_id AND f.ping_key = e.ping_key AND f.id <> e.id
                          AND f.delivered_at IS NULL AND f.failed_at IS NULL AND f.leased_until >= now())
     ORDER BY e.next_attempt_at, e.created_at
     LIMIT v_limit
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE storefront_events e
       SET leased_until = now() + interval '2 minutes',
           dedupe_key = 'claimed:' || e.id::TEXT
      FROM due
     WHERE e.id = due.id
    RETURNING e.*
  )
  SELECT * FROM claimed;
END;
$$;

-- The answer of one delivery. p_tried: 'posted' (a request went: counts as a
-- try), 'site_down' (not posted because the site did not answer another
-- ping of this run: starts the 24 h clock, not a try), 'no' (not posted for
-- Sol's own reasons: run out of time, secret not read — neither).
-- Not delivered: given up with p_give_up (the webhook was removed), 24 h
-- after the first try, or 7 days after the change; deleted when a newer ping
-- of the same thing is waiting; else waits again under its key, tried after
-- p_retry_seconds (nextRetrySeconds() in signing.ts).
DROP FUNCTION IF EXISTS public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN);
CREATE OR REPLACE FUNCTION public.storefront_event_done(
  p_id UUID, p_ok BOOLEAN, p_status INTEGER, p_error TEXT, p_retry_seconds INTEGER, p_give_up BOOLEAN, p_tried TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r       storefront_events%ROWTYPE;
  v_first TIMESTAMPTZ;
  v_tries INTEGER;
BEGIN
  IF p_tried IS NULL OR p_tried NOT IN ('posted', 'site_down', 'no') THEN
    RAISE EXCEPTION 'storefront_event_done: bad p_tried' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM storefront_events
   WHERE id = p_id AND delivered_at IS NULL AND failed_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_first := COALESCE(r.first_tried_at, CASE WHEN p_tried <> 'no' THEN now() END);
  v_tries := r.attempts + CASE WHEN p_tried = 'posted' THEN 1 ELSE 0 END;

  IF p_ok THEN
    UPDATE storefront_events
       SET delivered_at = now(), leased_until = NULL, last_status = p_status, last_error = NULL,
           attempts = v_tries, first_tried_at = v_first
     WHERE id = p_id;
    RETURN;
  END IF;

  IF COALESCE(p_give_up, false) OR v_first < now() - interval '24 hours' OR r.created_at < now() - interval '7 days' THEN
    UPDATE storefront_events
       SET failed_at = now(), leased_until = NULL, last_status = p_status, last_error = left(p_error, 300),
           attempts = v_tries, first_tried_at = v_first
     WHERE id = p_id;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM storefront_events w
              WHERE w.site_id = r.site_id AND w.ping_key = r.ping_key AND w.id <> r.id
                AND w.delivered_at IS NULL AND w.failed_at IS NULL) THEN
    DELETE FROM storefront_events WHERE id = p_id;
    RETURN;
  END IF;

  BEGIN
    UPDATE storefront_events
       SET leased_until = NULL, dedupe_key = storefront_restore_key(r.ping_key, r.id),
           next_attempt_at = now() + make_interval(secs => GREATEST(COALESCE(p_retry_seconds, 60), 30)),
           last_status = p_status, last_error = left(p_error, 300),
           attempts = v_tries, first_tried_at = v_first
     WHERE id = p_id;
  EXCEPTION WHEN unique_violation THEN
    -- A newer change of the same thing was queued meanwhile: it replaces this one.
    DELETE FROM storefront_events WHERE id = p_id;
  END;
END;
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_coalesce_type(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_restore_key(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_enqueue(UUID, TEXT, TEXT, JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_inventory_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_item_part_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_order_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_events_tidy() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_events_claim(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_events_claim_site(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_events_claim(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_events_claim_site(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
