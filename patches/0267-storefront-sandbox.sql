-- 0267 — The Storefront API SANDBOX (Eddy, 2026-12-16; plan
-- docs/superpowers/plans/2026-12-16-storefront-sandbox.md).
--
-- A developer builds and tests a shop's website against a DEMO shop, "Sol Demo
-- Jewelers": made-up pieces, tax lines, online checkout on Stripe TEST mode
-- (Sol's own test key — the app decides that from the shop, never from the
-- request). Every route, order, ping and error behaves like live. Developers
-- get `sf_test_…` tokens on /developers themselves (email link, rate-limited).
--
-- 1. tenants.storefront_sandbox — TRUE on the demo shop only (one at most,
--    unique index), written only under the flag app.storefront_sandbox.
-- 2. storefront_tokens.kind live | test: a test token ONLY on the demo shop, a
--    live token NEVER on it. A test token and a demo website have no Sol
--    user behind them (created_by NULL) and are retired by the system
--    (revoked / deleted with no user) — only under the flag.
-- 3. storefront_sites.sandbox — the site is the demo shop's (set by trigger,
--    frozen).
-- 4. storefront_sandbox_requests — one row per "get a test token" request:
--    the email, what they are building, their site's host, a SHA-256 of the
--    IP, the SHA-256 of the one-time code emailed (never the code), when it
--    was claimed and the site / token it made. RLS on, NO policy.
-- 5. Functions (service_role only, rule 53):
--      storefront_sandbox_tenant()  the demo shop's id (NULL = none)
--      storefront_sandbox_request() rate limits (IP 5/h, email 3/day, all
--                                   100/h — SANDBOX_LIMITS in TS) + the row
--      storefront_sandbox_claim()   one-time code → the email's previous test
--                                   website retired, a new approved test
--                                   website + test token (one per email)
--      storefront_sandbox_reset()   nightly: the demo shop's sales voided (the
--                                   pieces back for sale; 0263 cancels their
--                                   orders), held / sold pieces available
-- 6. The demo shop itself (idempotent): retail + public catalog + online
--    checkout (pickup, ship $15, free over $500, Zelle) on, NO pawn / repair,
--    no market data, FL tax lines 6% + 1.5%, 12 made-up pieces. Photos are
--    added by scripts/storefront-sandbox-seed.mjs (Storage).
--
-- Rollback: DROP FUNCTION storefront_sandbox_reset(), storefront_sandbox_claim
-- (TEXT, TEXT, TEXT), storefront_sandbox_request(TEXT, TEXT, TEXT, TEXT, TEXT),
-- storefront_sandbox_tenant(); DROP TABLE storefront_sandbox_requests; DROP
-- TRIGGER trg_storefront_sites_sandbox_guard / trg_tenants_sandbox_guard and
-- their functions; restore storefront_tokens_guard from 0265, the two CHECKs,
-- created_by NOT NULL (only once the demo shop's sites and tokens are gone);
-- DROP COLUMN storefront_sites.sandbox, storefront_tokens.kind,
-- tenants.storefront_sandbox. The demo shop is a tenant like any other:
-- disable it from Admin > Tenants.
-- ============================================================================

-- 1. The demo shop flag ------------------------------------------------------------
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS storefront_sandbox BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_storefront_sandbox ON public.tenants (storefront_sandbox) WHERE storefront_sandbox;

CREATE OR REPLACE FUNCTION public.tenants_sandbox_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.storefront_sandbox)
     OR (TG_OP = 'UPDATE' AND NEW.storefront_sandbox IS DISTINCT FROM OLD.storefront_sandbox) THEN
    IF current_setting('app.storefront_sandbox', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'tenant_sandbox_frozen' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_tenants_sandbox_guard ON public.tenants;
CREATE TRIGGER trg_tenants_sandbox_guard
  BEFORE INSERT OR UPDATE OF storefront_sandbox ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenants_sandbox_guard();

-- 2./3. Columns -----------------------------------------------------------------
ALTER TABLE public.storefront_sites ADD COLUMN IF NOT EXISTS sandbox BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.storefront_sites ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_deleted;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_deleted CHECK (
    (deleted_at IS NULL) = (deleted_by IS NULL)
    OR (sandbox AND deleted_at IS NOT NULL AND deleted_by IS NULL));
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_creator;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_creator CHECK (created_by IS NOT NULL OR sandbox);

ALTER TABLE public.storefront_tokens ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'live';
ALTER TABLE public.storefront_tokens DROP CONSTRAINT IF EXISTS storefront_tokens_kind_check;
ALTER TABLE public.storefront_tokens ADD CONSTRAINT storefront_tokens_kind_check CHECK (kind IN ('live', 'test'));
ALTER TABLE public.storefront_tokens ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.storefront_tokens DROP CONSTRAINT IF EXISTS storefront_tokens_revoked;
ALTER TABLE public.storefront_tokens
  ADD CONSTRAINT storefront_tokens_revoked CHECK (
    (revoked_at IS NULL) = (revoked_by IS NULL)
    OR (kind = 'test' AND revoked_at IS NOT NULL AND revoked_by IS NULL));
ALTER TABLE public.storefront_tokens DROP CONSTRAINT IF EXISTS storefront_tokens_creator;
ALTER TABLE public.storefront_tokens
  ADD CONSTRAINT storefront_tokens_creator CHECK (created_by IS NOT NULL OR kind = 'test');

-- A demo website: its shop decides `sandbox`, never the writer; no creator, a
-- system delete — only under the flag.
CREATE OR REPLACE FUNCTION public.storefront_sites_sandbox_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_flag BOOLEAN := current_setting('app.storefront_sandbox', true) = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.sandbox := COALESCE((SELECT t.storefront_sandbox FROM tenants t WHERE t.id = NEW.tenant_id), false);
    IF NEW.created_by IS NULL AND NOT (NEW.sandbox AND v_flag) THEN
      RAISE EXCEPTION 'storefront_site_creator_required' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.sandbox IS DISTINCT FROM OLD.sandbox OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND NEW.deleted_by IS NULL AND NOT v_flag THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_sites_sandbox_guard ON public.storefront_sites;
CREATE TRIGGER trg_storefront_sites_sandbox_guard
  BEFORE INSERT OR UPDATE ON public.storefront_sites
  FOR EACH ROW EXECUTE FUNCTION public.storefront_sites_sandbox_guard();

-- Tokens: 0265's guard + the kind (test ⇔ the demo shop) + the system path.
CREATE OR REPLACE FUNCTION public.storefront_tokens_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_flag    BOOLEAN := current_setting('app.storefront_sandbox', true) = 'on';
  v_sandbox BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'storefront_token_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL OR NEW.last_used_at IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_token_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storefront_sites s
                    WHERE s.id = NEW.site_id AND s.tenant_id = NEW.tenant_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'storefront_token_wrong_site' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storefront_sites s WHERE s.id = NEW.site_id AND s.approval = 'approved') THEN
      RAISE EXCEPTION 'storefront_token_site_not_approved' USING ERRCODE = 'P0001';
    END IF;
    SELECT t.storefront_sandbox INTO v_sandbox FROM tenants t WHERE t.id = NEW.tenant_id;
    -- Test tokens only on the demo shop; live tokens never on it.
    IF (NEW.kind = 'test') IS DISTINCT FROM COALESCE(v_sandbox, false) THEN
      RAISE EXCEPTION 'storefront_token_wrong_kind' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.created_by IS NULL AND NOT (NEW.kind = 'test' AND v_flag) THEN
      RAISE EXCEPTION 'storefront_token_creator_required' USING ERRCODE = 'P0001';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.site_id <> OLD.site_id
     OR NEW.token_hash <> OLD.token_hash OR NEW.token_hint <> OLD.token_hint OR NEW.kind <> OLD.kind
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (NEW.last_used_at IS DISTINCT FROM OLD.last_used_at
         AND (NEW.last_used_at IS NULL OR (OLD.last_used_at IS NOT NULL AND NEW.last_used_at < OLD.last_used_at))) THEN
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by THEN
      RAISE EXCEPTION 'storefront_token_revoked' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.revoked_by IS NOT NULL THEN
    NEW.revoked_at := now();
  ELSIF NEW.revoked_at IS NOT NULL THEN
    -- Only the system retires a test token without a user.
    IF NOT (OLD.kind = 'test' AND v_flag) THEN
      RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
    END IF;
    NEW.revoked_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Requests ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_sandbox_requests (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT NOT NULL CHECK (length(email) BETWEEN 6 AND 254 AND email = lower(btrim(email))
                                   AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  purpose     TEXT NOT NULL CHECK (length(btrim(purpose)) BETWEEN 10 AND 500),
  host        TEXT NOT NULL CHECK (public.storefront_hosts_ok(ARRAY[host])),
  ip_hash     TEXT NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  code_hash   TEXT NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL DEFAULT now() + interval '1 hour',
  claimed_at  TIMESTAMPTZ,
  site_id     UUID REFERENCES public.storefront_sites(id),
  token_id    UUID REFERENCES public.storefront_tokens(id),
  CONSTRAINT storefront_sandbox_requests_claimed CHECK ((claimed_at IS NULL) = (site_id IS NULL) AND (site_id IS NULL) = (token_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_sandbox_requests_ip ON public.storefront_sandbox_requests (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_sandbox_requests_email ON public.storefront_sandbox_requests (email, created_at);
ALTER TABLE public.storefront_sandbox_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_sandbox_requests FROM anon, authenticated;

-- 5. Functions ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.storefront_sandbox_tenant()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id FROM tenants WHERE storefront_sandbox AND is_active AND deleted_at IS NULL LIMIT 1
$$;

-- ok | rate_limited. The limits are SANDBOX_LIMITS in src/lib/storefront/sandbox.ts — change both.
CREATE OR REPLACE FUNCTION public.storefront_sandbox_request(
  p_email TEXT, p_purpose TEXT, p_host TEXT, p_ip_hash TEXT, p_code_hash TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF storefront_sandbox_tenant() IS NULL THEN
    RAISE EXCEPTION 'sandbox_missing' USING ERRCODE = 'P0001';
  END IF;
  -- One request at a time: the counts below cannot race past the limits.
  PERFORM pg_advisory_xact_lock(hashtext('storefront_sandbox_request'));
  IF (SELECT count(*) FROM storefront_sandbox_requests WHERE ip_hash = p_ip_hash AND created_at > now() - interval '1 hour') >= 5
     OR (SELECT count(*) FROM storefront_sandbox_requests WHERE email = v_email AND created_at > now() - interval '24 hours') >= 3
     OR (SELECT count(*) FROM storefront_sandbox_requests WHERE created_at > now() - interval '1 hour') >= 100 THEN
    RETURN 'rate_limited';
  END IF;
  INSERT INTO storefront_sandbox_requests (email, purpose, host, ip_hash, code_hash)
  VALUES (v_email, btrim(p_purpose), lower(btrim(p_host)), p_ip_hash, p_code_hash);
  RETURN 'ok';
END;
$$;

-- The emailed code, once, within its hour: the email's earlier test website is
-- retired (its tokens revoked, the site deleted — by the system), then ONE new
-- approved test website on the demo shop with ONE test token.
CREATE OR REPLACE FUNCTION public.storefront_sandbox_claim(p_code_hash TEXT, p_token_hash TEXT, p_token_hint TEXT)
RETURNS TABLE (o_site_id UUID, o_email TEXT, o_host TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t    UUID := storefront_sandbox_tenant();
  v_req  storefront_sandbox_requests%ROWTYPE;
  v_old  UUID[];
  v_site UUID;
  v_tok  UUID;
BEGIN
  IF v_t IS NULL THEN
    RAISE EXCEPTION 'sandbox_missing' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_req FROM storefront_sandbox_requests
   WHERE code_hash = p_code_hash AND claimed_at IS NULL AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sandbox_code_invalid' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.storefront_sandbox', 'on', true);
  SELECT array_agg(r.site_id) INTO v_old
    FROM storefront_sandbox_requests r
    JOIN storefront_sites s ON s.id = r.site_id AND s.deleted_at IS NULL
   WHERE r.email = v_req.email AND r.site_id IS NOT NULL;
  IF v_old IS NOT NULL THEN
    UPDATE storefront_tokens SET revoked_at = now()
     WHERE site_id = ANY (v_old) AND tenant_id = v_t AND revoked_at IS NULL;
    UPDATE storefront_sites SET deleted_at = now()
     WHERE id = ANY (v_old) AND tenant_id = v_t AND deleted_at IS NULL;
  END IF;

  PERFORM set_config('app.storefront_approval', 'on', true);
  INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, product_page_template,
                                created_by, approval, approval_decided_at)
  VALUES (v_t, left('Sandbox — ' || v_req.email, 80), ARRAY[v_req.host],
          'https://' || v_req.host || '/orders/{token}', 'https://' || v_req.host || '/products/{sku}',
          NULL, 'approved', now())
  RETURNING id INTO v_site;
  PERFORM set_config('app.storefront_approval', 'off', true);

  INSERT INTO storefront_tokens (tenant_id, site_id, token_hash, token_hint, created_by, kind)
  VALUES (v_t, v_site, p_token_hash, p_token_hint, NULL, 'test')
  RETURNING id INTO v_tok;
  PERFORM set_config('app.storefront_sandbox', 'off', true);

  UPDATE storefront_sandbox_requests SET claimed_at = now(), site_id = v_site, token_id = v_tok WHERE id = v_req.id;
  RETURN QUERY SELECT v_site, v_req.email, v_req.host;
END;
$$;

-- Nightly: everything sold on the demo shop goes back for sale. Its sales are
-- VOIDED (never deleted, rule 2) — 0263's trigger cancels their online
-- orders; pieces sold or held come back. Pending orders are released by the
-- cron BEFORE this (their Stripe test sessions are expired first). Requests
-- older than 30 days are removed (they hold an email and nothing else).
CREATE OR REPLACE FUNCTION public.storefront_sandbox_reset()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t      UUID := storefront_sandbox_tenant();
  v_sales  INTEGER := 0;
  v_pieces INTEGER := 0;
  v_reqs   INTEGER := 0;
BEGIN
  IF v_t IS NULL THEN
    RETURN jsonb_build_object('sandbox', false);
  END IF;
  UPDATE sales
     SET status = 'voided', is_locked = true, void_reason = 'Sandbox nightly reset', voided_at = now()
   WHERE tenant_id = v_t AND status IN ('open', 'completed');
  GET DIAGNOSTICS v_sales = ROW_COUNT;
  UPDATE inventory_items
     SET status = 'available'
   WHERE tenant_id = v_t AND status IN ('sold', 'held') AND reserved_order_id IS NULL AND deleted_at IS NULL;
  GET DIAGNOSTICS v_pieces = ROW_COUNT;
  DELETE FROM storefront_sandbox_requests
   WHERE created_at < now() - interval '30 days' AND claimed_at IS NULL;
  GET DIAGNOSTICS v_reqs = ROW_COUNT;
  RETURN jsonb_build_object('sandbox', true, 'sales_voided', v_sales, 'pieces_back', v_pieces, 'requests_removed', v_reqs);
END;
$$;

-- 6. The demo shop (idempotent) --------------------------------------------------------
DO $$
DECLARE
  v_t   UUID := 'd3e0d3e0-50a1-4de0-9000-00000000de30';
  v_fl  TEXT := (SELECT code FROM jurisdictions WHERE code = 'FL' LIMIT 1);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = v_t) THEN
    PERFORM set_config('app.storefront_sandbox', 'on', true);
    INSERT INTO tenants (id, name, dba, tenant_type, has_pawn, has_repair, has_retail, has_firearms,
                         address, city, state, zip, phone, email, public_slug, public_landing_enabled,
                         public_catalog_enabled, public_about, public_hours, share_market_data,
                         jurisdiction_code, timezone, storefront_sandbox, license_key, notes)
    VALUES (v_t, 'Sol Demo Jewelers', 'Sol Demo Jewelers', 'standalone', false, false, true, false,
            '100 Example Street', 'Tampa', 'FL', '33601', '(555) 010-0100', 'demo@example.com',
            'sol-demo-jewelers', true, true,
            'A made-up store for testing the Sol Storefront API. Nothing here is for sale.',
            '{"mon":{"open":"10:00","close":"18:00","closed":false},"tue":{"open":"10:00","close":"18:00","closed":false},"wed":{"open":"10:00","close":"18:00","closed":false},"thu":{"open":"10:00","close":"18:00","closed":false},"fri":{"open":"10:00","close":"18:00","closed":false},"sat":{"open":"10:00","close":"16:00","closed":false},"sun":{"open":null,"close":null,"closed":true}}'::jsonb, false, v_fl, 'America/New_York', true, gen_random_uuid()::TEXT,
            'Storefront API sandbox (patches/0267). Every piece, order and sale here is test data; reset nightly.');
    PERFORM set_config('app.storefront_sandbox', 'off', true);
    INSERT INTO settings (tenant_id) VALUES (v_t) ON CONFLICT DO NOTHING;
    INSERT INTO tenant_billing_settings (tenant_id) VALUES (v_t) ON CONFLICT DO NOTHING;
  END IF;

  UPDATE settings
     SET online_checkout_enabled = true, online_pickup_enabled = true, online_ship_enabled = true,
         ship_flat_rate = 15, ship_free_over = 500, online_order_max = 25000,
         zelle_recipient = 'payments@example.com', zelle_name = 'Sol Demo Jewelers',
         store_tagline_en = 'Made-up jewelry for testing — nothing is real',
         store_tagline_es = 'Joyas inventadas para pruebas — nada es real',
         store_return_policy_en = 'Sandbox store: no real returns.',
         store_return_policy_es = 'Tienda de prueba: no hay devoluciones reales.'
   WHERE tenant_id = v_t;

  IF NOT EXISTS (SELECT 1 FROM tax_rates WHERE tenant_id = v_t AND deleted_at IS NULL) THEN
    INSERT INTO tax_rates (tenant_id, name, level, rate, is_active) VALUES
      (v_t, 'Florida (demo)', 'state', 0.0600, true),
      (v_t, 'Hillsborough (demo)', 'county', 0.0150, true);
  END IF;

  INSERT INTO inventory_items (tenant_id, sku, sku_number, description, online_description, category, metal, karat,
                               weight_grams, list_price, cost_basis, condition, source, status)
  SELECT v_t, x.sku, 0, x.descr, x.online, x.cat::inventory_category, x.metal::metal_type, x.karat,
         x.grams, x.price, round(x.price * 0.45, 2), 'new'::inventory_condition, 'new_stock'::inventory_source, 'available'
    FROM (VALUES
      ('DEMO-RING-01', '14K yellow gold solitaire ring (demo)', 'A made-up solitaire ring for testing.', 'ring', 'gold', '14K', 3.2000, 899.00),
      ('DEMO-RING-02', '10K white gold band (demo)', 'A made-up wedding band for testing.', 'ring', 'white_gold', '10K', 4.1000, 349.00),
      ('DEMO-RING-03', 'Sterling silver stackable ring (demo)', NULL, 'ring', 'silver', '925', 2.0000, 59.00),
      ('DEMO-CHAIN-01', '14K Cuban link chain, 22 in (demo)', 'A made-up Cuban link chain for testing.', 'chain', 'gold', '14K', 28.5000, 2450.00),
      ('DEMO-CHAIN-02', 'Sterling silver rope chain, 20 in (demo)', NULL, 'chain', 'silver', '925', 9.8000, 89.00),
      ('DEMO-NECK-01', 'Rose gold heart necklace (demo)', 'A made-up heart necklace for testing.', 'necklace', 'rose_gold', '14K', 3.6000, 429.00),
      ('DEMO-BRAC-01', '14K tennis bracelet (demo)', 'A made-up tennis bracelet for testing.', 'bracelet', 'white_gold', '14K', 8.9000, 1899.00),
      ('DEMO-BRAC-02', 'Silver charm bracelet (demo)', NULL, 'bracelet', 'silver', '925', 14.2000, 129.00),
      ('DEMO-EAR-01', 'Gold hoop earrings (demo)', 'A made-up pair of hoops for testing.', 'earrings', 'gold', '10K', 2.4000, 199.00),
      ('DEMO-PEND-01', 'Cross pendant (demo)', NULL, 'pendant', 'gold', '14K', 1.9000, 249.00),
      ('DEMO-WATCH-01', 'Stainless steel dress watch (demo)', 'A made-up watch for testing.', 'watch', 'stainless_steel', NULL, 85.0000, 575.00),
      ('DEMO-COIN-01', 'Silver round, 1 oz (demo)', NULL, 'coin', 'silver', '999', 31.1000, 45.00)
    ) AS x(sku, descr, online, cat, metal, karat, grams, price)
   WHERE NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.tenant_id = v_t AND i.sku = x.sku);
END $$;

-- Locks (rule 53) -------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.tenants_sandbox_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sites_sandbox_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tokens_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sandbox_tenant() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sandbox_request(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sandbox_claim(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sandbox_reset() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_sandbox_tenant() TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_sandbox_request(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_sandbox_claim(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_sandbox_reset() TO service_role;

NOTIFY pgrst, 'reload schema';
