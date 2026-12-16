-- patches/0277 — Website wishlist (Eddy, 2026-12-16: "a wishlist on the site
-- that we can pull in the app" … "how about if it's a customer that doesn't
-- exist in Sol"). Plan: docs/superpowers/plans/2026-12-16-website-wishlist.md.
--
-- A shopper hearts a piece on the shop's website; the website sends it with
-- the shopper's email and/or phone (POST /api/storefront/v1/wishlist).
--   * ONE live customer of that shop matches (email, or phone / alt phone by
--     their last 10 digits) → a wish on that customer's Sales CRM wish list,
--     source 'website'.
--   * none or several → a WAITING website wish (storefront_wish_leads): staff
--     link it to a customer or dismiss it on Sales CRM > Website wishes; it
--     links by itself when a customer with that email / phone is added or
--     edited later (exactly one match).
-- Un-hearting on the website removes ITS wish (removed_via_site) or the
-- waiting one. Nothing here ever sends a message or creates a customer.

BEGIN;

-- 1. Wishes get a source ----------------------------------------------------------
ALTER TABLE public.customer_wishlist_items
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'staff',
  ADD COLUMN IF NOT EXISTS storefront_site_id UUID REFERENCES public.storefront_sites(id),
  ADD COLUMN IF NOT EXISTS removed_via_site BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.customer_wishlist_items ALTER COLUMN added_by DROP NOT NULL;

ALTER TABLE public.customer_wishlist_items DROP CONSTRAINT IF EXISTS customer_wishlist_items_source;
-- Also WISH_SOURCES in src/lib/clienteling/wishlist.ts.
ALTER TABLE public.customer_wishlist_items ADD CONSTRAINT customer_wishlist_items_source CHECK (
     (source = 'staff'   AND added_by IS NOT NULL AND storefront_site_id IS NULL AND NOT removed_via_site)
  OR (source = 'website' AND added_by IS NULL AND storefront_site_id IS NOT NULL AND kind IN ('inventory', 'note'))
);
ALTER TABLE public.customer_wishlist_items DROP CONSTRAINT IF EXISTS customer_wishlist_items_removed;
ALTER TABLE public.customer_wishlist_items ADD CONSTRAINT customer_wishlist_items_removed CHECK (
  (removed_at IS NULL) = (removed_by IS NULL AND NOT removed_via_site)
  AND NOT (removed_by IS NOT NULL AND removed_via_site)
);

-- The guard: 0248's (as amended since), plus website wishes.
CREATE OR REPLACE FUNCTION public.customer_wishlist_items_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- patches/0277: + website wishes (source 'website', written only by the
-- storefront_wish_* functions under app.storefront_wish; removed by the
-- website with removed_via_site).
DECLARE
  v_merged BOOLEAN := FALSE;
  v_key    TEXT;
  v_price  NUMERIC;
  v_desc   TEXT;
  v_sku    TEXT;
  v_style  TEXT;
  v_brand  TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_wish_no_delete' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.removed_at IS NOT NULL OR NEW.removed_by IS NOT NULL OR NEW.removed_via_site
       OR NEW.fulfilled_at IS NOT NULL OR NEW.fulfilled_by IS NOT NULL OR NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id
                      AND c.deleted_at IS NULL AND c.merged_into_id IS NULL) THEN
      RAISE EXCEPTION 'customer_wish_wrong_store' USING ERRCODE = 'P0001';
    END IF;
    -- A website wish comes only through the storefront_wish_* functions.
    IF NEW.source = 'website' AND current_setting('app.storefront_wish', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'customer_wish_website_only' USING ERRCODE = 'P0001';
    END IF;

    IF NEW.kind = 'inventory' THEN
      SELECT i.same_item_key, i.list_price, i.description, i.sku
        INTO v_key, v_price, v_desc, v_sku
        FROM inventory_items i
       WHERE i.id = NEW.inventory_item_id AND i.tenant_id = NEW.tenant_id AND i.deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'customer_wish_bad_item' USING ERRCODE = 'P0001';
      END IF;
      NEW.item_key := v_key;
      NEW.price_when_added := v_price;
      NEW.description := left(COALESCE(NULLIF(btrim(v_desc), ''), v_sku), 300);
    ELSIF NEW.kind = 'catalog' THEN
      -- The brand is the name addCatalogItemToInventoryAction writes
      -- (src/app/(staff)/inventory/supplier-catalog/actions.ts): change both.
      SELECT it.style_number, it.description,
             CASE c.supplier WHEN 'quality_gold' THEN 'Quality Gold' ELSE COALESCE(v.name, '') END
        INTO v_style, v_desc, v_brand
        FROM supplier_catalog_items it
        JOIN supplier_connections c ON c.id = it.connection_id AND c.tenant_id = it.tenant_id
        LEFT JOIN vendors v ON v.id = c.vendor_id
       WHERE it.id = NEW.supplier_catalog_item_id AND it.tenant_id = NEW.tenant_id
         AND c.deleted_at IS NULL AND c.is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'customer_wish_bad_item' USING ERRCODE = 'P0001';
      END IF;
      NEW.item_key := inventory_same_item_key(v_brand, v_style, NULL);
      NEW.description := left(CASE WHEN NULLIF(btrim(v_desc), '') IS NULL THEN v_style
                                   ELSE btrim(v_desc) || ' (' || v_style || ')' END, 300);
      -- price_when_added: the customer price the server worked out (customerPrice).
    ELSE
      NEW.item_key := NULL;
      NEW.price_when_added := NULL;
    END IF;

    NEW.stock_when_added := CASE WHEN NEW.item_key IS NULL THEN '{}'::UUID[] ELSE ARRAY(
      SELECT i.id FROM inventory_items i
       WHERE i.tenant_id = NEW.tenant_id AND i.same_item_key = NEW.item_key
         AND i.deleted_at IS NULL AND i.status = 'available'
       ORDER BY i.id) END;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE. What a wish IS never changes.
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.item_key IS DISTINCT FROM OLD.item_key
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.price_when_added IS DISTINCT FROM OLD.price_when_added
     OR NEW.stock_when_added IS DISTINCT FROM OLD.stock_when_added
     OR NEW.occasion IS DISTINCT FROM OLD.occasion
     OR NEW.added_by IS DISTINCT FROM OLD.added_by
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.storefront_site_id IS DISTINCT FROM OLD.storefront_site_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  -- A link changes only to NULL, and only because what it pointed at is gone.
  IF NEW.inventory_item_id IS DISTINCT FROM OLD.inventory_item_id
     AND NOT (NEW.inventory_item_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.id = OLD.inventory_item_id)) THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.supplier_catalog_item_id IS DISTINCT FROM OLD.supplier_catalog_item_id
     AND NOT (NEW.supplier_catalog_item_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM supplier_catalog_items it WHERE it.id = OLD.supplier_catalog_item_id)) THEN
    RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_wish_frozen' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Removed or got it: nothing of its ending changes again.
  IF OLD.removed_at IS NOT NULL OR OLD.fulfilled_at IS NOT NULL THEN
    IF NEW.removed_at IS DISTINCT FROM OLD.removed_at
       OR NEW.removed_by IS DISTINCT FROM OLD.removed_by
       OR NEW.removed_via_site IS DISTINCT FROM OLD.removed_via_site
       OR NEW.fulfilled_at IS DISTINCT FROM OLD.fulfilled_at
       OR NEW.fulfilled_by IS DISTINCT FROM OLD.fulfilled_by
       OR NEW.fulfilled_sale_id IS DISTINCT FROM OLD.fulfilled_sale_id THEN
      RAISE EXCEPTION 'customer_wish_closed' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Open until now: at most one ending, stamped here. The website removes
  -- only its own wishes, only through storefront_wish_remove().
  IF NEW.removed_via_site AND (NEW.source <> 'website' OR NEW.removed_by IS NOT NULL
       OR current_setting('app.storefront_wish', true) IS DISTINCT FROM 'on') THEN
    RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.removed_by IS NOT NULL OR NEW.removed_via_site) AND NEW.fulfilled_by IS NOT NULL THEN
    RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.removed_by IS NOT NULL OR NEW.removed_via_site THEN
    IF NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
    END IF;
    NEW.removed_at := now();
  ELSE
    NEW.removed_at := NULL;
  END IF;
  IF NEW.fulfilled_by IS NOT NULL THEN
    NEW.fulfilled_at := now();
    IF NEW.fulfilled_sale_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM sales s
          WHERE s.id = NEW.fulfilled_sale_id AND s.tenant_id = NEW.tenant_id
            AND s.customer_id = NEW.customer_id
            AND s.deleted_at IS NULL AND s.voided_at IS NULL
            -- A cancelled layaway (cash, store credit or moved, rule 47) leaves its
            -- sale 'voided' with voided_at EMPTY: the status counts too.
            AND s.status <> 'voided') THEN
      RAISE EXCEPTION 'customer_wish_wrong_sale' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
    END IF;
    NEW.fulfilled_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$

