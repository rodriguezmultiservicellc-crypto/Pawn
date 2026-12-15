# Sol Storefront API v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shop's own website (built by the Tocoloro session, on the shop's domain) reads Sol's public catalog live and hands checkout to Sol through a token-protected, server-to-server API at `/api/storefront/v1` — and, in a second phase, Sol pings the website when a piece, the shop or an order changes.

**Architecture:** Two phases that ship separately. **Phase A** (tasks A1–A13) adds four no-policy tables (`storefront_sites`, `storefront_tokens` — SHA-256 hashes only, `storefront_idempotency`, `storefront_rate_windows`), a third online-order source `'site'` that ONLY `storefront_reserve()` may write, and seven routes that each do token → shop → the functions `/s/<slug>` already uses: reads come from the public views (they ARE the gate), the quote from `online_order_quote()` (wrapped by `storefront_quote()` so the consignment floor is applied the way `online_order_reserve()` applies it), the reserve from `online_order_reserve()` / `online_order_reserve_zelle()` (wrapped by `storefront_reserve()`, which marks the order `source = 'site'` in the same transaction), the payment from Sol's existing Stripe Checkout + webhook + `online_order_settle()`. **Phase B** (tasks B1–B5) adds the outbox `storefront_events`, filled by database triggers, delivered by a one-minute cron with an HMAC-SHA256 signature and retries for 24 hours.

**Tech Stack:** Next.js 16 App Router route handlers (`runtime = 'nodejs'`), TypeScript strict, Supabase Postgres 17 (raw SQL in `patches/`), Supabase Vault (`set_tenant_secret` / `get_tenant_secret`), zod v4, vitest, `sharp` (already used by `src/lib/branding/logo-server.ts`), the EN + ES dictionary, Phosphor icons.

**Contract:** `C:\Users\rodri\AppData\Local\Temp\claude\s\956671820174\scratchpad\HANDOFF-storefront-api-contract-for-tocoloro.md` (agreed with Tocoloro; Eddy approved its four recommendations and the build order of its section 8). Original request: `C:\Users\rodri\AppData\Local\Temp\claude\17becc9be5789f05\d1eed95d-34eb-48bf-a234-f272cde0667d\scratchpad\HANDOFF-sol-storefront-api-for-tocoloro.md`. Where the code forced a change, it is under **Decisions** and collected in **Changes to the contract to send back** at the end — send that section to Tocoloro when phase A ships.

---

## Before you start — things this codebase does that you will not guess

