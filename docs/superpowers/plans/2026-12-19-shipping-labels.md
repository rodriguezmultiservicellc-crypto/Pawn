# Shipping labels — buy a domestic label at the counter (EasyPost)

Eddy, 2026-12-19 (in the Luna Azul session: "add this to Eddy's Jewelers on
JewelrySuite and use the same account"; here: "this is the build after
[Instagram] — replan it to fit with our format"). Source: the Luna Azul
session's handoff (read-only research of its live feature, built S565). This
plan is that feature rebuilt on Sol's rules. In code it is `shipping_labels`.

Status: L1 + L2 BUILT 2026-12-19 (patches/0339, CLAUDE.md rule 92). Eddy answered
D1 yes (RMS's EasyPost), D2 Eddy's Jewelers only, D3 never taxed, D4 no
commission, D5 $1.00 default markup changeable in Settings → Shipping labels.
D6 not ported. NOT yet run against EasyPost: needs EASYPOST_API_KEY (test key
first) on Vercel. L3 (other stores' billing) not built.

One change from this plan: a label is NOT added to an open New sale. Ring up
makes its own OPEN sale with the one untaxed line (shipping_label_ring_up), paid
on the sale page — New sale's browser tax mirror has no untaxed line, and
teaching both tax sides was not worth it for v1.

## What it does

At the counter the clerk picks a customer, types a US ship-to address and the
package (pounds + ounces, optional box size or a saved box), sees live USPS /
UPS rates, picks one; the label is BOUGHT, printed (4×6 PDF or ZPL), and its
price (the carrier cost + the store's markup) is rung up on a sale. The
package is tracked afterwards; an unused label can be voided (the carrier
refunds it over days).

## Rules copied from Luna Azul (each was a deliberate decision there)

1. **The browser never sets a price.** Buying re-reads the shipment from
   EasyPost and checks the chosen rate is one of ITS rates; the cost kept is
   EasyPost's `selected_rate` after the buy.
2. **One buy per label.** The row is CLAIMED (`rated → purchasing`, one
   conditional update) before EasyPost is called; a failure releases it. A
   shipment that already has a label (an earlier try that crashed) is
   recorded, never bought twice. Bought but not saved = said so with the
   tracking number; the next refresh reconciles.
3. **Markup is never negative; below the store's default needs a permission.**
4. **ONE function writes "what EasyPost says"** (buy, void, refresh and the
   webhook all re-read the shipment), so late or repeated webhooks cannot
   write stale state.
5. **Addresses are verified**; a failed check returns the reason to the clerk.
   EasyPost's other raw text never reaches the browser.
6. **Void = a refund REQUEST on an unused label.** It does not refund the
   customer — that is a normal return of the sale line.
7. USPS 70 lb, UPS 150 lb (2,400 oz max); each dimension ≤ 120 in. Domestic
   only (`country: US`), 4×6, no insurance / signature in v1.

## How it fits Sol

- **Switch**: `tenants.has_shipping_labels` (Admin > Tenants > Modules, off by
  default; Eddy's Jewelers only at first).
- **The EasyPost account (D1, rule 17)**: Luna Azul's EasyPost account is
  RMS's. Using it from Sol is the same kind of exception as Twilio and Resend
  and needs Eddy's word HERE before the key goes in. Sol holds its OWN copy of
  the key on Vercel (`EASYPOST_API_KEY`, server only; `EZTK…` = test, `EZAK…`
  = production) — never a tenant column, never pasted in chat. Every shipment
  Sol creates carries `reference = sol:<label id>` so the two apps' labels can
  be told apart on EasyPost's invoice.
- **Who pays (D2)**: every label is charged to that ONE account. Fine for
  Eddy's Jewelers. Before any OTHER store gets the switch, labels must be paid
  from a prepaid balance like text credit (rule 83) or from the store's own
  EasyPost key — never "free on RMS".
- **Webhooks**: EasyPost sends EVERY event of the account to EVERY webhook on
  it. Sol registers its OWN second webhook (`/api/webhooks/easypost`, its own
  secret in `platform_settings`), deleting only a webhook whose URL is Sol's
  own — never another (Luna Azul's tracking would stop). The handler answers
  200 "ignored" for a shipment it does not know (Luna Azul's labels). Signature:
  `X-Hmac-Signature: hmac-sha256-hex=<hex HMAC-SHA256(NFKD(secret), raw body)>`.
  Webhooks belong to a key mode: a test key needs its own.
- **Tables** (RLS on, NO policy; service role after the check):
  `shipping_label_settings` (per store: default markup numeric(18,4), PDF /
  ZPL, box presets, ship-from — blank = the store's own address) and
  `shipping_labels` (one row from the moment rates are fetched: customer,
  ship-to as verified, package, EasyPost shipment id, status `rated →
  purchasing → purchased → in_transit → delivered | returned | failure`,
  `refund_requested → voided`; cost and markup numeric(18,4); tracking;
  the sale line that rang it). Status / money columns written only by the
  sync function's database writer (guard trigger + flag); no delete.
- **Label files** are copied into a PRIVATE bucket
  (`shipping-labels/<tenant>/<id>.pdf|zpl`) so a reprint never depends on
  EasyPost's link; opened by a 5-minute signed URL (rule 12).
- **Ringing it up (D3)**: a label is a non-inventory sale line on New sale
  ("Shipping label", unit price = cost + markup, `sale_items.shipping_label_id`),
  so it is taxed / not taxed by the store's own setting, lands in the drawer
  like any sale (rule 24) and is returned like any line. The label is stamped
  paid when its sale completes. Recommended: "Buy and add to sale" puts the
  line on the open New sale; a label never bought-and-forgotten shows as
  "Not rung up" on the list.
- **Customer**: picked with `CustomerPicker` (alerts and ban apply as a sale's,
  rule 61); ship-to prefilled from the customer's address; no ID needed.
- **Permissions (rule 56)**: `pos.shipping_labels` (buy, print, track, send to
  the sale; manager + clerk), `pos.shipping_labels_void` (void; manager),
  `pos.shipping_labels_markup` (a markup below the store's default, and the
  settings; manager).
- **Menu**: POS group → "Shipping labels" (`/pos/labels`, `/pos/labels/new`),
  in `MENU_LINKS` + the Sidebar; Settings → Shipping labels card.
- **Commissions** (rule 88): the label line is a non-inventory line — it earns
  the "other" category rate unless excluded (D4; recommended: excluded, it is
  a pass-through).
- **System health**: `easypost` check (key set, webhook registered).
- **Assistant** (rule 67): guide `docs/user-guides/shipping-labels.md`, What's
  new. No lookup (no policy).

## Phases

- **L1 — Buy and print.** Patch (switch, tables, guard, writer), the EasyPost
  client (plain `fetch`, HTTP Basic, no SDK; errors mapped to codes), pure
  rules + tests (status from tracker, can-void, lb + oz → oz, box presets,
  cents), New label screen (address check → rates → buy → print), the list
  (reprint, status), settings, admin switch, permissions. On a TEST key first.
- **L2 — Ring it up, track, void.** The sale line + paid stamp, the webhook +
  refresh, void with the refund status, "Not rung up" on the list and the
  Daily register.
- **L3 — Other stores.** Prepaid label credit or the store's own key (D2).

## Not verified (carried from the handoff)

- No real label has been bought on the production key from either app.
- EasyPost's cap on webhooks per account was not looked up.
- Nothing here was tested against Sol's POS yet.

## Decisions for Eddy

- **D1 — Use RMS's EasyPost account from Sol** (a standing exception to rule
  17, like Twilio / Resend)? You asked for it in the Luna Azul session; say it
  here and it is recorded in CLAUDE.md. You then put the key on Sol's Vercel
  yourself (a TEST key first).
- **D2 — Other stores**: Eddy's Jewelers only for now (recommended), with
  prepaid label credit before anyone else gets it?
- **D3 — Tax on the label line**: taxed like the store's other sale lines, or
  never taxed (like online-order shipping, rule 20)? Recommended: never taxed.
- **D4 — Commission on labels**: none (recommended)?
- **D5 — Default markup** for Eddy's Jewelers (Luna Azul's is set per shop).
- **D6 — Luna Azul's TikTok drop-off half**: not ported unless you ask.