;

-- 2. Waiting website wishes (a shopper Sol cannot place on ONE customer) ----------
CREATE TABLE IF NOT EXISTS public.storefront_wish_leads (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  site_id           UUID NOT NULL REFERENCES public.storefront_sites(id),
  -- Normalized: email lower-case, phone its last 10 digits. At least one.
  email             TEXT CHECK (email IS NULL OR (length(email) BETWEEN 3 AND 254 AND email = lower(email) AND email LIKE '%_@_%')),
  phone             TEXT CHECK (phone IS NULL OR phone ~ '^[0-9]{10}$'),
  name              TEXT CHECK (name IS NULL OR length(btrim(name)) BETWEEN 1 AND 120),
  language          TEXT CHECK (language IS NULL OR language IN ('en', 'es')),
  -- SET NULL: a buy rollback hard-deletes its own held pieces (rule 44).
  inventory_item_id UUID REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  sku               TEXT NOT NULL CHECK (length(sku) BETWEEN 1 AND 64),
  description       TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  price_when_added  NUMERIC(18,4),
  -- Also LEAD_STATUSES in src/lib/clienteling/website-wishes.ts.
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'linked', 'dismissed', 'withdrawn')),
  customer_id       UUID REFERENCES public.customers(id),
  wish_id           UUID REFERENCES public.customer_wishlist_items(id),
  -- NULL when it closed by itself (linked when a customer matched, withdrawn by the website).
  closed_by         UUID REFERENCES auth.users(id),
  closed_at         TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_hearted_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT storefront_wish_leads_contact CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CONSTRAINT storefront_wish_leads_closed CHECK ((status = 'open') = (closed_at IS NULL)),
  CONSTRAINT storefront_wish_leads_linked CHECK ((status = 'linked') = (customer_id IS NOT NULL AND wish_id IS NOT NULL)),
  CONSTRAINT storefront_wish_leads_dismissed CHECK (status <> 'dismissed' OR closed_by IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_storefront_wish_leads_open
  ON public.storefront_wish_leads (tenant_id, COALESCE(email, ''), COALESCE(phone, ''), sku)
  WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_storefront_wish_leads_open
  ON public.storefront_wish_leads (tenant_id, last_hearted_at DESC) WHERE status = 'open';
ALTER TABLE public.storefront_wish_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_wish_leads FROM anon, authenticated;

-- 3. Helpers ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.storefront_wish_norm_email(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p IS NULL OR btrim(p) = '' THEN NULL ELSE lower(btrim(p)) END
$$;
CREATE OR REPLACE FUNCTION public.storefront_wish_norm_phone(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN length(regexp_replace(COALESCE(p, ''), '\D', '', 'g')) >= 10
              THEN right(regexp_replace(p, '\D', '', 'g'), 10) END
$$;

-- The ONE customer of the shop with that email or phone; NULL when none or several.
CREATE OR REPLACE FUNCTION public.storefront_wish_match(p_tenant_id UUID, p_email TEXT, p_phone TEXT)
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ids UUID[];
BEGIN
  IF p_email IS NULL AND p_phone IS NULL THEN RETURN NULL; END IF;
  SELECT array_agg(DISTINCT c.id) INTO v_ids
    FROM customers c
   WHERE c.tenant_id = p_tenant_id AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
     AND ((p_email IS NOT NULL AND storefront_wish_norm_email(c.email) = p_email)
       OR (p_phone IS NOT NULL AND (storefront_wish_norm_phone(c.phone) = p_phone
                                 OR storefront_wish_norm_phone(c.phone_alt) = p_phone)));
  RETURN CASE WHEN cardinality(v_ids) = 1 THEN v_ids[1] END;
END $$;

-- An open wish of that customer for that piece (or the same item), else a new
-- website wish. Caller sets app.storefront_wish. Returns the wish id.
CREATE OR REPLACE FUNCTION public.storefront_wish_put(p_tenant_id UUID, p_site_id UUID, p_customer_id UUID,
                                                     p_item_id UUID, p_description TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_key TEXT; v_id UUID;
BEGIN
  IF p_item_id IS NOT NULL THEN
    SELECT same_item_key INTO v_key FROM inventory_items
     WHERE id = p_item_id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  END IF;
  SELECT w.id INTO v_id FROM customer_wishlist_items w
   WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id
     AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
     AND ((p_item_id IS NOT NULL AND w.inventory_item_id = p_item_id)
       OR (v_key IS NOT NULL AND w.item_key = v_key))
   LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  PERFORM set_config('app.storefront_wish', 'on', true);
  IF v_key IS NOT NULL THEN
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, inventory_item_id, source, storefront_site_id)
    VALUES (p_tenant_id, p_customer_id, 'inventory', p_item_id, 'website', p_site_id)
    RETURNING id INTO v_id;
  ELSE
    -- The piece is gone: the wish keeps the words it was hearted with.
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, description, source, storefront_site_id)
    VALUES (p_tenant_id, p_customer_id, 'note', left(p_description, 300), 'website', p_site_id)
    RETURNING id INTO v_id;
  END IF;
  PERFORM set_config('app.storefront_wish', 'off', true);
  RETURN v_id;
END $$;

-- 4. The website's door -------------------------------------------------------------
-- 'wish' | 'lead' | 'exists' | 'off' | 'not_found' | 'invalid' | 'site_gone'.
-- The API answers the same to the website for wish / lead / exists (never
-- says whether the shopper is a customer).
CREATE OR REPLACE FUNCTION public.storefront_wish_add(p_site_id UUID, p_sku TEXT, p_email TEXT, p_phone TEXT,
                                                     p_name TEXT, p_language TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_site storefront_sites%ROWTYPE;
  v_item inventory_items%ROWTYPE;
  v_email TEXT := storefront_wish_norm_email(p_email);
  v_phone TEXT := storefront_wish_norm_phone(p_phone);
  v_customer UUID;
  v_lead UUID;
BEGIN
  SELECT * INTO v_site FROM storefront_sites WHERE id = p_site_id AND deleted_at IS NULL AND approval = 'approved';
  IF NOT FOUND THEN RETURN 'site_gone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = v_site.tenant_id AND t.has_clienteling) THEN RETURN 'off'; END IF;
  IF v_email IS NULL AND v_phone IS NULL THEN RETURN 'invalid'; END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 254 OR v_email NOT LIKE '%_@_%') THEN RETURN 'invalid'; END IF;
  -- Only a piece this website shows (the public view + the site's piece set).
  SELECT i.* INTO v_item
    FROM public_catalog_items v
    JOIN inventory_items i ON i.tenant_id = v.tenant_id AND i.sku = v.sku AND i.deleted_at IS NULL
   WHERE v.tenant_id = v_site.tenant_id AND v.sku = p_sku
     AND storefront_site_has_piece(v_site.pieces, i.id)
   LIMIT 1;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  v_customer := storefront_wish_match(v_site.tenant_id, v_email, v_phone);
  IF v_customer IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM customer_wishlist_items w
                WHERE w.tenant_id = v_site.tenant_id AND w.customer_id = v_customer
                  AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
                  AND (w.inventory_item_id = v_item.id OR w.item_key = v_item.same_item_key)) THEN
      RETURN 'exists';
    END IF;
    PERFORM storefront_wish_put(v_site.tenant_id, v_site.id, v_customer, v_item.id, NULL);
    RETURN 'wish';
  END IF;

  UPDATE storefront_wish_leads
     SET last_hearted_at = now(),
         name = COALESCE(NULLIF(left(btrim(p_name), 120), ''), name),
         language = COALESCE(CASE WHEN p_language IN ('en', 'es') THEN p_language END, language)
   WHERE tenant_id = v_site.tenant_id AND status = 'open'
     AND COALESCE(email, '') = COALESCE(v_email, '') AND COALESCE(phone, '') = COALESCE(v_phone, '')
     AND sku = v_item.sku
  RETURNING id INTO v_lead;
  IF v_lead IS NOT NULL THEN RETURN 'exists'; END IF;
  INSERT INTO storefront_wish_leads (tenant_id, site_id, email, phone, name, language, inventory_item_id, sku,
                                     description, price_when_added)
  VALUES (v_site.tenant_id, v_site.id, v_email, v_phone, NULLIF(left(btrim(p_name), 120), ''),
          CASE WHEN p_language IN ('en', 'es') THEN p_language END, v_item.id, v_item.sku,
          left(COALESCE(NULLIF(btrim(v_item.description), ''), v_item.sku), 300), v_item.list_price);
  RETURN 'lead';
END $$;

-- 'removed' | 'none' | 'off' | 'invalid' | 'site_gone'. Only what the website
-- itself made: a wish staff added is never removed from the website.
CREATE OR REPLACE FUNCTION public.storefront_wish_remove(p_site_id UUID, p_sku TEXT, p_email TEXT, p_phone TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_site storefront_sites%ROWTYPE;
  v_email TEXT := storefront_wish_norm_email(p_email);
  v_phone TEXT := storefront_wish_norm_phone(p_phone);
  v_customer UUID;
  v_n INT := 0;
  v_m INT := 0;
BEGIN
  SELECT * INTO v_site FROM storefront_sites WHERE id = p_site_id AND deleted_at IS NULL AND approval = 'approved';
  IF NOT FOUND THEN RETURN 'site_gone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = v_site.tenant_id AND t.has_clienteling) THEN RETURN 'off'; END IF;
  IF v_email IS NULL AND v_phone IS NULL THEN RETURN 'invalid'; END IF;

  v_customer := storefront_wish_match(v_site.tenant_id, v_email, v_phone);
  IF v_customer IS NOT NULL THEN
    PERFORM set_config('app.storefront_wish', 'on', true);
    UPDATE customer_wishlist_items w
       SET removed_via_site = TRUE
     WHERE w.tenant_id = v_site.tenant_id AND w.customer_id = v_customer
       AND w.source = 'website' AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
       AND w.inventory_item_id IN (SELECT i.id FROM inventory_items i
                                    WHERE i.tenant_id = v_site.tenant_id AND i.sku = p_sku);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    PERFORM set_config('app.storefront_wish', 'off', true);
  END IF;
  UPDATE storefront_wish_leads
     SET status = 'withdrawn', closed_at = now()
   WHERE tenant_id = v_site.tenant_id AND status = 'open' AND sku = p_sku
     AND COALESCE(email, '') = COALESCE(v_email, '') AND COALESCE(phone, '') = COALESCE(v_phone, '');
  GET DIAGNOSTICS v_m = ROW_COUNT;
  RETURN CASE WHEN v_n + v_m > 0 THEN 'removed' ELSE 'none' END;
END $$;

-- 5. Staff: link a waiting wish to a customer, or dismiss it ---------------------
-- 'ok' | 'not_found' | 'closed' | 'bad_customer'.
CREATE OR REPLACE FUNCTION public.storefront_wish_lead_link(p_tenant_id UUID, p_lead_id UUID, p_customer_id UUID,
                                                           p_actor UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_lead storefront_wish_leads%ROWTYPE; v_wish UUID;
BEGIN
  SELECT * INTO v_lead FROM storefront_wish_leads WHERE id = p_lead_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_lead.status <> 'open' THEN RETURN 'closed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM customers c WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id
                    AND c.deleted_at IS NULL AND c.merged_into_id IS NULL) THEN
    RETURN 'bad_customer';
  END IF;
  v_wish := storefront_wish_put(p_tenant_id, v_lead.site_id, p_customer_id, v_lead.inventory_item_id, v_lead.description);
  UPDATE storefront_wish_leads
     SET status = 'linked', customer_id = p_customer_id, wish_id = v_wish, closed_by = p_actor, closed_at = now()
   WHERE id = p_lead_id;
  RETURN 'ok';
END $$;

CREATE OR REPLACE FUNCTION public.storefront_wish_lead_dismiss(p_tenant_id UUID, p_lead_id UUID, p_actor UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_status TEXT;
BEGIN
  IF p_actor IS NULL THEN RETURN 'not_found'; END IF;
  SELECT status INTO v_status FROM storefront_wish_leads WHERE id = p_lead_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_status <> 'open' THEN RETURN 'closed'; END IF;
  UPDATE storefront_wish_leads SET status = 'dismissed', closed_by = p_actor, closed_at = now() WHERE id = p_lead_id;
  RETURN 'ok';
END $$;

-- 6. A customer added or edited later picks up their waiting wishes -------------------
-- Only when that customer is now the ONE match. Never blocks the customer write.
CREATE OR REPLACE FUNCTION public.storefront_wish_leads_claim()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r RECORD; v_email TEXT; v_phone TEXT; v_alt TEXT;
BEGIN
  BEGIN
    IF NEW.deleted_at IS NOT NULL OR NEW.merged_into_id IS NOT NULL THEN RETURN NULL; END IF;
    v_email := storefront_wish_norm_email(NEW.email);
    v_phone := storefront_wish_norm_phone(NEW.phone);
    v_alt   := storefront_wish_norm_phone(NEW.phone_alt);
    IF v_email IS NULL AND v_phone IS NULL AND v_alt IS NULL THEN RETURN NULL; END IF;
    FOR r IN
      SELECT l.id, l.email, l.phone FROM storefront_wish_leads l
       WHERE l.tenant_id = NEW.tenant_id AND l.status = 'open'
         AND ((v_email IS NOT NULL AND l.email = v_email)
           OR (l.phone IS NOT NULL AND l.phone IN (v_phone, v_alt)))
    LOOP
      IF storefront_wish_match(NEW.tenant_id, r.email, r.phone) = NEW.id THEN
        PERFORM storefront_wish_lead_link(NEW.tenant_id, r.id, NEW.id, NULL);
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'storefront_wish_leads_claim: %', SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_storefront_wish_leads_claim ON public.customers;
CREATE TRIGGER trg_storefront_wish_leads_claim
AFTER INSERT OR UPDATE OF email, phone, phone_alt, deleted_at ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.storefront_wish_leads_claim();

REVOKE ALL ON FUNCTION public.storefront_wish_norm_email(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_norm_phone(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_match(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_put(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_add(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_remove(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_lead_link(UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_lead_dismiss(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_leads_claim() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_wish_add(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_wish_remove(UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_wish_lead_link(UUID, UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_wish_lead_dismiss(UUID, UUID, UUID) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