- **Read CLAUDE.md rules 1, 5, 8, 10, 11, 17, 19, 20, 39, 41, 42, 43, 53, 54, 56, 57, 65, 66, 67** before anything else. This plan writes rule **69** at the end of each phase.
- **Never touch an RLS policy** (rule 1). Every new table gets `ENABLE ROW LEVEL SECURITY`, NO policy, and `REVOKE ALL … FROM anon, authenticated`; it is read and written with `createAdminClient()` (service role) ONLY after the token check (API) or after `requireOwner()` (Settings).
- **Functions are locked** with `REVOKE ALL ON FUNCTION … FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE … TO service_role` (rule 53). `FROM PUBLIC` alone takes nothing away.
- **Local dev writes to the LIVE shop** (Eddy's Jewelers, 9ada0b10, slug `eddys`, public catalog ON, checkout ON, its OWN Stripe account). Never press a button in a browser that writes, never call `POST /checkout` against the live database. Database behaviour is proved by a dry run: the migration plus a `DO` block that ends in `RAISE EXCEPTION`, so the whole transaction rolls back. The phase A dry run reserves one live piece inside that rolled-back transaction: run it when the store is quiet (before opening / after closing) and say in your report when you did.
- **Migrations:** `node scripts/apply-migration.mjs patches/<file>.sql`, then `npm run db:types`. Never hand-edit `src/types/database.ts`. Dry-run files live in the scratch folder `C:\Users\rodri\AppData\Local\Temp\claude\s\956671820174\scratchpad`, never in `patches/`. `apply-migration.mjs` prints `HTTP 201` + rows on success; a dry run ends `HTTP 400` with the `DRY RUN:` line as the message.
- **Patch numbers:** this plan says `0252` (phase A) and `0253` (phase B). Another session (Sales CRM phase 6) used up to `0251`. Before Task A1, `ls patches | tail -3`: if 0252 is taken, use the next free number EVERYWHERE this plan says 0252 (and 0253 → the one after).
- **Checks:** `npm run typecheck` (plain `npx tsc` runs out of memory), `npx vitest run <paths>`, `npx eslint <paths>`.
- **Every string a person sees** is in BOTH `src/lib/i18n/en.ts` and `es.ts`, same key tree (rule 6). The API's own `message` field is English for the website's logs — it is not shown to a person in Sol and is not in the dictionary.
- **Money is `numeric(18,4)`** (rule 11). On the wire the API sends money as strings with four decimals (`dec4()`), never a JS float; it reads money the database computed, never adds money in TypeScript.
- **Text typed by a stranger never goes into a PostgREST `.or()` / `.ilike()` / `.in()` string** (rule 53). Every lookup by sku in this plan goes through `.eq()` (PostgREST encodes the value) or as an argument of an RPC. The only `.in()` calls take UUIDs the database just returned.
- **A failed read is never "nothing"** (rule 53): a loader throws; the route wrapper turns a throw into `500 generic`.
- **The API routes are not behind the proxy**: `src/proxy.ts`'s matcher excludes `/api` (verified: `'/((?!api|_next/static|…).*)'`), so nothing redirects them to `/login`. Do not add them to `PUBLIC_PATHS`. CORS stays OFF: never send an `Access-Control-*` header from these routes (a browser preflight then fails — that is the point).
- **Commit by path** (never `git add -A`): `Progress.txt`, `PLAN-2026-12-15-rfid-and-sales-channels.md`, `docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md` and anything another session is writing are NOT yours. End every commit message with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push until A13 / B5 say so.
- **Next 16** (AGENTS.md): route handler `params` is a `Promise`; read `node_modules/next/dist/docs/` before touching anything Next-specific you have not seen in this repo.

## Decisions made while planning (not in the contract, or changing it)

- **One quote, one reserve — both stay in SQL.** `online_order_quote()` takes PRICES, not pieces, so the API needs the piece lookup first. `storefront_quote()` (SQL) looks the skus up in `public_catalog_items`, drops a piece whose price is under its consignment floor exactly as `online_order_reserve()` refuses it (so a quote never shows a piece checkout would refuse), and calls `online_order_quote()` with the prices in id order — the order `online_order_reserve()` uses, so the per-line tax split matches. `storefront_reserve()` maps skus → ids and calls `online_order_reserve()` / `online_order_reserve_zelle()` UNCHANGED, then marks the order `source = 'site'` + `storefront_site_id` in the same transaction. No second pricing or reserve path (rule 42).
- **`online_orders.source = 'site'` is written once, by `storefront_reserve()` only** — a guard trigger (`online_orders_site_guard`, flag `app.storefront_reserve`) refuses any other INSERT or UPDATE of `source` / `storefront_site_id`. Verified: every existing reader branches on `source = 'live'` vs not (`orders.ts`, `webhook-events.ts`, `live-orders.ts`, patches 0152/0170/0172/0198/0199), so a `'site'` order behaves exactly like a `'store'` order everywhere — the Stripe webhook, `online_order_paid()`, `online_order_settle()` (sale note "Online order WO-…", `sales.channel = 'online'`), the release sweep, the staff Online orders screens. `PublicOrder.source` keeps mapping anything not `'live'` to `'store'`; a new `siteId` field says it came from a website.
- **A site is live while it is not deleted** (no separate `active` flag). Deleting a site (soft, `deleted_at`) revokes its tokens; its orders keep `storefront_site_id`.
- **Tokens:** `sf_live_` + 43 base64url characters (32 random bytes), shown ONCE, stored as the SHA-256 hex of the whole token plus its last 4 characters as a hint. At most 2 live tokens per site (rotation), at most 5 live sites per shop. A token is never edited and never deleted — revoked once. `last_used_at` is touched at most once a minute.
- **Rate limit:** the app has none (verified: only `staff_pin_attempts`). A database counter: `storefront_rate_windows` (token, bucket, minute) bumped by `storefront_authenticate()` in the SAME call that checks the token — one round trip per request. Buckets: `read` 600/min, `write` 30/min (quote + checkout + cancel combined — the contract said quote + checkout; cancel is a write too). Over the limit: `429 rate_limited` + `Retry-After` = seconds to the next minute. Old windows of a token are deleted on its next call, so the table stays a few rows per token. The limits live in ONE place: `STOREFRONT_LIMITS` (`src/lib/storefront/validation.ts`), passed to the function.
- **Idempotency** (`POST /checkout`): `storefront_idempotency` keyed (site, key), holding the SHA-256 of the CANONICAL JSON of the parsed body and the order token generated BEFORE the reserve. `storefront_idem_claim()` decides atomically: new / replay (same body, answer kept) / conflict (different body → `409 idempotency_conflict`) / in progress (`409 idempotency_in_progress` + `Retry-After: 5` — a NEW code, see contract changes). A pending claim older than 2 minutes whose order does not exist is taken over (its first try died before reserving); one whose order exists stays in progress (the order runs out on its own in `online_reservation_minutes`). Answers 201 and 4xx are kept 24 h; a 5xx releases the key so the same key can be retried. Rows older than 24 h are deleted on the site's next claim.
- **Reads go through the admin client, but ONLY to `public_*` views and two lookup RPCs** — the views are the gate (contract section 2). A test reads `reads-server.ts` and fails if it names a table that is not a `public_` view (`storefront-reads.test.ts`). `public_catalog_items.serial_number` is never returned (it is in the view; the store searches it but never shows it — the API does the same).
- **`updated_at` / `updated_since` count photo and stone changes.** `inventory_items.updated_at` does not move when a photo is added or removed (verified: photos and stones have `created_at` / `deleted_at`, no `updated_at`). `storefront_items_page()` returns `changed_at = GREATEST(piece.updated_at, its photos' and stones' created_at / deleted_at)`, and orders / pages by it, so polling `updated_since` alone keeps a cache right. `updated_since` is inclusive (`>=`): the cursor keeps the database's microseconds, the API's `updated_at` is printed in milliseconds.
- **Keyset paging** on `(changed_at DESC, sku ASC)`, the cursor an opaque base64url of `[changed_at as the database printed it, sku]`, in SQL (`storefront_items_page()`), never as a PostgREST `.or()` string built from a sku.
- **`q` is the store's search**: `catalogSearchLiteral()` (`src/lib/tenant-resolver.ts`) — the same words-as-one-phrase over description, brand, model, sku and serial number that `/s/<slug>/catalog` runs — passed to the SQL as an argument.
- **The return URL** must be `https`, its host one of the site's registered hosts (no port, no user info, no `#`), and contain `{token}` exactly once. Sol fills the token, then adds `paid=1` (Stripe success) / `cancelled=1` (Stripe cancel). `checkReturnUrl()` (tested) is the one check.
- **Order messages link to the website** (contract decision 1): `sendOrderMessage()` uses the site's order page template when the order has a `storefront_site_id` and that site is not deleted, else Sol's `/s/<slug>/order/<token>` (which keeps working for every order). `orderLinkFor()` (tested) is the rule. Revoking a TOKEN does not change links; deleting the SITE does.
- **The Google feed and the canonical link** (contract decisions 3 and 4): when the shop has a live site WITH a product page template (the oldest such site if there are several), the feed's `g:link`, the item page's `<link rel="canonical">`, its `og:url` and its JSON-LD `url` point at the site's product page. Images in the feed and on the page stay on Sol (the site has no `/img`). The shop home page `/s/<slug>` gets a canonical to `https://<the site's first host>/`. Catalog list pages get none (there is no list template in the contract). No redirect anywhere.
- **Photo sizes:** `GET /s/<slug>/img/<photoId>?w=400|800|1600` resizes with `sharp` (dynamic import, the same way `logo-server.ts` shrinks the logo), never enlarges, outputs JPEG (quality 82), same cache headers. Any other `w` is ignored (the original is served). `parsePhotoWidth()` (tested).
- **Order items carry no photo** (contract change): the photo route answers only for pieces still in the public catalog (the gate), so a photo link of a sold piece stops resolving. **`tracking_url` is always `null`**: Sol stores carrier + number, not a link.
- **Order status on the API:** `pending_payment` → `pending`; `paid`, `picking` → `paid`; `ready`, `shipped`, `completed`, `cancelled`, `expired` as is; `needs_refund` → `needs_refund` (NEW value: the card was charged but the pieces were gone; the shop refunds). `apiOrderStatus()` (TS, tested) and `storefront_order_status()` (SQL, phase B) — change both.
- **`POST /orders/{token}/cancel`** uses Sol's own `cancelPendingByToken()` (refactored to return what happened): a pending card OR Zelle order of this shop that is not a live hold is cancelled after its Stripe session is made unpayable; `200 {"status":"cancelled"}` again on an already-cancelled order (safe twice); `409 not_pending` when paid / expired / live; `500 generic` when Stripe could not be asked (nothing released — retry).
- **`GET /orders/{token}` is not gated by `catalog_off`**: a shopper must be able to see an order after the shop turns its catalog off. Every other route answers `403 catalog_off` when `public_tenants` has no row for the shop, or `has_retail` / `public_catalog_enabled` is off.
- **Who: the shop's OWNER (owner / chain_admin, `requireOwner()`), not a permission key** (rule 56: integrations and logins are owner powers, not keys — an API token is a login, like the Stripe key and the LeadsOnline password). The Websites page is `/settings/store/websites`, opened from a card on Settings → Online store; managers do not see the link. Only stores with retail (`tenants.has_retail`) — the API is a retail feature (rule 16).
- **The Websites page is its own page, not a card inside the Online store `<form>`**: the Online store page is ONE `<form>`, and a nested form is dropped by the browser (rule 44's Loan rates bug).
- **Audit** (rule CLAUDE "AUDIT LOG"): `storefront_site_save`, `storefront_site_delete`, `storefront_token_create`, `storefront_token_revoke` (phase A), `storefront_webhook_save`, `storefront_webhook_secret` (phase B) — never the token or the secret, only the hint / site.
- **Data export** (rule 57): `storefront_tokens`, `storefront_idempotency`, `storefront_rate_windows`, `storefront_events` are added to `EXCLUDED_TABLES` (hashes, stored answers holding order tokens, plumbing). `storefront_sites` is exported (the shop's own setup; its `webhook_url` column is already dropped by the `webhook` name rule). Not copied by `tenant_copy_setup` (place-specific, a login).
- **Webhook secret in Vault, per SITE**: `tenant_secrets` is UNIQUE (tenant, kind) and `kind` is free text (patches/0033, "forward-compatible"), so the kind is `storefront_webhook_secret:<site id>` — `SecretKind` gains that template-literal type. Phase B.
- **Webhook URL**: any `https` host the owner types (Tocoloro may receive on its own server, not the shop's domain), never `localhost`, an IP address, `.local` or the app's own host (`checkWebhookUrl()`, tested); redirects are not followed; 10-second timeout.
- **Outbox coalescing** (phase B): at most ONE waiting ping per (site, type, sku / order token / "shop") — a newer change updates the waiting one's data. Claiming an event for delivery renames its key (`claimed:<id>`), so a change that happens WHILE a ping is in flight queues a fresh ping (never lost). Delivered / given-up rows are deleted after 7 days.
- **The triggers never block the business write**: every outbox trigger turns ANY error into a `WARNING` (like `sessions_one_device`, rule 63), and exits at once when the shop has no live site with a webhook.
- **No new health check, no assistant lookup.** Failed deliveries show on the Websites page per site (count in the last 24 h, last delivery). The assistant gets the guide only (the tables have no policy; rule 67's lookups run with the person's own sign-in). The cron is registered in `CRON_JOBS` (rule 66).

## File map

| File | New? | Responsibility |
|---|---|---|
| **Phase A** | | |
| `patches/0252-storefront-api.sql` | new | Sites, tokens, idempotency, rate windows; `online_orders` source `'site'` + guard; `storefront_authenticate / _items_page / _quote / _reserve / _idem_claim / _idem_finish / _idem_release` |
| `src/lib/storefront/tokens.ts` (+ test) | new | Pure: make / hash / read a bearer token |
| `src/lib/storefront/money.ts` (+ test) | new | Pure: `dec4()` — four-decimal strings |
| `src/lib/storefront/cursor.ts` (+ test) | new | Pure: opaque keyset cursor |
| `src/lib/storefront/validation.ts` (+ test) | new | Pure: limits, query / body schemas, canonical JSON fingerprint, Idempotency-Key format |
| `src/lib/storefront/errors.ts` (+ test) | new | Pure: codes → HTTP status, JSON responses |
| `src/lib/storefront/sites.ts` (+ test) | new | Pure: site input, templates, return URL, links |
| `src/lib/storefront/shape.ts` (+ test) | new | Pure: database rows → API JSON; order status map |
| `src/lib/storefront/photo-width.ts` (+ test) | new | Pure: `?w=` |
| `src/lib/storefront/auth-server.ts`, `route.ts` | new | Token + rate limit; the route wrapper |
| `src/lib/storefront/reads-server.ts` (+ `storefront-reads.test.ts`) | new | Shop, items, item, order |
| `src/lib/storefront/checkout-server.ts` | new | Quote, checkout (idempotent), cancel |
| `src/lib/storefront/links-server.ts` | new | The site's order / product / home links |
| `src/lib/storefront/sites-server.ts` | new | Settings reads |
| `src/app/api/storefront/v1/{shop,items,items/[sku],quote,checkout,orders/[token],orders/[token]/cancel}/route.ts` | new | The seven routes |
| `src/lib/store/orders.ts` | edit | Site reserve, return URL, started-order totals, cancel outcome, site link in messages, `PublicOrder` extra fields |
| `src/lib/store/feed.ts` (+ `feed.test.ts`), `src/app/(public)/s/[slug]/feeds/products.xml/route.ts` | edit | Product links to the site |
| `src/app/(public)/s/[slug]/catalog/[sku]/page.tsx`, `src/app/(public)/s/[slug]/page.tsx` | edit | Canonical links |
| `src/app/(public)/s/[slug]/img/[photoId]/route.ts` | edit | `?w=` |
| `src/app/(staff)/settings/store/websites/{page,content,actions}.tsx/ts` | new | Settings → Online store → Websites |
| `src/app/(staff)/settings/store/content.tsx`, `page.tsx` | edit | The Websites card (owner only) |
| `src/app/(staff)/pos/online-orders/page.tsx`, `content.tsx` | edit | "Website" tag on site orders |
| `src/lib/audit.ts`, `src/lib/data-export/spec.ts` (+ test) | edit | Audit actions; export exclusions |
| `src/lib/i18n/en.ts`, `es.ts` | edit | Words |
| `docs/user-guides/websites.md` (new), `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs` | edit | Housekeeping |
| **Phase B** | | |
| `patches/0253-storefront-pings.sql` | new | `webhook_url`; `storefront_events`; triggers on pieces, photos, stones, tenants, settings, orders; claim / done |
| `src/lib/storefront/signing.ts` (+ test) | new | Pure: signature header, verify, retry schedule, envelope, webhook URL check |
| `src/lib/storefront/deliver-server.ts` | new | Deliver due pings |
| `src/app/api/cron/storefront-deliver/route.ts`, `vercel.json`, `src/lib/health/jobs.ts` | new / edit | The cron |
| `src/lib/secrets/vault.ts` | edit | `storefront_webhook_secret:<site>` kind |
| `src/app/(staff)/settings/store/websites/*` | edit | Webhook URL, secret once, new secret, test, stop |
| i18n, guide, What's new, CLAUDE.md, smoke | edit | Housekeeping |

---

# PHASE A — tokens, reads, quote, checkout, cancel (ships alone)

### Task A1: The migration

**Files:**
- Create: `patches/0252-storefront-api.sql`
- Regenerate: `src/types/database.ts` (`npm run db:types`)

- [ ] **Step 1: Write the `OPERATION IN FLIGHT` block in `Progress.txt`** (the line `OPERATION IN FLIGHT: none` near the top becomes the block; format in the file's history and `C:\Users\rodri\.claude\skills\progress\SKILL.md`): Started = today, What = "Building Storefront API v1 phase A from docs/superpowers/plans/2026-12-16-storefront-api-v1.md; task A1 applies patches/0252 to the LIVE database after its dry run", On done = "check git log for the tasks committed and whether storefront_sites exists; finish; review; push; set this block back to none". Do not commit `Progress.txt` now.

- [ ] **Step 2: Re-read what the patch wraps, live** (read-only scratch file run with `node scripts/apply-migration.mjs <absolute path>`): `SELECT pg_get_functiondef('public.online_order_reserve'::regproc)`, the same for `online_order_reserve_zelle`, `online_order_quote`, and `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'online_orders_source_check'`. Expected (verified 2026-12-15): reserve / reserve_zelle take `(p_tenant_id uuid, p_item_ids uuid[], p_token text, p_name, p_email, p_phone, p_language, p_fulfillment, p_ship_line1 … p_ship_postal)` and return `TABLE(o_order_id uuid, o_order_number text, o_total numeric, o_expires_at timestamptz)`; quote takes `(p_tenant_id uuid, p_prices numeric[], p_fulfillment text, p_ship_state text)` and returns `TABLE(o_subtotal, o_rate, o_tax, o_line_tax numeric[], o_breakdown jsonb, o_exempt text, o_ship, o_total)`; the CHECK is `source = ANY (ARRAY['store','live'])`. If any differs, stop and report.

- [ ] **Step 3: Write `patches/0252-storefront-api.sql`**

```sql
-- 0252 — Storefront API v1, phase A: tokens, reads, quote, checkout, cancel
-- (Eddy, 2026-12-15; contract agreed with the Tocoloro website session; plan
-- docs/superpowers/plans/2026-12-16-storefront-api-v1.md).
--
-- A shop's own website reads Sol's public catalog and hands checkout to Sol
-- through /api/storefront/v1, server to server. Sol stays the master: the
-- price is online_order_quote(), the reserve online_order_reserve() /
-- online_order_reserve_zelle(), the sale online_order_settle() — this patch
-- adds a second door into them, nothing else.
--
-- 1. storefront_sites — a shop's website: hosts, order / product page
--    templates. Soft-deleted only; tenant never changes.
-- 2. storefront_tokens — the SHA-256 of each API token (never the token),
--    its last 4 characters, revoked once, never edited, never deleted.
-- 3. storefront_idempotency — POST /checkout answers by Idempotency-Key, 24 h.
-- 4. storefront_rate_windows — requests per token per bucket per minute.
--    1-4: RLS on, NO policy, nothing granted to a sign-in. The service role
--    reads and writes them after the token check (API) or requireOwner
--    (Settings → Online store → Websites).
-- 5. online_orders.source gains 'site' + storefront_site_id — written ONLY by
--    storefront_reserve() (guard, flag app.storefront_reserve), never changed.
-- 6. Functions, service_role only: storefront_authenticate,
--    storefront_items_page, storefront_quote, storefront_reserve,
--    storefront_idem_claim / _finish / _release; and the two CHECK helpers.
--
-- Rollback (only while no online_orders row has source 'site'): DROP the
-- nine storefront_* functions; DROP TRIGGER trg_online_orders_site_guard ON
-- online_orders; DROP FUNCTION online_orders_site_guard; ALTER TABLE
-- online_orders DROP CONSTRAINT online_orders_site_source, DROP COLUMN
-- storefront_site_id; restore online_orders_source_check to
-- CHECK (source IN ('store', 'live')); DROP TABLE storefront_rate_windows,
-- storefront_idempotency, storefront_tokens, storefront_sites (their
-- triggers and guard functions go with DROP FUNCTION storefront_sites_guard,
-- storefront_tokens_guard).
-- ============================================================================

-- CHECK helpers ---------------------------------------------------------------
-- Also cleanSiteInput() in src/lib/storefront/sites.ts — change both.
CREATE OR REPLACE FUNCTION public.storefront_hosts_ok(p_hosts TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(cardinality(p_hosts), 0) BETWEEN 1 AND 5
     AND NOT EXISTS (SELECT 1 FROM unnest(p_hosts) h
                      WHERE h IS NULL OR h !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')
     AND (SELECT count(DISTINCT h) FROM unnest(p_hosts) h) = cardinality(p_hosts)
$$;

-- https://<one of the hosts>/…, the placeholder exactly once, ≤ 300 characters.
CREATE OR REPLACE FUNCTION public.storefront_template_ok(p_template TEXT, p_hosts TEXT[], p_placeholder TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_template IS NOT NULL
     AND length(p_template) <= 300
     AND p_template ~ '^https://[a-z0-9.-]+/'
     AND substring(p_template FROM '^https://([a-z0-9.-]+)/') = ANY (p_hosts)
     AND position('#' IN p_template) = 0
     AND (length(p_template) - length(replace(p_template, p_placeholder, ''))) = length(p_placeholder)
$$;

-- 1. Sites ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_sites (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES public.tenants(id),
  name                  TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  hosts                 TEXT[] NOT NULL CHECK (public.storefront_hosts_ok(hosts)),
  order_page_template   TEXT NOT NULL,
  product_page_template TEXT,
  created_by            UUID NOT NULL REFERENCES auth.users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at            TIMESTAMPTZ,
  deleted_by            UUID REFERENCES auth.users(id),
  CONSTRAINT storefront_sites_order_template CHECK (public.storefront_template_ok(order_page_template, hosts, '{token}')),
  CONSTRAINT storefront_sites_product_template CHECK (
    product_page_template IS NULL OR public.storefront_template_ok(product_page_template, hosts, '{sku}')),
  CONSTRAINT storefront_sites_deleted CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_storefront_sites_tenant
  ON public.storefront_sites (tenant_id, created_at) WHERE deleted_at IS NULL;
ALTER TABLE public.storefront_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_sites FROM anon, authenticated;

-- Never hard-deleted; deleted once (stamped here) and then frozen; its shop
-- and author never change.
CREATE OR REPLACE FUNCTION public.storefront_sites_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'storefront_site_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL OR NEW.deleted_by IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_site_bad_start' USING ERRCODE = 'P0001';
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'storefront_site_deleted' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'storefront_site_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.deleted_by IS NOT NULL THEN
    NEW.deleted_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_sites_guard ON public.storefront_sites;
CREATE TRIGGER trg_storefront_sites_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.storefront_sites
  FOR EACH ROW EXECUTE FUNCTION public.storefront_sites_guard();

-- 2. Tokens -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id),
  site_id      UUID NOT NULL REFERENCES public.storefront_sites(id),
  -- SHA-256 (hex) of the whole token "sf_live_…". The token itself is never stored.
  token_hash   TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_hint   TEXT NOT NULL CHECK (token_hint ~ '^[A-Za-z0-9_-]{4}$'),
  created_by   UUID NOT NULL REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  revoked_by   UUID REFERENCES auth.users(id),
  CONSTRAINT storefront_tokens_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_storefront_tokens_site ON public.storefront_tokens (site_id, created_at);
ALTER TABLE public.storefront_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_tokens FROM anon, authenticated;

-- Written once. The only changes: last_used_at moving forward, and revoked
-- once (revoked_by; the moment is stamped here). Never deleted.
CREATE OR REPLACE FUNCTION public.storefront_tokens_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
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
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.site_id <> OLD.site_id
     OR NEW.token_hash <> OLD.token_hash OR NEW.token_hint <> OLD.token_hint
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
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
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_tokens_guard ON public.storefront_tokens;
CREATE TRIGGER trg_storefront_tokens_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.storefront_tokens
  FOR EACH ROW EXECUTE FUNCTION public.storefront_tokens_guard();

-- 3. Idempotency ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_idempotency (
  site_id         UUID NOT NULL REFERENCES public.storefront_sites(id),
  idem_key        TEXT NOT NULL CHECK (idem_key ~ '^[A-Za-z0-9_-]{8,100}$'),
  request_hash    TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  -- The order token made BEFORE the reserve: tells a dead first try (no order) from a live one.
  order_token     TEXT NOT NULL CHECK (length(order_token) BETWEEN 32 AND 100),
  state           TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done')),
  response_status INTEGER,
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, idem_key),
  CONSTRAINT storefront_idempotency_done CHECK (
    (state = 'done') = (response_status IS NOT NULL AND response_body IS NOT NULL))
);
ALTER TABLE public.storefront_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_idempotency FROM anon, authenticated;

-- 4. Rate windows -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storefront_rate_windows (
  token_id     UUID NOT NULL REFERENCES public.storefront_tokens(id),
  bucket       TEXT NOT NULL CHECK (bucket IN ('read', 'write')),
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER NOT NULL CHECK (hits >= 1),
  PRIMARY KEY (token_id, bucket, window_start)
);
ALTER TABLE public.storefront_rate_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storefront_rate_windows FROM anon, authenticated;

-- 5. Online orders from a website -----------------------------------------------
ALTER TABLE public.online_orders
  ADD COLUMN IF NOT EXISTS storefront_site_id UUID REFERENCES public.storefront_sites(id);
ALTER TABLE public.online_orders DROP CONSTRAINT IF EXISTS online_orders_source_check;
ALTER TABLE public.online_orders
  ADD CONSTRAINT online_orders_source_check CHECK (source IN ('store', 'live', 'site'));
ALTER TABLE public.online_orders DROP CONSTRAINT IF EXISTS online_orders_site_source;
ALTER TABLE public.online_orders
  ADD CONSTRAINT online_orders_site_source CHECK ((source = 'site') = (storefront_site_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_online_orders_site
  ON public.online_orders (storefront_site_id) WHERE storefront_site_id IS NOT NULL;

-- 'site' is written ONLY by storefront_reserve(): never inserted directly,
-- never changed afterwards, always to a live site of the order's own shop.
CREATE OR REPLACE FUNCTION public.online_orders_site_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.source = 'site' OR NEW.storefront_site_id IS NOT NULL THEN
      RAISE EXCEPTION 'online_order_source_frozen' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.source IS NOT DISTINCT FROM OLD.source
     AND NEW.storefront_site_id IS NOT DISTINCT FROM OLD.storefront_site_id THEN
    RETURN NEW;
  END IF;
  IF OLD.source = 'store' AND OLD.storefront_site_id IS NULL
     AND NEW.source = 'site' AND NEW.storefront_site_id IS NOT NULL
     AND current_setting('app.storefront_reserve', true) = 'on'
     AND EXISTS (SELECT 1 FROM storefront_sites s
                  WHERE s.id = NEW.storefront_site_id AND s.tenant_id = NEW.tenant_id AND s.deleted_at IS NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'online_order_source_frozen' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS trg_online_orders_site_guard ON public.online_orders;
CREATE TRIGGER trg_online_orders_site_guard
  BEFORE INSERT OR UPDATE OF source, storefront_site_id ON public.online_orders
  FOR EACH ROW EXECUTE FUNCTION public.online_orders_site_guard();

-- 6. Functions --------------------------------------------------------------------

-- The token check and the rate limit in one call. No row = unknown, revoked,
-- its site deleted, or its shop inactive / deleted. p_limit comes from
-- STOREFRONT_LIMITS (src/lib/storefront/validation.ts).
CREATE OR REPLACE FUNCTION public.storefront_authenticate(p_token_hash TEXT, p_bucket TEXT, p_limit INTEGER)
RETURNS TABLE (o_token_id UUID, o_site_id UUID, o_tenant_id UUID, o_allowed BOOLEAN, o_retry_after INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tok    storefront_tokens%ROWTYPE;
  v_window TIMESTAMPTZ := date_trunc('minute', now());
  v_hits   INTEGER;
BEGIN
  IF p_bucket NOT IN ('read', 'write') OR p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'storefront_bad_bucket' USING ERRCODE = 'P0001';
  END IF;
  SELECT k.* INTO v_tok
    FROM storefront_tokens k
    JOIN storefront_sites s ON s.id = k.site_id AND s.deleted_at IS NULL
    JOIN tenants t ON t.id = k.tenant_id AND t.is_active AND t.deleted_at IS NULL
   WHERE k.token_hash = p_token_hash AND k.revoked_at IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO storefront_rate_windows (token_id, bucket, window_start, hits)
  VALUES (v_tok.id, p_bucket, v_window, 1)
  ON CONFLICT (token_id, bucket, window_start) DO UPDATE SET hits = storefront_rate_windows.hits + 1
  RETURNING hits INTO v_hits;
  DELETE FROM storefront_rate_windows WHERE token_id = v_tok.id AND window_start < v_window - interval '5 minutes';

  IF v_tok.last_used_at IS NULL OR v_tok.last_used_at < now() - interval '1 minute' THEN
    UPDATE storefront_tokens SET last_used_at = now() WHERE id = v_tok.id;
  END IF;

  RETURN QUERY SELECT v_tok.id, v_tok.site_id, v_tok.tenant_id, v_hits <= p_limit,
    CASE WHEN v_hits <= p_limit THEN 0
         ELSE GREATEST(1, ceil(extract(epoch FROM (v_window + interval '1 minute' - now())))::INTEGER) END;
END;
$$;

-- One page of the shop's public catalog (the view IS the gate), newest
-- change first. changed_at = the piece's updated_at or the last time one of
-- its photos / stones was added or removed, so polling updated_since sees
-- photo changes. p_words: catalogSearchLiteral() output (ILIKE-escaped), the
-- store's own search. p_sku: one piece. Keyset: (p_after_at, p_after_sku).
-- serial_number is searched (like the store) and never returned.
CREATE OR REPLACE FUNCTION public.storefront_items_page(
  p_tenant_id UUID, p_sku TEXT, p_category TEXT, p_metal TEXT, p_words TEXT,
  p_min NUMERIC, p_max NUMERIC, p_since TIMESTAMPTZ, p_after_at TIMESTAMPTZ, p_after_sku TEXT, p_limit INTEGER)
RETURNS TABLE (
  o_id UUID, o_sku TEXT, o_description TEXT, o_online_description TEXT, o_category TEXT, o_brand TEXT,
  o_model TEXT, o_metal TEXT, o_karat TEXT, o_weight_grams NUMERIC, o_weight_dwt NUMERIC, o_list_price NUMERIC,
  o_condition TEXT, o_tiktok_url TEXT, o_instagram_url TEXT, o_created_at TIMESTAMPTZ, o_changed_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT x.* FROM (
    SELECT p.id, p.sku, p.description, NULLIF(btrim(p.online_description), ''), p.category::TEXT, p.brand,
           p.model, p.metal::TEXT, p.karat, p.weight_grams, p.weight_dwt, p.list_price,
           p.condition::TEXT, p.tiktok_url, p.instagram_url, p.created_at,
           GREATEST(
             p.updated_at,
             (SELECT max(GREATEST(ph.created_at, COALESCE(ph.deleted_at, ph.created_at)))
                FROM inventory_item_photos ph WHERE ph.item_id = p.id),
             (SELECT max(GREATEST(st.created_at, COALESCE(st.deleted_at, st.created_at)))
                FROM inventory_item_stones st WHERE st.item_id = p.id)
           ) AS changed_at
      FROM public_catalog_items p
     WHERE p.tenant_id = p_tenant_id
       AND (p_sku IS NULL OR p.sku = p_sku)
       AND (p_category IS NULL OR p.category::TEXT = p_category)
       AND (p_metal IS NULL OR p.metal::TEXT = p_metal)
       AND (p_words IS NULL
            OR p.description ILIKE '%' || p_words || '%' OR p.brand ILIKE '%' || p_words || '%'
            OR p.model ILIKE '%' || p_words || '%' OR p.sku ILIKE '%' || p_words || '%'
            OR p.serial_number ILIKE '%' || p_words || '%')
       AND (p_min IS NULL OR p.list_price >= p_min)
       AND (p_max IS NULL OR p.list_price <= p_max)
  ) AS x (id, sku, description, online_description, category, brand, model, metal, karat, weight_grams,
          weight_dwt, list_price, condition, tiktok_url, instagram_url, created_at, changed_at)
  WHERE (p_since IS NULL OR x.changed_at >= p_since)
    AND (p_after_at IS NULL OR x.changed_at < p_after_at OR (x.changed_at = p_after_at AND x.sku > p_after_sku))
  ORDER BY x.changed_at DESC, x.sku ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 201)
$$;

-- The quote for skus: what online_order_reserve() would accept (in the
-- public catalog AND not under its consignment floor), priced by
-- online_order_quote() in id order — the order the reserve uses, so the
-- per-line tax split is the same. Reserves nothing.
CREATE OR REPLACE FUNCTION public.storefront_quote(p_tenant_id UUID, p_skus TEXT[], p_fulfillment TEXT, p_ship_state TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_skus   TEXT[];
  v_ids    UUID[];
  v_prices NUMERIC[];
  v_found  TEXT[];
  v_q      RECORD;
  v_lines  JSONB;
BEGIN
  IF p_fulfillment IS NULL OR p_fulfillment NOT IN ('pickup', 'ship') THEN
    RAISE EXCEPTION 'fulfillment_off' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT btrim(s) ORDER BY btrim(s)) INTO v_skus
    FROM unnest(p_skus) s WHERE s IS NOT NULL AND btrim(s) <> '';
  IF COALESCE(cardinality(v_skus), 0) = 0 OR cardinality(v_skus) > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(i.id ORDER BY i.id), array_agg(i.list_price ORDER BY i.id), array_agg(i.sku ORDER BY i.id)
    INTO v_ids, v_prices, v_found
    FROM public_catalog_items pci
    JOIN inventory_items i ON i.id = pci.id
   WHERE pci.tenant_id = p_tenant_id AND pci.sku = ANY (v_skus)
     AND NOT (i.consignment_min_price IS NOT NULL AND ROUND(i.list_price, 2) < i.consignment_min_price);

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('lines', '[]'::jsonb, 'unavailable', to_jsonb(v_skus),
      'subtotal', 0, 'tax', 0, 'shipping', 0, 'total', 0, 'breakdown', NULL, 'exempt', NULL);
  END IF;

  SELECT * INTO v_q FROM online_order_quote(p_tenant_id, v_prices, p_fulfillment, p_ship_state);

  SELECT jsonb_agg(jsonb_build_object(
           'sku', i.sku, 'description', i.description, 'price', ROUND(i.list_price, 2),
           -- Per line only where the shop's tax lines split it (as the reserve stores it).
           'tax', CASE WHEN v_q.o_breakdown IS NOT NULL THEN v_q.o_line_tax[n.ord] END)
         ORDER BY n.ord)
    INTO v_lines
    FROM unnest(v_ids) WITH ORDINALITY AS n(id, ord)
    JOIN inventory_items i ON i.id = n.id;

  RETURN jsonb_build_object(
    'lines', v_lines,
    'unavailable', to_jsonb(ARRAY(SELECT s FROM unnest(v_skus) s WHERE NOT (s = ANY (v_found)) ORDER BY s)),
    'subtotal', v_q.o_subtotal, 'tax', v_q.o_tax, 'shipping', v_q.o_ship, 'total', v_q.o_total,
    'breakdown', v_q.o_breakdown, 'exempt', v_q.o_exempt);
END;
$$;

-- The website's reserve: skus → pieces, then online_order_reserve() (card)
-- or online_order_reserve_zelle() UNCHANGED, then the order is marked as the
-- site's in the same transaction. A sku that is not a piece of this shop =
-- item_unavailable, like a piece that is not for sale.
CREATE OR REPLACE FUNCTION public.storefront_reserve(
  p_site_id UUID, p_tenant_id UUID, p_skus TEXT[], p_zelle BOOLEAN, p_token TEXT,
  p_name TEXT, p_email TEXT, p_phone TEXT, p_language TEXT, p_fulfillment TEXT,
  p_ship_line1 TEXT, p_ship_line2 TEXT, p_ship_city TEXT, p_ship_state TEXT, p_ship_postal TEXT)
RETURNS TABLE (o_order_id UUID, o_order_number TEXT, o_total NUMERIC, o_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_skus TEXT[];
  v_ids  UUID[];
  v_row  RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storefront_sites s
                  WHERE s.id = p_site_id AND s.tenant_id = p_tenant_id AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'storefront_site_gone' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT btrim(s)) INTO v_skus FROM unnest(p_skus) s WHERE s IS NOT NULL AND btrim(s) <> '';
  IF COALESCE(cardinality(v_skus), 0) = 0 OR cardinality(v_skus) > 10 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(i.id) INTO v_ids
    FROM inventory_items i
   WHERE i.tenant_id = p_tenant_id AND i.sku = ANY (v_skus) AND i.deleted_at IS NULL;
  IF COALESCE(cardinality(v_ids), 0) <> cardinality(v_skus) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = 'P0001';
  END IF;

  IF p_zelle THEN
    SELECT * INTO v_row FROM online_order_reserve_zelle(
      p_tenant_id, v_ids, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
      p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);
  ELSE
    SELECT * INTO v_row FROM online_order_reserve(
      p_tenant_id, v_ids, p_token, p_name, p_email, p_phone, p_language, p_fulfillment,
      p_ship_line1, p_ship_line2, p_ship_city, p_ship_state, p_ship_postal);
  END IF;

  PERFORM set_config('app.storefront_reserve', 'on', true);
  UPDATE online_orders SET source = 'site', storefront_site_id = p_site_id
   WHERE id = v_row.o_order_id AND tenant_id = p_tenant_id;
  PERFORM set_config('app.storefront_reserve', 'off', true);

  RETURN QUERY SELECT v_row.o_order_id, v_row.o_order_number, v_row.o_total, v_row.o_expires_at;
END;
$$;

-- Idempotency-Key, atomically. o_state:
--   new          go ahead (the row is yours, pending)
--   replay       same body, answered before: o_status + o_body
--   conflict     same key, different body
--   in_progress  the first try is still running (or died AFTER reserving)
-- A pending row older than 2 minutes whose order does not exist died before
-- reserving: it is taken over (new). Rows older than 24 h are deleted here.
CREATE OR REPLACE FUNCTION public.storefront_idem_claim(p_site_id UUID, p_key TEXT, p_hash TEXT, p_order_token TEXT)
RETURNS TABLE (o_state TEXT, o_status INTEGER, o_body JSONB)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row storefront_idempotency%ROWTYPE;
BEGIN
  DELETE FROM storefront_idempotency WHERE site_id = p_site_id AND created_at < now() - interval '24 hours';

  INSERT INTO storefront_idempotency (site_id, idem_key, request_hash, order_token)
  VALUES (p_site_id, p_key, p_hash, p_order_token)
  ON CONFLICT (site_id, idem_key) DO NOTHING;
  IF FOUND THEN
    RETURN QUERY SELECT 'new'::TEXT, NULL::INTEGER, NULL::JSONB;
    RETURN;
  END IF;

  SELECT * INTO v_row FROM storefront_idempotency
   WHERE site_id = p_site_id AND idem_key = p_key FOR UPDATE;
  IF v_row.request_hash <> p_hash THEN
    RETURN QUERY SELECT 'conflict'::TEXT, NULL::INTEGER, NULL::JSONB;
  ELSIF v_row.state = 'done' THEN
    RETURN QUERY SELECT 'replay'::TEXT, v_row.response_status, v_row.response_body;
  ELSIF v_row.created_at > now() - interval '2 minutes'
        OR EXISTS (SELECT 1 FROM online_orders o WHERE o.public_token = v_row.order_token) THEN
    RETURN QUERY SELECT 'in_progress'::TEXT, NULL::INTEGER, NULL::JSONB;
  ELSE
    UPDATE storefront_idempotency SET created_at = now(), order_token = p_order_token
     WHERE site_id = p_site_id AND idem_key = p_key;
    RETURN QUERY SELECT 'new'::TEXT, NULL::INTEGER, NULL::JSONB;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.storefront_idem_finish(p_site_id UUID, p_key TEXT, p_status INTEGER, p_body JSONB)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE storefront_idempotency
     SET state = 'done', response_status = p_status, response_body = p_body
   WHERE site_id = p_site_id AND idem_key = p_key AND state = 'pending'
$$;

-- A 5xx answer is not kept: the same key may be tried again.
CREATE OR REPLACE FUNCTION public.storefront_idem_release(p_site_id UUID, p_key TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM storefront_idempotency WHERE site_id = p_site_id AND idem_key = p_key AND state = 'pending'
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_hosts_ok(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_template_ok(TEXT, TEXT[], TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_sites_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tokens_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.online_orders_site_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_authenticate(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_claim(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_finish(UUID, TEXT, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_idem_release(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_hosts_ok(TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_template_ok(TEXT, TEXT[], TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_authenticate(TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_items_page(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_quote(UUID, TEXT[], TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_reserve(UUID, UUID, TEXT[], BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_claim(UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_finish(UUID, TEXT, INTEGER, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_idem_release(UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Dry run** — in the scratch folder, make `0252-dry.sql` = the patch WITHOUT its last line (`NOTIFY pgrst…`), then this block. (If a statement of THIS block is refused for a reason that is not what it tests, fix the block, not the patch, and report it.)

```sql
DO $$
DECLARE
  v_t UUID; v_u UUID; v_piece RECORD; v_site UUID; v_tok UUID; v_r RECORD; v_c RECORD; v_q JSONB; v_ref RECORD;
  v_order RECORD; v_last RECORD; v_skus1 TEXT[]; v_skus2 TEXT[];
  v_token TEXT := 'dryrun' || replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
  locked BOOLEAN; fns_locked BOOLEAN; hosts_check BOOLEAN := FALSE; template_check BOOLEAN := FALSE;
  auth_ok BOOLEAN; rate_ok BOOLEAN; token_frozen BOOLEAN := FALSE; token_no_delete BOOLEAN := FALSE;
  revoked_gone BOOLEAN; revoke_once BOOLEAN := FALSE;
  quote_same BOOLEAN; quote_unavailable BOOLEAN; page_one BOOLEAN; page_keyset BOOLEAN;
  idem_new BOOLEAN; idem_busy BOOLEAN; idem_conflict BOOLEAN; idem_replay BOOLEAN; idem_take_over BOOLEAN;
  reserve_site BOOLEAN; reserve_unknown BOOLEAN := FALSE; reserve_wrong_tenant BOOLEAN := FALSE;
  source_frozen BOOLEAN := FALSE; insert_site_refused BOOLEAN := FALSE;
BEGIN
  -- A shop with online checkout + pickup on, its owner, its cheapest public piece with no consignment floor.
  SELECT ps.tenant_id INTO v_t FROM public_store_settings ps
   WHERE ps.checkout_enabled AND ps.pickup_enabled
     AND EXISTS (SELECT 1 FROM public_catalog_items p WHERE p.tenant_id = ps.tenant_id)
   LIMIT 1;
  SELECT ut.user_id INTO v_u FROM user_tenants ut
   WHERE ut.tenant_id = v_t AND ut.role = 'owner' AND ut.is_active LIMIT 1;
  SELECT p.id, p.sku, p.list_price INTO v_piece
    FROM public_catalog_items p JOIN inventory_items i ON i.id = p.id
   WHERE p.tenant_id = v_t AND i.consignment_min_price IS NULL
   ORDER BY p.list_price ASC LIMIT 1;
  IF v_t IS NULL OR v_u IS NULL OR v_piece.id IS NULL THEN
    RAISE EXCEPTION 'DRY RUN SETUP: no shop with online checkout + pickup, or no owner, or no public piece';
  END IF;

  -- RLS on, no policy, nothing granted to a sign-in; no function a sign-in can run.
  SELECT bool_and(c.relrowsecurity
                  AND NOT EXISTS (SELECT 1 FROM pg_policies pp WHERE pp.schemaname = 'public' AND pp.tablename = c.relname)
                  AND NOT has_table_privilege('authenticated', c.oid, 'SELECT')
                  AND NOT has_table_privilege('anon', c.oid, 'SELECT'))
    INTO locked FROM pg_class c
   WHERE c.oid IN ('public.storefront_sites'::regclass, 'public.storefront_tokens'::regclass,
                   'public.storefront_idempotency'::regclass, 'public.storefront_rate_windows'::regclass);
  SELECT bool_and(NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
                  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE'))
    INTO fns_locked FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND (p.proname LIKE 'storefront\_%' OR p.proname = 'online_orders_site_guard');

  -- Hosts and templates are checked by the database too.
  BEGIN
    INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, created_by)
    VALUES (v_t, 'Dry', ARRAY['Bad Host'], 'https://dry.example.com/order/{token}', v_u);
  EXCEPTION WHEN check_violation THEN hosts_check := TRUE; END;
  BEGIN
    INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, created_by)
    VALUES (v_t, 'Dry', ARRAY['dry.example.com'], 'https://elsewhere.example.org/order/{token}', v_u);
  EXCEPTION WHEN check_violation THEN template_check := TRUE; END;

  INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, product_page_template, created_by)
  VALUES (v_t, 'Dry run site', ARRAY['dry.example.com', 'www.dry.example.com'],
          'https://dry.example.com/order/{token}', 'https://www.dry.example.com/p/{sku}', v_u)
  RETURNING id INTO v_site;
  INSERT INTO storefront_tokens (tenant_id, site_id, token_hash, token_hint, created_by)
  VALUES (v_t, v_site, repeat('ab', 32), 'abcd', v_u) RETURNING id INTO v_tok;

  -- Token + rate limit (limit 2): now() is fixed inside a transaction, so all three are in one window.
  SELECT * INTO v_r FROM storefront_authenticate(repeat('ab', 32), 'write', 2);
  auth_ok := v_r.o_token_id = v_tok AND v_r.o_site_id = v_site AND v_r.o_tenant_id = v_t AND v_r.o_allowed;
  PERFORM storefront_authenticate(repeat('ab', 32), 'write', 2);
  SELECT * INTO v_r FROM storefront_authenticate(repeat('ab', 32), 'write', 2);
  rate_ok := NOT v_r.o_allowed AND v_r.o_retry_after BETWEEN 1 AND 60;

  BEGIN
    UPDATE storefront_tokens SET token_hash = repeat('cd', 32) WHERE id = v_tok;
  EXCEPTION WHEN OTHERS THEN token_frozen := (SQLERRM = 'storefront_token_frozen'); END;
  BEGIN
    DELETE FROM storefront_tokens WHERE id = v_tok;
  EXCEPTION WHEN OTHERS THEN token_no_delete := (SQLERRM = 'storefront_token_no_delete'); END;
  UPDATE storefront_tokens SET revoked_by = v_u WHERE id = v_tok;
  revoked_gone := NOT EXISTS (SELECT 1 FROM storefront_authenticate(repeat('ab', 32), 'read', 600));
  BEGIN
    UPDATE storefront_tokens SET revoked_by = NULL WHERE id = v_tok;
  EXCEPTION WHEN OTHERS THEN revoke_once := (SQLERRM = 'storefront_token_revoked'); END;

  -- The quote = online_order_quote() on the same price; an unknown sku is listed, not an error.
  v_q := storefront_quote(v_t, ARRAY[v_piece.sku, 'DRY-NO-SUCH-SKU'], 'pickup', NULL);
  SELECT * INTO v_ref FROM online_order_quote(v_t, ARRAY[v_piece.list_price], 'pickup', NULL);
  quote_same := (v_q->>'total')::NUMERIC = v_ref.o_total AND (v_q->>'tax')::NUMERIC = v_ref.o_tax
                AND jsonb_array_length(v_q->'lines') = 1 AND v_q->'lines'->0->>'sku' = v_piece.sku;
  quote_unavailable := v_q->'unavailable' = '["DRY-NO-SUCH-SKU"]'::JSONB;

  -- One piece by sku; keyset pages never overlap.
  page_one := (SELECT count(*) FROM storefront_items_page(v_t, v_piece.sku, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50)) = 1
          AND (SELECT count(*) FROM storefront_items_page(v_t, 'DRY-NO-SUCH-SKU', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50)) = 0;
  SELECT array_agg(o_sku) INTO v_skus1
    FROM storefront_items_page(v_t, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 2);
  SELECT o_changed_at, o_sku INTO v_last
    FROM storefront_items_page(v_t, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 2)
   ORDER BY o_changed_at ASC, o_sku DESC LIMIT 1;
  SELECT array_agg(o_sku) INTO v_skus2
    FROM storefront_items_page(v_t, NULL, NULL, NULL, NULL, NULL, NULL, NULL, v_last.o_changed_at, v_last.o_sku, 2);
  page_keyset := cardinality(v_skus1) = 2 AND cardinality(v_skus2) >= 1 AND NOT (v_skus2 && v_skus1);

  -- Idempotency.
  SELECT * INTO v_c FROM storefront_idem_claim(v_site, 'dry-key-0001', repeat('1', 64), v_token || 'i1');
  idem_new := v_c.o_state = 'new';
  SELECT * INTO v_c FROM storefront_idem_claim(v_site, 'dry-key-0001', repeat('1', 64), v_token || 'i2');
  idem_busy := v_c.o_state = 'in_progress';
  SELECT * INTO v_c FROM storefront_idem_claim(v_site, 'dry-key-0001', repeat('2', 64), v_token || 'i3');
  idem_conflict := v_c.o_state = 'conflict';
  PERFORM storefront_idem_finish(v_site, 'dry-key-0001', 201, '{"order_token":"dry"}'::JSONB);
  SELECT * INTO v_c FROM storefront_idem_claim(v_site, 'dry-key-0001', repeat('1', 64), v_token || 'i4');
  idem_replay := v_c.o_state = 'replay' AND v_c.o_status = 201 AND v_c.o_body->>'order_token' = 'dry';
  INSERT INTO storefront_idempotency (site_id, idem_key, request_hash, order_token, created_at)
  VALUES (v_site, 'dry-key-0002', repeat('3', 64), v_token || 'dead', now() - interval '3 minutes');
  SELECT * INTO v_c FROM storefront_idem_claim(v_site, 'dry-key-0002', repeat('3', 64), v_token || 'i5');
  idem_take_over := v_c.o_state = 'new';

  -- The reserve: the same reserve, the order marked as the site's, the piece held for it.
  SELECT * INTO v_order FROM storefront_reserve(v_site, v_t, ARRAY[v_piece.sku], FALSE, v_token,
    'Dry Run', 'dry-run@example.com', NULL, 'en', 'pickup', NULL, NULL, NULL, NULL, NULL);
  SELECT o.source = 'site' AND o.storefront_site_id = v_site AND o.total = v_ref.o_total
         AND (SELECT i.reserved_order_id FROM inventory_items i WHERE i.id = v_piece.id) = o.id
    INTO reserve_site FROM online_orders o WHERE o.id = v_order.o_order_id;
  BEGIN
    PERFORM storefront_reserve(v_site, v_t, ARRAY['DRY-NO-SUCH-SKU'], FALSE, v_token || 'x',
      'Dry Run', 'dry-run2@example.com', NULL, 'en', 'pickup', NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN reserve_unknown := (SQLERRM = 'item_unavailable'); END;
  BEGIN
    PERFORM storefront_reserve(v_site, gen_random_uuid(), ARRAY[v_piece.sku], FALSE, v_token || 'y',
      'Dry Run', 'dry-run3@example.com', NULL, 'en', 'pickup', NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN reserve_wrong_tenant := (SQLERRM = 'storefront_site_gone'); END;
  BEGIN
    UPDATE online_orders SET source = 'store', storefront_site_id = NULL WHERE id = v_order.o_order_id;
  EXCEPTION WHEN OTHERS THEN source_frozen := (SQLERRM = 'online_order_source_frozen'); END;
  BEGIN
    INSERT INTO online_orders (tenant_id, order_number, public_token, source, storefront_site_id)
    VALUES (v_t, 'DRY-1', v_token || 'z', 'site', v_site);
  EXCEPTION WHEN OTHERS THEN insert_site_refused := (SQLERRM = 'online_order_source_frozen'); END;

  RAISE EXCEPTION 'DRY RUN: locked=% fns_locked=% hosts_check=% template_check=% auth_ok=% rate_ok=% token_frozen=% token_no_delete=% revoked_gone=% revoke_once=% quote_same=% quote_unavailable=% page_one=% page_keyset=% idem_new=% idem_busy=% idem_conflict=% idem_replay=% idem_take_over=% reserve_site=% reserve_unknown=% reserve_wrong_tenant=% source_frozen=% insert_site_refused=%',
    locked, fns_locked, hosts_check, template_check, auth_ok, rate_ok, token_frozen, token_no_delete,
    revoked_gone, revoke_once, quote_same, quote_unavailable, page_one, page_keyset,
    idem_new, idem_busy, idem_conflict, idem_replay, idem_take_over,
    reserve_site, reserve_unknown, reserve_wrong_tenant, source_frozen, insert_site_refused;
END $$;
```

Run (when the store is quiet): `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/956671820174/scratchpad/0252-dry.sql"`

Expected: HTTP 400 whose message is exactly
`DRY RUN: locked=t fns_locked=t hosts_check=t template_check=t auth_ok=t rate_ok=t token_frozen=t token_no_delete=t revoked_gone=t revoke_once=t quote_same=t quote_unavailable=t page_one=t page_keyset=t idem_new=t idem_busy=t idem_conflict=t idem_replay=t idem_take_over=t reserve_site=t reserve_unknown=t reserve_wrong_tenant=t source_frozen=t insert_site_refused=t`

Every flag must be `t`; an `f` (or empty) is a defect in the patch — fix the patch, re-run. Then confirm with a read-only SELECT that nothing stayed: `SELECT to_regclass('public.storefront_sites')` is NULL, no `online_orders` row with `contact_email LIKE 'dry-run%'`, the piece's `reserved_order_id` is NULL.

- [ ] **Step 5: Apply and regenerate** (at a quiet moment)

```bash
node scripts/apply-migration.mjs patches/0252-storefront-api.sql
npm run db:types
```

Expected: HTTP 201; `src/types/database.ts` gains the four tables, `online_orders.storefront_site_id`, and the nine `storefront_*` functions (+ `online_orders_site_guard`). Confirm with a read-only SELECT: the four tables have `relrowsecurity` and 0 policies; `SELECT count(*) FROM online_orders WHERE source NOT IN ('store','live')` is 0.

- [ ] **Step 6: Type check and commit**

```bash
npm run typecheck
git add patches/0252-storefront-api.sql src/types/database.ts
git commit -m "Storefront API v1 phase A: sites, tokens, the website's reserve (patches 0252)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: typecheck exit 0.

---

### Task A2: Tokens, money, cursor (pure)

**Files:**
- Create: `src/lib/storefront/tokens.ts`, `src/lib/storefront/money.ts`, `src/lib/storefront/cursor.ts`
- Test: `src/lib/storefront/tokens.test.ts`, `src/lib/storefront/money.test.ts`, `src/lib/storefront/cursor.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/lib/storefront/tokens.test.ts`:

```ts
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { TOKEN_PREFIX, bearerToken, hashStorefrontToken, makeStorefrontToken } from './tokens'

describe('makeStorefrontToken', () => {
  it('makes sf_live_ + 43 base64url characters, its SHA-256 and its last 4', () => {
    const t = makeStorefrontToken()
    expect(t.token).toMatch(/^sf_live_[A-Za-z0-9_-]{43}$/)
    expect(t.hash).toBe(createHash('sha256').update(t.token).digest('hex'))
    expect(t.hint).toBe(t.token.slice(-4))
    expect(t.token.startsWith(TOKEN_PREFIX)).toBe(true)
  })
  it('never makes the same token twice', () => {
    expect(makeStorefrontToken().token).not.toBe(makeStorefrontToken().token)
  })
})

describe('hashStorefrontToken', () => {
  it('is the lowercase hex SHA-256 of the whole token', () => {
    expect(hashStorefrontToken('sf_live_x')).toMatch(/^[0-9a-f]{64}$/)
    expect(hashStorefrontToken('sf_live_x')).toBe(hashStorefrontToken('sf_live_x'))
    expect(hashStorefrontToken('sf_live_x')).not.toBe(hashStorefrontToken('sf_live_y'))
  })
})

describe('bearerToken', () => {
  const good = 'sf_live_' + 'a'.repeat(43)
  it('reads a well-formed Authorization header', () => {
    expect(bearerToken(`Bearer ${good}`)).toBe(good)
    expect(bearerToken(`bearer   ${good}`)).toBe(good)
  })
  it('refuses anything else', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('')).toBeNull()
    expect(bearerToken(good)).toBeNull()
    expect(bearerToken(`Basic ${good}`)).toBeNull()
    expect(bearerToken(`Bearer sf_test_${'a'.repeat(43)}`)).toBeNull()
    expect(bearerToken(`Bearer ${good}x`)).toBeNull()
    expect(bearerToken(`Bearer ${good} extra`)).toBeNull()
  })
})
```

`src/lib/storefront/money.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { dec4, dec4OrNull } from './money'

describe('dec4', () => {
  it('prints four decimals from numbers and numeric strings', () => {
    expect(dec4(1250)).toBe('1250.0000')
    expect(dec4(93.75)).toBe('93.7500')
    expect(dec4('93.7500')).toBe('93.7500')
    expect(dec4('0.1')).toBe('0.1000')
    expect(dec4(0)).toBe('0.0000')
    expect(dec4(3.2101)).toBe('3.2101')
    expect(dec4(-5.5)).toBe('-5.5000')
  })
  it('rounds float noise to the ten-thousandth', () => {
    expect(dec4(0.1 + 0.2)).toBe('0.3000')
    expect(dec4(1.23456)).toBe('1.2346')
  })
  it('refuses what is not a number', () => {
    expect(() => dec4('abc')).toThrow()
    expect(() => dec4(Number.NaN)).toThrow()
    expect(() => dec4(Number.POSITIVE_INFINITY)).toThrow()
  })
})

describe('dec4OrNull', () => {
  it('keeps null as null', () => {
    expect(dec4OrNull(null)).toBeNull()
    expect(dec4OrNull(undefined)).toBeNull()
    expect(dec4OrNull('2')).toBe('2.0000')
  })
})
```

`src/lib/storefront/cursor.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { decodeCursor, encodeCursor } from './cursor'

describe('items cursor', () => {
  it('round-trips the database moment (microseconds kept) and the sku', () => {
    const c = { at: '2026-12-15T14:03:11.204123+00:00', sku: 'INV-004512' }
    const raw = encodeCursor(c)
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeCursor(raw)).toEqual(c)
  })
  it('refuses anything it did not make', () => {
    expect(decodeCursor(undefined)).toBeNull()
    expect(decodeCursor('')).toBeNull()
    expect(decodeCursor('not-base64-json')).toBeNull()
    expect(decodeCursor(Buffer.from('["x","a"]').toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from('["2026-12-15T00:00:00Z",""]').toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from('{"at":"2026-12-15T00:00:00Z"}').toString('base64url'))).toBeNull()
    expect(decodeCursor('a'.repeat(401))).toBeNull()
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/storefront`
Expected: FAIL — `Cannot find module './tokens'` (and money, cursor).

- [ ] **Step 3: Write the three files**

`src/lib/storefront/tokens.ts`:

```ts
/**
 * Storefront API tokens (patches/0252). Pure.
 *
 * A token is `sf_live_` + 43 base64url characters (32 random bytes). It is
 * shown to the owner ONCE; the database keeps only its SHA-256 (hex) and its
 * last 4 characters. A request carries it as `Authorization: Bearer <token>`.
 */

import { createHash, randomBytes } from 'node:crypto'

export const TOKEN_PREFIX = 'sf_live_'
const TOKEN_RE = /^sf_live_[A-Za-z0-9_-]{43}$/

export function hashStorefrontToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function makeStorefrontToken(): { token: string; hash: string; hint: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
  return { token, hash: hashStorefrontToken(token), hint: token.slice(-4) }
}

/** The token of a well-formed `Bearer sf_live_…` header, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer +(\S+)$/i.exec((header ?? '').trim())
  return m && TOKEN_RE.test(m[1]) ? m[1] : null
}
```

`src/lib/storefront/money.ts`:

```ts
/**
 * Money (and weights, carats, rates) as the Storefront API sends them: a
 * string with four decimals, "1250.0000" — never a float on the wire
 * (rule 11). Pure. The value is the database's; this only prints it.
 */

export function dec4(v: number | string): string {
  const n = typeof v === 'number' ? v : Number(String(v).trim())
  if (typeof v === 'string' && String(v).trim() === '') throw new Error('not_a_number')
  if (!Number.isFinite(n)) throw new Error(`not_a_number: ${String(v)}`)
  const units = Math.round(n * 10_000)
  if (!Number.isSafeInteger(units)) throw new Error(`too_large: ${String(v)}`)
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  return `${sign}${Math.floor(abs / 10_000)}.${String(abs % 10_000).padStart(4, '0')}`
}

export function dec4OrNull(v: number | string | null | undefined): string | null {
  return v == null ? null : dec4(v)
}
```

`src/lib/storefront/cursor.ts`:

```ts
/**
 * The opaque cursor of GET /items: the last row's changed_at AS THE DATABASE
 * PRINTED IT (microseconds kept — a millisecond JS Date would skip or repeat
 * rows) and its sku, base64url JSON. Pure.
 */

export type ItemsCursor = { at: string; sku: string }

export function encodeCursor(c: ItemsCursor): string {
  return Buffer.from(JSON.stringify([c.at, c.sku]), 'utf8').toString('base64url')
}

export function decodeCursor(raw: string | null | undefined): ItemsCursor | null {
  if (!raw || raw.length > 400 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null
  try {
    const v: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (
      Array.isArray(v) && v.length === 2 &&
      typeof v[0] === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v[0]) && !Number.isNaN(Date.parse(v[0])) &&
      typeof v[1] === 'string' && v[1].length >= 1 && v[1].length <= 100
    ) {
      return { at: v[0], sku: v[1] }
    }
  } catch {
    /* not ours */
  }
  return null
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/storefront`
Expected: PASS (3 files).

- [ ] **Step 5: Lint, type check, commit**

```bash
npx eslint src/lib/storefront
npm run typecheck
git add src/lib/storefront/tokens.ts src/lib/storefront/tokens.test.ts src/lib/storefront/money.ts src/lib/storefront/money.test.ts src/lib/storefront/cursor.ts src/lib/storefront/cursor.test.ts
git commit -m "Storefront API v1 phase A: tokens, four-decimal money, the items cursor

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A3: Errors, validation, sites (pure)

**Files:**
- Create: `src/lib/storefront/errors.ts`, `src/lib/storefront/validation.ts`, `src/lib/storefront/sites.ts`
- Test: `src/lib/storefront/errors.test.ts`, `src/lib/storefront/validation.test.ts`, `src/lib/storefront/sites.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/lib/storefront/errors.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { ORDER_ERRORS } from '@/lib/store/orders-errors'
import { STOREFRONT_ERRORS, errorBody, fromOrderError, sfError, sfJson } from './errors'

describe('STOREFRONT_ERRORS', () => {
  it('has the contract statuses', () => {
    expect(STOREFRONT_ERRORS.unauthorized).toBe(401)
    expect(STOREFRONT_ERRORS.catalog_off).toBe(403)
    expect(STOREFRONT_ERRORS.not_found).toBe(404)
    expect(STOREFRONT_ERRORS.item_unavailable).toBe(409)
    expect(STOREFRONT_ERRORS.idempotency_in_progress).toBe(409)
    expect(STOREFRONT_ERRORS.invalid).toBe(422)
    expect(STOREFRONT_ERRORS.bad_return_url).toBe(422)
    expect(STOREFRONT_ERRORS.rate_limited).toBe(429)
    expect(STOREFRONT_ERRORS.stripe_not_connected).toBe(503)
    expect(STOREFRONT_ERRORS.generic).toBe(500)
  })
  it('maps every checkout refusal Sol already has', () => {
    for (const e of [...ORDER_ERRORS, 'generic', 'zelle_off'] as const) {
      expect(STOREFRONT_ERRORS[fromOrderError(e)]).toBeGreaterThanOrEqual(400)
      expect(fromOrderError(e)).toBe(e)
    }
  })
})

describe('responses', () => {
  it('error body: code, English message, and only the extras given', () => {
    expect(errorBody('item_unavailable', { skus: ['A'] })).toEqual({
      error: 'item_unavailable',
      message: expect.any(String),
      skus: ['A'],
    })
    expect(Object.keys(errorBody('generic'))).toEqual(['error', 'message'])
  })
  it('every answer carries X-Request-Id, no-store, and never a CORS header', async () => {
    const r = sfError('rate_limited', 'req-1', undefined, { 'Retry-After': '12' })
    expect(r.status).toBe(429)
    expect(r.headers.get('x-request-id')).toBe('req-1')
    expect(r.headers.get('retry-after')).toBe('12')
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(r.headers.get('access-control-allow-origin')).toBeNull()
    expect(await r.json()).toMatchObject({ error: 'rate_limited' })
    const ok = sfJson({ a: 1 }, { requestId: 'req-2', status: 201 })
    expect(ok.status).toBe(201)
    expect(ok.headers.get('content-type')).toMatch(/application\/json/)
  })
})
```

`src/lib/storefront/validation.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  IDEMPOTENCY_KEY_RE,
  STOREFRONT_LIMITS,
  canonicalJson,
  firstIssueField,
  itemsQuerySchema,
  requestFingerprint,
  storefrontCheckoutSchema,
  storefrontQuoteSchema,
  uniqueSkus,
} from './validation'

const checkout = {
  skus: ['INV-1'],
  contact: { name: 'Ana Diaz', email: 'ANA@Example.com', phone: '+18135550100' },
  language: 'es',
  fulfillment: 'pickup',
  payment: 'card',
  return_url: 'https://eddysjewelers.com/order/{token}',
}

describe('limits', () => {
  it('are the contract numbers', () => {
    expect(STOREFRONT_LIMITS).toMatchObject({ read: 600, write: 30, itemsDefault: 50, itemsMax: 200, skusMax: 10 })
  })
})

describe('itemsQuerySchema', () => {
  it('takes the contract filters and defaults the limit', () => {
    const v = itemsQuerySchema.parse({ category: 'ring', metal: 'gold', q: '14k', min_price: '100', max_price: '2500.50', updated_since: '2026-12-15T14:03:11.204Z' })
    expect(v.limit).toBe(50)
    expect(v.category).toBe('ring')
  })
  it('refuses a bad category, a limit over 200, a float-looking price, a date without time', () => {
    expect(itemsQuerySchema.safeParse({ category: 'boat' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ limit: '201' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ min_price: '1e3' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ updated_since: '2026-12-15' }).success).toBe(false)
  })
})

describe('storefrontQuoteSchema', () => {
  it('needs ship_to when shipping', () => {
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'ship' }).success).toBe(false)
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'ship', ship_to: { state: 'fl', postal: '33602' } }).success).toBe(true)
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'pickup' }).success).toBe(true)
  })
})

describe('storefrontCheckoutSchema', () => {
  it('cleans the contact', () => {
    const v = storefrontCheckoutSchema.parse(checkout)
    expect(v.contact.email).toBe('ana@example.com')
    expect(v.language).toBe('es')
  })
  it('needs an address when shipping and says which field', () => {
    const r = storefrontCheckoutSchema.safeParse({ ...checkout, fulfillment: 'ship' })
    expect(r.success).toBe(false)
    if (!r.success) expect(firstIssueField(r.error)).toBe('address')
  })
  it('refuses an unknown payment', () => {
    expect(storefrontCheckoutSchema.safeParse({ ...checkout, payment: 'cash' }).success).toBe(false)
  })
})

describe('uniqueSkus', () => {
  it('trims and drops repeats, keeping the first order', () => {
    expect(uniqueSkus([' A ', 'B', 'A'])).toEqual(['A', 'B'])
  })
})

describe('fingerprint', () => {
  it('does not depend on key order', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: null, c: 'x' }] })).toBe('{"a":[2,{"c":"x","d":null}],"b":1}')
    expect(requestFingerprint({ a: 1, b: 2 })).toBe(requestFingerprint({ b: 2, a: 1 }))
    expect(requestFingerprint({ a: 1 })).not.toBe(requestFingerprint({ a: 2 }))
    expect(requestFingerprint({ a: 1 })).toMatch(/^[0-9a-f]{64}$/)
  })
  it('leaves undefined keys out, like JSON', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}')
  })
})

describe('IDEMPOTENCY_KEY_RE', () => {
  it('takes a UUID, refuses short or odd keys', () => {
    expect(IDEMPOTENCY_KEY_RE.test('3f2c9c8e-6f1b-4c49-9a55-1d2f0c2b7e10')).toBe(true)
    expect(IDEMPOTENCY_KEY_RE.test('short')).toBe(false)
    expect(IDEMPOTENCY_KEY_RE.test('has space in it')).toBe(false)
  })
})
```

`src/lib/storefront/sites.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  checkReturnUrl,
  cleanSiteInput,
  fillToken,
  orderLinkFor,
  productPageUrl,
  returnUrls,
} from './sites'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: undefined }
const hosts = ['eddysjewelers.com', 'www.eddysjewelers.com']

describe('cleanSiteInput', () => {
  const raw = {
    name: ' Eddy site ',
    hosts: 'EddysJewelers.com, www.eddysjewelers.com\nwww.eddysjewelers.com',
    orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
    productPageTemplate: 'https://www.eddysjewelers.com/p/{sku}',
  }
  it('cleans a good site', () => {
    expect(cleanSiteInput(raw, env)).toEqual({
      ok: true,
      value: {
        name: 'Eddy site',
        hosts,
        orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
        productPageTemplate: 'https://www.eddysjewelers.com/p/{sku}',
      },
    })
  })
  it('an empty product template is none', () => {
    const r = cleanSiteInput({ ...raw, productPageTemplate: '  ' }, env)
    expect(r.ok && r.value.productPageTemplate).toBeNull()
  })
  it('refuses what the database would refuse', () => {
    expect(cleanSiteInput({ ...raw, name: ' ' }, env)).toEqual({ ok: false, error: 'name_required' })
    expect(cleanSiteInput({ ...raw, hosts: 'not a host' }, env)).toEqual({ ok: false, error: 'bad_hosts' })
    expect(cleanSiteInput({ ...raw, hosts: 'a.com b.com c.com d.com e.com f.com' }, env)).toEqual({ ok: false, error: 'bad_hosts' })
    expect(cleanSiteInput({ ...raw, hosts: 'app.soljewelrysuite.com' }, env)).toEqual({ ok: false, error: 'app_host' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://other.com/order/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'http://eddysjewelers.com/order/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://eddysjewelers.com/order/' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://eddysjewelers.com/{token}/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, productPageTemplate: 'https://eddysjewelers.com/p/item' }, env)).toEqual({ ok: false, error: 'bad_product_template' })
  })
})

describe('checkReturnUrl', () => {
  it('takes https on a registered host with {token} once', () => {
    expect(checkReturnUrl('https://eddysjewelers.com/order/{token}', hosts)).toBe('https://eddysjewelers.com/order/{token}')
    expect(checkReturnUrl('https://www.eddysjewelers.com/o?t={token}&x=1', hosts)).toBe('https://www.eddysjewelers.com/o?t={token}&x=1')
  })
  it('refuses another host, a port, user info, a fragment, http, or no {token}', () => {
    expect(checkReturnUrl('https://evil.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com.evil.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com:8443/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://x@eddysjewelers.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com/order/{token}#top', hosts)).toBeNull()
    expect(checkReturnUrl('http://eddysjewelers.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com/order/', hosts)).toBeNull()
    expect(checkReturnUrl('javascript:alert(1)//{token}', hosts)).toBeNull()
  })
})

describe('links', () => {
  it('fills the token and adds paid / cancelled', () => {
    const filled = fillToken('https://eddysjewelers.com/order/{token}', 'abc_DEF-123')
    expect(filled).toBe('https://eddysjewelers.com/order/abc_DEF-123')
    expect(returnUrls(filled)).toEqual({
      success: 'https://eddysjewelers.com/order/abc_DEF-123?paid=1',
      cancel: 'https://eddysjewelers.com/order/abc_DEF-123?cancelled=1',
    })
    expect(returnUrls('https://eddysjewelers.com/o?t=abc').success).toBe('https://eddysjewelers.com/o?t=abc&paid=1')
  })
  it('a product link encodes the sku', () => {
    expect(productPageUrl('https://eddysjewelers.com/p/{sku}', 'INV 1/2')).toBe('https://eddysjewelers.com/p/INV%201%2F2')
  })
  it('an order message links to the site while it has one, else to Sol', () => {
    expect(orderLinkFor({ solLink: 'https://app/s/eddys/order/T', siteTemplate: 'https://e.com/order/{token}', token: 'T' })).toBe('https://e.com/order/T')
    expect(orderLinkFor({ solLink: 'https://app/s/eddys/order/T', siteTemplate: null, token: 'T' })).toBe('https://app/s/eddys/order/T')
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/storefront`
Expected: FAIL — `Cannot find module './errors'` (and validation, sites).

- [ ] **Step 3: Write `src/lib/storefront/errors.ts`**

```ts
/**
 * The Storefront API's error codes and HTTP statuses (contract section 5),
 * and its JSON answers. Pure.
 *
 * `message` is English for the WEBSITE's logs — never shown to a person in
 * Sol, so it is not in the dictionary. Never put a database or Stripe error
 * text in it.
 */

import type { OrderError } from '@/lib/store/orders-errors'

export const STOREFRONT_ERRORS = {
  unauthorized: 401,
  catalog_off: 403,
  checkout_off: 403,
  fulfillment_off: 403,
  zelle_off: 403,
  not_found: 404,
  item_unavailable: 409,
  too_many_pending: 409,
  idempotency_conflict: 409,
  idempotency_in_progress: 409,
  not_pending: 409,
  invalid: 422,
  too_many_items: 422,
  order_over_limit: 422,
  cannot_checkout: 422,
  bad_return_url: 422,
  rate_limited: 429,
  generic: 500,
  stripe_not_connected: 503,
} as const

export type StorefrontErrorCode = keyof typeof STOREFRONT_ERRORS

const MESSAGES: Record<StorefrontErrorCode, string> = {
  unauthorized: 'Missing, wrong or revoked token.',
  catalog_off: "The shop's public catalog is off.",
  checkout_off: 'The shop does not take online orders right now.',
  fulfillment_off: 'The shop does not offer that delivery.',
  zelle_off: 'The shop does not take Zelle.',
  not_found: 'Not found in this shop.',
  item_unavailable: 'A piece is no longer available.',
  too_many_pending: 'Too many unpaid orders for this shopper.',
  idempotency_conflict: 'This Idempotency-Key was used with a different body.',
  idempotency_in_progress: 'A request with this Idempotency-Key is still running. Retry after Retry-After seconds.',
  not_pending: 'The order is not waiting for payment.',
  invalid: 'The request is not in the expected shape.',
  too_many_items: 'An order takes 1 to 10 pieces.',
  order_over_limit: "The total is over the shop's online order limit.",
  cannot_checkout: 'This shopper cannot check out online. Ask them to call the store.',
  bad_return_url: 'return_url must be https on a registered host and contain {token} once.',
  rate_limited: 'Too many requests. Retry after Retry-After seconds.',
  generic: 'Something went wrong. Retry a read; retry a checkout only with the same Idempotency-Key.',
  stripe_not_connected: 'The shop cannot take a card payment right now.',
}

export function errorBody(code: StorefrontErrorCode, extra?: { field?: string; skus?: string[] }) {
  return {
    error: code,
    message: MESSAGES[code],
    ...(extra?.field !== undefined ? { field: extra.field } : {}),
    ...(extra?.skus !== undefined ? { skus: extra.skus } : {}),
  }
}

/** Sol's checkout refusals have the same names on the API. */
export function fromOrderError(e: OrderError | 'zelle_off'): StorefrontErrorCode {
  return e
}

export function sfJson(
  body: unknown,
  init: { requestId: string; status?: number; headers?: Record<string, string> },
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Request-Id': init.requestId,
      ...(init.headers ?? {}),
    },
  })
}

export function sfError(
  code: StorefrontErrorCode,
  requestId: string,
  extra?: { field?: string; skus?: string[] },
  headers?: Record<string, string>,
): Response {
  return sfJson(errorBody(code, extra), { requestId, status: STOREFRONT_ERRORS[code], headers })
}
```

(`fromOrderError` compiles only while every `OrderError` is also a `StorefrontErrorCode` — that IS the check: a new refusal in `orders-errors.ts` fails the type check here until it gets a status.)

- [ ] **Step 4: Write `src/lib/storefront/validation.ts`**

```ts
/**
 * What the Storefront API accepts (contract sections 3-4). Pure.
 *
 * Every limit is here, once: the route wrapper passes `read` / `write` to
 * storefront_authenticate(); the other numbers shape the schemas.
 * Everything is checked again by the database (storefront_quote,
 * storefront_reserve → online_order_reserve); this only answers a malformed
 * request early with the field.
 */

import { createHash } from 'node:crypto'
import { z, type ZodError } from 'zod'
import { Constants } from '@/types/database'

export const STOREFRONT_LIMITS = {
  /** Requests per token per minute. */
  read: 600,
  write: 30,
  itemsDefault: 50,
  itemsMax: 200,
  /** Pieces per order (online_order_reserve refuses more). */
  skusMax: 10,
  sitesPerShop: 5,
  tokensPerSite: 2,
} as const

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/

/** A money filter: digits, up to 4 decimals. Never a float, never an exponent. */
const moneyText = z.string().trim().regex(/^\d{1,12}(\.\d{1,4})?$/)
/** A moment with a time and a zone (ISO 8601). */
const momentText = z
  .string()
  .trim()
  .max(40)
  .refine((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !Number.isNaN(Date.parse(s)))
const skuText = z.string().trim().min(1).max(64)
const trimmed = (max: number) => z.string().trim().min(1).max(max)
const stateCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)
const postal = z.string().trim().regex(/^\d{5}(-\d{4})?$/)

export const itemsQuerySchema = z.object({
  category: z.enum(Constants.public.Enums.inventory_category).optional(),
  metal: z.enum(Constants.public.Enums.metal_type).optional(),
  q: z.string().max(100).optional(),
  min_price: moneyText.optional(),
  max_price: moneyText.optional(),
  updated_since: momentText.optional(),
  limit: z.coerce.number().int().min(1).max(STOREFRONT_LIMITS.itemsMax).default(STOREFRONT_LIMITS.itemsDefault),
  cursor: z.string().max(400).optional(),
  lang: z.enum(['en', 'es']).optional(),
})
export type ItemsQuery = z.output<typeof itemsQuerySchema>

export const storefrontQuoteSchema = z
  .object({
    // More than skusMax is answered too_many_items (422), not invalid.
    skus: z.array(skuText).min(1).max(50),
    fulfillment: z.enum(['pickup', 'ship']),
    ship_to: z.object({ state: stateCode, postal: postal.optional() }).nullable().optional(),
  })
  .refine((v) => v.fulfillment === 'pickup' || !!v.ship_to, { path: ['ship_to'], message: 'ship_to_required' })
export type StorefrontQuoteBody = z.output<typeof storefrontQuoteSchema>

export const storefrontCheckoutSchema = z
  .object({
    skus: z.array(skuText).min(1).max(50),
    contact: z.object({
      name: trimmed(120),
      email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200)),
      phone: z.string().trim().max(40).nullable().optional().transform((v) => (v ? v : null)),
    }),
    language: z.enum(['en', 'es']).default('en'),
    fulfillment: z.enum(['pickup', 'ship']),
    address: z
      .object({
        line1: trimmed(200),
        line2: z.string().trim().max(200).nullable().optional().transform((v) => (v ? v : null)),
        city: trimmed(100),
        state: stateCode,
        postal,
      })
      .nullable()
      .optional(),
    payment: z.enum(['card', 'zelle']),
    return_url: z.string().trim().min(1).max(500),
  })
  .refine((v) => v.fulfillment === 'pickup' || !!v.address, { path: ['address'], message: 'address_required' })
export type StorefrontCheckoutBody = z.output<typeof storefrontCheckoutSchema>

/** The first field a refused body got wrong, for the `field` of `invalid`. */
export function firstIssueField(err: ZodError): string {
  const path = err.issues[0]?.path ?? []
  return path.length ? path.join('.') : 'body'
}

/** Trimmed, first occurrence kept, in the order given. */
export function uniqueSkus(skus: readonly string[]): string[] {
  const out: string[] = []
  for (const s of skus) {
    const t = s.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/** JSON with sorted keys: the same body always reads the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x === undefined ? null : x)).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

/** SHA-256 (hex) of the parsed body — what an Idempotency-Key is matched on. */
export function requestFingerprint(body: unknown): string {
  return createHash('sha256').update(canonicalJson(body), 'utf8').digest('hex')
}
```

- [ ] **Step 5: Write `src/lib/storefront/sites.ts`**

```ts
/**
 * A shop's website as Sol knows it (patches/0252): its hosts and its order /
 * product page templates; the return URL check; the links Sol builds to the
 * site. Pure.
 *
 * The database checks the same with storefront_hosts_ok() and
 * storefront_template_ok() — change both. This side is stricter (no port,
 * no user info) and answers which field is wrong.
 */

import { cleanDomainInput, isAppHost } from '@/lib/store/custom-domain'

export const TOKEN_PLACEHOLDER = '{token}'
export const SKU_PLACEHOLDER = '{sku}'
export const SITE_NAME_MAX = 80
export const SITE_HOSTS_MAX = 5
export const TEMPLATE_MAX = 300

export type SiteInput = {
  name: string
  hosts: string[]
  orderPageTemplate: string
  productPageTemplate: string | null
}

export type SiteError = 'name_required' | 'bad_hosts' | 'app_host' | 'bad_order_template' | 'bad_product_template'

/** As typed on Settings: hosts one per line or comma-separated. */
export type SiteForm = { name: string; hosts: string; orderPageTemplate: string; productPageTemplate: string }

function occurrences(s: string, part: string): number {
  return s.split(part).length - 1
}

/**
 * `raw` is https, on one of `hosts` (no port, no user info), has no `#`, has
 * `placeholder` exactly once and is at most 300 characters. Returns it
 * trimmed, or null.
 */
export function checkTemplate(raw: string, hosts: readonly string[], placeholder: string): string | null {
  const s = raw.trim()
  if (!s || s.length > TEMPLATE_MAX || s.includes('#') || occurrences(s, placeholder) !== 1) return null
  if (!/^https:\/\/[a-z0-9.-]+\//i.test(s)) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!hosts.includes(u.hostname.toLowerCase())) return null
  // The host as typed must be lowercase, as the database compares it.
  if (!s.startsWith(`https://${u.hostname.toLowerCase()}/`)) return null
  return s
}

export function cleanSiteInput(
  raw: SiteForm,
  env: { appUrl?: string; baseDomain?: string },
): { ok: true; value: SiteInput } | { ok: false; error: SiteError } {
  const name = raw.name.trim()
  if (!name || name.length > SITE_NAME_MAX) return { ok: false, error: 'name_required' }

  const typed = raw.hosts.split(/[\s,]+/).map((h) => h.trim()).filter(Boolean)
  const hosts: string[] = []
  for (const h of typed) {
    const clean = cleanDomainInput(h)
    if (!clean) return { ok: false, error: 'bad_hosts' }
    if (!hosts.includes(clean)) hosts.push(clean)
  }
  if (hosts.length === 0 || hosts.length > SITE_HOSTS_MAX) return { ok: false, error: 'bad_hosts' }
  if (hosts.some((h) => isAppHost(h, env))) return { ok: false, error: 'app_host' }

  const order = checkTemplate(raw.orderPageTemplate, hosts, TOKEN_PLACEHOLDER)
  if (!order) return { ok: false, error: 'bad_order_template' }
  let product: string | null = null
  if (raw.productPageTemplate.trim()) {
    product = checkTemplate(raw.productPageTemplate, hosts, SKU_PLACEHOLDER)
    if (!product) return { ok: false, error: 'bad_product_template' }
  }
  return { ok: true, value: { name, hosts, orderPageTemplate: order, productPageTemplate: product } }
}

/** POST /checkout's return_url: the site's template for this order, or null (bad_return_url). */
export function checkReturnUrl(raw: string, hosts: readonly string[]): string | null {
  return checkTemplate(raw, hosts, TOKEN_PLACEHOLDER)
}

export function fillToken(template: string, token: string): string {
  return template.replace(TOKEN_PLACEHOLDER, encodeURIComponent(token))
}

/** Where Stripe sends the shopper back: the site's order page, paid=1 or cancelled=1. */
export function returnUrls(filled: string): { success: string; cancel: string } {
  const add = (key: string) => {
    const u = new URL(filled)
    u.searchParams.set(key, '1')
    return u.toString()
  }
  return { success: add('paid'), cancel: add('cancelled') }
}

export function productPageUrl(template: string, sku: string): string {
  return template.replace(SKU_PLACEHOLDER, encodeURIComponent(sku))
}

/**
 * The link in an order's emails and texts (contract decision 1): the site's
 * order page while the order's site is live, else Sol's own order page,
 * which works for every order.
 */
export function orderLinkFor(args: { solLink: string; siteTemplate: string | null; token: string }): string {
  return args.siteTemplate ? fillToken(args.siteTemplate, args.token) : args.solLink
}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/lib/storefront`
Expected: PASS (6 files). If `checkReturnUrl('https://www.eddysjewelers.com/o?t={token}&x=1', …)` fails because `new URL` rejects the braces, it will not — braces are legal in a query; but if it does, report it: the contract lets the template carry `{token}` in the path or the query.

- [ ] **Step 7: Lint, type check, commit**

```bash
npx eslint src/lib/storefront
npm run typecheck
git add src/lib/storefront/errors.ts src/lib/storefront/errors.test.ts src/lib/storefront/validation.ts src/lib/storefront/validation.test.ts src/lib/storefront/sites.ts src/lib/storefront/sites.test.ts
git commit -m "Storefront API v1 phase A: error codes, request shapes, site and return-URL checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A4: Shapes and the photo width (pure)

**Files:**
- Create: `src/lib/storefront/shape.ts`, `src/lib/storefront/photo-width.ts`
- Test: `src/lib/storefront/shape.test.ts`, `src/lib/storefront/photo-width.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/lib/storefront/shape.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  apiOrderStatus,
  shapeItem,
  shapeOrder,
  shapeQuote,
  shapeShop,
  shapeUnavailable,
  type ItemRow,
} from './shape'

const row: ItemRow = {
  o_id: '11111111-1111-1111-1111-111111111111',
  o_sku: 'INV-004512',
  o_description: '14K yellow gold oval halo ring',
  o_online_description: null,
  o_category: 'ring',
  o_brand: null,
  o_model: null,
  o_metal: 'gold',
  o_karat: '14K',
  o_weight_grams: 3.21,
  o_weight_dwt: 2.064,
  o_list_price: 1250,
  o_condition: 'used',
  o_tiktok_url: 'https://www.tiktok.com/@eddys/video/1',
  o_instagram_url: 'https://evil.example.com/p/1',
  o_created_at: '2026-12-01T10:00:00+00:00',
  o_changed_at: '2026-12-15T14:03:11.204123+00:00',
}

describe('shapeItem', () => {
  it('is the contract item: strings for money and weights, photos by Sol URL, never an internal id', () => {
    const item = shapeItem(
      row,
      [{ id: 'p2', position: 1, is_primary: false, caption: null }, { id: 'p1', position: 0, is_primary: true, caption: 'Front' }],
      [{ count: 1, stone_type: 'diamond', cut: 'oval', carat: 0.5, is_total_carat: false, color: 'G', clarity: 'VS2', position: 0 }],
      'https://app.soljewelrysuite.com/s/eddys',
    )
    expect(item).toEqual({
      sku: 'INV-004512',
      state: 'available',
      title: '14K yellow gold oval halo ring',
      online_description: null,
      category: 'ring',
      brand: null,
      model: null,
      metal: 'gold',
      karat: '14K',
      weight_grams: '3.2100',
      weight_dwt: '2.0640',
      price: '1250.0000',
      condition: 'used',
      photos: [
        { id: 'p1', url: 'https://app.soljewelrysuite.com/s/eddys/img/p1', position: 0, primary: true, caption: 'Front' },
        { id: 'p2', url: 'https://app.soljewelrysuite.com/s/eddys/img/p2', position: 1, primary: false, caption: null },
      ],
      stones: [{ type: 'diamond', count: 1, shape: 'oval', carat: '0.5000', total_carat: false, color: 'G', clarity: 'VS2' }],
      tiktok_url: 'https://www.tiktok.com/@eddys/video/1',
      instagram_url: null,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-15T14:03:11.204Z',
    })
    expect(JSON.stringify(item)).not.toContain('11111111')
  })
})

describe('shapeUnavailable', () => {
  it('sold or reserved, with what the page needs to stay up', () => {
    expect(shapeUnavailable({ sku: 'A', description: 'Ring', category: 'ring', metal: 'gold', karat: '14K', sold: true }))
      .toEqual({ sku: 'A', state: 'sold', title: 'Ring', category: 'ring', metal: 'gold', karat: '14K' })
    expect(shapeUnavailable({ sku: 'A', description: 'Ring', category: 'ring', metal: null, karat: null, sold: false }).state).toBe('reserved')
  })
})

describe('apiOrderStatus', () => {
  it('maps Sol statuses to the contract', () => {
    expect(apiOrderStatus('pending_payment')).toBe('pending')
    expect(apiOrderStatus('paid')).toBe('paid')
    expect(apiOrderStatus('picking')).toBe('paid')
    expect(apiOrderStatus('ready')).toBe('ready')
    expect(apiOrderStatus('shipped')).toBe('shipped')
    expect(apiOrderStatus('completed')).toBe('completed')
    expect(apiOrderStatus('cancelled')).toBe('cancelled')
    expect(apiOrderStatus('expired')).toBe('expired')
    expect(apiOrderStatus('needs_refund')).toBe('needs_refund')
  })
})

describe('shapeOrder', () => {
  const order = {
    orderNumber: 'WO-000123',
    status: 'pending_payment',
    paymentChoice: 'zelle' as const,
    zellePayable: true,
    fulfillment: 'pickup' as const,
    subtotal: 1250,
    taxAmount: 93.75,
    shippingAmount: 0,
    total: 1343.75,
    taxBreakdown: [
      { name: 'Florida', level: 'state', rate: 0.06, taxable: 1250, tax: 75 },
      { name: 'Hillsborough', level: 'county', rate: 0.015, taxable: 1250, tax: 18.75 },
    ],
    createdAt: '2026-12-15T14:00:00+00:00',
    paidAt: null,
    expiresAt: '2026-12-16T14:00:00+00:00',
    carrier: null,
    trackingNumber: null,
    items: [{ sku: 'INV-004512', description: 'Ring', unitPrice: 1250 }],
  }
  it('is the shopper view with the Zelle instructions while payable', () => {
    expect(shapeOrder(order, { recipient: 'pay@eddys.com', name: "Eddy's Jewelers" })).toEqual({
      number: 'WO-000123',
      status: 'pending',
      payment: 'zelle',
      fulfillment: 'pickup',
      subtotal: '1250.0000',
      tax: '93.7500',
      tax_lines: [
        { name: 'Florida', rate: '0.0600', amount: '75.0000' },
        { name: 'Hillsborough', rate: '0.0150', amount: '18.7500' },
      ],
      shipping: '0.0000',
      total: '1343.7500',
      created_at: '2026-12-15T14:00:00.000Z',
      paid_at: null,
      expires_at: '2026-12-16T14:00:00.000Z',
      carrier: null,
      tracking_number: null,
      tracking_url: null,
      items: [{ sku: 'INV-004512', title: 'Ring', price: '1250.0000' }],
      zelle: { recipient: 'pay@eddys.com', name: "Eddy's Jewelers", amount: '1343.7500', memo: 'WO-000123' },
    })
  })
  it('no Zelle block once it is not payable, or for a card order', () => {
    expect(shapeOrder({ ...order, zellePayable: false }, { recipient: 'x', name: null }).zelle).toBeNull()
    expect(shapeOrder({ ...order, paymentChoice: null, zellePayable: false }, null).payment).toBe('card')
  })
})

describe('shapeQuote', () => {
  it('prints the database quote', () => {
    expect(
      shapeQuote({
        lines: [{ sku: 'A', description: 'Ring', price: 1250, tax: 93.75 }],
        unavailable: ['B'],
        subtotal: 1250, tax: 93.75, shipping: 0, total: 1343.75,
        breakdown: [{ name: 'Florida', level: 'state', rate: 0.06, taxable: 1250, tax: 75 }],
        exempt: null,
      }),
    ).toEqual({
      lines: [{ sku: 'A', title: 'Ring', price: '1250.0000', tax: '93.7500' }],
      subtotal: '1250.0000',
      shipping: '0.0000',
      tax: '93.7500',
      tax_lines: [{ name: 'Florida', rate: '0.0600', amount: '75.0000' }],
      tax_exempt_reason: null,
      total: '1343.7500',
      unavailable: ['B'],
    })
  })
  it('a line with no per-line split says null', () => {
    const q = shapeQuote({ lines: [{ sku: 'A', description: 'R', price: 10, tax: null }], unavailable: [], subtotal: 10, tax: 0.7, shipping: 0, total: 10.7, breakdown: null, exempt: null })
    expect(q.lines[0].tax).toBeNull()
    expect(q.tax_lines).toEqual([])
  })
})

describe('shapeShop', () => {
  it('is the contract shop', () => {
    const shop = shapeShop({
      tenant: {
        name: "Eddy's Jewelers", dba: null, public_slug: 'eddys', public_about: 'About', public_hours: { mon: { open: '10:00', close: '18:00', closed: false } },
        address: '123 Main St', city: 'Tampa', state: 'FL', zip: '33602', phone: '813', email: 'e@x.com',
        logo_url: '/api/shop-logo/t1?v=3', has_pawn: true, has_repair: true, has_retail: true,
      },
      store: {
        checkout_enabled: true, pickup_enabled: true, ship_enabled: true, ship_flat_rate: 15, ship_free_over: 500, order_max: 25000,
        store_return_policy_en: 'r', store_return_policy_es: 're', store_shipping_policy_en: 's', store_shipping_policy_es: 'se',
        store_tagline_en: 't', store_tagline_es: 'te', store_accent_color: '#C9A227',
      },
      zelle: false,
      updatedAt: '2026-12-15T14:00:00+00:00',
      appBase: 'https://app.soljewelrysuite.com',
    })
    expect(shop).toMatchObject({
      name: "Eddy's Jewelers", slug: 'eddys', hours: { mon: { open: '10:00', close: '18:00', closed: false } },
      address: { line1: '123 Main St', city: 'Tampa', state: 'FL', postal: '33602' },
      logo_url: 'https://app.soljewelrysuite.com/api/shop-logo/t1?v=3',
      modules: { pawn: true, repair: true, retail: true },
      store: { checkout: true, pickup: true, ship: true, ship_flat_rate: '15.0000', ship_free_over: '500.0000', order_max: '25000.0000', payments: ['card'], accent_color: '#C9A227' },
      updated_at: '2026-12-15T14:00:00.000Z',
    })
  })
})
```

`src/lib/storefront/photo-width.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { PHOTO_WIDTHS, parsePhotoWidth } from './photo-width'

describe('parsePhotoWidth', () => {
  it('takes only the three sizes', () => {
    expect(PHOTO_WIDTHS).toEqual([400, 800, 1600])
    expect(parsePhotoWidth('400')).toBe(400)
    expect(parsePhotoWidth('800')).toBe(800)
    expect(parsePhotoWidth('1600')).toBe(1600)
  })
  it('anything else is the original', () => {
    for (const w of [null, '', '0', '401', '99999', 'abc', '800px', '-400']) expect(parsePhotoWidth(w)).toBeNull()
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/storefront`
Expected: FAIL — `Cannot find module './shape'` and `'./photo-width'`.

- [ ] **Step 3: Write `src/lib/storefront/photo-width.ts`**

```ts
/** GET /s/<slug>/img/<photo>?w= — the sizes the photo route makes (contract section 3). Pure. */
export const PHOTO_WIDTHS = [400, 800, 1600] as const
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number]

/** The width asked for, or null for the original (any other value is ignored). */
export function parsePhotoWidth(raw: string | null | undefined): PhotoWidth | null {
  const n = Number(raw)
  return (PHOTO_WIDTHS as readonly number[]).includes(n) && String(n) === raw ? (n as PhotoWidth) : null
}
```

- [ ] **Step 4: Write `src/lib/storefront/shape.ts`**

```ts
/**
 * Database rows → the Storefront API's JSON (contract sections 3-4). Pure.
 *
 * Only what the public views expose ever reaches these functions (the
 * views are the gate, contract section 2): never a cost, consignor,
 * customer, clerk, serial number or internal id. Money, weights, carats and
 * rates go out as four-decimal strings (dec4); moments as ISO 8601 UTC.
 */

import { parseTaxBreakdown } from '@/lib/pos/sales-tax'
import { socialLinkHost } from '@/lib/validations/inventory'
import { dec4, dec4OrNull } from './money'

export type ItemRow = {
  o_id: string
  o_sku: string
  o_description: string
  o_online_description: string | null
  o_category: string
  o_brand: string | null
  o_model: string | null
  o_metal: string | null
  o_karat: string | null
  o_weight_grams: number | string | null
  o_weight_dwt: number | string | null
  o_list_price: number | string
  o_condition: string | null
  o_tiktok_url: string | null
  o_instagram_url: string | null
  o_created_at: string
  o_changed_at: string
}

export type PhotoRow = { id: string; position: number; is_primary: boolean; caption: string | null }
export type StoneRow = {
  count: number
  stone_type: string | null
  cut: string | null
  carat: number | string | null
  is_total_carat: boolean
  color: string | null
  clarity: string | null
  position: number
}

const iso = (s: string) => new Date(s).toISOString()
const isoOrNull = (s: string | null | undefined) => (s ? iso(s) : null)

/** `imgBase` = `<app URL>/s/<slug>` — photos stay on Sol's stable route. */
export function shapeItem(row: ItemRow, photos: PhotoRow[], stones: StoneRow[], imgBase: string) {
  const sortedPhotos = [...photos].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.position - b.position,
  )
  return {
    sku: row.o_sku,
    state: 'available' as const,
    title: row.o_description,
    online_description: row.o_online_description?.trim() || null,
    category: row.o_category,
    brand: row.o_brand,
    model: row.o_model,
    metal: row.o_metal,
    karat: row.o_karat,
    weight_grams: dec4OrNull(row.o_weight_grams),
    weight_dwt: dec4OrNull(row.o_weight_dwt),
    price: dec4(row.o_list_price),
    condition: row.o_condition,
    photos: sortedPhotos.map((p) => ({
      id: p.id,
      url: `${imgBase}/img/${encodeURIComponent(p.id)}`,
      position: p.position,
      primary: p.is_primary,
      caption: p.caption,
    })),
    stones: [...stones]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        type: s.stone_type,
        count: s.count,
        shape: s.cut,
        carat: dec4OrNull(s.carat),
        total_carat: s.is_total_carat,
        color: s.color,
        clarity: s.clarity,
      })),
    // Checked again like the item page does: only the network's own https site.
    tiktok_url: row.o_tiktok_url && socialLinkHost(row.o_tiktok_url, 'tiktok.com') ? row.o_tiktok_url : null,
    instagram_url: row.o_instagram_url && socialLinkHost(row.o_instagram_url, 'instagram.com') ? row.o_instagram_url : null,
    created_at: iso(row.o_created_at),
    updated_at: iso(row.o_changed_at),
  }
}
export type ApiItem = ReturnType<typeof shapeItem>

/** A piece that left the catalog: public_sold_items (sold = sold; false = held in a checkout). */
export function shapeUnavailable(r: {
  sku: string
  description: string
  category: string
  metal: string | null
  karat: string | null
  sold: boolean
}) {
  return {
    sku: r.sku,
    state: r.sold ? ('sold' as const) : ('reserved' as const),
    title: r.description,
    category: r.category,
    metal: r.metal,
    karat: r.karat,
  }
}

export type ApiOrderStatus =
  | 'pending' | 'paid' | 'ready' | 'shipped' | 'completed' | 'cancelled' | 'expired' | 'needs_refund'

/** Also storefront_order_status() in patches/0253 — change both. */
const ORDER_STATUS: Record<string, ApiOrderStatus> = {
  pending_payment: 'pending',
  paid: 'paid',
  picking: 'paid',
  ready: 'ready',
  shipped: 'shipped',
  completed: 'completed',
  cancelled: 'cancelled',
  expired: 'expired',
  needs_refund: 'needs_refund',
}
export function apiOrderStatus(status: string): ApiOrderStatus {
  return ORDER_STATUS[status] ?? 'pending'
}

function taxLines(breakdown: unknown) {
  return parseTaxBreakdown(breakdown).map((p) => ({ name: p.name, rate: dec4(p.rate), amount: dec4(p.tax) }))
}

export type OrderForApi = {
  orderNumber: string
  status: string
  paymentChoice: 'zelle' | null
  zellePayable: boolean
  fulfillment: 'pickup' | 'ship' | null
  subtotal: number
  taxAmount: number
  shippingAmount: number
  total: number
  taxBreakdown: unknown
  createdAt: string
  paidAt: string | null
  expiresAt: string
  carrier: string | null
  trackingNumber: string | null
  items: Array<{ sku: string; description: string; unitPrice: number }>
}

/** `zelle` = the shop's recipient (loadShopZelle), shown only while the order can be paid by it. */
export function shapeOrder(o: OrderForApi, zelle: { recipient: string; name: string | null } | null) {
  return {
    number: o.orderNumber,
    status: apiOrderStatus(o.status),
    payment: o.paymentChoice === 'zelle' ? ('zelle' as const) : ('card' as const),
    fulfillment: o.fulfillment,
    subtotal: dec4(o.subtotal),
    tax: dec4(o.taxAmount),
    tax_lines: taxLines(o.taxBreakdown),
    shipping: dec4(o.shippingAmount),
    total: dec4(o.total),
    created_at: iso(o.createdAt),
    paid_at: isoOrNull(o.paidAt),
    expires_at: iso(o.expiresAt),
    carrier: o.carrier,
    tracking_number: o.trackingNumber,
    // Sol stores the carrier and the number, not a carrier link.
    tracking_url: null,
    items: o.items.map((i) => ({ sku: i.sku, title: i.description, price: dec4(i.unitPrice) })),
    zelle:
      o.zellePayable && zelle
        ? { recipient: zelle.recipient, name: zelle.name, amount: dec4(o.total), memo: o.orderNumber }
        : null,
  }
}

export type QuoteJson = {
  lines: Array<{ sku: string; description: string; price: number | string; tax: number | string | null }>
  unavailable: string[]
  subtotal: number | string
  tax: number | string
  shipping: number | string
  total: number | string
  breakdown: unknown
  exempt: string | null
}

/** storefront_quote()'s JSON as the contract prints it. */
export function shapeQuote(q: QuoteJson) {
  return {
    lines: q.lines.map((l) => ({ sku: l.sku, title: l.description, price: dec4(l.price), tax: dec4OrNull(l.tax) })),
    subtotal: dec4(q.subtotal),
    shipping: dec4(q.shipping),
    tax: dec4(q.tax),
    tax_lines: taxLines(q.breakdown),
    tax_exempt_reason: q.exempt,
    total: dec4(q.total),
    unavailable: q.unavailable,
  }
}

export type ShopSource = {
  tenant: {
    name: string
    dba: string | null
    public_slug: string
    public_about: string | null
    public_hours: unknown
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    phone: string | null
    email: string | null
    logo_url: string | null
    has_pawn: boolean
    has_repair: boolean
    has_retail: boolean
  }
  store: {
    checkout_enabled: boolean
    pickup_enabled: boolean
    ship_enabled: boolean
    ship_flat_rate: number | string | null
    ship_free_over: number | string | null
    order_max: number | string | null
    store_return_policy_en: string | null
    store_return_policy_es: string | null
    store_shipping_policy_en: string | null
    store_shipping_policy_es: string | null
    store_tagline_en: string | null
    store_tagline_es: string | null
    store_accent_color: string | null
  } | null
  /** The shop offers Zelle (settings.zelle_recipient set). */
  zelle: boolean
  updatedAt: string
  /** appBaseUrl(): the logo route is a path on Sol (rule 41). */
  appBase: string
}

export function shapeShop(s: ShopSource) {
  const t = s.tenant
  const st = s.store
  return {
    name: t.name,
    dba: t.dba,
    slug: t.public_slug,
    about: t.public_about,
    hours: t.public_hours ?? null,
    phone: t.phone,
    email: t.email,
    address: { line1: t.address, city: t.city, state: t.state, postal: t.zip },
    logo_url: t.logo_url ? (t.logo_url.startsWith('/') ? `${s.appBase}${t.logo_url}` : t.logo_url) : null,
    modules: { pawn: t.has_pawn, repair: t.has_repair, retail: t.has_retail },
    store: {
      checkout: st?.checkout_enabled === true,
      pickup: st?.pickup_enabled === true,
      ship: st?.ship_enabled === true,
      ship_flat_rate: dec4(st?.ship_flat_rate ?? 0),
      ship_free_over: dec4OrNull(st?.ship_free_over),
      order_max: dec4(st?.order_max ?? 0),
      payments: s.zelle ? (['card', 'zelle'] as const) : (['card'] as const),
      return_policy_en: st?.store_return_policy_en ?? null,
      return_policy_es: st?.store_return_policy_es ?? null,
      shipping_policy_en: st?.store_shipping_policy_en ?? null,
      shipping_policy_es: st?.store_shipping_policy_es ?? null,
      tagline_en: st?.store_tagline_en ?? null,
      tagline_es: st?.store_tagline_es ?? null,
      accent_color: st?.store_accent_color ?? null,
    },
    updated_at: iso(s.updatedAt),
  }
}
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/lib/storefront`
Expected: PASS (8 files). If `parseTaxBreakdown` drops the test's lines, read its rules in `src/lib/pos/sales-tax.ts` (it needs `name`, `rate`, `tax`, `taxable` as numbers) and fix the TEST data, not the parser.

- [ ] **Step 6: Lint, type check, commit**

```bash
npx eslint src/lib/storefront
npm run typecheck
git add src/lib/storefront/shape.ts src/lib/storefront/shape.test.ts src/lib/storefront/photo-width.ts src/lib/storefront/photo-width.test.ts
git commit -m "Storefront API v1 phase A: the API's JSON shapes, order statuses, photo widths

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A5: Sol's online orders learn about websites (`orders.ts`, `links-server.ts`)

**Files:**
- Create: `src/lib/storefront/links-server.ts`
- Modify: `src/lib/store/orders.ts`
- Modify: `src/app/(public)/s/[slug]/order/[token]/page.tsx` (nothing to change in behaviour — it keeps `await cancelPendingByToken(...)`; read it to confirm)

The existing Sol store checkout keeps working exactly as today: every new field is optional and every new branch is taken only for a website order.

- [ ] **Step 1: Write `src/lib/storefront/links-server.ts`**

```ts
import 'server-only'

/**
 * What Sol links to on a shop's website (patches/0252; contract decisions
 * 1, 3, 4). Read with the service role: storefront_sites has no policy.
 */

import { createAdminClient } from '@/lib/supabase/admin'

/**
 * The order page template of the order's site while that site is live, or
 * null (deleted, unknown, or another shop's) — the order's messages then
 * link to Sol's own order page.
 */
export async function siteOrderTemplate(tenantId: string, siteId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('order_page_template')
    .eq('tenant_id', tenantId)
    .eq('id', siteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] order template', error.message)
    return null
  }
  return data?.order_page_template ?? null
}

/**
 * The shop's oldest live site that has a product page template: where the
 * Google feed, the item page canonical and the home page canonical point.
 * Null when there is none — or when it cannot be read (a canonical link is
 * never worth failing a public page or the feed for).
 */
export async function siteLinks(tenantId: string): Promise<{ productTemplate: string; home: string } | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('hosts, product_page_template')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .not('product_page_template', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] site links', error.message)
    return null
  }
  if (!data?.product_page_template || !data.hosts?.[0]) return null
  return { productTemplate: data.product_page_template, home: `https://${data.hosts[0]}/` }
}

