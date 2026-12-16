-- patches/0279 — Hearts on Sol's own online store (/s/<slug>), like 0277's
-- website hearts (Eddy, 2026-12-16: "no wishlist here" on /s/eddys/catalog/…).
--   * wishes get a third source, 'store' (no site, no staff member);
--   * waiting wishes may come from the store (site_id NULL);
--   * the store page is public: each visitor (a SHA-256 of the address, never
--     the address) may send at most 20 hearts an hour (storefront_wish_hits);
--   * one core function for both doors: storefront_wish_add_core.

BEGIN;

ALTER TABLE public.customer_wishlist_items DROP CONSTRAINT IF EXISTS customer_wishlist_items_source;
-- Also WISH_SOURCES in src/lib/clienteling/wishlist.ts.
ALTER TABLE public.customer_wishlist_items ADD CONSTRAINT customer_wishlist_items_source CHECK (
     (source = 'staff'   AND added_by IS NOT NULL AND storefront_site_id IS NULL AND NOT removed_via_site)
  OR (source = 'website' AND added_by IS NULL AND storefront_site_id IS NOT NULL AND kind IN ('inventory', 'note'))
  OR (source = 'store'   AND added_by IS NULL AND storefront_site_id IS NULL AND kind IN ('inventory', 'note'))
);

ALTER TABLE public.storefront_wish_leads ALTER COLUMN site_id DROP NOT NULL;
COMMENT ON COLUMN public.storefront_wish_leads.site_id IS 'The website it came from; NULL = Sol''s own online store (patches/0279).';

-- The store page's limit (a public page: anyone may post). SHA-256 only.
CREATE TABLE IF NOT EXISTS public.storefront_wish_hits (
  id         BIGSERIAL PRIMARY KEY,
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id),
  ip_hash    TEXT NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_storefront_wish_hits_ip ON public.storefront_wish_hits (ip_hash, created_at);
ALTER TABLE public.storefront_wish_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_wish_hits FROM anon, authenticated;

