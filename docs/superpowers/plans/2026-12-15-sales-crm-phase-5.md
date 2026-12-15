# Sales CRM — Phase 5 (the wish list) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A salesperson keeps a **wish list** for a customer on the customer's Sales CRM page — a piece picked from the store's stock, an item picked from the supplier catalog, or something typed — and each wish shows what the store has in stock for it right now and the price then vs. now; a wish is removed once or marked **Got it** (optionally tied to one of the customer's sales), and every one of those shows on the customer's timeline.

**Architecture:** One table, `customer_wishlist_items`, never edited and never deleted: the DATABASE fills what a wish is matched with (`item_key` = the `same_item_key` of what was wished, `price_when_added`, `stock_when_added` = the pieces of that item in stock that day) in its guard trigger, so no app code can forge or forget them; the app only ever closes a wish (removed or got it) with a conditional update on "still open". "The same item" stays ONE definition: the expression behind `inventory_items.same_item_key` becomes a function, `inventory_same_item_key()`, that the generated column and the wish trigger both call. The pure `wishMatch()` (tested) says what is in stock now, what came in since the wish and what is priced lower — the wish card uses it today, the automatic follow-up job of phase 6 will call it tomorrow.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres 17 (raw SQL in `patches/`), zod v4, vitest, the EN + ES dictionary, Phosphor icons.

**Spec:** `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md` — phase 5 of six ("The wish list"; data model paragraph `customer_wishlist_items`; the customer's Sales CRM screen, "Wish list"; the timeline table's `customer_wishlist_items` row; Testing, `wishMatch`). Phases 1–4 are built: read CLAUDE.md **rule 68** before anything else, and `src/lib/clienteling/followup-writes.ts`, `opportunities-server.ts`, `src/app/(staff)/clienteling/opportunity-actions.ts` and `src/components/clienteling/OpportunityCard.tsx` — phase 5 is written in their image.

**The customer's Sales CRM is a PAGE, not a tab** (Eddy, 2026-12-15, moved before this phase is built): `/customers/<id>/sales-crm`, rendered by `src/app/(staff)/customers/[id]/sales-crm/page.tsx` with the same `CustomerCrmTab` → `CustomerCrmPanel` content that the tab had. Every link this plan writes goes there (query parameters such as `?do=message&followup=…` keep working there). If, when you start, the move has NOT landed (`src/app/(staff)/customers/[id]/sales-crm/page.tsx` does not exist, and links still say `?tab=crm`), stop and ask: this plan is written against the page.

---

## Before you start — things this codebase does that you will not guess