/**
 * What GET /shop says that no public view holds: when the shop's public
 * facts last changed, and whether it offers Zelle (a recipient is set — the
 * recipient itself is shown only on a payable Zelle order).
 */
export async function shopMeta(tenantId: string): Promise<{ updatedAt: string; zelle: boolean }> {
  const admin = createAdminClient()
  const [{ data: t, error: tErr }, { data: s, error: sErr }] = await Promise.all([
    admin.from('tenants').select('updated_at').eq('id', tenantId).maybeSingle(),
    admin.from('settings').select('updated_at, zelle_recipient').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (tErr || sErr || !t) throw new Error(`shop_meta: ${tErr?.message ?? sErr?.message ?? 'no tenant'}`)
  const updatedAt = s?.updated_at && s.updated_at > t.updated_at ? s.updated_at : t.updated_at
  return { updatedAt, zelle: !!s?.zelle_recipient?.trim() }
}
```

- [ ] **Step 2: Edit `src/lib/store/orders.ts`** — seven changes.

**(a) Imports** — add under the existing imports:

```ts
import { orderLinkFor, returnUrls } from '@/lib/storefront/sites'
import { siteOrderTemplate } from '@/lib/storefront/links-server'
```

**(b) `CheckoutInput`** — add two optional fields at the end of the type, and the new `StartedOrder` type after it:

```ts
  /** The order's public token. Made here when not given (the Storefront API makes it first, for its Idempotency-Key). */
  token?: string
  /**
   * A website order (patches/0252): the pieces are named by sku and reserved
   * through storefront_reserve(), which marks the order source = 'site';
   * Stripe sends the shopper back to `returnUrl` (the site's order page,
   * token filled in). `itemIds` is not used then.
   */
  site?: { id: string; skus: string[]; returnUrl: string } | null
}

/** What was reserved — the API answers with it. */
export type StartedOrder = {
  id: string
  token: string
  number: string
  subtotal: number
  tax: number
  shipping: number
  total: number
  expiresAt: string
}
```

(The closing `}` shown first replaces the type's existing closing brace.)

**(c) Replace `startCheckout` and `startZelleOrder`** (the whole of both functions) with:

```ts
type ReserveRow = { o_order_id: string; o_order_number: string; o_total: number; o_expires_at: string }

