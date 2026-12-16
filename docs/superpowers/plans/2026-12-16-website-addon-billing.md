# Websites add-on and premium styles — plan (2026-12-16)

Builds on the style picker now in progress (patch 0256, `src/lib/storefront/styles.ts`,
`saveSiteStyleAction`, `GET /shop.site = { style, color }`, `shop.changed` on a change).
Spec: Eddy's decisions (a)–(d), 2026-12-15. Lane: Pawn only; Tocoloro gets a handoff.

## What exists today (read 2026-12-15)

- Sol bills shops on the PLATFORM Stripe account: `subscription_plans` (cents, Stripe
  product / price ids, `syncStripePlans()` in `src/lib/saas/sync.ts`), `tenant_subscriptions`
  (one per tenant, `stripe_subscription_id`, status enum), `billing_invoices`, webhook
  `/api/stripe/saas/webhook`, dunning emails (`src/lib/saas/dunning.ts`), plan change
  `/api/stripe/saas/change-plan` (`updateSubscriptionPrice`, `create_prorations`).
- **Every reader assumes ONE subscription item**: `updateSubscriptionPrice` swaps
  `items.data[0]`; `webhook-handlers.ts` reads the cycle and product from `items.data[0]`.
  Adding items without fixing that would swap the WRONG item on a plan change.
- Live data: **0 rows in `tenant_subscriptions`**, 0 storefront sites. No shop pays Sol
  through Stripe yet — Eddy's Jewelers included.
- Revenue on the dashboard = `revenueSummary()` (`src/lib/admin/dashboard.ts`), active only.

## Decisions

1. **Mechanism: extra subscription items on the shop's existing Sol subscription**
   (platform account, same `stripeFetch` / `STRIPE_API_VERSION`). One Stripe Product
   "Website" + one Product per priced style; monthly Prices created from the admin's
   amounts exactly like `syncStripePlans` does for plans (a changed amount = new Price,
   old one deactivated). Why: one invoice, one card, one dunning path, the webhook and
   `billing_invoices` already exist; Sol has no own invoicing to reuse.
2. **Quantities, not one item per site.** Item `website` quantity = the shop's live sites;
   item `style:<slug>` quantity = live sites on that premium style. Every change recomputes
   the wanted items from the database with ONE pure function (`wantedAddonItems`) and
   applies the difference to Stripe.
3. **Starting something costs now; stopping costs nothing back.** Adding a site or
   choosing a premium style: `proration_behavior=always_invoice` +
   `payment_behavior=error_if_incomplete` → the prorated part is charged at once; a
   declined card makes Stripe refuse the update and NOTHING changes in Sol (the site is not
   created / the style not switched). Removing (switch back to a free style, delete a
   site): `proration_behavior=none` — it stays paid to the end of the month and is gone
   from the next bill.
4. **Who may add a paid thing** (`addonEligibility`, pure, tested):
   - `active` → yes, charged. `trialing` → yes; Stripe charges nothing until the trial
     ends, then the add-ons are on the first bill (screen says so).
   - `past_due`, `unpaid`, `incomplete*`, `cancelled`, or no subscription → refused
     (`billing_required`), with a link to Billing — EXCEPT a store the superadmin marked
     **complimentary** (`tenants.website_billing_comp`, audited, reason required): allowed,
     no Stripe call. Removing is never refused.
5. **Premium = a style with a price in Sol's admin.** Tocoloro's catalog may hint
   `"premium": true`; a hinted style with NO price set is not offered to shops (never
   given away by accident). Price 0 / unset on a non-hinted style = included.
6. **Catalog comes from Tocoloro** (handoff file): `GET <URL>` JSON, fetched server-side
   only, cached in the database, refreshed by a daily cron and the admin's "Refresh now".
   A fetch that fails or does not parse changes NOTHING (the last good catalog stays;
   health check shows it). New styles appear on the next refresh, no Sol release.
7. **A style Tocoloro removes**: marked `removed_at`, kept. Sites already on it keep it
   (API still returns it, still billed at its price); it is no longer offered, and leaving
   it is one-way. Same for a removed color.
8. **The CHECK in 0256 is replaced** by a trigger: a NEW or CHANGED (style, color) must be
   a live pair in the cached catalog; an unchanged pair (even removed) is left alone. The 9
   current pairs are seeded so nothing breaks before the first fetch.
9. **Money**: admin amounts `numeric(18,4)` (rule 11), whole cents only (refuse
   12.345); Stripe gets cents via ONE converter (`amountToCents`, string math, no floats).