- **Never touch an RLS policy** (rule 1). The new table gets `ENABLE ROW LEVEL SECURITY` and NO policy; it is read and written with `createAdminClient()` (service role) ONLY after `clientelingScope()` (`src/lib/clienteling/followup-writes.ts`: permission `clienteling.use` + the store's switch) or after the page checked `ctx.can('clienteling.use')` + `clientelingOn()`.
- **Functions are locked** with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (rule 53) — with ONE deliberate exception in this phase: `inventory_same_item_key()` is the expression of a generated column that every inventory writer (a clerk's own sign-in included) computes on insert; it is pure text work and reveals nothing. Leave its default EXECUTE grant alone and say why in its comment.
- **Local dev writes to the LIVE shop, and the Sales CRM is ON at Eddy's Jewelers** (9ada0b10). Do not press a button in a browser that writes. Database behaviour is proved with a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back.
- **This migration rewrites `inventory_items`** (≈6,700 rows today; `ALTER COLUMN … SET EXPRESSION` takes a short exclusive lock and rebuilds its indexes). The dry run does it too. Run the dry run and the apply when the store is quiet (before opening or after closing), and say in your report when you did.
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`. Dry-run files live in the scratch folder `C:\Users\rodri\AppData\Local\Temp\claude\s\956671820174\scratchpad`, never in `patches/`.
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6). The Spanish in this plan is a draft: where the app already has a word for the thing (grep `es.ts`), the app's word wins.
- **Money is `numeric(18,4)`** (rule 11). Comparisons and sums on screen are done in whole cents (`cents()` in `src/lib/clienteling/opportunities.ts`), never as floats.
- **Dates on screen are the SHOP's** (`useShopTimeZone()` + `shortDate` from `@/lib/format/money`).
- **A list that can pass 1,000 rows is paged** with `allRows` (`src/lib/reports/all-rows.ts`, rule 22). The supplier catalog (200,000+ rows) is NEVER read whole: only through `supplier_catalog_search` with a limit (rule 60).
- **A failed read is never "nothing"** (rule 53): a loader throws or answers failed; a screen says it could not load.
- **Commit by path** (never `git add -A`: `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` and `PLAN-2026-12-15-rfid-and-sales-channels.md` are another session's files). End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push until the last task says so.
- If `patches/0248-*.sql` already exists, use the next free number everywhere this plan says 0248.

## Decisions made while planning (not in the spec, or changing it)

- **"The same item" becomes a function, still ONE definition (rule 62).** A catalog wish must carry the key a piece of that style gets in stock, which means computing `same_item_key` outside the generated column. Rather than copy its expression, the patch creates `inventory_same_item_key(brand, model, description)` with the column's exact expression, PROVES in the same transaction that it gives every existing row its current key (it refuses to go on otherwise), then points the column at it (`ALTER COLUMN same_item_key SET EXPRESSION`, Postgres 17.6 — verified). No key changes; `inventory_list_groups` and its index are unaffected (no view depends on the column — verified). Rule 62 in CLAUDE.md is updated to name the function.
- **The database fills a wish, the app never does.** On insert the guard trigger writes `item_key`, `stock_when_added` and (for a piece from stock) `price_when_added` and `description` from the piece itself; what the browser sends for those is overwritten. For a typed wish `item_key` and `price_when_added` are forced to NULL.
- **A catalog wish's price is the customer price** (`customerPrice(cost, markup)`, `src/lib/supplier-catalog/pricing.ts` — the ONE pricing function, rule 60), worked out on the SERVER from the catalog row when the wish is saved, never sent by the browser. It is the price the customer was told; rule 60's "never stored" is about prices that must follow the cost, and a snapshot of what was quoted is the point of `price_when_added`. Its "now" is worked out again on read the same way.
- **A catalog wish's key is the key a piece added from that catalog item gets**: brand = the supplier's name (`Quality Gold` for a Quality Gold connection, else the vendor's name — the same rule as `addCatalogItemToInventoryAction`, `src/app/(staff)/inventory/supplier-catalog/actions.ts`), model = the style number. Verified live: `m:quality gold|y4479cam` already matches the one piece Eddy's Jewelers added that way. **Known limit, reported to Eddy:** a piece received through Receiving → **Add by item number** carries the style number only in its description (patches/0141 writes no brand / model), so its key is its description and a catalog wish does NOT see it. Fixing that belongs to Receiving (write brand + model on catalog groups); it is not built here.
- **A typed wish is never matched to stock** (`item_key` NULL): it says so on its row. Phase 6's job will skip it.
- **"In stock now"** = `status = 'available'`, not held for an online order or a live sale (`reserved_order_id` NULL), not deleted. **`stock_when_added`** keeps the available pieces of that day INCLUDING ones held for an order, so a hold that is released later is never mistaken for a piece that "came in". A piece that was sold and comes back (a return) is "came in" — it was not on the shelf that day.
- **Searching stock from the wish card uses the Inventory list's search, not New sale's.** New sale's `AddInventoryItemDialog` filters, in the browser, the 500 newest AVAILABLE pieces the New sale page preloads; loading that on every customer's Sales CRM page is wasteful, and it cannot find the piece a customer most often wishes for — one that already sold. The wish card sends the typed words to a server action that applies the Inventory list's own filters (`inventorySearchFilters`, `src/lib/inventory/search.ts` — "14k 2.4g ring" works the same everywhere) with the PERSON's own sign-in (RLS as on Inventory), any status but deleted, newest first, 20 results, each with its status. Nothing is listed until something is typed.
- **Searching the supplier catalog from here needs `inventory.supplier_catalog` too** (managers by default) on top of `clienteling.use`, and the store must have an active connection. The catalog is licensed to the store and its page is gated by that key (rule 60); the wish card does not widen who can browse it. Its results show the customer price only — never the dealer cost. A person without the key adds the wish by typing it (the style number in the words). A catalog wish already saved shows to everyone with `clienteling.use` (its words, the price quoted, the price now) — that is what the customer was told.
- **Who may do what — no new permission.** `clienteling.use`: see the wish list, add from stock or typed, remove a wish, mark it **Got it**. `clienteling.use` + `inventory.supplier_catalog`: add from the supplier catalog. `clienteling.manage`: nothing more — a wish belongs to the customer, not to a salesperson (assumption A1: everyone serves every customer), and every removal / got-it says who and when on the timeline.
- **Closing a wish needs no "what the page showed"** beyond "still open": a wish has no owner and only two ways to end. The write is a conditional update on `removed_at IS NULL AND fulfilled_at IS NULL`; one that lands on no row answers `wish_closed`, never ok.
- **Got it links to a SALE, optionally** — the spec's `fulfilled_sale_id`. A piece bought on layaway is linked through the layaway's sale (a layaway is a sale with `sale_kind = 'layaway'`), so the picker lists the customer's latest 10 sales that are not voided: completed ones and open layaways. The guard refuses a sale that is not this store's AND this customer's, or is voided or deleted (`customer_wish_wrong_sale` → `bad_link`), as phase 4's won link. Ringing a sale never closes a wish by itself (no trigger on `sales`).
- **A merge moves wishes** to the kept customer (the merge trigger, like everything else of the Sales CRM). **Deleting a customer leaves their wishes as they are** — unlike opportunities (which sit on the Pipeline, a list across customers, and so are closed as lost), a wish sits on no list but the customer's own page; a restored customer gets their wish list back whole. Phase 6's job must skip a deleted customer (the spec's engine rule already says so).
- **The pieces a wish points at may be hard-deleted** (rule 44: the two buy rollbacks delete their own held pieces). The links are `ON DELETE SET NULL` and the guard allows exactly that change — the wish keeps its words, key and price.
- **My day and the Pipeline get nothing in this phase.** The spec puts the wish list on the customer's page and the timeline only; "a wish came in / price dropped" reaches people as automatic follow-ups in phase 6.
- **The assistant gets no lookup** for wishes: the table has no policy and rule 67 runs lookups with the person's own sign-in. The guide answers "how do I…".
- **Not copied by `tenant_copy_setup`** (customer data, not setup). Exported by Settings → Data with no change (it has `tenant_id`; nothing secret in it).

## File map

| File | New? | Responsibility |
|---|---|---|
| `patches/0248-clienteling-phase-5.sql` | new | `inventory_same_item_key()` + the column pointed at it; `customer_wishlist_items` + guard; the merge trigger moves wishes |
| `src/lib/clienteling/wishlist.ts` (+ test) | new | Pure: the kinds, `cleanWish`, `wishState`, `isSellableNow`, `wishMatch`, `priceChange`, the search hit types |
| `src/lib/clienteling/wishlist-server.ts` | new | Server reads: a customer's wish list with what is in stock now; the sales a wish can be tied to |
| `src/app/(staff)/clienteling/wishlist-actions.ts` | new | search stock, search the catalog, add, remove, got it, load the sales |
| `src/components/clienteling/WishAddForm.tsx`, `WishRow.tsx`, `CustomerWishlistCard.tsx` | new | The add form (three ways), one wish with its buttons, the card |
| `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx` | edit | Load and mount the card on the Sales CRM page |
| `src/lib/clienteling/timeline.ts`, `timeline-server.ts`, `src/components/clienteling/CustomerTimelineCard.tsx` | edit | The `wishlist` source |
| `src/app/(staff)/inventory/supplier-catalog/actions.ts` | edit | One comment: the supplier-name rule is also in 0248 |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/sales-crm.md`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt` | edit | Housekeeping |

---

### Task 1: The migration

**Files:**
- Create: `patches/0248-clienteling-phase-5.sql`
- Regenerate: `src/types/database.ts` (`npm run db:types`)

- [ ] **Step 1: Write the `OPERATION IN FLIGHT` block in `Progress.txt`** (the line `OPERATION IN FLIGHT: none` near the top becomes the block; format in the file's history and in `C:\Users\rodri\.claude\skills\progress\SKILL.md`): Started = today, What = "Building Sales CRM phase 5 from docs/superpowers/plans/2026-12-15-sales-crm-phase-5.md; task 1 applies patches/0248 to the LIVE database after its dry run (it rewrites inventory_items: same_item_key → inventory_same_item_key())", On done = "check git log for the tasks committed and whether customer_wishlist_items exists; finish; review; push; set this block back to none". Do not commit `Progress.txt` now.

- [ ] **Step 2: Write `patches/0248-clienteling-phase-5.sql`**

```sql
-- 0248 — Sales CRM (clienteling), phase 5: the wish list (Eddy, 2026-12-15;
-- spec docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
--
-- 1. inventory_same_item_key(): "the same item" (rule 62) as a function —
--    the exact expression inventory_items.same_item_key had since 0223. The
--    column is now computed BY it (SET EXPRESSION, Postgres 17), so the wish
--    list can work out the key of a catalog item without a second copy. The
--    patch proves first that every row keeps its key.
-- 2. customer_wishlist_items: what a customer would like. Never edited, never
--    deleted: removed once, or got it (optionally tied to one of the
--    customer's sales). The DATABASE fills item_key, stock_when_added and,
--    for a piece from stock, price_when_added and description. RLS on, NO
--    policy. Its kinds are also WISH_KINDS in src/lib/clienteling/wishlist.ts.
-- 3. A merge moves wishes to the kept customer. Deleting a customer leaves
--    them as they are (a restore brings them back).
--
-- Rollback: re-run 0247's clienteling_follow_merge; DROP TABLE
-- customer_wishlist_items (its trigger goes with it); DROP FUNCTION
-- customer_wishlist_items_guard; ALTER TABLE inventory_items ALTER COLUMN
-- same_item_key SET EXPRESSION AS (<0223's CASE expression, inline>); DROP
-- FUNCTION inventory_same_item_key.
-- ============================================================================

-- 1. "The same item", once --------------------------------------------------------
-- Every inventory writer computes this (a clerk's own sign-in too: it is the
-- column's expression), so it keeps the default EXECUTE grant — pure text
-- work, it reads nothing. Rule 62: change the definition HERE only.
CREATE OR REPLACE FUNCTION public.inventory_same_item_key(p_brand TEXT, p_model TEXT, p_description TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN btrim(COALESCE(p_model, ''), E' \t\r\n') <> ''
      THEN 'm:' || lower(btrim(COALESCE(p_brand, ''), E' \t\r\n')) || '|' || lower(btrim(p_model, E' \t\r\n'))
    ELSE 'd:' || lower(btrim(COALESCE(p_description, ''), E' \t\r\n'))
  END
$$;

-- Not one key may change: refuse the whole patch otherwise.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory_items i
              WHERE public.inventory_same_item_key(i.brand, i.model, i.description) IS DISTINCT FROM i.same_item_key) THEN
    RAISE EXCEPTION 'same_item_key_function_differs';
  END IF;
END $$;

ALTER TABLE public.inventory_items
  ALTER COLUMN same_item_key SET EXPRESSION AS (public.inventory_same_item_key(brand, model, description));

-- 2. The wish list ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_wishlist_items (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
  customer_id              UUID NOT NULL REFERENCES public.customers(id),
  -- Also WISH_KINDS in src/lib/clienteling/wishlist.ts.
  kind                     TEXT NOT NULL CHECK (kind IN ('inventory', 'catalog', 'note')),
  -- SET NULL: a buy rollback hard-deletes its own held pieces (rule 44). The wish keeps its words.
  inventory_item_id        UUID REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  supplier_catalog_item_id UUID REFERENCES public.supplier_catalog_items(id) ON DELETE SET NULL,
  -- inventory_same_item_key() of what was wished; NULL for a typed wish. Written by the guard.
  item_key                 TEXT,
  -- Frozen words, always there: the wish outlives the piece. Written by the guard except for a typed wish.
  description              TEXT NOT NULL DEFAULT '' CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  -- The piece's list price, or the catalog's customer price, the day of the wish.
  price_when_added         NUMERIC(18,4) CHECK (price_when_added IS NULL OR price_when_added >= 0),
  -- The available pieces of item_key that day (held-for-an-order ones included). Written by the guard.
  stock_when_added         UUID[] NOT NULL DEFAULT '{}',
  occasion                 TEXT CHECK (occasion IS NULL OR length(btrim(occasion)) BETWEEN 1 AND 60),
  added_by                 UUID NOT NULL REFERENCES auth.users(id),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at               TIMESTAMPTZ,
  removed_by               UUID REFERENCES auth.users(id),
  fulfilled_at             TIMESTAMPTZ,
  fulfilled_by             UUID REFERENCES auth.users(id),
  fulfilled_sale_id        UUID REFERENCES public.sales(id),
  CONSTRAINT customer_wishlist_items_kind CHECK (
       (kind = 'inventory' AND supplier_catalog_item_id IS NULL)
    OR (kind = 'catalog'   AND inventory_item_id IS NULL)
    OR (kind = 'note'      AND inventory_item_id IS NULL AND supplier_catalog_item_id IS NULL)
  ),
  CONSTRAINT customer_wishlist_items_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL)),
  CONSTRAINT customer_wishlist_items_fulfilled CHECK ((fulfilled_at IS NULL) = (fulfilled_by IS NULL)),
  CONSTRAINT customer_wishlist_items_one_end CHECK (removed_at IS NULL OR fulfilled_at IS NULL),
  CONSTRAINT customer_wishlist_items_sale CHECK (fulfilled_sale_id IS NULL OR fulfilled_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_customer
  ON public.customer_wishlist_items (tenant_id, customer_id, created_at DESC);
-- Phase 6's job: the open wishes of an item.
CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_open_key
  ON public.customer_wishlist_items (tenant_id, item_key)
  WHERE removed_at IS NULL AND fulfilled_at IS NULL AND item_key IS NOT NULL;
ALTER TABLE public.customer_wishlist_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_wishlist_items FROM anon, authenticated;

-- Written once, by the trigger's own lookups. The only changes ever allowed:
-- removed once (removed_by), got it once (fulfilled_by + an optional sale of
-- this customer), a merge moving it to the kept customer, and a link going
-- NULL because its piece / catalog item was hard-deleted. The moments are
-- stamped here.
CREATE OR REPLACE FUNCTION public.customer_wishlist_items_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
    IF NEW.removed_at IS NOT NULL OR NEW.removed_by IS NOT NULL
       OR NEW.fulfilled_at IS NOT NULL OR NEW.fulfilled_by IS NOT NULL OR NEW.fulfilled_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_wish_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id
                      AND c.deleted_at IS NULL AND c.merged_into_id IS NULL) THEN
      RAISE EXCEPTION 'customer_wish_wrong_store' USING ERRCODE = 'P0001';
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
       OR NEW.fulfilled_at IS DISTINCT FROM OLD.fulfilled_at
       OR NEW.fulfilled_by IS DISTINCT FROM OLD.fulfilled_by
       OR NEW.fulfilled_sale_id IS DISTINCT FROM OLD.fulfilled_sale_id THEN
      RAISE EXCEPTION 'customer_wish_closed' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Open until now: at most one ending, stamped here.
  IF NEW.removed_by IS NOT NULL AND NEW.fulfilled_by IS NOT NULL THEN
    RAISE EXCEPTION 'customer_wish_bad_close' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.removed_by IS NOT NULL THEN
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
            AND s.deleted_at IS NULL AND s.voided_at IS NULL) THEN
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
$$;
DROP TRIGGER IF EXISTS trg_customer_wishlist_items_guard ON public.customer_wishlist_items;
CREATE TRIGGER trg_customer_wishlist_items_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_wishlist_items
FOR EACH ROW EXECUTE FUNCTION public.customer_wishlist_items_guard();
REVOKE ALL ON FUNCTION public.customer_wishlist_items_guard() FROM PUBLIC, anon, authenticated;

-- 3. Merge -----------------------------------------------------------------------------
-- 0247's function, plus the wishes.
CREATE OR REPLACE FUNCTION public.clienteling_follow_merge()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kept_sp UUID;
BEGIN
  IF NEW.merged_into_id IS NULL OR OLD.merged_into_id IS NOT DISTINCT FROM NEW.merged_into_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers k
                  WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  UPDATE customer_dates
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_opportunities
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_opportunity_events
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_followups
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_touches
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_wishlist_items
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  INSERT INTO customer_preferences
    (customer_id, tenant_id, ring_size, partner_name, partner_ring_size, metals,
     style_notes, budget_min, budget_max, no_followups, updated_by)
  SELECT NEW.merged_into_id, p.tenant_id, p.ring_size, p.partner_name, p.partner_ring_size, p.metals,
         p.style_notes, p.budget_min, p.budget_max, p.no_followups, p.updated_by
    FROM customer_preferences p
   WHERE p.customer_id = NEW.id AND p.tenant_id = NEW.tenant_id
  ON CONFLICT (customer_id) DO UPDATE SET
    ring_size         = COALESCE(customer_preferences.ring_size, EXCLUDED.ring_size),
    partner_name      = COALESCE(customer_preferences.partner_name, EXCLUDED.partner_name),
    partner_ring_size = COALESCE(customer_preferences.partner_ring_size, EXCLUDED.partner_ring_size),
    metals            = CASE WHEN cardinality(customer_preferences.metals) = 0
                             THEN EXCLUDED.metals ELSE customer_preferences.metals END,
    style_notes       = COALESCE(customer_preferences.style_notes, EXCLUDED.style_notes),
    budget_min        = COALESCE(customer_preferences.budget_min, EXCLUDED.budget_min),
    budget_max        = COALESCE(customer_preferences.budget_max, EXCLUDED.budget_max),
    no_followups      = customer_preferences.no_followups OR EXCLUDED.no_followups,
    updated_at        = now()
  WHERE customer_preferences.tenant_id = EXCLUDED.tenant_id;

  IF NEW.salesperson_id IS NOT NULL AND clienteling_is_staff(NEW.tenant_id, NEW.salesperson_id) THEN
    SELECT c.salesperson_id INTO v_kept_sp
      FROM customers c
     WHERE c.id = NEW.merged_into_id AND c.tenant_id = NEW.tenant_id;
    IF v_kept_sp IS NULL THEN
      INSERT INTO customer_salesperson_events (tenant_id, customer_id, from_user, to_user, how, by_user)
      VALUES (NEW.tenant_id, NEW.merged_into_id, NULL, NEW.salesperson_id, 'merge', NEW.updated_by);
      PERFORM set_config('app.clienteling_assign', 'on', true);
      UPDATE customers
         SET salesperson_id = NEW.salesperson_id, salesperson_assigned_at = now()
       WHERE id = NEW.merged_into_id AND tenant_id = NEW.tenant_id;
      PERFORM set_config('app.clienteling_assign', 'off', true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
```

Before you write it, compare section 3 with the LIVE `clienteling_follow_merge` (`SELECT pg_get_functiondef('public.clienteling_follow_merge'::regproc)` in a read-only scratch file run with `node scripts/apply-migration.mjs <absolute path>`): it must be that function plus the one `customer_wishlist_items` UPDATE. If a review after 0247 changed it, start from the live text and report it.

- [ ] **Step 3: Dry run** — in the scratch folder `C:\Users\rodri\AppData\Local\Temp\claude\s\956671820174\scratchpad`, make `0248-dry.sql` = the FIRST line below, then the patch WITHOUT its last line (`NOTIFY pgrst…`), then the `DO` block. (If a statement of THIS block is refused for a reason that is not what it is testing — for example a guard on `supplier_catalog_items` refuses the hard delete — fix the block, not the patch, and report it.)

First line (before the patch — the keys as they are now):

```sql
CREATE TEMP TABLE p5_keys ON COMMIT DROP AS SELECT id, same_item_key FROM public.inventory_items;
```

The block (after the patch):

```sql
DO $$
DECLARE
  v_t UUID; v_u UUID; v_a UUID; v_b UUID; v_w1 UUID; v_w2 UUID; v_w3 UUID; v_sale UUID;
  v_piece RECORD; v_cat RECORD;
  keys_same BOOLEAN; inv_filled BOOLEAN; cat_key BOOLEAN; note_plain BOOLEAN; note_needs_words BOOLEAN := FALSE;
  bad_item BOOLEAN := FALSE; bad_start BOOLEAN := FALSE; frozen BOOLEAN := FALSE; no_delete BOOLEAN := FALSE;
  removed_stamped BOOLEAN; removed_once BOOLEAN := FALSE; wrong_sale BOOLEAN := FALSE; fulfilled_stamped BOOLEAN;
  closed_frozen BOOLEAN := FALSE; link_set_null BOOLEAN := FALSE; merged BOOLEAN; delete_leaves BOOLEAN; locked BOOLEAN;
BEGIN
  -- The column now computed by the function: not one key moved.
  SELECT count(*) = (SELECT count(*) FROM p5_keys)
     AND NOT EXISTS (SELECT 1 FROM inventory_items i JOIN p5_keys k ON k.id = i.id
                      WHERE i.same_item_key IS DISTINCT FROM k.same_item_key)
    INTO keys_same FROM inventory_items;

  SELECT t.id INTO v_t FROM tenants t
   WHERE t.has_clienteling AND t.is_active
     AND EXISTS (SELECT 1 FROM supplier_catalog_items it JOIN supplier_connections c ON c.id = it.connection_id
                  WHERE it.tenant_id = t.id AND c.is_active AND c.deleted_at IS NULL)
   ORDER BY t.created_at LIMIT 1;
  SELECT ut.user_id INTO v_u FROM user_tenants ut
   WHERE ut.tenant_id = v_t AND ut.role = 'owner' AND ut.is_active LIMIT 1;
  SELECT i.id, i.same_item_key, i.list_price INTO v_piece FROM inventory_items i
   WHERE i.tenant_id = v_t AND i.deleted_at IS NULL AND i.status = 'available'
   ORDER BY i.created_at DESC LIMIT 1;
  SELECT it.id, it.style_number,
         CASE c.supplier WHEN 'quality_gold' THEN 'Quality Gold' ELSE COALESCE(v.name, '') END AS brand
    INTO v_cat
    FROM supplier_catalog_items it
    JOIN supplier_connections c ON c.id = it.connection_id
    LEFT JOIN vendors v ON v.id = c.vendor_id
   WHERE it.tenant_id = v_t AND c.is_active AND c.deleted_at IS NULL LIMIT 1;
  IF v_t IS NULL OR v_u IS NULL OR v_piece.id IS NULL OR v_cat.id IS NULL THEN
    RAISE EXCEPTION 'DRY RUN SETUP: no store with the Sales CRM on and a supplier catalog, or no owner, or no piece in stock';
  END IF;

  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Lose') RETURNING id INTO v_a;
  INSERT INTO customers (tenant_id, first_name, last_name) VALUES (v_t, 'Dry', 'Keep') RETURNING id INTO v_b;

  -- From stock: the database writes the key, the price, the words and that day's stock.
  INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, inventory_item_id, description, price_when_added, added_by)
  VALUES (v_t, v_a, 'inventory', v_piece.id, 'ignored', 1, v_u) RETURNING id INTO v_w1;
  SELECT item_key = v_piece.same_item_key
     AND price_when_added IS NOT DISTINCT FROM v_piece.list_price
     AND description <> 'ignored'
     AND v_piece.id = ANY (stock_when_added)
     AND cardinality(stock_when_added) = (SELECT count(*) FROM inventory_items i
                                           WHERE i.tenant_id = v_t AND i.same_item_key = v_piece.same_item_key
                                             AND i.deleted_at IS NULL AND i.status = 'available')
    INTO inv_filled FROM customer_wishlist_items WHERE id = v_w1;

  -- From the catalog: the key a piece added from it gets; the price the server sent.
  INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, supplier_catalog_item_id, price_when_added, added_by)
  VALUES (v_t, v_a, 'catalog', v_cat.id, 123.45, v_u) RETURNING id INTO v_w2;
  SELECT item_key = 'm:' || lower(btrim(v_cat.brand)) || '|' || lower(btrim(v_cat.style_number))
     AND price_when_added = 123.45 AND description LIKE '%' || v_cat.style_number || '%'
    INTO cat_key FROM customer_wishlist_items WHERE id = v_w2;

  -- Typed: no key, no price, no stock.
  INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, description, price_when_added, occasion, added_by)
  VALUES (v_t, v_a, 'note', 'Dry tennis bracelet', 99, 'Dry birthday', v_u) RETURNING id INTO v_w3;
  SELECT item_key IS NULL AND price_when_added IS NULL AND stock_when_added = '{}'::UUID[]
    INTO note_plain FROM customer_wishlist_items WHERE id = v_w3;

  BEGIN
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, description, added_by) VALUES (v_t, v_a, 'note', '   ', v_u);
  EXCEPTION WHEN check_violation THEN note_needs_words := TRUE; END;

  BEGIN
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, inventory_item_id, added_by)
    VALUES (v_t, v_a, 'inventory', gen_random_uuid(), v_u);
  EXCEPTION WHEN OTHERS THEN bad_item := (SQLERRM = 'customer_wish_bad_item'); END;

  BEGIN
    INSERT INTO customer_wishlist_items (tenant_id, customer_id, kind, description, added_by, removed_by)
    VALUES (v_t, v_a, 'note', 'Dry closed', v_u, v_u);
  EXCEPTION WHEN OTHERS THEN bad_start := (SQLERRM = 'customer_wish_bad_start'); END;

  BEGIN
    UPDATE customer_wishlist_items SET description = 'Dry changed' WHERE id = v_w3;
  EXCEPTION WHEN OTHERS THEN frozen := (SQLERRM = 'customer_wish_frozen'); END;

  BEGIN
    DELETE FROM customer_wishlist_items WHERE id = v_w3;
  EXCEPTION WHEN OTHERS THEN no_delete := (SQLERRM = 'customer_wish_no_delete'); END;

  -- Removed once: stamped by the database, never again.
  UPDATE customer_wishlist_items SET removed_by = v_u WHERE id = v_w3;
  SELECT removed_at IS NOT NULL INTO removed_stamped FROM customer_wishlist_items WHERE id = v_w3;
  BEGIN
    UPDATE customer_wishlist_items SET removed_by = NULL WHERE id = v_w3;
  EXCEPTION WHEN OTHERS THEN removed_once := (SQLERRM = 'customer_wish_closed'); END;

  -- Got it with another customer's sale: refused.
  SELECT s.id INTO v_sale FROM sales s
   WHERE s.tenant_id = v_t AND s.customer_id IS NOT NULL AND s.customer_id <> v_a AND s.deleted_at IS NULL LIMIT 1;
  IF v_sale IS NULL THEN
    wrong_sale := TRUE;
  ELSE
    BEGIN
      UPDATE customer_wishlist_items SET fulfilled_by = v_u, fulfilled_sale_id = v_sale WHERE id = v_w2;
    EXCEPTION WHEN OTHERS THEN wrong_sale := (SQLERRM = 'customer_wish_wrong_sale'); END;
  END IF;

  -- Got it with no sale: stamped, then frozen.
  UPDATE customer_wishlist_items SET fulfilled_by = v_u WHERE id = v_w2;
  SELECT fulfilled_at IS NOT NULL AND removed_at IS NULL INTO fulfilled_stamped FROM customer_wishlist_items WHERE id = v_w2;
  BEGIN
    UPDATE customer_wishlist_items SET removed_by = v_u WHERE id = v_w2;
  EXCEPTION WHEN OTHERS THEN closed_frozen := (SQLERRM = 'customer_wish_closed'); END;

  -- Its catalog item hard-deleted: the link goes NULL, the wish stays.
  BEGIN
    DELETE FROM supplier_catalog_items WHERE id = v_cat.id;
    SELECT supplier_catalog_item_id IS NULL AND description LIKE '%' || v_cat.style_number || '%'
      INTO link_set_null FROM customer_wishlist_items WHERE id = v_w2;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'link_set_null: %', SQLERRM;
    link_set_null := FALSE;
  END;

  -- A real merge moves every wish to the kept customer.
  PERFORM merge_customers(v_t, v_b, v_a, v_u, NULL);
  SELECT (SELECT count(*) FROM customer_wishlist_items WHERE customer_id = v_b) = 3
     AND (SELECT count(*) FROM customer_wishlist_items WHERE customer_id = v_a) = 0
    INTO merged;

  -- Deleting the customer leaves the wishes as they are.
  UPDATE customers SET deleted_at = now() WHERE id = v_b;
  SELECT removed_at IS NULL AND fulfilled_at IS NULL INTO delete_leaves FROM customer_wishlist_items WHERE id = v_w1;

  -- RLS on, no policy, nothing granted to a sign-in.
  SELECT c.relrowsecurity
     AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'customer_wishlist_items')
     AND NOT has_table_privilege('authenticated', 'public.customer_wishlist_items', 'SELECT')
     AND NOT has_table_privilege('anon', 'public.customer_wishlist_items', 'SELECT')
    INTO locked FROM pg_class c WHERE c.oid = 'public.customer_wishlist_items'::regclass;

  RAISE EXCEPTION 'DRY RUN: keys_same=% inv_filled=% cat_key=% note_plain=% note_needs_words=% bad_item=% bad_start=% frozen=% no_delete=% removed_stamped=% removed_once=% wrong_sale=% fulfilled_stamped=% closed_frozen=% link_set_null=% merged=% delete_leaves=% locked=%',
    keys_same, inv_filled, cat_key, note_plain, note_needs_words, bad_item, bad_start, frozen, no_delete,
    removed_stamped, removed_once, wrong_sale, fulfilled_stamped, closed_frozen, link_set_null, merged, delete_leaves, locked;