/**
 * The one reserve: Sol's store (online_order_reserve / _zelle by piece id)
 * or a website (storefront_reserve by sku, which calls the same two).
 */
async function reserveOrder(
  input: CheckoutInput,
  token: string,
  zelle: boolean,
): Promise<{ row: ReserveRow | null; error: string | null }> {
  const admin = createAdminClient()
  const contact = {
    p_token: token,
    p_name: input.name,
    p_email: input.email,
    p_phone: input.phone,
    p_language: input.language,
    p_fulfillment: input.fulfillment,
    p_ship_line1: input.address?.line1 ?? null,
    p_ship_line2: input.address?.line2 ?? null,
    p_ship_city: input.address?.city ?? null,
    p_ship_state: input.address?.state ?? null,
    p_ship_postal: input.address?.postal ?? null,
  }
  if (input.site) {
    const args = {
      p_site_id: input.site.id,
      p_tenant_id: input.tenantId,
      p_skus: input.site.skus,
      p_zelle: zelle,
      ...contact,
    } as unknown as Fns['storefront_reserve']['Args']
    const r = await admin.rpc('storefront_reserve', args)
    return { row: (r.data?.[0] as ReserveRow | undefined) ?? null, error: r.error?.message ?? null }
  }
  const args = { p_tenant_id: input.tenantId, p_item_ids: input.itemIds, ...contact }
  const r = zelle
    ? await admin.rpc('online_order_reserve_zelle', args as unknown as Fns['online_order_reserve_zelle']['Args'])
    : await admin.rpc('online_order_reserve', args as unknown as Fns['online_order_reserve']['Args'])
  return { row: (r.data?.[0] as ReserveRow | undefined) ?? null, error: r.error?.message ?? null }
}

async function readStartedOrder(tenantId: string, orderId: string, token: string): Promise<StartedOrder | null> {
  const { data, error } = await createAdminClient()
    .from('online_orders')
    .select('order_number, subtotal, tax_amount, shipping_amount, total, expires_at')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .maybeSingle()
  if (error || !data) {
    console.error('[store.checkout] could not read the reserved order', error?.message)
    return null
  }
  return {
    id: orderId,
    token,
    number: data.order_number,
    subtotal: Number(data.subtotal),
    tax: Number(data.tax_amount),
    shipping: Number(data.shipping_amount),
    total: Number(data.total),
    expiresAt: data.expires_at,
  }
}

/**
 * Reserve the pieces, open a Stripe Checkout session for the exact total,
 * and return its URL. If Stripe fails, the reservation is released at once.
 */
export async function startCheckout(
  input: CheckoutInput,
): Promise<{ ok: true; url: string; order: StartedOrder } | { ok: false; error: OrderError }> {
  const token = input.token ?? randomBytes(32).toString('base64url')

  // Fail before reserving if the shop cannot take cards.
  let stripe: OnlineStripe
  try {
    stripe = await onlineStripe(input.tenantId)
  } catch {
    return { ok: false, error: 'stripe_not_connected' }
  }

  const { row, error } = await reserveOrder(input, token, false)
  if (error || !row) {
    if (error) console.warn('[store.checkout] reserve refused', error)
    return { ok: false, error: orderError(error) }
  }
  const order = await readStartedOrder(input.tenantId, row.o_order_id, token)
  if (!order) {
    await releaseOrder(input.tenantId, row.o_order_id, 'cancelled')
    return { ok: false, error: 'generic' }
  }

  try {
    const url = await openCheckoutSession({
      tenantId: input.tenantId,
      slug: input.slug,
      token,
      orderId: row.o_order_id,
      orderTotal: Number(row.o_total),
      orderExpiresAt: row.o_expires_at,
      stripe,
      idempotencyKey: `online-order-${row.o_order_id}`,
      returnUrl: input.site?.returnUrl,
    })
    return { ok: true, url, order }
  } catch (err) {
    console.error('[store.checkout] session failed; releasing', err)
    await releaseOrder(input.tenantId, row.o_order_id, 'cancelled')
    return { ok: false, error: 'generic' }
  }
}

/**
 * The cart's "Zelle" (patches/0172): online_order_reserve_zelle — the same
 * reservation and price as card, held settings.zelle_hold_hours, no Stripe.
 * The shopper lands on their order page (Sol's, or the website's), which
 * shows how to send the Zelle.
 */
export async function startZelleOrder(
  input: CheckoutInput,
): Promise<{ ok: true; url: string; order: StartedOrder } | { ok: false; error: OrderError | 'zelle_off' }> {
  const token = input.token ?? randomBytes(32).toString('base64url')
  const { row, error } = await reserveOrder(input, token, true)
  if (error || !row) {
    if (error) console.warn('[store.zelle] reserve refused', error)
    if (error?.includes('zelle_off')) return { ok: false, error: 'zelle_off' }
    return { ok: false, error: orderError(error) }
  }
  const order = await readStartedOrder(input.tenantId, row.o_order_id, token)
  if (!order) {
    await releaseOrder(input.tenantId, row.o_order_id, 'cancelled')
    return { ok: false, error: 'generic' }
  }
  return { ok: true, url: input.site ? input.site.returnUrl : orderStatusPath(input.slug, token), order }
}
```

**(d) `openCheckoutSession`** — add to its `args` type, after `idempotencyKey: string`:

```ts
  /** A website order: Stripe returns to the site's order page (token filled in) instead of Sol's. */
  returnUrl?: string
```

and replace the two lines `success_url: …` / `cancel_url: …` of `body` with:

```ts
    success_url: back.success,
    cancel_url: back.cancel,
```

with, just before `const body`, the line:

```ts
  const back = args.returnUrl
    ? returnUrls(args.returnUrl)
    : { success: `${base}${statusPath}?paid=1`, cancel: `${base}${statusPath}?cancelled=1` }
```

and the description line becomes:

```ts
    'payment_intent_data[description]': `${row.source === 'live' ? 'Live sale' : row.source === 'site' ? 'Website order' : 'Online order'} ${row.order_number}`,
```

**(e) `PublicOrder`** — add three fields at the end of the type:

```ts
  /** The website the order came from (patches/0252); null = Sol's store or a live sale. */
  siteId: string | null
  createdAt: string
  /** What the order was quoted, by tax line (online_orders.tax_breakdown). */
  taxBreakdown: unknown
```

In `loadOrderByToken` add `, created_at, tax_breakdown, storefront_site_id` to the end of the `.select(…)` string of `online_orders`, and to the returned object:

```ts
    siteId: o.storefront_site_id ?? null,
    createdAt: o.created_at,
    taxBreakdown: o.tax_breakdown,
```

(`source` keeps mapping anything that is not `'live'` to `'store'`: a website order behaves like a store order everywhere.)

**(f) Replace `cancelPendingByToken`** with:

```ts
export type CancelOutcome = 'cancelled' | 'already_cancelled' | 'not_pending' | 'paid' | 'failed' | 'not_found'

/**
 * Cancel an unpaid order from the shopper's own page (Stripe "back" button)
 * or the website (POST /orders/{token}/cancel). A live hold is NOT
 * cancelled: the piece stays held for the buyer until the hold runs out.
 *
 * The Checkout session they came back from is still payable (another tab,
 * the browser's Back): it is expired at Stripe before the pieces are let go.
 * If Stripe says it was paid ('paid'), or cannot be asked ('failed'),
 * nothing is released — the webhook posts the payment, or the order runs
 * out on its own.
 */
export async function cancelPendingByToken(tenantId: string, token: string): Promise<CancelOutcome> {
  const order = await loadOrderByToken(tenantId, token)
  if (!order) return 'not_found'
  if (order.status === 'cancelled') return 'already_cancelled'
  if (order.source !== 'store' || order.status !== 'pending_payment') return 'not_pending'
  const closed = await closeOrderCheckoutSession(tenantId, order.id)
  if (closed !== 'closed') return closed
  return (await releaseOrder(tenantId, order.id, 'cancelled')) ? 'cancelled' : 'not_pending'
}
```

**(g) `sendOrderMessage`** — add `, storefront_site_id` to its `.select(…)` and replace the `const link = …` line with:

```ts
  const solLink = t?.public_slug ? `${appBaseUrl()}${orderStatusPath(t.public_slug, o.public_token)}` : ''
  // A website order links to the website while its site is live (contract decision 1).
  const siteTemplate = o.storefront_site_id ? await siteOrderTemplate(args.tenantId, o.storefront_site_id) : null
  const link = orderLinkFor({ solLink, siteTemplate, token: o.public_token })
```

- [ ] **Step 3: Check every caller still compiles and behaves**

Run: `npm run typecheck`
Expected: exit 0. The callers are `src/app/api/store/[slug]/checkout/route.ts` (uses `r.url` / `r.error` — unchanged), `src/app/(public)/s/[slug]/order/[token]/page.tsx` (`await cancelPendingByToken(...)`, result ignored — unchanged), `src/lib/store/live-orders.ts` (`openCheckoutSession` without `returnUrl` — unchanged). Grep to be sure nothing else calls them: `npx rg -n "startCheckout|startZelleOrder|cancelPendingByToken|openCheckoutSession" src` (or the Grep tool).

- [ ] **Step 4: Run the store tests**

Run: `npx vitest run src/lib/store src/lib/storefront`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npx eslint src/lib/store/orders.ts src/lib/storefront/links-server.ts
git add src/lib/store/orders.ts src/lib/storefront/links-server.ts
git commit -m "Storefront API v1 phase A: online orders reserve for a website, return there, link there

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A6: The token check and the route wrapper

**Files:**
- Create: `src/lib/storefront/auth-server.ts`, `src/lib/storefront/route.ts`

- [ ] **Step 1: Write `src/lib/storefront/auth-server.ts`**

```ts
import 'server-only'

/**
 * Who is calling the Storefront API: one call to storefront_authenticate()
 * checks the token (live, its site live, its shop active) AND counts the
 * request against the token's per-minute limit (patches/0252).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { bearerToken, hashStorefrontToken } from './tokens'
import { STOREFRONT_LIMITS } from './validation'

export type StorefrontAuth = { tokenId: string; siteId: string; tenantId: string }

export type AuthResult =
  | { kind: 'ok'; auth: StorefrontAuth }
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited'; retryAfter: number }

export async function authenticateStorefront(header: string | null, bucket: 'read' | 'write'): Promise<AuthResult> {
  const token = bearerToken(header)
  if (!token) return { kind: 'unauthorized' }
  const { data, error } = await createAdminClient().rpc('storefront_authenticate', {
    p_token_hash: hashStorefrontToken(token),
    p_bucket: bucket,
    p_limit: STOREFRONT_LIMITS[bucket],
  })
  // A failed check is a 500, never a pass and never "unauthorized".
  if (error) throw new Error(`storefront_authenticate: ${error.message}`)
  const row = data?.[0]
  if (!row) return { kind: 'unauthorized' }
  if (!row.o_allowed) return { kind: 'rate_limited', retryAfter: Math.max(1, row.o_retry_after) }
  return { kind: 'ok', auth: { tokenId: row.o_token_id, siteId: row.o_site_id, tenantId: row.o_tenant_id } }
}
```

- [ ] **Step 2: Write `src/lib/storefront/route.ts`**

```ts
import 'server-only'

/**
 * Every /api/storefront/v1 route is `storefrontRoute(bucket, handler)`:
 * a request id, the token check + rate limit, then the handler with the
 * shop (tenantId) and site the token belongs to. Anything thrown becomes
 * 500 generic with the request id in the server log — never a database or
 * Stripe message on the wire. No CORS header is ever sent (server to server).
 */

import { randomUUID } from 'node:crypto'
import { authenticateStorefront, type StorefrontAuth } from './auth-server'
import { sfError } from './errors'

export type StorefrontCtx = StorefrontAuth & { requestId: string }

export function storefrontRoute<P extends Record<string, string> = Record<string, string>>(
  bucket: 'read' | 'write',
  handler: (req: Request, ctx: StorefrontCtx, params: P) => Promise<Response>,
) {
  return async function route(req: Request, props: { params: Promise<P> }): Promise<Response> {
    const requestId = randomUUID()
    try {
      const auth = await authenticateStorefront(req.headers.get('authorization'), bucket)
      if (auth.kind === 'unauthorized') return sfError('unauthorized', requestId)
      if (auth.kind === 'rate_limited') {
        return sfError('rate_limited', requestId, undefined, { 'Retry-After': String(auth.retryAfter) })
      }
      return await handler(req, { ...auth.auth, requestId }, await props.params)
    } catch (err) {
      console.error('[storefront]', requestId, err instanceof Error ? err.message : err)
      return sfError('generic', requestId)
    }
  }
}

/** The JSON body, or undefined when it is missing, over 20 kB, or not JSON. */
export async function readJson(req: Request): Promise<unknown | undefined> {
  const text = await req.text()
  if (!text || text.length > 20_000) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
```

- [ ] **Step 3: Type check and commit**

```bash
npm run typecheck
npx eslint src/lib/storefront
git add src/lib/storefront/auth-server.ts src/lib/storefront/route.ts
git commit -m "Storefront API v1 phase A: the token check, the rate limit, the route wrapper

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A7: The reads — `GET /shop`, `/items`, `/items/{sku}`, `/orders/{token}`

**Files:**
- Create: `src/lib/storefront/reads-server.ts`, `src/lib/storefront/storefront-reads.test.ts`
- Create: `src/app/api/storefront/v1/shop/route.ts`, `src/app/api/storefront/v1/items/route.ts`, `src/app/api/storefront/v1/items/[sku]/route.ts`, `src/app/api/storefront/v1/orders/[token]/route.ts`

- [ ] **Step 1: Write the failing gate test** — `src/lib/storefront/storefront-reads.test.ts`. The public views are the gate (contract section 2): the read module may name nothing else.

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(__dirname, 'reads-server.ts'), 'utf8')

