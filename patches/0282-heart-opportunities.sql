-- 0282 — A heart opens a New opportunity in the Pipeline (Eddy, 2026-12-16:
-- "add hearts to the pipeline as new opportunities").
--
-- 1. customer_opportunities.wish_id: the website / online-store wish that
--    opened it. Set at creation, never changed (guard below); ONE
--    opportunity per wish (unique index).
-- 2. AFTER INSERT on customer_wishlist_items: a wish with source 'website' or
--    'store' (patches/0277 / 0279 — matched by itself, or put on the customer
--    from Website wishes) opens an opportunity: stage 'new', title = the
--    piece, kind 'other', source 'website', value = the price when saved,
--    owner = the customer's salesperson when they may hold customers here,
--    else nobody; created_by NULL (the program). Skipped when the store's
--    Sales CRM is off, the customer is deleted / merged, or the customer
--    already has an OPEN opportunity from a heart on the same piece.
--    Any error is a WARNING: a heart is never refused because of this.
-- 3. Back-fill: every open website / store wish gets its opportunity now.
--
-- Rollback: DROP TRIGGER trg_wish_heart_opportunity ON customer_wishlist_items;
-- DROP TRIGGER trg_customer_opportunities_wish_guard ON customer_opportunities;
-- DROP FUNCTION wish_heart_opportunity(), customer_opportunities_wish_guard(),
-- wish_heart_open_opportunity(UUID); ALTER TABLE customer_opportunities DROP
-- COLUMN wish_id.

ALTER TABLE public.customer_opportunities
  ADD COLUMN IF NOT EXISTS wish_id UUID REFERENCES public.customer_wishlist_items(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_opportunities_wish
  ON public.customer_opportunities (wish_id) WHERE wish_id IS NOT NULL;
COMMENT ON COLUMN public.customer_opportunities.wish_id IS
  'The website / online-store wish (a heart) that opened this opportunity (patches/0282). Set at creation, never changed.';

-- wish_id: this store's wish of this customer, set once.
CREATE OR REPLACE FUNCTION public.customer_opportunities_wish_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.wish_id IS DISTINCT FROM OLD.wish_id THEN
      RAISE EXCEPTION 'customer_opportunity_frozen_field' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.wish_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM customer_wishlist_items w
     WHERE w.id = NEW.wish_id AND w.tenant_id = NEW.tenant_id AND w.customer_id = NEW.customer_id
  ) THEN
    RAISE EXCEPTION 'customer_opportunity_wrong_link' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_opportunities_wish_guard ON public.customer_opportunities;
CREATE TRIGGER trg_customer_opportunities_wish_guard
BEFORE INSERT OR UPDATE OF wish_id ON public.customer_opportunities
FOR EACH ROW EXECUTE FUNCTION public.customer_opportunities_wish_guard();
REVOKE ALL ON FUNCTION public.customer_opportunities_wish_guard() FROM PUBLIC, anon, authenticated;

-- The ONE writer of a heart's opportunity (the trigger and the back-fill).
-- Returns the new opportunity's id, or NULL when it was skipped.
CREATE OR REPLACE FUNCTION public.wish_heart_open_opportunity(p_wish UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  w customer_wishlist_items%ROWTYPE;
  v_owner UUID;
  v_id UUID;
BEGIN
  SELECT * INTO w FROM customer_wishlist_items WHERE id = p_wish;
  IF NOT FOUND OR w.source NOT IN ('website', 'store')
     OR w.removed_at IS NOT NULL OR w.fulfilled_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = w.tenant_id AND t.has_clienteling) THEN
    RETURN NULL;
  END IF;
  SELECT c.salesperson_id INTO v_owner
    FROM customers c
   WHERE c.id = w.customer_id AND c.tenant_id = w.tenant_id
     AND c.deleted_at IS NULL AND c.merged_into_id IS NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_owner IS NOT NULL AND NOT clienteling_is_staff(w.tenant_id, v_owner) THEN
    v_owner := NULL;
  END IF;
  -- Already one for this wish, or an OPEN one from a heart on the same piece.
  IF EXISTS (
    SELECT 1 FROM customer_opportunities o
      JOIN customer_wishlist_items ow ON ow.id = o.wish_id
     WHERE o.tenant_id = w.tenant_id AND o.customer_id = w.customer_id
       AND (o.wish_id = w.id
            OR (o.closed_at IS NULL AND (
                  (w.inventory_item_id IS NOT NULL AND ow.inventory_item_id = w.inventory_item_id)
               OR (w.item_key IS NOT NULL AND ow.item_key = w.item_key))))
  ) THEN
    RETURN NULL;
  END IF;
  INSERT INTO customer_opportunities
    (tenant_id, customer_id, title, kind, stage, estimated_value, owner_id, source, wish_id, created_by, updated_by)
  VALUES
    (w.tenant_id, w.customer_id, left(btrim(w.description), 120), 'other', 'new',
     CASE WHEN w.price_when_added >= 0 AND w.price_when_added < 100000000 THEN w.price_when_added END,
     v_owner, 'website', w.id, NULL, NULL)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.wish_heart_open_opportunity(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.wish_heart_opportunity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM wish_heart_open_opportunity(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'wish_heart_opportunity % : %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_wish_heart_opportunity ON public.customer_wishlist_items;
CREATE TRIGGER trg_wish_heart_opportunity
AFTER INSERT ON public.customer_wishlist_items
FOR EACH ROW WHEN (NEW.source IN ('website', 'store'))
EXECUTE FUNCTION public.wish_heart_opportunity();
REVOKE ALL ON FUNCTION public.wish_heart_opportunity() FROM PUBLIC, anon, authenticated;

-- Back-fill: open website / store wishes, oldest first.
SELECT wish_heart_open_opportunity(w.id)
  FROM customer_wishlist_items w
 WHERE w.source IN ('website', 'store') AND w.removed_at IS NULL AND w.fulfilled_at IS NULL
 ORDER BY w.created_at;