END $$;
```

Run: `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/956671820174/scratchpad/0248-dry.sql"`

Expected: HTTP 400 whose message is exactly
`DRY RUN: keys_same=t inv_filled=t cat_key=t note_plain=t note_needs_words=t bad_item=t bad_start=t frozen=t no_delete=t removed_stamped=t removed_once=t wrong_sale=t fulfilled_stamped=t closed_frozen=t link_set_null=t merged=t delete_leaves=t locked=t`

Every flag must be `t`. A flag that is `f` (or empty) is a defect in the patch: fix the patch, re-run. (A `same_item_key_function_differs` error instead of the line means the function is not the column's expression: compare it with `pg_get_expr` of the column and fix the function.) Then confirm with a read-only SELECT that nothing stayed: `SELECT to_regclass('public.customer_wishlist_items')` is NULL; `to_regproc('public.inventory_same_item_key')` is NULL; no customer named 'Dry' 'Lose' / 'Keep'.

- [ ] **Step 4: Apply and regenerate** (at a quiet moment — see "Before you start")

```bash
node scripts/apply-migration.mjs patches/0248-clienteling-phase-5.sql
npm run db:types
```

Expected: HTTP 201; `src/types/database.ts` gains `customer_wishlist_items` (Tables) and `inventory_same_item_key` (Functions). Confirm with a read-only SELECT: the table exists with RLS on and 0 policies; `anon` / `authenticated` have no privilege on it; `pg_get_expr` of `inventory_items.same_item_key`'s default now reads `inventory_same_item_key(brand, model, description)`; `SELECT count(*) FROM inventory_items WHERE same_item_key IS NULL` is 0.

- [ ] **Step 5: Type check and commit**

```bash
npm run typecheck
git add patches/0248-clienteling-phase-5.sql src/types/database.ts
git commit -m "Sales CRM phase 5: the wish list (patches 0248)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: typecheck exit 0.

---

### Task 2: The pure rules

**Files:**
- Create: `src/lib/clienteling/wishlist.ts`
- Test: `src/lib/clienteling/wishlist.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/clienteling/wishlist.test.ts`

```ts
import { describe, expect, it } from 'vitest'
import { WISH_KINDS, cleanWish, isSellableNow, priceChange, wishMatch, wishState, type StockPiece } from './wishlist'

const piece = (id: string, o: Partial<StockPiece> = {}): StockPiece => ({
  id,
  same_item_key: 'm:quality gold|y4479cam',
  status: 'available',
  list_price: 500,
  reserved_order_id: null,
  deleted_at: null,
  ...o,
})

const wish = (o: Partial<Parameters<typeof wishMatch>[0]> = {}) => ({
  item_key: 'm:quality gold|y4479cam',
  price_when_added: 500,
  stock_when_added: ['a'],
  removed_at: null,
  fulfilled_at: null,
  ...o,
})

describe('kinds and states', () => {
  it('lists the three kinds, in order', () => {
    expect(WISH_KINDS).toEqual(['inventory', 'catalog', 'note'])
  })

  it('a wish is open, removed or got', () => {
    expect(wishState({ removed_at: null, fulfilled_at: null })).toBe('open')
    expect(wishState({ removed_at: '2026-12-15T10:00:00Z', fulfilled_at: null })).toBe('removed')
    expect(wishState({ removed_at: null, fulfilled_at: '2026-12-15T10:00:00Z' })).toBe('fulfilled')
  })
})

describe('cleanWish', () => {
  it('a typed wish needs words, trimmed, at most 300', () => {
    expect(cleanWish({ kind: 'note', description: '  Tennis bracelet ', occasion: '' })).toEqual({
      ok: true,
      value: { kind: 'note', description: 'Tennis bracelet', occasion: null },
    })
    expect(cleanWish({ kind: 'note', description: '   ', occasion: '' })).toEqual({ ok: false, error: 'wish_description_required' })
    expect(cleanWish({ kind: 'note', description: 'x'.repeat(301), occasion: '' })).toEqual({ ok: false, error: 'wish_description_too_long' })
  })

  it('a wish from stock or the catalog takes its words from the database', () => {
    expect(cleanWish({ kind: 'inventory', description: 'anything', occasion: ' Anniversary ' })).toEqual({
      ok: true,
      value: { kind: 'inventory', description: null, occasion: 'Anniversary' },
    })
    expect(cleanWish({ kind: 'catalog', description: '', occasion: '' })).toEqual({
      ok: true,
      value: { kind: 'catalog', description: null, occasion: null },
    })
  })

  it('refuses a made-up kind and a long occasion', () => {
    expect(cleanWish({ kind: 'ring', description: 'x', occasion: '' })).toEqual({ ok: false, error: 'bad_wish_kind' })
    expect(cleanWish({ kind: 'note', description: 'x', occasion: 'y'.repeat(61) })).toEqual({ ok: false, error: 'wish_occasion_too_long' })
  })
})

describe('wishMatch', () => {
  it('sellable now = available, not held for an order, not deleted', () => {
    expect(isSellableNow(piece('a'))).toBe(true)
    expect(isSellableNow(piece('a', { status: 'sold' }))).toBe(false)
    expect(isSellableNow(piece('a', { reserved_order_id: 'o1' }))).toBe(false)
    expect(isSellableNow(piece('a', { deleted_at: '2026-12-15T10:00:00Z' }))).toBe(false)
  })

  it('in stock now: the same item only, sellable, cheapest first', () => {
    const m = wishMatch(wish(), [
      piece('c', { list_price: 700 }),
      piece('a'),
      piece('b', { list_price: 450 }),
      piece('x', { same_item_key: 'd:other' }),
      piece('s', { status: 'sold' }),
    ])
    expect(m.available.map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(m.lowestCents).toBe(45000)
  })

  it('came in = sellable now and not on the shelf the day of the wish', () => {
    const m = wishMatch(wish({ stock_when_added: ['a', 'h'] }), [piece('a'), piece('h'), piece('n')])
    expect(m.cameIn.map((p) => p.id)).toEqual(['n'])
  })

  it('a piece held for an order the day of the wish is not "came in" when it is let go', () => {
    const m = wishMatch(wish({ stock_when_added: ['a', 'h'] }), [piece('a'), piece('h')])
    expect(m.cameIn).toEqual([])
  })

  it('cheaper = sellable now and priced below the price then, compared in cents', () => {
    const m = wishMatch(wish({ price_when_added: 500.1 }), [piece('a', { list_price: 500.09 }), piece('b', { list_price: 500.1 }), piece('c', { list_price: null })])
    expect(m.cheaper.map((p) => p.id)).toEqual(['a'])
  })

  it('no price then: nothing is "cheaper"', () => {
    expect(wishMatch(wish({ price_when_added: null }), [piece('a', { list_price: 1 })]).cheaper).toEqual([])
  })

  it('a typed wish, a removed one and a got one match nothing', () => {
    const empty = { available: [], cameIn: [], cheaper: [], lowestCents: null }
    expect(wishMatch(wish({ item_key: null }), [piece('a')])).toEqual(empty)
    expect(wishMatch(wish({ removed_at: '2026-12-15T10:00:00Z' }), [piece('a')])).toEqual(empty)
    expect(wishMatch(wish({ fulfilled_at: '2026-12-15T10:00:00Z' }), [piece('a')])).toEqual(empty)
  })

  it('no price on any piece in stock: no lowest price', () => {
    expect(wishMatch(wish(), [piece('a', { list_price: null })]).lowestCents).toBeNull()
  })
})

describe('priceChange', () => {
  it('compares in whole cents', () => {
    expect(priceChange(500, 450)).toBe('lower')
    expect(priceChange(500, 500.001)).toBe('same')
    expect(priceChange(0.1 + 0.2, 0.3)).toBe('same')
    expect(priceChange(500, 550)).toBe('higher')
    expect(priceChange(null, 500)).toBeNull()
    expect(priceChange(500, null)).toBeNull()
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/lib/clienteling/wishlist.test.ts`
Expected: FAIL — cannot find module `./wishlist`.

- [ ] **Step 3: Write `src/lib/clienteling/wishlist.ts`**

```ts
/**
 * The Sales CRM's wish list (patches/0248; CLAUDE.md rule 68). Pure — the
 * browser may import it, and phase 6's automatic follow-ups call `wishMatch`.
 *
 * WISH_KINDS is also a CHECK in 0248: change both. What a wish is matched
 * with (item_key, price_when_added, stock_when_added) is written by the
 * DATABASE when the wish is saved — never by app code.
 */

import { cents } from './opportunities'

export const WISH_KINDS = ['inventory', 'catalog', 'note'] as const
export type WishKind = (typeof WISH_KINDS)[number]

/** The column CHECKs of 0248. */
export const WISH_DESCRIPTION_MAX = 300
export const WISH_OCCASION_MAX = 60
/** How many removed / got wishes the customer's card shows. */
export const WISH_CLOSED_MAX = 10
/** How many results a search on the wish card shows. */
export const WISH_SEARCH_MAX = 20

export type WishState = 'open' | 'removed' | 'fulfilled'

export function wishState(w: { removed_at: string | null; fulfilled_at: string | null }): WishState {
  if (w.fulfilled_at) return 'fulfilled'
  if (w.removed_at) return 'removed'
  return 'open'
}

// ── What a person types ─────────────────────────────────────────────────────

export type WishError = 'bad_wish_kind' | 'wish_description_required' | 'wish_description_too_long' | 'wish_occasion_too_long'

/**
 * A wish as typed. `description` is kept only for a typed wish ('note'): a
 * piece from stock or a catalog item gets its words from the database.
 */
export function cleanWish(input: {
  kind: string
  description: string
  occasion: string
}): { ok: true; value: { kind: WishKind; description: string | null; occasion: string | null } } | { ok: false; error: WishError } {
  const kind = WISH_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_wish_kind' }
  const occasion = String(input.occasion ?? '').trim()
  if (occasion.length > WISH_OCCASION_MAX) return { ok: false, error: 'wish_occasion_too_long' }
  let description: string | null = null
  if (kind === 'note') {
    description = String(input.description ?? '').trim()
    if (description === '') return { ok: false, error: 'wish_description_required' }
    if (description.length > WISH_DESCRIPTION_MAX) return { ok: false, error: 'wish_description_too_long' }
  }
  return { ok: true, value: { kind, description, occasion: occasion === '' ? null : occasion } }
}

// ── What is in stock for a wish ─────────────────────────────────────────────

/** A piece of stock, as `wishMatch` needs it (inventory_items columns). */
export type StockPiece = {
  id: string
  same_item_key: string | null
  status: string
  list_price: number | null
  reserved_order_id: string | null
  deleted_at: string | null
}

/** Can be sold today: in stock, not held for an online order or a live sale, not deleted. */
export function isSellableNow(p: Pick<StockPiece, 'status' | 'reserved_order_id' | 'deleted_at'>): boolean {
  return p.status === 'available' && p.reserved_order_id === null && p.deleted_at === null
}

export type WishMatch<P> = {
  /** Pieces of the wished item that can be sold today, cheapest first (no price last). */
  available: P[]
  /** Of those, the ones that were not on the shelf the day of the wish. */
  cameIn: P[]
  /** Of those, the ones priced below the price the day of the wish. */
  cheaper: P[]
  /** The lowest price in stock, in cents, or null. */
  lowestCents: number | null
}

/**
 * What the store has for a wish now. Only an OPEN wish with an item key
 * matches anything (a typed wish never does). Phase 6 turns `cameIn` and
 * `cheaper` into follow-ups; the wish card shows all of it.
 */
export function wishMatch<P extends StockPiece>(
  w: {
    item_key: string | null
    price_when_added: number | null
    stock_when_added: ReadonlyArray<string>
    removed_at: string | null
    fulfilled_at: string | null
  },
  pieces: ReadonlyArray<P>,
): WishMatch<P> {
  if (w.item_key === null || wishState(w) !== 'open') return { available: [], cameIn: [], cheaper: [], lowestCents: null }
  const available = pieces
    .filter((p) => p.same_item_key === w.item_key && isSellableNow(p))
    .sort((a, b) => {
      if (a.list_price !== b.list_price) {
        if (a.list_price === null) return 1
        if (b.list_price === null) return -1
        return cents(a.list_price) - cents(b.list_price)
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  const then = new Set(w.stock_when_added)
  const cameIn = available.filter((p) => !then.has(p.id))
  const limit = w.price_when_added === null ? null : cents(w.price_when_added)
  const cheaper = limit === null ? [] : available.filter((p) => p.list_price !== null && cents(p.list_price) < limit)
  const priced = available.filter((p) => p.list_price !== null)
  return { available, cameIn, cheaper, lowestCents: priced.length === 0 ? null : cents(priced[0].list_price) }
}

/** The price now against the price then, in whole cents; null when either is unknown. */
export function priceChange(then: number | null, now: number | null): 'lower' | 'higher' | 'same' | null {
  if (then === null || now === null) return null
  const a = cents(then)
  const b = cents(now)
  return b < a ? 'lower' : b > a ? 'higher' : 'same'
}

// ── What the wish card's searches answer (never a cost) ──────────────────────

export type WishInventoryHit = { id: string; sku: string; description: string; price: number | null; status: string }
export type WishCatalogHit = { id: string; style: string; description: string | null; price: number | null; discontinued: boolean }
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/clienteling/wishlist.test.ts`
Expected: PASS, every test.

- [ ] **Step 5: Lint, type check, commit**

```bash
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/wishlist.ts src/lib/clienteling/wishlist.test.ts
git commit -m "Sales CRM phase 5: the wish list rules (wishMatch) and their tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts` (the Spanish file is typed against the English one: same key tree, or the type check fails)

Both files are very large. Find each place with Grep and read only that range. The Sales CRM block starts at `  clienteling: {` (near line 11180 in `en.ts`).

- [ ] **Step 1: A new block inside `clienteling`,** after the `pipeline: { … },` block:

EN:

```ts
    wishlist: {
      title: 'Wish list',
      help: 'Pieces this customer would like. Each one shows what you have in stock for it right now.',
      empty: 'Nothing on the wish list.',
      add: 'Add to wish list',
      fromStock: 'From our stock',
      fromCatalog: 'From the supplier catalog',
      typed: 'Type it',
      search: 'Search',
      searching: 'Searching…',
      searchStockPlaceholder: 'SKU, description, 14k ring…',
      searchCatalogPlaceholder: 'Style number or words',
      noHits: 'Nothing found.',
      searchFailed: 'The search did not work. Try again.',
      choose: 'Choose',
      chosen: 'Chosen: {what}',
      describe: 'What they would like',
      describePlaceholder: 'Tennis bracelet, white gold, about 5 ct',
      occasion: 'For what occasion (optional)',
      occasionPlaceholder: 'Anniversary in June',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      kinds: { inventory: 'From our stock', catalog: 'Supplier catalog', note: 'Typed' },
      addedBy: 'Added {date} by {name}',
      priceThen: 'Price then: {price}',
      priceNow: 'Now: {price}',
      lower: 'lower',
      higher: 'higher',
      inStock: 'In stock now: {n}',
      notInStock: 'Not in stock now',
      cameIn: '{n} came in since it was added',
      cheaper: '{n} priced lower than then',
      typedNoMatch: 'A typed wish is not matched to stock.',
      supplierPrice: 'Supplier price now: {price}',
      discontinued: 'Discontinued by the supplier',
      remove: 'Remove',
      removeConfirm: 'Remove it from the wish list',
      keep: 'Keep it',
      gotIt: 'Got it',
      gotItHelp: 'The customer has it now. Which sale was it? (optional)',
      saleNone: 'No sale to link',
      saleLabel: 'Sale {n}',
      layawayLabel: 'Layaway {n}',
      salesLoading: 'Loading…',
      salesFailed: 'The sales could not be loaded. You can still save without one.',
      confirmGotIt: 'Mark as got it',
      finished: 'Removed and got',
      removedBy: 'Removed {date} by {name}',
      gotBy: 'Got it {date} by {name}',
      catalogNotAllowed: 'Searching the supplier catalog needs the supplier catalog permission.',
    },
```

ES:

```ts
    wishlist: {
      title: 'Lista de deseos',
      help: 'Piezas que este cliente quisiera. Cada una muestra lo que tiene en existencia ahora mismo.',
      empty: 'No hay nada en la lista de deseos.',
      add: 'Agregar a la lista de deseos',
      fromStock: 'De nuestro inventario',
      fromCatalog: 'Del catálogo del proveedor',
      typed: 'Escribirlo',
      search: 'Buscar',
      searching: 'Buscando…',
      searchStockPlaceholder: 'SKU, descripción, anillo 14k…',
      searchCatalogPlaceholder: 'Número de estilo o palabras',
      noHits: 'No se encontró nada.',
      searchFailed: 'La búsqueda no funcionó. Intente de nuevo.',
      choose: 'Elegir',
      chosen: 'Elegido: {what}',
      describe: 'Qué quisiera',
      describePlaceholder: 'Pulsera tenis, oro blanco, cerca de 5 ct',
      occasion: 'Para qué ocasión (opcional)',
      occasionPlaceholder: 'Aniversario en junio',
      save: 'Guardar',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      kinds: { inventory: 'De nuestro inventario', catalog: 'Catálogo del proveedor', note: 'Escrito' },
      addedBy: 'Agregado el {date} por {name}',
      priceThen: 'Precio entonces: {price}',
      priceNow: 'Ahora: {price}',
      lower: 'más bajo',
      higher: 'más alto',
      inStock: 'En existencia ahora: {n}',
      notInStock: 'No hay en existencia ahora',
      cameIn: '{n} llegaron desde que se agregó',
      cheaper: '{n} con precio más bajo que entonces',
      typedNoMatch: 'Un deseo escrito no se compara con el inventario.',
      supplierPrice: 'Precio del proveedor ahora: {price}',
      discontinued: 'Descontinuado por el proveedor',
      remove: 'Quitar',
      removeConfirm: 'Quitarlo de la lista de deseos',
      keep: 'Dejarlo',
      gotIt: 'Ya lo tiene',
      gotItHelp: 'El cliente ya lo tiene. ¿En qué venta fue? (opcional)',
      saleNone: 'Ninguna venta que enlazar',
      saleLabel: 'Venta {n}',
      layawayLabel: 'Apartado {n}',
      salesLoading: 'Cargando…',
      salesFailed: 'No se pudieron cargar las ventas. Puede guardar sin enlazar ninguna.',
      confirmGotIt: 'Marcar que ya lo tiene',
      finished: 'Quitados y conseguidos',
      removedBy: 'Quitado el {date} por {name}',
      gotBy: 'Lo consiguió el {date}, marcado por {name}',
      catalogNotAllowed: 'Para buscar en el catálogo del proveedor hace falta el permiso del catálogo del proveedor.',
    },
```

Check the Spanish against the app's own words before you save it: "apartado" (grep how `es.ts` names a layaway — phase 4 used it), "catálogo del proveedor" (the Supplier catalog page's title in `es.ts`), "inventario" / "existencia". Use the app's word where it differs and say so in your report.

- [ ] **Step 2: Additions to blocks that exist.**

In `clienteling.timeline.sources` add — EN `wishlist: 'wish list',` — ES `wishlist: 'lista de deseos',`

In `clienteling.timeline.events` add:

EN:
```ts
        wishlist_added: 'Added to the wish list',
        wishlist_removed: 'Removed from the wish list',
        wishlist_fulfilled: 'Wish list: got it',
```
ES:
```ts
        wishlist_added: 'Agregado a la lista de deseos',
        wishlist_removed: 'Quitado de la lista de deseos',
        wishlist_fulfilled: 'Lista de deseos: ya lo tiene',
```

In `clienteling.errors` add:

EN:
```ts
      bad_wish_kind: 'Choose where the wish comes from.',
      wish_description_required: 'Say what they would like.',
      wish_description_too_long: 'That is too long: 300 characters at most.',
      wish_occasion_too_long: 'The occasion is too long: 60 characters at most.',
      bad_wish_item: 'That piece or catalog item is not available here any more. Search again.',
      wish_closed: 'This wish was already removed or marked as got. Reload the page.',
      no_catalog: 'This store has no supplier catalog to search.',
```
ES:
```ts
      bad_wish_kind: 'Elija de dónde viene el deseo.',
      wish_description_required: 'Diga qué quisiera.',
      wish_description_too_long: 'Es demasiado largo: 300 caracteres como máximo.',
      wish_occasion_too_long: 'La ocasión es demasiado larga: 60 caracteres como máximo.',
      bad_wish_item: 'Esa pieza o artículo del catálogo ya no está disponible aquí. Busque de nuevo.',
      wish_closed: 'Este deseo ya se quitó o se marcó como conseguido. Recargue la página.',
      no_catalog: 'Esta tienda no tiene un catálogo de proveedor para buscar.',
```

(`bad_link`, `not_found`, `failed`, `off` already exist and are reused.)

- [ ] **Step 3: Type check and commit**

```bash
npm run typecheck
npx eslint src/lib/i18n/en.ts src/lib/i18n/es.ts
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Sales CRM phase 5: the words (EN + ES)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: clean. (`timeline.sources.wishlist` is not read by code until Task 7; that is fine — but `tl.sources[e.source]` in the timeline card is typed by `TimelineSource`, so if the type check complains that `wishlist` is not a key of the union yet, that complaint is Task 7's, not this one: it should not, since adding a key is always allowed.)

---

### Task 4: Server reads

**Files:**
- Create: `src/lib/clienteling/wishlist-server.ts`

Read `src/lib/clienteling/opportunities-server.ts` in full first: the new file is written in its image (service role, `allRows`, `chunks`, a failed read throws). Check every column named below against `src/types/database.ts` (grep the table's `Row:` block; never read that file whole) — where a real column differs, use the real one and report it.

- [ ] **Step 1: Write `src/lib/clienteling/wishlist-server.ts`**

```ts
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import { namesOf } from './server'
import { WISH_CLOSED_MAX, wishMatch, type StockPiece, type WishKind } from './wishlist'

/**
 * Wish list reads (patches/0248; CLAUDE.md rule 68). customer_wishlist_items
 * has RLS on and NO policy: every function here uses the service role and is
 * called ONLY after the caller checked 'clienteling.use' and that the store
 * has the CRM on. Every query filters tenant_id. A failed read throws — never
 * "no wishes". `loadWishSaleChoices` is the exception to the service role: it
 * reads sales with the PERSON's own client, so it never lists what their
 * sign-in could not open.
 */

/** A piece in stock for a wish, as the card shows it. */
export type WishStockLine = { id: string; sku: string; price: number | null }

export type WishView = {
  id: string
  kind: WishKind
  description: string
  occasion: string | null
  price_when_added: number | null
  /** null = a typed wish: never matched to stock. */
  item_key: string | null
  created_at: string
  added_by_name: string | null
  /** The piece it was picked from (its SKU as it is now), when it was picked from stock. */
  inventory_item_id: string | null
  inventory_sku: string | null
  /** The catalog item it was picked from, with the customer price NOW (cost + markup). */
  catalog: { style: string; price_now: number | null; discontinued: boolean } | null
  removed_at: string | null
  removed_by_name: string | null
  fulfilled_at: string | null
  fulfilled_by_name: string | null
  fulfilled_sale: { id: string; number: string } | null
  /** Open wishes with an item key only: what is in stock now (wishMatch). */
  stock: { available: WishStockLine[]; count: number; cameIn: number; cheaper: number; lowest: number | null } | null
}

export type CustomerWishlist = {
  open: WishView[]
  /** The latest WISH_CLOSED_MAX removed or got. */
  closed: WishView[]
  /** The person may search the supplier catalog here: they hold the key AND the store has an active connection. */
  catalogOffered: boolean
  /** The store has retail: "Got it" can be tied to a sale. */
  retail: boolean
}

/** How many pieces in stock a wish lists by name; the rest are counted. */
const STOCK_SHOWN = 5

type Raw = {
  id: string
  kind: string
  description: string
  occasion: string | null
  price_when_added: number | null
  item_key: string | null
  stock_when_added: string[]
  inventory_item_id: string | null
  supplier_catalog_item_id: string | null
  added_by: string
  created_at: string
  removed_at: string | null
  removed_by: string | null
  fulfilled_at: string | null
  fulfilled_by: string | null
  fulfilled_sale_id: string | null
}

const COLS =
  'id, kind, description, occasion, price_when_added, item_key, stock_when_added, inventory_item_id, supplier_catalog_item_id, added_by, created_at, removed_at, removed_by, fulfilled_at, fulfilled_by, fulfilled_sale_id'

const num = (v: unknown): number | null => (v == null ? null : Number(v))

/** The sellable-or-not pieces of these items (deleted ones left out), every page. */
async function piecesOf(tenantId: string, keys: ReadonlyArray<string>): Promise<(StockPiece & { sku: string })[]> {
  const out: (StockPiece & { sku: string })[] = []
  for (const part of chunks([...keys], 50)) {
    const rows = await allRows<{ id: string; sku: string; same_item_key: string | null; status: string; list_price: number | null; reserved_order_id: string | null; deleted_at: string | null }>(
      'clienteling_wish_stock',
      (lo, hi) =>
        createAdminClient()
          .from('inventory_items')
          .select('id, sku, same_item_key, status, list_price, reserved_order_id, deleted_at')
          .eq('tenant_id', tenantId)
          .in('same_item_key', part)
          .is('deleted_at', null)
          .eq('status', 'available')
          .order('id')
          .range(lo, hi),
    )
    for (const r of rows) out.push({ ...r, list_price: num(r.list_price) })
  }
  return out
}

/** One customer's wish list: every open wish with what is in stock for it, and the latest removed / got. */
export async function loadCustomerWishlist(tenantId: string, customerId: string, canCatalog: boolean): Promise<CustomerWishlist> {
  const admin = createAdminClient()
  const [open, closed, tenant, connections] = await Promise.all([
    allRows<Raw>('clienteling_wishes_open', (lo, hi) =>
      admin
        .from('customer_wishlist_items')
        .select(COLS)
        .eq('tenant_id', tenantId)
        .eq('customer_id', customerId)
        .is('removed_at', null)
        .is('fulfilled_at', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(lo, hi),
    ),
    admin
      .from('customer_wishlist_items')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('customer_id', customerId)
      .or('removed_at.not.is.null,fulfilled_at.not.is.null')
      .order('created_at', { ascending: false })
      .order('id')
      .limit(WISH_CLOSED_MAX),
    admin.from('tenants').select('has_retail').eq('id', tenantId).maybeSingle(),
    canCatalog
      ? admin
          .from('supplier_connections')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .eq('is_active', true)
      : Promise.resolve({ count: 0, error: null }),
  ])
  if (closed.error) throw new Error(`clienteling wishes: not read (${closed.error.message})`)
  if (tenant.error || !tenant.data) throw new Error(`clienteling wishes: the store was not read (${tenant.error?.message ?? 'missing'})`)
  if (connections.error) throw new Error(`clienteling wishes: supplier connections not read (${connections.error.message})`)
  const all = [...open, ...((closed.data ?? []) as Raw[])]

  // What is in stock now, for the open wishes that have an item.
  const keys = [...new Set(open.map((w) => w.item_key).filter((k): k is string => !!k))]
  const pieces = keys.length > 0 ? await piecesOf(tenantId, keys) : []

  // The pieces they were picked from (their SKU as it is now).
  const skus = new Map<string, string>()
  for (const part of chunks([...new Set(all.map((w) => w.inventory_item_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('inventory_items').select('id, sku').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling wishes: pieces not read (${error.message})`)
    for (const i of data ?? []) skus.set(i.id, i.sku)
  }

  // The catalog items they were picked from, with the customer price now.
  const catalog = new Map<string, { style: string; price_now: number | null; discontinued: boolean }>()
  const catalogIds = [...new Set(all.map((w) => w.supplier_catalog_item_id).filter((x): x is string => !!x))]
  if (catalogIds.length > 0) {
    const items: { id: string; style_number: string; cost: number | null; discontinued_at: string | null; connection_id: string }[] = []
    for (const part of chunks(catalogIds, 100)) {
      const { data, error } = await admin
        .from('supplier_catalog_items')
        .select('id, style_number, cost, discontinued_at, connection_id')
        .eq('tenant_id', tenantId)
        .in('id', part)
      if (error) throw new Error(`clienteling wishes: catalog items not read (${error.message})`)
      items.push(...(data ?? []))
    }
    const { data: conns, error } = await admin
      .from('supplier_connections')
      .select('id, markup_pct')
      .eq('tenant_id', tenantId)
      .in('id', [...new Set(items.map((i) => i.connection_id))])
    if (error) throw new Error(`clienteling wishes: supplier connections not read (${error.message})`)
    const markup = new Map((conns ?? []).map((c) => [c.id, Number(c.markup_pct)]))
    for (const i of items) {
      const m = markup.get(i.connection_id)
      catalog.set(i.id, {
        style: i.style_number,
        price_now: m === undefined ? null : customerPrice(num(i.cost), m),
        discontinued: i.discontinued_at !== null,
      })
    }
  }

  // The sales they were got with.
  const sales = new Map<string, string>()
  for (const part of chunks([...new Set(all.map((w) => w.fulfilled_sale_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('sales').select('id, sale_number').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling wishes: sales not read (${error.message})`)
    for (const s of data ?? []) sales.set(s.id, String(s.sale_number ?? ''))
  }

  const people = new Set<string>()
  for (const w of all) for (const id of [w.added_by, w.removed_by, w.fulfilled_by]) if (id) people.add(id)
  const names = await namesOf([...people])
  const nameOf = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const view = (w: Raw): WishView => {
    const price = num(w.price_when_added)
    const match = w.item_key
      ? wishMatch({ item_key: w.item_key, price_when_added: price, stock_when_added: w.stock_when_added ?? [], removed_at: w.removed_at, fulfilled_at: w.fulfilled_at }, pieces)
      : null
    return {
      id: w.id,
      kind: w.kind as WishKind,
      description: w.description,
      occasion: w.occasion,
      price_when_added: price,
      item_key: w.item_key,
      created_at: w.created_at,
      added_by_name: nameOf(w.added_by),
      inventory_item_id: w.inventory_item_id,
      inventory_sku: w.inventory_item_id ? skus.get(w.inventory_item_id) ?? null : null,
      catalog: w.supplier_catalog_item_id ? catalog.get(w.supplier_catalog_item_id) ?? null : null,
      removed_at: w.removed_at,
      removed_by_name: nameOf(w.removed_by),
      fulfilled_at: w.fulfilled_at,
      fulfilled_by_name: nameOf(w.fulfilled_by),
      fulfilled_sale: w.fulfilled_sale_id ? { id: w.fulfilled_sale_id, number: sales.get(w.fulfilled_sale_id) ?? '' } : null,
      stock:
        match && w.removed_at === null && w.fulfilled_at === null
          ? {
              available: match.available.slice(0, STOCK_SHOWN).map((p) => ({ id: p.id, sku: p.sku, price: p.list_price })),
              count: match.available.length,
              cameIn: match.cameIn.length,
              cheaper: match.cheaper.length,
              lowest: match.lowestCents === null ? null : match.lowestCents / 100,
            }
          : null,
    }
  }

  return {
    open: open.map(view),
    closed: ((closed.data ?? []) as Raw[]).map(view),
    catalogOffered: canCatalog && (connections.count ?? 0) > 0,
    retail: tenant.data.has_retail === true,
  }
}

export type WishSaleChoice = { id: string; number: string; amount: number | null; layaway: boolean }

/**
 * The sales a wish can be marked "got it" with: this customer's latest 10
 * that are not voided — completed ones and open layaways (a layaway is a
 * sale with sale_kind 'layaway'). Read with the PERSON's own client. Throws
 * on a failed read. The database checks the chosen one again.
 */
export async function loadWishSaleChoices(a: {
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
}): Promise<WishSaleChoice[]> {
  const { data, error } = await a.supabase
    .from('sales')
    .select('id, sale_number, sale_kind, total')
    .eq('tenant_id', a.tenantId)
    .eq('customer_id', a.customerId)
    .is('deleted_at', null)
    .is('voided_at', null)
    .or('completed_at.not.is.null,sale_kind.eq.layaway')
    .order('created_at', { ascending: false })
    .order('id')
    .limit(10)
  if (error) throw new Error(`clienteling wishes: sales not read (${error.message})`)
  return (data ?? []).map((s) => ({ id: s.id, number: String(s.sale_number ?? ''), amount: num(s.total), layaway: s.sale_kind === 'layaway' }))
}
```

If the head-count query in the `Promise.all` does not type-check against the `Promise.resolve` stand-in, read the connections in a separate `if (canCatalog)` block after the `Promise.all` instead (same filters, a failed read throws).

- [ ] **Step 2: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling
npm run typecheck
git add src/lib/clienteling/wishlist-server.ts
git commit -m "Sales CRM phase 5: server reads (a customer's wish list with what is in stock now; the sales a wish can be tied to)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The actions

**Files:**
- Create: `src/app/(staff)/clienteling/wishlist-actions.ts`
- Modify: `src/app/(staff)/inventory/supplier-catalog/actions.ts` (one comment)

Read first, in full: `src/app/(staff)/clienteling/opportunity-actions.ts` and `src/lib/clienteling/followup-writes.ts`. Every action below has their shape: `clientelingScope()` → shapes checked → the record read IN THIS STORE → the write (a CONDITIONAL update when closing) → audit → `revalidatePath`.

- [ ] **Step 1: Write `src/app/(staff)/clienteling/wishlist-actions.ts`**

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { clientelingScope as scope, isUuid as uuid } from '@/lib/clienteling/followup-writes'
import {
  WISH_SEARCH_MAX,
  cleanWish,
  type WishCatalogHit,
  type WishError,
  type WishInventoryHit,
} from '@/lib/clienteling/wishlist'
import { loadWishSaleChoices, type WishSaleChoice } from '@/lib/clienteling/wishlist-server'
import { inventorySearchFilters } from '@/lib/inventory/search'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import type { Database } from '@/types/database'

/**
 * The wish list of the Sales CRM (patches/0248; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 * Searching the supplier catalog also needs 'inventory.supplier_catalog'
 * (rule 60) and answers the customer price, never the cost.
 *
 * A wish is never edited: added, then removed once or got once. Closing is a
 * conditional update on "still open"; one that lands on no row answers
 * 'wish_closed', never ok. The database stamps the moments and fills what a
 * wish is matched with.
 */

export type WishActionError = 'off' | 'not_found' | 'not_allowed' | 'failed' | 'bad_wish_item' | 'wish_closed' | 'bad_link' | 'no_catalog'
type Result<E extends string = never> = { ok: true } | { ok: false; error: WishActionError | E }

function refresh(customerId: string) {
  revalidatePath(`/customers/${customerId}/sales-crm`)
  revalidatePath(`/customers/${customerId}`)
}

/** Words typed into a search, cut to a sane length. Empty = no search (nothing is listed). */
const typedSearch = (q: unknown) => String(q ?? '').trim().slice(0, 120)

/**
 * Pieces of stock, found by the Inventory list's own search words
 * (inventorySearchFilters), any status but deleted, newest first. Read with
 * the PERSON's own sign-in (RLS as on Inventory). Never a cost.
 */
export async function searchWishInventoryAction(input: {
  q: string
}): Promise<{ ok: true; hits: WishInventoryHit[] } | { ok: false; error: 'off' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  const q = typedSearch(input.q)
  if (q === '') return { ok: true, hits: [] }
  let query = s.supabase.from('inventory_items').select('id, sku, description, list_price, status').eq('tenant_id', s.tenantId).is('deleted_at', null)
  for (const f of inventorySearchFilters(q)) query = query.or(f)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').limit(WISH_SEARCH_MAX)
  if (error) {
    console.error('[clienteling] wish stock search', error.message)
    return { ok: false, error: 'failed' }
  }
  return {
    ok: true,
    hits: (data ?? []).map((r) => ({
      id: r.id,
      sku: r.sku,
      description: r.description,
      price: r.list_price == null ? null : Number(r.list_price),
      status: r.status,
    })),
  }
}

/**
 * The store's supplier catalog, through supplier_catalog_search (never read
 * whole — rule 60), active connections only. Needs 'inventory.supplier_catalog'.
 * Answers the customer price (cost + the connection's markup), never the cost.
 */
export async function searchWishCatalogAction(input: {
  q: string
}): Promise<{ ok: true; hits: WishCatalogHit[] } | { ok: false; error: 'off' | 'not_allowed' | 'no_catalog' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!s.can('inventory.supplier_catalog')) return { ok: false, error: 'not_allowed' }
  const { data: conns, error: cErr } = await s.admin
    .from('supplier_connections')
    .select('id, markup_pct')
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .eq('is_active', true)
  if (cErr) return { ok: false, error: 'failed' }
  if (!conns || conns.length === 0) return { ok: false, error: 'no_catalog' }
  const q = typedSearch(input.q)
  if (q === '') return { ok: true, hits: [] }
  const markup = new Map(conns.map((c) => [c.id, Number(c.markup_pct)]))
  const { data, error } = await s.admin.rpc('supplier_catalog_search', {
    p_tenant_id: s.tenantId,
    p_connection_id: conns.length === 1 ? conns[0].id : null,
    p_terms: q.split(/\s+/).filter(Boolean),
    p_in_stock_only: false,
    p_limit: WISH_SEARCH_MAX * 2,
    p_offset: 0,
  })
  if (error) {
    console.error('[clienteling] wish catalog search', error.message)
    return { ok: false, error: 'failed' }
  }
  const hits: WishCatalogHit[] = []
  for (const r of data ?? []) {
    const m = markup.get(r.connection_id)
    // A connection that is switched off or removed is not offered.
    if (m === undefined) continue
    hits.push({
      id: r.id,
      style: r.style_number,
      description: r.description,
      price: customerPrice(r.cost == null ? null : Number(r.cost), m),
      discontinued: r.discontinued_at != null,
    })
    if (hits.length === WISH_SEARCH_MAX) break
  }
  return { ok: true, hits }
}

type WishInsert = Database['public']['Tables']['customer_wishlist_items']['Insert']

/**
 * Add a wish. From stock: the piece's id. From the catalog: the catalog
 * item's id (and 'inventory.supplier_catalog'); the price quoted is worked
 * out HERE (customerPrice). Typed: the words. The database writes the rest.
 */
export async function addWishAction(input: {
  customerId: string
  kind: string
  inventoryItemId: string | null
  catalogItemId: string | null
  description: string
  occasion: string
}): Promise<Result<WishError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanWish(input)
  if (!clean.ok) return clean

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .is('merged_into_id', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }

  const row: WishInsert = {
    tenant_id: s.tenantId,
    customer_id: customer.id,
    kind: clean.value.kind,
    occasion: clean.value.occasion,
    added_by: s.userId,
  }
  if (clean.value.kind === 'inventory') {
    if (!uuid(input.inventoryItemId)) return { ok: false, error: 'bad_wish_item' }
    row.inventory_item_id = input.inventoryItemId
  } else if (clean.value.kind === 'catalog') {
    if (!s.can('inventory.supplier_catalog')) return { ok: false, error: 'not_allowed' }
    if (!uuid(input.catalogItemId)) return { ok: false, error: 'bad_wish_item' }
    const { data: item, error: iErr } = await s.admin
      .from('supplier_catalog_items')
      .select('id, cost, connection_id')
      .eq('id', input.catalogItemId)
      .eq('tenant_id', s.tenantId)
      .maybeSingle()
    if (iErr) return { ok: false, error: 'failed' }
    if (!item) return { ok: false, error: 'bad_wish_item' }
    const { data: conn, error: kErr } = await s.admin
      .from('supplier_connections')
      .select('markup_pct')
      .eq('id', item.connection_id)
      .eq('tenant_id', s.tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .maybeSingle()
    if (kErr) return { ok: false, error: 'failed' }
    if (!conn) return { ok: false, error: 'bad_wish_item' }
    row.supplier_catalog_item_id = item.id
    row.price_when_added = customerPrice(item.cost == null ? null : Number(item.cost), Number(conn.markup_pct))
  } else {
    row.description = clean.value.description ?? ''
  }

  const { data, error } = await s.admin.from('customer_wishlist_items').insert(row).select('id').single()
  if (error || !data) {
    // The guard trigger's refusals (patches/0248).
    if (error?.message.includes('customer_wish_bad_item')) return { ok: false, error: 'bad_wish_item' }
    if (error?.message.includes('customer_wish_wrong_store')) return { ok: false, error: 'not_found' }
    console.error('[clienteling] add wish', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_wishlist_items',
    recordId: data.id,
    changes: {
      customer_id: customer.id,
      kind: row.kind,
      inventory_item_id: row.inventory_item_id ?? null,
      supplier_catalog_item_id: row.supplier_catalog_item_id ?? null,
      occasion: row.occasion,
    },
  })
  refresh(customer.id)
  return { ok: true }
}

type ClosePatch = { removed_by: string } | { fulfilled_by: string; fulfilled_sale_id: string | null }

/** Remove or got it: an OPEN wish of this store, closed with a conditional update. Audited. */
async function closeWish(wishId: string, patch: (userId: string) => ClosePatch): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(wishId)) return { ok: false, error: 'not_found' }
  const { data: w, error } = await s.admin
    .from('customer_wishlist_items')
    .select('id, customer_id, removed_at, fulfilled_at')
    .eq('id', wishId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!w) return { ok: false, error: 'not_found' }
  if (w.removed_at || w.fulfilled_at) return { ok: false, error: 'wish_closed' }
  const p = patch(s.userId)
  const { data, error: uErr } = await s.admin
    .from('customer_wishlist_items')
    .update(p)
    .eq('id', w.id)
    .eq('tenant_id', s.tenantId)
    .is('removed_at', null)
    .is('fulfilled_at', null)
    .select('id')
  if (uErr) {
    if (uErr.message.includes('customer_wish_wrong_sale')) return { ok: false, error: 'bad_link' }
    if (uErr.message.includes('customer_wish_closed')) return { ok: false, error: 'wish_closed' }
    console.error('[clienteling] close wish', uErr.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'wish_closed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_wishlist_items',
    recordId: w.id,
    changes: p,
  })
  refresh(w.customer_id)
  return { ok: true }
}

export async function removeWishAction(input: { wishId: string }): Promise<Result> {
  return closeWish(input.wishId, (userId) => ({ removed_by: userId }))
}

/** Got it. The sale is optional; the database checks it is this customer's, not voided. */
export async function fulfillWishAction(input: { wishId: string; saleId: string | null }): Promise<Result> {
  if (input.saleId !== null && !uuid(input.saleId)) return { ok: false, error: 'bad_link' }
  return closeWish(input.wishId, (userId) => ({ fulfilled_by: userId, fulfilled_sale_id: input.saleId }))
}

/** The customer's latest sales, for the Got it form. Reads only; empty when the store has no retail. */
export async function loadWishSalesAction(input: {
  customerId: string
}): Promise<{ ok: true; sales: WishSaleChoice[] } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  try {
    const [customer, tenant] = await Promise.all([
      s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).maybeSingle(),
      s.admin.from('tenants').select('has_retail').eq('id', s.tenantId).maybeSingle(),
    ])
    if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
    if (!customer.data) return { ok: false, error: 'not_found' }
    if (tenant.data.has_retail !== true) return { ok: true, sales: [] }
    return { ok: true, sales: await loadWishSaleChoices({ supabase: s.supabase, tenantId: s.tenantId, customerId: customer.data.id }) }
  } catch (e) {
    console.error('[clienteling] wish sales', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
```

If `s.supabase` does not type-check as `SupabaseClient<Database>`, look at how `loadOpportunityLinksAction` in `opportunity-actions.ts` passes it to `loadOpportunityLinks` and do the same. If `supplier_catalog_search`'s generated return type names a column differently (grep its `Returns:` block in `src/types/database.ts`), use the real name and report it. If `fulfillWishAction` must also return `'off'` before its own check reaches `scope()` (it does not: an id that is not a uuid is answered before the permission, which leaks nothing), leave it.

- [ ] **Step 2: The comment in `src/app/(staff)/inventory/supplier-catalog/actions.ts`** — above the line `const supplierName = conn.supplier === 'quality_gold' ? 'Quality Gold' : vendorName` add:

```ts
  // The brand a catalog piece gets. The wish list's guard (patches/0248,
  // customer_wishlist_items_guard) works out a catalog wish's item key with
  // this same rule: change both.
```

- [ ] **Step 3: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling "src/app/(staff)/clienteling" "src/app/(staff)/inventory/supplier-catalog/actions.ts"
npm run typecheck
git add "src/app/(staff)/clienteling/wishlist-actions.ts" "src/app/(staff)/inventory/supplier-catalog/actions.ts"
git commit -m "Sales CRM phase 5: wish list actions (search stock, search the catalog, add, remove, got it)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Check your finished file against each of these and say so in your report: every action starts with `scope()` before any service-role read (`fulfillWishAction`'s shape check excepted, which reads nothing); every query filters `tenant_id`; every id from the browser is shape-checked and looked up in THIS store; no answer carries a catalog cost; the catalog search checks `inventory.supplier_catalog`; nothing writes a wish except the one insert and `closeWish`; each error code returned has a word in `t.clienteling.errors` (`not_allowed` on the catalog search is worded by the screen: `wishlist.catalogNotAllowed`).

---

### Task 6: The wish list on the customer's Sales CRM page

**Files:**
- Create: `src/components/clienteling/WishAddForm.tsx`, `WishRow.tsx`, `CustomerWishlistCard.tsx`
- Modify: `src/components/clienteling/CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx`

Read first: `OpportunityForm.tsx`, `OpportunityCard.tsx`, `CustomerOpportunitiesCard.tsx`, `CustomerCrmTab.tsx`, `CustomerCrmPanel.tsx` (the new components copy their classes, their error handling, `TIMELINE_CHANGED` and `router.refresh()`), and the DESIGN SYSTEM section of CLAUDE.md (tokens only, `rounded-xl` cards, gold primary button, no new colors, CSS-only motion). Also look at `src/app/(staff)/customers/[id]/sales-crm/page.tsx` (made by the move): it renders `CustomerCrmTab` and passes `ctx.can` as `can` — nothing in it changes.

- [ ] **Step 1: `src/components/clienteling/WishAddForm.tsx`** — add a wish three ways.

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MagnifyingGlass } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { inventoryStatusLabel } from '@/lib/inventory/labels'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import { WISH_DESCRIPTION_MAX, WISH_OCCASION_MAX, type WishCatalogHit, type WishInventoryHit, type WishKind } from '@/lib/clienteling/wishlist'
import { addWishAction, searchWishCatalogAction, searchWishInventoryAction } from '@/app/(staff)/clienteling/wishlist-actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const tabBtn = 'rounded-md border px-3 py-1.5 text-xs font-semibold'
const primary = 'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary = 'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

type Answer = { ok: true } | { ok: false; error: string }
type Picked = { id: string; label: string }

export function WishAddForm({
  customerId,
  catalogOffered,
  onDone,
}: {
  customerId: string
  /** The person may search the supplier catalog here (the key + an active connection). */
  catalogOffered: boolean
  /** Saved or cancelled: the caller closes the form. */
  onDone: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const w = c.wishlist
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [searching, startSearch] = useTransition()
  const [kind, setKind] = useState<WishKind>('inventory')
  const [q, setQ] = useState('')
  const [stockHits, setStockHits] = useState<WishInventoryHit[] | null>(null)
  const [catalogHits, setCatalogHits] = useState<WishCatalogHit[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [description, setDescription] = useState('')
  const [occasion, setOccasion] = useState('')
  const [error, setError] = useState<string | null>(null)

  const choose = (k: WishKind) => {
    setKind(k)
    setQ('')
    setStockHits(null)
    setCatalogHits(null)
    setSearchError(null)
    setPicked(null)
    setError(null)
  }

  const search = () =>
    startSearch(async () => {
      setSearchError(null)
      try {
        if (kind === 'inventory') {
          const r = await searchWishInventoryAction({ q })
          if (r.ok) setStockHits(r.hits)
          else setSearchError(errors[r.error] ?? w.searchFailed)
        } else {
          const r = await searchWishCatalogAction({ q })
          if (r.ok) setCatalogHits(r.hits)
          else setSearchError(r.error === 'not_allowed' ? w.catalogNotAllowed : errors[r.error] ?? w.searchFailed)
        }
      } catch {
        setSearchError(w.searchFailed)
      }
    })

  const save = () =>
    start(async () => {
      let r: Answer
      try {
        r = await addWishAction({
          customerId,
          kind,
          inventoryItemId: kind === 'inventory' ? picked?.id ?? null : null,
          catalogItemId: kind === 'catalog' ? picked?.id ?? null : null,
          description,
          occasion,
        })
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
        onDone()
      } else {
        setError(r.error === 'not_allowed' ? w.catalogNotAllowed : errors[r.error] ?? errors.failed)
      }
    })

  const ready = kind === 'note' ? description.trim() !== '' : picked !== null
  const modes: { k: WishKind; label: string }[] = [
    { k: 'inventory', label: w.fromStock },
    ...(catalogOffered ? [{ k: 'catalog' as const, label: w.fromCatalog }] : []),
    { k: 'note', label: w.typed },
  ]

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="mb-3 flex flex-wrap gap-2">
        {modes.map((m) => (
          <button
            key={m.k}
            type="button"
            aria-pressed={kind === m.k}
            className={`${tabBtn} ${kind === m.k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`}
            onClick={() => choose(m.k)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {kind === 'note' ? (
        <label className="block text-xs font-semibold text-text-secondary">
          {w.describe}
          <input
            className={`${input} mt-1`}
            value={description}
            maxLength={WISH_DESCRIPTION_MAX}
            placeholder={w.describePlaceholder}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="search"
              className={input}
              value={q}
              placeholder={kind === 'inventory' ? w.searchStockPlaceholder : w.searchCatalogPlaceholder}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (q.trim() !== '') search()
                }
              }}
            />
            <button type="button" className={`${secondary} inline-flex items-center gap-1.5`} disabled={searching || q.trim() === ''} onClick={search}>
              <MagnifyingGlass size={14} weight="bold" />
              {searching ? w.searching : w.search}
            </button>
          </div>
          {searchError ? <p className="text-xs text-danger">{searchError}</p> : null}
          {picked ? <p className="text-sm font-semibold text-navy">{w.chosen.replace('{what}', picked.label)}</p> : null}
          {kind === 'inventory' && stockHits ? (
            stockHits.length === 0 ? (
              <p className="text-xs text-muted">{w.noHits}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border bg-card">
                {stockHits.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-foreground">{h.description}</div>
                      <div className="truncate font-mono text-xs text-muted">
                        {h.sku} · {inventoryStatusLabel(h.status as Parameters<typeof inventoryStatusLabel>[0], t)}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm">{h.price == null ? '—' : formatMoney(h.price)}</span>
                    <button type="button" className={secondary} onClick={() => setPicked({ id: h.id, label: `${h.sku} · ${h.description}` })}>
                      {w.choose}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {kind === 'catalog' && catalogHits ? (
            catalogHits.length === 0 ? (
              <p className="text-xs text-muted">{w.noHits}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border bg-card">
                {catalogHits.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-foreground">{h.description ?? h.style}</div>
                      <div className="truncate font-mono text-xs text-muted">
                        {h.style}
                        {h.discontinued ? ` · ${w.discontinued}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm">{h.price == null ? '—' : formatMoney(h.price)}</span>
                    <button type="button" className={secondary} onClick={() => setPicked({ id: h.id, label: `${h.style} · ${h.description ?? ''}` })}>
                      {w.choose}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      )}

      <label className="mt-3 block text-xs font-semibold text-text-secondary">
        {w.occasion}
        <input
          className={`${input} mt-1`}
          value={occasion}
          maxLength={WISH_OCCASION_MAX}
          placeholder={w.occasionPlaceholder}
          onChange={(e) => setOccasion(e.target.value)}
        />
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" className={primary} disabled={pending || !ready} onClick={save}>
          {pending ? w.saving : w.save}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onDone}>
          {w.cancel}
        </button>
      </div>
    </div>
  )
}
```

The active mode button uses `bg-navy text-white` — check that an existing Sales CRM component already uses that pair for a pressed toggle (grep `aria-pressed` in `src/components`); if the app's toggles look different, copy theirs instead and say so.

- [ ] **Step 2: `src/components/clienteling/WishRow.tsx`** — one wish and what a person can do to it.

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDate } from '@/lib/format/money'
import { priceChange } from '@/lib/clienteling/wishlist'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { WishSaleChoice, WishView } from '@/lib/clienteling/wishlist-server'
import { fulfillWishAction, loadWishSalesAction, removeWishAction } from '@/app/(staff)/clienteling/wishlist-actions'

type Answer = { ok: true } | { ok: false; error: string }

const btn = 'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const primary = 'rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

export function WishRow({ customerId, w, retail }: { customerId: string; w: WishView; retail: boolean }) {
  const { t } = useI18n()
  const c = t.clienteling
  const l = c.wishlist
  const errors = c.errors as Record<string, string>
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [box, setBox] = useState<'remove' | 'got' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sale, setSale] = useState('')
  const [sales, setSales] = useState<WishSaleChoice[] | 'loading' | 'failed' | null>(null)

  const open = w.removed_at === null && w.fulfilled_at === null

  const run = (act: () => Promise<Answer>) =>
    start(async () => {
      let r: Answer
      try {
        r = await act()
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        setBox(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
      } else {
        setError(errors[r.error] ?? errors.failed)
      }
    })

  const openGot = async () => {
    setError(null)
    setSale('')
    setBox(box === 'got' ? null : 'got')
    if (!retail || sales !== null) return
    setSales('loading')
    try {
      const r = await loadWishSalesAction({ customerId })
      setSales(r.ok ? r.sales : 'failed')
    } catch {
      setSales('failed')
    }
  }

  // The price now: the lowest in stock; for a catalog wish with nothing in stock, the supplier's price now.
  const now = w.stock && w.stock.lowest !== null ? w.stock.lowest : w.catalog?.price_now ?? null
  const change = priceChange(w.price_when_added, now)

  return (
    <li className="space-y-1.5 p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-foreground">{w.description}</span>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">{l.kinds[w.kind]}</span>
        {w.occasion ? <span className="rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">{w.occasion}</span> : null}
        {w.inventory_item_id && w.inventory_sku ? (
          <Link href={`/inventory/${w.inventory_item_id}`} className="font-mono text-xs text-blue hover:underline">
            {w.inventory_sku}
          </Link>
        ) : null}
        {w.catalog ? <span className="font-mono text-xs text-muted">{w.catalog.style}</span> : null}
      </div>
      <p className="text-xs text-muted">
        {l.addedBy.replace('{date}', shortDate(w.created_at, timeZone)).replace('{name}', w.added_by_name ?? '—')}
      </p>

      {/* Price then vs now */}
      {w.price_when_added !== null ? (
        <p className="text-xs text-text-secondary">
          <span className="font-mono">{l.priceThen.replace('{price}', formatMoney(w.price_when_added))}</span>
          {open && now !== null ? (
            <>
              {' · '}
              <span className="font-mono">{l.priceNow.replace('{price}', formatMoney(now))}</span>
              {change === 'lower' ? <span className="ml-1 text-success">({l.lower})</span> : null}
              {change === 'higher' ? <span className="ml-1 text-warning">({l.higher})</span> : null}
            </>
          ) : null}
        </p>
      ) : null}

      {/* What is in stock now */}
      {open ? (
        w.item_key === null ? (
          <p className="text-xs text-muted">{l.typedNoMatch}</p>
        ) : w.stock && w.stock.count > 0 ? (
          <div className="text-xs">
            <span className="font-semibold text-success">{l.inStock.replace('{n}', String(w.stock.count))}</span>
            {w.stock.available.map((p) => (
              <Link key={p.id} href={`/inventory/${p.id}`} className="ml-2 font-mono text-blue hover:underline">
                {p.sku}
                {p.price !== null ? ` ${formatMoney(p.price)}` : ''}
              </Link>
            ))}
            {w.stock.cameIn > 0 ? <span className="ml-2 text-text-secondary">· {l.cameIn.replace('{n}', String(w.stock.cameIn))}</span> : null}
            {w.stock.cheaper > 0 ? <span className="ml-2 text-text-secondary">· {l.cheaper.replace('{n}', String(w.stock.cheaper))}</span> : null}
          </div>
        ) : (
          <p className="text-xs text-muted">{l.notInStock}</p>
        )
      ) : null}
      {open && w.catalog ? (
        <p className="text-xs text-text-secondary">
          {w.catalog.price_now !== null ? <span className="font-mono">{l.supplierPrice.replace('{price}', formatMoney(w.catalog.price_now))}</span> : null}
          {w.catalog.discontinued ? <span className="ml-2 text-warning">{l.discontinued}</span> : null}
        </p>
      ) : null}

      {/* How it ended */}
      {w.removed_at ? (
        <p className="text-xs text-muted">{l.removedBy.replace('{date}', shortDate(w.removed_at, timeZone)).replace('{name}', w.removed_by_name ?? '—')}</p>
      ) : null}
      {w.fulfilled_at ? (
        <p className="text-xs text-muted">
          {l.gotBy.replace('{date}', shortDate(w.fulfilled_at, timeZone)).replace('{name}', w.fulfilled_by_name ?? '—')}
          {w.fulfilled_sale ? (
            <Link href={`/pos/sales/${w.fulfilled_sale.id}`} className="ml-2 text-blue hover:underline">
              {l.saleLabel.replace('{n}', w.fulfilled_sale.number)}
            </Link>
          ) : null}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className={btn} disabled={pending} onClick={openGot}>
            {l.gotIt}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => { setError(null); setBox(box === 'remove' ? null : 'remove') }}>
            {l.remove}
          </button>
        </div>
      ) : null}

      {open && box === 'remove' ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-background p-3">
          <button type="button" className={primary} disabled={pending} onClick={() => run(() => removeWishAction({ wishId: w.id }))}>
            {l.removeConfirm}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => setBox(null)}>
            {l.keep}
          </button>
        </div>
      ) : null}

      {open && box === 'got' ? (
        <div className="space-y-2 rounded-xl border border-border bg-background p-3">
          {retail ? (
            sales === null || sales === 'loading' ? (
              <p className="text-xs text-muted">{l.salesLoading}</p>
            ) : sales === 'failed' ? (
              <p className="text-xs text-warning">{l.salesFailed}</p>
            ) : sales.length > 0 ? (
              <label className="block text-xs font-semibold text-text-secondary">
                {l.gotItHelp}
                <select className={`${input} mt-1`} value={sale} onChange={(e) => setSale(e.target.value)}>
                  <option value="">{l.saleNone}</option>
                  {sales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {(s.layaway ? l.layawayLabel : l.saleLabel).replace('{n}', s.number)}
                      {s.amount !== null ? ` · ${formatMoney(s.amount)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : null
          ) : null}
          <div className="flex gap-2">
            <button
              type="button"
              className={primary}
              disabled={pending || sales === 'loading'}
              onClick={() => run(() => fulfillWishAction({ wishId: w.id, saleId: sale === '' ? null : sale }))}
            >
              {l.confirmGotIt}
            </button>
            <button type="button" className={btn} disabled={pending} onClick={() => setBox(null)}>
              {l.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
```

Check: the inventory piece page is `/inventory/[id]` (it is: `src/app/(staff)/inventory/[id]/`); the sale page is `/pos/sales/<id>` (the timeline links there). `shortDate` takes the moment and the shop's timezone.

- [ ] **Step 3: `src/components/clienteling/CustomerWishlistCard.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { Heart, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CustomerWishlist } from '@/lib/clienteling/wishlist-server'
import { WishAddForm } from './WishAddForm'
import { WishRow } from './WishRow'

/** The customer's wish list on their Sales CRM page: open wishes with what is in stock, the add form, the latest removed / got. */
export function CustomerWishlistCard({ customerId, data }: { customerId: string; data: CustomerWishlist }) {
  const { t } = useI18n()
  const l = t.clienteling.wishlist
  const [adding, setAdding] = useState(false)
  return (
    <section id="crm-wishlist" className="rounded-xl border border-border bg-card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
        <Heart size={16} weight="bold" />
        {l.title}
      </h3>
      <p className="mb-3 text-xs text-muted">{l.help}</p>
      <div className="space-y-3">
        {data.open.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.open.map((w) => (
              <WishRow key={w.id} customerId={customerId} w={w} retail={data.retail} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{l.empty}</p>
        )}
        {adding ? (
          <WishAddForm customerId={customerId} catalogOffered={data.catalogOffered} onDone={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
            onClick={() => setAdding(true)}
          >
            <Plus size={14} weight="bold" />
            {l.add}
          </button>
        )}
        {data.closed.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{l.finished}</summary>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {data.closed.map((w) => (
                <WishRow key={w.id} customerId={customerId} w={w} retail={data.retail} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
```

- [ ] **Step 4: Mount it.**

In `CustomerCrmTab.tsx`:
  - import `{ loadCustomerWishlist, type CustomerWishlist } from '@/lib/clienteling/wishlist-server'` and `{ CustomerWishlistCard } from './CustomerWishlistCard'`;
  - the `loaded` type gains `wishlist: CustomerWishlist`;
  - the `Promise.all` gains `loadCustomerWishlist(tenantId, customerId, can('inventory.supplier_catalog'))` (destructured as `wishlist`), and `loaded = { …, wishlist }`;
  - `CustomerCrmPanel` gets `wishlist={<CustomerWishlistCard customerId={customerId} data={wishlist} />}`;
  - the header comment gains "patches/0248: the wish list".

In `CustomerCrmPanel.tsx`:
  - the props gain `wishlist` (typed `wishlist: React.ReactNode` with the comment `/** The wish list card, rendered by the tab's server wrapper. */`);
  - render `{wishlist}` right after the Preferences `</section>` and before `{timeline}` — the spec's order: About (dates, preferences), Wish list, Timeline, Notes.

- [ ] **Step 5: Checks and commit**

```bash
npx eslint src/components/clienteling
npm run typecheck
git add src/components/clienteling/WishAddForm.tsx src/components/clienteling/WishRow.tsx src/components/clienteling/CustomerWishlistCard.tsx src/components/clienteling/CustomerCrmTab.tsx src/components/clienteling/CustomerCrmPanel.tsx
git commit -m "Sales CRM phase 5: the wish list card on the customer's Sales CRM page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The wish list on the timeline

**Files:**
- Modify: `src/lib/clienteling/timeline.ts` (+ its test if it lists the sources), `src/lib/clienteling/timeline-server.ts`, `src/components/clienteling/CustomerTimelineCard.tsx`

- [ ] **Step 1: `timeline.ts`** — add `'wishlist'` to `TIMELINE_SOURCES`, after `'opportunity'`.

- [ ] **Step 2: `timeline-server.ts`** — three queries, next to the `opportunity` one (service role: the table has no policy; add `customer_wishlist_items` to the header comment's list of no-policy tables). Each returns ONE kind of event ordered by ITS moment, like the sales source's completed / voided pair:

```ts
  {
    // The wish list (patches/0248): added, removed, got it. Each moment is its own query.
    const wishes = () => admin.from('customer_wishlist_items')
    let added = wishes()
      .select('id, description, occasion, price_when_added, added_by, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) added = added.lte('created_at', before)
    jobs.push(
      read('wishlist', added.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('wishlist', r.id, 'added', r.created_at, {
          text: r.description,
          amount: num(r.price_when_added),
          by: r.added_by,
          detail: { occasion: r.occasion },
        }),
      ),
    )
    let removed = wishes()
      .select('id, description, removed_by, removed_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .not('removed_at', 'is', null)
    if (before) removed = removed.lte('removed_at', before)
    jobs.push(
      read('wishlist', removed.order('removed_at', desc).order('id', desc).limit(L), (r) =>
        event('wishlist', r.id, 'removed', r.removed_at, { text: r.description, by: r.removed_by }),
      ),
    )
    let got = wishes()
      .select('id, description, fulfilled_by, fulfilled_at, fulfilled_sale_id, sales(sale_number)')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .not('fulfilled_at', 'is', null)
    if (before) got = got.lte('fulfilled_at', before)
    jobs.push(
      read('wishlist', got.order('fulfilled_at', desc).order('id', desc).limit(L), (r) => {
        const s = Array.isArray(r.sales) ? r.sales[0] : r.sales
        return event('wishlist', r.id, 'fulfilled', r.fulfilled_at, {
          text: r.description,
          by: r.fulfilled_by,
          ref: s?.sale_number ?? null,
          href: r.fulfilled_sale_id ? `/pos/sales/${r.fulfilled_sale_id}` : null,
        })
      }),
    )
  }
```

Nothing else in the function changes: names, the cursor and the page are worked out for every source alike, and `mergeTimeline` already takes several parts of one source. If the `sales(sale_number)` embed is refused as ambiguous, name the foreign key (`sales!customer_wishlist_items_fulfilled_sale_id_fkey(sale_number)`).

- [ ] **Step 3: `CustomerTimelineCard.tsx`** — in `tags`, after the `opportunity` branch, add:

```ts
    } else if (e.source === 'wishlist') {
      // The occasion is words a person typed: shown as they are.
      add(e.detail.occasion ?? undefined)
```

(placed so the chain still closes with the existing `}`). The description rides in `e.text`, the price in `e.amount`, the sale in `e.ref` / `e.href`, which the card already prints. No hardcoded word.

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/clienteling
npx eslint src/lib/clienteling src/components/clienteling
npm run typecheck
git add src/lib/clienteling/timeline.ts src/lib/clienteling/timeline.test.ts src/lib/clienteling/timeline-server.ts src/components/clienteling/CustomerTimelineCard.tsx
git commit -m "Sales CRM phase 5: the wish list on the customer's timeline

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(Leave `timeline.test.ts` out of the `git add` if it did not change.)

---

### Task 8: The guide, What's new, the rules, the browser checks

**Files:**
- Modify: `docs/user-guides/sales-crm.md` (and any guide that says something phase 5 made untrue), `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt`

- [ ] **Step 1: The guide** (`docs/user-guides/README.md` has the format; `src/lib/assistant/guides.test.ts` enforces it: every **bold** phrase is EXACTLY an English string of `en.ts`, every `backticked` text a real page path, never bold for emphasis). In `docs/user-guides/sales-crm.md` — which, after the move, speaks of "the customer's Sales CRM page" (`/customers/<id>/sales-crm` is not a fixed path: describe getting there, as the guide's "How to get there" does after the move) — add: keywords EN + ES (wish list, wishlist, wish, wants, would like, came in, price drop, got it, lista de deseos, deseo, quisiera, llegó, precio más bajo, ya lo tiene); in "How to get there", **Wish list** in the list of parts (after **What they like**); a section "The wish list" (what it is; **Add to wish list** and its three ways — **From our stock** with **Search** and **Choose** (any piece, even one already sold, so the customer is told when another comes in), **From the supplier catalog** (only for people with the supplier catalog permission, and only where the store has a supplier catalog; the price shown is the customer price, never the cost), **Type it** (never matched to stock); **For what occasion (optional)**; what each wish shows — the price then and now, **In stock now** with each piece's SKU, how many came in since and how many are priced lower, **Not in stock now**, the supplier's price now and **Discontinued by the supplier**; **Got it** with the optional sale (a layaway counts through its sale); **Remove**; neither can be undone; **Removed and got**); the timeline's three wish list lines; rules to know (a wish is never changed — remove it and add a new one; who can do what: everyone with the Sales CRM permission adds, removes and marks got it, the catalog needs its own permission too; deleting a customer leaves the wish list, a merge moves it; a piece received through Receiving by item number does not match a catalog wish — pick it from stock instead; a sale rung for the customer never marks a wish got by itself); common questions ("Why does a catalog wish say Not in stock when we received that style", "Can I change a wish", "Why can't I search the supplier catalog", "What does 'came in since it was added' mean", "Will the customer be told when it comes in" — not yet: a later update adds the follow-up). Remove from every guide anything this made untrue (grep `docs/user-guides/` for "wish", "deseo", "phase 5").

- [ ] **Step 2: `npm run kb`**, then `npx vitest run src/lib/assistant src/lib/help`. Expected: green.

- [ ] **Step 3: What's new** — first in `WHATS_NEW` (`src/lib/help/whats-new.ts`), id `2026-12-18-sales-crm-wish-list` (date = the day it goes live), written for the people at the counter (no table names, no patch numbers), EN + ES in the app's own Spanish words:

EN title: `Sales CRM: the wish list`
EN body: `For stores with the Sales CRM: each customer's Sales CRM page now has a Wish list. Add a piece from your stock (even one that already sold), an item from the supplier catalog, or type what they would like, with the occasion. Each wish shows what you have in stock for it right now, how many came in since it was added, and the price then and now. When the customer gets it, press Got it (and pick the sale if you like); Remove takes it off. Everything shows on the customer's timeline.`

ES title: `CRM de ventas: la lista de deseos`
ES body: the same, in the app's own Spanish words (check them in `es.ts`: "CRM de ventas", "Lista de deseos", "Ya lo tiene", "Quitar", "apartado", "inventario").

- [ ] **Step 4: CLAUDE.md** — two edits, in that file's style (terse; names the file and the function; says what must never be done):

  1. **Rule 62**, first sentence: `inventory_items.same_item_key` is now computed by `inventory_same_item_key(brand, model, description)` (patches/0248) — that function is the ONE definition of "the same item"; never write its expression anywhere else; it keeps its default EXECUTE grant because every inventory writer computes the column.
  2. **Rule 68**, a phase 5 bullet that carries: patches/0248; `customer_wishlist_items` — never edited, never deleted: removed once (`removed_by`) or got once (`fulfilled_by` + optional `fulfilled_sale_id`, this store's and this customer's, not voided — `customer_wish_wrong_sale` → `bad_link`); the moments are stamped by the guard; RLS on, NO policy; `WISH_KINDS` in `src/lib/clienteling/wishlist.ts` AND a CHECK — change both; the DATABASE writes `item_key`, `stock_when_added` and (from stock) `price_when_added` / `description` — app code never sends them, except a catalog wish's price, worked out on the server with `customerPrice` (never from the browser); a catalog wish's key uses the supplier-name rule of `addCatalogItemToInventoryAction` — change both; a typed wish has no key and never matches; `wishMatch` (tested) is THE rule for "in stock now / came in / cheaper" (sellable = available, not reserved, not deleted; `stock_when_added` includes reserved pieces) — the card and phase 6 call it, never a second copy; closing is a conditional update on still open (`closeWish`, `wish_closed`); searching stock = `inventorySearchFilters` with the person's own sign-in, never New sale's preload; searching the catalog needs `inventory.supplier_catalog` too, goes only through `supplier_catalog_search`, and never answers a cost; merge moves wishes, a customer delete leaves them (phase 6 skips deleted customers); links `ON DELETE SET NULL` (rule 44's buy rollbacks); no assistant lookup.

- [ ] **Step 5: Browser checks (read-only)** in `scripts/smoke-browser.mjs`: in the check that opens the customer's Sales CRM page (after the move it opens `/customers/<id>/sales-crm`; find it by grepping `Add opportunity`), add `'Wish list'` to the list of section titles (after `'What they like'`) and, with the other button checks, `if (!(await page.getByRole('button', { name: T('Add to wish list') }).count())) fail('no Add to wish list button')`. Do not open the form. Then run them against the live shop, reading only (start the dev server in the background, wait for port 3060, run, stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=sales crm"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: every check `clean`, the timeline with no "Could not load: wish list". Look at the customer screenshot (`.smoke/customer-sales-crm.png` or whatever the moved check names it): the Wish list card between What they like and the Timeline, "Nothing on the wish list." and the Add to wish list button.

- [ ] **Step 6: Everything green, then commit**

```bash
npm run typecheck
npx vitest run
npx eslint src/lib/clienteling src/components/clienteling "src/app/(staff)/clienteling" src/lib/help scripts/smoke-browser.mjs
git add docs/user-guides src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md scripts/smoke-browser.mjs
git commit -m "Sales CRM phase 5: guide, What's new, rules 62 and 68, browser checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: Independent code review, then Progress and the push.** Have the whole phase reviewed by a reviewer who did not write it (the commits since this plan's commit): tenant isolation and permission on every action and read; the guard trigger (can a wish be edited, closed twice, closed both ways, tied to another customer's or a voided sale, moved to another customer except by a merge; can the browser plant `item_key`, `stock_when_added` or a price); the `same_item_key` change (no key moved; the function is the only definition); the catalog search (key checked, no cost in any answer, only through `supplier_catalog_search`); `wishMatch` against its tests; prices compared in cents; a failed read never shown as empty; every word in EN + ES; the guide against the code. Fix what it finds. Then `Progress.txt`: the `OPERATION IN FLIGHT` block back to `OPERATION IN FLIGHT: none`, the RESUME block, a new numbered item, PENDING IMMEDIATE = what Eddy tries (below) and the Receiving limit (catalog groups carry no brand / model). Commit `Progress.txt` by path and `git push origin HEAD HEAD:main`.

The report to Eddy names: the guide that changed (`docs/user-guides/sales-crm.md`); the permissions (no new one — `clienteling.use`: see, add from stock or typed, remove, got it; plus `inventory.supplier_catalog`: add from the supplier catalog; `clienteling.manage`: nothing more); that the assistant has no lookup for wishes; that `same_item_key` is now computed by a function (no key changed); the Receiving limit; what was NOT pressed in a browser.

---

## What Eddy tries after it ships (the build cannot press these on the live shop)

1. A customer → their Sales CRM page → **Add to wish list** → **From our stock**, search a piece that already sold, **Choose**, an occasion, **Save**. The wish shows its price then and **Not in stock now** (or what is in stock of the same item); the timeline shows "Added to the wish list".
2. Add a piece that IS in stock: **In stock now: 1** with its SKU, linking to the piece.
3. As a manager: **From the supplier catalog**, search a Quality Gold style, **Choose**, **Save**. The price is the customer price (never the cost); **Supplier price now** shows under it. As a clerk without the supplier catalog permission, that button is not there.
4. **Type it**: "Tennis bracelet, white gold". It says a typed wish is not matched to stock.
5. **Got it** on one, picking one of the customer's sales (or none). It moves to **Removed and got** with the sale; the timeline shows "Wish list: got it".
6. **Remove** on another → **Remove it from the wish list**. It moves to **Removed and got**; it cannot be put back.
7. Change the list price of a piece that matches a wish to below the wish's price: the wish shows "Now" lower and "1 priced lower than then".

## Self-review (done while writing)

- **Spec coverage (phase 5 = "The wish list"):** the table with every column the spec lists (`kind`, `inventory_item_id`, `supplier_catalog_item_id`, `item_key`, `description`, `price_when_added`, `stock_when_added`, `occasion`, `added_by`, `removed_at`, `removed_by`, `fulfilled_sale_id` — plus `fulfilled_at` / `fulfilled_by`, which "got it once, by whom" needs) (Task 1); never edited, removed once (Task 1's guard, Task 5); add from inventory, from the supplier catalog where the store has it, or typed (Tasks 5, 6); what is in stock now by `item_key` and price then vs now (Tasks 2, 4, 6); merge moves wishes (Task 1); timeline source `customer_wishlist_items` with added / removed / fulfilled (Task 7); `wishMatch` tested (Task 2); `price_when_added` / `stock_when_added` stored for phase 6 (Task 1). Left for later, as the spec orders: the `wishlist` automatic follow-up (phase 6). Not built: brand / model on pieces received by item number (decision above, reported).
- **Placeholders:** none. Three steps describe an edit to an existing file in words with the exact code to add (Task 6 step 4, Task 7 steps 1 and 3, Task 8 step 4) because the surrounding lines must be read where they are.
- **Names used across tasks:** `WISH_KINDS`, `WishKind`, `cleanWish`, `wishState`, `isSellableNow`, `wishMatch` (`available`, `cameIn`, `cheaper`, `lowestCents`), `priceChange`, `StockPiece`, `WishInventoryHit`, `WishCatalogHit`, `WISH_SEARCH_MAX`, `WISH_CLOSED_MAX`, `WISH_DESCRIPTION_MAX`, `WISH_OCCASION_MAX` (Task 2); `WishView` (`stock { available, count, cameIn, cheaper, lowest }`, `catalog { style, price_now, discontinued }`, `fulfilled_sale { id, number }`), `CustomerWishlist { open, closed, catalogOffered, retail }`, `WishSaleChoice { id, number, amount, layaway }`, `loadCustomerWishlist`, `loadWishSaleChoices` (Task 4); `searchWishInventoryAction`, `searchWishCatalogAction`, `addWishAction`, `removeWishAction`, `fulfillWishAction`, `loadWishSalesAction` (Task 5); error codes `bad_wish_kind / wish_description_required / wish_description_too_long / wish_occasion_too_long / bad_wish_item / wish_closed / no_catalog` (Tasks 2, 3, 5); dictionary block `clienteling.wishlist`, timeline source `wishlist` with events `added / removed / fulfilled` (Tasks 3, 7) — each is defined once and used with that spelling.

## Not verified while planning

- `ALTER TABLE … ALTER COLUMN same_item_key SET EXPRESSION AS (inventory_same_item_key(…))` was not run (no writes to the database while planning). Verified instead: Postgres is 17.6 (the clause exists from 17), no view depends on the column, its only index is `idx_inventory_items_same_item`, and the function's expression gives every one of the 6,729 rows its current key (0 mismatches, run inline). The dry run (Task 1 step 3) is what proves the ALTER.
- Whether a sign-in needs EXECUTE on a function used by a generated column: the plan sidesteps it by leaving the default grant.
- Whether `supplier_catalog_items` has a guard that refuses a hard DELETE (the dry run's `link_set_null` would then fail for that reason: fix the block, not the patch).
- The generated TypeScript shape of `supplier_catalog_search`'s rows and of the `sales(sale_number)` embed on `customer_wishlist_items` (they exist only after `npm run db:types`); the plan names the fallbacks.
- That the move to `/customers/<id>/sales-crm` keeps `CustomerCrmTab` / `CustomerCrmPanel` as the page's content and passes `ctx.can` as `can` (the coordinator said so; the move was in progress while this plan was written).
- The exact name the moved smoke check gives the customer's Sales CRM page and its screenshot.
- The Spanish words against the app's own (`apartado`, `catálogo del proveedor`, `inventario`, `existencia`): Task 3 says to check them.