describe('reads-server.ts reads only the public views', () => {
  it('every .from() is a public_ view', () => {
    const tables = [...source.matchAll(/\.from\('([a-z_]+)'\)/g)].map((m) => m[1])
    expect(tables.length).toBeGreaterThan(0)
    for (const t of tables) expect(t.startsWith('public_')).toBe(true)
  })
  it('every .rpc() is the catalog page', () => {
    const fns = [...source.matchAll(/\.rpc\('([a-z_]+)'/g)].map((m) => m[1])
    for (const f of fns) expect(f).toBe('storefront_items_page')
  })
  it('never selects the serial number', () => {
    expect(source).not.toMatch(/serial_number/)
  })
})
```

Run: `npx vitest run src/lib/storefront/storefront-reads.test.ts`
Expected: FAIL — `ENOENT … reads-server.ts`.

- [ ] **Step 2: Write `src/lib/storefront/reads-server.ts`**

```ts
import 'server-only'

/**
 * The Storefront API's reads (contract section 3). ONLY the public views
 * and storefront_items_page() (which reads public_catalog_items) — the
 * views are the gate: firearms, hidden, pledged, held, unpriced pieces and
 * every cost / consignor / customer / clerk field never reach here.
 * storefront-reads.test.ts fails if this file names anything else.
 * The order view and the shop's Zelle / updated_at come from orders.ts,
 * live-orders.ts and links-server.ts, which already serve Sol's own pages.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl, loadOrderByToken } from '@/lib/store/orders'
import { loadShopZelle } from '@/lib/store/live-orders'
import { catalogSearchLiteral } from '@/lib/tenant-resolver'
import { decodeCursor, encodeCursor } from './cursor'
import { shopMeta } from './links-server'
import {
  shapeItem,
  shapeOrder,
  shapeShop,
  shapeUnavailable,
  type ApiItem,
  type ItemRow,
  type PhotoRow,
  type StoneRow,
} from './shape'
import type { ItemsQuery } from './validation'

const TENANT_COLS =
  'id, name, dba, public_slug, public_about, public_hours, address, city, state, zip, phone, email, logo_url, has_pawn, has_repair, has_retail, public_catalog_enabled'

async function publicTenantRow(tenantId: string) {
  const { data, error } = await createAdminClient()
    .from('public_tenants')
    .select(TENANT_COLS)
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`public_tenants: ${error.message}`)
  return data
}

/** The shop's slug while its public catalog is on; null = 403 catalog_off. */
export async function requireCatalog(tenantId: string): Promise<{ slug: string } | null> {
  const t = await publicTenantRow(tenantId)
  return t?.public_slug && t.has_retail && t.public_catalog_enabled ? { slug: t.public_slug } : null
}

/** Checkout / pickup / ship as the shop's public settings say them. */
export async function loadStoreFlags(tenantId: string): Promise<{ checkout: boolean; pickup: boolean; ship: boolean }> {
  const { data, error } = await createAdminClient()
    .from('public_store_settings')
    .select('checkout_enabled, pickup_enabled, ship_enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`public_store_settings: ${error.message}`)
  return { checkout: data?.checkout_enabled === true, pickup: data?.pickup_enabled === true, ship: data?.ship_enabled === true }
}

export async function loadShopForApi(tenantId: string) {
  const t = await publicTenantRow(tenantId)
  if (!t?.id || !t.name || !t.public_slug || !t.has_retail || !t.public_catalog_enabled) return null
  const [{ data: store, error }, meta] = await Promise.all([
    createAdminClient()
      .from('public_store_settings')
      .select('checkout_enabled, pickup_enabled, ship_enabled, ship_flat_rate, ship_free_over, order_max, store_return_policy_en, store_return_policy_es, store_shipping_policy_en, store_shipping_policy_es, store_tagline_en, store_tagline_es, store_accent_color')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    shopMeta(tenantId),
  ])
  if (error) throw new Error(`public_store_settings: ${error.message}`)
  return shapeShop({
    tenant: {
      name: t.name,
      dba: t.dba,
      public_slug: t.public_slug,
      public_about: t.public_about,
      public_hours: t.public_hours,
      address: t.address,
      city: t.city,
      state: t.state,
      zip: t.zip,
      phone: t.phone,
      email: t.email,
      logo_url: t.logo_url,
      has_pawn: t.has_pawn === true,
      has_repair: t.has_repair === true,
      has_retail: true,
    },
    store: store
      ? {
          checkout_enabled: store.checkout_enabled === true,
          pickup_enabled: store.pickup_enabled === true,
          ship_enabled: store.ship_enabled === true,
          ship_flat_rate: store.ship_flat_rate,
          ship_free_over: store.ship_free_over,
          order_max: store.order_max,
          store_return_policy_en: store.store_return_policy_en,
          store_return_policy_es: store.store_return_policy_es,
          store_shipping_policy_en: store.store_shipping_policy_en,
          store_shipping_policy_es: store.store_shipping_policy_es,
          store_tagline_en: store.store_tagline_en,
          store_tagline_es: store.store_tagline_es,
          store_accent_color: store.store_accent_color,
        }
      : null,
    zelle: meta.zelle,
    updatedAt: meta.updatedAt,
    appBase: appBaseUrl(),
  })
}

type PageArgs = {
  sku?: string
  query?: ItemsQuery
  after?: { at: string; sku: string } | null
  limit: number
}

async function itemsPage(tenantId: string, a: PageArgs): Promise<ItemRow[]> {
  const q = a.query
  const { data, error } = await createAdminClient().rpc('storefront_items_page', {
    p_tenant_id: tenantId,
    p_sku: a.sku ?? null,
    p_category: q?.category ?? null,
    p_metal: q?.metal ?? null,
    p_words: catalogSearchLiteral(q?.q),
    p_min: q?.min_price != null ? Number(q.min_price) : null,
    p_max: q?.max_price != null ? Number(q.max_price) : null,
    p_since: q?.updated_since ?? null,
    p_after_at: a.after?.at ?? null,
    p_after_sku: a.after?.sku ?? null,
    p_limit: a.limit,
  } as never)
  if (error) throw new Error(`storefront_items_page: ${error.message}`)
  return (data ?? []) as ItemRow[]
}

/** Photos and stones of these pieces (UUIDs the database just returned — safe in .in()). */
async function withPhotosAndStones(rows: ItemRow[], slug: string): Promise<ApiItem[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.o_id)
  const admin = createAdminClient()
  const [{ data: photos, error: pErr }, { data: stones, error: sErr }] = await Promise.all([
    admin.from('public_catalog_photos').select('id, item_id, position, is_primary, caption').in('item_id', ids),
    admin
      .from('public_catalog_stones')
      .select('item_id, count, stone_type, cut, carat, is_total_carat, color, clarity, position')
      .in('item_id', ids),
  ])
  if (pErr || sErr) throw new Error(`catalog photos / stones: ${pErr?.message ?? sErr?.message}`)
  const photosBy = new Map<string, PhotoRow[]>()
  for (const p of photos ?? []) {
    if (!p.id || !p.item_id) continue
    const list = photosBy.get(p.item_id) ?? []
    list.push({ id: p.id, position: p.position ?? 0, is_primary: p.is_primary === true, caption: p.caption })
    photosBy.set(p.item_id, list)
  }
  const stonesBy = new Map<string, StoneRow[]>()
  for (const s of stones ?? []) {
    if (!s.item_id) continue
    const list = stonesBy.get(s.item_id) ?? []
    list.push({
      count: s.count ?? 0,
      stone_type: s.stone_type,
      cut: s.cut,
      carat: s.carat,
      is_total_carat: s.is_total_carat === true,
      color: s.color,
      clarity: s.clarity,
      position: s.position ?? 0,
    })
    stonesBy.set(s.item_id, list)
  }
  const imgBase = `${appBaseUrl()}/s/${slug}`
  return rows.map((r) => shapeItem(r, photosBy.get(r.o_id) ?? [], stonesBy.get(r.o_id) ?? [], imgBase))
}

export async function loadItemsForApi(
  tenantId: string,
  slug: string,
  query: ItemsQuery,
): Promise<{ ok: true; items: ApiItem[]; nextCursor: string | null } | { ok: false; field: 'cursor' }> {
  const after = query.cursor ? decodeCursor(query.cursor) : null
  if (query.cursor && !after) return { ok: false, field: 'cursor' }
  // One more than the page: whether there is a next one.
  const rows = await itemsPage(tenantId, { query, after, limit: query.limit + 1 })
  const page = rows.slice(0, query.limit)
  const last = page[page.length - 1]
  const nextCursor = rows.length > query.limit && last ? encodeCursor({ at: last.o_changed_at, sku: last.o_sku }) : null
  return { ok: true, items: await withPhotosAndStones(page, slug), nextCursor }
}

/** The piece, or its sold / reserved stub, or null (never public: 404). */
export async function loadItemForApi(tenantId: string, slug: string, sku: string) {
  const rows = await itemsPage(tenantId, { sku, limit: 1 })
  if (rows[0]) return (await withPhotosAndStones(rows, slug))[0]
  const { data, error } = await createAdminClient()
    .from('public_sold_items')
    .select('sku, description, category, metal, karat, sold')
    .eq('tenant_id', tenantId)
    .eq('sku', sku)
    .maybeSingle()
  if (error) throw new Error(`public_sold_items: ${error.message}`)
  if (!data?.sku || !data.category) return null
  return shapeUnavailable({
    sku: data.sku,
    description: data.description ?? '',
    category: data.category,
    metal: data.metal,
    karat: data.karat,
    sold: data.sold === true,
  })
}

/** The shopper's view of one of this shop's orders (Sol's own order page's data). */
export async function loadOrderForApi(tenantId: string, token: string) {
  const order = await loadOrderByToken(tenantId, token)
  if (!order) return null
  const zelle = order.zellePayable ? await loadShopZelle(tenantId) : null
  return shapeOrder(order, zelle)
}
```

(The `as never` on the RPC arguments is there only because the generated type of a `TIMESTAMPTZ` / `NUMERIC` argument may be `string` or `number` after `npm run db:types`. Once the types are generated, replace `as never` with the exact `Database['public']['Functions']['storefront_items_page']['Args']` and convert where the generated type asks; leave no `as never` behind.)

- [ ] **Step 3: Write the four routes**

`src/app/api/storefront/v1/shop/route.ts`:

```ts
/**
 * GET /api/storefront/v1/shop — the shop and its online store settings
 * (contract section 3). Token required; 403 catalog_off when the public
 * catalog is off.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadShopForApi } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute('read', async (_req, ctx) => {
  const shop = await loadShopForApi(ctx.tenantId)
  return shop ? sfJson(shop, { requestId: ctx.requestId }) : sfError('catalog_off', ctx.requestId)
})
```

`src/app/api/storefront/v1/items/route.ts`:

```ts
/**
 * GET /api/storefront/v1/items — a page of available pieces, newest change
 * first (contract section 3). Filters: category, metal, q, min_price,
 * max_price, updated_since; limit 1-200 (50); cursor.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadItemsForApi, requireCatalog } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'
import { firstIssueField, itemsQuerySchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute('read', async (req, ctx) => {
  const parsed = itemsQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return sfError('catalog_off', ctx.requestId)
  const page = await loadItemsForApi(ctx.tenantId, shop.slug, parsed.data)
  if (!page.ok) return sfError('invalid', ctx.requestId, { field: page.field })
  return sfJson({ items: page.items, next_cursor: page.nextCursor }, { requestId: ctx.requestId })
})
```

`src/app/api/storefront/v1/items/[sku]/route.ts`:

```ts
/**
 * GET /api/storefront/v1/items/{sku} — one piece; or { state: sold |
 * reserved } so the page can stay up; 404 for a sku that was never public.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadItemForApi, requireCatalog } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute<{ sku: string }>('read', async (_req, ctx, params) => {
  const sku = params.sku.trim()
  if (!sku || sku.length > 64) return sfError('not_found', ctx.requestId)
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return sfError('catalog_off', ctx.requestId)
  const item = await loadItemForApi(ctx.tenantId, shop.slug, sku)
  return item ? sfJson(item, { requestId: ctx.requestId }) : sfError('not_found', ctx.requestId)
})
```

`src/app/api/storefront/v1/orders/[token]/route.ts`:

```ts
/**
 * GET /api/storefront/v1/orders/{token} — the shopper's view of one of this
 * shop's orders. Not gated by catalog_off: an order stays readable.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadOrderForApi } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute<{ token: string }>('read', async (_req, ctx, params) => {
  const order = await loadOrderForApi(ctx.tenantId, params.token)
  return order ? sfJson(order, { requestId: ctx.requestId }) : sfError('not_found', ctx.requestId)
})
```

(If `npm run typecheck` / `next build` complains that a route's second argument does not match Next's route context type, read `node_modules/next/dist/docs/` on route handlers (`RouteContext`) and adapt the `props` type in `storefrontRoute` — not the routes. A sku with a space or `/`: check in Step 5 whether `params.sku` arrives decoded; if it arrives percent-encoded, decode it once with `decodeURIComponent` inside a `try`.)

- [ ] **Step 4: Run the tests and the type check**

```bash
npx vitest run src/lib/storefront
npm run typecheck
npx eslint src/lib/storefront src/app/api/storefront
```

Expected: PASS, exit 0, clean.

- [ ] **Step 5: Read-only check against the LIVE shop with a throwaway token** (reads only — never `POST`):
  1. In a scratch SQL file (NOT a patch), insert a site + token for Eddy's Jewelers in a transaction you COMMIT, because the dev server must see it: `INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, created_by) VALUES ('9ada0b10-2166-4c97-8c41-cafed63ae232', 'Dev check (delete me)', ARRAY['dev-check.example.com'], 'https://dev-check.example.com/order/{token}', '<an owner user id of that shop>') RETURNING id;` then a token whose hash you computed with `node -e "const c=require('crypto');const t='sf_live_'+c.randomBytes(32).toString('base64url');console.log(t, c.createHash('sha256').update(t).digest('hex'), t.slice(-4))"`.
  2. Start the dev server in the background (`NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw`), wait for port 3060.
  3. `curl -s -H "Authorization: Bearer <token>" http://localhost:3060/api/storefront/v1/shop` → the shop JSON (slug `eddys`, `payments: ["card"]`). `…/items?limit=2` → 2 items + `next_cursor`; that cursor → the next 2, no repeat. `…/items/<a sku from the page>` → the item. `…/items/NO-SUCH` → `404 not_found`. `…/orders/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` → `404`. No header → `401 unauthorized`. `curl -s -D - …` shows `X-Request-Id` and no `Access-Control-Allow-Origin`.
  4. Clean up in a scratch file: `UPDATE storefront_tokens SET revoked_by = '<owner id>' WHERE site_id = '<site id>'; UPDATE storefront_sites SET deleted_by = '<owner id>' WHERE id = '<site id>';` (rows are never deleted — rule 2 spirit; they stay revoked / deleted). Stop the dev server BY PID (`netstat -ano | grep ":3060 " | grep LISTENING`, then `taskkill //PID <pid> //T //F`).

Say in the report that this throwaway site / token was made and revoked, with its id.

- [ ] **Step 6: Commit**

```bash
git add src/lib/storefront/reads-server.ts src/lib/storefront/storefront-reads.test.ts src/app/api/storefront/v1/shop/route.ts src/app/api/storefront/v1/items/route.ts "src/app/api/storefront/v1/items/[sku]/route.ts" "src/app/api/storefront/v1/orders/[token]/route.ts"
git commit -m "Storefront API v1 phase A: GET shop, items, item, order

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A8: Quote, checkout, cancel

**Files:**
- Create: `src/lib/storefront/checkout-server.ts`
- Create: `src/app/api/storefront/v1/quote/route.ts`, `src/app/api/storefront/v1/checkout/route.ts`, `src/app/api/storefront/v1/orders/[token]/cancel/route.ts`

- [ ] **Step 1: Write `src/lib/storefront/checkout-server.ts`**

```ts
import 'server-only'

/**
 * POST /quote, POST /checkout, POST /orders/{token}/cancel (contract
 * section 4). Every one is a second door into Sol's own functions:
 * storefront_quote() → online_order_quote(); startCheckout /
 * startZelleOrder → storefront_reserve() → online_order_reserve(); the
 * payment is booked by the Stripe webhook → online_order_settle() as for
 * every online order; cancelPendingByToken() is the order page's own cancel.
 */

import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { cancelPendingByToken, orderError, startCheckout, startZelleOrder, type CheckoutInput } from '@/lib/store/orders'
import { dec4 } from './money'
import { STOREFRONT_ERRORS, errorBody, fromOrderError, type StorefrontErrorCode } from './errors'
import { loadStoreFlags, requireCatalog } from './reads-server'
import { shapeQuote, type QuoteJson } from './shape'
import { checkReturnUrl, fillToken } from './sites'
import type { StorefrontCtx } from './route'
import {
  STOREFRONT_LIMITS,
  requestFingerprint,
  uniqueSkus,
  type StorefrontCheckoutBody,
  type StorefrontQuoteBody,
} from './validation'

export type ApiResult = { status: number; body: unknown; headers?: Record<string, string> }

function fail(code: StorefrontErrorCode, extra?: { field?: string; skus?: string[] }, headers?: Record<string, string>): ApiResult {
  return { status: STOREFRONT_ERRORS[code], body: errorBody(code, extra), headers }
}

async function quoteJson(tenantId: string, skus: string[], fulfillment: 'pickup' | 'ship', shipState: string | null) {
  const { data, error } = await createAdminClient().rpc('storefront_quote', {
    p_tenant_id: tenantId,
    p_skus: skus,
    p_fulfillment: fulfillment,
    p_ship_state: shipState,
  } as never)
  if (error) {
    const code = orderError(error.message)
    if (code !== 'generic') return { ok: false as const, code }
    throw new Error(`storefront_quote: ${error.message}`)
  }
  return { ok: true as const, quote: data as unknown as QuoteJson }
}

export async function quoteForStorefront(tenantId: string, body: StorefrontQuoteBody): Promise<ApiResult> {
  if (!(await requireCatalog(tenantId))) return fail('catalog_off')
  const skus = uniqueSkus(body.skus)
  if (skus.length > STOREFRONT_LIMITS.skusMax) return fail('too_many_items')
  const flags = await loadStoreFlags(tenantId)
  if (!flags.checkout) return fail('checkout_off')
  if (body.fulfillment === 'pickup' ? !flags.pickup : !flags.ship) return fail('fulfillment_off')
  const q = await quoteJson(tenantId, skus, body.fulfillment, body.ship_to?.state ?? null)
  if (!q.ok) return fail(fromOrderError(q.code))
  return { status: 200, body: shapeQuote(q.quote) }
}

async function loadSite(tenantId: string, siteId: string): Promise<{ hosts: string[] } | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('hosts')
    .eq('tenant_id', tenantId)
    .eq('id', siteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  return data ? { hosts: data.hosts ?? [] } : null
}

/** Which of these skus checkout would refuse right now (storefront_quote's own list). */
async function unavailableSkus(tenantId: string, skus: string[]): Promise<string[]> {
  const q = await quoteJson(tenantId, skus, 'pickup', null)
  return q.ok ? q.quote.unavailable : []
}

async function runCheckout(ctx: StorefrontCtx, slug: string, body: StorefrontCheckoutBody, skus: string[], returnTemplate: string, token: string): Promise<ApiResult> {
  const input: CheckoutInput = {
    tenantId: ctx.tenantId,
    slug,
    itemIds: [],
    token,
    name: body.contact.name,
    email: body.contact.email,
    phone: body.contact.phone,
    language: body.language,
    fulfillment: body.fulfillment,
    address: body.fulfillment === 'ship' && body.address ? body.address : null,
    site: { id: ctx.siteId, skus, returnUrl: fillToken(returnTemplate, token) },
  }
  const r = body.payment === 'zelle' ? await startZelleOrder(input) : await startCheckout(input)
  if (!r.ok) {
    const code = fromOrderError(r.error)
    if (code === 'item_unavailable') return fail(code, { skus: await unavailableSkus(ctx.tenantId, skus) })
    return fail(code)
  }
  return {
    status: 201,
    body: {
      order_token: r.order.token,
      order_number: r.order.number,
      subtotal: dec4(r.order.subtotal),
      tax: dec4(r.order.tax),
      shipping: dec4(r.order.shipping),
      total: dec4(r.order.total),
      expires_at: new Date(r.order.expiresAt).toISOString(),
      payment: body.payment,
      checkout_url: body.payment === 'card' ? r.url : null,
    },
  }
}

/**
 * The reserve, once per Idempotency-Key: same key + same body = the same
 * answer (nothing reserved twice); a different body = 409
 * idempotency_conflict. A 5xx is not kept, so the same key can be retried.
 */
export async function checkoutForStorefront(ctx: StorefrontCtx, body: StorefrontCheckoutBody, idemKey: string): Promise<ApiResult> {
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return fail('catalog_off')
  const skus = uniqueSkus(body.skus)
  if (skus.length > STOREFRONT_LIMITS.skusMax) return fail('too_many_items')
  const site = await loadSite(ctx.tenantId, ctx.siteId)
  if (!site) return fail('unauthorized')
  const returnTemplate = checkReturnUrl(body.return_url, site.hosts)
  if (!returnTemplate) return fail('bad_return_url', { field: 'return_url' })

  const admin = createAdminClient()
  const token = randomBytes(32).toString('base64url')
  const { data: claimRows, error: claimErr } = await admin.rpc('storefront_idem_claim', {
    p_site_id: ctx.siteId,
    p_key: idemKey,
    p_hash: requestFingerprint(body),
    p_order_token: token,
  })
  if (claimErr) throw new Error(`storefront_idem_claim: ${claimErr.message}`)
  const claim = claimRows?.[0]
  if (!claim) throw new Error('storefront_idem_claim: no answer')
  if (claim.o_state === 'conflict') return fail('idempotency_conflict')
  if (claim.o_state === 'in_progress') return fail('idempotency_in_progress', undefined, { 'Retry-After': '5' })
  if (claim.o_state === 'replay') return { status: claim.o_status ?? 500, body: claim.o_body }

  let result: ApiResult
  try {
    result = await runCheckout(ctx, shop.slug, body, skus, returnTemplate, token)
  } catch (err) {
    await admin.rpc('storefront_idem_release', { p_site_id: ctx.siteId, p_key: idemKey })
    throw err
  }
  if (result.status >= 500) {
    await admin.rpc('storefront_idem_release', { p_site_id: ctx.siteId, p_key: idemKey })
  } else {
    const { error } = await admin.rpc('storefront_idem_finish', {
      p_site_id: ctx.siteId,
      p_key: idemKey,
      p_status: result.status,
      p_body: result.body as never,
    })
    // The order exists either way; a lost answer only means a retry waits (in_progress).
    if (error) console.error('[storefront.checkout] could not keep the answer', ctx.requestId, error.message)
  }
  return result
}

/** The shopper came back without paying (contract section 4). Safe to call twice. */
export async function cancelForStorefront(tenantId: string, token: string): Promise<ApiResult> {
  const out = await cancelPendingByToken(tenantId, token)
  switch (out) {
    case 'cancelled':
    case 'already_cancelled':
      return { status: 200, body: { status: 'cancelled' } }
    case 'not_found':
      return fail('not_found')
    case 'not_pending':
    case 'paid':
      return fail('not_pending')
    case 'failed':
      return fail('generic')
  }
}
```

(As in Task A7, replace each `as never` with the generated `Args` type once `npm run db:types` has run; `p_body` is `Json`.)

- [ ] **Step 2: Write the three routes**

`src/app/api/storefront/v1/quote/route.ts`:

```ts
/** POST /api/storefront/v1/quote — prices skus; reserves nothing (contract section 4). */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { quoteForStorefront } from '@/lib/storefront/checkout-server'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { firstIssueField, storefrontQuoteSchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute('write', async (req, ctx) => {
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontQuoteSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await quoteForStorefront(ctx.tenantId, parsed.data)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
```

`src/app/api/storefront/v1/checkout/route.ts`:

```ts
/**
 * POST /api/storefront/v1/checkout — reserves the pieces and starts the
 * payment (contract section 4). Idempotency-Key header required.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { checkoutForStorefront } from '@/lib/storefront/checkout-server'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { IDEMPOTENCY_KEY_RE, firstIssueField, storefrontCheckoutSchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute('write', async (req, ctx) => {
  const key = req.headers.get('idempotency-key')?.trim() ?? ''
  if (!IDEMPOTENCY_KEY_RE.test(key)) return sfError('invalid', ctx.requestId, { field: 'Idempotency-Key' })
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontCheckoutSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await checkoutForStorefront(ctx, parsed.data, key)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
```

`src/app/api/storefront/v1/orders/[token]/cancel/route.ts`:

```ts
/** POST /api/storefront/v1/orders/{token}/cancel — the shopper came back without paying. */

import { sfJson } from '@/lib/storefront/errors'
import { cancelForStorefront } from '@/lib/storefront/checkout-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute<{ token: string }>('write', async (_req, ctx, params) => {
  const r = await cancelForStorefront(ctx.tenantId, params.token)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
```

- [ ] **Step 3: Checks**

```bash
npx vitest run src/lib/storefront src/lib/store
npm run typecheck
npx eslint src/lib/storefront src/app/api/storefront
```

Expected: PASS, exit 0, clean.

- [ ] **Step 4: What the build may NOT do here.** Do not call `POST /checkout` or `POST /quote` against the live database from the dev server (a checkout reserves a live piece and opens a live Stripe session on the shop's own account). The database half is proved by Task A1's dry run (reserve, quote, idempotency); the TypeScript half by the type check and review. The real end-to-end try is Eddy's (see "What Eddy tries"), with Stripe in the shop's TEST mode or a Tocoloro staging site — never by this build.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storefront/checkout-server.ts src/app/api/storefront/v1/quote/route.ts src/app/api/storefront/v1/checkout/route.ts "src/app/api/storefront/v1/orders/[token]/cancel/route.ts"
git commit -m "Storefront API v1 phase A: POST quote, checkout (idempotent), cancel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A9: Photo sizes (`?w=`)

**Files:**
- Modify: `src/app/(public)/s/[slug]/img/[photoId]/route.ts`

- [ ] **Step 1: Edit the route.** Rename the first argument `_req` → `req`. Add the import:

```ts
import { parsePhotoWidth } from '@/lib/storefront/photo-width'
```

Right after `if (!UUID.test(photoId)) return notFound()` add:

```ts
  // ?w=400|800|1600 (Storefront API): a smaller JPEG; any other value = the original.
  const width = parsePhotoWidth(new URL(req.url).searchParams.get('w'))
```

and replace the final `return new Response(upstream.body, { … })` with:

```ts
  const headers = {
    // Edge-cached for a day; a sold piece's photo stops resolving after that.
    'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    'X-Content-Type-Options': 'nosniff',
  }
  if (width) {
    try {
      // The same dynamic import src/lib/branding/logo-server.ts uses for the logo.
      const sharp = (await import('sharp')).default
      const input = Buffer.from(await upstream.arrayBuffer())
      const out = await sharp(input)
        .rotate()
        .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer()
      return new Response(new Uint8Array(out), {
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(out.length), ...headers },
      })
    } catch (err) {
      // A passing failure, never cached as "gone".
      console.error('[store.img] resize failed', err)
      return new Response('resize_failed', { status: 502 })
    }
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
      ...(upstream.headers.get('content-length') ? { 'Content-Length': upstream.headers.get('content-length')! } : {}),
      ...headers,
    },
  })
```

Update the file's header comment: add the line ` * ?w=400|800|1600 returns a JPEG that size (never larger than the original).`

- [ ] **Step 2: Check it against the live shop (read-only)** — with the dev server running: find a photo id of Eddy's Jewelers' public catalog (`SELECT p.id FROM public_catalog_photos p JOIN public_catalog_items i ON i.id = p.item_id WHERE i.tenant_id = '9ada0b10-2166-4c97-8c41-cafed63ae232' LIMIT 1` in a read-only scratch file — the shop has only 4 photos), then `curl -s -o NUL -D - "http://localhost:3060/s/eddys/img/<id>?w=400"`: `200`, `Content-Type: image/jpeg`, a `Content-Length` smaller than without `?w`; `?w=401` answers the original's content type. Stop the server BY PID.

- [ ] **Step 3: Type check, lint, commit**

```bash
npm run typecheck
npx eslint "src/app/(public)/s/[slug]/img/[photoId]/route.ts"
git add "src/app/(public)/s/[slug]/img/[photoId]/route.ts"
git commit -m "Storefront API v1 phase A: catalog photos at 400, 800 or 1600 px

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A10: The Google feed and canonical links point at the site

**Files:**
- Modify: `src/lib/store/feed.ts`, `src/lib/store/feed.test.ts`
- Modify: `src/app/(public)/s/[slug]/feeds/products.xml/route.ts`
- Modify: `src/app/(public)/s/[slug]/catalog/[sku]/page.tsx`, `src/app/(public)/s/[slug]/page.tsx`

- [ ] **Step 1: Write the failing test** — append to `src/lib/store/feed.test.ts` (add `type FeedItem` to its import from `./feed` if it is not imported):

```ts
describe('buildFeedXml product links (Storefront API, contract decision 3)', () => {
  const item: FeedItem = {
    sku: 'INV-1', description: '14K ring', category: 'ring', brand: null, model: null, metal: 'gold',
    karat: '14K', weight_grams: 3, condition: 'used', list_price: 100, photoIds: ['p1'],
  }
  const shop = { name: 'Shop', baseUrl: 'https://app.example.com/s/eddys', ship: { enabled: false, flatRate: 0, freeOver: null } }
  it("links to Sol's page by default", () => {
    expect(buildFeedXml(shop, [item])).toContain('<g:link>https://app.example.com/s/eddys/catalog/INV-1</g:link>')
  })
  it("links to the site's product page when the shop has one; images stay on Sol", () => {
    const xml = buildFeedXml({ ...shop, productUrl: (sku) => `https://eddysjewelers.com/p/${sku}` }, [item])
    expect(xml).toContain('<g:link>https://eddysjewelers.com/p/INV-1</g:link>')
    expect(xml).toContain('<g:image_link>https://app.example.com/s/eddys/img/p1</g:image_link>')
  })
})
```

Run: `npx vitest run src/lib/store/feed.test.ts`
Expected: FAIL — TypeScript / vitest: `productUrl` does not exist on `FeedShop` (or the link assertion fails).

- [ ] **Step 2: Edit `src/lib/store/feed.ts`.** In `FeedShop` add after `baseUrl`:

```ts
  /** The shop's website product page (Storefront API, patches/0252); images stay on baseUrl. */
  productUrl?: (sku: string) => string
```

and in `buildFeedXml` replace `tag('g:link', itemUrl(shop.baseUrl, i.sku)),` with:

```ts
      tag('g:link', shop.productUrl ? shop.productUrl(i.sku) : itemUrl(shop.baseUrl, i.sku)),
```

Run: `npx vitest run src/lib/store/feed.test.ts` — Expected: PASS.

- [ ] **Step 3: The feed route** — `src/app/(public)/s/[slug]/feeds/products.xml/route.ts`: add the imports

```ts
import { siteLinks } from '@/lib/storefront/links-server'
import { productPageUrl } from '@/lib/storefront/sites'
```

replace the `Promise.all` line with

```ts
  const [baseUrl, items, site] = await Promise.all([
    storeBaseUrl(tenant.public_slug),
    loadFeedItems(tenant.id),
    siteLinks(tenant.id),
  ])
```

and add to the object passed to `buildFeedXml`, after `baseUrl,`:

```ts
      productUrl: site ? (sku: string) => productPageUrl(site.productTemplate, sku) : undefined,
```

- [ ] **Step 4: The item page** — `src/app/(public)/s/[slug]/catalog/[sku]/page.tsx`: add the same two imports. In the page component replace

```ts
  const [store, base] = await Promise.all([fetchPublicStore(tenant.id), storeBaseUrl(slug)])
  const url = itemUrl(base, item.sku)
```

with

```ts
  const [store, base, site] = await Promise.all([fetchPublicStore(tenant.id), storeBaseUrl(slug), siteLinks(tenant.id)])
  // The shop's own website, when it has one, is the page search engines should list (contract decision 4).
  const url = site ? productPageUrl(site.productTemplate, item.sku) : itemUrl(base, item.sku)
```

and in `generateMetadata` replace

```ts
  const base = await storeBaseUrl(slug)
  const url = itemUrl(base, item.sku)
```

with

```ts
  const [base, site] = await Promise.all([storeBaseUrl(slug), siteLinks(tenant.id)])
  const url = site ? productPageUrl(site.productTemplate, item.sku) : itemUrl(base, item.sku)
```

(`imageUrl(base, …)` stays: photos are served by Sol.)

- [ ] **Step 5: The home page** — `src/app/(public)/s/[slug]/page.tsx`: import `siteLinks` and in `generateMetadata`, after `if (!tenant) return { title: 'Not found' }`, add `const site = await siteLinks(tenant.id)` and add to the returned object:

```ts
    ...(site ? { alternates: { canonical: site.home } } : {}),
```

- [ ] **Step 6: Checks and commit**

```bash
npx vitest run src/lib/store
npm run typecheck
npx eslint src/lib/store/feed.ts "src/app/(public)/s/[slug]"
git add src/lib/store/feed.ts src/lib/store/feed.test.ts "src/app/(public)/s/[slug]/feeds/products.xml/route.ts" "src/app/(public)/s/[slug]/catalog/[sku]/page.tsx" "src/app/(public)/s/[slug]/page.tsx"
git commit -m "Storefront API v1 phase A: feed and canonical links go to the shop's website when it has one

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A11: The words on the screen

**Files:**
- Modify: `src/lib/i18n/en.ts`, `src/lib/i18n/es.ts`