10. **Renewal failure** goes through the existing dunning. A subscription that ends
    (`customer.subscription.deleted`) suspends the shop's sites:
    `storefront_sites.billing_suspended_at`, API answers `site_suspended`; a new
    subscription lifts it. Comp stores are never suspended.
11. **Permissions**: prices, comp, catalog refresh = `requireSuperAdmin()`. Choosing a
    style / adding a site stays owner / chain_admin (existing). Every price change, comp
    change and Stripe item change → `logAudit` (old / new, cents, Stripe ids).

## Database (patch 0257, after 0256 lands)

- `storefront_style_catalog` — one row: `version`, `fetched_at`, `source_url`, `etag`,
  `last_error`, `last_error_at`. RLS on, NO policy.
- `storefront_styles` — `slug` PK, names / descriptions EN + ES, `preview_image_url`,
  `demo_url`, `premium_hint`, `sort`, `removed_at`. RLS on, NO policy.
- `storefront_style_colors` — (`style_slug`, `slug`) PK, names EN + ES, `swatch` text[2]
  (`#rrggbb` CHECK), `sort`, `removed_at`. RLS on, NO policy. Seeded with the 9 pairs.
- `billing_addon_prices` — `code` PK (`website` | `style:<slug>`), `amount_monthly`
  numeric(18,4) CHECK ≥ 0 and whole cents, `stripe_product_id`, `stripe_price_id`,
  `updated_by`, `updated_at`. RLS on, NO policy.
- `tenant_addon_items` — (`tenant_id`, `code`) PK, `stripe_subscription_item_id`,
  `quantity`, `synced_at`. What Sol last put on Stripe. RLS on, NO policy.
- `tenants.website_billing_comp` bool default false + `_reason` / `_by` / `_at`.
- `storefront_sites.billing_suspended_at` timestamptz.
- Drop CHECK `storefront_sites_style`; add trigger `storefront_sites_style_in_catalog`.
- Functions `storefront_style_catalog_apply(jsonb, version)` (one transaction: upsert,
  mark missing `removed_at`, un-remove re-added) — `REVOKE ALL … FROM PUBLIC, anon,
  authenticated` (rule 53).
- Dry run first (DO block ending in RAISE), then apply; `npm run db:types`.

## Tasks

1. **Catalog parser** — `src/lib/storefront/style-catalog.ts` (pure): `parseStyleCatalog`
   (shape in the handoff; slugs `^[a-z0-9-]{1,40}$`, hex swatches, https URLs only, EN
   required / ES optional, ≤ 50 styles × 12 colors, unknown fields ignored), `catalogDiff`.
   Test: `style-catalog.test.ts` — good file, each bad field, removed style, duplicate slug.
2. **Patch 0257** as above. Check: dry run raises with the expected counts; an UPDATE to an
   unknown pair is refused; an existing site on a removed style still updates its name.
3. **Fetch + cache** — `src/lib/storefront/style-catalog-server.ts`: `refreshStyleCatalog()`
   (env `TOCOLORO_STYLE_CATALOG_URL`, 10 s timeout, `If-None-Match`, 256 KB cap, parse,
   apply; failure → `last_error`, catalog unchanged). Cron
   `src/app/api/cron/style-catalog/route.ts` with `withCronLog` + `vercel.json` +
   `CRON_JOBS` (max 48 h without success) + a System health check (rule 66).
4. **styles.ts reads the database** — replace `SITE_STYLES` / `STYLE_PAIRS` with
   `loadStyleOptions(tenantId)` (live styles + colors + price per style, premium flag).
   `isStylePair` stays as the screen's pre-check over the loaded list. Keep
   `DEFAULT_SITE_STYLE`. `GET /shop.site` unchanged (`{ style, color }`).
5. **Fix the one-item assumptions** — `src/lib/stripe/saas.ts` `updateSubscriptionPrice`
   and `webhook-handlers.ts` find the PLAN item by `price.metadata.kind = 'plan'` (sync
   stamps it; fallback: the item whose product is a plan product). Test with a fixture
   subscription holding plan + website + style items.
6. **Prices → Stripe** — `src/lib/saas/addons.ts` (pure): `amountToCents`,
   `wantedAddonItems(sites, prices)`, `itemChanges(wanted, current)` (add / set qty /
   remove + which proration each gets), `addonEligibility(sub, comp)`. Tests in
   `addons.test.ts` (12.34 → 1234, 12.345 refused, trial, past_due, comp, two sites on one
   premium style, switch back = remove with `none`).
   `src/lib/saas/addons-server.ts`: `syncAddonPrices()` (products / prices like
   `syncStripePlans`), `applyAddonChanges(tenantId, nextSites)` (Stripe first with an
   idempotency key per change, then `tenant_addon_items`), `reconcileAddons()` (nightly,
   in the same cron as 3 or `saas-reconcile`: Stripe vs wanted, logs drift, fixes only
   removals).
