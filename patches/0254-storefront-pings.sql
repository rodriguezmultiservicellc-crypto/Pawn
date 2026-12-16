-- 0254 — Storefront API v1, phase B: the pings to the website (Eddy,
-- 2026-12-15; plan docs/superpowers/plans/2026-12-16-storefront-api-v1.md,
-- where it is called 0253 — 0253 is phase A).
--
-- Sol POSTs { id, type, created_at, data } to a site's webhook URL, signed
-- (X-Sol-Signature), when a piece, the shop or one of the site's orders
-- changes. Pings only refresh the site's cache — POST /checkout stays the
-- gate. At least once, maybe out of order.
--
-- 1. storefront_sites.webhook_url (+ webhook_secret_set_at). The signing
--    secret lives in Vault: tenant_secrets kind
--    'storefront_webhook_secret:<site id>' (src/lib/secrets/vault.ts).
-- 2. storefront_events: the outbox, one row per (site, ping). At most ONE
--    waiting row per (site, type, sku / order token / 'shop'): a newer
--    change refreshes its data. Claiming a row renames its key, so a change
--    during delivery queues a fresh ping. RLS on, NO policy.
-- 3. AFTER triggers on inventory_items, inventory_item_photos,
--    inventory_item_stones, tenants, settings, online_orders. They NEVER make
--    the business write fail: the WHOLE body (the "does this shop have a
--    webhook" gate included) runs inside BEGIN … EXCEPTION WHEN OTHERS →
--    RAISE WARNING (like the login history triggers, 0232). A block that only
--    reads takes no transaction id, so a shop with no live site with a
--    webhook pays one indexed EXISTS per row and writes nothing.
--    "On the website" = storefront_item_listed() + storefront_tenant_listed():
--    the predicate of public_catalog_items (the dry run proves they agree).
-- 4. storefront_events_claim() / storefront_event_done(): the delivery
--    cron's only writers (service_role). A claim takes at most p_per_site
--    pings of one site, so one slow site never fills the run.
--
-- Rollback: DROP TRIGGER trg_storefront_inventory_events ON inventory_items,
-- trg_storefront_photo_events ON inventory_item_photos,
-- trg_storefront_stone_events ON inventory_item_stones,
-- trg_storefront_tenant_events ON tenants, trg_storefront_settings_events ON
-- settings, trg_storefront_order_events ON online_orders; DROP FUNCTION the
-- storefront_* functions of this file; DROP TABLE storefront_events; ALTER
-- TABLE storefront_sites DROP COLUMN webhook_url, DROP COLUMN
-- webhook_secret_set_at; remove the Vault rows of kind
-- 'storefront_webhook_secret:%' with set_tenant_secret(…, '').
-- ============================================================================

-- 1. The webhook ------------------------------------------------------------------
-- Also checkWebhookUrl() in src/lib/storefront/signing.ts — change both. A
-- public DNS name (the host rule of storefront_hosts_ok: no IP address, no
-- localhost), no port, no user info, no fragment.
ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS webhook_url TEXT
    CONSTRAINT storefront_sites_webhook_url CHECK (webhook_url IS NULL OR (length(webhook_url) <= 500
           AND webhook_url ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(/[^[:space:]#]*)?$')),
  ADD COLUMN IF NOT EXISTS webhook_secret_set_at TIMESTAMPTZ;

-- 2. The outbox -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id),
  site_id         UUID NOT NULL REFERENCES public.storefront_sites(id),
  -- Also the contract's ping types (section 6).
  type            TEXT NOT NULL CHECK (type IN ('item.available', 'item.changed', 'item.unavailable', 'shop.changed', 'order.updated')),
  -- sku, order token or 'shop' while waiting; 'claimed:<id>' once claimed.
  dedupe_key      TEXT NOT NULL,
  data            JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  leased_until    TIMESTAMPTZ,
  delivered_at    TIMESTAMPTZ,
  failed_at       TIMESTAMPTZ,
  last_status     INTEGER,
  last_error      TEXT CHECK (last_error IS NULL OR length(last_error) <= 300),
  CONSTRAINT storefront_events_one_end CHECK (delivered_at IS NULL OR failed_at IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_storefront_events_waiting
  ON public.storefront_events (site_id, type, dedupe_key)
  WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storefront_events_due
  ON public.storefront_events (next_attempt_at)
  WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_storefront_events_site
  ON public.storefront_events (site_id, created_at DESC);
ALTER TABLE public.storefront_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_events FROM anon, authenticated;

-- The trigger gate: a shop's live sites with a webhook.
CREATE INDEX IF NOT EXISTS idx_storefront_sites_webhook
  ON public.storefront_sites (tenant_id) WHERE deleted_at IS NULL AND webhook_url IS NOT NULL;

-- 3. Helpers ----------------------------------------------------------------------
-- The piece's half of public_catalog_items' WHERE. Change both.
CREATE OR REPLACE FUNCTION public.storefront_item_listed(i public.inventory_items)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(i.status = 'available' AND i.reserved_order_id IS NULL AND i.is_hidden_from_catalog = false
                  AND i.is_firearm = false AND i.list_price IS NOT NULL AND i.deleted_at IS NULL, false)
$$;

-- The shop's half of public_catalog_items' WHERE. Change both.
CREATE OR REPLACE FUNCTION public.storefront_tenant_listed(p_tenant UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE((SELECT t.public_landing_enabled AND t.public_catalog_enabled AND t.has_retail AND t.is_active
                     FROM tenants t WHERE t.id = p_tenant), false)
$$;

CREATE OR REPLACE FUNCTION public.storefront_has_pings(p_tenant UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM storefront_sites s
                  WHERE s.tenant_id = p_tenant AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL)
$$;

-- Also apiOrderStatus() in src/lib/storefront/shape.ts. Change both.
CREATE OR REPLACE FUNCTION public.storefront_order_status(p_status TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_status
    WHEN 'pending_payment' THEN 'pending'
    WHEN 'paid' THEN 'paid'
    WHEN 'picking' THEN 'paid'
    WHEN 'ready' THEN 'ready'
    WHEN 'shipped' THEN 'shipped'
    WHEN 'completed' THEN 'completed'
    WHEN 'cancelled' THEN 'cancelled'
    WHEN 'expired' THEN 'expired'
    WHEN 'needs_refund' THEN 'needs_refund'
    ELSE 'pending' END
$$;

-- One waiting ping per (site, type, key) for every live site with a webhook
-- of the shop (or only p_site_id). A newer change refreshes the data.
CREATE OR REPLACE FUNCTION public.storefront_enqueue(p_tenant_id UUID, p_type TEXT, p_key TEXT, p_data JSONB, p_site_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO storefront_events (tenant_id, site_id, type, dedupe_key, data)
  SELECT p_tenant_id, s.id, p_type, p_key, p_data
    FROM storefront_sites s
   WHERE s.tenant_id = p_tenant_id AND s.deleted_at IS NULL AND s.webhook_url IS NOT NULL
     AND (p_site_id IS NULL OR s.id = p_site_id)
  ON CONFLICT (site_id, type, dedupe_key) WHERE delivered_at IS NULL AND failed_at IS NULL
  DO UPDATE SET data = EXCLUDED.data
$$;

-- 4. Triggers ---------------------------------------------------------------------
-- Every body is ONE BEGIN … EXCEPTION block: nothing in it can fail the write.
CREATE OR REPLACE FUNCTION public.storefront_inventory_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant UUID;
  v_was    BOOLEAN := FALSE;
  v_is     BOOLEAN := FALSE;
  v_state  TEXT;
BEGIN
  BEGIN
    v_tenant := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
    IF NOT storefront_has_pings(v_tenant) OR NOT storefront_tenant_listed(v_tenant) THEN
      RETURN NULL;
    END IF;
    IF TG_OP <> 'INSERT' THEN v_was := storefront_item_listed(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN v_is := storefront_item_listed(NEW); END IF;

    IF TG_OP = 'DELETE' THEN
      IF v_was THEN
        PERFORM storefront_enqueue(v_tenant, 'item.unavailable', OLD.sku,
                                   jsonb_build_object('sku', OLD.sku, 'state', 'removed'));
      END IF;
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' THEN
      IF v_is THEN
        PERFORM storefront_enqueue(v_tenant, 'item.available', NEW.sku, jsonb_build_object('sku', NEW.sku));
      END IF;
      RETURN NULL;
    END IF;

    IF v_was AND (NOT v_is OR NEW.sku IS DISTINCT FROM OLD.sku) THEN
      v_state := CASE
        WHEN NEW.sku IS DISTINCT FROM OLD.sku OR NEW.deleted_at IS NOT NULL THEN 'removed'
        WHEN NEW.status = 'sold' THEN 'sold'
        WHEN NEW.status = 'available' AND NEW.reserved_order_id IS NOT NULL THEN 'reserved'
        ELSE 'removed' END;
      PERFORM storefront_enqueue(v_tenant, 'item.unavailable', OLD.sku,
                                 jsonb_build_object('sku', OLD.sku, 'state', v_state));
    END IF;
    IF v_is AND (NOT v_was OR NEW.sku IS DISTINCT FROM OLD.sku) THEN
      PERFORM storefront_enqueue(v_tenant, 'item.available', NEW.sku, jsonb_build_object('sku', NEW.sku));
    ELSIF v_is AND v_was
          AND (NEW.description, NEW.online_description, NEW.category, NEW.brand, NEW.model, NEW.metal, NEW.karat,
               NEW.weight_grams, NEW.weight_dwt, NEW.list_price, NEW.condition, NEW.tiktok_url, NEW.instagram_url)
              IS DISTINCT FROM
              (OLD.description, OLD.online_description, OLD.category, OLD.brand, OLD.model, OLD.metal, OLD.karat,
               OLD.weight_grams, OLD.weight_dwt, OLD.list_price, OLD.condition, OLD.tiktok_url, OLD.instagram_url) THEN
      PERFORM storefront_enqueue(v_tenant, 'item.changed', NEW.sku, jsonb_build_object('sku', NEW.sku));
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_inventory_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_inventory_events ON public.inventory_items;
CREATE TRIGGER trg_storefront_inventory_events
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.storefront_inventory_events();

-- A photo or a stone added, changed or removed on a piece on the website.
CREATE OR REPLACE FUNCTION public.storefront_item_part_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant UUID;
  v_item   UUID;
  v_i      inventory_items%ROWTYPE;
BEGIN
  BEGIN
    IF TG_OP = 'DELETE' THEN
      v_tenant := OLD.tenant_id; v_item := OLD.item_id;
    ELSE
      v_tenant := NEW.tenant_id; v_item := NEW.item_id;
    END IF;
    IF NOT storefront_has_pings(v_tenant) THEN
      RETURN NULL;
    END IF;
    SELECT * INTO v_i FROM inventory_items WHERE id = v_item AND tenant_id = v_tenant;
    IF FOUND AND storefront_tenant_listed(v_tenant) AND storefront_item_listed(v_i) THEN
      PERFORM storefront_enqueue(v_tenant, 'item.changed', v_i.sku, jsonb_build_object('sku', v_i.sku));
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_item_part_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_photo_events ON public.inventory_item_photos;
CREATE TRIGGER trg_storefront_photo_events
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_item_photos
  FOR EACH ROW EXECUTE FUNCTION public.storefront_item_part_events();
DROP TRIGGER IF EXISTS trg_storefront_stone_events ON public.inventory_item_stones;
CREATE TRIGGER trg_storefront_stone_events
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_item_stones
  FOR EACH ROW EXECUTE FUNCTION public.storefront_item_part_events();

-- What GET /shop shows changed (the tenants half: public_tenants' columns,
-- the catalog switches, and what storefront_authenticate reads).
CREATE OR REPLACE FUNCTION public.storefront_tenant_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    IF NOT storefront_has_pings(NEW.id) THEN
      RETURN NULL;
    END IF;
    IF (NEW.name, NEW.dba, NEW.public_slug, NEW.public_about, NEW.public_hours, NEW.address, NEW.city, NEW.state,
        NEW.zip, NEW.phone, NEW.email, NEW.logo_url, NEW.has_pawn, NEW.has_repair, NEW.has_retail,
        NEW.public_landing_enabled, NEW.public_catalog_enabled, NEW.is_active, NEW.deleted_at)
       IS DISTINCT FROM
       (OLD.name, OLD.dba, OLD.public_slug, OLD.public_about, OLD.public_hours, OLD.address, OLD.city, OLD.state,
        OLD.zip, OLD.phone, OLD.email, OLD.logo_url, OLD.has_pawn, OLD.has_repair, OLD.has_retail,
        OLD.public_landing_enabled, OLD.public_catalog_enabled, OLD.is_active, OLD.deleted_at) THEN
      PERFORM storefront_enqueue(NEW.id, 'shop.changed', 'shop', '{}'::JSONB);
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_tenant_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_tenant_events ON public.tenants;
CREATE TRIGGER trg_storefront_tenant_events
  AFTER UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.storefront_tenant_events();

-- What GET /shop shows changed (the settings half: public_store_settings'
-- columns and the Zelle switch).
CREATE OR REPLACE FUNCTION public.storefront_settings_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    IF NOT storefront_has_pings(NEW.tenant_id) THEN
      RETURN NULL;
    END IF;
    IF (NEW.online_checkout_enabled, NEW.online_pickup_enabled, NEW.online_ship_enabled, NEW.ship_flat_rate,
        NEW.ship_free_over, NEW.online_order_max, NEW.store_return_policy_en, NEW.store_return_policy_es,
        NEW.store_shipping_policy_en, NEW.store_shipping_policy_es, NEW.store_tagline_en, NEW.store_tagline_es,
        NEW.store_accent_color, NEW.zelle_recipient)
       IS DISTINCT FROM
       (OLD.online_checkout_enabled, OLD.online_pickup_enabled, OLD.online_ship_enabled, OLD.ship_flat_rate,
        OLD.ship_free_over, OLD.online_order_max, OLD.store_return_policy_en, OLD.store_return_policy_es,
        OLD.store_shipping_policy_en, OLD.store_shipping_policy_es, OLD.store_tagline_en, OLD.store_tagline_es,
        OLD.store_accent_color, OLD.zelle_recipient) THEN
      PERFORM storefront_enqueue(NEW.tenant_id, 'shop.changed', 'shop', '{}'::JSONB);
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_settings_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_settings_events ON public.settings;
CREATE TRIGGER trg_storefront_settings_events
  AFTER UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.storefront_settings_events();

-- A site's order moved (to ITS site only). The WHEN keeps every other order
-- (Sol's own store, live sales) out of this function entirely.
CREATE OR REPLACE FUNCTION public.storefront_order_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM storefront_enqueue(NEW.tenant_id, 'order.updated', NEW.public_token,
      jsonb_build_object('order_token', NEW.public_token, 'status', storefront_order_status(NEW.status)),
      NEW.storefront_site_id);
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_order_events: %', SQLERRM;
    RETURN NULL;
  END;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_order_events ON public.online_orders;
CREATE TRIGGER trg_storefront_order_events
  AFTER UPDATE OF status ON public.online_orders
  FOR EACH ROW
  WHEN (NEW.storefront_site_id IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.storefront_order_events();

-- 5. Delivery ---------------------------------------------------------------------
-- Up to p_limit due pings, at most p_per_site of any one site (so a slow or
-- busy site never fills a run), leased 2 minutes, key renamed so new changes
-- queue a fresh ping. Delivered / given-up rows older than 7 days are deleted
-- here.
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
  DELETE FROM storefront_events WHERE COALESCE(delivered_at, failed_at) < now() - interval '7 days';
  RETURN QUERY
  WITH ranked AS (
    SELECT e.id, e.next_attempt_at, e.created_at,
           row_number() OVER (PARTITION BY e.site_id ORDER BY e.next_attempt_at, e.created_at) AS rn
      FROM storefront_events e
     WHERE e.delivered_at IS NULL AND e.failed_at IS NULL AND e.next_attempt_at <= now()
       AND (e.leased_until IS NULL OR e.leased_until < now())
  ), due AS (
    SELECT e.id FROM storefront_events e
     WHERE e.id IN (SELECT r.id FROM ranked r WHERE r.rn <= v_per_site
                     ORDER BY r.next_attempt_at, r.created_at LIMIT v_limit)
       AND e.delivered_at IS NULL AND e.failed_at IS NULL
       AND (e.leased_until IS NULL OR e.leased_until < now())
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE storefront_events e
       SET attempts = e.attempts + 1,
           leased_until = now() + interval '2 minutes',
           dedupe_key = 'claimed:' || e.id::TEXT
      FROM due
     WHERE e.id = due.id
    RETURNING e.*
  )
  SELECT * FROM claimed;
END;
$$;

-- The answer of one delivery. Not delivered: tried again after p_retry_seconds
-- (the schedule is nextRetrySeconds() in signing.ts), given up 24 h after
-- the ping was made, or at once with p_give_up (the webhook was removed).
CREATE OR REPLACE FUNCTION public.storefront_event_done(
  p_id UUID, p_ok BOOLEAN, p_status INTEGER, p_error TEXT, p_retry_seconds INTEGER, p_give_up BOOLEAN)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE storefront_events
     SET leased_until = NULL,
         last_status = p_status,
         last_error = left(p_error, 300),
         delivered_at = CASE WHEN p_ok THEN now() END,
         failed_at = CASE WHEN NOT p_ok AND (COALESCE(p_give_up, false) OR created_at < now() - interval '24 hours') THEN now() END,
         next_attempt_at = CASE WHEN p_ok THEN next_attempt_at
                                ELSE now() + make_interval(secs => GREATEST(COALESCE(p_retry_seconds, 60), 30)) END
   WHERE id = p_id AND delivered_at IS NULL AND failed_at IS NULL
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_item_listed(public.inventory_items) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tenant_listed(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_has_pings(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_order_status(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_enqueue(UUID, TEXT, TEXT, JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_inventory_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_item_part_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tenant_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_settings_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_order_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_events_claim(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_events_claim(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN) TO service_role;

NOTIFY pgrst, 'reload schema';