- [ ] **Step 1: A new block inside `storeSettings`**, after its `feed: { … },` block (en.ts first; es.ts gets the same keys in Spanish — check the app's own words in `es.ts`: "Tienda en línea", "sitio web", "Configuración"):

```ts
    websites: {
      card: 'Websites',
      cardHelp: 'Connect your own website to this catalog and checkout. Owner only.',
      open: 'Manage websites',
      title: 'Websites',
      subtitle: 'Your own website shows this catalog and sends its checkout to Sol: the pieces, prices, tax and payments stay in Sol.',
      apiBase: 'API address',
      none: 'No website connected yet.',
      add: 'Add a website',
      name: 'Name',
      hosts: 'Web addresses',
      hostsHelp: "The website's addresses, one per line, like eddysjewelers.com and www.eddysjewelers.com. Up to 5.",
      orderTemplate: 'Order page address',
      orderTemplateHelp: "The website's page for one order, with {token} where the order goes, like https://eddysjewelers.com/order/{token}. Order emails and texts link there.",
      productTemplate: 'Product page address (optional)',
      productTemplateHelp: "The website's page for one piece, with {sku} where the SKU goes. When it is set, the Google product feed and this store's own catalog pages point there.",
      save: 'Save website',
      saving: 'Saving…',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete website',
      deleteConfirm: "Delete {name}? Its tokens stop working at once and its order links go back to Sol's order page. This cannot be undone.",
      tokens: 'API tokens',
      tokensHelp: "The website's server uses a token to read the catalog and start checkouts. Give it only to whoever runs the website. At most 2 per website, so you can switch to a new one before revoking the old one.",
      makeToken: 'Make a token',
      tokenOnce: 'Copy this token now. It will not be shown again.',
      copy: 'Copy',
      copied: 'Copied',
      done: 'Done',
      tokenEnds: 'Ends in {hint}',
      created: 'Made {date}',
      lastUsed: 'Last used {date}',
      neverUsed: 'Never used',
      revokedOn: 'Revoked {date}',
      revoke: 'Revoke',
      revokeConfirm: 'Revoke the token ending in {hint}? The website stops working until it gets a new one.',
      customDomainWarning: "{domain} is also set as this store's own domain on the Online store page. If that address now shows your website, remove it there.",
      errors: {
        name_required: 'Give the website a name.',
        bad_hosts: 'Enter 1 to 5 web addresses like eddysjewelers.com.',
        app_host: "That is Sol's own address, not your website's.",
        bad_order_template: 'The order page address must start with https:// on one of the web addresses above and contain {token} once.',
        bad_product_template: 'The product page address must start with https:// on one of the web addresses above and contain {sku} once.',
        too_many_sites: 'A store can connect up to 5 websites.',
        too_many_tokens: 'This website already has 2 tokens. Revoke one first.',
        not_found: 'That website or token is gone. Reload the page.',
        not_allowed: 'Only the owner can change websites.',
        generic: 'Something went wrong. Try again.',
      },
    },
```

Spanish (es.ts, same keys):

```ts
    websites: {
      card: 'Sitios web',
      cardHelp: 'Conecte su propio sitio web a este catálogo y al pago. Solo el dueño.',
      open: 'Administrar sitios web',
      title: 'Sitios web',
      subtitle: 'Su propio sitio web muestra este catálogo y manda el pago a Sol: las piezas, los precios, el impuesto y los pagos se quedan en Sol.',
      apiBase: 'Dirección del API',
      none: 'Todavía no hay un sitio web conectado.',
      add: 'Agregar un sitio web',
      name: 'Nombre',
      hosts: 'Direcciones web',
      hostsHelp: 'Las direcciones del sitio, una por línea, como eddysjewelers.com y www.eddysjewelers.com. Hasta 5.',
      orderTemplate: 'Dirección de la página del pedido',
      orderTemplateHelp: 'La página del sitio para un pedido, con {token} donde va el pedido, como https://eddysjewelers.com/order/{token}. Los correos y textos del pedido enlazan allí.',
      productTemplate: 'Dirección de la página del producto (opcional)',
      productTemplateHelp: 'La página del sitio para una pieza, con {sku} donde va el SKU. Cuando está puesta, el catálogo de productos de Google y las páginas de catálogo de esta tienda apuntan allí.',
      save: 'Guardar sitio web',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      edit: 'Editar',
      delete: 'Eliminar sitio web',
      deleteConfirm: '¿Eliminar {name}? Sus tokens dejan de funcionar enseguida y los enlaces de sus pedidos vuelven a la página de pedido de Sol. No se puede deshacer.',
      tokens: 'Tokens del API',
      tokensHelp: 'El servidor del sitio usa un token para leer el catálogo y empezar pagos. Déselo solo a quien maneja el sitio. Hasta 2 por sitio, para cambiar a uno nuevo antes de revocar el viejo.',
      makeToken: 'Crear un token',
      tokenOnce: 'Copie este token ahora. No se volverá a mostrar.',
      copy: 'Copiar',
      copied: 'Copiado',
      done: 'Listo',
      tokenEnds: 'Termina en {hint}',
      created: 'Creado {date}',
      lastUsed: 'Último uso {date}',
      neverUsed: 'Nunca usado',
      revokedOn: 'Revocado {date}',
      revoke: 'Revocar',
      revokeConfirm: '¿Revocar el token que termina en {hint}? El sitio deja de funcionar hasta que reciba uno nuevo.',
      customDomainWarning: '{domain} también está puesto como el dominio propio de esta tienda en la página Tienda en línea. Si esa dirección ahora muestra su sitio web, quítelo allí.',
      errors: {
        name_required: 'Póngale un nombre al sitio web.',
        bad_hosts: 'Escriba de 1 a 5 direcciones web como eddysjewelers.com.',
        app_host: 'Esa es la dirección de Sol, no la de su sitio web.',
        bad_order_template: 'La dirección de la página del pedido debe empezar con https:// en una de las direcciones web de arriba y tener {token} una vez.',
        bad_product_template: 'La dirección de la página del producto debe empezar con https:// en una de las direcciones web de arriba y tener {sku} una vez.',
        too_many_sites: 'Una tienda puede conectar hasta 5 sitios web.',
        too_many_tokens: 'Este sitio ya tiene 2 tokens. Revoque uno primero.',
        not_found: 'Ese sitio web o token ya no existe. Vuelva a cargar la página.',
        not_allowed: 'Solo el dueño puede cambiar los sitios web.',
        generic: 'Algo salió mal. Intente de nuevo.',
      },
    },
```

- [ ] **Step 2: The "Website" tag on Online orders** — inside the `onlineOrders` block of both files (the one `src/app/(staff)/pos/online-orders/content.tsx` reads), add `fromWebsite: 'Website',` (en) / `fromWebsite: 'Sitio web',` (es).

- [ ] **Step 3: Type check and commit**

```bash
npm run typecheck
npx vitest run src/lib/i18n
git add src/lib/i18n/en.ts src/lib/i18n/es.ts
git commit -m "Storefront API v1 phase A: words for Settings > Online store > Websites

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: typecheck exit 0 (es.ts must have the same keys — `Dictionary` is `typeof en`).

---

### Task A12: Settings → Online store → Websites; the Website tag; audit; data export

**Files:**
- Create: `src/lib/storefront/sites-server.ts`
- Create: `src/app/(staff)/settings/store/websites/page.tsx`, `content.tsx`, `actions.ts`
- Modify: `src/app/(staff)/settings/store/page.tsx`, `content.tsx`
- Modify: `src/app/(staff)/pos/online-orders/page.tsx`, `content.tsx`
- Modify: `src/lib/audit.ts`, `src/lib/data-export/spec.ts`, `src/lib/data-export/spec.test.ts`

- [ ] **Step 1: Audit actions** — in `src/lib/audit.ts`, at the end of the `AuditAction` union (after `| 'member_extras'`), add:

```ts
  // Storefront API (patches/0252): a shop's website and its API tokens.
  // Never the token or a secret in `changes` — the hint and the site only.
  | 'storefront_site_save'
  | 'storefront_site_delete'
  | 'storefront_token_create'
  | 'storefront_token_revoke'
```

- [ ] **Step 2: Data export** — in `src/lib/data-export/spec.ts` add to `EXCLUDED_TABLES`:

```ts
  'storefront_tokens', // API token hashes (patches/0252)
  'storefront_idempotency', // kept checkout answers (order tokens)
  'storefront_rate_windows', // request counters
  'storefront_events', // the website ping outbox (patches/0253)
```

and in `spec.test.ts`, in `'never exports the secret tables'`:

```ts
    expect(EXCLUDED_TABLES.has('storefront_tokens')).toBe(true)
    expect(EXCLUDED_TABLES.has('storefront_idempotency')).toBe(true)
    expect(keepColumn('storefront_sites', 'webhook_url')).toBe(false)
```

- [ ] **Step 3: Write `src/lib/storefront/sites-server.ts`**

```ts
import 'server-only'

/**
 * Settings → Online store → Websites reads (patches/0252). Service role
 * after the owner check of the page; never the token hash.
 */

import { createAdminClient } from '@/lib/supabase/admin'

export type SettingsToken = {
  id: string
  hint: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export type SettingsSite = {
  id: string
  name: string
  hosts: string[]
  orderPageTemplate: string
  productPageTemplate: string | null
  createdAt: string
  tokens: SettingsToken[]
}

export async function loadSitesForSettings(tenantId: string): Promise<SettingsSite[]> {
  const admin = createAdminClient()
  const { data: sites, error } = await admin
    .from('storefront_sites')
    .select('id, name, hosts, order_page_template, product_page_template, created_at')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  const ids = (sites ?? []).map((s) => s.id)
  let tokens: Array<{ id: string; site_id: string; token_hint: string; created_at: string; last_used_at: string | null; revoked_at: string | null }> = []
  if (ids.length) {
    const r = await admin
      .from('storefront_tokens')
      .select('id, site_id, token_hint, created_at, last_used_at, revoked_at')
      .eq('tenant_id', tenantId)
      .in('site_id', ids)
      .order('created_at', { ascending: false })
    if (r.error) throw new Error(`storefront_tokens: ${r.error.message}`)
    tokens = r.data ?? []
  }
  return (sites ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    hosts: s.hosts ?? [],
    orderPageTemplate: s.order_page_template,
    productPageTemplate: s.product_page_template,
    createdAt: s.created_at,
    tokens: tokens
      .filter((k) => k.site_id === s.id)
      .map((k) => ({ id: k.id, hint: k.token_hint, createdAt: k.created_at, lastUsedAt: k.last_used_at, revokedAt: k.revoked_at })),
  }))
}
```

- [ ] **Step 4: Write `src/app/(staff)/settings/store/websites/actions.ts`**

```ts
'use server'

/**
 * Settings → Online store → Websites (patches/0252). The OWNER (owner /
 * chain_admin, requireOwner) only — an API token is a login (rule 56:
 * integrations are owner powers, not permission keys). Service role after
 * the guard; every query is scoped to the active shop (rule 8). Audited,
 * never with the token.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { cleanSiteInput, type SiteError, type SiteForm } from '@/lib/storefront/sites'
import { makeStorefrontToken } from '@/lib/storefront/tokens'
import { STOREFRONT_LIMITS } from '@/lib/storefront/validation'

const PATH = '/settings/store/websites'

export type WebsiteError = SiteError | 'too_many_sites' | 'too_many_tokens' | 'not_found' | 'not_allowed' | 'generic'
type Fail = { ok: false; error: WebsiteError }

async function ownerWithRetail(): Promise<{ tenantId: string; userId: string } | null> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  const { data: t, error } = await createAdminClient().from('tenants').select('has_retail').eq('id', ctx.tenantId).maybeSingle()
  if (error) throw new Error(`tenants: ${error.message}`)
  return t?.has_retail ? { tenantId: ctx.tenantId, userId } : null
}

export async function saveSiteAction(form: SiteForm, siteId: string | null): Promise<{ ok: true; id: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const clean = cleanSiteInput(form, { appUrl: process.env.NEXT_PUBLIC_APP_URL, baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN })
  if (!clean.ok) return clean
  const row = {
    name: clean.value.name,
    hosts: clean.value.hosts,
    order_page_template: clean.value.orderPageTemplate,
    product_page_template: clean.value.productPageTemplate,
  }
  const admin = createAdminClient()

  if (siteId) {
    const { data, error } = await admin
      .from('storefront_sites')
      .update(row)
      .eq('id', siteId)
      .eq('tenant_id', who.tenantId)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[settings.websites] save', error.message)
      return { ok: false, error: 'generic' }
    }
    if (!data) return { ok: false, error: 'not_found' }
    await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_site_save', tableName: 'storefront_sites', recordId: data.id, changes: row })
    revalidatePath(PATH)
    return { ok: true, id: data.id }
  }

  const { count, error: cErr } = await admin
    .from('storefront_sites')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
  if (cErr) return { ok: false, error: 'generic' }
  if ((count ?? 0) >= STOREFRONT_LIMITS.sitesPerShop) return { ok: false, error: 'too_many_sites' }
  const { data, error } = await admin
    .from('storefront_sites')
    .insert({ ...row, tenant_id: who.tenantId, created_by: who.userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[settings.websites] add', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_site_save', tableName: 'storefront_sites', recordId: data.id, changes: { created: true, ...row } })
  revalidatePath(PATH)
  return { ok: true, id: data.id }
}

/** Soft delete: its tokens are revoked first, then the site is deleted (and frozen). */
export async function deleteSiteAction(siteId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const admin = createAdminClient()
  const { error: tErr } = await admin
    .from('storefront_tokens')
    .update({ revoked_by: who.userId })
    .eq('tenant_id', who.tenantId)
    .eq('site_id', siteId)
    .is('revoked_at', null)
  if (tErr) return { ok: false, error: 'generic' }
  const { data, error } = await admin
    .from('storefront_sites')
    .update({ deleted_by: who.userId })
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .select('id, name')
    .maybeSingle()
  if (error) return { ok: false, error: 'generic' }
  if (!data) return { ok: false, error: 'not_found' }
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_site_delete', tableName: 'storefront_sites', recordId: siteId, changes: { name: data.name } })
  revalidatePath(PATH)
  return { ok: true }
}

/** A new token, returned ONCE; the database keeps only its hash. */
export async function createTokenAction(siteId: string): Promise<{ ok: true; token: string; hint: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const admin = createAdminClient()
  const { data: site, error: sErr } = await admin
    .from('storefront_sites')
    .select('id')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (sErr) return { ok: false, error: 'generic' }
  if (!site) return { ok: false, error: 'not_found' }
  const { count, error: cErr } = await admin
    .from('storefront_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', who.tenantId)
    .eq('site_id', siteId)
    .is('revoked_at', null)
  if (cErr) return { ok: false, error: 'generic' }
  if ((count ?? 0) >= STOREFRONT_LIMITS.tokensPerSite) return { ok: false, error: 'too_many_tokens' }

  const made = makeStorefrontToken()
  const { data, error } = await admin
    .from('storefront_tokens')
    .insert({ tenant_id: who.tenantId, site_id: siteId, token_hash: made.hash, token_hint: made.hint, created_by: who.userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[settings.websites] token', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_token_create', tableName: 'storefront_tokens', recordId: data.id, changes: { site_id: siteId, hint: made.hint } })
  revalidatePath(PATH)
  return { ok: true, token: made.token, hint: made.hint }
}

export async function revokeTokenAction(tokenId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const { data, error } = await createAdminClient()
    .from('storefront_tokens')
    .update({ revoked_by: who.userId })
    .eq('id', tokenId)
    .eq('tenant_id', who.tenantId)
    .is('revoked_at', null)
    .select('id, site_id, token_hint')
    .maybeSingle()
  if (error) return { ok: false, error: 'generic' }
  if (!data) return { ok: false, error: 'not_found' }
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_token_revoke', tableName: 'storefront_tokens', recordId: tokenId, changes: { site_id: data.site_id, hint: data.token_hint } })
  revalidatePath(PATH)
  return { ok: true }
}
```

- [ ] **Step 5: Write `src/app/(staff)/settings/store/websites/page.tsx`**

```tsx
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl } from '@/lib/store/orders'
import { loadSitesForSettings } from '@/lib/storefront/sites-server'
import WebsitesContent from './content'

export const dynamic = 'force-dynamic'

const OWNER = new Set(['owner', 'chain_admin'])

/**
 * /settings/store/websites — the shop's own websites and their Storefront
 * API tokens (patches/0252). Owner / chain_admin only; stores with retail.
 */
export default async function WebsitesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !OWNER.has(ctx.tenantRole)) redirect('/settings/store')
  const { data: t, error } = await createAdminClient()
    .from('tenants')
    .select('has_retail, custom_domain')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (error) throw new Error(`tenants: ${error.message}`)
  if (!t?.has_retail) redirect('/settings')
  const sites = await loadSitesForSettings(ctx.tenantId)
  return (
    <WebsitesContent
      sites={sites}
      solCustomDomain={t.custom_domain ?? null}
      apiBase={`${appBaseUrl()}/api/storefront/v1`}
    />
  )
}
```

- [ ] **Step 6: Write `src/app/(staff)/settings/store/websites/content.tsx`**

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Copy, Globe, Key, Plus, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { SettingsSite } from '@/lib/storefront/sites-server'
import type { SiteForm } from '@/lib/storefront/sites'
import { createTokenAction, deleteSiteAction, revokeTokenAction, saveSiteAction, type WebsiteError } from './actions'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const goldBtn =
  'inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const plainBtn =
  'inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50'

const EMPTY: SiteForm = { name: '', hosts: '', orderPageTemplate: '', productPageTemplate: '' }

export default function WebsitesContent({
  sites,
  solCustomDomain,
  apiBase,
}: {
  sites: SettingsSite[]
  solCustomDomain: string | null
  apiBase: string
}) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const [adding, setAdding] = useState(false)

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <Link href="/settings/store" className="inline-flex items-center gap-1 text-sm text-blue hover:text-blue-2">
          <ArrowLeft size={14} /> {t.storeSettings.title}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{w.title}</h1>
        <p className="mt-1 text-sm text-muted">{w.subtitle}</p>
        <p className="mt-2 text-xs text-muted">
          {w.apiBase}: <code className="font-mono text-foreground">{apiBase}</code>
        </p>
      </div>

      {sites.length === 0 && !adding ? <p className="text-sm text-muted">{w.none}</p> : null}

      {sites.map((s) => (
        <SiteCard key={s.id} site={s} solCustomDomain={solCustomDomain} />
      ))}

      {adding ? (
        <SiteEditor initial={EMPTY} siteId={null} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={goldBtn} onClick={() => setAdding(true)}>
          <Plus size={16} /> {w.add}
        </button>
      )}
    </div>
  )
}

function useErrorText() {
  const { t } = useI18n()
  return (e: WebsiteError) => t.storeSettings.websites.errors[e]
}

function SiteEditor({ initial, siteId, onDone }: { initial: SiteForm; siteId: string | null; onDone: () => void }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const errorText = useErrorText()
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof SiteForm, val: string) => setV((p) => ({ ...p, [k]: val }))

  const save = () => {
    setErr(null)
    start(async () => {
      const r = await saveSiteAction(v, siteId)
      if (!r.ok) return setErr(errorText(r.error))
      router.refresh()
      onDone()
    })
  }

  const field = (k: keyof SiteForm, label: string, help?: string, area = false) => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      {area ? (
        <textarea rows={2} value={v[k]} onChange={(e) => set(k, e.target.value)} className={`${inputCls} font-mono`} />
      ) : (
        <input type="text" value={v[k]} onChange={(e) => set(k, e.target.value)} className={`${inputCls} ${k === 'name' ? '' : 'font-mono'}`} />
      )}
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
    </label>
  )

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      {field('name', w.name)}
      {field('hosts', w.hosts, w.hostsHelp, true)}
      {field('orderPageTemplate', w.orderTemplate, w.orderTemplateHelp)}
      {field('productPageTemplate', w.productTemplate, w.productTemplateHelp)}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
      <div className="flex items-center gap-2">
        <button type="button" className={goldBtn} disabled={pending} onClick={save}>
          {pending ? w.saving : w.save}
        </button>
        <button type="button" className={plainBtn} disabled={pending} onClick={onDone}>
          {w.cancel}
        </button>
      </div>
    </section>
  )
}

function SiteCard({ site, solCustomDomain }: { site: SettingsSite; solCustomDomain: string | null }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [editing, setEditing] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const when = (iso: string) => absoluteTimestamp(iso, tz)

  if (editing) {
    return (
      <SiteEditor
        siteId={site.id}
        initial={{
          name: site.name,
          hosts: site.hosts.join('\n'),
          orderPageTemplate: site.orderPageTemplate,
          productPageTemplate: site.productPageTemplate ?? '',
        }}
        onDone={() => setEditing(false)}
      />
    )
  }

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: WebsiteError }>) => {
    setErr(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) return setErr(errorText(r.error))
      router.refresh()
    })
  }

  const makeToken = () => {
    setErr(null)
    start(async () => {
      const r = await createTokenAction(site.id)
      if (!r.ok) return setErr(errorText(r.error))
      setShown(r.token)
      router.refresh()
    })
  }

  const copy = async () => {
    if (!shown) return
    try {
      await navigator.clipboard.writeText(shown)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the token is selectable text */
    }
  }

  const live = site.tokens.filter((k) => !k.revokedAt)
  const clash = solCustomDomain && site.hosts.includes(solCustomDomain.toLowerCase())

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe size={18} /> {site.name}
          </h2>
          <p className="mt-1 font-mono text-xs text-muted">{site.hosts.join(' · ')}</p>
          <p className="mt-1 truncate font-mono text-xs text-muted">{site.orderPageTemplate}</p>
          {site.productPageTemplate ? <p className="truncate font-mono text-xs text-muted">{site.productPageTemplate}</p> : null}
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setEditing(true)}>
            {w.edit}
          </button>
          <button
            type="button"
            className={`${plainBtn} text-danger`}
            disabled={pending}
            onClick={() => {
              if (window.confirm(w.deleteConfirm.replace('{name}', site.name))) run(() => deleteSiteAction(site.id))
            }}
          >
            {w.delete}
          </button>
        </div>
      </div>

      {clash ? (
        <p className="flex items-start gap-2 text-xs text-warning">
          <Warning size={16} className="mt-0.5 shrink-0" />
          {w.customDomainWarning.replace('{domain}', solCustomDomain)}
        </p>
      ) : null}

      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Key size={16} /> {w.tokens}
        </h3>
        <p className="text-xs text-muted">{w.tokensHelp}</p>

        {shown ? (
          <div className="space-y-2 rounded-xl border border-warning p-3">
            <p className="text-xs font-semibold text-warning">{w.tokenOnce}</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
                {shown}
              </code>
              <button type="button" className={plainBtn} onClick={copy}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? w.copied : w.copy}
              </button>
            </div>
            <button type="button" className={plainBtn} onClick={() => setShown(null)}>
              {w.done}
            </button>
          </div>
        ) : null}

        <ul className="divide-y divide-border text-xs">
          {site.tokens.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 py-2">
              <span className="font-mono text-foreground">{w.tokenEnds.replace('{hint}', k.hint)}</span>
              <span className="flex-1 text-muted">
                {w.created.replace('{date}', when(k.createdAt))} ·{' '}
                {k.revokedAt
                  ? w.revokedOn.replace('{date}', when(k.revokedAt))
                  : k.lastUsedAt
                    ? w.lastUsed.replace('{date}', when(k.lastUsedAt))
                    : w.neverUsed}
              </span>
              {!k.revokedAt ? (
                <button
                  type="button"
                  className={`${plainBtn} text-danger`}
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(w.revokeConfirm.replace('{hint}', k.hint))) run(() => revokeTokenAction(k.id))
                  }}
                >
                  {w.revoke}
                </button>
              ) : null}
            </li>
          ))}
        </ul>

        {live.length < 2 ? (
          <button type="button" className={plainBtn} disabled={pending} onClick={makeToken}>
            <Key size={14} /> {w.makeToken}
          </button>
        ) : null}
        {err ? <p className="text-sm text-danger">{err}</p> : null}
      </div>
    </section>
  )
}
```