-- The guard (0277's) learns the store source.
CREATE OR REPLACE FUNCTION public.customer_wishlist_items_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- patches/0279: + Sol's online store hearts (source 'store').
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
    IF NEW.source IN ('website', 'store') AND current_setting('app.storefront_wish', true) IS DISTINCT FROM 'on' THEN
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
  IF NEW.removed_via_site AND (NEW.source NOT IN ('website', 'store') OR NEW.removed_by IS NOT NULL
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

-- An open wish of that customer for that piece (or item), else a new one.
DROP FUNCTION IF EXISTS public.storefront_wish_put(UUID, UUID, UUID, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.storefront_wish_put(p_tenant_id UUID, p_site_id UUID, p_customer_id UUID,
                                                     p_item_id UUID, p_description TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_key TEXT; v_id UUID; v_source TEXT := CASE WHEN p_site_id IS NULL THEN 'store' ELSE 'website' END;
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
    VALUES (p_tenant_id, p_customer_id, 'inventory', p_item_id, v_source, p_site_id)
    RETURNING id INTO v_id;
  ELSE
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, description, source, storefront_site_id)
    VALUES (p_tenant_id, p_customer_id, 'note', left(p_description, 300), v_source, p_site_id)
    RETURNING id INTO v_id;
  END IF;
  PERFORM set_config('app.storefront_wish', 'off', true);
  RETURN v_id;
END $$;

-- What both doors do once the shop, the piece and the shopper are checked:
-- the ONE customer gets it, else a waiting wish. 'wish' | 'lead' | 'exists' | 'invalid'.
CREATE OR REPLACE FUNCTION public.storefront_wish_add_core(p_tenant_id UUID, p_site_id UUID, p_item_id UUID,
  p_email TEXT, p_phone TEXT, p_name TEXT, p_language TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_item inventory_items%ROWTYPE;
  v_email TEXT := storefront_wish_norm_email(p_email);
  v_phone TEXT := storefront_wish_norm_phone(p_phone);
  v_customer UUID;
  v_lead UUID;
BEGIN
  IF v_email IS NULL AND v_phone IS NULL THEN RETURN 'invalid'; END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 254 OR v_email NOT LIKE '%_@_%') THEN RETURN 'invalid'; END IF;
  SELECT * INTO v_item FROM inventory_items WHERE id = p_item_id AND tenant_id = p_tenant_id;
  v_customer := storefront_wish_match(p_tenant_id, v_email, v_phone);
  IF v_customer IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM customer_wishlist_items w
                WHERE w.tenant_id = p_tenant_id AND w.customer_id = v_customer
                  AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
                  AND (w.inventory_item_id = v_item.id OR w.item_key = v_item.same_item_key)) THEN
      RETURN 'exists';
    END IF;
    PERFORM storefront_wish_put(p_tenant_id, p_site_id, v_customer, v_item.id, NULL);
    RETURN 'wish';
  END IF;
  UPDATE storefront_wish_leads
     SET last_hearted_at = now(),
         name = COALESCE(NULLIF(left(btrim(p_name), 120), ''), name),
         language = COALESCE(CASE WHEN p_language IN ('en', 'es') THEN p_language END, language)
   WHERE tenant_id = p_tenant_id AND status = 'open'
     AND COALESCE(email, '') = COALESCE(v_email, '') AND COALESCE(phone, '') = COALESCE(v_phone, '')
     AND sku = v_item.sku
  RETURNING id INTO v_lead;
  IF v_lead IS NOT NULL THEN RETURN 'exists'; END IF;
  INSERT INTO storefront_wish_leads (tenant_id, site_id, email, phone, name, language, inventory_item_id, sku,
                                     description, price_when_added)
  VALUES (p_tenant_id, p_site_id, v_email, v_phone, NULLIF(left(btrim(p_name), 120), ''),
          CASE WHEN p_language IN ('en', 'es') THEN p_language END, v_item.id, v_item.sku,
          left(COALESCE(NULLIF(btrim(v_item.description), ''), v_item.sku), 300), v_item.list_price);
  RETURN 'lead';
END $$;

-- The website door (0277), now through the core.
CREATE OR REPLACE FUNCTION public.storefront_wish_add(p_site_id UUID, p_sku TEXT, p_email TEXT, p_phone TEXT,
                                                     p_name TEXT, p_language TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_site storefront_sites%ROWTYPE; v_item_id UUID;
BEGIN
  SELECT * INTO v_site FROM storefront_sites WHERE id = p_site_id AND deleted_at IS NULL AND approval = 'approved';
  IF NOT FOUND THEN RETURN 'site_gone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = v_site.tenant_id AND t.has_clienteling) THEN RETURN 'off'; END IF;
  IF storefront_wish_norm_email(p_email) IS NULL AND storefront_wish_norm_phone(p_phone) IS NULL THEN RETURN 'invalid'; END IF;
  SELECT i.id INTO v_item_id
    FROM public_catalog_items v
    JOIN inventory_items i ON i.tenant_id = v.tenant_id AND i.sku = v.sku AND i.deleted_at IS NULL
   WHERE v.tenant_id = v_site.tenant_id AND v.sku = p_sku
     AND storefront_site_has_piece(v_site.pieces, i.id)
   LIMIT 1;
  IF v_item_id IS NULL THEN RETURN 'not_found'; END IF;
  RETURN storefront_wish_add_core(v_site.tenant_id, v_site.id, v_item_id, p_email, p_phone, p_name, p_language);
END $$;

-- Sol's own online store door: the shop by its public slug (catalog published,
-- retail, active), the Sales CRM on, a piece of its public catalog, and the
-- visitor's hourly limit. 'wish' | 'lead' | 'exists' | 'off' | 'not_found' |
-- 'invalid' | 'rate_limited'.
CREATE OR REPLACE FUNCTION public.public_store_wish_add(p_slug TEXT, p_sku TEXT, p_email TEXT, p_phone TEXT,
  p_name TEXT, p_language TEXT, p_ip_hash TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_tenant UUID; v_clienteling BOOLEAN; v_item_id UUID;
BEGIN
  SELECT t.id, t.has_clienteling INTO v_tenant, v_clienteling FROM tenants t
   WHERE t.public_slug = p_slug AND t.is_active AND t.deleted_at IS NULL AND t.has_retail AND t.public_catalog_enabled;
  IF v_tenant IS NULL THEN RETURN 'not_found'; END IF;
  IF NOT v_clienteling THEN RETURN 'off'; END IF;
  IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$' THEN RETURN 'invalid'; END IF;
  IF (SELECT count(*) FROM storefront_wish_hits h WHERE h.ip_hash = p_ip_hash AND h.created_at > now() - interval '1 hour') >= 20 THEN
    RETURN 'rate_limited';
  END IF;
  DELETE FROM storefront_wish_hits WHERE ip_hash = p_ip_hash AND created_at < now() - interval '1 day';
  INSERT INTO storefront_wish_hits (tenant_id, ip_hash) VALUES (v_tenant, p_ip_hash);
  IF storefront_wish_norm_email(p_email) IS NULL AND storefront_wish_norm_phone(p_phone) IS NULL THEN RETURN 'invalid'; END IF;
  SELECT i.id INTO v_item_id
    FROM public_catalog_items v
    JOIN inventory_items i ON i.tenant_id = v.tenant_id AND i.sku = v.sku AND i.deleted_at IS NULL
   WHERE v.tenant_id = v_tenant AND v.sku = p_sku
   LIMIT 1;
  IF v_item_id IS NULL THEN RETURN 'not_found'; END IF;
  RETURN storefront_wish_add_core(v_tenant, NULL, v_item_id, p_email, p_phone, p_name, p_language);
END $$;

-- Un-heart on the store: only what the STORE sent ('removed' | 'none' | 'off' | 'not_found' | 'invalid').
CREATE OR REPLACE FUNCTION public.public_store_wish_remove(p_slug TEXT, p_sku TEXT, p_email TEXT, p_phone TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant UUID; v_clienteling BOOLEAN;
  v_email TEXT := storefront_wish_norm_email(p_email);
  v_phone TEXT := storefront_wish_norm_phone(p_phone);
  v_customer UUID; v_n INT := 0; v_m INT := 0;
BEGIN
  SELECT t.id, t.has_clienteling INTO v_tenant, v_clienteling FROM tenants t
   WHERE t.public_slug = p_slug AND t.is_active AND t.deleted_at IS NULL;
  IF v_tenant IS NULL THEN RETURN 'not_found'; END IF;
  IF NOT v_clienteling THEN RETURN 'off'; END IF;
  IF v_email IS NULL AND v_phone IS NULL THEN RETURN 'invalid'; END IF;
  v_customer := storefront_wish_match(v_tenant, v_email, v_phone);
  IF v_customer IS NOT NULL THEN
    PERFORM set_config('app.storefront_wish', 'on', true);
    UPDATE customer_wishlist_items w SET removed_via_site = TRUE
     WHERE w.tenant_id = v_tenant AND w.customer_id = v_customer
       AND w.source = 'store' AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
       AND w.inventory_item_id IN (SELECT i.id FROM inventory_items i WHERE i.tenant_id = v_tenant AND i.sku = p_sku);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    PERFORM set_config('app.storefront_wish', 'off', true);
  END IF;
  UPDATE storefront_wish_leads SET status = 'withdrawn', closed_at = now()
   WHERE tenant_id = v_tenant AND status = 'open' AND site_id IS NULL AND sku = p_sku
     AND COALESCE(email, '') = COALESCE(v_email, '') AND COALESCE(phone, '') = COALESCE(v_phone, '');
  GET DIAGNOSTICS v_m = ROW_COUNT;
  RETURN CASE WHEN v_n + v_m > 0 THEN 'removed' ELSE 'none' END;
END $$;

REVOKE ALL ON FUNCTION public.storefront_wish_put(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_add_core(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_wish_add(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.public_store_wish_add(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.public_store_wish_remove(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_wish_add(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_store_wish_add(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_store_wish_remove(TEXT, TEXT, TEXT, TEXT) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