7. **Wire the Websites actions** — `settings/store/websites/actions.ts`: `saveSiteAction`
   (create), `saveSiteStyleAction`, `deleteSiteAction` call eligibility → Stripe → DB
   write; a refusal returns `billing_required` / `card_declined` (with Billing link) and
   writes nothing. Webhook `customer.subscription.deleted` / `created` sets / clears
   `billing_suspended_at`; storefront API reads it.
8. **Websites screen** — `content.tsx`: style cards from `loadStyleOptions` (name in the
   person's language, preview image, demo link, "Included" or "+$X/month"); adding a
   site shows "+$Y/month, charged today prorated" (or "free during your trial" / "included"
   for comp) and asks to confirm; errors in EN + ES.
9. **Admin screen** — `/admin/billing/websites` (+ `AdminSidebar` line in
   `src/components/layout/AdminSidebar.tsx`): website price, a price per style (premium
   hint shown, "not offered until priced"), catalog version / last fetch / last error,
   Refresh now, comp switch per store (also on the tenant's Billing tab). Actions in
   `src/app/(admin)/admin/billing/websites/actions.ts`, all `requireSuperAdmin()` +
   `logAudit`. Saving a price runs `syncAddonPrices`; existing subscribers keep the old
   price until the admin presses "Move subscribers to the new price" (explicit, audited).
10. **Revenue** — `revenueSummary` adds add-on MRR from `tenant_addon_items` × price for
    ACTIVE subscriptions only (rule 50); shown as its own line. Test updated.
11. **Docs** — `docs/user-guides/websites.md` (price, premium styles, trial, card declined),
    new admin note in the guide index if needed, `npm run kb`, What's new entry
    (`src/lib/help/whats-new.ts`), i18n EN + ES, CLAUDE.md **rule 70** (one writer of
    add-on items: `applyAddonChanges`; catalog only through `storefront_style_catalog_apply`;
    premium = priced; removed style keeps working; no item[0] reads), Progress.txt.
12. **Checks** — `npm run typecheck`, `npm test`, `npm run lint`, build; Stripe TEST mode
    run: trial shop adds a site (no charge), active shop adds site + premium style (prorated
    invoice paid), declined test card `4000 0000 0000 0341` (nothing changes), switch back
    (removed, no credit), delete site (quantity down). Browser check on Settings → Websites.

## Not in this plan

- Yearly billing of add-ons (monthly only; a yearly plan gets monthly add-on items —
  Stripe allows mixed intervals only with flexible billing, so see question 3).
- Tocoloro changes (handoff file is the input to that session).

## Eddy's answers (2026-12-15: "go with your recommendations") — these OVERRIDE the decisions above

1. **Eddy's Jewelers is complimentary** for websites (comp with a reason, audited) — set it
   in task 2's patch or by the admin screen once built; no Stripe item for it.
2. **No proration: a new site or premium style starts on the NEXT bill**
   (`proration_behavior: 'none'` on every add-on item change). Decision 3 above changes:
   nothing is charged at once; the card is NOT tried at the moment of adding, so a declined
   card is found at the next invoice and goes through the existing dunning. A shop that is
   past due / unpaid / cancelled still cannot ADD (decision 4 stands).
3. **Yearly plans: the add-on is billed yearly at 12 × the monthly price** (a yearly Stripe
   price per add-on, created from the same admin amount × 12; the item's interval matches
   the subscription's).
4. **A removed style keeps charging** the sites still on it, until they switch (decision 7
   stands).
5. **A Sol subscription that ends suspends the shop's websites** after the same grace the
   rest of Sol uses (decision 10 stands; find that grace in the dunning code).

## Questions for Eddy (answered above)

1. Eddy's Jewelers has NO Sol subscription in Stripe (0 rows). Mark it **complimentary**
   for websites, or start its Sol subscription first?
2. Starting a site mid-month: charge the prorated part now (planned) or start charging
   on the next bill only?
3. Shops on a YEARLY plan: Stripe classic billing cannot mix monthly add-ons with a yearly
   plan on one subscription. Options: refuse yearly shops, bill add-ons yearly (×12), or a
   second monthly subscription. Recommend: yearly price = 12 × monthly on yearly plans.
4. A style Tocoloro removes: keep billing sites still on it (planned), or stop charging?
5. When a Sol subscription ends, suspend the shop's website (planned) or leave it up?