Before writing it, check two imports against the code: `absoluteTimestamp(iso, tz)` in `src/lib/format/datetime` (grep its signature — `src/app/(staff)/pos/online-orders/content.tsx` uses it with `useShopTimeZone()`; copy that call exactly), and that `useShopTimeZone` is provided on settings pages (the staff layout provides it — if not, the hook's default is the fallback; grep `ShopTimeZoneProvider` in `src/app/(staff)/layout.tsx`). The number `2` in `live.length < 2` is `STOREFRONT_LIMITS.tokensPerSite` — import it from `@/lib/storefront/validation` instead of the literal (the module is pure; the browser may import it — it uses `node:crypto` only inside `requestFingerprint`; if the client bundle refuses `node:crypto`, move `STOREFRONT_LIMITS` to its own `src/lib/storefront/limits.ts` and import it from there in both places).

- [ ] **Step 7: The card on Settings → Online store.** In `src/app/(staff)/settings/store/page.tsx` pass a new prop `websitesHref={canEdit && t?.has_retail ? '/settings/store/websites' : null}` to `StoreSettingsContent`. In `content.tsx` add `websitesHref: string | null` to the props (type and destructuring) and, right after `<DomainCard state={domain} canEdit={canEdit} />`, add (a `Link` inside the form is fine; no nested form):

```tsx
      {websitesHref ? (
        <section className="space-y-2 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">{s.websites.card}</h2>
          <p className="text-xs text-muted">{s.websites.cardHelp}</p>
          <Link href={websitesHref} className="inline-flex items-center gap-1 text-sm font-semibold text-blue hover:text-blue-2">
            {s.websites.open}
          </Link>
        </section>
      ) : null}
```

- [ ] **Step 8: The "Website" tag on Online orders.** In `src/app/(staff)/pos/online-orders/page.tsx` add `, source` to the `.select(…)` and `fromWebsite: o.source === 'site',` to the row object; in `content.tsx` add `fromWebsite: boolean` to `OrderRow` and change the customer cell to:

```tsx
                    <td className="px-3 py-2 text-foreground">
                      {r.customer}
                      {r.fromWebsite ? (
                        <span className="ml-2 inline-flex rounded-md bg-info/10 px-1.5 py-0.5 text-xs text-info">{o.fromWebsite}</span>
                      ) : null}
                    </td>
```

(Check the variable the file uses for `t.onlineOrders` — the column header reads `o.columns.customer`, so it is `o`.)

- [ ] **Step 9: Checks and commit**

```bash
npx vitest run src/lib/data-export src/lib/storefront
npm run typecheck
npx eslint src/lib/storefront "src/app/(staff)/settings/store" "src/app/(staff)/pos/online-orders" src/lib/audit.ts src/lib/data-export
git add src/lib/audit.ts src/lib/data-export/spec.ts src/lib/data-export/spec.test.ts src/lib/storefront/sites-server.ts "src/app/(staff)/settings/store/websites/page.tsx" "src/app/(staff)/settings/store/websites/content.tsx" "src/app/(staff)/settings/store/websites/actions.ts" "src/app/(staff)/settings/store/page.tsx" "src/app/(staff)/settings/store/content.tsx" "src/app/(staff)/pos/online-orders/page.tsx" "src/app/(staff)/pos/online-orders/content.tsx"
git commit -m "Storefront API v1 phase A: Settings > Online store > Websites (sites and tokens), Website tag on online orders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A13: The guide, What's new, rule 69, the browser checks, review, push (phase A ships)

**Files:**
- Create: `docs/user-guides/websites.md`
- Modify: `docs/user-guides/settings-store-setup.md` (one line), `src/lib/assistant/kb.generated.ts`, `routes.generated.ts`, `src/lib/help/whats-new.ts`, `CLAUDE.md`, `scripts/smoke-browser.mjs`, `Progress.txt`

- [ ] **Step 1: The guide** — `docs/user-guides/websites.md` (format and the three rules in `docs/user-guides/README.md`; `src/lib/assistant/guides.test.ts` enforces: every **bold** phrase is EXACTLY an English string of `en.ts`, every `backticked` text a real page path, never bold for emphasis):

```markdown
<!-- summary: Connecting the store's own website to Sol: add a website, make or revoke its API token, and what the website can and cannot do. -->
<!-- keywords: website, web site, own website, storefront, API, API token, token, domain, Tocoloro, Luxe, online store, checkout on our website, sitio web, página web, tienda en línea, token del API, dominio -->
<!-- pages: /settings/store/websites -->
<!-- module: retail -->
<!-- owner: true -->
# Your own website (Websites)

## What it is
A website of the store's own, on its own address, can show the store's online catalog and take orders. The website does not copy the stock: it asks Sol for the pieces and prices every time, and when a shopper pays, Sol holds the pieces, charges the card on the store's own Stripe account, and records the sale, the same way as an order from the store's catalog page on Sol. The website only shows what the store's public catalog shows.

## How to get there
**Settings** → **Online store** → **Manage websites** (`/settings/store/websites`). Only the owner sees it.

## Add a website
1. Press **Add a website**.
2. **Name**: any name, for you.
3. **Web addresses**: the website's addresses, one per line (for example the address with and without www).
4. **Order page address**: the website's page for one order, with {token} where the order goes. Order emails and texts link there.
5. **Product page address (optional)**: the website's page for one piece, with {sku} where the SKU goes. When it is set, the Google product feed and the store's catalog pages on Sol point to the website.
6. Press **Save website**.

## Give the website its token
1. On the website's card, under **API tokens**, press **Make a token**.
2. Press **Copy** and send the token to whoever runs the website. It is shown only once.
3. Press **Done**.

A website can have 2 tokens at once, so a new one can be put in place before the old one is revoked.

## Stop a token or a website
- **Revoke** on a token: the website stops working at once until it gets a new token.
- **Delete website**: its tokens stop working and its order emails link to Sol's order page again. It cannot be undone; add it again if needed.

## Rules to know
- Only the owner can add websites and make tokens. A token is like a password: whoever has it can read the catalog and start checkouts for the store.
- The website shows only pieces that are on the public catalog: never firearms, hidden pieces, pawned items, or pieces held for an order.
- The price, the sales tax, shipping and the order limit are Sol's. A piece is held the moment the shopper starts paying, so it cannot be sold twice.
- Orders from the website show on Online orders with a "Website" tag and are handled exactly like the other online orders.
- If the store's own domain on the Online store page is the same address as the website, remove it there when the address starts showing the website.

## Common questions
**Do I have to put the pieces on the website?** No. Every piece on the public catalog shows there by itself, with its price, photos and online description. Photos make a big difference.

**A shopper paid on the website. Where is the sale?** Like any online order: on Online orders, and the sale is recorded when the payment comes in.

**Can the website change a price?** No. Prices are changed in Sol, on the piece.

**The website stopped working.** Check that its token was not revoked and that the store's public catalog and online checkout are on.
```

Before committing, check each bold phrase against `en.ts` (`npx vitest run src/lib/assistant` reports any that are not): **Settings**, **Online store**, **Manage websites**, **Add a website**, **Name**, **Web addresses**, **Order page address**, **Product page address (optional)**, **Save website**, **API tokens**, **Make a token**, **Copy**, **Done**, **Revoke**, **Delete website**. If **Settings** is not an exact English string, use the side menu's word for it.

In `docs/user-guides/settings-store-setup.md`, find where the Online store card is described (grep "Online store"): add one sentence — "The owner also connects the store's own website there: **Manage websites** (see the Websites guide)." Grep `docs/user-guides/` for "website" and fix anything this made untrue.

- [ ] **Step 2: `npm run kb`**, then `npx vitest run src/lib/assistant src/lib/help`. Expected: green.

- [ ] **Step 3: What's new** — first in `WHATS_NEW` (`src/lib/help/whats-new.ts`), id `YYYY-MM-DD-store-websites` (the day it goes live), for the people at the counter (no table names, no patch numbers):

EN title: `Your own website, connected to Sol`
EN body: `The owner can now connect the store's own website to Sol, in Settings > Online store > Manage websites. The website shows your online catalog live and sends its checkout to Sol: the pieces, prices, tax and payments stay in Sol, and a piece is held the moment the shopper starts paying, so it is never sold twice. Orders from the website show on Online orders with a "Website" tag and are handled like any online order.`

ES title: `Su propio sitio web, conectado a Sol`
ES body: `El dueño ahora puede conectar el sitio web propio de la tienda a Sol, en Configuración > Tienda en línea > Administrar sitios web. El sitio muestra su catálogo en línea al momento y manda el pago a Sol: las piezas, los precios, el impuesto y los pagos se quedan en Sol, y una pieza queda apartada en cuanto el cliente empieza a pagar, así que nunca se vende dos veces. Los pedidos del sitio aparecen en Pedidos en línea con la etiqueta "Sitio web" y se atienden como cualquier pedido en línea.` (Check "Configuración" and "Pedidos en línea" against `es.ts` and use the app's words.)

- [ ] **Step 4: CLAUDE.md rule 69** — append after rule 68, in that file's style (terse; names the file and the function; says what must never be done):

```markdown
69. **A shop's own website reads Sol and checks out through Sol — the
    Storefront API** (patches/0252; Eddy, 2026-12-15; contract with the
    Tocoloro website session, plan
    `docs/superpowers/plans/2026-12-16-storefront-api-v1.md`).
    `/api/storefront/v1` (`shop`, `items`, `items/{sku}`, `quote`,
    `checkout`, `orders/{token}`, `orders/{token}/cancel`), server to server,
    `Authorization: Bearer sf_live_…`, CORS OFF (never send an
    `Access-Control-*` header), money as four-decimal strings (`dec4`).
    - Every route is `storefrontRoute(bucket, handler)`
      (`src/lib/storefront/route.ts`): `storefront_authenticate()` checks the
      token (live, site live, shop active) AND counts the request
      (`STOREFRONT_LIMITS`: read 600 / write 30 a minute; 429 + Retry-After).
      A throw is 500 `generic` with `X-Request-Id`, never a database or
      Stripe message.
    - **Reads come ONLY from the public views** (`reads-server.ts`;
      `storefront-reads.test.ts` fails otherwise) and
      `storefront_items_page()` (keyset on changed_at, which counts photo /
      stone changes; `q` = `catalogSearchLiteral`, the store's search; serial
      number searched, never returned). Text from the website never goes into
      `.or()` / `.ilike()` / `.in()` (rule 53).
    - **ONE pricing, ONE reserve, ONE booking** (rule 42): `/quote` =
      `storefront_quote()` → `online_order_quote()` (consignment floor applied
      like the reserve); `/checkout` = `startCheckout` / `startZelleOrder`
      with `site` → `storefront_reserve()` → `online_order_reserve()` /
      `_zelle` unchanged; the sale = the Stripe webhook →
      `online_order_settle()`. Never a second path.
    - `online_orders.source = 'site'` + `storefront_site_id` are written ONLY
      by `storefront_reserve()` (guard `online_orders_site_guard`, flag
      `app.storefront_reserve`), never changed. Everything else treats
      `'site'` like `'store'` (it branches on `'live'`); keep it that way.
    - `POST /checkout` is idempotent per `Idempotency-Key`
      (`storefront_idem_claim / _finish / _release`): same body = the kept
      answer, other body = 409 `idempotency_conflict`, running = 409
      `idempotency_in_progress`; a 5xx releases the key.
    - `return_url` = `checkReturnUrl()` (`src/lib/storefront/sites.ts`):
      https, a registered host, `{token}` once. Stripe returns there
      (`returnUrls`: paid=1 / cancelled=1).
    - Order messages link to the site's order page while the site is live
      (`orderLinkFor`, `siteOrderTemplate`); the feed's product links and the
      item / home canonical go to the oldest live site with a product
      template (`siteLinks`) — images stay on Sol. `/s/<slug>` stays up.
    - `storefront_sites`, `storefront_tokens` (SHA-256 only, revoked once,
      never edited / deleted), `storefront_idempotency`,
      `storefront_rate_windows`: RLS on, NO policy, service role after the
      token check or `requireOwner`. Settings → Online store → **Websites**
      (`/settings/store/websites`) is OWNER only (a token is a login, rule
      56); audited (`storefront_*`), never the token. The CHECK helpers
      `storefront_hosts_ok` / `storefront_template_ok` mirror
      `cleanSiteInput` / `checkTemplate` — change both. Token tables are in
      `EXCLUDED_TABLES` (rule 57); nothing is copied by `tenant_copy_setup`.
    - Order statuses on the API: `apiOrderStatus()` (`shape.ts`) — a new
      online order status gets a mapping there.
    - `GET /s/<slug>/img/<photo>?w=400|800|1600` resizes with sharp
      (`parsePhotoWidth`).
```

- [ ] **Step 5: Browser checks (read-only)** in `scripts/smoke-browser.mjs`: add `['Storefront websites', '/settings/store/websites'],` to `ROUTES` after `['T3 store settings', '/settings/store'],`, and to the list of interaction checks (the array holding `['customer sales crm page', …]`) add:

```js
  // Storefront API (patches/0252): the Websites page opens read-only, and the
  // API answers 401 JSON without a token — never a redirect, never CORS.
  ['storefront websites', '/settings/store/websites', async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.getByRole('heading', { name: T('Websites') }).waitFor({ timeout: 15000 })
    if (!(await page.getByRole('button', { name: T('Add a website') }).count())) fail('no Add a website button')
    const r = await fetch(`${BASE}/api/storefront/v1/shop`, { redirect: 'manual' })
    if (r.status !== 401) fail(`storefront API without a token answered ${r.status}`)
    if ((await r.json()).error !== 'unauthorized') fail('storefront API error code')
    if (r.headers.get('access-control-allow-origin')) fail('storefront API sent a CORS header')
    if (!r.headers.get('x-request-id')) fail('storefront API sent no X-Request-Id')
    await page.screenshot({ path: resolve(OUT_DIR, 'storefront-websites.png') })
  }],
```

Then run against the live shop, reading only (dev server in the background, wait for port 3060, run, stop it BY PID — never by image name):

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run dev:raw   # background
node scripts/smoke-browser.mjs "--only=websites"
node scripts/smoke-browser.mjs "--only=/settings/store"
netstat -ano | grep ":3060 " | grep LISTENING            # the PID is the last column
taskkill //PID <pid> //T //F
```

Expected: every check `clean`. Look at `.smoke/storefront-websites.png`: the title, "No website connected yet." (unless Eddy added one), the Add a website button.

- [ ] **Step 6: Everything green, then commit**

```bash
npm run typecheck
npx vitest run
npx eslint src/lib/storefront src/app/api/storefront "src/app/(staff)/settings/store" src/lib/store scripts/smoke-browser.mjs
git add docs/user-guides/websites.md docs/user-guides/settings-store-setup.md src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md scripts/smoke-browser.mjs
git commit -m "Storefront API v1 phase A: guide, What's new, rule 69, browser checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: Independent code review, then Progress and the push.** Have phase A reviewed by a reviewer who did not write it (the commits since this plan's commit), given the contract file and this plan: tenant isolation on every route and action (every query has the token's `tenantId`; no route trusts a tenant or site id from the request); the gate (reads touch only public views; no cost / consignor / customer / serial / internal id in any answer); the token (hash only, shown once, constant-time is not needed because the lookup is by hash; revoke stops it at once; a deleted site's token fails); the guard triggers (can a token be edited / un-revoked / deleted; can an order become `'site'` any way but `storefront_reserve`; can a site of shop A reserve shop B's pieces); idempotency (same key twice in parallel, a 5xx, a replay after the order was paid); the return URL check (open redirect); rate limiting (fails closed on a database error); money only from the database, printed by `dec4`; the Stripe path unchanged for Sol's own store; messages link to the site only for site orders; no CORS header; every word in EN + ES; the guide against the code. Fix what it finds. Then `Progress.txt`: the `OPERATION IN FLIGHT` block back to `OPERATION IN FLIGHT: none`, the RESUME block, a new numbered item, PENDING IMMEDIATE = what Eddy tries (below) and the contract changes to send to Tocoloro. Commit `Progress.txt` by path and `git push origin HEAD HEAD:main`.

The report to Eddy names: the guide (`docs/user-guides/websites.md`); who (the OWNER only — no permission key, because a token is a login, rule 56); that the assistant has no lookup for websites; the contract changes (section below) to pass to Tocoloro; what was NOT pressed (no checkout against the live database); and that `eddysjewelers.com` is still set (unverified) as Sol's custom domain for Eddy's Jewelers — remove it on the Online store page before the website goes live on that address.

---

# PHASE B — the pings (webhooks)

Start only after phase A is pushed and Tocoloro's site reads through it. Re-read CLAUDE.md rule 69 (written in A13) first.

### Task B1: The migration — outbox, triggers, claim / done

**Files:**
- Create: `patches/0253-storefront-pings.sql`
- Regenerate: `src/types/database.ts`

- [ ] **Step 1: `OPERATION IN FLIGHT` block in `Progress.txt`** as in A1 (What = "Building Storefront API v1 phase B …; task B1 applies patches/0253 (triggers on inventory_items, inventory_item_photos, inventory_item_stones, tenants, settings, online_orders) to the LIVE database after its dry run"). Do not commit it now.

- [ ] **Step 2: Write `patches/0253-storefront-pings.sql`**

```sql
-- 0253 — Storefront API v1, phase B: the pings to the website (Eddy,
-- 2026-12-15; plan docs/superpowers/plans/2026-12-16-storefront-api-v1.md).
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
--    inventory_item_stones, tenants, settings, online_orders. Each exits at
--    once when the shop has no live site with a webhook, and turns ANY error
--    into a WARNING — a ping never blocks a sale, a pawn or an edit.
--    "On the website" = storefront_item_listed() + storefront_tenant_listed():
--    the predicate of public_catalog_items (the dry run proves they agree).
-- 4. storefront_events_claim() / storefront_event_done(): the delivery
--    cron's only writers (service_role).
--
-- Rollback: DROP TRIGGER trg_storefront_inventory_events ON inventory_items,
-- trg_storefront_photo_events ON inventory_item_photos,
-- trg_storefront_stone_events ON inventory_item_stones,
-- trg_storefront_tenant_events ON tenants, trg_storefront_settings_events ON
-- settings, trg_storefront_order_events ON online_orders; DROP FUNCTION the
-- storefront_* functions of this file; DROP TABLE storefront_events; ALTER
-- TABLE storefront_sites DROP COLUMN webhook_url, DROP COLUMN
-- webhook_secret_set_at.
-- ============================================================================

-- 1. The webhook ------------------------------------------------------------------
-- Also checkWebhookUrl() in src/lib/storefront/signing.ts (stricter: no port).
ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS webhook_url TEXT
    CHECK (webhook_url IS NULL OR (length(webhook_url) <= 500
           AND webhook_url ~ '^https://[a-z0-9.-]+(:[0-9]{2,5})?(/[^[:space:]#]*)?$')),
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
  v_tenant := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
  IF NOT storefront_has_pings(v_tenant) THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF NOT storefront_tenant_listed(v_tenant) THEN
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
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id; v_item := OLD.item_id;
  ELSE
    v_tenant := NEW.tenant_id; v_item := NEW.item_id;
  END IF;
  IF NOT storefront_has_pings(v_tenant) THEN
    RETURN NULL;
  END IF;
  BEGIN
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

-- What GET /shop shows changed (the tenants half).
CREATE OR REPLACE FUNCTION public.storefront_tenant_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT storefront_has_pings(NEW.id) THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF (NEW.name, NEW.dba, NEW.public_slug, NEW.public_about, NEW.public_hours, NEW.address, NEW.city, NEW.state,
        NEW.zip, NEW.phone, NEW.email, NEW.logo_url, NEW.has_pawn, NEW.has_repair, NEW.has_retail,
        NEW.public_landing_enabled, NEW.public_catalog_enabled, NEW.is_active)
       IS DISTINCT FROM
       (OLD.name, OLD.dba, OLD.public_slug, OLD.public_about, OLD.public_hours, OLD.address, OLD.city, OLD.state,
        OLD.zip, OLD.phone, OLD.email, OLD.logo_url, OLD.has_pawn, OLD.has_repair, OLD.has_retail,
        OLD.public_landing_enabled, OLD.public_catalog_enabled, OLD.is_active) THEN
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

-- What GET /shop shows changed (the settings half).
CREATE OR REPLACE FUNCTION public.storefront_settings_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT storefront_has_pings(NEW.tenant_id) THEN
    RETURN NULL;
  END IF;
  BEGIN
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

-- A site's order moved (to ITS site only).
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
-- Up to p_limit due pings, leased 2 minutes, key renamed so new changes queue
-- a fresh ping. Delivered / given-up rows older than 7 days are deleted here.
CREATE OR REPLACE FUNCTION public.storefront_events_claim(p_limit INTEGER)
RETURNS SETOF public.storefront_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM storefront_events WHERE COALESCE(delivered_at, failed_at) < now() - interval '7 days';
  RETURN QUERY
  WITH due AS (
    SELECT e.id FROM storefront_events e
     WHERE e.delivered_at IS NULL AND e.failed_at IS NULL AND e.next_attempt_at <= now()
       AND (e.leased_until IS NULL OR e.leased_until < now())
     ORDER BY e.next_attempt_at, e.created_at
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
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
  p_id UUID, p_ok BOOLEAN, p_status INTEGER, p_error TEXT, p_retry_seconds INTEGER, p_give_up BOOLEAN DEFAULT FALSE)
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
         failed_at = CASE WHEN NOT p_ok AND (p_give_up OR created_at < now() - interval '24 hours') THEN now() END,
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
REVOKE ALL ON FUNCTION public.storefront_events_claim(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_events_claim(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_event_done(UUID, BOOLEAN, INTEGER, TEXT, INTEGER, BOOLEAN) TO service_role;

NOTIFY pgrst, 'reload schema';
```

(The trigger functions are `SECURITY DEFINER` owned by the migration's role, so a clerk's own sign-in that edits a piece can write the ping it causes without any grant; they call the locked helpers as that owner.)

- [ ] **Step 3: Dry run** — scratch `0253-dry.sql` = the patch WITHOUT its last line, then:

```sql
DO $$
DECLARE
  v_t UUID; v_u UUID; v_piece RECORD; v_site UUID; v_site2 UUID; v_order RECORD; v_ev RECORD; v_n INTEGER;
  v_token TEXT := 'dryrun' || replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
  view_match BOOLEAN; locked BOOLEAN; changed BOOLEAN; coalesced BOOLEAN; unavailable BOOLEAN; available_again BOOLEAN;
  photo_changed BOOLEAN; shop_changed BOOLEAN; reserved_state BOOLEAN; order_updated BOOLEAN; only_webhook_sites BOOLEAN;
  claimed_ok BOOLEAN; claim_frees_slot BOOLEAN; retry_later BOOLEAN; delivered_ok BOOLEAN; give_up BOOLEAN;
BEGIN
  -- The trigger's "on the website" is exactly the view's, for every piece of every listed shop.
  SELECT NOT EXISTS (
    SELECT 1 FROM inventory_items i
     WHERE storefront_tenant_listed(i.tenant_id)
       AND storefront_item_listed(i) <> EXISTS (SELECT 1 FROM public_catalog_items p WHERE p.id = i.id)
  ) INTO view_match;

  SELECT ps.tenant_id INTO v_t FROM public_store_settings ps
   WHERE ps.checkout_enabled AND ps.pickup_enabled
     AND (SELECT count(*) FROM public_catalog_items p WHERE p.tenant_id = ps.tenant_id) >= 2
   LIMIT 1;
  SELECT ut.user_id INTO v_u FROM user_tenants ut WHERE ut.tenant_id = v_t AND ut.role = 'owner' AND ut.is_active LIMIT 1;
  SELECT p.id, p.sku INTO v_piece FROM public_catalog_items p JOIN inventory_items i ON i.id = p.id
   WHERE p.tenant_id = v_t AND i.consignment_min_price IS NULL ORDER BY p.list_price ASC LIMIT 1;
  IF v_t IS NULL OR v_u IS NULL OR v_piece.id IS NULL THEN
    RAISE EXCEPTION 'DRY RUN SETUP: no listed shop with checkout + pickup and 2 public pieces, or no owner';
  END IF;

  SELECT c.relrowsecurity
         AND NOT EXISTS (SELECT 1 FROM pg_policies pp WHERE pp.schemaname = 'public' AND pp.tablename = 'storefront_events')
         AND NOT has_table_privilege('authenticated', 'public.storefront_events', 'SELECT')
         AND NOT has_function_privilege('authenticated', 'public.storefront_events_claim(integer)', 'EXECUTE')
    INTO locked FROM pg_class c WHERE c.oid = 'public.storefront_events'::regclass;

  -- One site with a webhook, one without.
  INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, created_by, webhook_url)
  VALUES (v_t, 'Dry pings', ARRAY['dry.example.com'], 'https://dry.example.com/order/{token}', v_u, 'https://hooks.example.com/sol')
  RETURNING id INTO v_site;
  INSERT INTO storefront_sites (tenant_id, name, hosts, order_page_template, created_by)
  VALUES (v_t, 'Dry quiet', ARRAY['quiet.example.com'], 'https://quiet.example.com/order/{token}', v_u)
  RETURNING id INTO v_site2;

  UPDATE inventory_items SET list_price = list_price + 1 WHERE id = v_piece.id;
  SELECT count(*) = 1 INTO changed FROM storefront_events
   WHERE site_id = v_site AND type = 'item.changed' AND data->>'sku' = v_piece.sku AND delivered_at IS NULL;
  UPDATE inventory_items SET list_price = list_price + 1 WHERE id = v_piece.id;
  SELECT count(*) = 1 INTO coalesced FROM storefront_events
   WHERE site_id = v_site AND type = 'item.changed' AND data->>'sku' = v_piece.sku AND delivered_at IS NULL;

  UPDATE inventory_items SET is_hidden_from_catalog = true WHERE id = v_piece.id;
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'item.unavailable'
                  AND data->>'sku' = v_piece.sku AND data->>'state' = 'removed') INTO unavailable;
  UPDATE inventory_items SET is_hidden_from_catalog = false WHERE id = v_piece.id;
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'item.available'
                  AND data->>'sku' = v_piece.sku) INTO available_again;

  UPDATE storefront_events SET delivered_at = now() WHERE site_id = v_site AND delivered_at IS NULL;
  INSERT INTO inventory_item_photos (tenant_id, item_id, storage_path, position, is_primary)
  VALUES (v_t, v_piece.id, v_t::TEXT || '/dry-run/photo.jpg', 99, false);
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'item.changed'
                  AND data->>'sku' = v_piece.sku AND delivered_at IS NULL) INTO photo_changed;

  UPDATE settings SET store_tagline_en = COALESCE(store_tagline_en, '') || ' dry' WHERE tenant_id = v_t;
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'shop.changed' AND delivered_at IS NULL)
    INTO shop_changed;

  -- A site order: reserved (the piece leaves, state reserved), then cancelled (order.updated, to its site only).
  SELECT * INTO v_order FROM storefront_reserve(v_site, v_t, ARRAY[v_piece.sku], FALSE, v_token,
    'Dry Run', 'dry-run@example.com', NULL, 'en', 'pickup', NULL, NULL, NULL, NULL, NULL);
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'item.unavailable'
                  AND data->>'sku' = v_piece.sku AND data->>'state' = 'reserved' AND delivered_at IS NULL) INTO reserved_state;
  PERFORM online_order_release(v_t, v_order.o_order_id, 'cancelled');
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'order.updated'
                  AND data->>'order_token' = v_token AND data->>'status' = 'cancelled') INTO order_updated;
  SELECT NOT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site2) INTO only_webhook_sites;

  -- Delivery bookkeeping.
  SELECT count(*) INTO v_n FROM storefront_events_claim(200) c WHERE c.site_id = v_site;
  SELECT v_n >= 1 AND NOT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND delivered_at IS NULL
                                     AND (attempts <> 1 OR leased_until IS NULL OR dedupe_key NOT LIKE 'claimed:%'))
    INTO claimed_ok;
  UPDATE inventory_items SET list_price = list_price + 1 WHERE id = v_piece.id;
  SELECT EXISTS (SELECT 1 FROM storefront_events WHERE site_id = v_site AND type = 'item.changed'
                  AND dedupe_key = v_piece.sku AND attempts = 0) INTO claim_frees_slot;

  SELECT * INTO v_ev FROM storefront_events WHERE site_id = v_site AND dedupe_key LIKE 'claimed:%' AND delivered_at IS NULL LIMIT 1;
  PERFORM storefront_event_done(v_ev.id, FALSE, 500, 'dry', 60);
  SELECT next_attempt_at = now() + interval '60 seconds' AND delivered_at IS NULL AND failed_at IS NULL
         AND leased_until IS NULL AND last_status = 500
    INTO retry_later FROM storefront_events WHERE id = v_ev.id;
  PERFORM storefront_event_done(v_ev.id, TRUE, 204, NULL, 0);
  SELECT delivered_at IS NOT NULL INTO delivered_ok FROM storefront_events WHERE id = v_ev.id;
  SELECT * INTO v_ev FROM storefront_events WHERE site_id = v_site AND delivered_at IS NULL AND failed_at IS NULL LIMIT 1;
  PERFORM storefront_event_done(v_ev.id, FALSE, NULL, 'webhook_removed', 0, TRUE);
  SELECT failed_at IS NOT NULL INTO give_up FROM storefront_events WHERE id = v_ev.id;

  RAISE EXCEPTION 'DRY RUN: view_match=% locked=% changed=% coalesced=% unavailable=% available_again=% photo_changed=% shop_changed=% reserved_state=% order_updated=% only_webhook_sites=% claimed_ok=% claim_frees_slot=% retry_later=% delivered_ok=% give_up=%',
    view_match, locked, changed, coalesced, unavailable, available_again, photo_changed, shop_changed,
    reserved_state, order_updated, only_webhook_sites, claimed_ok, claim_frees_slot, retry_later, delivered_ok, give_up;
END $$;
```

Run (store quiet): `node scripts/apply-migration.mjs "C:/Users/rodri/AppData/Local/Temp/claude/s/956671820174/scratchpad/0253-dry.sql"`

Expected: HTTP 400, message exactly
`DRY RUN: view_match=t locked=t changed=t coalesced=t unavailable=t available_again=t photo_changed=t shop_changed=t reserved_state=t order_updated=t only_webhook_sites=t claimed_ok=t claim_frees_slot=t retry_later=t delivered_ok=t give_up=t`

An `f` is a defect in the patch: fix it, re-run. (`view_match=f` means `storefront_item_listed` / `storefront_tenant_listed` no longer match `public_catalog_items` — compare with `pg_get_viewdef('public.public_catalog_items')` and fix the functions.) Then a read-only SELECT: `to_regclass('public.storefront_events')` is NULL.

- [ ] **Step 4: Apply and regenerate** (quiet moment)

```bash
node scripts/apply-migration.mjs patches/0253-storefront-pings.sql
npm run db:types
```

Expected: HTTP 201; database.ts gains `storefront_events`, `storefront_sites.webhook_url` / `webhook_secret_set_at`, `storefront_events_claim`, `storefront_event_done`. Read-only check: `SELECT count(*) FROM storefront_events` = 0 (no site has a webhook yet).

- [ ] **Step 5: Type check and commit**

```bash
npm run typecheck
git add patches/0253-storefront-pings.sql src/types/database.ts
git commit -m "Storefront API v1 phase B: the ping outbox and its triggers (patches 0253)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B2: Signing, retries, the envelope, the webhook URL (pure)

**Files:**
- Create: `src/lib/storefront/signing.ts`
- Test: `src/lib/storefront/signing.test.ts`
- Modify: `src/lib/secrets/vault.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/storefront/signing.test.ts`:

```ts
import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  RETRY_SECONDS,
  checkWebhookUrl,
  eventEnvelope,
  newWebhookSecret,
  nextRetrySeconds,
  signatureHeader,
  storefrontSecretKind,
  verifySignatureHeader,
} from './signing'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: undefined }

describe('signatureHeader', () => {
  it('is t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">', () => {
    const body = '{"id":"evt_1"}'
    const expected = createHmac('sha256', 'whsec_x').update(`1700000000.${body}`).digest('hex')
    expect(signatureHeader('whsec_x', body, 1700000000)).toBe(`t=1700000000,v1=${expected}`)
  })
})

describe('verifySignatureHeader', () => {
  const body = '{"a":1}'
  const h = signatureHeader('whsec_x', body, 1700000000)
  it('accepts its own signature within 5 minutes', () => {
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 + 299)).toBe(true)
  })
  it('refuses another secret, another body, an old or future stamp, junk', () => {
    expect(verifySignatureHeader(h, 'whsec_y', body, 1700000000)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', '{"a":2}', 1700000000)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 + 301)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 - 301)).toBe(false)
    expect(verifySignatureHeader('nonsense', 'whsec_x', body, 1700000000)).toBe(false)
    expect(verifySignatureHeader('t=1700000000,v1=zz', 'whsec_x', body, 1700000000)).toBe(false)
  })
})

describe('retries', () => {
  it('back off 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h', () => {
    expect(RETRY_SECONDS).toEqual([60, 300, 900, 3600, 7200, 14400])
    expect(nextRetrySeconds(1)).toBe(60)
    expect(nextRetrySeconds(2)).toBe(300)
    expect(nextRetrySeconds(6)).toBe(14400)
    expect(nextRetrySeconds(40)).toBe(14400)
    expect(nextRetrySeconds(0)).toBe(60)
  })
})

describe('eventEnvelope', () => {
  it('is the contract ping, with an id stable across retries', () => {
    expect(
      eventEnvelope({
        id: '0f8fad5b-d9cb-469f-a165-70867728950e',
        type: 'item.unavailable',
        created_at: '2026-12-15T14:03:11.204123+00:00',
        data: { sku: 'INV-1', state: 'sold' },
      }),
    ).toEqual({
      id: 'evt_0f8fad5bd9cb469fa16570867728950e',
      type: 'item.unavailable',
      created_at: '2026-12-15T14:03:11.204Z',
      data: { sku: 'INV-1', state: 'sold' },
    })
  })
})

describe('checkWebhookUrl', () => {
  it('takes an https address of any public host', () => {
    expect(checkWebhookUrl('https://api.tocoloro.com/hooks/sol', env)).toBe('https://api.tocoloro.com/hooks/sol')
    expect(checkWebhookUrl('  https://Eddysjewelers.com/api/sol?x=1 ', env)).toBe('https://eddysjewelers.com/api/sol?x=1')
  })
  it('refuses http, localhost, an IP, a private name, a port, user info, a fragment, Sol itself', () => {
    for (const u of [
      'http://api.tocoloro.com/h',
      'https://localhost/h',
      'https://127.0.0.1/h',
      'https://[::1]/h',
      'https://printer.local/h',
      'https://db.internal/h',
      'https://api.tocoloro.com:8443/h',
      'https://a:b@api.tocoloro.com/h',
      'https://api.tocoloro.com/h#x',
      'https://app.soljewelrysuite.com/api/x',
      'not a url',
    ]) expect(checkWebhookUrl(u, env)).toBeNull()
  })
})

describe('secrets', () => {
  it('one Vault kind per site; secrets look like whsec_ + 43 characters', () => {
    expect(storefrontSecretKind('abc')).toBe('storefront_webhook_secret:abc')
    expect(newWebhookSecret()).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/)
  })
})
```

Run: `npx vitest run src/lib/storefront/signing.test.ts` — Expected: FAIL (`Cannot find module './signing'`).

- [ ] **Step 2: `src/lib/secrets/vault.ts`** — add to `SecretKind`, after `| 'leadsonline_api_password'`:

```ts
  // Storefront API pings (patches/0253): one signing secret per website
  | `storefront_webhook_secret:${string}`
```

- [ ] **Step 3: Write `src/lib/storefront/signing.ts`**

```ts
/**
 * The pings Sol sends a shop's website (contract section 6; patches/0253).
 * Pure.
 *
 * Header `X-Sol-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
 * "<t>.<raw body>" with the site's secret>`. The site rejects a stamp older
 * than 5 minutes. verifySignatureHeader is what the site does — kept here so
 * the format is tested from both ends.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isAppHost } from '@/lib/store/custom-domain'

export const SIGNATURE_HEADER = 'X-Sol-Signature'
export const SIGNATURE_TOLERANCE_S = 300

export function signatureHeader(secret: string, rawBody: string, unixSeconds: number): string {
  const mac = createHmac('sha256', secret).update(`${unixSeconds}.${rawBody}`, 'utf8').digest('hex')
  return `t=${unixSeconds},v1=${mac}`
}

export function verifySignatureHeader(
  header: string,
  secret: string,
  rawBody: string,
  nowSeconds: number,
  toleranceS = SIGNATURE_TOLERANCE_S,
): boolean {
  const parts = header.split(',').map((p) => p.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > toleranceS) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex'), 'utf8')
  return parts
    .filter(([k, v]) => k === 'v1' && typeof v === 'string')
    .some(([, v]) => {
      const got = Buffer.from(v, 'utf8')
      return got.length === expected.length && timingSafeEqual(got, expected)
    })
}

/** 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h — until 24 h after the ping was made. */
export const RETRY_SECONDS = [60, 300, 900, 3600, 7200, 14400] as const

/** `attempts` = tries made so far (the claim counts the one that just failed). */
export function nextRetrySeconds(attempts: number): number {
  const i = Math.min(Math.max(attempts, 1), RETRY_SECONDS.length) - 1
  return RETRY_SECONDS[i]
}

export type EventRow = { id: string; type: string; created_at: string; data: unknown }

/** The JSON a site receives. `id` is the outbox row's: the same on every retry (the site dedupes on it). */
export function eventEnvelope(e: EventRow) {
  return {
    id: `evt_${e.id.replace(/-/g, '')}`,
    type: e.type,
    created_at: new Date(e.created_at).toISOString(),
    data: e.data ?? {},
  }
}

/** The Vault kind of a site's signing secret (tenant_secrets is one row per tenant + kind). */
export function storefrontSecretKind(siteId: string): `storefront_webhook_secret:${string}` {
  return `storefront_webhook_secret:${siteId}`
}

export function newWebhookSecret(): string {
  return 'whsec_' + randomBytes(32).toString('base64url')
}

/**
 * A webhook address the owner typed: https, a public name (never localhost,
 * an IP, .local / .internal, or Sol itself), no port, no user info, no
 * fragment, ≤ 500 characters. The host is lowercased. Null when refused.
 * patches/0253's CHECK is looser (allows a port); this is the gate.
 */
export function checkWebhookUrl(raw: string, env: { appUrl?: string; baseDomain?: string }): string | null {
  const s = raw.trim()
  if (!s || s.length > 500 || s.includes('#')) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!host.includes('.') || host.startsWith('[') || /\.(local|internal|lan|home)$/.test(host)) return null
  if (isAppHost(host, env)) return null
  return u.toString()
}
```

- [ ] **Step 4: Run the tests** — `npx vitest run src/lib/storefront` — Expected: PASS. (`new URL('https://Eddysjewelers.com/api/sol?x=1').toString()` lowercases the host — that is the second accepted case.)

- [ ] **Step 5: Commit**

```bash
npx eslint src/lib/storefront src/lib/secrets/vault.ts
npm run typecheck
git add src/lib/storefront/signing.ts src/lib/storefront/signing.test.ts src/lib/secrets/vault.ts
git commit -m "Storefront API v1 phase B: ping signature, retry schedule, webhook address check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B3: Delivery and its cron

**Files:**
- Create: `src/lib/storefront/deliver-server.ts`, `src/app/api/cron/storefront-deliver/route.ts`
- Modify: `vercel.json`, `src/lib/health/jobs.ts`

- [ ] **Step 1: Write `src/lib/storefront/deliver-server.ts`**

```ts
import 'server-only'

/**
 * Delivers due pings (patches/0253): claims up to DELIVER_BATCH, POSTs each
 * signed to its site's webhook (10 s, no redirects), records the answer.
 * A site whose webhook was removed or that was deleted: its pings are given
 * up. A secret that cannot be read: tried again later, never dropped.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret } from '@/lib/secrets/vault'
import {
  SIGNATURE_HEADER,
  eventEnvelope,
  nextRetrySeconds,
  signatureHeader,
  storefrontSecretKind,
  type EventRow,
} from './signing'

export const DELIVER_BATCH = 50
const CONCURRENCY = 10
const TIMEOUT_MS = 10_000

type Claimed = EventRow & { site_id: string; tenant_id: string; attempts: number }
type Target = { kind: 'ok'; url: string; secret: string } | { kind: 'gone' } | { kind: 'no_secret' }

export type PostResult = { ok: boolean; status: number | null; error: string | null }

/** One signed POST. Used by the cron and by Settings' "Send a test". */
export async function postSigned(url: string, secret: string, body: string): Promise<PostResult> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SolStorefront/1',
        [SIGNATURE_HEADER]: signatureHeader(secret, body, Math.floor(Date.now() / 1000)),
      },
      body,
    })
    const ok = res.status >= 200 && res.status < 300
    return { ok, status: res.status, error: ok ? null : `http_${res.status}` }
  } catch (err) {
    return { ok: false, status: null, error: err instanceof Error ? err.name : 'fetch_failed' }
  }
}

/** Where a site's pings go: its live webhook and its secret. */
export async function webhookTarget(siteId: string): Promise<Target> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('tenant_id, webhook_url, deleted_at')
    .eq('id', siteId)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  if (!data || data.deleted_at || !data.webhook_url) return { kind: 'gone' }
  const secret = await getTenantSecret(data.tenant_id, storefrontSecretKind(siteId))
  return secret ? { kind: 'ok', url: data.webhook_url, secret } : { kind: 'no_secret' }
}

async function done(id: string, ok: boolean, status: number | null, error: string | null, retry: number, giveUp: boolean) {
  const { error: e } = await createAdminClient().rpc('storefront_event_done', {
    p_id: id,
    p_ok: ok,
    p_status: status,
    p_error: error,
    p_retry_seconds: retry,
    p_give_up: giveUp,
  } as never)
  // Unrecorded: the lease runs out and the ping is sent again (at least once).
  if (e) console.error('[storefront.deliver] could not record', id, e.message)
}

export async function deliverDueEvents(): Promise<{ claimed: number; delivered: number; retrying: number; dropped: number }> {
  const { data, error } = await createAdminClient().rpc('storefront_events_claim', { p_limit: DELIVER_BATCH })
  if (error) throw new Error(`storefront_events_claim: ${error.message}`)
  const events = (data ?? []) as unknown as Claimed[]

  const targets = new Map<string, Target>()
  for (const siteId of new Set(events.map((e) => e.site_id))) targets.set(siteId, await webhookTarget(siteId))

  let delivered = 0
  let retrying = 0
  let dropped = 0
  const queue = [...events]
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const target = targets.get(e.site_id) ?? { kind: 'gone' as const }
      if (target.kind === 'gone') {
        await done(e.id, false, null, 'webhook_removed', 0, true)
        dropped++
        continue
      }
      if (target.kind === 'no_secret') {
        await done(e.id, false, null, 'no_secret', nextRetrySeconds(e.attempts), false)
        retrying++
        continue
      }
      const r = await postSigned(target.url, target.secret, JSON.stringify(eventEnvelope(e)))
      await done(e.id, r.ok, r.status, r.error, nextRetrySeconds(e.attempts), false)
      if (r.ok) delivered++
      else retrying++
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return { claimed: events.length, delivered, retrying, dropped }
}
```

