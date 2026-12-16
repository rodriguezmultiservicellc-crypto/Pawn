# Customer portal from the shop's website — short plan

Date 2026-12-16. Builders write the code; read the current portal (`src/app/(portal)/`, how a
customer signs in and which shop it resolves) and plan gates (`src/lib/saas/gates.ts`,
`subscription_plans.features`) first.

## Decisions (Eddy, 2026-12-16)
1. The portal's private data (pawn tickets, IDs, balances, repairs, layaways) NEVER goes through the
   Storefront API to a website. The website only LINKS to Sol's portal. (Option 3 rejected.)
2. By plan:
   - **Basic**: no customer portal (as today).
   - **Pro**: "My account" LINK — the website shows a button to Sol's portal, branded with the shop's
     logo, at `app.soljewelrysuite.com/portal` (shop chosen by the link, e.g. `/portal?shop=<slug>` or
     `/portal/<slug>` — use what the portal already supports, else add it).
   - **Chain**: the portal on the SHOP'S OWN ADDRESS, e.g. `account.eddysjewelers.com` (a CNAME to
     Sol / Vercel); the data still lives only in Sol.
   - Complimentary / no-subscription shops (Eddy's Jewelers): follow how gates.ts treats them today;
     Eddy's Jewelers must get the Chain behavior (it is the operator's own shop) — state how in the
     report.
3. A feature key per option in the plan features (e.g. `portal_link`, `portal_own_domain`), shown on
   Admin > Billing plans and enforced on the server.

## Phase P1 — the link (Pro+)
- `GET /shop` (Storefront API) adds `portal: { url } | null` — null when the plan has no portal.
  Developer page + drift test. Tocoloro shows "My account" when present (note in the channel).
- The portal opens branded for that shop (logo, name; EN + ES) and signs the customer in the way it
  does today; a customer of another shop never sees this shop.

## Phase P2 — own address (Chain)
- Settings → Online store (or Customer portal): owner types `account.<their domain>`; Sol shows the
  DNS record to add (CNAME to Vercel), adds the domain to the Vercel project through the Vercel API
  (env token, server only), checks verification + HTTPS, and shows the state (waiting for DNS /
  live). Removing it removes it from Vercel.
- The proxy maps that host → that shop's portal ONLY (no staff pages, no admin, no other shop on that
  host); sign-in links in emails use that host when live.
- `GET /shop.portal.url` becomes the own address when live. For Sol-built websites Tocoloro could
  create the DNS record itself (it runs the shop's DNS) — ask Tocoloro in the channel.

## Rules
Rule 1 (no RLS policy change without Eddy), 12 (signed URLs), 17 (Pawn's own Vercel project),
53 (?next= / safe redirects), 56 (who may set the own address: owner / chain_admin), 67 (guides,
What's new, kb). Never put customer data in any website response.