(Replace `as never` with the generated `Args` after `npm run db:types`, as in phase A.)

- [ ] **Step 2: Write `src/app/api/cron/storefront-deliver/route.ts`**

```ts
/**
 * Cron — deliver the pings to shops' websites (patches/0253), every minute.
 * Auth: Authorization: Bearer ${CRON_SECRET} (authorizeCron). Safe to run
 * twice at once: claims skip locked rows and lease what they take.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { deliverDueEvents } from '@/lib/storefront/deliver-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// 50 pings, 10 at a time, 10 s each at worst: ~50 s.
export const maxDuration = 120

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await deliverDueEvents()) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.storefront-deliver]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('storefront-deliver', handle)
```

- [ ] **Step 3: Register it (rule 66).** `vercel.json` `crons`, at the end of the list:

```json
    {
      "path": "/api/cron/storefront-deliver",
      "schedule": "* * * * *"
    }
```

`src/lib/health/jobs.ts`, at the end of `CRON_JOBS`:

```ts
  'storefront-deliver': { maxGapHours: 1 },
```

- [ ] **Step 4: Checks and commit**

```bash
npx vitest run src/lib/health src/lib/storefront
npm run typecheck
npx eslint src/lib/storefront src/app/api/cron/storefront-deliver
git add src/lib/storefront/deliver-server.ts src/app/api/cron/storefront-deliver/route.ts vercel.json src/lib/health/jobs.ts
git commit -m "Storefront API v1 phase B: deliver the pings every minute (cron storefront-deliver)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: `jobs.test.ts` green (the job is in vercel.json, CRON_JOBS and has its folder).

---

### Task B4: The webhook on Settings → Websites

**Files:**
- Modify: `src/lib/i18n/en.ts`, `es.ts`, `src/lib/audit.ts`
- Modify: `src/lib/storefront/sites-server.ts`, `src/app/(staff)/settings/store/websites/actions.ts`, `content.tsx`

- [ ] **Step 1: Words** — inside `storeSettings.websites` (both files), a `webhook` block, and two errors:

```ts
      webhook: {
        title: 'Updates to the website',
        help: "Sol tells the website's server right away when a piece sells, changes or comes back, when the store's details change, and when one of its orders moves. Paste the address the website's builder gives you.",
        url: 'Webhook address',
        save: 'Save address',
        remove: 'Stop sending updates',
        removeConfirm: 'Stop sending updates to this website? It still works, but shows changes only when it asks again.',
        secretOnce: 'Copy this signing secret now and give it to the website builder. It will not be shown again.',
        newSecret: 'New signing secret',
        newSecretConfirm: 'Make a new signing secret? The old one stops working at once: the website must get the new one.',
        test: 'Send a test',
        testAnswered: 'The website answered {status}.',
        testNoAnswer: 'The website did not answer.',
        lastDelivered: 'Last update delivered {date}',
        failed: '{count} update(s) could not be delivered in the last 24 hours.',
      },
```

```ts
      webhook: {
        title: 'Avisos al sitio web',
        help: 'Sol le avisa al servidor del sitio enseguida cuando una pieza se vende, cambia o vuelve, cuando cambian los datos de la tienda, y cuando se mueve uno de sus pedidos. Pegue la dirección que le da quien hace el sitio.',
        url: 'Dirección del webhook',
        save: 'Guardar dirección',
        remove: 'Dejar de enviar avisos',
        removeConfirm: '¿Dejar de enviar avisos a este sitio? Sigue funcionando, pero muestra los cambios solo cuando vuelve a preguntar.',
        secretOnce: 'Copie este secreto de firma ahora y déselo a quien hace el sitio. No se volverá a mostrar.',
        newSecret: 'Nuevo secreto de firma',
        newSecretConfirm: '¿Crear un nuevo secreto de firma? El viejo deja de funcionar enseguida: el sitio debe recibir el nuevo.',
        test: 'Enviar una prueba',
        testAnswered: 'El sitio respondió {status}.',
        testNoAnswer: 'El sitio no respondió.',
        lastDelivered: 'Último aviso entregado {date}',
        failed: '{count} aviso(s) no se pudieron entregar en las últimas 24 horas.',
      },
```

and in `websites.errors`: `bad_webhook_url: 'Enter an https:// address of the website builder\'s server (no port).'` / `bad_webhook_url: 'Escriba una dirección https:// del servidor de quien hace el sitio (sin puerto).'`, `no_webhook: 'This website has no webhook address yet.'` / `no_webhook: 'Este sitio todavía no tiene dirección de webhook.'`.

- [ ] **Step 2: Audit** — add to `AuditAction` after `| 'storefront_token_revoke'`:

```ts
  | 'storefront_webhook_save'
  | 'storefront_webhook_secret'
```

- [ ] **Step 3: `sites-server.ts`** — add to `SettingsSite`:

```ts
  webhookUrl: string | null
  webhookSecretSetAt: string | null
  /** Pings given up in the last 24 hours. */
  failed24h: number
  lastDeliveredAt: string | null
```

select `webhook_url, webhook_secret_set_at` with the site, and per site (a store has at most 5):

```ts
async function deliveryStats(admin: ReturnType<typeof createAdminClient>, siteId: string) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const [{ count, error: cErr }, { data: last, error: lErr }] = await Promise.all([
    admin.from('storefront_events').select('id', { count: 'exact', head: true }).eq('site_id', siteId).gte('failed_at', since),
    admin.from('storefront_events').select('delivered_at').eq('site_id', siteId).not('delivered_at', 'is', null)
      .order('delivered_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  if (cErr || lErr) throw new Error(`storefront_events: ${cErr?.message ?? lErr?.message}`)
  return { failed24h: count ?? 0, lastDeliveredAt: last?.delivered_at ?? null }
}
```

and fill the four fields in the mapping (`await Promise.all` over the sites).

- [ ] **Step 4: Actions** — append to `actions.ts` (imports: `setTenantSecret` from `@/lib/secrets/vault`; `checkWebhookUrl`, `newWebhookSecret`, `storefrontSecretKind`, `eventEnvelope` from `@/lib/storefront/signing`; `postSigned`, `webhookTarget` from `@/lib/storefront/deliver-server`; `randomUUID` from `node:crypto`; add `'bad_webhook_url' | 'no_webhook'` to `WebsiteError`):

```ts
async function liveSite(tenantId: string, siteId: string) {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('id, webhook_url, webhook_secret_set_at')
    .eq('id', siteId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  return data
}

/** Save the address. The FIRST time, a signing secret is made and returned ONCE. */
export async function saveWebhookAction(siteId: string, raw: string): Promise<{ ok: true; secret: string | null } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const url = checkWebhookUrl(raw, { appUrl: process.env.NEXT_PUBLIC_APP_URL, baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN })
  if (!url) return { ok: false, error: 'bad_webhook_url' }
  const site = await liveSite(who.tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  let secret: string | null = null
  if (!site.webhook_secret_set_at) {
    secret = newWebhookSecret()
    const saved = await setTenantSecret(who.tenantId, storefrontSecretKind(siteId), secret)
    if (!saved.ok) return { ok: false, error: 'generic' }
  }
  const { error } = await createAdminClient()
    .from('storefront_sites')
    .update({ webhook_url: url, ...(secret ? { webhook_secret_set_at: new Date().toISOString() } : {}) })
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
  if (error) return { ok: false, error: 'generic' }
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_webhook_save', tableName: 'storefront_sites', recordId: siteId, changes: { webhook_url: url, new_secret: !!secret } })
  revalidatePath(PATH)
  return { ok: true, secret }
}

/** A new signing secret, returned ONCE; the old one stops working at once. */
export async function newWebhookSecretAction(siteId: string): Promise<{ ok: true; secret: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const site = await liveSite(who.tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  if (!site.webhook_url) return { ok: false, error: 'no_webhook' }
  const secret = newWebhookSecret()
  const saved = await setTenantSecret(who.tenantId, storefrontSecretKind(siteId), secret)
  if (!saved.ok) return { ok: false, error: 'generic' }
  await createAdminClient()
    .from('storefront_sites')
    .update({ webhook_secret_set_at: new Date().toISOString() })
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_webhook_secret', tableName: 'storefront_sites', recordId: siteId, changes: { rotated: true } })
  revalidatePath(PATH)
  return { ok: true, secret }
}

/** No more pings: the address and the secret go; waiting pings are given up by the cron. */
export async function removeWebhookAction(siteId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const site = await liveSite(who.tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  const { error } = await createAdminClient()
    .from('storefront_sites')
    .update({ webhook_url: null, webhook_secret_set_at: null })
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
  if (error) return { ok: false, error: 'generic' }
  await setTenantSecret(who.tenantId, storefrontSecretKind(siteId), null)
  await logAudit({ tenantId: who.tenantId, userId: who.userId, action: 'storefront_webhook_save', tableName: 'storefront_sites', recordId: siteId, changes: { webhook_url: null } })
  revalidatePath(PATH)
  return { ok: true }
}

/** Sends a signed shop.changed now (harmless: "read the shop again") and says what the site answered. */
export async function testWebhookAction(siteId: string): Promise<{ ok: true; status: number | null } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const site = await liveSite(who.tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  const target = await webhookTarget(siteId)
  if (target.kind !== 'ok') return { ok: false, error: target.kind === 'gone' ? 'no_webhook' : 'generic' }
  const body = JSON.stringify(eventEnvelope({ id: randomUUID(), type: 'shop.changed', created_at: new Date().toISOString(), data: {} }))
  const r = await postSigned(target.url, target.secret, body)
  return { ok: true, status: r.status }
}
```

- [ ] **Step 5: The section in `content.tsx`** — inside `SiteCard`, after the tokens `<div>`, add `<WebhookSection site={site} />`, and the component:

```tsx
function WebhookSection({ site }: { site: SettingsSite }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const h = w.webhook
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [url, setUrl] = useState(site.webhookUrl ?? '')
  const [secret, setSecret] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const act = (fn: () => Promise<void>) => {
    setErr(null)
    setNote(null)
    start(fn)
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground">{h.title}</h3>
      <p className="text-xs text-muted">{h.help}</p>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{h.url}</span>
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={`${inputCls} font-mono`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={plainBtn}
          disabled={pending}
          onClick={() =>
            act(async () => {
              const r = await saveWebhookAction(site.id, url)
              if (!r.ok) return setErr(errorText(r.error))
              if (r.secret) setSecret(r.secret)
              router.refresh()
            })
          }
        >
          {h.save}
        </button>
        {site.webhookUrl ? (
          <>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() =>
                act(async () => {
                  const r = await testWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setNote(r.status == null ? h.testNoAnswer : h.testAnswered.replace('{status}', String(r.status)))
                })
              }
            >
              {h.test}
            </button>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.newSecretConfirm)) return
                act(async () => {
                  const r = await newWebhookSecretAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setSecret(r.secret)
                  router.refresh()
                })
              }}
            >
              {h.newSecret}
            </button>
            <button
              type="button"
              className={`${plainBtn} text-danger`}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.removeConfirm)) return
                act(async () => {
                  const r = await removeWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setUrl('')
                  router.refresh()
                })
              }}
            >
              {h.remove}
            </button>
          </>
        ) : null}
      </div>
      {secret ? (
        <div className="space-y-2 rounded-xl border border-warning p-3">
          <p className="text-xs font-semibold text-warning">{h.secretOnce}</p>
          <code className="block break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">{secret}</code>
          <button type="button" className={plainBtn} onClick={() => setSecret(null)}>
            {w.done}
          </button>
        </div>
      ) : null}
      {site.lastDeliveredAt ? (
        <p className="text-xs text-muted">{h.lastDelivered.replace('{date}', absoluteTimestamp(site.lastDeliveredAt, tz))}</p>
      ) : null}
      {site.failed24h > 0 ? <p className="text-xs text-warning">{h.failed.replace('{count}', String(site.failed24h))}</p> : null}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}
```

(import `saveWebhookAction`, `newWebhookSecretAction`, `removeWebhookAction`, `testWebhookAction` from `./actions`. `useErrorText` takes the widened `WebsiteError`.)

- [ ] **Step 6: Checks and commit**

```bash
npx vitest run src/lib/storefront src/lib/i18n
npm run typecheck
npx eslint src/lib/storefront "src/app/(staff)/settings/store/websites" src/lib/audit.ts
git add src/lib/i18n/en.ts src/lib/i18n/es.ts src/lib/audit.ts src/lib/storefront/sites-server.ts "src/app/(staff)/settings/store/websites/actions.ts" "src/app/(staff)/settings/store/websites/content.tsx"
git commit -m "Storefront API v1 phase B: webhook address, signing secret, test on Settings > Websites

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B5: Guide, What's new, rule 69, checks, review, push (phase B ships)

- [ ] **Step 1: The guide** — in `docs/user-guides/websites.md` add a section after "Stop a token or a website":

```markdown
## Updates to the website
Sol can tell the website's server right away when a piece sells, changes or comes back, when the store's details change, and when one of its orders moves.
1. Paste the address the website's builder gives you in **Webhook address** and press **Save address**.
2. The first time, a signing secret shows once: copy it and give it to the website builder, then press **Done**.
3. **Send a test** sends one update and shows what the website answered.

**New signing secret** replaces the secret (the old one stops working at once). **Stop sending updates** turns them off; the website keeps working and shows changes when it asks again. Updates that cannot be delivered are tried again for a day; the website's card says how many failed in the last 24 hours.
```

Add the keywords `webhook, updates, avisos, firma` to its header. `npm run kb`, then `npx vitest run src/lib/assistant src/lib/help` — green (every bold phrase above must be an `en.ts` string from Task B4: **Webhook address**, **Save address**, **Done**, **Send a test**, **New signing secret**, **Stop sending updates**).

- [ ] **Step 2: What's new** — first in `WHATS_NEW`, id `YYYY-MM-DD-store-website-updates`:

EN title `Your website updates by itself` — body: `For stores with their own website connected to Sol: when a piece sells, changes price or comes back, the website now hears about it right away instead of at its next check. The owner sets it up in Settings > Online store > Manage websites, under Updates to the website.`

ES title `Su sitio web se actualiza solo` — body: `Para las tiendas con su propio sitio web conectado a Sol: cuando una pieza se vende, cambia de precio o vuelve, el sitio ahora se entera enseguida en vez de en su próxima consulta. El dueño lo configura en Configuración > Tienda en línea > Administrar sitios web, en Avisos al sitio web.` (app's words, checked against `es.ts`).

- [ ] **Step 3: CLAUDE.md rule 69** — add bullets:

```markdown
    - **Pings** (patches/0253): `storefront_events` is filled ONLY by the
      AFTER triggers on inventory_items, inventory_item_photos,
      inventory_item_stones, tenants, settings and online_orders (through
      `storefront_enqueue`: one waiting ping per site + type + key, newer data
      wins; a claim renames the key so nothing is lost) and delivered ONLY by
      the cron `storefront-deliver` (`deliverDueEvents`,
      `storefront_events_claim` / `storefront_event_done`; signed
      `X-Sol-Signature` = `signatureHeader`, retries `nextRetrySeconds` for
      24 h, no redirects). The triggers exit at once without a live site with
      a webhook and turn ANY error into a WARNING — never block a write.
      "On the website" = `storefront_item_listed` + `storefront_tenant_listed`,
      the view's predicate — change `public_catalog_items` → change them (the
      0253 dry run's `view_match` proves it). `storefront_order_status` mirrors
      `apiOrderStatus`. The signing secret is Vault kind
      `storefront_webhook_secret:<site id>`, shown once; the webhook address
      passes `checkWebhookUrl` (https, public host, no port).
```

- [ ] **Step 4: Browser check (read-only)** — re-run `node scripts/smoke-browser.mjs "--only=websites"` against the dev server (stop it BY PID after). Expected: clean.

- [ ] **Step 5: Everything green, then commit**

```bash
npm run typecheck
npx vitest run
npx eslint src/lib/storefront src/app/api/cron/storefront-deliver "src/app/(staff)/settings/store/websites"
git add docs/user-guides/websites.md src/lib/assistant/kb.generated.ts src/lib/assistant/routes.generated.ts src/lib/help/whats-new.ts CLAUDE.md
git commit -m "Storefront API v1 phase B: guide, What's new, rule 69

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Independent review, Progress, push.** A reviewer who did not write it reads phase B's commits: the triggers (can one block or slow a sale, a bulk import, a pawn; is the predicate the view's; does a reserve / release / settle / return / hide / delete / sku rename each queue the right ping; does a ping ever leave the shop or carry more than a sku / order token / status); the outbox (dedupe, lease, the rename, 24 h give-up, 7-day cleanup); delivery (signature format against the contract, no redirect, timeout, a removed webhook, a missing secret, concurrency); the secret (shown once, rotated, cleared on remove, never logged / audited); SSRF (`checkWebhookUrl`); every word EN + ES; the guide. Fix; then `Progress.txt` (OPERATION IN FLIGHT back to none, RESUME, numbered item, PENDING = Eddy's tries B below); commit it by path; `git push origin HEAD HEAD:main`.

---

## What Eddy tries after each phase ships (the build cannot press these on the live shop)

**Phase A**
1. Settings → Online store → **Manage websites** → **Add a website**: name "Eddy's Jewelers site", web addresses `eddysjewelers.com` and `www.eddysjewelers.com`, order page `https://eddysjewelers.com/order/{token}`, product page `https://eddysjewelers.com/p/{sku}` (the addresses Tocoloro gives). **Save website**. The yellow note says eddysjewelers.com is also the store's own domain on the Online store page — remove it there before the domain points at the website.
2. **Make a token** → **Copy** → send it to the Tocoloro session (privately; never in a public place). **Done**. It shows "Ends in …", "Never used"; after Tocoloro's first call, "Last used …".
3. Tocoloro's staging site, pointed at the API: the catalog shows the 3,409 pieces (4 with photos); a piece page; the cart quote with Florida tax.
4. A real order from the staging site with a cheap piece, paying by card on the shop's own Stripe account: back on the site's order page as paid; Online orders shows it with the **Website** tag; the sale is recorded; the confirmation email links to the site's order page. Then refund it in Stripe and return it in Sol as usual.
5. Start a checkout and press Back on Stripe: the piece is back on the website at once.
6. **Revoke** the token: the site stops working (401). Make a new one for it.

**Phase B**
1. On the website's card, paste Tocoloro's webhook address → **Save address** → copy the signing secret to Tocoloro → **Done** → **Send a test**: "The website answered 200."
2. Sell a piece at the counter: it leaves the website within about a minute.
3. Change a piece's price: the website shows the new price within about a minute.

## Changes to the contract to send back (to the Tocoloro session, when phase A ships)

Everything else in `HANDOFF-storefront-api-contract-for-tocoloro.md` stands as written.

1. **Order numbers** are `WO-000123` (Sol's real format), not `W-1042`.
2. **`condition`** takes Sol's values: `new | used | restored | vintage | antique` (no `pre_owned`). Treat anything but `new` as pre-owned.
3. **Stones**: `{ type, count, shape, carat, total_carat, color, clarity }` — `shape` is Sol's cut; `total_carat` (boolean) is new: `carat` is the total for all stones of the line when true.
4. **`GET /shop`**: `hours` is an OBJECT `{ mon…sun: { open: "10:00", close: "18:00", closed: false } }` (days may be missing), not a string; `address.line1` is Sol's single address line; `logo_url` is absolute or `null`.
5. **`GET /items` `updated_at`** also moves when a photo or a stone is added or removed, so `updated_since` alone keeps a cache right. `updated_since` is inclusive (`>=`). `q` is the store's own search: the words as ONE phrase over description, brand, model, sku (and serial number, never returned), at least 2 characters. Unknown query keys are ignored; a bad value is `422 invalid` with `field`.
6. **`GET /items/{sku}`** for a sku that was public but sold more than 90 days ago answers `404` (Sol's sold list keeps 90 days).
7. **Orders**: items carry `{ sku, title, price }` — NO photo (a sold piece's photo stops resolving; keep the cart's own copy of the text, not of the image). `tracking_url` is always `null` (Sol keeps carrier + number). Status adds **`needs_refund`** (charged, but the piece was gone — the shop refunds); Sol's internal `picking` is reported as `paid`. `zelle` = `{ recipient, name, amount, memo }` (memo = the order number). `GET /orders/{token}` works even after the catalog is turned off.
8. **Quote**: a line's `tax` may be `null` (a shop with a flat rate and no tax lines splits tax only on the total); `tax_lines` = `[{ name, rate, amount }]` (`rate` a fraction, `"0.0600"`), empty when there is nothing to split. A quote and a checkout made a moment apart can differ by a cent per LINE in that split; the totals are the same.
9. **Idempotency**: key format `[A-Za-z0-9_-]{8,100}` (a UUID is fine); missing or malformed = `422 invalid`, `field: "Idempotency-Key"`. NEW `409 idempotency_in_progress` + `Retry-After: 5` while the first request with that key is still running (or died after reserving — then start over with a NEW key once the order has expired). 201 and 4xx answers are kept 24 h; a 5xx is NOT kept: retry with the same key.
10. **`return_url`**: `https`, host registered, `{token}` exactly once (path or query), no port, no user info, no `#`. Stripe success → that URL + `paid=1`; Stripe cancel → + `cancelled=1` (then call cancel).
11. **Cancel** also cancels a pending **Zelle** order (Sol's own page does the same); `200 { status: "cancelled" }` again on an already-cancelled order; `409 not_pending` for paid / expired / a live-sale hold; `500 generic` when Stripe could not be asked (nothing released — retry).
12. **Rate limits**: `POST /orders/{token}/cancel` counts in the 30/minute write bucket with quote and checkout.
13. **Errors**: shape validation is `422 invalid` with `field` (the first wrong field, dotted: `contact.email`); a body over 20 kB or not JSON = `invalid`, `field: "body"`.
14. **Photos `?w=`**: only 400, 800, 1600 (any other value returns the original); always JPEG; never enlarged.
15. **Pings (phase B)**: the webhook address may be ANY https host (Tocoloro's own server is fine), no port; Sol does not follow redirects; 10-second timeout. At most one ping waits per (type, sku / order token / shop) — newer data replaces older; `id` stays the same across retries (dedupe on it). Retries: 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h, until 24 h after the change. `item.unavailable` `state: "removed"` also covers a renamed sku (an `item.available` for the new sku follows). "Send a test" on Sol's Settings sends a signed `shop.changed`. The signature allows several `v1=` values (secret rotation is instant on Sol's side, so expect the new secret at once).

## Self-review (done while writing)

- **Contract coverage.** §1 basics: base path, server-to-server, CORS off (A6 never sets the header; A13 smoke checks), Bearer `sf_live_` + 43 (A2), one token per site, shown once, SHA-256, revocable, audited (A1, A12), hosts + order / product templates (A1, A3, A12), webhook URL + secret (B1, B4), return_url host check (A3, A8), JSON, money as 4-decimal strings (A2, A4), ISO moments (A4), `?lang` accepted (A3; texts carry `_en` / `_es`), sku as the key (A1 `storefront_items_page`, `storefront_reserve`), rate limits + 429 + Retry-After (A1, A6), X-Request-Id (A3, A6). §2 the gate: public views only (A7 + its test), firearms / hidden / pledged / held never (the views; B1's predicate proved equal), 403 catalog_off (A7, A8). §3 reads: /shop, /items (filters, limit, cursor, order), /items/{sku} (sold / reserved / 404), /orders/{token}, photos + `?w=` (A7, A9). §4 writes: /quote (A1 `storefront_quote`, A8), /checkout with Idempotency-Key (A1, A8), card + Zelle (A5), total quoted at reserve never recomputed (`online_order_reserve` / `online_order_paid` unchanged), /orders/{token}/cancel (A5, A8). §5 errors (A3). §6 pings: envelope, signature, 5-min window, retries 24 h, the five types (B1–B3). §7 decisions 1–4: messages (A5), `source = 'site'` (A1), feed (A10), `/s/<slug>` kept + canonical (A10). §8: tables, routes, outbox, Settings (owner), permission (decided: owner, no key), guide, What's new, build order (phase A then B). Not built: a "show on website" subset per site (§9 — Eddy decides; not requested).
- **Placeholders:** none. Edits to existing files that must be made in place (orders.ts A5, feed / pages A10, store settings A12 step 7, online orders A12 step 8, smoke A13) give the exact code to add and the exact lines it replaces.
- **Names used across tasks:** `TOKEN_PREFIX`, `makeStorefrontToken`, `hashStorefrontToken`, `bearerToken` (A2); `dec4`, `dec4OrNull` (A2); `encodeCursor`, `decodeCursor`, `ItemsCursor` (A2); `STOREFRONT_ERRORS`, `StorefrontErrorCode`, `errorBody`, `fromOrderError`, `sfJson`, `sfError` (A3); `STOREFRONT_LIMITS`, `IDEMPOTENCY_KEY_RE`, `itemsQuerySchema`, `ItemsQuery`, `storefrontQuoteSchema`, `StorefrontQuoteBody`, `storefrontCheckoutSchema`, `StorefrontCheckoutBody`, `firstIssueField`, `uniqueSkus`, `canonicalJson`, `requestFingerprint` (A3); `SiteForm`, `SiteInput`, `SiteError`, `checkTemplate`, `cleanSiteInput`, `checkReturnUrl`, `fillToken`, `returnUrls`, `productPageUrl`, `orderLinkFor` (A3); `ItemRow`, `PhotoRow`, `StoneRow`, `ApiItem`, `shapeItem`, `shapeUnavailable`, `apiOrderStatus`, `OrderForApi`, `shapeOrder`, `QuoteJson`, `shapeQuote`, `ShopSource`, `shapeShop`, `PHOTO_WIDTHS`, `parsePhotoWidth` (A4); `siteOrderTemplate`, `siteLinks`, `shopMeta` (A5); `CheckoutInput.token` / `.site`, `StartedOrder`, `reserveOrder`, `readStartedOrder`, `CancelOutcome` (A5); `StorefrontAuth`, `authenticateStorefront`, `StorefrontCtx`, `storefrontRoute`, `readJson` (A6); `requireCatalog`, `loadStoreFlags`, `loadShopForApi`, `loadItemsForApi`, `loadItemForApi`, `loadOrderForApi` (A7); `ApiResult`, `quoteForStorefront`, `checkoutForStorefront`, `cancelForStorefront` (A8); `SettingsSite`, `SettingsToken`, `loadSitesForSettings`, `WebsiteError`, `saveSiteAction`, `deleteSiteAction`, `createTokenAction`, `revokeTokenAction` (A12); `signatureHeader`, `verifySignatureHeader`, `RETRY_SECONDS`, `nextRetrySeconds`, `EventRow`, `eventEnvelope`, `storefrontSecretKind`, `newWebhookSecret`, `checkWebhookUrl` (B2); `postSigned`, `webhookTarget`, `deliverDueEvents` (B3); `saveWebhookAction`, `newWebhookSecretAction`, `removeWebhookAction`, `testWebhookAction` (B4). SQL: `storefront_hosts_ok`, `storefront_template_ok`, `storefront_sites_guard`, `storefront_tokens_guard`, `online_orders_site_guard`, `storefront_authenticate`, `storefront_items_page` (`o_*` columns), `storefront_quote`, `storefront_reserve`, `storefront_idem_claim` (`o_state`, `o_status`, `o_body`), `storefront_idem_finish`, `storefront_idem_release` (A1); `storefront_item_listed`, `storefront_tenant_listed`, `storefront_has_pings`, `storefront_order_status`, `storefront_enqueue`, the five trigger functions, `storefront_events_claim`, `storefront_event_done` (B1). Dictionary: `storeSettings.websites` (+ `.errors`, `.webhook`), `onlineOrders.fromWebsite`. Audit: `storefront_site_save`, `storefront_site_delete`, `storefront_token_create`, `storefront_token_revoke`, `storefront_webhook_save`, `storefront_webhook_secret`. Each is defined once and used with that spelling.

## Verified while planning (read-only, 2026-12-15)

- Live signatures of `online_order_reserve`, `online_order_reserve_zelle`, `online_order_quote`, `online_order_settle`, `online_order_paid`, `online_order_release`, `online_order_attach_session`, `set_tenant_secret`, `get_tenant_secret`, `next_tenant_counter` (bodies read for reserve, quote, release, settle, paid).
- `online_orders`: every column and CHECK (`online_orders_source_check` = `'store','live'`; `online_orders_live_handle_source`; `online_orders_contact_required`), its only trigger (`trg_online_orders_updated_at`), no rows `pending_payment` at the time. Every reader branches on `'live'` (TS and patches 0152 / 0170 / 0172 / 0198 / 0199).
- The public views' live columns and definitions (`public_tenants`, `public_store_settings`, `public_catalog_items` — has `serial_number`, `updated_at`, `online_description`, social links; `public_catalog_photos`; `public_catalog_stones` — no `tenant_id`, `cut` not `shape`, `is_total_carat`; `public_sold_items` — no `updated_at`, `sold` false = held for an order, 90 days), all `security_invoker=false`. `inventory_item_photos` / `inventory_item_stones` have `created_at` / `deleted_at`, no `updated_at`. `UNIQUE (tenant_id, sku)` on `inventory_items`.
- `tenant_secrets` is UNIQUE (tenant, kind), kind free text; `EXCLUDED_TABLES` / `keepColumn` in `src/lib/data-export/spec.ts`. No rate-limit or idempotency table exists; no `pg_net` (so pings go by cron). `sharp` 0.35.6 is installed (with Next) and already imported dynamically by `logo-server.ts`.
- The proxy matcher excludes `/api`. `withCronLog`, `authorizeCron`, `CRON_JOBS` (+ `jobs.test.ts`), `vercel.json` crons. `requireOwner` = owner + chain_admin. `logAudit` signature and the `AuditAction` union. `Constants.public.Enums.inventory_category` / `metal_type` exist. `absoluteTimestamp(date, tz)` + `useShopTimeZone()` (provided by the staff layout).
- Eddy's Jewelers: slug `eddys`, catalog ON, checkout ON, 3,409 public pieces, no Zelle recipient, `online_reservation_minutes` 30, **`custom_domain = 'eddysjewelers.com'`, NOT verified** (so Sol's pages do not use it today).

## Not verified while planning

- Neither migration was run (no writes while planning); the dry runs (A1 step 4, B1 step 3) are what prove the SQL. In particular: that `online_order_reserve()` can be called from inside `storefront_reserve()` and the order then updated in the same transaction; `RETURN QUERY WITH … UPDATE … RETURNING` in `storefront_events_claim`; the row-type argument of `storefront_item_listed(OLD)` in a trigger; `ON CONFLICT … WHERE …` against the partial unique index.
- The generated TypeScript types of the new RPCs (`TIMESTAMPTZ` / `NUMERIC` / `JSONB` arguments, `RETURNS SETOF storefront_events`) — they exist only after `npm run db:types`; the plan marks each cast to replace.
- Next 16's typing of a route handler made by a wrapper (`storefrontRoute`) for routes with and without params, and whether a dynamic `[sku]` param arrives decoded (A7 step 3 says how to check and fix).
- That `sharp` loads in the Vercel function of the `img` route (it does for `logo-server.ts` by the same dynamic import; not tested for this route) and its memory on a large original.
- That Vercel runs a one-minute cron on this project's plan (`* * * * *`); `send-email-campaigns` runs every 2 minutes today. If it refuses, use `*/2` and say so.
- That a `Link` and the Websites card render inside the Online store `<form>` without side effects (no nested form is added; only a link).
- The Spanish words against the app's own (`es.ts`): "Configuración", "Pedidos en línea", "apartado" — A11 and A13 say to check.
- Whether the browser bundle accepts `STOREFRONT_LIMITS` from `validation.ts` (it imports `node:crypto` for `requestFingerprint`); A12 step 6 gives the fallback (`limits.ts`).
- Server-side request forgery beyond the name check: `checkWebhookUrl` refuses localhost / IPs / private names, but a public name that resolves to a private address is not blocked (the owner types it; the fetch has no redirects and a 10-second timeout). Accepted for v1; say so in the review.
- The contract's not-verified items are resolved above (stones / sold-items columns re-read; `?w=` designed; limits and the 24 h window kept as the contract proposed).
