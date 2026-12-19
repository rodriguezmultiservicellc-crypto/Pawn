# PAWN — PROJECT CONTEXT
# Version: 0.1 (skeleton) | Date: 2026-04-26
# Owner: Eddy Rodriguez | Rodriguez Multi Service LLC (operator)

> **Also read [AGENTS.md](AGENTS.md)** — Next.js 16 has breaking changes from
> earlier versions. Before writing any Next-touching code, check
> `node_modules/next/dist/docs/` for the current API. The proxy.ts /
> middleware.ts rename and `<form action={fn}>` encType behavior are two
> we already know about; there will be more.

---

## WHAT WE ARE BUILDING

A **multi-tenant SaaS for pawn / jewelry shops** with three product surfaces:

1. **Pawn loans** — collateral intake, redemption, extension, forfeiture.
   Feature-gated per tenant (`tenants.has_pawn`) so jewelry-only shops opt out.
2. **Repair / stone setting** — service tickets covering repair, stone setting,
   sizing, restringing, plating, engraving, custom work. ALL one module,
   differentiated by `service_type` enum. No separate stone-setting surface.
3. **Retail / POS** — sale, return, layaway, register close. Card-present via
   Stripe Terminal AND online via Stripe Payment Links.

This is NOT a single-shop app. Every shop is a tenant. Multi-store chains
(HQ + branches) are supported from day 1 — see Multi-Store Model below.

Sister apps: **Luna Azul** (port 3000, c:\...\LunaAzul Web Sass\) and
**Abacus** (port 3030, c:\...\Abacus\). Pawn lives at port **3060**.
Never kill node processes by image name — always by PID.

---

## OWNER CONTEXT

- **Operator**: Eddy Rodriguez (RMS).
- **First tenant**: TBD (RMS will be tenant #1 only if we run a pawn shop;
  otherwise tenant #1 is the first paying customer).
- **Roles within RMS**: same humans as Luna Azul / Abacus — Eddy (superadmin
  globally; owner where assigned), Jeniffer, Sara as needed.
- We address each other directly. Concise. No fluff.
- "We" are doing the work — both of us. Eddy isn't the only operator.

---

## CRITICAL RULES — READ BEFORE EVERY SESSION

1. **NEVER touch Supabase RLS policies without explicit confirmation.**
   Tenant + client isolation flows through RLS. A mistake leaks one shop's
   loan book / customer IDs to another. Show the policy first.

2. **NEVER hard-delete financial records.** Pawn tickets, repair tickets,
   sales, and inventory rows soft-delete via `deleted_at`. Once posted
   (`is_posted = TRUE`) a DB trigger rejects core-field UPDATE/DELETE —
   void with a reversing entry, never edit in place.

3. **NEVER deploy to production** without explicit "deploy" — local or
   staging branch only.

4. **NEVER commit service-role keys.** `.env.local` is gitignored. Audit
   every commit. Service role key NEVER lives in a `NEXT_PUBLIC_*` var.

5. **All Claude API calls go server-side.** Routes live in `app/api/ai/`.
   Never call Anthropic from a client component.

6. **Bilingual rule (EN + ES).** Every customer-facing email, SMS, and
   printable ticket renders in both languages. UI uses i18n. Hardcoded
   strings = bug.
   **Exception — the pawn ticket (Eddy, 2026-11-24).** The legal pawn
   ticket (customer copy, reverse, store copy) is ENGLISH ONLY: Fla. Stat.
   § 539.001(8)(a) requires the form "in English". A Spanish courtesy
   translation prints after it — automatically when `customers.language =
   'es'` — stamped across "SIN VALIDEZ LEGAL / NOT LEGALLY VALID"
   (`copy="courtesy"` in `src/lib/pdf/PawnTransactionForm.tsx`). Never
   put Spanish back on the legal copies.

7. **Staff approval gate.** AI-generated documents stay `is_client_visible
   = false` until staff approves. Never auto-publish.

8. **Tenant scoping is non-negotiable.** Every query against a tenant-
   scoped table resolves a tenant context via `getCtx()` or an explicit
   `tenantId` parameter. RLS provides defense in depth — app code STILL
   filters by `tenant_id`.

9. **Role location rules.**
   - `profiles.role` is `TEXT`, ONLY `'superadmin'` or NULL. Global only.
   - `user_tenants.role` is the per-tenant role enum. Per-tenant only.
   - Never check `profiles.role === 'owner'` — always false.
   - Use `getCtx().tenantRole` for per-tenant checks, `getCtx().globalRole`
     for the superadmin check.

10. **Every server action gates with `requireSuperAdmin()` or
    `requireRoleInTenant()`.** Both live in `lib/supabase/guards.ts`.
    Service-role clients bypass RLS — guard FIRST, admin-client SECOND.

11. **Money is `numeric(18,4)`.** Loan principal, interest, sale totals,
    refunds, deposits — all of it. Never float, never integer cents.
    Tax rates `numeric(6,4)`. Metal weights are `numeric(10,4)` grams.

12. **All file downloads via signed URLs (1h expiry).** Storage buckets
    are NEVER public. Customer ID scans, item photos, signatures, repair
    pickup signatures — all gated.

13. **Customer ID retention is regulated.** ID scans persist as long as
    the loan is active + jurisdiction-mandated retention period after
    redemption / forfeiture (FL = 3 years post-transaction, Fla. Stat.
    § 539.001(12)(c) — verified 2026-09-18). The DELETE button on a
    customer record is gated on no active loans + no retention-window
    holds (`canDeleteCustomer`, driven by
    `jurisdictions.record_retention_years`).

14. **Pawn ticket immutability after print.** Once a pawn ticket has
    been printed and signed, the loan record's core fields (collateral
    description, principal, interest rate, due date, customer) freeze.
    Corrections require voiding the original and writing a new ticket.
    **One exception — the principal, the same day** (patches/0278; Eddy,
    2026-12-16: "managers by default, principal only"). ONLY
    `loan_principal_change()` (`changePrincipalAction`, permission
    `pawn.change_principal`, the pawn drawer open), and only while: a
    Pawn-made ticket, status active, written < 24 h ago, no event but the
    issue, its pawn_intake police record not exported and not accepted by
    LeadsOnline (`p_check_only` decides whether the ticket page offers the
    button). Keeps the ticket number; rate cap + shop minimum re-checked for
    the new amount. One transaction: loans.principal (+ `principal_at_issue`
    = the first amount, set once), the issued event's amount, the
    compliance_log intake amount (flag `app.loan_principal_change` — the two
    freezes allow only that), market data, and an append-only
    `loan_principal_changes` row (RLS on, NO policy). The drawer counts
    `principal_at_issue` on the loan's day and each change's `delta` on its
    own day (`principalChanges` in `loadDrawerCash`). The ticket page asks
    for a reprint until it is printed after the last change
    (`printTicketAction` stamps `printed_at`). Collateral, rate, customer:
    still void and rewrite.

15. **Police-report data is its own surface.** Every pawn-loan and
    buy-outright transaction emits a row in a dedicated `compliance_log`
    table the moment it happens — not derived at report time. The
    police-report exporter reads from `compliance_log`, not from `loans`
    or `transactions`. Keeps reporting deterministic across edits.

16. **Pawn module gating.** Half the surface area is gated on
    `tenants.has_pawn`. Routes, sidebar entries, server actions — all
    check the flag. Jewelry-only / repair-only shops never see pawn UI.

17. **Dedicated cloud projects — never reuse Luna Azul or Abacus.** Pawn
    has its own GitHub repo, its own Supabase project (separate org URL,
    separate anon + service_role keys, separate DB), and its own Vercel
    project. Never push Pawn code to the LunaAzul or Abacus repos. Never
    point Pawn's `.env.local` at LunaAzul / Abacus credentials, even
    "just to test."
    **History (2026-11-21):** for one live card test Eddy approved
    (double-confirmed) using RMS keys copied from Luna Azul — the RMS
    platform key as `STRIPE_SECRET_KEY` and the RMS shop key
    (acct_1Q0xJ9Hwkn4Ub4Te) in Vault, sharing Luna Azul's "Main Terminal"
    reader. The test passed (S-000007) and BOTH keys were REMOVED the same
    day (Vercel + .env.local + Vault); the reader was unlinked, not
    deleted. Rule 17 is back in full force: Pawn gets the pawn company's
    OWN Stripe credentials.
    **History (2026-12-02 → 2026-12-17): Luna Azul's Twilio (account …27fb,
    from …5797) was on Eddy's Jewelers Corp. (9ada0b10)** as a temporary,
    double-confirmed exception. CLOSED 2026-12-17: its own campaign was
    approved and Eddy pressed "Switch sending" — Eddy's Jewelers sends from
    +16562320020 in its own subaccount (…4c2d); his test text arrived. That
    Luna Azul token stays on the "change the secrets" list (rotated from
    Luna Azul's side). The deleted TEST shop (1abc8070) had it too — cleared
    from its settings + Vault 2026-12-17 (audit `twilio_creds_cleared`); no
    store in Sol holds a Luna Azul Twilio login now.
    **TEMPORARY EXCEPTION (2026-12-18, double-confirmed: "copy the
    credentials in luna azul in rms for ringcentral"): Eddy's Jewelers
    (9ada0b10) holds RMS's RingCentral login** (client id + Vault secret /
    JWT, copied read-only from Luna Azul's RMS store, identity "Eddy Rodriguez
    (ext. 101)") to TEST rule 85. Call logging is OFF — turning it on would
    log every RMS / Luna Azul call in Eddy's Jewelers; and that app lacks the
    Call Control permission telephony events need. Remove it (Settings →
    Phone system → Remove) when the store has its own RingCentral account.
    **STANDING EXCEPTION (2026-12-17, Eddy: "luna azul is really rms"):
    Twilio is RMS's company account** — Luna Azul uses it too. Sol is an ISV
    inside it: EVERY Sol store that texts gets its OWN SUBACCOUNT with its own
    A2P brand (the store's legal name + EIN), campaign, Messaging Service and
    number (carrier rule: a number is never shared across businesses). Sol
    reaches the account ONLY with its own MAIN API key (Vercel
    `TWILIO_ACCOUNT_SID` + `TWILIO_API_KEY_SID` / `TWILIO_API_KEY_SECRET`) —
    never RMS's PRIMARY auth token — and never touches a subaccount it did not
    make. ONE exception: Sol's own SECONDARY auth token
    (`TWILIO_AUTH_TOKEN_SECONDARY`, Eddy 2026-12-17) creates / finds a store's
    subaccount, because Twilio gives the new subaccount's auth token only to an
    auth-token request (an API key got none, live 2026-12-17). `callAllowed`
    lets it reach `/2010-04-01/Accounts.json` and nothing else. Never "Promote
    to primary" it in Twilio (that breaks Luna Azul).
    **Switch sending** (patches/0307; Eddy, 2026-12-17): an approved setup
    does NOT change sending by itself. "Switch sending to <number>" on the
    Texting tab (`switchTextingSendingAction`, superadmin) →
    `switchSending`: the database's check (`texting_switch_sending`
    p_check_only), then Twilio says the number is in the subaccount AND its
    Messaging Service (subaccount key), then `texting_switch_sending()` in ONE
    transaction: the subaccount's auth token becomes the store's
    `twilio_auth_token`, settings get the subaccount SID + Messaging Service +
    number, the setup keeps `sending_previous` (SIDs / numbers, never a token)
    and `sending_switched_at` — written once (guard). Refused while two-way
    texting is on (its webhook is on the old number). Audited
    `texting_switch_sending`.
    Prices (Eddy): $99 texting setup (registration + own number), $29 a month
    two-way texting (rule 77's inbox, same number); the system's own messages
    are in the plan; a store without it gets email. Plan:
    `docs/superpowers/plans/2026-12-17-sol-texting-isv.md`.
    **Set up texting** (patches/0301; Admin > Tenants > a store > Texting,
    superadmin): `texting_setups` (one per store; RLS on, NO policy; guard
    trigger: SIDs write-once, review frozen at submit, no delete) and
    `src/lib/twilio/onboarding*.ts` — one resumable step per call, every
    result saved before the next, fenced by `callAllowed` (Sol's Main key only
    on RMS's account; everything inside the store's subaccount only with that
    subaccount's OWN key, made at step 2 and kept in Vault). Requires
    `TWILIO_PRIMARY_PROFILE_SID` (RMS's approved ISV primary profile). Moving
    an existing number checks again what it serves and records it first.
    HOURLY cron `texting-review` (`advanceSetup`; Eddy 2026-12-17: "there has
    to be an easier way") carries every submitted setup on by itself — the
    business profile, brand and campaign reviews, and the steps after a passed
    review (Submit accepted the fees and the number move) — and emails Sol's
    contact (`sendOperatorEmail`) once when a store STOPS or is APPROVED.
    Twilio refused to create a secondary profile under RMS's direct-customer
    primary through the API: the store's profile can be made in its
    subaccount's console and ADOPTED (`adoptExistingProfile`, read with the
    subaccount's own key) until Twilio support makes RMS's primary an ISV.
    **STANDING EXCEPTION (2026-12-09, Eddy: "shared account is fine"):
    Resend is RMS's shared account** (it also sends for Luna Azul,
    rodriguezmultiservicellc.com, OroCut, Para Cuba). Pawn has its own domain
    there — `soljewelrysuite.com` (id aab98ac4…, verified) — and sends as
    "Sol Jewelry Suite" <no-reply@soljewelrysuite.com>: Supabase Auth SMTP
    (smtp.resend.com:465, user `resend`) and Vercel `RESEND_API_KEY` /
    `RESEND_PLATFORM_FROM_*` (platform emails only — a shop's own emails use
    its own Resend login in settings). Never send Pawn mail from another
    app's domain on that account. The first key was pasted in chat — Eddy
    rotates it; swap it in Supabase SMTP AND Vercel together.
    **Mail DNS** (Hostinger, run by the Tocoloro session — never edit it
    from here): the root has a Titan mailbox (MX titan, SPF
    `include:spf.titan.email`, generated by Hostinger — don't add amazonses
    there; Resend's SPF is on `send.`). Changing Titan settings has deleted
    `_dmarc` and `resend._domainkey` once (2026-12-09): if sign-in mail goes
    to spam, look those two up on aster.dns-parking.com first.
    **Sign-in emails link to our own domain** (Eddy, 2026-12-09: they went to
    spam). Their templates are set ONLY by `scripts/set-auth-emails.mjs`
    (EN + ES, Sol Jewelry Suite); the button opens `/auth/confirm`
    (`verifyOtp` on the server, then `confirmLanding()` in
    `src/lib/auth/confirm-landing.ts` — a path on this site only). The
    production address is `https://app.soljewelrysuite.com`
    (`scripts/set-auth-urls.mjs`; pawn-three.vercel.app stays allowed).
    The mailbox folder at
    `C:\ClaudeMemory\Sass Memory Coonection\` is shared across all three
    Claudes — that's the only shared resource. Cross-app data flows
    through documented integrations, not shared infrastructure.

18. **Statutory limits come from `jurisdictions`, never constants.**
    Rate caps, loan term, grace before forfeiture, buy hold, repair
    abandonment, record retention and ticket legal text live in the
    global `jurisdictions` table (patches/0048); tenants point at one via
    `tenants.jurisdiction_code`. Read them through
    `loadTenantRules()` (`src/lib/jurisdictions/`). DB triggers enforce
    the caps/grace/hold — app checks exist only to give translated
    errors first. Never hardcode a state value (no `0.25`, no `30`).
    Date rules use the shop's `tenants.timezone`, not UTC. Only add a
    jurisdiction row after verifying the current statute
    (`verified_on` + `verified_source`).
    **How the charge accrues is one of those limits** (patches/0100):
    `jurisdictions.charge_full_periods` periods are owed in full from
    the day each starts, then the charge runs by the day (FL = 2,
    § 539.001(11)(c)). Every payoff takes the tenant's `ChargeModel`
    (`chargeModelOf(rules)`) as a REQUIRED argument of
    `payoffBalance` / `payoffFromLoan` / `interestAccrued` — never
    default it, never build one from constants.
    **The shop may charge fewer full periods than its state allows**
    (patches/0105): `settings.loan_full_periods` (NULL = the state's
    number). The number every payoff uses is
    `EffectiveRules.chargeFullPeriods` — `shopFullPeriods()`: never above
    `jurisdictions.charge_full_periods`, and never below 1 where the state
    allows one (the ticket prints "no refund of part of the finance
    charge"). Read it through `chargeModelOf(rules)`; never read
    `jurisdiction.charge_full_periods` to figure a charge. Eddy's
    Jewelers is 1: the first month flat, then by the day.
    **A payment toward the loan lowers the LATER charges**
    (§ 539.001(11)(e): "calculated on the remaining balance of the
    original amount financed"). A charge already owed when the payment
    was taken does not change: a period charged in full is figured on
    the balance left by payments made BEFORE its first day, a day
    charged by the day on the balance left by payments made before that
    day (`interestAccruedOnBalance`). That is why `LoanMoneyEvent`
    REQUIRES `occurred_at` and the `ChargeModel` carries the shop's
    timezone: every query that feeds a payoff must select the event's
    date, and the day it counts on is the shop's. A payment that pays
    ahead AND pays the loan down figures the time paid ahead on the
    balance it leaves (`planLoanPayment`) — never collect interest in
    advance on money the customer is handing over.
    **Interest owed is paid before principal — except "Principal first"**
    (Eddy, 2026-12-02: "override as manager or owner"): an owner /
    chain_admin / manager (`PRINCIPAL_FIRST_ROLES`) may tick it on Record
    payment (also on the reader). `planLoanPayment({ principalFirst })` puts
    the money on the loan first; the interest owed STAYS owed; it never moves
    the due date and never pays off all the principal while interest is owed
    (that is the payoff). The server narrows the role check when the flag is
    set; the audit row says `principal_first`.
    The due date moves by whole periods or to a date the clerk picks
    (`newDueDate`); both are requests the server prices
    (`extensionCost` / `extensionCostToDate`) — the browser never sets a
    due date or a split.
    **Unused interest paid ahead is given back** (§ 539.001(11)(c),
    patches/0103). The payoff takes off the interest the customer PAID
    for time not passed yet (`interestPaidAhead` — never free time,
    which is a gift). The event that pays the loan off books it as
    NEGATIVE `interest_paid` against the principal it pays
    (`loan_events_split_signs` allows a negative only there), so every
    sum of `interest_paid` is interest earned — never filter it to
    `> 0` when adding up income. A loan is closed when no principal is
    left, never when the payoff is 0. No payment may exceed the payoff,
    paying ahead included.

19. **Other people's money moves through the database, not app code.**
    - **Store credit** (patches/0052-0053). `customers.store_credit_balance`
      is materialized by a trigger on the append-only `store_credit_events`
      ledger — NEVER write the balance column directly. Spending credit on
      a sale goes through `store_credit_redeem_on_sale()`, which writes the
      ledger debit, the `sale_payments` row and the `sales.paid_total` bump
      in one transaction; `'store_credit'` is deliberately excluded from
      `paymentMethodSchema` so the generic add-payment path can't record a
      tender nobody was charged for. **At the counter** (Eddy, 2026-12-14: New
      sale completes at once, so credit could not be spent there): the Charge
      popup's "Store credit to use" → `readStoreCredit` / `checkStoreCredit`
      (before the sale is written) / `applyStoreCredit` (after) in
      `pos/sales/new/sale-core.ts`, the SAME `redeemOnSale` function; the
      credit is spent first and the tender — cash, card, split or the reader —
      pays what it leaves. A reader card that then fails leaves the sale OPEN
      (credit on it), never withdrawn. Reversals are compensating rows, never
      edits. Nothing expires credit automatically — unclaimed balances are
      a liability and several states treat them as unclaimed property.
    - **Consignment** (patches/0054-0055). `consignment_payables` is written
      ONLY by triggers (accrual on sale completion, reversal on void or
      return) and by `consignment_pay_out()`. App code never inserts or
      edits a payable — staff RLS on that table is SELECT-only. A consignor's
      balance is `SUM(payable_amount) WHERE status='open'`; negative is a
      valid state (a reversal landed after they were paid). Reversals clamp
      to the unreversed remainder so a line can never be clawed back twice.
      `inventory_items.consignment_min_price` is a contract — a DB trigger
      refuses any sale line whose effective unit price falls below it,
      line discounts included.
    - Both modules gate on `settings` flags (`store_credit_enabled`,
      `consignment_enabled`), off by default. Turning a module OFF never
      hides or stops an existing obligation — balances stay visible and
      accruals keep firing.

20. **The sales tax total is owned by the database.** `tax_rates`
    (patches/0094) lists a shop's taxes by district — state, county, city,
    special district. `settings.default_tax_rate` is the SUM of the active
    rows, kept by the trigger `trg_tax_rates_sync_total`. NEVER write that
    column from app code. The POS pre-fills its Tax field from it (the
    clerk may still change it, or mark the sale tax exempt) and the online store
    charges it. Rates come from the shop, never from constants (rule 18).
    They are `numeric(6,4)`: a rate finer than 0.01% (8.875%) is refused,
    not rounded. Managers may edit (RLS: owner + manager write; the trigger
    is SECURITY DEFINER because managers cannot write `settings`).
    - **A tax line can stop at part of an item's price** (`tax_rates.item_cap`,
      patches/0095 — "only the first $X of each item", per unit). The cap
      is the shop's setting, never a state constant in code.
    - **One function computes a sale's tax:** `sales_tax_quote()`, used by
      `sale_create` / `layaway_create` (`p_tax_mode = 'shop'`) and the
      online store. Tax is rounded ONCE on the whole sale. The sale screen
      mirrors it in whole cents (`quoteSaleTax` in
      `src/lib/pos/sales-tax.ts`); its tests are pinned to numbers the
      database produced. Change one side → change the other and re-run
      the dry run (a migration + test DO block that ends in RAISE, so the
      whole transaction rolls back).
    - `p_tax_mode = 'flat'` (the default) is a rate the clerk typed: one
      rate on the whole sale, no caps.
    - **A price is changed in the line's Unit box on New sale** (Eddy,
      2026-12-14): every line that CAME with a price — an inventory piece,
      a quick sale button, an out-of-stock "add anyway" — carries it as
      `list_price` (UI only), keeps it as `unit_price`, and a LOWER typed
      price is its `line_discount` (a higher one is just the unit price; a
      $0.00 button or a hand-typed custom line just takes the price).
      The typed price is for EACH unit, the discount for the whole line:
      `priceEdit(list, typed, quantity)`, and every quantity change goes
      through `withQuantity` (`src/lib/pos/price-edit.ts`, tested). Never
      lower `unit_price` itself for a discount: receipts and the sale page
      print the line's discount. Permission `pos.sell`, like the whole-sale
      Discount box. The cart's totals show Subtotal BEFORE item discounts
      and an "Item discounts" row (`itemDiscountTotal`) — display only:
      every amount charged comes from `computeCartTotals`, whose subtotal
      is after them, as the database has it. The receipts AND the sale
      page's totals show the same two from `receiptSubtotal()`
      (receipt-thermal.ts — one helper for thermal, letter, PDF and the
      sale page, like `receiptTax`): the sale's stored subtotal plus its
      lines' discounts, so the rest of the totals never change.
    - `p_tax_mode = 'exempt'` (patches/0097) is the "Tax exempt" switch on
      New sale: no tax, and the sale keeps `tax_exempt`, `tax_exempt_reason`
      (resale | organization | government | export | other — the list is
      `TAX_EXEMPT_REASONS` AND a CHECK on `sales`; change both) and the
      optional `tax_exempt_certificate`. They are written once by
      `sale_create` (a trigger refuses any later change): a wrong exemption
      is fixed by voiding the sale and ringing it again. Typing 0 in the
      Tax field still works but records nothing — an exempt sale should use
      the switch.
    - Receipts (thermal, letter, PDF) and the sale page print the tax by tax
      line from `sales.tax_breakdown` — what the sale kept, never today's
      `tax_rates` — and "Tax exempt" with the reason and certificate. One
      helper feeds all three formats: `receiptTax()` in
      `src/lib/pos/receipt-thermal.ts`.
    - The sales tax report (`/reports/sales-tax`,
      `src/lib/reports/sales-tax.ts`) is built from the same stored
      values. A sale counts the day it was COMPLETED (an open layaway is
      not counted yet), a return the day it was issued, a void the day it
      was made and only for a sale counted in an earlier period. The rules
      are in that file's header: keep them when touching it, so a voided
      sale nets to zero however the periods are cut. It pages past the
      API's 1,000-row default; do not drop that.
    - An online order keeps what it was QUOTED (patches/0098):
      `online_orders.tax_breakdown`, `tax_exempt_reason` and
      `online_order_items.tax_amount` are written by
      `online_order_reserve` and copied onto the sale by
      `online_order_paid` — never recomputed at payment, because the
      shopper was charged the quote. Shipped out of the shop's state =
      no tax AND `tax_exempt_reason = 'export'`. A shop with no tax lines
      is a plain no-tax sale, not an exemption. Shipping is never taxed
      (its sale line carries tax 0).
    - A 'shop' sale keeps `sales.tax_breakdown` (tax per tax line) and
      `sale_items.tax_amount` (tax per line). Returns refund the line's own
      tax when present; older and flat sales fall back to a proportional
      share.

21. **A card-reader tip is not part of the sale** (patches/0096).
    `sale_payments.tip_amount` is what the customer added on the reader;
    the card was charged `amount + tip_amount`. It never enters
    `sales.paid_total` or a balance. `tip_user_id` is the employee it
    belongs to — whoever ran that card payment (`performed_by`).
    - `sale_card_payment_set_tip()` is the ONLY writer of those two
      columns; it records a tip once, so the counter's status check and
      the Stripe webhook can both call it.
    - The webhook refuses a card tender whose charged amount is not the
      tender **plus the tip Stripe reports** (`amount_details.tip.amount`).
      Never loosen that check to "amount >= tender".
    - Tips are off unless `settings.reader_tips_enabled`. Off = every
      reader charge is sent with `skip_tipping`. On = the shop's choices
      (`reader_tip_percentages`) live in a Stripe Terminal Configuration
      (`ensureReaderTipChoices`); the switch is saved only if Stripe
      accepted them.
    - **ONE reader configuration per shop** (Eddy, 2026-12-07). A Location
      has ONE `configuration_overrides`, so tips AND the reader screen
      picture are written onto the same Terminal Configuration through
      `ensureReaderConfiguration` (`src/lib/stripe/terminal.ts`); its id is
      `settings.stripe_terminal_tip_config_id` (the name is historic). Never
      create a second configuration for a new reader setting.
    - **Reader screen picture** (Stripe splash screen, Settings → Card reader,
      owner): the browser fits it, never cropped, to 720 × 1280 (WisePOS E)
      and 1080 × 1920 (S700) as JPG under 1.8 MB each
      (`src/lib/pos/reader-screen-image.ts`, tested); the server checks the
      bytes again, uploads with `stripeUploadFile` (files.stripe.com, the one
      multipart call) and sets `bbpos_wisepos_e[splashscreen]` /
      `stripe_s700[splashscreen]`; '' takes it off (tips stay). Refused in
      'platform' mode (the reader would be on RMS's own account).

22. **An imported loan is a loan like any other — and it remembers where
    it came from** (patches/0099). `loans.legacy_ref`,
    `loan_collateral_items.legacy_ref` and `loan_events.legacy_ref` hold
    the old system's record (`xpawn:ticket:18749`, `xpawn:item:…`,
    `xpawn:pay:35063[:ext|:red]`); NULL for anything written in Pawn.
    Eddy's Jewelers' xPawn book (2004 → 2026-11-17) was loaded on
    2026-11-23: 12,782 loans, 20,563 items, 83,998 events.
    - The importer is the wizard Settings > Import > xPawn > Pawn tickets
      (`/settings/import/pawn-loans` → `/api/imports/xpawn-loans`,
      patches/0161; the old script is gone). The browser reads the three
      .xls in a Web Worker and sends whole tickets; the server maps them
      with the pure, tested `mapXpawnChunk` (`src/lib/imports/xpawn-loans.ts`
      — date NUMBERS become the SHOP's wall clock there, never the
      browser's) into `xpawn_import_*` staging tables. Then
      `xpawn_import_plan` → a TEST RUN of every batch (`xpawn_import_apply`
      p_dry: written, every trigger checked, rolled back) → the real
      batches → `xpawn_import_finish` (counter, files-vs-database check,
      audit). Batches, because the API stops a statement at 8 s: each is one
      transaction and legacy_ref makes a stopped run resumable.
    - Running it again with NEWER files brings an imported ticket up to
      date (new payments, status, due date, closing time) ONLY when Sol
      Pawn never touched it; anything else is REPORTED, never rewritten
      (flags in the plan). A ticket whose old customer is not in Sol Pawn
      waits for the customer import, or is left out when the shop ticks
      it — never linked to anyone else. `loans.updated_at` keeps the
      file's closing time only under `app.xpawn_import_write`, set by
      `xpawn_import_apply` alone.
    - Old tickets keep the number printed on the customer's paper ticket
      (`15664`, no prefix). New tickets continue the count as
      `PT-015665` — the two can never collide.
    - It writes NO `compliance_log` rows (rule 15): those transactions
      were reported by the old system when they happened, and rows there
      would queue them for the next police export. Old forfeits create no
      inventory.
      **Exception — a ticket xPawn never uploaded** (Eddy, 2026-12-03:
      xPawn stopped uploading after 11/17 and missed some): Settings >
      LeadsOnline > "Report tickets the old system missed" writes that
      ticket's `pawn_intake` row AFTER the fact (`writeLateReports`,
      `src/lib/leadsonline/late-report.ts`): `occurred_at` = the loan's
      `created_at` (the day xPawn wrote it), the customer as on file NOW,
      the items as imported, clerk from the import note. Then it is sent like
      any ticket. Only imported, never voided, no intake row yet
      (`lateReportState`); owner / chain_admin; at most one intake row per
      ticket (unique index, patches/0190). Look the number up on the
      LeadsOnline website first — a ticket LeadsOnline already has would be
      reported twice. Old BUYS (xPawn ticket type 0) are NOT imported — a buy
      in Pawn is inventory + a compliance row, and there is no place for
      a 2009 buy that is neither.
    - A closed imported loan keeps its real closing time in
      `loans.updated_at` — the retention clock (rule 13) and the lifecycle
      messages read it. Never bulk-touch imported loans.
    - Loan lists are now far past 1,000 rows. Anything that adds up loans
      or loan events must page (`allRows` in `src/lib/reports/all-rows.ts`)
      or count with `head: true`; a plain select stops at 1,000 silently.

23. **One payment on a pawn ticket is voided by a reversal row, never by an
    edit** (patches/0104). `loan_events.reverses_event_id` is set on the row
    that voids a payment; it carries that payment's money negated, and a
    trigger refuses anything but an exact reversal of a Pawn-made, counter
    payment of the same loan, once. Both rows stay in the log on their own
    days (reports by date add the raw rows). For what is OWED both are
    ignored: `liveEvents()` in `src/lib/pawn/math.ts`, which is why
    `LoanMoneyEvent` requires `id` and `reverses_event_id` — anything new
    that reads loan events to figure a balance goes through it.
    - What a void undoes is decided in `src/lib/pawn/payment-void.ts`
      (`planPaymentVoid`): only the LAST standing payment; the due date goes
      back (`previous_due_date` on the move, else the move before it); a
      ticket that payment paid off is open again. Never imported payments
      (rule 22), never online ones (refund in Stripe), never after free
      time was given on top of it.
    - Owner / manager only (`voidPaymentAction`), with a reason. It moves
      no cash and refunds no card.
    - **Free time is voided the same way** (patches/0187; Eddy, 2026-12-02):
      ONE reversal row, `event_type 'extension'`, `interest_waived` NEGATED
      (allowed only on a reversal), `new_due_date` = the date before it,
      `previous_due_date` = its date; then the ticket's due date + status go
      back (`restoreAfterVoid`, shared with the payment void). Rules in
      `planFreeTimeVoid`: only the LAST thing done on the ticket, never an
      imported one, never on a closed ticket. The Void button points at
      `voidableEvent()` — the last standing payment OR free time.
      `voidFreeTimeAction`, owner / chain_admin / manager, with a reason.
    - Every event that moves the due date writes `previous_due_date`.

24. **The drawer's cash has ONE source: `loadDrawerCash`**
    (`src/lib/pos/drawer-cash.ts`, patches/0113). The register close
    (expected cash), the open-drawer card on POS and the Daily register
    report (screen, CSV, PDF) all call it — never add up drawer cash
    anywhere else.
    - **A return's money is its refund lines** (`returns.refunds`,
      patches/0211; Eddy, 2026-12-09: a layaway moved from Lightspeed — $50
      paid there, $143.50 on the reader — can only get the $143.50 back on
      Stripe). One line per way (cash / card / check / other / store_credit,
      each once, cents, > 0), adding up to `refunded_total`; a trigger
      (`returns_refunds_check`) refuses anything else. `refund_method` is only
      the first line. The drawer counts each line on its own payment type —
      never `refund_method` + `total` again. The math is
      `src/lib/pos/refund-lines.ts` (tested). On the return screen Stripe
      short = the picker splits: what Stripe can refund on the card, the rest
      the way the clerk picks ("Other" = refunded outside Sol).
    - **A return starts from its sale**: Sale page → Issue return, the layaway
      page's Return buttons, or New sale → Return (`FindReturnSaleDialog` →
      `findReturnableSalesAction`: sale #, customer, or what was sold through
      `sale_search_by_items()` (patches/0213: every word on ONE line — karat,
      metal / color, stones, SKU…; "8g" compares the weight as a number;
      the words go through `itemSearchTerms()` (src/lib/pos/item-search-words.ts,
      tested): a Spanish word also searches its English ones ("anillo|ring",
      patches/0214), "8 gramos" → 8g, "14 kilates" → 14k; a From / To date
      range (shop's days, on `completed_at`; the function takes p_from / p_to,
      patches/0215);
      service role after the permission check); empty = recent sales;
      completed / partly returned only, Lightspeed history sales included and
      tagged — rule 40). Return screen and
      New sale both dock their bar at the bottom of the window (sticky).
    - **A return's card part goes to the card at the END OF THE SHOP'S DAY**
      (patches/0212; Eddy, 2026-12-09: "in case we need to cancel the
      return"). Issuing the return checks what Stripe can still refund (less
      card parts already waiting) and writes a `return_card_refunds` row
      (scheduled, `send_after` = the shop's midnight, set by trigger); the
      hourly cron `/api/cron/return-card-refunds` (src/lib/pos/
      return-card-refunds-server.ts) claims each due row (scheduled → sending)
      and refunds it: sent, or failed with what Stripe refunded. A row left
      'sending' 30 min is marked failed ("check Stripe") — never retried
      blind. RLS on, NO policy. Never refund a return's card part in the
      request again.
    - **A return is undone ONLY by `return_undo()`** (Sale page / layaway page
      → Returns → Undo return, `undoReturnAction`, permission
      `pos.return_undo`, managers by default). The return becomes 'voided'
      (voided_at / _by, void_reason) with `repaid` = how the money came back;
      a card part still waiting is CANCELED (never reaches the card — a
      `{"method":"card","canceled":true}` line nets it out of the drawer);
      store credit is clawed back (refused if spent); everything else that
      went out is collected again by the clerk's lines (each way once,
      adding up exactly). Pieces back to 'sold', returned_qty / returned_total
      / status back. Refused: consignment reversal, loyalty clawback, a
      restocked piece no longer available. The math the dialog shows is
      `undoPlan()` (src/lib/pos/return-undo.ts, tested) — the database works
      it out again. The drawer counts `repaid` on the day of the undo; the
      sales tax report counts the return on its day and a "Return undone"
      document on the undo's day (periods already filed never change).
    - Never sum `sale_payments` + `layaway_payments`: every layaway payment
      is ALREADY in `sale_payments`. Only a layaway cancellation refund (a
      negative `layaway_payments` row) is not.
    - A new action that moves cash in or out of the drawer must leave a
      record `loadDrawerCash` reads (as `buy_payouts` and
      `repair_ticket_events.payment_method` were added for buys and
      repairs), and `loadDrawerCash` must be taught to read it, in the same
      change.
    - Assumptions (Eddy, 2026-11-24 — change the code if he says otherwise):
      a Pawn loan is handed out in CASH (imported loans never count);
      voiding a Pawn-made loan = the customer handed the principal back
      that day (cash in).
    - **Several registers, one drawer each** (patches/0189; Eddy, 2026-12-02:
      "1 register for what is pos and another for pawns like Eddy's
      Jewelers"). `registers` = a shop's drawers; each takes CASH SOURCES
      (pos, repair, consignment, pawn, buys, vendor — `SOURCE_LINES` in
      `src/lib/pos/registers.ts` maps them to the drawer lines), every
      source on exactly ONE active register. Written ONLY by
      `registers_save()` (Settings → Registers; refused while any drawer is
      open). RLS on, NO policy: read through `registers-server.ts`. One open
      session per REGISTER. A register's money = `loadDrawerTenders` (every
      payment type; `loadDrawerCash` is its cash) masked to its sources
      (`maskTenders`) over its window — the POS card, the close and the
      Daily register all go through `loadSessionMoney` / that pair, never
      their own sum. Card counts only counter card (card_entry set, took
      money), never online Checkout. Eddy's Jewelers: POS = pos + repair +
      consignment, Pawn = pawn + buys + vendor.
    - **Money waits for its drawer**: a sale / metal sale needs the register
      that takes `pos` (`counterContext`), a pawn ticket / pawn payment (all
      four payment actions) the one that takes `pawn`, a buy (FL purchase and
      /buy/new) the one that takes `buys` — `requireOpenRegister()`, error
      `register_closed:<name>`. Never look up "the open session" with
      `.maybeSingle()` on the shop: there may be several.
    - **The close** (`/pos/registers/[id]`, owner / manager / chain_admin):
      cash as a total or by denomination (the server adds it again), the
      other payment types counted, Expected / Counted / Difference per type
      (Balanced / Over / Short), closing float + cash to bank, a closure
      number given by trigger. `register_sessions.tenders` keeps expected +
      counted per type. Printed (thermal + Letter, bilingual) by
      `/api/print/register-close/[id]` from what the close stored.

25. **Every pawn payment goes through `planPayment` → `commitPayment`**
    (`src/lib/pawn/payment-commit.ts`). One ticket (Record payment),
    several tickets of one customer (Pay together,
    `recordPaymentsAction`, one `loan_events.payment_group_id`, patches/0112)
    and the card reader (rule 55) take the same path — never write a second
    way to price or book a payment. The fee field is OFF until Eddy confirms which fees § 539.001
    allows.

26. **A pawn or a buy needs a complete customer record.**
    `missingPledgorFields(customer, today)` (`src/lib/customers/pledgor-record.ts`)
    must be empty before a pawn ticket or a buy is written. An ID whose
    `id_expiry` is empty OR before the shop's today counts as missing
    (`id_expiry`; Eddy, 2026-11-25: a missing expiry blocks too). The banner's popup
    (`CompletePledgorDialog`) takes the missing fields, and the new ID for an
    expired one — the statute's pledgor
    fields print on the ticket and go to the police. The "+" new-customer
    popup (`QuickCustomerModal`) takes a REQUIRED `addressRequired`: true
    ONLY on New pawn, FALSE on New sale, Live sale, New repair and custom
    quotes — a sale, layaway, repair or quote never asks an address (Eddy,
    2026-12-14); the server checks it only when the popup sends
    `address_required`. Voiding a Pawn-made
    ticket writes a `'pawn_void'` `compliance_log` row through the DB
    trigger `trg_loans_compliance_void` (patches/0108) — app code never
    writes that row (rule 15).

27. **Collateral item fields (New pawn ticket item popup, patches/0106-0107).**
    - `gemstone_description` is COMPOSED, never typed: `createLoanAction`
      builds it from `stones` (JSONB) + `gemstone_notes` with
      `gemstoneText()` (`src/lib/pawn/stones.ts`). Every reader still reads
      `gemstone_description`.
    - Brand / model / serial live per category (`firearm_*`,
      `electronic_*`, `tool_*`, `jewelry_*`, `general_*`). Read them ONLY
      through `itemIdentity()` (`src/lib/pawn/item-identity.ts`).
    - The written item description is ALWAYS English (§ 539.001(8)(a)): the
      generator takes its words from the `en` dictionary, never from `t`;
      dropdowns save the English word.
    - Est. value follows the metal value, and the description follows the
      fields, only while the clerk has not typed their own
      (`estValueAfterChange`, `descriptionAfterChange`). Every field change
      goes through `CollateralRow`'s onChange wrapper.
    - The popup (`src/components/pawn/CollateralItemsList.tsx`) is a native
      `<dialog>` opened with `showModal()`, one per row, ALWAYS MOUNTED and
      INSIDE the ticket `<form>` — its inputs (photo file input included)
      are what the form submits. Never move it to a portal, never render it
      only while open, never put a display class (flex / block / grid) on
      the `<dialog>` itself. Its fields are in steps (Photos · Item ·
      Stones, `data-step`), Est. value / Metal value above and Description
      below: a step not shown is `hidden`, NEVER unmounted, and "Add item"
      opens the step of the first invalid field. Its onCancel ignores any target but the dialog
      (a file input's "cancel" bubbles). Enter in a field = Add item / Done,
      never submit the ticket.

28. **Item photos at intake upload from the browser, never through a
    server action** (pawn ticket collateral + buy outright, patches/0114;
    repair ticket items, patches/0119).
    - `PhotoStrip` (`src/components/uploads/PhotoStrip.tsx`) fits each
      photo (`fitPhotoForUpload`: HEIC → JPEG, shrunk) and uploads it to
      `<bucket>/<tenant_id>/intake/<uuid>.<ext>` — `inventory-photos` for
      pawn / buy, `repair-photos` for repair. The bucket is a REQUIRED
      argument of `PhotoStrip`, `confirmIntakePhotos` and `signIntakePhotos`
      (`IntakePhotoBucket`); never default it. The form carries
      only a JSON list of paths, main photo first, at most 6 per item
      (`INTAKE_PHOTO_MAX`).
    - A server takes that list ONLY through `confirmIntakePhotos()`
      (`src/lib/uploads/intake-photos-server.ts`: this tenant's intake
      folder + the file exists), BEFORE it writes anything. Never send a
      photo File inside a server action again — the body cap (4 MB,
      `next.config.ts`) fails a ticket with a few phone photos.
    - Pawn: `loan_collateral_items.photo_path` is the MAIN photo, the rest
      go in `extra_photo_paths` (at most 5). Read all of them through
      `allPhotoPaths()` (ticket page, forfeit, anything new). Buy: one
      `inventory_item_photos` row per photo, main = position 0. Repair: one
      `repair_ticket_photos` row per photo (kind `intake`) with
      `line_item_id` = the item it was taken for.
    - Drafts keep the paths in their payload; the page signs them with
      `signIntakePhotos()` when the draft is resumed.

29. **"Describe from photo" — the AI only fills what can be SEEN, and the
    clerk checks it** (`/api/ai/vision/pawn-item`, rule 7).
    - The AI never names a stone: every stone line is written as Cubic
      zirconia (count, shape, color) and the clerk changes it after
      testing (Eddy, 2026-11-25). It never fills a value, carats or
      clarity, a karat only from a legible stamp, and a weight only as read
      off a scale display in a photo with the piece on it (copied with its
      unit, turned into grams by `photoItemPatch`; Eddy, 2026-11-25).
    - Its answer reaches the popup ONLY through `photoItemPatch()` /
      `seenCategory()` (`src/lib/pawn/photo-describe.ts`): saved words are
      the shop's English choices (rule 27), slugs must be the shop's own.
    - It runs only when the clerk presses the button — never automatically
      (each press costs ~1 cent, +~½ cent per extra photo).
    - The model is one constant, `PAWN_ITEM_PHOTO_MODEL` in
      `src/lib/ai/prompts.ts` (Sonnet 5.5 or newer, Eddy). The gate is
      `pawnIntakeGate()`, shared with voice intake.

30. **In Florida a buy is written on the pawnbroker transaction form,
    marked Purchase** (Fla. Stat. § 539.001(8)(a); Eddy, 2026-11-25;
    patches/0115). Driven by `jurisdictions.purchase_on_form`, never by a
    state check in code (rule 18).
    - Those shops buy on New pawn ticket in Purchase mode
      (`createPurchaseAction`, `src/app/(staff)/pawn/new/purchase-actions.ts`);
      `/buy/new` redirects there. Each item's Amount is the price paid.
    - Every buy, whichever screen, ends in `recordBuy()` (`src/lib/buy/record.ts`):
      compliance row → store credit → `buy_payouts` → audit. Never write a
      second copy of that tail.
    - A buy's ticket number is `BT-######`, given by the compliance_log
      trigger (counter `buy_ticket`; Eddy's Jewelers continues xPawn's buy
      count from 21667 — re-check against xPawn at cutover). Never send a
      `reference_number` for a buy. The police file sends its digits.
    - The form prints from the compliance snapshot (`render-purchase-ticket.tsx`):
      Purchase checked, Amount paid instead of the lending boxes, no
      maturity / default date, no reverse, and no notice marked
      `pawn_only` in `jurisdictions.ticket_notices`.

31. **Purity follows the metal: karats for gold, parts per thousand for
    silver, platinum and palladium** (Eddy, 2026-11-25: "28 karat doesn't
    exist… silver would be .999 or .925"). One `karat` column holds both
    (loan_collateral_items NUMERIC(4,1) up to 999.9; inventory_items TEXT).
    Every rule is in `src/lib/spot-prices/purity.ts` — never write a
    karat range, a "K" suffix or a silver default anywhere else.
    - Ranges: gold / two-tone 1-24, silver / platinum / palladium 100-999.9,
      base metals (steel, tungsten, titanium…) none (`purityScaleOf`,
      `isValidPurity`, `isPurityInput`). Refused on screen AND by the
      server schemas (loan collateral, buy item, inventory item).
    - The field is ONE component, `PurityField`
      (`src/components/pawn/PurityField.tsx`): pawn popup, Buy outright,
      inventory form, new appraisal (appraisals.karat is
      NUMERIC(4,1) since patches/0116). A new metal brings its own purity
      (`purityAfterMetalChange`: silver 925, platinum 950, gold blank).
    - Display: `purityText` ("14K", "925"). Inventory keeps that same
      text — every writer of an inventory row goes through
      `purityForInventory` (buy, inventory form, FL purchase, forfeit).
    - Price by metal content: `purityContentRatio` (12K = 12/14 of 14K,
      800 silver = 800/925 of sterling; 990+ silver is the fine bucket) —
      pawn ticket, Buy, and the suggested loan (`computeSuggestedLoan`).
    - Police file: `jewelry_kt` only for gold (as xPawn sends it); a
      silver / platinum purity rides in the description.

32. **A New pawn ticket moves to another device as a DRAFT, by QR code**
    (patches/0117; Eddy, 2026-11-26). "Continue on another device" saves the
    draft and shows a QR code for `/pawn/new?draft=<id>&handoff=<code>`;
    the device that opens it claims the draft ONCE (`claimHandoff`, an
    update that matches the code's SHA-256, unclaimed, not expired) and the
    computer, polling `handoffStatus`, replaces its form with "moved to
    another device". All of it is in `src/lib/pawn/draft-handoff.ts` — the
    only way to save a draft is `upsertLoanDraft`. The code lasts 10
    minutes, is never a login (the device signs in as staff first; the
    sign-in page keeps the whole link in `next`, paths on this site only),
    and no RLS policy was touched.
    **New repair ticket moves the same way** (patches/0118, table
    `repair_drafts`, its two staff policies approved by Eddy 2026-11-26):
    `/repair/new?draft=<id>&handoff=<code>`. The handoff functions take the
    table (`'loan_drafts' | 'repair_drafts'`) — never copy them. A repair
    draft is saved ONLY by `upsertRepairDraft` (`src/lib/repair/draft-save.ts`)
    — or, from a phone, by `insertQuickRepairIntake` (below) —
    and its payload is `src/lib/repair/draft-payload.ts`; opening the ticket
    soft-deletes it. Each item's photo paths ride in the draft (rule 28).
    **Quick intake from a phone** (patches/0209; Eddy, 2026-12-08):
    `/repair/quick` = envelope number (typed or `envelope_number_next`), then
    photos per item, saved as a repair draft with `customer_id` NULL
    (`saveQuickIntakeAction`, 'repair.tickets', photos through
    `confirmIntakePhotos`). The computer continues it from Repair > Drafts and
    picks the customer there. A number on an open repair draft is IN USE for
    `envelope_number_in_use` (generated numbers skip it).
    New repair ticket's items work like the pawn ticket's: a pill per item
    type, a table, a popup per item (Photos · Item · Service) —
    `src/components/repair/RepairItemsList.tsx`, a native `<dialog>` kept
    mounted inside the form like rule 27's; the form submits every value
    through its own hidden `li_<n>_*` fields.

33. **An item filled by voice is not on the ticket until the clerk checks it**
    (Eddy, 2026-11-26: "this is a legal transaction, it needs
    verification"). Voice intake adds the item with `unconfirmed` set and
    opens its popup; only the popup's Add item / Done clears it. While any
    item is unconfirmed the Issue button is off and `createLoanAction` /
    `createPurchaseAction` refuse (`items_unconfirmed`, the form field
    `collateral_<n>_unconfirmed`, `hasUnconfirmedItems` in
    `src/lib/pawn/intake-form.ts`). A draft keeps the flag. A resumed draft
    restores EVERY field of every item (`addDraftRow` / `rowFromDraft`) —
    never only the description.

34. **LeadsOnline goes through its web service, from compliance_log only**
    (patches/0123-0125; Eddy, 2026-11-27). All of it is in
    `src/lib/leadsonline/`.
    - The SOAP messages follow the LIVE WSDL, not the PDF:
      `<ApiVersion xsi:nil="true"/>` first and each call's strict element
      order (`soap.ts`, tested). A Ticket is built from a compliance_log row
      with the same helpers as the XML file — never from loans / sales.
    - The login is per shop: `settings.leadsonline_api_*` + the Vault
      secret `leadsonline_api_password`; Sandbox | Production. Production
      is ON only for a shop that no longer reports from another system
      (double reporting). Eddy's Jewelers (9ada0b10) went to Production on
      2026-12-03 (store 83403; Eddy: "we're switching today" from xPawn);
      its TEST shop stays on Sandbox (57434).
    - Every call that carries a ticket is a `leadsonline_submissions` row,
      every no-transactions day a `leadsonline_no_transaction_days` row:
      append-only, RLS on with NO policy (service role after the role
      check), never the request body or the password. Sending never stamps
      compliance_log's exported_* (those are the file's).
    - A ticket already accepted in that environment goes again as
      UpdateTransaction (a second Submit of a key is error 13).
    - Every night (`/api/cron/leadsonline-send-tickets`, 10:15 UTC, before
      the No Transactions job) the tickets of the last 14 days LeadsOnline
      does not have — or a pawn voided after it took it — go through
      `sendTicketsToLeadsOnline` (`planNightlySend`); the Send button stays
      for sending sooner. Without it a day with unsent tickets is left
      "Action Required" (Sandbox 11/30, 2026-12-01).
    - Do Not Buy: checked when the customer is picked (banner) and when a
      pawn / purchase / buy is written (`doNotBuyGate`): a match is
      refused; LeadsOnline down = the ticket goes through and is audited.
    - No Transactions Day is sent only from the first day Sol Pawn got a
      ticket accepted in that environment (never a day xPawn reported).
    - A pawn's redeem-by date is `compliance_log.redeem_by`, frozen at
      intake; the write-once guard protects it, reference_number and clerk.
    - The pawn customer page is `/p/<token>` (patches/0127): links live in
      `loan_public_links`, never on loans (rule 22: updated_at). It shows
      the ticket, never the customer; the payoff comes from
      `payoffFromLoan` with `chargeModelOf(rules)` like the counter.
    - A layaway has the same customer page: `/l/<token>` (patches/0165-0166,
      `layaway_public_links`, `loadPublicLayaway` in `src/lib/pos/layaway-public.ts`,
      template `layaway_tracking_link`). Both kinds of link go through ONE set
      of functions that take the kind (`ensurePublicToken` & co. in
      `src/lib/pawn/public-link-server.ts`) and ONE panel
      (`src/components/comms/CustomerLinkPanel.tsx`) — never copy them per
      kind. It shows what the layaway recorded; a voided payment and its
      reversal are left out of its list.

35. **A repair part taken from inventory leaves stock — in the database**
    (patches/0129-0130; Eddy, 2026-11-27). Inserting a `repair_ticket_items`
    row with `inventory_item_id` moves that item `available` →
    `used_in_repair` (trigger `repair_part_take_stock`, refuses with
    `inventory_item_not_available` otherwise); soft-deleting the part puts
    it back. Nothing else may move an item into or out of `used_in_repair`
    (guard `inventory_used_in_repair_guard`) — never write that status from
    app code. A part's `inventory_item_id` never changes. Voiding the
    ticket soft-deletes its inventory parts, which puts the items back
    (trigger `repair_void_returns_parts`, patches/0131).
    - Parts of a CLOSED ticket (locked at pickup) are added / removed only
      by owner / chain_admin / manager, with a reason, in the audit log
      (`CLOSED_PARTS_ROLES`, `addPartAction` / `removePartAction`). The
      customer's money on the ticket never changes.
    - A ticket's Profit / loss is `repairProfit()` (`src/lib/repair/billing.ts`):
      money in (closed) or quote (open) less parts and labor = all timer
      hours × `settings.repair_labor_rate` (patches/0128, NULL = labor left out).
      Shown only with the permission `repair.profit` (catalog 16, managers by
      default; Eddy, 2026-12-11: it showed to everyone). Without it the labor
      rate never leaves the server (`repair/[id]/page.tsx`).
    - **A repair deposit is booked ONLY by `collectRepairDeposit`**
      (`src/lib/repair/deposit.ts`; Eddy, 2026-12-11): "Collect deposit" on
      the ticket page AND the Deposit box of New repair ticket (+ "Deposit
      paid by"; it used to record nothing). The amount is the deposit the
      ticket should SHOW; only the difference is the money event the drawer
      reads (rule 24). New repair checks the box BEFORE writing anything
      (`readIntakeDeposit`, tested: dollars and cents, never above the items
      total when every item is priced) and books it after the quote; if the
      booking fails the ticket page opens with `?deposit=failed` and says so —
      never an error on the form (a second submit = a second ticket).
    - **"Request approval" sends the customer the quote** (patches/0236-0237;
      Eddy, 2026-12-11: it only changed the status): message kind
      `repair_quote` (templates SMS / email EN + ES, Settings >
      Communications; {{ticket_number}}, {{amount}}) through `sendRepairQuote`
      (`src/lib/repair/notify.ts`) → `dispatchMessage` with `automatic: true`
      (rule 39: no text without a yes, nothing while messages are stopped on
      the ticket). The action returns what happened and the ticket page tells
      the clerk: sent by text / email, or NOT sent and why — then they call.
      The customer cannot approve from the message; the clerk presses Approve.
    - A technician runs ONE timer at a time: `startTimerAction` and the
      automatic `openTimerForTech` stop their timer on any other ticket
      first, so no minute is labor on two tickets; no timer starts on a
      closed ticket. Technicians start / stop on `/repair/my-jobs`; the
      ticket page only shows each technician's time.
    - A repair quote is approved ONLY through `approveRepairQuote`
      (`src/lib/repair/quote.ts`): "Approve" on the ticket (after the call)
      and New repair's "quoted and approved at drop-off" (every item priced;
      Eddy, 2026-11-27). It goes to `assigned` when a technician is on it,
      else `in_progress`. NOTHING else moves a ticket out of
      `awaiting_approval` (2026-12-14): Start work refuses it
      (`approval_required`), and assigning a technician then only notes the
      technician — the status stays until Approve.
    - The work-order board's drag (`repair/board/actions.ts`) makes the same
      checks as the buttons: no move to `in_progress` before every item is
      weighed in, and the technician's timer on another ticket stops first.
    - The technician weighs every item in before any time goes on it
      (`received_*` on `repair_ticket_line_items`, patches/0132;
      `startTimerAction` / `claimTicketAction` refuse `receipt_required`) and
      enters the ending weight with Finish, which sends the job to QA through
      `sendToQaAction`. Differences from intake are noted, never refused
      (`src/lib/repair/item-weights.ts`).

36. **The market data warehouse is filled by triggers, read only by the
    superadmin** (patches/0133-0135; Eddy, 2026-11-28; design in 0036).
    `market_data_points` pools every shop's pawns (principal, first item),
    completed retail / layaway sale lines (price after line discount) and
    buys (`acquired_cost`) across tenants — the ONE deliberate break of
    tenant isolation, so `source_tenant_id` is never returned and
    `/admin/market-data` shows aggregates only. Triggers write and remove
    points (a voided pawn / sale, a fully returned sale, a deleted buy
    leaves); app code never writes the table. A shop opts out with
    `tenants.share_market_data`. The embed cron
    (`/api/cron/embed-market-data`) fills vectors 500 at a time
    (`market_data_set_embeddings`); the search is EXACT (no ANN index —
    an approximate index drops filtered matches) until the table is far
    larger. Its read policy was left as found (rule 1).

37. **Bench materials (wire, solder, gold stock…) move by weight through a
    ledger** (patches/0136; Eddy, 2026-11-28). `repair_materials` is the
    shop's list; a manager issues grams to a technician on Repair > Bench
    stock. Each technician's balance (`repair_material_holdings`: grams +
    AVERAGE cost per gram) is written ONLY by the trigger on the
    append-only `repair_material_events` (issue / use / take_back /
    count) — never write a balance from app code.
    - On My jobs the tech MARKS a material on a job
      (`repair_material_uses`, open) and weighs what is left on Stop, on
      Start of another job (that job is stopped) and on Finish (required).
      start = their balance (the last ending weight + anything issued
      since), used = start − end, cost = used × average $/g, frozen on the
      use. One material is open on ONE job of a tech at a time, so every
      gram lands on the job that used it.
    - Material cost is the SHOP's cost (ticket Profit / loss,
      `repairProfit({ materialsCost })`), never added to the customer's bill.
    - All writes are the `repair_material_*` functions (service_role, after
      the role check; the app passes the actor). The four tables have RLS
      on with NO policy: read them with the admin client after
      `requireRoleInTenant` (`src/lib/repair/bench-materials-server.ts`).
    - A count is refused while the material is open on a job; a material
      a tech still holds cannot be switched off.
    - A shortfall is never assumed. Take back / Count short of what the
      tech holds: the manager chooses "tech keeps it" (take back only),
      "unaccounted" or "loss". Loss = `repair_material_return_all`
      (patches/0137) or a count. Unaccounted =
      `repair_material_flag_unaccounted` (patches/0138): a
      `repair_material_discrepancies` row (status open) + a 'missing' event
      — off the tech's bench, NOT a loss — settled once by
      `repair_material_resolve`: found_tech ('found' event, back on the
      bench at the flagged cost), found_shop, or written_off (the loss).

38. **Stock from a vendor comes in through a receipt** (patches/0140; Eddy,
    2026-11-29). Inventory > Receiving: `vendors` (the shop's suppliers),
    `inventory_receipts` (one delivery, `RCV-######`), and
    `inventory_receipt_lines` (cost groups). A group is priced ONE way:
    `piece` (each piece = rate), `gram` (each piece = its weight × rate) or
    `group_gram` (group weight × rate, split over its pieces by weight,
    equal shares when not all weighed). Every piece is its OWN inventory
    item (own SKU / tag, `source = 'new_stock'`, `receipt_id`,
    `receipt_line_id`); `source_vendor` keeps the vendor's name as text.
    - The split is `costGroup()` (`src/lib/inventory/receiving.ts`, whole
      cents, BigInt, largest remainder). The server action prices every
      group again; `inventory_receipt_create()` writes everything in one
      transaction and refuses costs that are not the group's pricing — change
      one side, change the other.
    - Owner / chain_admin / manager (`RECEIVING_ROLES`). The three tables
      have RLS on with NO policy: read with the admin client after
      `receivingContext()`.
    - **What is owed to vendors** (patches/0141). A receipt has terms
      (`due_on_receipt` | `net` + `net_days`) and `due_on`;
      `inventory_receipts.paid_total` is written ONLY by
      `vendor_payment_record` / `vendor_payment_void` (guard trigger, flag
      `app.vendor_ap_write`) — never from app code. A `vendor_payments` row
      can pay several invoices of one vendor (`vendor_payment_allocations`,
      never more than an invoice's balance); payments are append-only and a
      mistake is VOIDED with a reason. Paid at the counter = the payment
      written inside `inventory_receipt_create`. Status / owed / oldest-first
      split: `src/lib/inventory/payables.ts`.
    - A cash vendor payment says whether it came out of the register drawer
      (`from_drawer`, Eddy: ask each time). Only those are drawer cash: the
      `vendorPayments` line of `loadDrawerCash` (rule 24), a void counting
      back on its own day.
    - **A receipt is voided ONLY by `inventory_receipt_void()`** (patches/0220;
      Eddy, 2026-12-09 — the cameo RCV-000006): receipt page → Void receipt,
      `voidReceiptAction`, 'inventory.receiving', reason per rule 59. Refused
      while anything is paid on it (void the payments first) or a piece on it
      is no longer in stock (not available / held for an order / a firearm).
      It soft-deletes its live pieces ('entered_in_error'), sets voided_at /
      voided_by / void_reason (guard flag `app.receipt_void`), and is then
      FROZEN: no update, no payment (trigger on vendor_payment_allocations),
      its pieces never restored (trigger, `restore_blocked:receipt_voided`).
      Owed math skips it: `invoiceStatus` 'voided', `invoiceBalance(…, voided)`
      = 0, `summarizeOwed` leaves it out — every caller passes `voided_at`.

39. **No text without the customer's yes; automatic messages stop per
    ticket** (patches/0142-0143; Eddy, 2026-11-30, after the Twilio test
    keys texted two real xPawn customers).
    - `customers.text_consent` is `not_asked | yes | no` (+ when / how /
      who). Everyone starts `not_asked`, imported customers too. Written ONLY
      by `customer_text_consent_set()` (guard trigger, flag
      `app.text_consent_write`) and kept in the append-only
      `customer_text_consent_events`. A different phone number puts it back to
      `not_asked` (trigger). A send Twilio refuses with 21610 (the number
      replied STOP) records `no`, source `stop_reply`.
    - **Every message goes through `dispatchMessage`, and it takes the channel
      from `chooseChannel()`** (`src/lib/comms/channel.ts`, tested): no SMS /
      WhatsApp unless `text_consent = 'yes'`; email instead when on file. A
      clerk forcing SMS is refused too (`no_text_consent`). Only a Settings
      test to a typed number skips it. Never send a text around dispatch.
    - `dispatchMessage` REQUIRES `automatic`. An automatic message (cron,
      status change) is not sent while its pawn ticket / repair ticket /
      layaway has an open `auto_message_holds` row (reason `held`, no log
      row); a clerk's send ignores it. Holds are written only by
      `auto_message_hold_set()`, never deleted (released_*).
    - **Imported pawn tickets get no automatic message until cutover**
      (patches/0182; Eddy, 2026-12-02). While
      `settings.hold_imported_loan_messages` is TRUE (the default), dispatch
      refuses an automatic message about a loan with a `legacy_ref` the same
      way as a hold (`importedLoanHeld`, `src/lib/comms/holds.ts`; a failed
      read throws, never sends). The Messages panel says so. The shop turns it
      off at cutover: Settings > Communications, owner / chain_admin. Not
      copied by `tenant_copy_setup`.
    - A repair ticket waiting for pickup gets the ready notice and then at
      most 3 pickup reminders that went out (`nextPickupMessage`,
      `PICKUP_REMINDER_MAX`, `src/lib/repair/pickup-reminders.ts`; failed
      tries don't count). Then the job leaves it alone.
    - The Messages panel (`TransactionMessages`) on the pawn, repair and
      layaway pages shows the consent, the stop switch and every message_log
      row of that transaction; the customer page shows the consent history.
      Roles: `HOLD_ROLES` / `TEXT_CONSENT_ROLES` (`src/lib/comms/message-roles.ts`).
      Both new tables: RLS on, NO policy — service role after the role check.
    - **A pawn-ticket message is built by `loanMessageVars()`**
      (`src/lib/comms/loan-message-vars.ts`) — the reminder cron AND the Send
      dialog: `{{amount}}` payoff, `{{amount_due}}` + `{{months_text}}` = the
      interest that brings the loan up to date and how many months
      (`bringCurrent`: `periodsToBringCurrent` × `extensionCost`, the
      counter's own math), `{{pawn_link}}` the customer page (made if the
      ticket has none). The six pawn reminder templates use them
      (`seed_loan_reminder_templates`, which replaces only templates the shop
      never edited).

40. **An imported sale is a sale — locked, and it remembers where it came
    from** (patches/0145-0147; Eddy, 2026-11-30). Settings > Import > Sales
    from Lightspeed (`/settings/import/sales` → `/api/imports/sales`,
    permission `inventory.import` through `canImport`; the old
    `/pos/sales/import` redirects there) loads Lightspeed's sales export through the pure, tested
    `mapLightspeedSales()` (`src/lib/imports/lightspeed-sales.ts`) and
    `sales_import_lightspeed()` (service_role only) — the ONLY writer of
    imported sales.
    - `sales.legacy_ref` = `lightspeed:<register>:<receipt>:<YYYY-MM-DD HH:MM:SS>`
      (Lightspeed reused receipt numbers, even the same day);
      `sale_payments.legacy_ref` = `<that>:pay:<n>`. NULL = rung in Sol Pawn.
      Sale number = the receipt number; a repeat gets -2, -3; online = `W-<n>`.
    - Imported: CLOSED, LAYBY_CLOSED (kind layaway, completed on its last
      payment), ONACCOUNT_CLOSED, VOIDED (never completed). Open ones (SAVED,
      ONACCOUNT, AWAITING_*) wait until they close in Lightspeed. A re-run
      skips what is there and voids a sale Lightspeed voided since — never a
      layaway that moved here.
    - **Open layaways (LAYBY) MOVE here as live layaways** (patches/0148,
      `layaways_import_lightspeed()`, Eddy: "Move them to Sol Pawn now"):
      open layaway sale (not locked) + plan + the Lightspeed payments
      (`sale_payments` AND `layaway_payments` with legacy_ref — never drawer
      cash), the shop's default layaway terms counted from the day it opened.
      Customer: one an earlier run created (`customers.legacy_ref`
      `lightspeed:customer:<code>`), else the ONE Sol Pawn customer with that
      name, else a new customer from the name (staff add phone + ID; merge
      a same-name duplicate). From then on it is a Sol Pawn layaway: paid,
      cancelled, voided, returned here (`isLightspeedOwned` is false for it);
      the shop closes it in Lightspeed. Paid in full on import = completed.
    - **While the shop tests, Lightspeed stays the book for moved layaways**
      (patches/0149, Eddy 2026-11-30: "we are not ready to roll out"). Each
      re-import runs `planLayawaySync` → `layaways_sync_lightspeed()`: a
      Lightspeed payment it does not have (compared by moment + amount +
      method, NEVER by position) is added, legacy_ref
      `<sale ref>:pay:<ms>:<method>:<amount>`, never drawer cash; paid off =
      completed; voided in Lightspeed = layaway cancelled + sale voided (no
      refund row — the refund was Lightspeed's). A different total, a
      payment gone from Lightspeed, a payment taken in Sol Pawn, closed with
      a balance: ONLY flagged in the preview, never rewritten. Newly moved
      layaways get automatic messages stopped (checkbox, on by default).
    - Layaways page: the finished Lightspeed layaways (sales, no plan) show on
      Completed / All, opening their sale. A moved layaway shows its
      Lightspeed receipt (`lightspeedReceiptOf(legacy_ref)`) on its page and
      in the list.

41. **The shop's logo prints on every customer document** (patches/0150;
    Eddy, 2026-11-30). Settings → General (owner / chain_admin,
    `logo-actions.ts`): PNG or JPEG only (checked by bytes, `sniffLogoType`),
    ≤ 1 MB, in the PRIVATE `brand-assets` bucket (`tenants.logo_path`), written
    and read only with the service role. Documents embed it as a data URI
    from `loadShopLogo(tenantId)` (`src/lib/branding/logo-server.ts`):
    `PdfShopLogo` in every PDF header, `logoImgHtml` on the letter / thermal
    receipts and pawn payment receipts + history. A new customer document
    adds it the same way. Public pages use `tenants.logo_url` =
    `/api/shop-logo/<tenant_id>?v=<n>`, a route serving only that shop's
    logo — the bucket is never public. The legal pawn / purchase ticket (state
    form) prints without it.
    - Never in the drawer: every drawer / open-drawer card query filters
      `legacy_ref IS NULL` (rule 24). Never in market data (rule 36). No void
      here (`importedSale`) — void it in Lightspeed, re-import. **A RETURN of
      one is done here** (Eddy, 2026-12-09: "not history sales"): its lines
      point at no inventory (nothing restocks) and its card was never on
      Stripe (the refund screen moves the card part to another way). A
      re-import never voids it afterwards — the importer voids only a sale
      still 'completed'; keep that check if the importer changes.
      They DO count in the sales and sales tax reports.
    - Only an imported payment may be negative (a Lightspeed refund);
      everything rung in Sol Pawn stays `amount > 0`.
    - Lines never point at inventory (the stock came in as what was on hand).
    - The preview flags a receipt that matches a Sol Pawn sale (same total,
      15 minutes) and leaves it out by default — rung twice = counted twice.

42. **A held piece is held in the database; a live sale is an online order**
    (patches/0152; Eddy, 2026-11-30). `inventory_items.reserved_order_id`
    blocks every status change (`inventory_reserved_guard`) — only the
    order's own functions clear it. POS > Live sale holds a piece for a
    TikTok username (`live_order_hold`, `online_orders.source = 'live'`); the
    buyer pays on `/s/<slug>/order/<token>`. Every online order is priced by
    ONE function, `online_order_quote()` (store reserve and live checkout).
    A Checkout session on a live hold is EXPIRED at Stripe before it is
    detached (`liveCheckout`, webhook) — never forget a payable session.
    A hold's pay link goes to the buyer from the SHOP'S OWN PHONE (Eddy,
    2026-12-01): Send → phone → Text / WhatsApp open the device's Messages
    (`sms:`) or WhatsApp (`wa.me`) with the message written EN + ES
    (`src/lib/store/live-share.ts`). The clerk presses Send; Sol Pawn sends
    nothing and stores no phone, so rule 39 (what the SYSTEM sends) is not
    involved. Never route it through Twilio without a recorded yes.
    **Twilio with a recorded yes** (patches/0199; Eddy, 2026-12-04): "Send
    text" on the hold texts the pay link from the shop's Twilio ONLY after
    the clerk ticks "the buyer asked us to text the pay link to this number".
    `textLivePayLinkAction` (pos.sell) writes that yes FIRST to the
    append-only `live_text_consents` (order, number, who, when; RLS on, NO
    policy), then `dispatchLiveOrderText` (`src/lib/comms/dispatch.ts`) — the
    ONLY way Sol Pawn texts someone who is not a customer — sends to that
    row's number, kind `live_pay_link`, both STOP footers,
    `message_log.related_online_order_id` set. The yes covers that pay link
    only: never copied to `customers.text_consent`, never used for anything
    else. The body is built by the SERVER with `livePayLinkMessage`
    (`src/lib/store/live-share.ts`), the same builder as the device links —
    never sent from the browser. SMS only (Twilio WhatsApp needs approved
    templates); WhatsApp stays on the device link.
    **The winner may pay by Zelle or take a layaway** (patches/0170; Eddy,
    2026-12-01). The message adds a Zelle line when `settings.zelle_recipient`
    is set and a layaway line when every piece has
    `inventory_items.layaway_allowed` — the box "Live sale: layaway OK" on the
    piece (renamed 2026-12-11, Eddy: live sales only). It NEVER limits a
    layaway made at the counter on New sale; do not add that check (3,353 of
    Eddy's Jewelers' 3,357 pieces have it off). On the pay page Zelle runs
    `live_order_choose_zelle` (= `live_order_checkout`, no Stripe) and shows
    the total with tax + where to send it; the clerk's "Zelle received" runs
    `live_order_zelle_received`. Every paid online order — card webhook or
    Zelle — becomes a sale ONLY through `online_order_settle()` (tender
    'transfer' noted "Zelle …" for Zelle; not drawer cash). "Layaway" =
    `live_order_to_layaway`: releases the hold and calls `layaway_create`
    in the same transaction (held prices, shop tax, open register).
    **Website orders take Zelle too** (patches/0172): the cart's Zelle is
    `online_order_reserve_zelle` (= `online_order_reserve`, held
    `settings.zelle_hold_hours`, no Stripe); Online orders > Waiting for Zelle
    records it. Every Zelle, website or live, is booked ONLY by
    `recordZelleReceived` (`src/lib/store/zelle-server.ts`) →
    `online_order_zelle_received`.

43. **The gun log (FFL A&D book) is written by the database only**
    (patches/0153-0154; Eddy, 2026-11-30, built before the shop holds an
    FFL — confirm 27 CFR 478.125(e) / ATF Rul. 2016-1 / Florida rules with
    ATF or counsel before go-live). `ffl_book` = one line per firearm.
    Switch: `tenants.has_firearms`.
    - Writers: pawn of a Firearms item (trigger on loan_collateral_items),
      buy (`is_firearm` + `acquired_from_customer_id`, trigger), forfeit
      links the line (`source_collateral_item_id`), redemption (Eddy,
      2026-12-01, patches/0158: the pledgor's 4473 + NICS are recorded on
      the OPEN ticket first — `ffl_record_redemption_check`; the trigger on
      'redeemed' refuses without one and writes the disposition; the app
      refuses a closing payment / Redeem first (`needsFirearmCheck`), the
      portal gives no payoff link, an online payoff is flagged for refund;
      `ffl_release_redeemed` only for tickets redeemed before 0158), sale (trigger when a firearm
      becomes sold: customer + `ffl_sale_checks` row required),
      `ffl_transfer_in` / `ffl_transfer_out`, pawn void (line voided).
    - No delete, no edit: `ffl_book_correct()` writes old / new / reason to
      `ffl_book_corrections`. A firearm on the book cannot be scrapped,
      deleted, shop-transferred, or reserved online / on a live.
    - Every inventory writer that may create a firearm passes
      `firearmInventoryFields()` (`src/lib/ffl/firearm.ts`). The four ffl_*
      tables: RLS on, NO policy — read through `src/lib/ffl/server.ts`
      after `fflContext()`. License copies: private bucket `ffl-documents`,
      service role only.

44. **Deleting stock or a customer: soft, with a reason, and undoable**
    (patches/0159; Eddy, 2026-12-01). Only owner / chain_admin / manager
    (`DELETE_ROLES`, `canManageDeletes` in `src/lib/deletes/rules.ts`); the
    dialog (`DeleteWithReason`) asks a reason — the lists
    `INVENTORY_DELETE_REASONS` / `CUSTOMER_DELETE_REASONS` are ALSO CHECKs in
    0159, change both — stored in `deleted_reason` / `deleted_by`; the audit
    row keeps what the record was. `/inventory/deleted` and
    `/customers/deleted` list them with Restore.
    - A piece may not be deleted while it is sold, used in a repair,
      transferred, held for an order, on an ACTIVE layaway, or consigned —
      the trigger `inventory_delete_guard` refuses it. The buy hold is
      refused only by the screen (`inventoryDeleteBlock`), because the two
      buy rollbacks delete their own held items.
    - A firearm is never restored (the gun log decides); a merged customer
      is never restored (merge, don't restore). Restoring a bought piece
      puts it back in market data.
    - Never put the delete dialog inside another `<form>` — nested forms are
      dropped by the browser (the Loan rates Deactivate bug, 2026-12-01).
    - A deleted customer's ID files (everything under
      `customer-documents/<tenant>/<customer>/`) are removed by the nightly
      `/api/cron/purge-customer-files` ONLY where the shop turned on
      `settings.purge_deleted_customer_files` (patches/0160, Settings >
      Compliance): the later of 30 days after the delete and the retention
      years after the last pawn / buy (`filePurgeVerdict`). Never a merged
      customer, never with an open loan, never without a state on file. The
      rows stay, stamped `files_purged_at` / `purged_at`.

45. **The shop chooses where its ticket numbers continue — never onto a
    number already printed** (patches/0162; Eddy, 2026-12-01: "a start
    number for pawns like 16000"). Settings > Ticket numbers sets the NEXT
    pawn (PT-) and buy (BT-) number: `tenant_counters` 'loan_ticket' /
    'buy_ticket', written ONLY by `ticket_counter_set_next()` (stores next − 1,
    audited). It refuses a number at or below the highest PT- / BT- on file
    (`ticket_counter_highest_used`) and one above 999999 — tickets print six
    digits (`formatTicketNumber`, `src/lib/pawn/ticket-number.ts`) and LPAD
    would cut a seventh, repeating an old number. Lower is allowed when
    nothing above it was printed. Owner / chain_admin / manager
    (`TICKET_NUMBER_ROLES`). The xPawn import only ever RAISES the pawn
    counter (GREATEST). Never write `tenant_counters` for these from app code.


46. **Several layaways of one customer are paid together in ONE transaction**
    (patches/0163; Eddy, 2026-12-01). Layaways list: search by customer name /
    phone / layaway # (`?q=`), tick the customer's active layaways (another
    customer's are locked), Pay selected → one tender, an amount per layaway.
    `payLayawaysTogetherAction` → `layawayAddPayments` →
    `layaway_add_payments()`, which books each one through the same
    `layaway_add_payment()` as a single payment — any refusal pays nothing.
    Every payment of the group carries `layaway_payments.payment_group_id`.
    Never write a second way to book a layaway payment.
    The visit prints ONE receipt: `/api/print/layaway-payments/<group id>`
    (Letter / Thermal, `layawayGroupReceiptHtml` in
    `src/lib/pos/layaway-group-receipt.ts`), built only from the recorded
    payments; offered right after paying and reprinted from any of those
    payments on the layaway page.

47. **A layaway payment is voided by a reversal row, never by an edit**
    (patches/0164; Eddy, 2026-12-01). `layaway_payment_void()` writes a
    NEGATIVE `layaway_payments` row with `reverses_payment_id` (one per
    payment, unique index) and lowers the layaway's and the sale's paid
    totals; `layaway_payment_group_void()` voids a whole "paid together"
    visit. Not mirrored in `sale_payments`: `loadDrawerCash` counts a negative
    cash layaway row as cash out on the day of the void (rule 24). Refused:
    already voided, a reversal, imported (Lightspeed), online (a Checkout
    session: refund in Stripe), a CANCELLED layaway.
    **A payment taken on the card READER is voidable** (patches/0239; Eddy,
    2026-12-14): it has a PaymentIntent and no session. `voidLayawayPaymentAction`
    asks the database first (`p_check_only`: every refusal, nothing written),
    refunds the card through Stripe (`refundCardPayment`, key
    `layaway-void:<payment id>` — a second press never refunds twice), then
    voids with the refund's id (`p_card_refund`); without it the function
    refuses `payment_reader_needs_refund`. One payment at a time when a visit
    holds a reader payment. Never refund the card before the check.
    **The cash cancel is ONE function too** (`layaway_cancel_refund`,
    patches/0238) — like the credit and move cancels; never write the cancel
    from app code again. **A paid-off layaway REOPENS** (patches/0205;
    Eddy, 2026-12-07: the customer changed their mind): the void undoes
    `sale_complete()` in the same transaction — layaway active, sale open +
    unlocked + completed_at cleared, pieces sold → held, its market-data
    points removed (trigger). Refused then when completion set off something
    a void can't take back: a consignment accrual, a firearm, loyalty earned
    (`layaway_reopen_*`) — return the sale instead. Owner /
    chain_admin / manager with a reason (`voidLayawayPaymentAction`,
    `LAYAWAY_VOID_ROLES`, `paymentVoidStates` in
    `src/lib/pos/layaway-payment-void.ts`). Moves no card money. A reprinted
    combined receipt stamps a voided layaway VOIDED.
    - **Cash change at the counter** (Eddy, 2026-12-02: a customer gave
      $440.00 on a $437.50 balance). Layaway payment, Pay together and the
      layaway down payment take "Cash received"; the payment books only the
      APPLIED amount (never more than the balance) and the change shows
      before the receipt. Change is counter information, never stored, so the
      drawer (rule 24) is the money kept. All the math is
      `src/lib/pos/cash-change.ts` (whole cents, tested) and the field is ONE
      component, `CashReceivedBox`.
    - **Envelope number — layaways AND repair tickets** (patches/0181, 0188;
      Eddy, 2026-12-02). `layaways.tracking_number` and
      `repair_tickets.tracking_number`: free text ≤ 40, NOT unique, internal
      only (never on the customer's page). EVERY new layaway (New sale, Live
      sale) and repair ticket opens with one: when the field is empty at
      submit, `EnvelopeNumberAsk` (`src/components/envelope/`) asks for it or
      generates one; the server actions refuse none (`envelopeRequired` /
      `envelope_required`) and the page editors refuse clearing it.
      Generated numbers come ONLY from `envelope_number_next()` (via
      `nextEnvelopeNumberAction`): ONE counter for both (`tenant_counters`
      'envelope'). It CONTINUES the shop's own numbers (patches/0227; Eddy,
      2026-12-10: typed 41133, got 2): one more than the higher of the counter
      and the highest whole number (≤ 8 digits) ever on a repair ticket,
      layaway or repair draft (`envelope_number_highest`), never wrapping, at
      least four digits (0002), skipping a number on an open repair, an
      active layaway or a repair draft (typed "42" blocks 0042). Never `lpad`
      a number that may be longer than its width — Postgres CUTS it.
      A new layaway's number is written by `setNewLayawayEnvelope`
      (`src/lib/envelope/save.ts`). Edited on the ticket / layaway page with
      `EnvelopeNumberEditor` (audited); shown and searched on the Repair and
      Layaways lists; the repair draft keeps it. The schema is
      `envelopeNumberSchema` (`src/lib/validations/envelope.ts`).
    - **Cancel a layaway and MOVE its payments to another one of the same
      customer** (patches/0192-0193; Eddy, 2026-12-03). ONLY
      `layaway_cancel_move()` (Cancel → "Move it to another layaway",
      `moveLayawayPaymentsAction`, 'pos.layaway_cancel'): fee 0 … paid (pre-
      filled from the layaway's cancellation_fee_pct, the clerk may change
      it), moved = paid − fee up to what the other layaway owes, the rest
      refunded in CASH like a plain cancellation. Payment type
      `'layaway_credit'`: a −moved row on the cancelled layaway and a +moved
      payment on the other booked by `layaway_add_payment` (rule 46),
      `layaway_payments.moved_layaway_id` pointing at each other. It is NO
      drawer tender (not in DRAWER_TENDERS), never offered on a payment
      screen, written only under the flag `app.layaway_move` (guard trigger
      on layaway_payments AND sale_payments), and never voided
      (`payment_moved_not_voidable`). Preview math: `planLayawayMove`
      (`src/lib/pos/layaway-move.ts`, tested).
    - **Cancel a layaway to STORE CREDIT** (patches/0204; Eddy, 2026-12-07: a
      customer defaulted). ONLY `layaway_cancel_to_credit()` (Cancel → "Put it
      on store credit", `cancelLayawayToCreditAction`, 'pos.layaway_cancel';
      offered only with a customer and `store_credit_enabled`): fee 0 … paid
      (pre-filled from the terms, the clerk may change it), credit = paid −
      fee, ALL to the customer. A −credit `layaway_payments` row with method
      `'store_credit'` (no drawer tender; written only under the flag
      `app.layaway_to_credit`) + ONE `store_credit_events` row, kind
      `'issue_layaway'`, source 'layaway' / the layaway id (in the
      idempotency index — one credit per layaway). Layaway cancelled, sale
      voided + locked, `voided_at` left empty, like the cash cancel.
    - **The cancellation fee is the layaway's terms unless the person holds
      `pos.layaway_cancel_fee`** (catalog 5, manager by default; Eddy,
      2026-12-07). Refund, store credit and move all take the fee through
      `cancelFee()` in the layaway actions: empty / equal to the terms = OK,
      anything else needs the key (`fee_not_allowed`).
    - **Return items from a layaway** (patches/0210; Eddy, 2026-12-09:
      "a layaway has 3 items but only 2 are going to get returned"). The
      layaway page's Item card has "Return all items" and a Return checkbox
      per item (a Lightspeed credit line has none). Permission
      `pos.layaway_cancel` — a layaway sale's POS return takes it too
      (`returnPermission()` in `src/lib/pos/returns.ts`).
      OPEN layaway: ALL items = the Cancel dialog (fee and all). SOME = ONLY
      `layaway_remove_items()` (`removeLayawayItemsAction`): the lines are
      soft-deleted from the sale, pieces back in stock when ticked, the sale
      priced again on what is left (discount share kept; 'shop' tax from the
      tax lines the sale KEPT, never today's; flat with its rate; exempt 0),
      and the money paid STAYS on the layaway. Paid beyond the new total goes
      back — cash / card (Stripe first, keys that make a retry safe) / store
      credit (`issue_layaway`, source `layaway_item_return`) — as a negative
      `layaway_payments` row, and the layaway is paid off. Its `p_dry` is the
      dialog's preview: never copy that math into TS. Every removal is a
      `layaway_item_removals` row (append-only, RLS on, NO policy).
      PAID OFF: the buttons open the POS return screen
      (`/pos/returns/new?sale=…&layaway=…&items=…|all=1`) with the lines filled.
      The tax math is `sales_tax_quote_lines(lines, qty, net)`;
      `sales_tax_quote()` only reads the shop's tax_rates and calls it.
    - **Thermal receipts print each payment's date** (shop's day,
      `shopDate`) and are sized for 42.5 columns
      (`THERMAL_FONT_COLUMNS_EM`) so column 40 is never cut on the printer.
48. **Sunbiz leads are platform data, superadmin only** (patches/0169; Eddy,
    2026-12-01, ported from Luna Azul). `/admin/leads` lists new Florida
    companies whose name matches the keywords, read daily from the Florida
    DOS public SFTP (`/Public/doc/cor`, `yyyymmddc.txt`, fixed-width 1440) by
    `/api/cron/sunbiz-sync` or Sync now — all in `src/lib/sunbiz/`
    (`runSunbizSync`, parser + keywords tested). `sunbiz_leads` (one per
    `doc_number`, inserts ON CONFLICT DO NOTHING), `sunbiz_processed_files`
    (the ledger that makes missed days catch up), `sunbiz_lead_settings` (one
    row: catalog labels on, custom terms, start date): no tenant_id, RLS on
    with NO policy — admin client after `requireSuperAdmin()`. Never read
    files before the start date (the server keeps ~4.5 years). Open a
    company on Sunbiz by NAME (`sunbizSearchUrl`); a doc-number link is 403.
    `ssh2` stays in `serverExternalPackages`.

49. **The sales CRM is platform data, superadmin only** (patches/0171; Eddy,
    2026-12-01). `/admin/crm` + `/admin/crm/[id]`: `crm_leads` (stage, owner,
    value, next follow-up, won date + amount, lost reason; one per Sunbiz lead
    via "Add to CRM" on `/admin/leads`), `crm_activities` (the timeline —
    never edited, removed with `deleted_at`; stage moves are written by the
    app), `crm_tasks`. RLS on with NO policy — admin client after
    `requireSuperAdmin()`. The stage / kind / outcome / source lists are
    `src/lib/crm/model.ts` AND CHECKs in 0171 — change both. A first contact
    moves New → Contacted; a logged Sale moves the lead to Won with its date
    and amount; a follow-up time sets `next_follow_up_at` and adds a task.
    - **Letters to print and mail** (patches/0294; Eddy, 2026-12-17: a Sunbiz
      lead has no phone or email). The lead page's Letters card
      (`CrmLetters`): start from a template (`crm_letter_templates`,
      `{{variables}}` = `LETTER_VARIABLES`, edited on `/admin/crm/letters`; six
      starters EN + ES), an AI draft, or a blank page. A LETTER
      (`crm_letters`) holds the final words, the recipient block and the date
      as stamped at save, and FREEZES at its first print (guard trigger; no
      delete). Rules + lists in `src/lib/crm/letters.ts` (tested) AND CHECKs
      in 0294 — change both. Refused: do-not-contact, no full mailing
      address, a `{{…}}` left in the text. Print =
      `/api/admin/crm-letter/<id>` (`letterPageHtml`, Sol's letterhead from
      `getPlatformContact()`, everything escaped); "Mark as mailed" (once,
      only a printed letter) logs a Mailer activity and moves New → Contacted.
    - **The AI writer** (`/api/ai/crm-letter`, rule 5; `src/lib/ai/crm-letter.ts`,
      `CRM_LETTER_MODEL`): a DRAFT into the editor, never saved by itself
      (rule 7). Its product facts are the block in `CRM_LETTER_SYSTEM` — keep
      it in step with what Sol really does and never add a claim Sol's site
      may not make — and the plans, add-on prices, promotion and contact are
      read from the database for EACH request (never a price from memory).
      About 1 cent a letter. `CRM_LETTER_LIVE=1` runs one real draft test.

50. **The admin console: dashboard, landing pages, announcements, contact,
    terms & privacy** (patches/0173; Eddy, 2026-12-01, modeled on Luna
    Azul's screens). `/admin` is the dashboard (superadmin lands there) and
    `AdminSidebar` is the admin navigation — a new admin screen gets a line
    there. All four tables (`landing_pages`, `announcements`,
    `announcement_reads`, `platform_settings`): RLS on with NO policy —
    admin client after `requireSuperAdmin()` (staff: after `requireStaff()`).
    - **Tenants** (Eddy, 2026-12-04, modeled on Luna Azul's Agencies):
      `/admin/tenants` = tabs by store type with counts, search, Active /
      Disabled, chains folded under their HQ (`src/lib/admin/tenant-list.ts`,
      tested); `/admin/tenants/<id>` = overview chips, tabs Store / Modules /
      Chain / Billing (`?tab=`), side cards Status / Team / Messages /
      Activity (`loadAdminTenantDetail`, `src/lib/admin/tenants-server.ts`).
      Name + contact share ONE schema with Settings → General
      (`tenantContactShape`). Jurisdiction + timezone are NOT edited there
      (Settings → Compliance checks the shop's periods against the state);
      tenant type / parent only via rule 51's functions; plan via Billing. A
      module is turned OFF only with no open business in it
      (`moduleOffBlockers`); disabling a store asks its name typed back, and
      an HQ only after its branches.
      **A store is SOFT-deleted** (patches/0200; Eddy, 2026-12-04):
      `tenants.deleted_at` / `deleted_by` / `deleted_reason`, only once it is
      disabled, with a reason (CHECKs: deleted ⇒ inactive, reason ⇔ deleted);
      nothing of it is removed. `deleteTenantAction` / `restoreTenantAction`
      (a restored store comes back disabled); Tenants → Deleted lists them.
      Every ADMIN list of stores filters `deleted_at IS NULL` (staff screens
      already require `is_active`). Never hard-delete a tenant —
      `delete_tenant_cascade` is a bare DELETE the guards would refuse.
    - Dashboard revenue counts ONLY `active` subscriptions; trials are shown
      apart, never as revenue (`revenueSummary`, `src/lib/admin/dashboard.ts`).
    - Landing pages list platform / one shop's public links; a shop's own
      store pages are NEVER stored — `shopPublicPages()` reads them from the
      shop's settings. The category list is also a CHECK in 0173.
    - Announcements reach staff as a banner (above every page) + the bell +
      `/announcements`, all from ONE `AnnouncementsProvider` loaded in the
      staff layout. Targeting / timing / language live in
      `src/lib/announcements/model.ts` (tested); its lists are CHECKs in 0173.
      EN required, ES optional (blank = English shown).
    - Sol Pawn's contact is `platform_settings` 'contact', read ONLY through
      `getPlatformContact()` (/terms, /privacy, /no-tenant, letters).
      **Sol's marketing is ONE site, soljewelrysuite.com (Tocoloro)** (Eddy,
      2026-12-17): the app's own landing page is gone (`/` signed out →
      there) and solpawn.com is retired — `retiredHostRedirect`
      (`src/lib/marketing/retired-host.ts`, first thing in the proxy): home →
      soljewelrysuite.com, any other path → the same path on the app. Never
      type plan prices into a page again.
      Never type Sol Pawn's email or phone in a page again.
      **The address is kept in PARTS** (Eddy, 2026-12-17: the one-line
      address printed cut off on the label): street, street2, city, state
      (2 letters), postal (ZIP / ZIP+4) — `platformContactSchema`. `address`
      is never typed: `withAddressText` builds it on save and on read; an
      address saved before the parts is split by `addressPartsFromText`
      (commas / line breaks) or left in street. Labels use `addressLines`
      (street + suite, then "City, ST ZIP"); the contact API sends the parts.
      **Sol's marketing websites read it too** (channel T-15; Eddy,
      2026-12-17: private, not public): `GET /api/tocoloro/v1/contact`,
      `Authorization: Bearer solc_…` — the ONE key made on Admin > Contact
      (`makeContactApiKeyAction`; only its SHA-256 + last 4 are kept in
      `platform_settings` 'contact_api'; shown once; a new one replaces it).
      Read-only, `private, no-store`, 401 without the key, 500 on a failed
      read (never an empty contact). The body is `contactApiBody`
      (`src/lib/platform/contact-api.ts`, tested): company, phone, email,
      address (parts + `address_text`), whatsapp, website, social;
      `hours` is always null (Sol keeps none). Tocoloro holds the key as
      SOL_PLATFORM_API_KEY on ITS Vercel — never in the channel.
    - /terms and /privacy (public, EN + ES, `?lang=`) come from
      `platform_settings` 'legal_pages' merged over `DEFAULT_LEGAL_CONTENT`
      (`src/lib/legal/content.ts`). The defaults are a starting point —
      counsel reviews before Sol Pawn relies on them.

51. **Several stores, one owner** (Eddy, 2026-12-01, modeled on Luna Azul's
    /portfolio). Decisions: each store has its OWN customer list (a customer
    can be brought over from a sister store — a COPY, never a move); pawn
    tickets and layaways belong to their store only; only the superadmin
    adds a store; pricing per location is undecided.
    - A person's role at a shop is `resolveTenantRole()`
      (`src/lib/supabase/tenant-role.ts`): their own membership, else
      'chain_admin' when they are chain_admin at the shop's HQ. getCtx, the
      proxy and switchTenantAction all use it — never read only direct
      membership again (a chain owner was sent to /no-tenant in a branch).
    - `/all-stores` is for 2+ stores (owner / manager memberships, or
      chain_admin at an HQ = all its active branches; the HQ row is not a
      store). The store list is `loadPortfolioScope(userId)` from the
      caller's OWN memberships — never the active-store cookie (Eddy,
      2026-12-04: keep it; a store outside the chain you have open still
      shows there — don't narrow it to the chain) — and only
      those ids are queried (admin client after that). Each store's
      numbers use ITS timezone and page past 1,000 rows (`loadStoreSnapshot`,
      `src/lib/portfolio/`).
    - "Stores side by side" is `/reports/cross-shop` (+ CSV / PDF): the same
      store list, the chosen dates in each store's timezone, and the
      same-length period before (`priorRange`, `change` in
      `src/lib/portfolio/compare.ts`). /all-stores and this report count
      through ONE set of queries (`src/lib/portfolio/queries.ts`) — never a
      second way to add up sales, interest, pawns or principal out.
    - **Bring a customer over from a sister store** (patches/0174). A sister
      store = another ACTIVE branch of the SAME chain (same
      `parent_tenant_id`, `chainSisterStores`; Eddy, 2026-12-02: "same chain
      only" — "same owner" made every shop the superadmin created everyone's
      sister; a standalone store has none) with
      `settings.sister_customer_sharing` ON at BOTH stores (Settings >
      General, owner / chain_admin, off by default). Offered when a scanned
      ID is not on file (CustomerPicker's no-match dialog) and on New
      customer (after a scan, or "Find in my other stores"). It is a COPY:
      only `SISTER_COPY_FIELDS` + the ID scan images
      (`src/lib/customers/sister-store.ts`, tested) — never history, notes,
      store credit, loyalty, text consent (starts not_asked, rule 39),
      portal login or the banned flag (a ban there is SHOWN, not copied).
      Everything goes through `copyCustomerFromSister` /
      `findSisterMatches` (`sister-store-server.ts`), which work out the
      sister stores again on every call — never take a store id from the
      browser on trust. Every copy = a `customer_store_copies` row
      (append-only, RLS on, NO policy) + an audit row.
    - **A single store becomes a chain ONLY through
      `tenant_convert_to_chain()`** (patches/0175, Admin > Tenants > "Make a
      chain", superadmin): one transaction — a new chain_hq (contact,
      modules, police format, timezone, jurisdiction copied), the store moved
      under it as a 'shop' with NOTHING else changed (id, history, numbers,
      settings, LeadsOnline login, subscription), its active owners made
      chain_admin at the HQ (they keep owner at the store), audit on both.
      Never flip tenant_type / parent_tenant_id by hand. "Add a branch" on
      an HQ opens New tenant with the HQ picked; the multi_shop plan gate
      reads the HQ's plan, and a branch above the plan's locations is an
      extra location (rule 76, `changeLocationsWithBilling`).
    - **A branch's setup is copied ONLY through `tenant_copy_setup()`**
      (patches/0176, Admin > Tenants > "Copy setup from…" on a branch,
      superadmin): both stores branches of the SAME chain; one transaction;
      matching rows updated, others added, nothing deleted. Settings copy an
      EXPLICIT column list (`v_cols`) — a new settings column is NOT copied
      until added there, and never add an account / login / place-specific
      column (LeadsOnline, Twilio, Stripe / reader / tips, Resend, Zelle
      recipient, Google, sister sharing) or default_tax_rate (trigger-owned).
      Also copied: loan rates, tax lines, layaway terms, tag layouts, repair
      stages, bench materials (no balances), vendors, metal adjustments, pawn
      categories (parents first), message templates, automatic messages,
      the Sales CRM's automatic follow-up settings (`clienteling_rules`, by
      rule key) and ready-made messages (`clienteling_snippets`, by title,
      case and spaces ignored; a removed one never) — patches/0251.
      Variables in that function are v_src / v_dst — a one-letter name
      collides with a table alias (SQL is case-insensitive).

52. **Which links a store's side menu shows is set per store, in the
    admin** (patches/0178; Eddy, 2026-12-02). Admin > Tenants > Menu
    (`/admin/tenants/<id>/menu`, superadmin): tick the links that store
    shows. `tenants.menu_hidden_links` holds the UNTICKED ones (so a new
    link shows everywhere until someone unticks it); unticking a group's
    own row hides everything under it. The list of links is `MENU_LINKS`
    in `src/lib/nav/menu-links.ts` — **a link added to the Sidebar must be
    added there too** (its test reads the Sidebar's source and fails when
    they differ). Display ONLY, never a permission: the module switches,
    the roles and RLS stay the gates and a hidden page still opens from
    its address. Written only by `saveTenantMenuAction`
    (`cleanHiddenLinks` keeps known keys); not copied by
    `tenant_copy_setup`.
    - **The page is a WYSIWYG editor** (patches/0179; Eddy, 2026-12-02: "so
      when I need something changed I don't have to ask"): drag / arrows /
      "Move to" (into or out of any group), dividers, rename EN + ES, next to
      the REAL Sidebar drawn from the layout being edited (`preview` prop,
      role + language pickers). `tenants.menu_layout` (NULL = default) holds
      order / groups / dividers / labels; everything about it is
      `src/lib/nav/menu-layout.ts` (tested): `resolveMenuLayout` on every
      read (drops junk, puts back any link added to the program since, at
      its default place), `cleanMenuLayout` before every save (NULL when it
      equals the default). The Sidebar takes WHAT a link is (label, icon,
      who sees it) from its own `defs` and WHERE it sits from `menuRows()` —
      never put order back into the Sidebar; a new link's default place is
      its spot in MENU_LINKS. "All stores" stays first and "View inventory"
      stays under Inventory; neither is per store. The one editor is
      `src/components/admin/MenuEditor.tsx`.
    - **The Settings page's cards are set the same way** (patches/0230; Eddy,
      2026-12-10). Below the menu editor (store page and store type page):
      `SettingsCardsEditor`, a Show box per card. `tenants` /
      `store_types.settings_hidden_cards` hold the UNTICKED keys; a store
      with a type shows the TYPE's (`loadStoreMenu` returns `hiddenCards`),
      leaving a type copies them. The list is `SETTINGS_CARDS`
      (`src/lib/settings/hub-cards.ts`), each key = the card's `card="…"` on
      the Settings page — **a card added to the Settings page is added there
      too** (hub-cards.test.ts reads the page and fails otherwise); its icon
      lives once in `SETTINGS_CARD_ICON`. Display only, like the menu.
    - **Store types** (patches/0180; Eddy, 2026-12-02: "a store type called
      tiktoker … in the future it also changes other features"). Admin >
      Store types: `store_types` (name, description, `menu_hidden_links`,
      `menu_layout`; soft delete, refused while a store has it) — platform
      data, RLS on with NO policy, service role after the guard. A store's
      `tenants.store_type_id` makes its menu the TYPE's, LIVE (edit the type
      once, every store of it changes); taking a store off its type copies
      the type's menu into the store's own columns. Which menu a store shows
      is ONLY `loadStoreMenu()` (`src/lib/nav/store-menu-server.ts`) — staff
      layout and admin page. A new per-type feature goes on `store_types`
      and is read the same way; it is never a permission unless Eddy says
      so.
    - **A store type per Sol plan** (patches/0292; Eddy, 2026-12-17: "the store
      type connected to the billing type"). `subscription_plans.store_type_id`
      (Admin > Store types → a type → "Sol plans that use this type",
      `setPlanStoreTypeAction`) and `tenants.store_type_follows_plan`: a
      store that follows gets its plan's type from
      `tenant_apply_plan_store_type()` — the ONE writer, run by triggers when
      the subscription's plan changes or a plan's type changes (errors are
      WARNINGs: a menu never blocks billing). Picking a type by hand
      (`setTenantStoreTypeAction`) turns following OFF; "Follow its plan"
      (`followPlanStoreTypeAction`) turns it back on. A store with no
      subscription (the comp house stores) keeps what it has. Six types named
      after the plans exist; a type a plan uses cannot be deleted. Still
      display only — modules stay the `tenants.has_*` switches (rule 76).

53. **Rules the 2026-12-02 code check left behind** (patches/0177).
    - **A function is locked with `REVOKE ALL … FROM PUBLIC, anon,
      authenticated`, never `FROM PUBLIC` alone.** Supabase grants EXECUTE
      on every new function to `anon` and `authenticated` BY NAME, so
      "FROM PUBLIC" took nothing away: `get_tenant_secret`,
      `delete_tenant_cascade` and `create_tenant_with_owner` answered the
      public key until 0177. A SECURITY DEFINER function that a signed-in
      user must be able to call checks the caller INSIDE
      (`next_tenant_counter`: `auth.uid() IS NULL OR my_is_staff(tenant)`).
    - **`settings` is readable only by an owner / chain admin through RLS**
      (patches/0019). Read through a manager's or clerk's client the row is
      simply not there — no error. A value every staff member needs is read
      with the service role AFTER the guard (`loadTenantRules` does). Never
      trust `ctx.supabase.from('settings')` on a screen a clerk opens.
    - **`?next=` goes through `safeNextPath()`** (`src/lib/auth/safe-next.ts`)
      on every page that reads it.
    - **A read whose emptiness changes money or deletes something is
      checked.** `loadTenantRules`, the ID-file purge, the customer delete
      gate and the buy-hold cron throw / skip on a failed read; they never
      treat it as "nothing found".
    - **Text typed by a person never goes raw into a PostgREST `.or()` /
      `.ilike()` string or a CSV cell** (`escapeIlikeLiteral`,
      `catalogSearchLiteral`, `csvSafeText`).
    - **A word search or a count over a big table is slow through a staff
      sign-in** (patches/0303; Eddy, 2026-12-17: the pawn list): the row checks
      run on EVERY row, and `ilike` is not leakproof, so under RLS Postgres
      never uses the trigram indexes (customers first / last name + phone,
      loans.ticket_number). A list screen that searches or counts reads with the
      service role AFTER `requireStaff` and filters `tenant_id` itself, like
      the pawn list (0.47 s → 3 ms per name search, 0.33 s → 2 ms per count).
    - Next.js is pinned to an exact version: upgrade it by name
      (`npm install --save-exact next@x eslint-config-next@x`); `npm audit
      fix` alone leaves it.
54. **A shop on its OWN Stripe account takes card AND online payments there**
    (patches/0183; Eddy, 2026-12-02: "Eddy's Jewelers has its own Stripe
    account"). `settings.stripe_charge_mode = 'own_key'` (Settings → Card
    reader, owner): the key is checked with Stripe and kept in Vault, its
    account id goes in `settings.stripe_own_account_id`, and saving it
    CREATES Sol Pawn's webhook endpoint on that account
    (`setupOwnWebhook`, `src/lib/stripe/online.ts`) → URL
    `/api/stripe/webhook/shop/<tenant_id>`, signing secret = the tenant's
    Vault `stripe_webhook_secret`, id in `settings.stripe_own_webhook_endpoint_id`.
    - Every online Checkout (payoff / layaway links, website store, live sale)
      gets its account from ONE resolver, `onlineStripe()` — never look up
      `tenant_billing_settings.stripe_account_id` for a payment again. No
      endpoint = online payments OFF (`onlineStripeReady`): a payment nobody
      would record is never offered. Link rows and online orders record
      `chargeAccountId`.
    - Two receivers, ONE set of handlers (`src/lib/stripe/webhook-events.ts`,
      `processStripeEvent(event, origin)`): the platform's Connect route takes
      the origin from `event.account`; the shop route from its URL + the saved
      account id (and ignores events for a connected account). Every trust
      rule — our row, same account, exact amount — is the same for both.
    - Switching a shop to another mode keeps its endpoint: a payment already
      open on its account is still recorded.
    - Connect (Express under the Sol Pawn platform) stays for shops without
      their own account; it needs `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`
      on Vercel.
    - **Every Stripe call sends ONE API version, `STRIPE_API_VERSION`**
      (`src/lib/stripe/http.ts`, `2026-11-18.endive`), and every webhook
      endpoint we create carries it (Eddy, 2026-12-02: a new account defaulted
      to endive and refused `payment_method_types`). On endive a payment
      lists `allowed_payment_method_types` (reader `card_present`, Checkout
      `card` — card only). Upgrading = read Stripe's changelog from this
      version on, change the calls, bump the constant, then "Set up again"
      each shop's endpoint (Settings > Card reader).

55. **The card reader takes pawn and layaway payments too — booked only once
    the card is approved** (patches/0184; Eddy, 2026-12-02). Record payment
    (ticket page + list) and the layaway's Add payment offer Card reader /
    Card machine. The ticket's own action prices the payment first
    (`startPaymentOnReaderAction` → `planPayment`;
    `startLayawayPaymentOnReaderAction` → active + balance) and only then
    sends it: `startTicketReaderCharge` writes a PENDING `reader_charges` row
    (the request) — NOTHING is on the ticket yet.
    - Approved → the counter's status check OR the `payment_intent.succeeded`
      webhook, whichever is first, CLAIMS the row (pending → booking, one
      conditional UPDATE) and books it through the normal path — pawn:
      `planPayment` → `commitPayment` again (rule 25); layaway:
      `layaway_add_payment` as a succeeded card + `afterLayawayPayment`
      (rule 46). All in `src/lib/pos/reader-charges-server.ts`.
    - The card must be charged EXACTLY the payment (`chargeMatchesPayment`, no
      tip — ticket payments skip the tip screen). Charged but not bookable
      (ticket changed, layaway paid off, amount mismatch) → `not_booked` +
      a `stripe_payment_needs_refund` audit row; staff record it or refund it.
    - `reader_charges`: RLS on, NO policy, service role after the guard
      (status / cancel guard the role in the ACTIVE shop, then read the row
      filtered to it). Money and target are frozen by trigger; no delete.
    - **Layaway Pay together uses the reader too** (patches/0185): ONE card
      charge for the visit, kind `layaway_group_payment` (customer_id +
      request lines), booked by `layaway_add_payments(… p_stripe_pi)` — the
      PaymentIntent is on every payment of the visit — + `afterLayawayGroupPayment`
      (shared with the counter). `startPayTogetherOnReaderAction` checks every
      layaway first (this customer's, active, not over its balance).
    - **Pawn Pay together uses the reader too** (patches/0186): kind
      `loan_group_payment` (customer_id + lines); `startPayTogetherOnReaderAction`
      prices every ticket first; booked by `payLoansTogether`
      (`src/lib/pawn/payment-commit.ts`, the same function the counter's
      `recordPaymentsAction` uses — plan all, then commit with one group id).
    - **A NEW layaway's down payment takes the reader too** (Eddy, 2026-12-04:
      "on a new layaway it won't send to the credit card terminal"). New
      sale's layaway popup: Card → Card reader / Card machine, and Split →
      "rest on the card reader". `createLayawayInternal` (`down_on_reader`)
      checks the reader + Stripe FIRST, writes the layaway with only the
      other tenders, and answers `reader: { layawayId, amount }`; the popup
      then charges that through `startLayawayPaymentOnReaderAction` (kind
      `layaway_payment`, booked only once approved) and ends on the layaway
      page whatever the card did — never back on the form (a second submit
      would open a second layaway). A declined card leaves the layaway open
      without that down payment; it is taken on the layaway page.
    - Stripe's description of a pawn charge is JUST the ticket number(s)
      ("15657", "15657, 15660") — Eddy, 2026-12-02. Sales / layaways keep
      their words.

56. **What a person can do is a PERMISSION, never a role list** (patches/0191;
    Eddy, 2026-12-03, modeled on Luna Azul's role tree + per-person extras).
    - The list of permissions is `PERMISSIONS` in
      `src/lib/permissions/catalog.ts` (code, not the DB): key `group.action`,
      its group (the tree's parent row), `defaults` (base roles that start
      with it = who could do it before 0191) and `grant`: 'any' (every staff
      base role may be given it) or 'manager' (setup tables whose RLS lets only
      owner + manager write — settings.*). Owner / chain_admin have every key.
      Owner-only powers (general settings, logo, integrations, billing, the
      team, roles) are NOT keys and stay owner checks.
    - Check with `requirePermission(tenantId, key)` / `hasPermission()`
      (`src/lib/supabase/guards.ts`), `ctx.can(key)` on a page, `useCan()` in
      the browser (display only). Never add a new `X_ROLES = [...]` list for a
      power: add a key (`since: CATALOG_VERSION + 1`, bump `CATALOG_VERSION`,
      label in en.ts AND es.ts `t.permissions.keys` — the test fails without).
    - A shop's roles: `shop_roles` (RLS on, NO policy; written by Settings >
      Roles, owner / chain_admin). The four standard roles are the catalog
      defaults until edited (`standard_base` row). A role is BUILT ON a base
      role — the person's `user_tenants.role`, which every RLS policy still
      reads; a trigger keeps `shop_role_id` on the same shop and base.
      `user_tenants.extra_permissions` = keys given to ONE person (Team >
      "What they can do"). Every read cleans keys the base role may not hold
      (`effectivePermissions`); every change is audited (`shop_role_save`,
      `shop_role_delete`, `member_extras`).
    - A role saved under an older catalog gets each newer key at its default
      (`roleKeys`), so a new feature reaches every shop without re-saving.
    - **A role also says which side-menu links it sees** (patches/0203; Eddy,
      2026-12-04: "I don't want Blanca to see System tools").
      `shop_roles.menu_hidden_links` = the UNTICKED keys of MENU_LINKS (a
      group's own key hides the group), set on Settings > Roles → Side menu
      (`RoleMenuTree`, offered out of the store's own menu by `roleMenuBlocks`,
      `src/lib/nav/role-menu.ts`). The staff layout adds `roleMenuHidden()` to
      the store's hidden links; owner / chain_admin have no shop role and see
      the store's menu. Display only, like rule 52 — the permission keys stay
      the gate for what a page lets a person do.
    - Changing the shop's metal pay / sell rates on Spot prices is
      `inventory.spot_rates` (catalog 17, managers by default; the rates set
      what a buy pays and Sell metal charges). Seeing the page stays
      `tools.spot_prices`.
    - **Every System tools page has a key** (catalog 4, Eddy 2026-12-04):
      `tools.calculators`, `tools.game`, `tools.spot_prices` (every staff
      role by default), `buys.sell_metal` (split off `buys.write`, same
      defaults), and the Appraisals pages now check `appraisals.use`. A new
      System tools page gets its own key the same way.
    - **EVERY new feature says WHO can do it** (Eddy, 2026-12-03: "everything
      now needs a role, like … who can cancel a layaway"). Before building an
      action, decide its permission: reuse the key that already covers it
      (e.g. moving layaway payments = 'pos.layaway_cancel') or add a new one
      with sensible defaults (who could do it if roles were fixed). The server
      action checks it with `requirePermission`, the screen hides the button
      with `ctx.can` / `useCan`, and the report back to Eddy names the
      permission and who has it by default. No new action ships without one.

57. **The store's data belongs to the store** (patches/0201-0202; Eddy,
    2026-12-04, modeled on Luna Azul's Settings → Data — but NOTHING is ever
    purged here, rules 2 / 13). Settings → Data (owner / chain_admin, not a
    permission key) makes ONE ZIP of everything: a CSV per table and every
    file, built by `src/lib/data-export/` (`runExport`, started with
    `after()`, the cron `/api/cron/data-exports` every 10 min as backstop:
    fails a run stuck > 20 min, runs the oldest queued). Disabling a store
    (Admin) queues one (`store_closed`); the superadmin downloads it on the
    store's Data tab and hands it over.
    - The tables come from `data_export_tables()` (every public table with
      tenant_id — a new table is exported without being listed), paged by
      `data_export_page()` in its primary key order, 1,000 rows a page (the
      API cap: a bigger page looks short and stops the table at 1,000 —
      the 2026-12-04 bug). Files: every bucket under `<tenant>/` but
      `data-exports`.
    - Left out (`spec.ts`, tested): `EXCLUDED_TABLES` (secrets, PINs, Sol
      Pawn's billing, public-link tokens, the jobs) and secret-looking
      columns + the settings logins of outside services. A new secret table
      or column goes on that list in the same change.
    - One open job per store (unique index); `data_export_jobs` RLS on, NO
      policy; private bucket `data-exports`; download = 1-hour signed URL made
      on click, audited (`data_export_downloaded`).
    - Eddy's Jewelers' full export: ~161k records, ~13 MB, ~93 s. Vercel
      gives it 300 s — when a shop grows past that, split the job.

58. **Staff notes on a layaway, pawn ticket, sale or repair ticket live in
    `record_notes`** (patches/0206-0207; Eddy, 2026-12-07). One row per note
    (record_kind 'layaway' | 'loan' | 'sale' | 'repair' + record_id, body
    ≤ 2,000, who + when) — on a repair ticket it REPLACED the old one-line
    note field (old notes stay on the ticket's Activity timeline) —
    NEVER a column or an event on the record: a sale locks, a printed ticket
    freezes (rule 14), loan_events feed every payoff (rule 23). Append-only
    (trigger): never edited or deleted, only REMOVED once (deleted_at /
    deleted_by). RLS on, NO policy: read with `loadRecordNotes`
    (`src/lib/notes/server.ts`), written by `addRecordNoteAction` /
    `removeRecordNoteAction` (`src/app/(staff)/record-notes-actions.ts`),
    which check the record is in the shop (has_pawn for a loan, has_repair
    for a repair ticket).
    Permissions: `customers.record_notes` (write; manager + clerk + tech) and
    `customers.record_notes_remove` (anyone's; manager) — a person may always
    remove their own. The section is ONE component, `RecordNotes` →
    `RecordNotesPanel` (`src/components/notes/`): a new record type adds a
    kind (CHECK + RECORD_KINDS + recordInShop / recordPath), never a copy.
    Staff only — never on a customer page, receipt or ticket.

59. **A void's reason may be optional — decided in ONE place** (patches/0208;
    Eddy, 2026-12-08). `settings.void_reason_required` (Settings > General,
    owner / chain_admin, default ON) and, while it is on, the permission
    `settings.void_without_reason` (owner / chain_admin always; managers when
    given). Everything is in `src/lib/voids/`: a FormData void calls
    `fillVoidReason(formData)` FIRST (an empty reason becomes `VOID_NO_REASON`,
    "No reason given", so the schemas and the database's own reason checks
    still see one); other voids use `voidReasonOrDefault(text, await
    voidReasonOptionalAt(tenantId))`; a delete passes the same flag to
    `parseDeleteReason` and keeps `deleted_reason` NULL. The dialog uses
    `useVoidReasonOptional()` + `voidReasonReady(text, optional, min)` — a
    reason that IS typed still meets the minimum. A NEW void / cancel / delete
    screen does the same. Not for corrections the law wants explained (gun
    log, rule 43).

60. **A supplier's catalog is NOT inventory** (patches/0217; Eddy,
    2026-12-09, the Quality Gold brief in Downloads). Inventory > Supplier
    catalog (`/inventory/supplier-catalog`, permission
    `inventory.supplier_catalog`, managers by default).
    - `supplier_connections` = a store's account with one supplier, tied to
      its `vendors` row (rule 38): account number, `markup_pct` (customer
      price = cost + markup, `customerPrice()` in
      `src/lib/supplier-catalog/pricing.ts`, never stored), the saved
      `column_map`. The data is licensed to the STORE: never shared across
      tenants unless the supplier agrees in writing.
    - `supplier_catalog_items` (one per connection + style number) and
      `supplier_catalog_imports` (one per file). All three: RLS on, NO policy
      — service role after the permission check (`supplierContext`).
      Written ONLY by `supplier_catalog_import_start` → `supplier_catalog_load`
      (batches ≤ 5,000, upsert, counts new / updated / cost changes) →
      `supplier_catalog_import_finish` (a FULL file marks what it did not
      list `discontinued_at`; a failed run changes nothing more). Read with
      `supplier_catalog_search` / `supplier_catalog_counts` — 200,000+ rows:
      never read whole lists through the API.
    - The importer is generic (CSV / Excel, read in a worker; columns matched
      on screen, guessed by `guessMapping`, saved per connection). The server
      checks every batch again with `mapSupplierRows`
      (`src/lib/supplier-catalog/fields.ts`, tested). The real Quality Gold
      column layout is NOT known yet — map it when their file arrives.
    - In the CATALOG images are links (the screen asks Quality Gold's image
      server for a small size, `?w=300&h=300`; the saved link stays plain).
      When a catalog item becomes a PIECE (Add to inventory, or received by
      item number) its pictures are COPIED into the piece's own photos (Eddy,
      2026-12-09: "the pictures didn't get imported") by
      `copySupplierPictures` (`copy-images-server.ts`): only hosts
      `copyableImageUrl` allows (images.jewelers.services — the server never
      fetches a typed link elsewhere), 1000 px, JPG / PNG / WebP under
      MAX_PHOTO_BYTES, at most 6, first = main photo, same bucket / path /
      row as an uploaded photo. In Receiving the pictures ride on the GROUP
      (`imageUrls`) and go to every piece of its receipt line (lines keep the
      groups' order in `position`).
    - **One item at a time from Quality Gold's PUBLIC page** (patches/0218;
      Eddy, 2026-12-09, changing his own brief: "I did it from the open page
      without being logged in"). "Add one item": the clerk types the style
      number from the book → "Fill from Quality Gold" → `lookupQgoldPublic`
      (`src/lib/supplier-catalog/qgold-public.ts`) makes the SAME two
      requests the open qgold.com page makes for a visitor (`ps/<style>`,
      then `pd/<name>/<style>` on jewelers.services) — no cookie, no login,
      no account data — and `qgoldItemFromDetail` (qgold-parse.ts, tested on
      the captured answer) fills the form. Nothing is saved until Save
      (`supplier_catalog_item_save`). The public page has NO dealer cost:
      the clerk types it from the book. Never call it in a loop, for a list,
      or logged in — the whole catalog still comes from Quality Gold's file.
    - A catalog item becomes inventory only as a piece the store HOLDS — never
      copy the catalog into `inventory_items`. Two ways (Eddy, 2026-12-09),
      both from `src/lib/supplier-catalog/to-inventory.ts` (tested):
      Look up → **Add to inventory** (`addCatalogItemToInventoryAction`: ONE
      piece, cost required, checked by `inventoryItemCreateSchema` like New
      item, inserted with the clerk's client; brand = supplier, model = style),
      and Receive inventory → **Add by item number**
      (`receivingItemByNumberAction`, 'inventory.receiving': the store's
      catalog first, else ONE item from Quality Gold's public page → one
      per-piece group the clerk checks; the receipt prices it again, rule 38,
      and it goes on the vendor's bill). Not in the data export
      (`EXCLUDED_TABLES`), not copied by `tenant_copy_setup`.
    - **Vendor stock comes in as New** (Eddy, 2026-12-10): Add to inventory
      sends `condition: 'new'`; a receipt piece with no condition gets 'new'
      from the trigger `inventory_receipt_piece_condition` (patches/0223).

61. **Customer alerts: a message on the customer that comes up when the
    customer is picked — and a blocking one stops the transaction until
    someone allowed overrides it** (patches/0222; Eddy, 2026-12-10).
    - `customer_alerts` (body, `blocks`, `applies_to` ⊆ pawn | buy | layaway |
      sale | repair — `ALERT_KINDS` in `src/lib/customers/alerts.ts` AND a
      CHECK in 0222, change both). Append-only: never edited, REMOVED once;
      a merge moves them to the kept customer (trigger on
      customers.merged_into_id). The ban (`is_banned`) counts as a blocking
      alert on EVERY kind — it is no longer a hard refusal in `intakeGate`
      (OFAC still is, and is never overridable).
    - Permissions: `customers.alerts` (add; manager + clerk + tech),
      `customers.alerts_remove` (manager), `customers.alert_override`
      (manager). The ban takes the same two: banning needs
      `customers.alerts`, LIFTING a ban `customers.alerts_remove`
      (`banCustomerAction`, 2026-12-14 — any staff member could lift one). Customer page → Alerts (`CustomerAlertsPanel`).
    - `CustomerPicker alertKind=…` brings up `CustomerAlertDialog` when the
      picked customer has alerts for that kind (New sale passes
      ['sale','layaway']); a picker with an alertKind also finds banned
      customers. Override = the person signed in with the key, or someone
      with the key typing their counter PIN (`matchPin`) on the clerk's
      screen → a `customer_alert_overrides` row per blocked kind (who asked,
      who approved, why, which alerts). RLS on, NO policy on both tables.
    - **Every server action that writes a pawn, buy, layaway, sale or repair
      ticket for a customer calls `customerAlertGate`** (alerts-server.ts)
      before it writes and `markOverrideUsed` after: blocked unless an
      unused override asked by THAT person for that customer + kind, under
      30 minutes old, covers every alert blocking now (`overrideCovers`,
      tested). The form carries nothing. A new transaction screen does both.
    - **Chain warnings** (patches/0224; Eddy, 2026-12-10: Luna Azul's
      multi-agency warning, "same chain only"). A store of a chain files a
      warning about its customer ('customers.chain_flag', manager): reason +
      identity frozen and normalized (`src/lib/customers/chain-flags.ts`,
      tested: ID upper-case no spaces/dashes, phone's last 10 digits, email
      lower-case). The chain's **chain_admin** (their role at the active
      store) or the superadmin approves / rejects / revokes it and decides
      review requests on `/customers/chain-warnings` — a chain power, not a
      key. APPROVED = a blocking alert on every kind at every store of the
      SAME chain (`parent_tenant_id`, `chainOf`) whose customer matches by ID,
      either phone or email — never by name; `loadCustomerAlerts` adds it
      (`chain` set, its id = the flag's, never removable from the store). A
      store marks it seen (`chain_customer_flag_acks`) or asks for a review
      (one open per store). The filing never changes; status moves only
      pending → approved | rejected, approved → revoked (trigger). The three
      tables: RLS on, NO policy, service role after the check
      (`chain-flags-server.ts`); a store sees another store's customer ONLY
      as an approved flag's frozen identity + reason.

62. **The inventory list is one row per ITEM** (patches/0223; Eddy,
    2026-12-10: "not one per piece"). `inventory_items.same_item_key`
    (generated: brand + model, else description, lowercased) is computed by
    `inventory_same_item_key(brand, model, description)` (patches/0248) —
    that function is the ONE definition of "the same item" (the grouping,
    "Qty available" and the Sales CRM wish list all use it); never write its
    expression anywhere else. It keeps its default EXECUTE grant (an
    exception to rule 53): every inventory writer, a clerk's own sign-in
    included, computes the column. **Changing that function is not enough:**
    CREATE OR REPLACE does not recompute the STORED keys — the same patch
    runs `ALTER TABLE inventory_items ALTER COLUMN same_item_key SET
    EXPRESSION AS (inventory_same_item_key(brand, model, description))`
    again (as 0248 did), and a wish's `item_key` is frozen, so say what
    happens to open wishes. **Keys hold `"` and `\`** (`d:20" cuban link`):
    never send them through PostgREST `.in()` (postgrest-js does not escape
    them — a silent mismatch or a 400). Pieces by key =
    `inventory_available_by_item_keys(p_tenant, p_keys[])` (patches/0250,
    SECURITY INVOKER, `.select(…).order('id').range()` like a table).
    `inventory_list_groups()` (SECURITY INVOKER) applies the list's
    filters + search and returns each item's newest matching piece; the
    search words go to it as `inventoryWordSpecs` — the same `wordSpec` the
    per-piece PostgREST filter is built from: change one, the SQL follows.
    "N pieces" opens `?item=<key>`, "Every piece" is `?pieces=1`.
    The **Online** badge (Eddy, 2026-12-14) = the piece is in
    `public_catalog_items`, the online store's own allowlist — the list asks
    the view (a row per item: any available piece of it) and never repeats
    its rule in TS; the item page's "Online store" link asks it the same way.
    The **Online** filter (`?online=1`, patches/0240) asks it too: the
    per-piece list through the computed field `on_online_store`
    (`.eq('on_online_store', true)`), the grouped list through
    `inventory_list_groups(… p_online)`. Offered only where the store has
    something online.

63. **A sign-in is a row in `auth.sessions`; ending one = deleting it**
    (patches/0225; Eddy, 2026-12-10, modeled on Luna Azul's single device).
    The auth server then refuses that sign-in at once and its refresh token
    is gone (tested 2026-12-10). Everything goes through
    `src/lib/auth/sign-in-devices-server.ts` → `sessions_end` /
    `sessions_list` / `session_status` (service role, after the check).
    Every ended sign-in gets a `session_ends` row saying why (other_device |
    everywhere | by_owner | deactivated; RLS on, NO policy).
    - **One device per person**: `settings.one_device_sign_in` (Team, owner;
      off by default), exception per person `user_tenants.several_devices`
      (employee page). The trigger `sessions_one_device` AFTER INSERT on
      auth.sessions ends the person's other sign-ins — every way of signing
      in, Switch clerk included. Never the superadmin. The trigger turns ANY
      error into a warning: it must never block a sign-in.
    - **Sign out everywhere**: yourself (My sign-in, employee page); someone
      else = owner / chain_admin on their employee page, never a person who
      also works at another shop (`onlyMemberHere`). Deactivate ends the
      sign-ins of a person who is staff nowhere else.
    - A screen left open finds out through `SessionWatcher` (staff layout,
      30 s + focus) asking `/api/auth/sign-in-status` — an /api route because
      the proxy redirects any page request of an ended sign-in; the proxy then
      sends `/login?ended=gone`, the watcher `?ended=<reason>`.
    - The server Supabase client forwards the browser's User-Agent and
      X-Forwarded-For, so a sign-in made on the server (sign-in link,
      username, Switch clerk) is named by the person's device, not "node".
      Switch clerk ends the leaving clerk's sign-in on that device, only
      after the new one worked. The smoke run signs itself out at the end.
    - **Login history is written by the database** (patches/0232, Admin >
      Login history, superadmin): AFTER INSERT on auth.sessions →
      `login_events` (who, when, IP, device); AFTER DELETE → `ended_at` + the
      session_ends reason, else 'signed_out'. Both triggers swallow errors
      (never block a sign-in / sign-out). Never write it from a sign-in screen.
      RLS on, NO policy.

64. **A phone can be locked to Repair quick intake** (catalog 13, patches/0226;
    Eddy, 2026-12-10: "a user ... always logged in ... for the phone only for
    /repair/quick"). Permission `repair.quick_intake` opens quick intake alone;
    `repair.tickets` includes it — check through `QUICK_INTAKE_KEYS` /
    `mayQuickIntake` / `requireAnyPermission`, never one key.
    `user_tenants.quick_intake_only` (employee page, owner; never yourself, an
    owner or a chain admin) LOCKS a person: the proxy and the staff layout send
    every page to /repair/quick, `requireRoleInTenant` refuses, and getCtx /
    `permissionsAt` cut their permissions to QUICK_INTAKE_KEYS — all read in
    `resolveTenantAccess` (`src/lib/supabase/tenant-role.ts`). A new page or
    route outside the proxy's reach that is gated only by role must check
    `ctx.quickIntakeOnly` too.
    **To RLS a locked person is NOT staff** (patches/0228, Eddy 2026-12-10):
    my_tenant_ids / my_role_in_tenant / my_is_staff / my_is_owner skip a
    quick_intake_only row. `my_quick_intake_tenant_ids()` opens only what
    quick intake does with their own sign-in: read their shop's `tenants`
    row, INSERT a photo into `repair-photos/<shop>/intake/`, and
    `envelope_number_next`. The draft is written with the service role after
    the permission check (`insertQuickRepairIntake`). Anything new quick
    intake needs from the database goes the same way — never by making the
    person staff again. A CHECK keeps the lock off owner / chain_admin / client.
    Eddy's Jewelers: user `phone`, role "Phone intake".

65. **Help & updates: What's new + Report a problem** (patches/0229; Eddy,
    2026-12-10, modeled on Luna Azul's /support, built again here — rule 17).
    `/help` (side menu "Help & updates", every staff member; a gold dot while
    there is something new).
    - **What's new is code, not a table**: `WHATS_NEW` in
      `src/lib/help/whats-new.ts`, newest first, EN + ES, written for the
      people at the counter (no table names, no patch numbers). **A change the
      shop will notice adds an entry in the SAME commit.** ONLY features and
      benefits for the people who work in a store (Eddy, 2026-12-17): never
      Sol's own billing / plan rules (user limits, add-on prices, promotions)
      and never anything done in the Admin console. Those go in
      `ADMIN_UPDATES` (`src/lib/admin/admin-updates.ts`, EN + ES, Admin >
      Admin updates, `/admin/updates`) — a change is in ONE of the two lists
      (admin-updates.test.ts). Taking an entry out is safe:
      `unseenWhatsNewIds` treats a stored id that is gone by its date.
      **"Show to stores too"** on an admin update (Eddy, same day) puts it on
      every store's What's new, on top and marked New, with the same words:
      `platform_settings` 'whats_new_pushed' written ONLY by `setUpdatePushed`
      (`src/lib/help/whats-new-server.ts`, audited `admin_update_push`);
      what a store sees is ALWAYS `loadStoreWhatsNew()` (staff layout dot,
      Help page, the seen action) = `storeWhatsNew(pushed)`
      (`store-updates.ts`, tested) — never read `WHATS_NEW` alone on the
      store side again. `id` never changes;
      `profiles.whats_new_seen` = the newest id the person saw (set when the
      tab is opened).
    - **Report a problem** = permission `help.report_problem` (catalog 14,
      every staff role by default). `support_tickets` (what was reported is
      frozen by trigger; only status / unread flags / activity move, no
      delete), `support_ticket_messages` and `support_ticket_attachments`
      (append-only), private bucket `support-attachments`
      (`<tenant>/<ticket>/<uuid>.<ext>`, JPG / PNG / WebP ≤ 4 MB, shrunk in
      the browser, bytes checked on the server). All three: RLS on, NO policy
      — everything in `src/lib/help/tickets-server.ts`, called after the
      check. A person sees ONLY the tickets they filed; the superadmin sees
      all on Admin > Tickets (`/admin/tickets`), answers and sets the status.
      The category / severity / status lists are `src/lib/help/tickets.ts`
      AND CHECKs in 0229 — change both.
    - Emails (`sendPlatformEmail`, kind `support_ticket`): a new ticket or a
      reporter's reply → Sol Pawn's contact email (Admin > Contact); an answer
      → the reporter, EN + ES, never to a username-only (`.invalid`) email.
      A reply to a resolved ticket reopens it; a closed one takes no replies.
    - **The header's bug button** (`ReportProblemButton`, shown with
      `help.report_problem`): asks first, then takes ONE picture of the tab
      with the browser's own `getDisplayMedia` (no library; the person picks
      this tab and presses Share) and opens `/help?tab=report&r=…` with it
      attached and the page noted (`src/lib/help/pending-report.ts`, browser
      memory). Nothing is sent until the form's Send. A device that cannot
      capture (most phones) just opens the form. The smoke run's Chrome has
      `--auto-accept-this-tab-capture` for it.
    - **An answer shows as a banner** (`TicketAnswerBanner`, staff layout,
      from `unreadAnswers`) on every page for the person who filed it — only
      them — until they open it (`loadMyTicket` clears `reporter_unread` and
      the page calls router.refresh once: the staff frame is not redrawn on
      its own between pages).
    - **How-to videos** (patches/0233): `tutorial_videos` (topic, title /
      description EN + optional ES, the 11-char YouTube id, order, published;
      removed with deleted_at). Admin > How-to videos (`/admin/tutorials`,
      superadmin) adds / edits / hides; staff watch the published ones on
      `/help/videos` (menu "How-to videos", every staff member), played with
      youtube-nocookie only when pressed. Links are parsed by `youtubeId()`;
      the topic list is `TUTORIAL_TOPICS` (src/lib/help/tutorials.ts) AND a
      CHECK in 0233. RLS on, NO policy.

66. **Every scheduled job is logged; System health reads the log**
    (patches/0234; Eddy, 2026-12-10, "create your version" of Luna Azul's
    /admin/health). Each `src/app/api/cron/<job>/route.ts` exports
    `export const GET = withCronLog('<job>', handle)` (`src/lib/cron/log.ts`):
    a call with the cron secret is a `cron_runs` row (when, how long, HTTP
    status, short error); without it 401, never logged; a logging failure never
    breaks the job. **A new job: its folder, its vercel.json line, the
    withCronLog wrapper and a `CRON_JOBS` entry (`src/lib/health/jobs.ts`, how
    long it may go without a success) — jobs.test.ts fails otherwise.**
    - Admin > System health (`/admin/health`, superadmin): the checks in
      `src/lib/health/checks-server.ts` run live (database, email setup,
      failed emails / texts 24 h, late or failing jobs, failed return card
      refunds, reader charges not booked, LeadsOnline refusals, failed data
      exports, urgent tickets, Vercel if VERCEL_API_TOKEN / _PROJECT_ID /
      _TEAM_ID are set). A failed read is "unknown", never "ok".
    - `/api/cron/health-check` (9:30 UTC) keeps each checkup in `health_runs`
      and emails Sol Pawn's contact when one is critical through
      `sendOperatorEmail` (an email to the operator about no store: NOT in
      message_log, which is per store); it removes cron_runs older than 14
      days. Both tables: no tenant_id, RLS on, NO policy.

67. **The assistant answers from the user guides, reads with the person's own
    access, and never writes** (patches/0235; Eddy, 2026-12-10: "a chat bot
    like the one in luna azul but better", built again here — rule 17). The
    chat button in the staff header (`AssistantChat`, top right so it never
    covers a docked bottom bar) → `/api/ai/assistant` (rule 5), streaming
    lines of JSON. Everything is in `src/lib/assistant/`.
    - **What it knows is `docs/user-guides/*.md`** (format + rules in that
      folder's README), compiled by `scripts/build-assistant-kb.mjs`
      (`prebuild`; `npm run kb`) into `kb.generated.ts` (server only) and
      `routes.generated.ts` (the page list the browser checks links with) —
      both committed; `assistant.test.ts` fails when they are stale. **A
      change to a screen changes its guide in the same commit.**
      `guides.test.ts` keeps a guide honest: every **bold** phrase must be an
      English string of `en.ts`, every `backticked` text a real page, header
      lines valid. Never bold for emphasis in a guide.
    - **EVERY new feature, and every change to how a screen works, updates
      the assistant's files in the SAME commit** (Eddy, 2026-12-11: "every
      time a feature is created … update the assistant files"). A feature is
      not done, and is not reported to Eddy as done, until:
      1. its guide in `docs/user-guides/` says how to use it — a NEW guide for
         a new screen (header per the README: summary, keywords EN + ES,
         pages, module, permission), or the changed steps and "Common
         questions" in the existing one; what the change made untrue is
         REMOVED from every guide that says it (grep the guides for the
         button and the page);
      2. `npm run kb` was run and `kb.generated.ts` + `routes.generated.ts`
         are in the commit (`assistant.test.ts` fails when they are stale);
      3. a new kind of record staff will ask about has a lookup in
         `tools.ts` (the four rules below) — or the report says there is none;
      4. the What's new entry is written (rule 65).
      The report to Eddy names the guide that changed.
    - A guide's header says who gets it: `module` (rule 16), `permission`
      (any of the keys, rule 56), `owner`. The model sees only the index of
      the guides this person may read and picks what to read with the
      `read_guides` tool (no keyword scoring); the guide of the page they are
      on (`pages:`) is sent along. For a person whose screens are in Spanish
      every bold label is swapped for the app's own Spanish text
      (`spanishLabels`, from the two dictionaries — never a model
      translation).
    - **Lookups** (`tools.ts`): `search_records` IS the header search
      (`globalSearchAction`); `pawn_ticket` / `layaway` / `repair_ticket`
      read ONE record. All READ-ONLY, filtered to the active store, run with
      the PERSON'S OWN client (RLS as on the screens), offered only with the
      module and the screen's permission. The pawn payoff is
      `payoffFromLoan` + `chargeModelOf(rules)` (rule 18) — never a second
      way to figure it; a failed event read gives NO amount. A new lookup
      follows the same four rules. A tool that WRITES needs its own rule from
      Eddy first.
    - **It looks at the screen, and it may send ONE kind of thing: a problem
      report** (patches/0338; Eddy, 2026-12-19: a clerk could not save a
      repair ticket continued from a draft — no customer was picked — and the
      screen did not say so). The screen is read as TEXT in the browser, never
      a picture (no "share this tab" prompt, works on a phone, and it sees
      required / empty / refused fields and greyed-out buttons, even in a
      closed popup or step): `screenText()` (`screen-read.ts`, the page's
      `main` only, never the chat panel — `data-assistant-panel`) →
      `formatScreen` (`screen.ts`, tested). Private fields (`isPrivateField`:
      passwords, PIN, ID / license / card / account numbers) say only
      "(filled in, not read)" and any run with 9+ digits is hidden
      (`hideNumbers`) BEFORE it leaves the browser. It rides with every
      question (`screen` in the body, ≤ `SCREEN_MAX`), reaches the model ONLY
      when it calls `read_screen`, and is never saved with the chat. The
      prompt ("When something on their screen does not work") says: read the
      screen first, compare with the page's guide, name the one or two things
      to do. `report_problem` is the ONE tool that writes — a
      `support_tickets` row (rule 65) for the person, `source = 'assistant'`,
      `assistant_conversation_id` (unique: one report per chat) and
      `screen_text` (frozen by the guard; shown on the report to Sol and to
      the reporter under "What was on the screen"; never emailed): only with
      `help.report_problem`, only AFTER `read_screen` ran in that answer
      (`read_screen_first`), at most `ASSISTANT_REPORTS_PER_DAY` (3) per
      person (an uncounted read sends nothing). Only for something that does
      not work on the screen — a missing guide stays `note_gap`. The chat
      shows the report as a card (`{"t":"ticket"}` event). It still writes
      NOTHING to a store's books; any other writing tool needs its own rule.
      `SMOKE_ASSISTANT=1` also asks "why can't I save this?" on New repair
      with no customer and fails if the answer misses the customer or a
      report is sent.
    - **A screen says WHY its button is grey** (same day): a save / open
      button that waits for something shows the one thing missing next to it
      (New repair: `blockHint` in `repair/new/form.tsx`, both views, and the
      line under the draft buttons). A new form with a disabled submit does
      the same — never only grey.
    - The open chat lives in the tab's sessionStorage with when it was last
      used (`chat-session.ts`, tested). Opened after `CHAT_IDLE_MS` (5 min)
      of nothing, it starts over; the labeled "New chat" button clears it at
      any time (Eddy, 2026-12-11: an old question was still there and the
      reset was an icon he did not see).
    - A link the model writes (`[[goto:/path|Label]]`) becomes a button only
      when it opens a real page (`splitAnswer` + `APP_ROUTES`); answers are
      drawn as text (`AnswerText`), never as HTML.
    - Who: permission `help.assistant` (catalog 15, every staff role by
      default) AND the store's switch `tenants.has_assistant` (Admin >
      Assistant, off by default — every answer costs Sol Pawn money; Eddy's
      Jewelers is on) AND under the daily cap per store. Never a person
      locked to quick intake (rule 64).
    - Stored: `assistant_conversations`, `assistant_messages` (question,
      answer, guides read, tools used, tokens, `unanswered` + what was
      missing — set by the model's own `note_gap` tool, not a text match —
      thumbs, review stamp; append-only by trigger) and `assistant_kb_entries`
      (extra knowledge, platform-wide). RLS on, NO policy: `server.ts` after
      the permission check; a person reaches only their own conversations.
    - Admin > Assistant (`/admin/assistant`, superadmin): to review (could
      not answer / thumbs down), the store switches, model + daily cap +
      memory (`platform_settings` 'assistant', models and prices in
      `config.ts`), extra knowledge, the guide list, cost over 30 days
      (`assistant_usage()`). The fix for a gap is the GUIDE; extra knowledge
      is for what cannot wait for a release.
    - The model is the superadmin's choice (default Sonnet 5.5), effort low,
      the stable part of the prompt cached (same guides = same cache). The
      installed SDK predates server-side refusal fallbacks: a refusal ends as
      the chat's "could not answer". `SMOKE_ASSISTANT=1` asks the real model.

68. **The Sales CRM is `clienteling` in code, and a customer's salesperson has
    ONE writer** (patches/0241; Eddy, 2026-12-14; spec
    `docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md`,
    built in phases). `crm_*`, `src/lib/crm` and `/admin/crm` are the PLATFORM
    CRM (rule 49) — never share a table or a name with it.
    - **A customer's Sales CRM is its own page, `/customers/<id>/sales-crm`**
      (Eddy, 2026-12-15: it was a tab of the customer page). The page checks
      the store's switch (`clientelingOn`) AND `clienteling.use`, and the
      customer exactly like the customer page (this store, not deleted; a
      merged record goes to the survivor's Sales CRM); without the switch or
      the key it opens the customer page. The customer page loads NO CRM
      data: it only shows the **Sales CRM** button under the same two gates.
      `/customers/<id>?tab=crm…` REDIRECTS there with the rest of the
      address, so old links keep working — link to the new path, never to
      `?tab=crm`. A CRM write revalidates that path (`recordPath` for a
      customer note is it too).
    - Switch: `tenants.has_clienteling` (Admin > Tenants > Modules, off by
      default; `clienteling_enabled_at` = the first day it went on).
      Permissions `clienteling.use` (manager + clerk) and `clienteling.manage`
      (manager). Every screen and action checks both the switch and the key.
    - `customers.salesperson_id` is written ONLY by
      `customer_salesperson_set()` (guard trigger, flag
      `app.clienteling_assign`); history in the append-only
      `customer_salesperson_events`. A salesperson NEVER limits who sees a
      customer — it only decides whose list a follow-up lands on.
    - A customer with no salesperson gets the clerk who rings their next sale,
      layaway or custom quote: ONE helper, `autoAssignSalesperson()`
      (`src/lib/clienteling/assign-server.ts`), called AFTER the record is
      written by FOUR places: the sale (`pos/sales/new/sale-core.ts`), the
      layaway (`pos/sales/new/actions.ts`), a layaway made from a live sale
      (`pos/live/actions.ts`) and a new custom quote
      (`repair/quotes/actions.ts`). Its rule is the tested
      `autoAssignVerdict()`. It never throws and never fails a sale. A new
      counter screen that rings something for a customer calls it too. No
      trigger on `sales` / `layaways`.
    - `customer_preferences`, `customer_dates`, `customer_salesperson_events`:
      RLS on, NO policy — `src/lib/clienteling/server.ts` after the check.
      Staff notes on a customer are `record_notes` kind `customer` (rule 58).
      A merge moves dates, preferences and the salesperson to the kept
      customer (trigger); the notes of merged records are READ alongside.
    - The value lists in `src/lib/clienteling/model.ts` are also CHECKs in
      0241 — change both.
    - `setSalespersonAction` tells the writer what the page showed
      (`p_check_from` + `p_expect_from`, patches/0242): if the salesperson
      changed since, nothing is written and the person is told (`changed`);
      a change that changed nothing writes no audit row. A customer is handed
      over only to someone who holds `clienteling.use` (`loadStaffOptions`
      and the action both check). A failed read of the Sales CRM shows a line
      on its page (`CustomerCrmUnavailable`) — it never throws.
    - **`customers.merged_into_id` is written ONLY by `merge_customers()`**
      (guard trigger `customers_merged_into_guard`, patches/0242): the staff
      policy on `customers` lets a sign-in update any column, and the
      triggers that follow a merge (alerts, rule 61; this CRM) are SECURITY
      DEFINER and trusted that column. A staff sign-in's direct write is
      refused; a kept customer in another store is refused whoever asks. A
      new "follows the merge" trigger still scopes every statement to
      `NEW.tenant_id`.
    - A staff note on a customer needs the store's switch AND
      `clienteling.use` on top of `customers.record_notes`
      (`record-notes-actions.ts`).
    - **Follow-ups** (patches/0243): `customer_followups` — never deleted,
      frozen once done / dismissed (guard trigger), RLS on, NO policy. Rules in
      `src/lib/clienteling/followups.ts` (tested): `cleanFollowup`,
      `myDayBuckets`, `snoozeDate`, `mayActOnFollowup` (its person, anyone when
      nobody has it or its person left, a manager), `mayAssignFollowupTo`
      (yourself, nobody, the customer's salesperson — anyone for a manager),
      `teamSummary`. Reads in `followups-server.ts`: My day and the team page
      load the store's OPEN follow-ups once, paged, and bucket them in memory;
      "today" is `shopToday()` — the SHOP's day, and a store whose timezone
      cannot be read throws (rule 18). Done, not needed, snooze and assign in
      `src/app/(staff)/clienteling/actions.ts` take what the page showed —
      `expectedAssignedTo`, REQUIRED (null or a user id). `followupRefusal`
      (tested) answers `closed`, then `taken` when the follow-up is no longer
      whose the page showed — BEFORE the permission is looked at, so a
      manager's stale page is refused too — then `not_allowed`. The write
      itself is a conditional update that matches "still open AND still
      assigned to whom the action just read"; one that lands on no row
      answers `closed` or `taken` (`lostTo`), never `ok`. A new button on a
      follow-up sends `expectedAssignedTo` the same way.
    - **Who can hold a customer or a follow-up is `loadStaffOptions`**
      (`src/lib/clienteling/server.ts`), whose rule is the tested
      `clientelingStaffIds` (`model.ts`): the mirror of the database's
      `clienteling_is_staff()` — an active membership at the store, never a
      client or a phone locked to quick intake, OR an active `chain_admin` at
      the store's HQ. Change one, change the other. On top of it the app asks
      for `clienteling.use`; a person with an active row at the store is
      judged by that row, an HQ chain admin without one holds every key. The
      Hand-over list, `setSalespersonAction`, the follow-up actions and the
      Sales team page all read this one list.
    - `customer_salesperson_set()` carries the customer's open follow-ups
      that were the old salesperson's (nobody's, when the customer had none);
      one given to a third person stays. `customer_salesperson_bulk()` moves
      everything of one person, 500 customers a call (the action asks again
      until 0), then that person's follow-ups on other people's customers. A
      merge moves follow-ups to the kept customer; deleting a customer
      dismisses their open ones (a restore does not reopen them).
    - Pages `/clienteling` (My day, `clienteling.use`) and `/clienteling/team`
      (BOTH `clienteling.use` and `clienteling.manage`, like its actions). The
      menu group is `clienteling` in `MENU_LINKS` / the Sidebar: the
      `#clienteling` heading and My day show for `clienteling.use`, Sales team
      only with BOTH keys. The store's switch reaches the menu as the OPTIONAL
      `has_clienteling` of the modules object (not given = off).
    - A follow-up's `action` 'text' / 'email' is still only a label (HOW the
      person plans to follow up): saving a follow-up sends nothing. What
      sends is the row's Message button, which opens the customer's Contact
      card with the form ready (`/customers/<id>/sales-crm?do=message&followup=<id>` +
      `&channel=sms|email` from the label; Log is `do=log`). The page checks
      only the shapes; `CustomerCrmTab` keeps the follow-up only when it is
      an OPEN one of THIS customer the person may act on.
    - **Contacts** (phase 3, patches/0244 the message kind, 0245 the tables):
      `customer_touches` — a call or visit a person LOGGED, a text or email a
      person SENT (`message_log_id`). Append-only (guard trigger); a logged
      call / visit is removed ONCE, by who logged it or with
      `clienteling.manage` (`mayRemoveTouch`); a text / email touch is
      written when a `message_log` row exists and is never removed. Its
      outcome is one of THREE: `sent`; `failed` = the service REFUSED it;
      `unknown` (patches/0246) = the request went and no answer was read
      (the 15 s timeout, a 2xx without an id, a 5xx from the service or a
      gateway in front of it) — the senders say so with
      `uncertain: true` on their result (reason still `provider_error`,
      `message_log` still 'failed': it has no such status), dispatch passes
      it on, and it is never told as "not sent". RLS on, NO policy. Kinds and
      outcomes are `src/lib/clienteling/touches.ts` AND CHECKs in 0245 /
      0246 — change both. No backdating (`created_at`). A merge moves touches to the
      kept customer. The actions are
      `src/app/(staff)/clienteling/contact-actions.ts` (`clienteling.use`; no
      new permission).
    - **A Sales CRM message is a marketing message, and it has ONE way out.**
      It goes ONLY through `dispatchMessage({ kind: 'clienteling_message',
      typed, automatic: false, channelOverride })` (rule 39) — the one kind
      sent as written, with no template; `typed` is refused for every other
      kind, and that kind without `typed`. Never WhatsApp (it goes as a
      text). Who may be messaged is the ONE pure rule `messageBlock()`
      (`src/lib/clienteling/messages.ts`, tested): refused for "Do not
      contact for sales", a BANNED customer (`is_banned`, like the other
      marketing senders), contact preference none, no `marketing_opt_in`,
      and for a text no `text_consent = 'yes'` / no phone, for an email no
      email. Eddy did not answer the consent question (2026-12-15), so the
      careful answer was taken: marketing opt-in required — if he decides
      otherwise, change that ONE function, nothing else. The person picks
      Text or Email; nothing switches channel for them (a channel that
      cannot be used is drawn disabled with its reason). The action adds the
      endings: `withTextEnding` ("Call us: <store phone>" — a reply to the
      texting number is not read) and `withEmailEnding` (the store's
      unsubscribe link, which turns the marketing yes off — an email never
      goes without it). A typed text ALWAYS gets the STOP footer
      (`sendSms({ alwaysFooter })` → `withComplianceFooter(…, { always })`):
      "reply stop" in a salesperson's sentence is not the opt-out line. A
      message with a `{{…}}` left in it is refused — and `{{salesperson}}`
      is the sender's full name, else username, NEVER an email
      (`signingName`); with no name it stays as typed.
    - **Once a message is with the service, the action never answers
      "failed".** `sendClientMessageAction` checks `messageBlock` and the
      follow-up BEFORE it sends. A send that succeeded ALWAYS answers ok,
      even when its follow-up could not be closed (`followup: 'still_open'`,
      said on the card); a crash inside the send, or a send the service
      never confirmed (`uncertain` → touch `unknown`, the follow-up stays
      OPEN), answers `send_unknown` ("may have gone out: check the
      timeline, and ask the customer") — never a plain "not sent", never an
      invitation to press Send again. The service's own English error goes to
      the server log, never to the screen. A touch that could not be written
      after the message went still leaves an audit row (`message_log`,
      who / kind / outcome, never the words). Logging a call or visit
      follows the same rule once the touch is written.
    - **Marking a follow-up done from a contact** uses the same code as the
      Done button: `clientelingScope`, `actableFollowup`, `closeOpenFollowup`
      in `src/lib/clienteling/followup-writes.ts` (shared with `actions.ts`)
      — never a second way to check or close a follow-up.
    - **The timeline copies nothing.** `loadCustomerTimeline`
      (`src/lib/clienteling/timeline-server.ts`) asks each source for its
      newest `partLimit(cursor)` rows at or before the cursor — ONE query per
      kind of event — and the pure `mergeTimeline()` (`timeline.ts`, tested)
      orders them and cuts the page; the cursor is a moment plus the keys
      already shown AT that moment. Staff-readable tables are read with the
      person's own client (RLS as on the screens), the CRM's tables and
      `record_notes` with the service role. A failed query is a failed
      SOURCE the card names — never read as empty (rule 53). A
      `clienteling_message` row of `message_log` shows as its TOUCH; one
      with NO touch shows as a plain message line, so a message that went is
      never missing. Rows a touch already shows are dropped before the merge
      only when the source answered with fewer than its limit; from a full
      answer they stay in the merge and leave the PAGE after it — never drop
      rows from a full answer before `mergeTimeline`, the cursor would skip
      older ones. A new source:
      add it to `TIMELINE_SOURCES`, its words to
      `clienteling.timeline.sources` / `events` (EN + ES), its queries to the
      loader. The card loads when it is first SEEN (it sits near the bottom of
      the Sales CRM page), not when the page mounts, and
      starts over on the `TIMELINE_CHANGED` window event — a form that saves
      something the timeline shows fires it (the contact forms, the
      follow-up list, a salesperson change, and `RecordNotesPanel` when its
      kind is `customer`); `router.refresh()` alone never reaches the card.
    - **Ready-made messages**: `clienteling_snippets` (never deleted, removed
      with `deleted_at`; RLS on, NO policy), edited at `/settings/clienteling`
      — BOTH Sales CRM keys and the store's switch, like the Sales team page;
      card `'/settings/clienteling'` in `SETTINGS_CARDS` (rule 52). The
      variables are `SNIPPET_VARIABLES`, filled when the customer's Sales CRM page loads
      (`loadContactFacts`; `{{salesperson}}` is the person SENDING); a saved
      one with an unknown `{{…}}` is refused. Copied by `tenant_copy_setup`
      by title (patches/0251).
    - `/clienteling` is in the proxy's `STAFF_PATH_PREFIXES` (`src/proxy.ts`;
      phase 2 had left it out). A new staff folder gets its line there.
    - **Opportunities and the Pipeline** (phase 4, patches/0247):
      `customer_opportunities` — never deleted, frozen once `won` / `lost`
      (guard trigger), RLS on, NO policy. Its stage / kind / source lists are
      `src/lib/clienteling/opportunities.ts` AND CHECKs in 0247 — change both.
      The app writes only the stage; the DATABASE stamps `closed_at` /
      `closed_by` and writes `customer_opportunity_events` (trigger, flag
      `app.clienteling_opp_log`; append-only, RLS on, NO policy) — app code
      never writes an event, and every app write sets `updated_by` (the
      trigger reads it). ONE writer for an open opportunity:
      `writeOpenOpportunity` (`src/lib/clienteling/opportunity-writes.ts`),
      after `actableOpportunity` — a conditional update on the stage and owner
      the page showed (`expectedStage`, `expectedOwnerId`, REQUIRED from every
      button). `opportunityRefusal` answers `opp_closed`, then `opp_changed`,
      then `not_allowed` — a manager's stale page is refused too; an update
      that lands on no row re-reads and answers `opp_closed` / `opp_changed`,
      or `failed` when that read fails — never `ok`. Which moves exist is
      `canMoveStage` (any open stage → any other, or won / lost); a lost
      reason through `cleanLostReason`. Who may act: `mayActOnOpportunity`
      (like follow-ups); given at creation via `mayAssignFollowupTo`.
    - Links (`custom_quote_id` on Quote given or Won, `won_sale_id`,
      `won_layaway_id` on Won) are optional and checked by the guard (this
      store's AND this customer's, `customer_opportunity_wrong_link` →
      `bad_link`; since patches/0250 a `won_sale_id` must also be a live
      sale — not deleted, `voided_at` empty AND `status <> 'voided'`, like
      the wish list — and `loadOpportunityLinks` filters the same); the card's picker sends only the kinds that move allows (a
      sale or layaway is never sent as a quote). Nothing flows the other way:
      ringing a sale never closes an opportunity — no trigger on `sales`.
    - `customer_followups.opportunity_id` ("About" on the follow-up form) is
      set at creation and never changes (guard; the trigger refuses an
      opportunity that is closed or another customer's). It is what "Next
      follow-up" on a card and My day's "Opportunities with no next step"
      (`needsNextStep`: the person's OWN open ones only) read.
    - `customer_salesperson_set` / `_bulk`, the merge trigger and the
      customer-deleted trigger carry opportunities like follow-ups: a deleted
      customer's open ones become lost with reason `customer deleted`
      (`OPP_LOST_CUSTOMER_DELETED`; the screen shows its own words).
    - The Pipeline `/clienteling/pipeline` (`clienteling.use` + the switch;
      `?who=all` honored only with `clienteling.manage`, else the person's own
      + nobody's via `pipelineFilter`). Menu link `crmPipeline` in the Sidebar
      AND `MENU_LINKS`. Won / Lost read the latest `CLOSED_LIST_MAX` (100) of
      that stage AND kind (the kind is filtered in the query, before the
      limit). Money is summed in whole cents
      (`cents`, `pipelineColumns`, `ownerTotals`) — the column total and the
      Sales team's two columns. No drag (Move to). No assistant lookup:
      the table has no policy (rule 67); the guide answers.
    - **The wish list** (phase 5, patches/0248-0250):
      `customer_wishlist_items` — never edited, never deleted: removed once
      (`removed_by`) or got once (`fulfilled_by` + optional
      `fulfilled_sale_id`: this store's AND this customer's, not deleted, not
      voided — `voided_at` empty AND `status <> 'voided'`, because a cancelled
      layaway's sale keeps `voided_at` empty (rule 47); `customer_wish_wrong_sale`
      → `bad_link`). The guard stamps the moments. RLS on, NO policy.
      `WISH_KINDS` (`src/lib/clienteling/wishlist.ts`) AND a CHECK — change
      both. The DATABASE writes `item_key`, `stock_when_added` and (from
      stock) `price_when_added` / `description` on insert — app code never
      sends them, except a catalog wish's price: the customer price, worked
      out on the SERVER with `customerPrice` (never from the browser). A
      catalog wish's key uses the supplier-name rule of
      `addCatalogItemToInventoryAction` (Quality Gold, else the vendor's name)
      — change both. A typed wish (`note`) has no key and never matches.
      `wishMatch` (tested) is THE rule for in stock now / came in / cheaper
      (sellable = available, not reserved, not deleted; `stock_when_added`
      includes reserved pieces) — the card and phase 6 call it, never a
      second copy. Closing is a conditional update on still open
      (`closeWish`; no row → `wish_closed`, never ok). Searching stock =
      `inventorySearchFilters` with the person's own sign-in, any status but
      deleted — never New sale's preload. Searching the catalog needs
      `inventory.supplier_catalog` too, goes only through
      `supplier_catalog_search`, ONE call per active connection, merged (never
      NULL = every connection: a switched-off one's rows would crowd out the
      limit), and never answers a cost. Stock for a wish is read through
      `inventory_available_by_item_keys` (rule 62: never `.in()` on keys). The
      card loads on its own: a failed read is a line on the wish card
      (`CustomerWishlistUnavailable`), never the whole page. "Removed and got"
      = the latest by when each was closed. The Got it picker
      (`loadWishSaleChoices`, the person's own client) filters the same as
      the guard. A merge moves wishes; a customer delete leaves them (phase 6
      skips deleted customers). Links `ON DELETE SET NULL` (rule 44's buy
      rollbacks) and the guard allows only that change. Known gap: a piece
      received by item number (Receiving) has no brand / model, so a catalog
      wish does not see it. No assistant lookup.
    - **Automatic follow-ups** (phase 6, patches/0251). The daily job
      `/api/cron/clienteling-followups` (11:30 UTC, `withCronLog`, `CRON_JOBS`,
      every store with `has_clienteling`) ADDS follow-ups and never sends
      anything. ONE planner, the pure tested `planFollowups`
      (`src/lib/clienteling/auto-followups.ts`); ONE writer,
      `clienteling_followups_auto_create()` (insert guard
      `customer_followups_auto_guard`, flag `app.clienteling_auto`,
      `created_by` NULL; it re-checks the customer — this store's, not deleted,
      merged or banned, no `no_followups` —, nulls a person
      `clienteling_is_staff` refuses, skips a closed opportunity, skips
      "going cold" for an opportunity that has an OPEN follow-up at write
      time, skips a birthday when that customer already has a 'birthday'
      follow-up of the same year in any status — a merge moves the merged
      customer's under ITS key, patches/0252 —, and inserts
      `ON CONFLICT (tenant_id, rule_key, occasion_key) WHERE rule_key IS NOT NULL
      DO NOTHING` — supabase-js upsert cannot name that partial index, so
      never write a program-made follow-up from app code). `RULE_KEYS` is ALSO
      two CHECKs (`clienteling_rules.rule_key`, `customer_followups.rule_key`)
      — change all three. A store's settings: `clienteling_rules` (RLS on, NO
      policy; NO row = `FOLLOWUP_RULES`' default, so a new rule reaches every
      store), saved ONLY by `saveFollowupRulesAction` (`clienteling.use` +
      `clienteling.manage` + the switch) through `cleanRuleSettings`, audited
      (a rule that is OFF is never refused for its greyed-out days / minimum:
      it keeps what was saved; a refusal names its line).
      Occasion keys: `birthday:<customer>:<year>`, `date:<date id>:<year>`,
      `sale:<id>`, `quote:<id>`, `layaway:<id>`, `wish:<id>:in:<piece>` /
      `wish:<id>:price:<cents>`, `opp:<id>:<day of last activity>` — never
      change a key's shape (it is what stops a second follow-up). Event rules
      look back `LOOKBACK_DAYS` (14), never before `windowStart` = the later
      of `tenants.clienteling_on_since` (the switch LAST went on; the first
      time stays in `clienteling_enabled_at`) and
      `clienteling_rules.enabled_at` (the rule last went off → on; NULL = on
      since the switch; both stamped by triggers only, patches/0252) — turning
      either back on never catches up the days it was off;
      `due_on` = the fire day (late = shown late); state rules (wish list,
      opportunity going cold) are due today. The birthday rule only for
      customers WITH a salesperson (`onlyWithSalesperson`, a decision Eddy may
      reverse); Feb 29 = Feb 28 (`occurrenceOn`). The thank-you = retail, a
      customer, no `legacy_ref`, completed / partly returned, total − returned
      ≥ minimum in whole cents ($200 default, spec open question 2). The wish
      list uses `wishMatch` and the earlier wish follow-ups'
      `rule_vars.pieces` / `price_cents`, so the same news is never told
      twice. "Going cold" = no open follow-up about it and nothing done (stage
      move, a follow-up about it closed, any touch with the customer) for N
      days; assigned to the opportunity's owner first, then the customer's
      salesperson. A program-made follow-up keeps `rule_vars` (frozen by the
      guard) and every screen draws its title with `useFollowupTitle()` →
      `autoTitle` in the reader's language — a new screen that shows a
      follow-up's title uses it; `FollowupList` shows the "Automatic" tag. A
      failed read skips THAT rule for that store and the run answers 500
      (System health, rule 66). No audit row per follow-up; no assistant
      lookup. The automatic birthday MESSAGE (`comm_automations`) is separate
      and keeps running; Settings says whether the store sends it.

    - **Website wishes** (patches/0277; Eddy, 2026-12-16). POST / DELETE
      `/api/storefront/v1/wishlist` (rule 69) → `storefront_wish_add` /
      `_remove` ONLY (flag `app.storefront_wish`): ONE live customer matching
      the email or phone (last 10 digits, `storefront_wish_match`) gets a wish
      `source = 'website'` (`added_by` NULL, `storefront_site_id`; CHECK);
      none or several → `storefront_wish_leads` (RLS on, NO policy;
      `LEAD_STATUSES` AND the CHECK), handled on `/clienteling/website-wishes`
      (`clienteling.use` + the switch) by `storefront_wish_lead_link` /
      `_dismiss`, or linked by the customers trigger
      `trg_storefront_wish_leads_claim` (exactly one match; never blocks a
      customer write). The website removes only its own wishes
      (`removed_via_site`). The API answers the same whether or not the
      shopper is a customer — never change that. Nothing sends a message or
      creates a customer. `GET /shop.wishlist` = `has_clienteling`.
      **Sol's own store too** (patches/0279): "Save to my wish list" on
      `/s/<slug>/catalog/<sku>` (`HeartButton`, `heartPieceAction`) →
      `public_store_wish_add` / `_remove` (source `store`, lead `site_id` NULL),
      both doors through `storefront_wish_add_core`. A public page: 20 hearts an
      hour per visitor (`storefront_wish_hits`, SHA-256 of the address only —
      never store an address).
      **Automatic follow-up per heart** (patches/0280): rule `website_heart` (no days,
      like `wishlist`; occasion `heart:<wish id>`; for the customer's salesperson) —
      RULE_KEYS AND the two CHECKs AND `clienteling_rules_days` list it.
      **Staff see it at once** (patches/0281; Eddy, 2026-12-16: "notify me right
      away"): two banners in the staff layout for the switch + `clienteling.use`.
      `WebsiteWishesBanner` while any lead is open (+ a dot on the menu link and
      its folded group, `countWaitingWishes`); `NewHeartsBanner` for website /
      store wishes on a customer added after the person's
      `user_tenants.website_wishes_seen_at` (`loadNewHearts` — leaves out wishes
      staff linked from a lead), cleared by "Got it" (`markHeartsSeenAction`,
      the person's own row). A failed read shows no banner, never an error.
      **A heart opens a New opportunity** (patches/0282; Eddy, 2026-12-16):
      AFTER INSERT on customer_wishlist_items (source website / store) →
      `wish_heart_open_opportunity()` — the ONE writer (also the back-fill):
      stage new, title = the piece, kind other, source website, value = the
      price, owner = the salesperson when `clienteling_is_staff`, created_by
      NULL. `customer_opportunities.wish_id` set once (guard), unique; skipped
      while the customer has an OPEN heart opportunity on the same piece
      (inventory id or item_key), with the switch off, or for a deleted /
      merged customer. Errors are WARNINGs (a heart is never refused). An
      un-heart does NOT close it. Cards show "Saved online" (`from_heart`).

69. **A shop's own website reads Sol and checks out through Sol — the
    Storefront API** (patches/0253; Eddy, 2026-12-15; contract with the
    Tocoloro website session, plan
    `docs/superpowers/plans/2026-12-16-storefront-api-v1.md`).
    `/api/storefront/v1` (`shop`, `items`, `items/{sku}`, `quote`,
    `checkout`, `orders/{token}`, `orders/{token}/cancel`), server to server,
    `Authorization: Bearer sf_live_…`, CORS OFF (never send an
    `Access-Control-*` header), money as four-decimal strings (`dec4`,
    from the database's numbers — never figured in TS).
    - Every route is `storefrontRoute(bucket, handler)`
      (`src/lib/storefront/route.ts`): `storefront_authenticate()` checks the
      token (live, its site live, its shop active) AND counts the request
      (`STOREFRONT_LIMITS`: read 600 / write 30 a minute per token; 429 +
      Retry-After). A failed check THROWS (500), never passes and never
      answers 401. A throw is 500 `generic` with `X-Request-Id`, never a
      database or Stripe message, never the token or the body in the log.
      The shop is ALWAYS the token's `tenantId` — never a tenant or site id
      from the request.
    - **Reads come ONLY from the public views** (`reads-server.ts`;
      `storefront-reads.test.ts` fails otherwise) and
      `storefront_items_page()` (keyset on `changed_at`, which moves on photo
      / stone changes; `q` = `catalogSearchLiteral`, the store's search;
      serial number searched, never returned). Text from the website never
      goes raw into `.or()` / `.ilike()` / `.in()` (rule 53).
    - **ONE pricing, ONE reserve, ONE booking** (rule 42): `/quote` =
      `storefront_quote()` → `online_order_quote()` (consignment floor
      applied like the reserve); `/checkout` = `startCheckout` /
      `startZelleOrder` (`src/lib/store/orders.ts`) with `site` →
      `storefront_reserve()` → `online_order_reserve()` / `_zelle`
      UNCHANGED; the sale = the Stripe webhook → `online_order_settle()`.
      Never a second path.
    - `online_orders.source = 'site'` + `storefront_site_id` are written ONLY
      by `storefront_reserve()` (guard `online_orders_site_guard`, flag
      `app.storefront_reserve`; a live site of the order's own shop), never
      changed. Everything else treats `'site'` like `'store'` (code branches
      on `'live'`); only the Online orders "Website" tag and the Stripe
      description name it. Keep it that way.
    - `POST /checkout` is idempotent per `Idempotency-Key`
      (`storefront_idem_claim / _finish / _release`, per site, 24 h): same
      body = the kept answer, other body = 409 `idempotency_conflict`,
      running = 409 `idempotency_in_progress` — unless the key is pending
      over 2 minutes with its order on file for this site: then the 201 is
      rebuilt from that order (card: only while its Stripe session is open)
      and the key is NEVER released (its order exists; a release would
      reserve twice). A 5xx or a throw before the reserve releases the key;
      `storefront_site_gone` answers 401 and is kept.
    - `GET /orders/{token}` and cancel act ONLY on the calling site's orders
      (`isSiteOrder` / `siteCancelRefusal`, sites.ts): Sol's own store, a
      live sale or another site = 404. Cancel refuses a Zelle order with 409
      `not_pending` (the shopper may have sent it); Sol's own order page
      still cancels a pending Zelle as before.
    - `return_url` = `checkReturnUrl()` (`src/lib/storefront/sites.ts`):
      https, a registered host, `{token}` once, no port / user / `#`. Stripe
      returns there (`returnUrls`: paid=1 / cancelled=1). Never loosen it
      (open redirect).
    - Order messages link to the site's order page while the order's site
      is live (`orderLinkFor`, `siteOrderTemplate`), else Sol's; the feed's
      product links and the item / home canonical go to the oldest live
      site with a product template (`siteLinks`) — images stay on Sol.
      `/s/<slug>` stays up.
    - `storefront_sites` (soft delete only), `storefront_tokens` (SHA-256 +
      last 4 only, shown ONCE, revoked once, never edited / deleted),
      `storefront_idempotency`, `storefront_rate_windows`: RLS on, NO
      policy, service role after the token check or `requireOwner`.
      Settings → Online store → Websites (`/settings/store/websites`) is
      OWNER / chain_admin only, NOT a permission key (a token is a login,
      rule 56); audited (`storefront_*`), never the token. The CHECK helpers
      `storefront_hosts_ok` / `storefront_template_ok` mirror
      `cleanSiteInput` / `checkTemplate` — change both. The token tables
      are in `EXCLUDED_TABLES` (rule 57); nothing is copied by
      `tenant_copy_setup`.
    - Order statuses on the API: `apiOrderStatus()` (`shape.ts`) — a new
      online order status gets a mapping there; a new error code goes in
      `STOREFRONT_ERRORS` (`errors.ts`).
    - `GET /s/<slug>/img/<photo>?w=400|800|1600` resizes with sharp
      (`parsePhotoWidth`).
    - **Order photos go by the order's token, never through the public
      route** (Eddy, 2026-12-16: a sold piece's photo is 404 there, by
      design). `/s/<slug>/order/<token>/img/<photo>` answers ONLY for a photo
      of a piece ON that order of that shop (`orderPhotoStoragePath`),
      also after the sale, cached `private, max-age=600`. Both routes stream
      through ONE helper, `servePhoto` (`photo-serve-server.ts`). The API's
      order lines carry `photo` (main photo, `mainPhotoByItem`), Sol's order
      page shows the same (`OrderLinePhoto`).
    - **Pickup QR** (Eddy, 2026-12-16): the ready-for-pickup EMAIL of a
      pickup order carries a QR of the order's STAFF page
      (`pickupQrUrl` = `<app>/pos/online-orders/<order id>`, no customer
      data), "Show this code at the counter", the order number and the photo
      ID line — added by code (`pickupEmailBlock`, `dispatchMessage`'s
      `emailExtra`, email only), so an edited template still gets it. The PNG
      is an inline attachment (Content-ID, `resendEmailPayload`) — never a
      data: URI or a public image. `parseScan` reads that address and `WO-…`
      as `online_order`; the header search (Enter), Online orders' **Scan a
      pickup code** and the inventory search open it; New sale only names
      it. The QR only FINDS the order: handover still checks the ID.
      patches/0262 changed the ready SMS / email defaults (photo ID line),
      replacing a row only while never edited or still 0078's exact words.
    - **Pings** (patches/0254-0255) only refresh the site's cache —
      `/checkout` stays the gate. The outbox `storefront_events` (RLS on, NO
      policy) is filled ONLY by triggers: STATEMENT-level on inventory_items,
      inventory_item_photos, inventory_item_stones and online_orders
      (`REFERENCING OLD / NEW TABLE AS sf_old / sf_new`, one trigger per
      event; the order one pings only a site's own orders whose status
      changed, checked in the body), row-level on tenants and settings
      (`storefront_enqueue`). ONE BEGIN … EXCEPTION WHEN OTHERS → RAISE
      WARNING per STATEMENT, the whole body inside: never block a write, and
      never one subtransaction per row (a bulk write would overflow the
      subtransaction cache — never go back to row-level there); one
      set-based upsert per statement; a shop with no live site with a
      webhook inserts nothing. "On the website" = `storefront_item_listed` +
      `storefront_tenant_listed`, the predicate of `public_catalog_items`;
      `storefront_order_status` mirrors `apiOrderStatus` — change one,
      change the other.
    - **One waiting ping per (site, `ping_key`)** — `sku:<sku>` /
      `order:<token>` / `shop` — NOT per type: a newer change of a piece
      replaces its type + data (`storefront_coalesce_type`: "changed" never
      hides a waiting "available"), so available → sold → back to stock is
      one row with the latest type; a row already POSTed gets a NEW id when a
      change folds into it (the site dedupes on the id). A ping is never
      claimed while an older
      one of the same thing is being sent; a failed one waits again under its
      key; one a newer ping replaces is deleted. So one piece's / order's
      pings arrive in order. shop.changed waits under `shop:<transaction
      id>` (never waits on another transaction: tenants + settings updated
      in two transactions could deadlock on one shared row) and the claim
      folds duplicates (`storefront_events_tidy`).
    - Delivered ONLY by the cron `storefront-deliver` (every minute,
      `maxDuration` 60, nothing new after 40 s): `deliverDueEvents`
      (`deliver-server.ts`) → `storefront_events_claim(limit 50, per site
      5)` (lease 2 min, key renamed `claimed:<id>`) → signed POST
      (`postSigned` → `postSignedWith`, `safe-post.ts`: node https, 10 s, no
      redirects, `guardedLookup` checks EVERY address with
      `isPrivateAddress` WHEN THE CONNECTION IS MADE — DNS rebinding — with
      a 5 s lookup timeout; Settings' test goes the same way; never post to
      a webhook with plain fetch) → `storefront_event_done(…, p_tried)`. A
      site that answers 2xx keeps draining (`storefront_events_claim_site`,
      20 at a time) once no other site waits for a lane. `attempts` counts
      POSTs only; retries `nextRetrySeconds`; given up 24 h after the FIRST
      TRY (`first_tried_at`; a site found down in the run starts the clock,
      running out of time does not), 7 days after the change whatever
      happened, at once when the webhook is gone; a claim whose run died is
      given up past 24 h, else waits again. The run logic is
      `deliverClaimed` (`deliver.ts`, tested).
    - Signature `X-Sol-Signature: t=<unix s>,v1=<hex HMAC-SHA256 of
      "<t>.<raw body>">` (`signatureHeader` / `verifySignatureHeader`,
      `signing.ts`); envelope `{ id: evt_…, type, created_at, data }`, id
      the same on every retry of the same content. Secret = Vault kind
      `storefront_webhook_secret:<site id>` (`storefrontSecretKind`), shown
      ONCE, never in a table, the log or the audit; cleared when the webhook
      or the site is removed. The webhook address = `checkWebhookUrl`
      (https, public DNS name, no IP / port / localhost / Sol — `isSolHost`:
      the app, the base domain, Sol's own `pawn-*.vercel.app` deployments;
      another site's *.vercel.app is fine) AND the CHECK
      `storefront_sites_webhook_url` — change both. Audit rows keep it
      without its query string (`webhookUrlForAudit`).
    - **The website's style + color are chosen in Sol** (patches/0256; Eddy,
      2026-12-15): `storefront_sites.style` / `style_variation` (the column;
      API and code say `color`), default luxe / noir; the pairs come from
      Tocoloro's catalog (rule 70 — 0257 replaced 0256's CHECK).
      `GET /shop.site = { style, color }` of the CALLING token's site, both
      always set (`siteStyleOf`). A change fires shop.changed to THAT site
      (row trigger `trg_storefront_site_style_events`, caught → WARNING).
      Written only by `saveSiteStyleAction` (owner, audit
      `storefront_site_style` old / new) or on add.
    - **Which pieces a website shows is chosen in Sol, per site** (patches/0259;
      Eddy, 2026-12-16: "the pieces with photos should be chosen in Sol").
      `storefront_sites.pieces` 'all' (default) | 'with_photos' (a photo not
      deleted) — the CHECK AND `SITE_PIECES` (`src/lib/storefront/pieces.ts`),
      change both. ONE definition of "in the set":
      `storefront_site_has_piece(pieces, item)` (SQL), mirrored by
      `siteShowsPiece` (TS, display + Sol's links only); an unknown value is
      false. Every read and sell path takes the CALLING site:
      `storefront_items_page(p_site_id, …)` (list, updated_since, one sku),
      `storefront_sold_item` (the sold stub only for a piece of the set, else
      404), `storefront_quote(p_site_id, …)` (outside = `unavailable`),
      `storefront_reserve` (outside = item_unavailable → 409). There is no
      version without a site: 0259's no-site items_page / quote were dropped
      by patches/0274 — never add one back. A
      change fires shop.changed to THAT site (`trg_storefront_site_pieces_events`)
      and moves the site's updated_at (GET /shop); `GET /shop.site.pieces`
      reports it. Pings name only pieces of the site's set: the photo
      statement trigger works out which pieces had a photo BEFORE the
      statement from the transition tables and sends item.available on
      entering, item.unavailable `removed` on leaving (still one statement,
      one subtransaction, set-based). `productLink(…, { hasPhoto })` links a
      piece to the site only when the site shows it. Written only by
      `saveSitePiecesAction` (owner, audit `storefront_site_pieces` old / new);
      counts on the card from `storefront_site_piece_counts`. Never change a
      live site's choice for the shop — the owner picks it.
    - **The website sets its own addresses** (T-3, 2026-12-16):
      `PUT /api/storefront/v1/site { hosts, order_page, product_page | null }`
      (write bucket, the token's own site) REPLACES `hosts` /
      `order_page_template` / `product_page_template`; 200 `{ hosts,
      order_page, product_page, changed }`. The rule is `cleanSiteAddresses`
      (`sites.ts`, shared with Settings' `cleanSiteInput`; the DB CHECKs
      again); refused = 422 `bad_site` + `field`. ONE writer,
      `saveSiteAddresses` (`site-addresses-server.ts`), for Settings' edit and
      the API. The same addresses again write nothing; a change is audited
      `storefront_site_registered` (by 'site', token id, old / new).
      `product_page: null` while the site is noindex = feed + canonicals stay
      on Sol. `GET /shop.site` shows `hosts`, `order_page`, `product_page`.
    - **The website registers its own webhook** (patches/0260; Eddy,
      2026-12-16: "the system should be able to connect everything itself").
      `PUT /webhook { url }` (write bucket) → 200 `{ url, secret, created }`:
      the same `checkWebhookUrl` as Settings (400 `bad_webhook_url`), saved on
      the TOKEN's site, a NEW secret in Vault every call (a repeat rotates
      it), shown only in that answer; `created` = that address was not the
      one on file. After answering, ONE signed `ping.test` (`after()`; never
      blocks or fails the PUT). `DELETE /webhook` → 200 `{ url: null }`.
      `GET /shop.site.webhook = { url }` (never the secret).
      `storefront_sites.webhook_set_by` 'owner' | 'site' (NULL exactly when no
      address on a live site, CHECK); the card says "Set by the website" and
      stays editable. Settings and the API share ONE module,
      `src/lib/storefront/webhook-server.ts` (`saveSiteWebhook`,
      `rotateSiteWebhookSecret`, `clearSiteWebhook`, `sendTestPing`) —
      never a second way to save an address or make a secret. Audit
      `storefront_webhook_registered` (user NULL, `by: 'site'`, token id, url
      without its query string, never the secret).
    - **A deleted website is told, and answers 410** (T-5, 2026-12-16):
      `deleteSiteAction` soft-deletes, then sends ONE signed `site.deleted`
      (`sendSiteDeletedPing`, webhook-server.ts; `SITE_DELETED_TYPE` — not an
      outbox type, like `ping.test`) BEFORE the secret is cleared; every later
      call with any token of a deleted site answers 410 `site_deleted`
      (`tokenOfDeletedSite`, auth-server.ts). A revoked or unknown token stays
      401. `GET /shop.site.id` = the site's stable id (T-6).
    - No assistant lookup (the tables have no policy); the guide is
      `docs/user-guides/websites.md`.
    - **Sol approves every website before it goes live** (patches/0265;
      Eddy, 2026-12-16: "the store owner doesn't really understand what that
      means"). `storefront_sites.approval` pending | approved | declined (+
      `approval_requested_*`, `approval_decided_*`, `approval_decline_reason`),
      written ONLY by `storefront_site_request_approval()` (the owner's "Ask
      Sol to go live", `requestApprovalAction`, emails Sol's contact through
      `sendOperatorEmail`) and `storefront_site_decide()` (actor must be a
      superadmin; guard trigger, flag `app.storefront_approval`). A new site
      starts pending; sites that existed on 2026-12-16 are grandfathered
      approved (`approval_decided_by` NULL). A token is made ONLY for an
      approved site (`storefront_tokens_guard` + `createTokenAction`); the
      owner makes it on their Websites page after approval. A site not
      approved answers 403 `site_not_approved` (`authenticateStorefront`),
      gets no pings (`webhookTarget` = gone) and never gets order / product
      links (`links-server.ts`).
    - **Admin > Website approvals** (`/admin/website-approvals`,
      superadmin, AdminSidebar): waiting first, then not asked yet, approved
      and declined. Approve / Decline (reason 3–500) / Withdraw approval (=
      declined, reason) — ONLY through `decideSiteApproval`
      (`src/lib/storefront/approval-server.ts`): approving goes through
      `changeSitesWithBilling` (Stripe first — refused = nothing written),
      withdrawing takes the site off the bill (never refused), and the
      decision is a shop audit row + a platform audit row
      (`storefront_site_approval_decide`) + the owner's email (EN + ES,
      `sendPlatformEmail`, kind `storefront_site_approval`, patches/0264).
      The page passes the state it showed (`expect`): a stale page is refused.
    - **A website's origin** (patches/0268): `storefront_sites.origin` owner |
      builder | sandbox, set at insert and frozen. `owner` = connected for an
      outside developer → waits for Sol (above). `builder` = made by Sol's
      own website builder → BORN approved, ONLY through
      `storefront_site_create_builder()` (the coming "Create my website"
      button: owner check + changeSitesWithBilling first; its live token may
      be made by the server at once, never shown). `sandbox` follows the
      shop (trigger).
    - **A website's addresses are OPTIONAL** (patches/0270; Eddy, 2026-12-16:
      "how would a regular owner of a store know that"). The add form asks
      the NAME only — pre-filled by `defaultSiteName` (sites.ts, tested: the
      shop's dba, else name, " 2", " 3"… when a live website has it) — plus
      style and pieces; hosts / order page / product page sit in a collapsed
      "Advanced" and are optional. `hosts = '{}'` and `order_page_template`
      NULL until the website's PUT /site (or the owner's Advanced) — the
      CHECKs keep `storefront_hosts_ok` / `storefront_template_ok` for what is
      set, and an order page must be on one of the hosts. With no hosts:
      order messages go to Sol's own order page (`orderLinkFor`), product
      links stay on Sol (`siteLinks`), and POST /checkout answers
      `bad_return_url` (the developer page says to PUT /site first). The
      card says "Addresses: set by the website when it connects".
    - **"Create my website"** (T-4, patches/0269; Eddy, 2026-12-16) on
      Settings → Websites (owner / chain_admin, retail, public catalog on):
      `createMyWebsiteAction` → `createBuilderWebsite`
      (`src/lib/storefront/builder-server.ts`): `changeSitesWithBilling`
      (`nextSites.added` — born approved = billed like every website) →
      `storefront_site_create_builder()` (named `defaultSiteName`, NO
      addresses — patches/0271: the builder registers them through PUT /site
      right after its 201; `builderStartAddresses` only shows the address the
      builder will use) → pieces → `sendBuild`:
      claim (`builder_result = 'sending'`, conditional on what was read,
      stale after 2 min) → a NEW live token (only its hash is stored, so a
      retry never resends one) → `POST <TOCOLORO_API_URL>/api/sol/v1/sites`
      (Bearer, `{ language }` = the owner's screen language, 60 s,
      `redirect: 'manual'`) → `readBuildAnswer` (builder.ts, tested): built
      (201 created + live | pending / 200 exists, https url) | refused (the
      contract's status + `error` code only) | unknown (timeout, network,
      anything else). Tokens follow what the builder holds: 201 → every other
      live token revoked; 200 → nothing revoked; refused → the token just
      sent revoked; unknown → kept (a retry at the 2-token limit revokes the
      oldest first). `builder_result` / `_at` / `builder_address` /
      `builder_url` keep the answer (builder sites only, CHECKs); ONE live
      builder site per store (unique index — a double click is refused
      `builder_exists`). "Try again" = `retryMyWebsiteAction` (refused when
      built or while a call runs). Audit `storefront_site_built` (site,
      result, url, retry, token hint) — the token is NEVER returned, logged
      or audited. The hosts are never taken from the answer's url.
    - **The SANDBOX** (patches/0266-0267; Eddy, 2026-12-16). The demo shop
      "Sol Demo Jewelers" (`tenants.storefront_sandbox`, one at most, flag
      `app.storefront_sandbox`; id d3e0d3e0-50a1-4de0-9000-00000000de30, slug
      `sol-demo-jewelers`): retail + public catalog + checkout, no pawn /
      repair / market data, FL tax lines, 12 made-up DEMO- pieces (patch) with
      placeholder photos (`scripts/storefront-sandbox-seed.mjs`, idempotent).
      `storefront_tokens.kind` live | test: a test token (`sf_test_`) ONLY on
      the demo shop, a live one NEVER on it (`storefront_tokens_guard`).
      **Test mode follows the SHOP, never the token**: `onlineStripe()` gives
      the demo shop Sol's `STRIPE_SECRET_KEY_TEST` (only an sk_test_ /
      rk_test_ key) before anything else, and no other shop ever gets it — the
      same Checkout path (startCheckout). No test key = card checkout answers
      503 `sandbox_card_off` (Zelle still works). Its Stripe webhook is
      `/api/stripe/webhook/sandbox` (`STRIPE_WEBHOOK_SECRET_TEST`, livemode
      false only, origin ALWAYS the demo shop + the test account) — live and
      test can never cross. Self-service tokens: `/developers/sandbox` → the
      form → `storefront_sandbox_request()` (rate limits per IP hash /
      email / everyone = `SANDBOX_LIMITS`, change both) → emailed one-time
      link (kind `storefront_sandbox_verify`, logged on the demo shop) → the
      page's BUTTON (never on load) → `storefront_sandbox_claim()`: the
      email's earlier test website retired, a new approved test website + ONE
      test token, shown once. `storefront_sandbox_requests`: RLS on, NO
      policy (only SHA-256 of the code and the IP). Nightly cron
      `storefront-sandbox-reset` (`resetSandbox`): unpaid demo orders released
      (Stripe test session closed first), `storefront_sandbox_reset()` voids
      the demo sales (0263 cancels their orders) and puts pieces back, demo
      webhooks older than a week removed. Admin > Website approvals never
      lists sandbox websites. Everything touches the demo shop ONLY.
    - **The public developer page is `/developers`** (Eddy, 2026-12-16: a
      shop's own web developer connects without us; proxy PUBLIC_PATHS, EN +
      ES `?lang=`, linked from Settings → Websites; the marketing sites link
      it from their footer — asked of Tocoloro in S-22).
      It draws ONLY `buildDeveloperDoc()` (`src/lib/developers/doc.ts`):
      limits, codes, statuses, headers and event types come from the code
      (`STOREFRONT_ERRORS`, `STOREFRONT_LIMITS`, `STOREFRONT_BODY_MAX`,
      `API_ORDER_STATUSES`, `STOREFRONT_EVENT_TYPES` in `events.ts` — the
      0254 CHECK —, signing.ts, photo-width.ts) and the example answers from
      the API's own `shape*` functions; prose is `t.developers` (EN + ES).
      **Any change to the API changes this page in the SAME commit** (new
      route → `DOC_ENDPOINTS` + its section; new error / event / status →
      its meaning in both dictionaries). `doc.test.ts` fails when a route
      under `src/app/api/storefront/v1`, an error code, an event type, an
      order status, a limit or a header is missing, and runs the published
      Node signature sample against `signatureHeader`.

70. **Websites are a paid add-on on the shop's Sol subscription, and its items
    have ONE writer** (patches/0257; Eddy, 2026-12-15; plan
    `docs/superpowers/plans/2026-12-16-website-addon-billing.md`, his answers
    at its end). `src/lib/saas/addons.ts` (pure, tested) + `addons-server.ts`.
    - Items on the platform Stripe subscription: `website` × live APPROVED
      sites — **EVERY website is billed, the first one too** (Eddy,
      2026-12-16: "we are going to charge for the use of the API; the only
      thing free for now is the online store"; `billedWebsites`; the earlier
      "first website included" rule is GONE) — and `style:<slug>` × EVERY
      live site on a PRICED style (`wantedAddonItems`, the ONE place). Sol's
      own online store (`/s/<slug>`, the public catalog) is NOT a website
      and is never billed. Anything that predicts a site's cost goes through
      it: `decideChange` (a first site bills the website price, so a shop
      that may not add is refused — unless the website price is blank on
      Admin, which bills nothing), the Websites screen's
      `newWebsiteCents` / `addSiteIntro` (website-billing.ts), Admin >
      Websites billing's per-store total. Settings → Websites opens the add
      form from "Add another website" (open under "Add your website" when the
      store has none) with what it is and what it costs.
      Written ONLY by `syncShopAddons` (computes from the database, compares
      with Stripe itself, ONE request); `tenant_addon_items` is only its
      mirror. A site change goes through `changeSitesWithBilling`: billing
      MORE = Stripe first, then the site (refused = nothing written); the same
      or LESS = the site first, then Stripe (never undone; nightly
      `reconcileAddons` retries). **No proration** on any change: it starts /
      stops on the next bill, nothing is charged at once.
    - Who may add (`addonEligibility`): active or trialing, or comp; else
      `billing_required`. Removing is never refused.
    - Prices: `billing_addon_prices` numeric(18,4) whole cents, money via
      `amountToCents` only; yearly Price = 12 × monthly, the item's interval =
      the plan's. Saved ONLY on Admin > Add-ons billing (named
      "Websites billing" until 2026-12-17; same page)
      (`/admin/billing/websites`, `saveAddonPrice`: Stripe first, then
      amount + ids, platform audit `website_addon_price`). Subscribers keep
      their old Price until "Move subscribers" (`syncShopAddons({ movePrices
      })`); reconcile never moves one.
    - Every add-on Price / Product carries `metadata.sol_kind = 'addon'` +
      `sol_addon_code`; the plan item is found ONLY by `planItemOf`
      (`sol_kind 'plan'` or a plan product) — never `items.data[0]`. A plan
      change of interval moves the add-on items in the same request
      (`intervalSwapOps`).
    - Every Stripe Idempotency-Key names EVERY parameter of its request
      (`idempotencyKeyFor`); a sync key adds a run id (a repeat add must not
      replay an old answer).
    - Comp (`tenants.website_billing_comp` + reason) is written ONLY by
      `tenant_website_comp_set()` (guard trigger, audits; on = lifts a
      suspension; off with no live subscription — none, or cancelled /
      incomplete / incomplete_expired — suspends the sites at once,
      patches/0258). Eddy's Jewelers is comp. A comp shop has no items and is
      never suspended.
    - **Premium = a style with a price.** The catalog is Tocoloro's file
      (`TOCOLORO_STYLE_CATALOG_URL`) cached in `storefront_styles` /
      `_colors`, written ONLY by `storefront_style_catalog_apply()` (daily
      cron `style-catalog` + Refresh now; a failed read changes nothing);
      a style it hints premium is NOT offered until priced. A new or changed
      site pair must be live in the cache (trigger → `storefront_style_unknown`);
      a removed style stays on its sites, still billed, one-way to leave.
    - A Sol subscription that ENDS (`customer.subscription.deleted`, after
      Stripe's dunning) sets `storefront_sites.billing_suspended_at` → the
      API answers 403 `site_suspended`; active / trialing again lifts it.
    - **Billing counts only APPROVED sites** (patches/0265: billing starts at
      approval). `billableSites()` (addons.ts, tested) is the ONE filter —
      `loadAddonState` and Admin > Websites billing (`buildWebsitesAdmin`,
      which lists not-approved sites apart) use it; Settings → Websites
      predicts cost from the approved count. Adding, restyling or deleting a
      site that is not approved changes nothing on the bill; Sol's Approve
      bills it, a withdrawal unbills it.
    - Revenue (rule 50): add-on items × price count only for ACTIVE
      subscriptions (`revenueSummary`), trials apart. Prices that cannot be
      read show the add-on line "unavailable" and leave it out — never $0.
    - A plan change of INTERVAL prorates per Stripe (the plan's own
      behavior): the add-on items moved with it are charged that day with
      the plan — Eddy was told. Every other add-on change has no proration.
    - A price set to 0 takes that item off every subscriber at the next
      nightly reconcile (it is no longer wanted) — it does not wait for Move
      subscribers. Saving a price makes / turns on the NEW Prices first, saves,
      and deactivates the old ones LAST (a failure there is logged + audited
      `not_retired`, never fatal).
    - Every admin add-on action that calls Stripe checks Sol's own key FIRST
      (`platformStripeReady`, STRIPE_SECRET_KEY): `stripe_not_set_up`
      before anything is touched (the comp switch still saves — database only
      — and says Stripe was not updated).
    - `customer.subscription.deleted` for a subscription that is NOT the
      stored `tenant_subscriptions.stripe_subscription_id` is ignored (row,
      mirror and sites untouched); NULL stored = handled as before.
    - Billing unreadable in `changeSitesWithBilling`: a removal
      (`onlyRemoves`) is still written (left to the reconcile); anything else
      is refused `billing_unavailable`.
    - A suspended site is NOT live for links or pings: `siteOrderTemplate` /
      `siteLinks` skip it (Sol's own pages instead), and the ping cron never
      POSTs to it (`webhookTarget` → 'suspended': its pings wait hourly, not
      a try, until lifted or the 7-day limit).

71. **An RFID tag is an ALIAS of a piece or a pledged item — the tag table
    is asked first** (patches/0261; Eddy, 2026-12-16; plan
    `docs/superpowers/plans/2026-12-16-rfid-r1-r4.md`, R1 built). `rfid_tags`
    (column `epc` = the TAG ID: a UHF EPC or an NFC UID, upper-case hex,
    8–64) → ONE `inventory_item_id` XOR `collateral_item_id`; UNIQUE (tenant,
    epc) — a removed tag linked again re-points its row; ≤ 1 active per item.
    RLS on, NO policy: `src/lib/rfid/server.ts` (service role) after the
    check. The chip carries the opaque ID only, never a price / customer.
    - Written ONLY by `rfid_link_tag` / `rfid_retire_tag` (service_role,
      `src/app/(staff)/rfid-actions.ts`, permission `inventory.rfid_tags` —
      manager + pawn clerk, catalog 19; audited `rfid_tag_link` / `_replace` /
      `_retire`) and the lifecycle triggers: sold / scrapped / deleted →
      retired; back in stock or restored → the latest tag re-activated when
      it was retired automatically; a transfer moves it with the piece;
      forfeit RE-POINTS the collateral's tag to the new piece (the inventory
      insert's `source_collateral_item_id`); redeemed / voided → retired, a
      reopened ticket gets it back. The triggers swallow errors (WARNING):
      tag bookkeeping never blocks a sale.
    - **Every hex code of 8–64 goes to the tag table FIRST** (`tagIdOf` →
      `rfid_resolve` in `resolveScan`, and inside `count_add_reads`); a
      linked tag wins, otherwise today's parsing. `parseScan` gives
      `{ kind: 'rfid' }` only when the code cannot be an inventory number
      (digits-only ≤ 12 stays one). `rfid_link_tag` refuses
      (`rfid_tag_is_a_code`) a tag ID that is already a SKU / number / legacy
      code / ticket number of the store — keep both sides.
    - Counts: a linked tag is stored under the piece's canonical code (one
      row with its barcode read); a retired tag is `unexpected` /
      `retired_tag`, an unknown hex code `unknown_tag`.
    - A link saves only when EXACTLY ONE tag ID arrived in the settle window
      (`pickSingleTag`, `useTagRead`): "Two tags were read…".
    - `settings.rfid_enabled` (off; owner, Settings → Tags & labels → RFID,
      copied by `tenant_copy_setup`) hides the RFID controls; a link is
      never hidden. The list's mark / "Needs RFID tag" read the computed
      field `rfid_tagged(inventory_items)` (checks `my_is_staff` inside).
    - Every RFID input is a plain text box a reader TYPES into. Eddy's
      ACR122U (NFC, one tag at a time) needs the helper
      `/downloads/sol-computer-setup.zip` ("Set up this computer": the helper at Windows startup as a tray icon + the Chrome fix for DYMO / Zebra, built by `scripts/computer-setup/build-zip.ps1` — rebuild it when a script in it changes); bulk sweeps (R2) need a UHF reader.
      No assistant lookup (no policy, rule 67); the guide is
      `docs/user-guides/rfid-tags.md`.

72. **The customer portal from the shop's website: a LINK, never data**
    (patches/0272-0273; Eddy, 2026-12-16; plan
    `docs/superpowers/plans/2026-12-16-portal-on-website.md`). The portal's
    tickets, IDs, balances, repairs and layaways NEVER go through the
    Storefront API (rule 69) — the website only links to Sol's portal.
    - By plan feature key (`subscription_plans.features`, shown on Admin >
      Billing): Basic nothing; Pro `portal_link`; Chain `portal_link` +
      `portal_own_domain`. Read ONLY through `loadPortalAccess()`
      (`src/lib/portal/access-server.ts`, rules in the pure tested
      `portalAccess`): a shop with `tenants.website_billing_comp` (rule 70 —
      Eddy's Jewelers, no subscription) gets both, whatever its plan; a shop
      with no subscription otherwise gets the lowest plan, as gates.ts does.
    - `GET /shop.portal` = `{ url }` | null (`portalLinkForShop`): Sol's
      `/portal/login?shop=<public_slug>` (`portalLinkUrl`). Documented on
      /developers (doc.test.ts checks it).
    - `/portal/login?shop=<slug>` shows the shop's logo + name
      (`portalShopBySlug`: active shop whose plan has the link, else the plain
      page) and the sign-in link goes ONLY to a customer of THAT shop (the
      action resolves the slug again, never trusts the form). The bridge
      (`/api/portal/sign-in-bridge?shop=`) looks the customer up AT that shop
      and signs out (this device) and refuses (`error=other_shop`) anyone
      else — magic link and password alike.
    - Settings → Customer portal (`/settings/customer-portal`, owner /
      chain_admin, not a permission key; card in SETTINGS_CARDS) shows the
      link; guide `docs/user-guides/customer-portal.md`.
    - **The portal on the shop's OWN address** (patches/0273, Chain):
      `portal_domains` (one per shop, host unique, a SUBDOMAIN — CHECK and
      `cleanPortalHost` in `src/lib/portal/own-domain.ts`, change both; RLS
      on, NO policy) written ONLY by `saveOwnAddress` / `checkOwnAddress` /
      `removeOwnAddress` (`own-domain-server.ts`): Vercel FIRST, then the row;
      removing: Vercel first (404 = already off), then the row is DELETED
      (audit keeps it). LIVE only when Vercel says verified AND
      `misconfigured: false` (`portalDomainLive`) — never on a guess.
      The Vercel calls (`vercel-domains.ts`, endpoints checked against
      Vercel's docs) go to Sol's OWN project (rule 17) with
      `VERCEL_DOMAINS_TOKEN` (write, server only — never the read-only
      `VERCEL_API_TOKEN` of System health) + `VERCEL_PROJECT_ID` /
      `VERCEL_TEAM_ID`; without the token the screen says "Not set up yet"
      and nothing is called. Tests never call Vercel.
    - **The proxy** (`src/proxy.ts`): a host listed in `public_portal_hosts`
      (pending AND live, only while the shop has the feature — the rule is
      INLINE in the view: a view's function calls are checked against the
      caller) serves ONLY `portalHostDecision`'s paths: /portal…,
      /auth/confirm, /no-tenant; '/' → /portal; everything else 404. /api is
      outside the proxy (each route keeps its own check; that host's cookies
      are a portal customer's). On that host the HOST names the shop for the
      sign-in page, its action, the bridge and the (portal) layout
      (`portalShopForRequest`), whatever ?shop= says.
    - **Every portal email link** (sign-in, staff "sign-in link", invite) is
      `/auth/confirm?token_hash=…` (`portalEmailLink`, generateLink's
      `hashed_token`) on `portalAddressFor(tenant).origin` — the own address
      while live, else Sol — never supabase.co. A failed portal link lands
      on /portal/login (`confirmErrorPath`). Portal payments return to the
      own address when paid from it (`portalReturnBase` → `returnBase`).
      `GET /shop.portal.url` = the own address once live; going live /
      changing / removing pings shop.changed (trigger, caught → WARNING).

73. **Shopify / WooCommerce are mirrors with a cash register: Sol is the
    master, a channel order becomes a sale ONLY through
    `channel_order_ingest()`** (patches/0275; Eddy, 2026-12-16; plan
    `docs/superpowers/plans/2026-12-16-shopify-woocommerce.md`, design
    `PLAN-2026-12-15-rfid-and-sales-channels.md` PART 2). C1 is the shared layer (no
    network); Shopify is C2 (patches/0276, the last bullets); WooCommerce C3.
    Everything is in `src/lib/channels/`.
    - Tables `sales_channels` (one per shop + kind; tokens ONLY in the Vault),
      `channel_listings`, `channel_outbox`, `channel_events`,
      `channel_orders`, `channel_order_items`: RLS on, NO policy — service
      role after the check (`channels-server.ts`). Their value lists
      (`types.ts`) are CHECKs in 0275 — change both. Not copied by
      `tenant_copy_setup`; `channel_outbox` is in `EXCLUDED_TABLES` (a job).
    - **What may go out = the public view's predicate**
      (`storefront_item_listed` + `storefront_tenant_listed`, rule 69):
      pledged, held, hidden, unpriced, firearm → never published.
      `channel_listings_publish` / `_remove` (permission
      `integrations.channels`, managers by default; owner / chain_admin
      always) write listings and queue work. Connecting a channel is owner /
      chain_admin, NOT a key (a login + a bill, like Websites).
    - **ONE hook for "left available"**: the STATEMENT-level trigger
      `trg_channel_inventory_upd` (rule 69's discipline: set-based, one
      BEGIN … EXCEPTION per statement, never blocks the write) queues
      `set_quantity` for every live / pending listing whose sellability
      changed and `upsert_product` when a listed field changed. Never add a
      per-path "push gone" call: every path that sells, holds, reserves,
      transfers, hides or deletes a piece is covered by it. ONE waiting row
      per (listing, kind); a change after a claim sends again (`requeued_at`).
      The QUANTITY is worked out when the row is claimed
      (`channel_outbox_claim`), never stored.
    - **The outbox**: `/api/cron/channel-outbox` every minute (withCronLog,
      CRON_JOBS) + `kickChannelOutbox(tenantId)` with `after()` right after a
      counter sale (`sale-core.ts`). The run logic is `runOutbox` /
      `planStep` (`outbox.ts`, tested with the FAKE adapter); results through
      `channel_outbox_done` only (sent / skipped / ended / wait / failed;
      gives up 24 h after the first try, 7 days after the change). A channel
      with no adapter (`registry.ts` — none in C1) WAITS, nothing is lost.
    - **Every channel is ONE interface, `ChannelAdapter`** (upsertProduct,
      setQuantity, endListing, verifyWebhook, parseWebhook — `types.ts`).
      `FakeChannelAdapter` is for tests only, never registered. Products come
      from `channelProduct()` (the feed's mapping, public view only, stable
      image route; `productHash` skips an unchanged push).
    - **An order in**: verifyWebhook → parseWebhook → `orderPayload` (shape
      only, amounts as decimal strings) → `channel_order_ingest()`
      (`ingest.ts` / `ingest-server.ts` — C2's routes call it; the channel is
      found from the verified delivery, never the body). The database: event
      UNIQUE per channel + remote id (the same delivery twice = the first
      answer, one sale), order UNIQUE per channel + remote order id, then
      `channel_order_try_book()` locks the pieces in id order and re-checks
      everything (available, public view, listed there, consignment floor
      INCLUDING the order-discount share, banned customer, totals add up, USD,
      > 0). All good → the sale is booked like `online_order_settle` (NOT
      `sale_create`: no register, and the tax is what the channel COLLECTED —
      never recomputed): `sales.channel` = kind, lines + Shipping line, ONE
      payment method 'other' of the shop's "Shopify" / "WooCommerce"
      `payment_types` row (made INACTIVE so the counter never offers it),
      pieces sold, `sale_complete`. Anything wrong → `needs_attention` with
      the reason + per-line detail, NO sale. The booking is a sub-block: any
      trigger refusal rolls the whole sale back (`sale_refused`) — never
      half. "Try again" = `channel_order_retry` (same function); "Mark
      handled" = `channel_order_resolve` (note required); both 'pos.sell'.
      The reasons are `ATTENTION_REASONS` AND the CHECK — change both (and
      the words in en / es).
    - **Not drawer money**: `loadDrawerCash` counts `sales.channel =
      'counter'` ONLY (an online or channel sale's money is the website's /
      channel's). The Daily register shows Shopify / WooCommerce on their own
      tiles; sales and sales tax reports count them like any sale (flat, one
      rate). A refund on the channel does not come back by itself (staff run
      the Sol return).
    - **Billing** (decision 4): add-on code `channel` × connected channels
      (status ≠ disconnected), none included, through `syncShopAddons` /
      `changeSitesWithBilling({ nextChannels })` (rule 70: Stripe first when
      it bills more, no proration, comp pays nothing). Price on Admin >
      Websites billing.
    - Guide `docs/user-guides/sales-channels.md`. No assistant lookup (the
      tables have no policy).
    - **Shopify (C2, patches/0276)** — `src/lib/channels/shopify/`, every
      call checked against shopify.dev 2026-12-16. GraphQL Admin API ONLY,
      version `SHOPIFY_API_VERSION` (config.ts, '2026-10'); scopes
      `SHOPIFY_SCOPES` (write_products, write_inventory, read_locations,
      read_orders, write_publications). Env `SHOPIFY_CLIENT_ID` /
      `SHOPIFY_CLIENT_SECRET` (server only; unset = "Not set up yet", no call).
    - **Connect = authorization code grant** (oauth.ts, tested):
      `/api/channels/shopify/start` (owner / chain_admin, state cookie =
      nonce|Sol shop|store) → Shopify → `/callback` (`checkCallback`: state,
      hex query HMAC, anchored `*.myshopify.com`, fresh timestamp, same Sol
      shop) → `expiring: '1'` token pair. Tokens ONLY in the Vault
      (`shopify_access_token` / `shopify_refresh_token`), their clocks on
      `sales_channels`; refresh 5 min early under a lease
      (`token_refresh_lease_until`) — the refresh token ROTATES, never two
      refreshes at once; a 401 refresh = 'error' `reconnect_needed`, tokens
      cleared (tokens-server.ts). `/launch` (the App URL) only opens the
      settings page with the store filled — the flow always starts in Sol.
    - Lifecycle (connect-server.ts): OAuth → row 'disconnected' (not billed)
      → location picked → `changeSitesWithBilling({ nextChannels })` (rule 70
      order) → 'connected' + `location_ref` + Online Store `publication_ref`
      → webhooks (`ensureWebhooks`, uri `/api/webhooks/shopify`). One store
      ↔ one Sol shop (unique index on the domain while not disconnected).
      Disconnect sets every listed piece to 0 on Shopify FIRST, deletes Sol's
      webhooks, clears tokens, then 'disconnected' (a removal, never refused).
    - **Push** (adapter.ts): a piece = ONE product, one variant (SKU, DENY,
      tracked), quantity 1 / 0 at the location. Create = productSet (+ photos
      by the stable public URL) → metafield `sol_jewelry.images` → publish.
      Update = productUpdate + productVariantsBulkUpdate; photos only when the
      metafield key differs. Quantity = `inventorySetQuantities` with
      `changeFromQuantity` = `pushed_quantity` (claim answers it,
      `o_pushed_quantity`) + `@idempotent`: stale → read; equal = done; Sol
      wants less = set from the read count; Sol wants MORE than Shopify has =
      NOT written (`channel_count_lower`, retried; an order is coming). End =
      DRAFT, never deleted. Multi-unit grouping is Eddy's open TODO (plan
      file) — never push a grouped count without his decision.
    - **Webhooks**: HMAC (base64, client secret) on the RAW body or 401;
      the shop from `X-Shopify-Shop-Domain`; dedupe key `X-Shopify-Webhook-Id`.
      orders/create + orders/paid → `ingestChannelWebhook` (only
      `financial_status = 'paid'` is booked). Everything else →
      `channel_event_apply()` (raw body in channel_events, deduped):
      orders/cancelled / refunds/create stamp `channel_cancelled_at` /
      `channel_refunded_at` (shown on the order, nothing undone);
      products/delete ends the listing; app/uninstalled → disconnect (after
      the answer); privacy topics stored + audited. 64-bit ids: use
      `admin_graphql_api_id`, or the raw text (`rawIdOf`) — never JSON numbers.
    - **Link by SKU** (`integrations.channels`): exact SKU, one-variant
      product, stocked at the location (`sortVariants`), written only by
      `channel_listings_link()` (live, Shopify's count as `pushed_quantity`,
      then an upsert — Sol overwrites). Never guessed; products Sol does
      not have come in ONLY through Import products (below).
    - **Nightly** `/api/cron/channel-reconcile` (withCronLog, CRON_JOBS):
      webhooks made again, `compareListings` → `fixesFor` (a count ABOVE
      Sol's and price / SKU / status / publication → sent again via
      `channel_outbox_queue()`, hash cleared; a count BELOW only reported),
      report on `sales_channels.reconcile_report`.
    - Before go-live outside the app owner's organization: the IP allowlist
      (Dev Dashboard → Settings, ASN option for Vercel) — Shopify requires it
      for custom apps (new installs 2026-11-20, all 2027-01-01).
    - **WooCommerce (C3, patches/0283)** — `src/lib/channels/woocommerce/`.
      REST API v3 (`<site>/wp-json/wc/v3`), the owner PASTES a consumer key +
      secret (Read/Write) — no app. Vault kinds `woocommerce_consumer_key`,
      `woocommerce_consumer_secret` and `woocommerce_webhook_secret` (Sol
      makes it, new on every connect). `shop_domain` = the SITE address,
      `cleanSiteUrl()` AND the CHECK `sales_channels_woocommerce_site` —
      change both (https, no port / query, path allowed, /wp-admin cut off).
    - **Every call to a shop's site goes through `wooCaller`**
      (`http-server.ts`): node https + `guardedLookup` (the rule-69 SSRF guard,
      checked at connect time), no redirects (a 3xx names where it pointed),
      answer capped, Basic auth then the key in the query on a 401 (hosts that
      strip Authorization). Never plain fetch to a typed address.
    - Connect (`connectWoo`, owner / chain_admin): `checkSite` (API answers —
      else permalinks "Plain"; keys; USD only; an empty `products/batch` proves
      WRITE) → Vault → row → `changeSitesWithBilling({ nextChannels })` →
      Sol's webhooks (`ensureWooWebhooks`: order.created, order.updated,
      product.deleted, each to `/api/webhooks/woocommerce/<channel id>` with
      the channel's secret; a disabled one switched on, duplicates deleted).
      Disconnect: stock 0 (batch), webhooks deleted, Vault cleared, billing.
    - **Webhooks**: the CHANNEL comes from the URL, the HMAC
      (`X-WC-Webhook-Signature`, base64 SHA-256 of the raw body) proves it —
      `X-WC-Webhook-Source` is never trusted. The ping (`webhook_id=<n>`) is
      answered 200. Paid = processing / completed with a paid date, or
      completed (`wooOrderPaid`: COD waits for completed). A cancelled /
      refunded order.updated → `channel_event_apply` (noted, nothing undone).
    - **The poll** `/api/cron/channel-poll` (every 5 min, `CRON_JOBS`): orders
      MODIFIED after `sales_channels.orders_polled_at` (2-min overlap) → a paid
      one Sol lacks → `ingestChannelOrder` (ingest-server.ts: the SAME
      `channel_order_ingest()` as a webhook, no signature — Sol asked with its
      own keys); orders sorted by creation date (`orderby=modified` is not
      documented for orders), the watermark moves to the latest change ONLY
      after every page was read and every order handled (else nothing moves —
      a re-read is safe, known orders are skipped — and the run fails). It is
      what makes orders dependable on self-hosted sites; never drop it.
    - Push (`WooCommerceAdapter`): one SIMPLE product per piece, its id = all
      three RemoteIds, `manage_stock` 1 / 0, `backorders: no`, meta
      `_sol_jewelry_suite` (a lost create is ADOPTED, a shop's own SKU →
      `sku_taken_on_channel`) and `_sol_images` (photos sent only when they
      change, as `/s/<slug>/img/<id>.jpg?w=1600` — the photo route takes a
      `.jpg` ending). No compare-and-swap on WooCommerce: the count is READ
      first, `decideQuantity` = Shopify's rule (never raise a count the site
      lowered). End = draft. Link by SKU: `sortWooProducts` (simple, unique
      SKU) → `channel_listings_link`. Nightly: `compareWooListings` + the
      shared `fixesFor` / `queueFixes` (`src/lib/channels/reconcile-server.ts`,
      shared with Shopify).
    - **Import products** (Eddy, 2026-12-16: a store that connects brings its
      existing products in; both channels, `integrations.channels`, Settings
      → the channel → Import products). The rules are the pure tested
      `src/lib/channels/import.ts` (`candidateFromShopify` /
      `candidateFromWoo` → `sortImport` → `planImport`); reads + writes
      `import-server.ts` (`previewChannelImport`, `importChannelProducts`).
      Offered: active / published, ONE variant (Woo: simple), stocked at Sol's
      location, in stock, priced, SKU not a live Sol piece (that is Link by
      SKU), not already linked or imported. Stock N → N pieces (≤ 50 per
      product, ≤ 200 per run — refused whole, never cut). ONLY piece 1 is
      linked (`channel_listings_link`, then `channel_outbox_queue`
      upsert): Sol then pushes 1 — never a grouped count (Eddy's open TODO).
      Piece 1 keeps the channel SKU only when `usableChannelSku` (never an
      `INV-…` shape — a later automatic number would collide; never `"` /
      `\`) and no Sol piece, deleted included, has it; else ''. Pieces:
      inserted with the PERSON's client through `inventoryItemCreateSchema`,
      `new_stock`, available, cost 0 / acquired_cost NULL (reported "cost
      to fill in" — Shopify's unitCost is NOT read: with granular
      permissions it needs "View product costs" and an access error fails
      the whole query), `import_source` = the channel, `import_ref` =
      `<product id>#<n>` (patches/0089's unique index — a re-run never
      doubles a piece). The import READS THE PICKS AGAIN from the channel
      (never the browser's copy) and reports what changed. Photos (≤ 6) via
      the shared `copyRemotePictures` (`src/lib/uploads/remote-pictures-server.ts`,
      also behind `copySupplierPictures`; bytes sniffed JPG / PNG / WebP):
      Shopify ONLY `cdn.shopify.com` (`shopifyImageAllowed`, plain fetch —
      a fixed host); WooCommerce ONLY the connected site's host + its
      subdomains (`wooImageAllowed`), fetched ONLY through
      `fetchSitePicture` (http-server.ts, the guarded request). Online
      catalog off / link refused = the pieces stay, unlinked, reported. One
      audit row per run, `channel_import`.

74. **A counter card payment over the store's ID limit needs the customer's
    ID — and Sol keeps the proof** (patches/0284; Eddy, 2026-12-16: "to
    prevent chargebacks … we have proof of the customer"). Settings → General
    (owner / chain_admin, not a key): `settings.card_id_min_amount` (ID on file
    and current) and the optional `card_details_min_amount` (+ phone and full
    address); NULL = off; a CHECK keeps the second ≥ the first. Only the CARD
    part counts (reader, card machine, a card payment type, a split's card
    lines — `cardPartOf`); online payments are not covered.
    - **Every counter path that takes a card calls `cardIdGate` BEFORE it
      charges or records the card, and `recordCardIdCheck` after**
      (`src/lib/pos/card-id-server.ts`; rules pure + tested in
      `src/lib/pos/card-id.ts`). Wired: New sale (card machine, split, reader —
      the form sends `card_amount` so it is checked before the sale is
      written, then again with the real amount), New layaway down payment, the
      sale page's Add payment (reader, card machine, tenders), layaway payment
      and Pay together, pawn Record payment / Pay together / Redeem, repair
      deposit (`collectRepairDeposit` takes a REQUIRED `customerId`) and
      pickup. Every reader ticket charge goes through `startTicketReaderCharge`,
      whose `cardId` argument is REQUIRED. A new card path does the same.
    - `card_id_checks` is the evidence: one row per card payment over the
      limit (customer + ID as it was, phone, email, address, ID scan paths,
      who, when, amount, `record_id` + `payment_ref`), or a manager OVERRIDE
      (permission `pos.card_id_override`, catalog 22, managers by default; the
      person signed in or a counter PIN, reason ≥ 3) taken by the clerk who
      asked, same kind + customer, up to its amount, 30 min, once. Append-only
      (guard trigger: an override gets used_at / record_id / payment_ref once).
      RLS on, NO policy. A failed evidence write never undoes the payment: it
      is audited `card_id_evidence_failed`.
    - A refusal is ONE code string (`card_id_required|kind|cents|customer|
      missing|need`, `cardIdRefusalCode`) — never translated (`cardIdOr`); the
      screens show `<CardIdNotice code>` (what is missing, a link to the
      customer, the override). Not copied by `tenant_copy_setup`.

75. **A piece keeps the spot price of the day it was added — gold or silver
    only — and only the database writes it** (patches/0285; Eddy,
    2026-12-17: "only if the piece is gold … if is silver the market value of
    silver, anything else disregard"). `inventory_items.spot_at_add_metal`
    ('gold' | 'silver') / `spot_at_add_oz` (USD per troy oz, PURE metal) /
    `spot_at_add_fetched_at`, all three or none (CHECK). Written ONLY by
    the trigger `trg_inventory_spot_at_add` (every insert path — New item,
    buy, forfeit, receiving, imports): the newest `spot_prices` row at the
    piece's `created_at`, no older than 3 days, else nothing
    (`inventory_spot_at`: gold = the 24k row, silver = 'fine' / 0.999).
    Frozen after; a metal moved to the OTHER family is priced again at
    `created_at`, platinum & co. clear it. Imported pieces get the spot of
    their import day like any piece (patches/0287, Eddy: the imports carry no
    other date — acquired_at = import day). The gold family is
    `inventory_spot_family()` = gold / rose_gold / white_gold — mirrors
    `meltMetalFromItem`; change both. Shown under Sourcing (`SpotAtAdd`).
    - **Custom fields**: `inventory_items.custom_fields` JSONB
      [{label, value}], ≤ 20 (CHECK); every other rule is
      `parseCustomFields` (`src/lib/inventory/custom-fields.ts`, tested:
      label ≤ 40, value ≤ 500, a value needs a label, no label twice) —
      change both. Saved by the New item / item page form through the hidden
      `custom_fields` input (`CustomFieldsEditor`); suggestions from
      `inventory_custom_field_labels()` (SECURITY INVOKER). STAFF ONLY: never
      in a public view, the Storefront API, a channel or a tag.
    - **Stone certificates**: `inventory_item_stones.certificate` = the
      report NUMBER (≤ 60), `certificate_lab` (≤ 40), `certificate_details`
      (≤ 2,000) — CHECK and `inventoryStoneSchema`, change both. A stone is
      changed only by `updateInventoryStoneAction` (audit `stone_update`,
      old / new). Staff only, like custom fields. Editing a piece, its stones
      and its fields stays any staff member (requireStaff), as before.

76. **Sol's plans v2 — prices and limits, not module switches** (patches/0286;
    Eddy, 2026-12-17, from the Dec 16 pricing sheet, "not set in stone"; no
    subscribers existed). `subscription_plans`: starter 39 / pawn 99 /
    jewelry 129 / jewelry_suite 159 / jewelry_pawn_suite 179 / chain 299 a
    month (promo 19 / 59 / 79 / 89 / 99 / 149), yearly = 10 x monthly, users 1 / 6 / 6 / 6 / 6 / 20, Chain 3
    locations, no loan cap; basic / pro switched off (kept). Which modules a
    store uses is STILL the per-store `tenants.has_*` switches: a plan's
    `features` describe it and gate only portal_link / portal_own_domain /
    multi_shop (as before) and `channel_sync_included` (Chain: no Shopify /
    WooCommerce add-on item — `planIncludesChannels`, every
    `wantedAddonItems` caller passes `channelsIncluded`). Online catalog is
    on every plan but Starter (Eddy) — descriptive until gating is built.
    The repair tracking page + ready reminders (`repair_tracking`,
    patches/0299) are on every plan with Repair, Jewelry included (Eddy,
    2026-12-17) — descriptive too.
    - **A comp store gets the TOP plan** in every plan gate
      (`resolveActivePlan`, `src/lib/saas/gates.ts`) — never the lowest-plan
      fallback (Starter).
    - **"Promotional 2027" — the promo price** (patches/0286 → 0289; Eddy,
      2026-12-17; first called "founding", renamed everywhere).
      `subscription_plans.promo_price_*_cents` (+ Stripe ids, made by the plan
      sync, cycle tags promo_monthly / promo_yearly). `platform_settings`
      'promo' = { name, per_state 20, months 6, open_until 2027-12-31 } (Admin >
      Billing → Promotion). A store is put on it ONLY by
      `tenant_promo_price_set()` (Admin > Billing row switch; refused without a
      state, past the state's limit — per `jurisdiction_code`, advisory lock —
      or after open_until in the shop's day; guard flag `app.promo_price_write`
      on every promo column, audited). The months start when the subscription
      first lands on a promo price (`tenant_promo_start`, the webhook, once).
      The two reviews (Capterra, Sol's website) are recorded by the superadmin
      (`tenant_promo_review_set`); with BOTH the store keeps the price for life
      while subscribed. Without both, the daily job `/api/cron/promo-expiry`
      (`endExpiredPromos`) moves the subscription to the LIST price, no
      proration, Stripe first, then turns the promo off (promo_ended). The
      subscription ending turns it off too (subscription_ended) and frees the
      place in the state. A month before the end (PROMO_REMINDER_DAYS, `promoReminderDue`)
      the same job emails the owners ONCE (message kind `saas_promo_ending`,
      `sendDunningEmail`, EN + ES, the missing review(s) + the review links of
      the setting); `tenants.promo_reminded_at` only by `tenant_promo_reminded`
      (patches/0290), set only when an email went out, cleared when the promo
      is turned off. A plan change pays the NEW plan's promo price.
      **The website review checks itself** (patches/0293; Tocoloro's reviews
      API, channel T-11): with `SOL_REVIEWS_API_KEY` (rvk_…, Vercel; optional
      `SOL_REVIEWS_API_URL`) set, `websiteReviewLink` gives each store ONE
      personal link (`promo_review_invites`, asked again only near expiry —
      asking kills the old link) on its Billing page and in the reminder
      email, and `syncWebsiteReview` (Billing page + the daily promo job,
      BEFORE it decides) records a submitted review through
      `tenant_promo_review_set` (actor NULL). It reads ONLY `reviewed` —
      never the rating or status (FTC: any honest review counts) — and never
      UNticks. Not set up / unreachable = the manual tick, as before
      (`src/lib/saas/website-review*.ts`). Capterra stays a manual tick.
      Every rule is `promoState` / `promoApplies` / `planPrice`
      (`src/lib/saas/promo.ts`, tested) through `loadPromo`
      (`promo-server.ts`): checkout, change-plan, the owner's Billing page
      (banner, EN + ES `billingPromo`), the job. The webhook sets
      `tenant_subscriptions.promo_price` from the plan item's price; revenue
      (`monthlyCents`) and the signup email read it.
    - **Who counts as a user of the plan** (Eddy, 2026-12-17: "the mobile phone
      user does not count"): active staff memberships ONLY. NOT counted: a
      person locked to quick intake (`user_tenants.quick_intake_only`, the
      phone — rule 64), portal customers (role client), inactive members, and
      Sol's own superadmin; one person counts once across a chain. The ONE
      rule is `isPlanUser` / `planUserIds` (`src/lib/saas/plan-users.ts`,
      tested) — every count goes through it.
    - **The user limit and extra users are BUILT** (patches/0291; Eddy,
      2026-12-17: "build the user billing control"). A chain's users count on
      its HQ (`billingStoreOf`, `src/lib/saas/plan-users-read.ts`) against
      that store's plan `max_users` (no subscription = the lowest plan, like
      the gates; comp = no limit). Above it each user is the add-on
      `extra_user` (rule 70: `wantedAddonItems({ extraUsers })`, one writer
      `syncShopAddons`, Stripe first when it bills more, no proration), its
      price on Admin > Websites billing ("Extra user"; Sol's sheet: $10).
      Price blank / 0 = NOT SOLD: the plan's number is a hard limit
      (`seatDecision` → `plan_user_limit`). Every membership change that can
      add or remove a plan user goes through `changeUsersWithBilling`
      (`plan-users-server.ts`; invite — checked by `checkUserChange` BEFORE an
      account is made —, Reactivate / Deactivate, the quick-intake lock), which
      recounts the whole chain before and after (`planUsersAfter`, never ±1).
      A new writer of `user_tenants.is_active` / `role` / `quick_intake_only`
      goes through it too. Nobody is ever switched off for being over the plan
      (a downgrade): only adding is refused; the nightly reconcile moves the
      extra-user quantity after a plan change. Shown on Team and Billing
      (`PlanUsersCard`, `loadPlanUsersView`); refusals are one code string
      (`planUserErrorCode` → `usePlanUserError`).
    - **Extra locations are BUILT the same way** (patches/0300; Eddy,
      2026-12-17: "build the extra location for 69"). A location = an active,
      not deleted store that is not a `chain_hq` (`isLocation`,
      `src/lib/saas/plan-locations.ts`, tested), counted on the billing store
      (the chain HQ, else the store) against its plan's `max_locations`
      (Chain 3, others 1; no subscription = the lowest plan; comp = no limit).
      Above it each is the add-on `extra_location` (`wantedAddonItems({
      extraLocations })`, one writer `syncShopAddons`, Stripe first, no
      proration), price on Admin > Add-ons billing ("Extra location"; sheet
      $69). Blank / 0 = NOT SOLD: a hard limit (`plan_location_limit`) — New
      tenant's "Skip the plan check" lifts ONLY that refusal (a priced one is
      still billed). Every change that adds or removes a location goes
      through `changeLocationsWithBilling` (`plan-locations-server.ts`): New
      tenant (a branch) and Enable / Disable a store. Counted ONLY by
      `countLocations` (plan-locations-read.ts); the plan's limits are read
      ONLY by `billingPlanLimits` (plan-users-read.ts, shared with users).
      Known gap: `tenant_convert_to_chain` leaves the subscription on the
      store, while users and locations bill on the HQ — a chain's
      subscription must be on its HQ (Admin > Billing) before it is billed.
    - Not built yet (sheet): webpage setup fee + bundle, data migration fee, messaging
      overage (stores send from their OWN Twilio / Resend — Sol does not
      count their messages), gating modules by plan.

77. **Two-way texting: a customer's text reaches the shop's Text inbox, and a
    reply goes only to someone who may be texted** (patches/0295-0296; Eddy,
    2026-12-17). Rules in `src/lib/inbox/text-inbox.ts` (tested), reads and
    the reply in `src/lib/inbox/server.ts`.
    - **In**: Twilio POSTs to `/api/twilio/inbound/<tenant id>`. The request
      must carry the shop's AccountSid AND a valid `X-Twilio-Signature`
      (`validTwilioSignature`: HMAC-SHA1 with the shop's auth token over the
      EXACT address from `inboundWebhookUrl` + the sorted form fields — the
      test reproduces Twilio's documented example). Anything else = 403,
      nothing written. Never loosen it: it is what keeps strangers out of a
      shop's inbox. `text_inbox_messages` (RLS on, NO policy): one row per
      Twilio message id, frozen but for read_at / read_by, no delete. Sol
      answers Twilio with empty TwiML — it never auto-replies.
    - A conversation is a PHONE (`phoneKey` = last 10 digits;
      `text_phone_key()` in SQL — change both), never a customer: two
      customers may share a phone, a stranger may text. Outgoing lines of a
      conversation are the `message_log` SMS rows to that phone (reminders
      included).
    - **STOP** (Twilio's words, `optOutOf`: the whole message is the word)
      records 'no' on every customer with that phone through
      `customer_text_consent_set` (source stop_reply), like a refused send.
    - **Out**: `sendInboxReplyAction` (permission `customers.text_inbox`,
      catalog 23, manager + clerk) → `sendInboxReply` → `dispatchInboxReply`
      (kind `inbox_reply`; the third narrow way out beside `dispatchMessage`,
      with `dispatchLiveOrderText`). Rule 39 stands: `replyRule`, decided on
      the server at send time, allows ONLY a customer with `text_consent =
      'yes'` (any time, no footer) or a number that texted the shop within
      `REPLY_WINDOW_DAYS` (7; the STOP footer goes on); never after STOP or a
      recorded no. Never text a number from the inbox any other way.
    - **The switch** is the OWNER's (Settings → Communications → Two-way
      texting, `setTextInboxAction`, not a key): Sol finds the Twilio webhook
      that receives the shop's texts (`findInboundTarget`: the number's
      SmsUrl, or its Messaging Service's InboundRequestUrl), keeps what was
      there (`settings.text_inbox_previous_url`) and points it at the shop's
      own address; OFF puts it back. A webhook that already points elsewhere
      is NEVER replaced without the owner's confirm (it names the host).
      **Do NOT turn it on at Eddy's Jewelers while it sends from Luna Azul's
      Twilio number (rule 17's open exception): it would take Luna Azul's
      incoming texts.** Not copied by `tenant_copy_setup`.
    - Menu link `/messages` (MENU_LINKS + Sidebar + proxy prefix), a dot for
      unread (`countUnreadTexts`). Pictures are counted, not kept. Guide
      `docs/user-guides/text-inbox.md`. No assistant lookup (no policy).

78. **Sol's own logo and the self-service cancel** (Eddy, 2026-12-17).
    - Logo: Admin > Contact. PNG / JPEG ≤ 1 MB, sniffed + shrunk like a
      shop's (rule 41), private `brand-assets` bucket under `platform/`,
      path in `platform_settings` 'logo', written only by
      `savePlatformLogo` / `removePlatformLogo`
      (`src/lib/platform/logo-server.ts`, superadmin, audited). Documents
      embed `loadPlatformLogo()` as a data URI (CRM letters today); a new
      Sol-branded document adds it the same way.
    - Cancel: the owner's Billing page → Cancel subscription
      (`setSubscriptionCancelAction`, owner / chain_admin): Stripe
      `cancel_at_period_end` FIRST, then Sol's row; "Keep my subscription"
      takes it back; no refund, no proration; Sol's contact is emailed; a
      subscription set by hand (no Stripe id) is refused (`by_hand`). The
      end itself is still `customer.subscription.deleted` (rule 70).

79. **The firearm buyer check-in is NOT a Form 4473, and must never become
    one** (patches/0297-0298; Eddy, 2026-12-17: "build the emailed 4473").
    ATF Form 4473 says "Prepare in original only at the licensed premises" and
    the buyer personally completes and signs their section (ATF's licensee
    guide). ATF's sites could not be read from here: ATF Ruling 2016-2 itself
    was NOT verified — confirm with ATF or counsel before a store relies on
    this (rule 43).
    - What it is: the buyer's OWN identifying details (name, address, county,
      place and date of birth, height, weight, sex, ethnicity, race,
      citizenship), typed by the buyer at `/f/<code>` from a link the store
      emailed or a QR code at the counter, shown to staff on the customer's
      page (`BuyerCheckinCard`). **Never add to it: the form's yes / no
      eligibility questions, a signature or certification, a Social Security
      number, an alien / admission number.** `cleanAnswers`
      (`src/lib/ffl/buyer-checkin.ts`, tested) keeps ONLY the fields it knows.
    - `ffl_buyer_checkins` (RLS on, NO policy): one live link per customer;
      only the SHA-256 of the code is stored; the link lasts 7 days; answers
      are cleared when staff press Done / Cancel (guard trigger) and 30 days
      after the link was made. Not in the data export, not copied.
    - Who: `fflContext()` (permission `pawn.firearms` + `tenants.has_firearms`).
      The email is `dispatchMessage` kind `ffl_buyer_link`, written by the
      SERVER (`WRITTEN_KINDS`), email only. The public page reaches a row only
      by its code and only for an active store with firearms.
    - It changes nothing in the gun log: the 4473 + NICS numbers are still
      recorded as before (rule 43).

80. **WhatsApp goes through KAPSO on RMS's account, and two-way texting is
    ONE billed add-on** (patches/0302; Eddy, 2026-12-17: "use RMS's Kapso
    account, include it in the $29 add-on"; modeled on Luna Azul, read only).
    Everything is in `src/lib/whatsapp/`. Twilio WhatsApp is GONE (never live):
    never send WhatsApp through Twilio again.
    - ONE platform key, Vercel `KAPSO_API_KEY` (X-API-Key; `kapso-client.ts`,
      server only). Each store connects ITS OWN number with a Kapso setup link
      (Facebook login, `meta_billing_mode: customer_managed` — Meta bills the
      store). Settings → Communications → WhatsApp (`WhatsappCard`,
      `whatsapp-actions.ts`), OWNER / chain_admin, not a key. The link returns
      to `/api/whatsapp/connected`: the store is the session's ACTIVE store,
      and `finishConnection` refuses a number that is not THIS store's Kapso
      customer's or is connected at another store; the per-number webhook is
      made BEFORE the row says connected. RMS's Kapso plan was upgraded
      2026-12-17 (room for more than one number).
      A store that moves to ANOTHER number: without an id in the redirect Sol
      takes the new one, never the previous (`pickConnectedNumber`, tested;
      several new ones = `several_numbers`), and deletes the old number's
      webhook (`deleteWebhook`, Kapso `DELETE /whatsapp/webhooks/{id}`; the new
      secret already refuses it). Moving a number to another Kapso customer is
      NOT in Kapso's API docs — do it in Kapso's dashboard.
      Numbers (Eddy, 2026-12-17): Eddy's Jewelers' WhatsApp = +1 656-232-0020
      (its texting number too); +1 813-598-6964 is SOL's own ("Sol Jewelry
      Suite", answered in Kapso's inbox; Admin > Contact WhatsApp) — never
      connect it to a store.
    - `whatsapp_connections` (one per store) and `whatsapp_sends` (one per
      message Sol sent, by wamid): RLS on, NO policy. The webhook secret is in
      Vault (`kapso_webhook_secret`), never a column.
    - **The words are in code** (`templates.ts`, tested against Meta's rules:
      UTILITY, NAMED params, never starting / ending with one, EN `en_US` + ES).
      `WHATSAPP_NOTICES` maps a message kind to its template; params come from
      the SAME vars dispatch builds for the SMS. Submitted on connect, sent only
      once APPROVED (`usableTemplate` asks Meta again at most every 15 min).
      Never rename a template in use (a new name = a new approval). A kind not
      mapped goes as a text. The old WhatsApp rows of message_templates are
      hidden on Settings.
    - **Sending is ONLY `dispatchMessage`** (step 5, `tryWhatsapp`): after
      `chooseChannel` (rule 39 — a WhatsApp message IS a text: consent 'yes'
      required), when connected AND (`channel === 'whatsapp'` or the store's
      `whatsapp_first`, `goesOnWhatsapp`), a template is approved, and the
      number did not fail 131026 in 30 days. Anything else, or a send WhatsApp
      REFUSED, goes as a text on the same number; an UNCERTAIN send is never
      sent again as a text. Each send keeps `fallback` (dispatch's own args);
      the webhook's `whatsapp.message.failed` claims `fallback_sent_at` ONCE
      and `sendWhatsappFallback` re-dispatches with `noWhatsapp` (text, else
      email when the store has no texting). Typed Sales CRM messages never go
      on WhatsApp (marketing would need MARKETING templates).
    - **The webhook** `/api/webhooks/kapso/<tenant>`: hex HMAC-SHA256 of the RAW
      body (`validKapsoSignature`) or 401; ignored unless connected. Received →
      `text_inbox_messages` channel 'whatsapp' (+ wamid; twilio_sid is SMS-only,
      CHECK) — the SAME Text inbox (rule 77), STOP recorded like a text STOP;
      delivered / failed → whatsapp_sends + message_log.
    - **Inbox replies**: WhatsApp only when the person's LATEST message came on
      WhatsApp and its 24-hour window is open (`replyChannel`, `sessionOpen`,
      checked again at send by `sendWhatsappReply`); else a text under
      `replyRule`. Connecting WhatsApp opens /messages even with the SMS switch
      off.
    - **Tabs** All / Texts / WhatsApp (`?c=sms|whatsapp`, patches/0308; Eddy,
      2026-12-17): a conversation is in a tab when the person WROTE on that
      channel (`text_inbox_thread_channels`, `inTab`); the tab shows only that
      channel's lines (`tabLines`). The reply takes the tab
      (`sendInboxReply({ via })`): 'sms' = always a text; 'whatsapp' = ONLY on
      WhatsApp — outside the 24-hour window it is refused `whatsapp_closed`,
      never sent as a text; All = the rule above.
    - **WhatsApp is its own permission** (catalog 26, `customers.whatsapp`,
      managers + clerks; Eddy, 2026-12-18). Which tabs a person opens is ONLY
      `inboxTabsFor(texts, whatsapp)` (text-inbox.ts, tested): both = All /
      Texts / WhatsApp; texts only = Texts (no WhatsApp line, replies as
      texts); WhatsApp only = WhatsApp. The page and `sendInboxReplyAction`
      both go through it (`allowedTab`, `replyViaOf`). Menu link
      `/messages/whatsapp` (redirects to `?c=whatsapp`) in MENU_LINKS + the
      Sidebar, so each role can hide it. Permissions for the inbox, WhatsApp,
      campaigns and text credit sit in the Roles page's `messaging` group.
    - **Business profile** (Settings → Communications → WhatsApp, owner): about /
      description / address / email / websites / vertical, read from and saved
      to Meta through Kapso (`/{phone_number_id}/whatsapp_business_profile`);
      nothing kept in Sol. Rules + Meta's limits: `cleanBusinessProfile`,
      `businessProfileBody` (a blank box is left OUT, never sent empty),
      `profileWithStoreDefaults` (rules.ts, tested). The PICTURE is not set by
      Sol: Meta takes it only through its Resumable Upload with a Facebook
      user token (Kapso documents no route) — Kapso dashboard / WhatsApp
      Manager. Audited `whatsapp_profile_saved`.
    - **Billing** (rule 70's one writer): add-on code `two_way_texting`, ONE item
      while `twoWayOn` = Text inbox on OR WhatsApp CONNECTED. Every switch of
      either goes through `changeTwoWayWithBilling` (`src/lib/saas/two-way-server.ts`):
      starting it = Stripe first (refused = nothing written), ending it = the
      switch first. Price on Admin > Add-ons billing ("Two-way texting", $29 per
      Eddy); blank = not billed. Comp pays nothing. Its code is in the CHECK of
      0302 AND `FIXED_ADDON_CODES` — change both.
    - System health shows "WhatsApp (Kapso)" (key set or not). Guides:
      messages-and-text-consent.md, text-inbox.md. No assistant lookup (no policy).

81. **The store floor plan: a tray IS a named shelf** (patches/0304; Eddy,
    2026-12-17; plan `docs/superpowers/plans/2026-12-17-store-floor-plan.md`,
    F1 built). ONE drawing per store (`floor_plans.tenant_id` UNIQUE; a
    chain_hq has none, `floor_plan_chain_hq`). `floor_fixtures` (kind =
    `FIXTURE_KINDS` AND the CHECK — change both; feet in half-foot steps; a
    counter / door has no location and no trays) and `floor_trays` (code
    unique per store on lower(btrim)). RLS on, NO policy: `src/lib/floor-plan/
    server.ts` with the service role after requireStaff (look) or
    `inventory.floor_plan` (draw; catalog 24, managers by default).
    - A piece is IN a tray when `location` = the case's location AND
      lower(btrim(`shelf_location`)) = lower(btrim(code)) — the SAME match as
      `count_start`'s scope_shelf, so counts and RFID need no change. Never add
      a tray FK on inventory_items; the text IS the link. Counted pieces =
      available + held (`floor_piece_on_hand`).
    - The drawing is written ONLY by `floor_plan_save()` (the whole plan in one
      transaction, `version` checked: a stale page = `floor_plan_changed`). A
      kept tray with a new code, or under a case of another location, takes its
      pieces with it (shelf_location / location rewritten in the same
      transaction); a tray or case removed while pieces are in it is refused
      (`floor_tray_has_pieces:<code>:<n>`). Rules mirrored in `cleanPlan`
      (`src/lib/floor-plan/model.ts`, tested) — change both.
    - Item form: with trays, Shelf / tray is a pick list of the chosen
      Location's trays + "Other…"; New item / item page save through
      `placeOnPlan` (a typed tray code puts the piece IN that tray), reading the
      trays `strict` (a failed read throws). The item page links its tray
      (`/inventory/floor-plan?tray=<code>`).
    - **F2 (patches/0305)**: a tray's number = its AVAILABLE pieces, exactly
      what `count_start` expects (held pieces show in its list, marked Held).
      "Count this tray" calls the SAME `startCountAction` (kind case, location
      = the case's, shelf = the tray code, no category; permission
      `inventory.count`) — never a second way to start a count; `count_*` is
      unchanged. `floor_plan_summary` gives each tray its last CLOSED count of
      exactly that scope and any open one. Colors: `trayCountState` (model.ts,
      tested) against `floor_plans.count_stale_days` (1–365, saved with the
      plan) — color AND a mark (`COUNT_MARK`). "Not on the floor plan" =
      `floor_unplaced` (on-hand pieces whose shelf names no tray of their
      location); "Move to tray" = `floor_move_pieces` only
      (`inventory.floor_plan`, audited `floor_plan_move_pieces`). No "count
      this case" (several counts at once) — plan decision 3.
    - **F3 (patches/0306)**: "Fill this tray" = one read at a time (RFID tag,
      barcode, SKU — `resolveScan`, rule 71) → `fillTrayAction`
      (`inventory.floor_plan`) → `floor_place_piece` ONLY (service role; a
      piece on hand only, `floor_piece_not_on_hand:<status>`; already there =
      'already', nothing written), one audit row per piece moved
      (`floor_plan_place_piece`). A pledged item's tag is refused (collateral
      has no tray). The browser sends reads in order, one at a time, and never
      the same code twice in one fill. "Find a piece" (`findPieceAction`, any
      staff) reads the piece's location + shelf and lights its tray.
    - Not copied by `tenant_copy_setup` (a drawing is one building). Guide
      `docs/user-guides/floor-plan.md`. Not built: tags on the trays
      themselves (plan decision 6), "Count this case".

82. **Admin > To-do is the shared list of what to build next — read it at
    every resume** (patches/0311-0312; Eddy, 2026-12-17: "instead of me
    asking you what's next, you'll put things to do there and read it when
    progress is resumed"). `admin_todos` (title, notes, area, priority,
    status, `added_by_kind` 'admin' | 'claude'; removed with deleted_at, never
    deleted; done_at stamped by trigger; RLS on, NO policy). Eddy writes on
    `/admin/todo` (superadmin, `src/app/(admin)/admin/todo/`); the session
    uses `scripts/todos.mjs`:
    - **On every resume, run `node scripts/todos.mjs` and show the list** with
      the RESUME block; Eddy's open items come before Claude's own ideas.
    - When work starts on an item: `status <id> in_progress`; when it ships:
      `status <id> done`. A next step found while working (a follow-up, a
      known gap, something Eddy must decide) goes in with `add "…" --area …
      --priority …` instead of only in Progress.txt.
    - Never drop or remove an item Eddy wrote without his say. The lists
      (priority / status / added by) are `src/lib/admin/todos.ts` AND CHECKs
      in 0311 / 0312 — change both.

83. **Text campaigns are marketing texts paid from a prepaid text credit, and
    the database owns both the money and the queue** (patches/0309-0310,
    0313; Eddy, 2026-12-17, plan `docs/superpowers/plans/2026-12-17-text-campaigns.md`,
    D1-D8 = its recommendations: $0.02 per part ($0.025 since 2026-12-18, patches/0314), no leads, marketing only,
    prepaid, card top-up, refunds by hand, no starter credit, comp ≠ free texts).
    Everything is in `src/lib/campaigns/`.
    - **Who may get one is ONLY `messageBlock('sms', …)`** (rule 68) through
      `audienceVerdict` / `buildAudience` when the list is built AND
      `sendVerdict` for each text at send time (said no since, phone changed,
      gone = skipped, never charged). One row per PHONE (UNIQUE campaign +
      phone_key), ≤ 5,000. Never a copy of that rule in SQL or anywhere else.
    - **The words as sent** = `campaignText` (the store's name first when the
      words lack it — a carrier rule — then the STOP line, always); parts =
      `smsParts` (GSM-7 160/153, UCS-2 70/67, never split a character; tested).
      No `{{…}}` in v1.
    - **Money**: `text_credit_entries` is the ledger (topup | charge |
      adjustment; append-only, insert only under `app.text_credit_write`); the
      balance is ALWAYS `text_credit_balance()` = the SUM — never a column.
      Writers: `text_credit_topup` (a paid Stripe Checkout on SOL's platform
      account, once per session — `bookTopupSession` reads the session from
      Stripe; called by the success page AND the SaaS webhook
      checkout.session.completed / async_payment_succeeded with
      `metadata.sol_kind = 'text_credit'`), `text_credit_adjust` (superadmin,
      reason, never below 0) and `text_campaign_recipient_done` (the charge =
      parts × the campaign's rate, frozen at start). Rate + default low line:
      `platform_settings` 'text_credit' (Admin > Text credit). Statement:
      `text_credit_statement` (a campaign's texts = one line per shop day).
    - **The queue**: `text_campaign_start` (draft → queued; refused without a
      verified registration, an empty or day-old list, a cost different from
      what the page showed, or credit short after what running campaigns hold)
      → the every-minute cron `/api/cron/text-campaigns` → `text_campaign_claim`
      (quiet hours 9:00-19:59 in the shop's timezone, registration re-checked →
      paused 'registration', credit room after in-flight texts → paused
      'credit', ≤ 20 per store per run, lease 3 min; a text left 'sending' by a
      dead run = 'unknown', never resent, NOT charged) → `sendVerdict` →
      `dispatchCampaignText` (dispatch.ts: SMS only, the MARKETING Messaging
      Service, STOP line always, kind `campaign_text`,
      `message_log.related_campaign_id`) → `text_campaign_recipient_done`
      (charged: sent, and 'unknown' = answer lost; not charged: skipped,
      refused, a STOP'd number). Status changes ONLY by these functions
      (`app.text_campaign_write`); words / list only while draft.
    - **The MARKETING registration** (`texting_setups.marketing_*`,
      `src/lib/twilio/marketing.ts` + `executeMarketingStep`): a store's own
      campaign is ACCOUNT_NOTIFICATION — marketing on it breaks it. So a second
      Messaging Service (incoming → Sol's inbound route), a MARKETING campaign
      and a NEW number (Twilio: one campaign per service, one service per number
      — not verified from Twilio's pages, which could not be read), on Admin >
      Tenants > Texting after the sending switch; the hourly texting-review job
      carries it on. `text_campaign_registration_ok` = approved + switched +
      marketing VERIFIED + settings on the subaccount. The inbound route takes
      the marketing number even with the inbox off — STOP only.
    - Permissions `customers.text_campaigns` and `customers.text_credit`
      (catalog 25, managers). Menu: the **Messaging** group (`#messaging`:
      Inbox `/messages` + Campaigns `/campaigns`; Eddy, 2026-12-17 "rename to
      Messaging"). Low balance: ONE owner email (`saas_text_credit_low`) until
      the next top-up (`tenants.text_credit_low_notified_at`). Guide
      `docs/user-guides/text-campaigns.md`. No assistant lookup (no policy).
      Lists (statuses, skip reasons) are `model.ts` AND CHECKs in 0310.
    - **The cost check** (patches/0314; Eddy, 2026-12-18: Luna Azul's first
      campaign was priced by guess and cost him money — billed per person
      while carriers bill per part). The hourly job
      `/api/cron/text-campaign-costs` (`runCostCheck`, cost-server.ts) reads
      back each campaign text from Twilio with the store's OWN login
      (num_segments, price, status → `text_campaign_cost_record`, once) and
      each UTC day's Usage Records `sms-outbound` + `sms-messages-carrierfees`
      (→ `text_cost_days`): carrier fees are NOT in a message's price. Admin >
      Text credit shows per campaign: store paid / Twilio cost / margin (red
      when negative) / texts where Twilio counted MORE parts. All math is
      `costs.ts` (tested, units of $0.0001); a day's carrier share is by parts
      when Twilio counts segments, by texts when messages, else UNKNOWN — never
      guessed, never 0. Sol's cost NEVER reaches a store: `text_cost_days` is
      in EXCLUDED_TABLES and the twilio_* columns are left out of the export
      (`SOL_COST_COLUMNS`). RMS's Twilio balance pays every store's subaccount
      AND Luna Azul. Eddy keeps auto-recharge OFF (2026-12-18: "this way I can control the spending") — the balance is filled by hand; at $0 Twilio stops ALL texting. **The Twilio balance guard** (twilio-guard.ts, tested): before
      every claim the sender reads RMS's balance with Sol's MAIN key (a
      subaccount gets 404 on Balance.json) and claims only what fits above the
      reserve (`platform_settings` text_credit.twilio_reserve, default $20,
      Admin > Text credit) at $0.015 a part (worst case) × the longest waiting
      text. No room or unreadable = NOTHING is claimed (texts wait, uncharged),
      the hold is kept in 'text_campaign_hold' and Sol's contact is emailed once
      per hold; never send blind.
    - **A rejected MARKETING campaign is fixed and sent again ONLY by
      `resubmitMarketing`** (patches/0321; Eddy's Jewelers' first one FAILED,
      USE_CASE_DESCRIPTION, for "holiday hours"). Twilio has no campaign update:
      DELETE the failed one at Twilio (404 = gone), then
      `texting_marketing_resubmit()` — the one writer that may clear
      `marketing_campaign_sid` / replace a submitted review, only while it is
      FAILED (guard flag `app.texting_marketing_resubmit`) — keeps it in the
      append-only `marketing_failed_campaigns`; the steps rerun from
      mkt_campaign, which never adopts a FAILED campaign — judged by STATUS, never
      SID (Twilio reuses the deleted campaign's QE SID on the same service). Service and
      number are kept. `notMarketingWord` (marketing.ts) refuses hours /
      reminders / pickups / account / payment words in the description and samples.
    - **Templates** (patches/0316; Eddy, 2026-12-18): `text_campaign_templates`
      (name + EN / ES words; removed once, never deleted; RLS on, NO policy;
      `templates-server.ts` after 'customers.text_campaigns'), checked by the
      SAME `cleanCampaign` as a campaign. Sol's starters are CODE
      (`STARTER_TEMPLATES`, templates.ts — the test keeps each ≤ 2 parts with a
      long store name). A template is only words: picking one fills a draft.
      Not copied by `tenant_copy_setup`. A DRAFT lists who will get it and
      "Leave out" removes one row (`text_campaign_leave_out`, patches/0315,
      draft + queued only; building the list again brings them back).

84. **AI phone answering goes through RMS's Retell account, and a call is
    written ONLY by its store's own agent** (patches/0317; Eddy, 2026-12-18:
    "install retell ai like luna azul" — modeled on Luna Azul's Phase 1, read
    only, built again here). Decisions: RMS's Retell account (a STANDING
    EXCEPTION to rule 17, like Twilio — Sol verifies webhooks with that
    account's webhook-badge key, Vercel `RETELL_API_KEY`, server only); v1 =
    screen + take messages (no data answers yet); a paid add-on
    `voice_answering`, price set later.
    - Each store: its OWN Retell agent + number, made in Retell and recorded
      on Admin > Tenants > the store > Modules (`VoiceAnsweringPanel`,
      `saveVoiceAnsweringAction`, superadmin): `tenants.has_voice_answering`,
      `retell_agent_id` (unique — one agent, one store), `retell_number`. The
      switch goes through `changeVoiceWithBilling` (rule 70's one writer,
      Stripe first when it starts the item). Rules for the typed values:
      `cleanVoiceInput` (retell.ts) AND the CHECKs — change both.
    - Webhook `/api/webhooks/retell/<tenant id>`: `verifyRetellSignature`
      (`v=<ms>,d=<hex HMAC-SHA256(body + ms, key)>`, 5-minute window — NOT a
      plain body HMAC) → `parseRetellEvent` (call_ended / call_analyzed only)
      → `recordRetellCall`: dropped unless the agent is THIS store's and the
      switch is on. 401 only for the signature; anything else answers 200.
    - `phone_calls` (RLS on, NO policy; guard trigger, flag
      `app.phone_call_write`; no delete) written ONLY by `phone_call_record()`
      (idempotent per retell_call_id; a later event fills in, never blanks; the
      customer = the ONE live customer with the caller's last 10 digits, else
      none) and `phone_call_handled()`. Read with the service role after
      `customers.phone_calls` (catalog 27, managers + clerks, Messaging group).
    - Messaging → **Calls** (`/calls`, MENU_LINKS module `voice` =
      `has_voice_answering`; proxy prefix; a dot for messages not handled,
      `countOpenCalls`). System health `retell`: critical when a store has it
      on and the key is missing. Guide `docs/user-guides/phone-calls.md`. No
      assistant lookup (no policy).
    - **The agent's prompt lives in Sol and is SENT to Retell** (patches/0318;
      Eddy, 2026-12-18: the agent copied from RMS still answered with RMS's
      details). `tenants.retell_prompt` pre-filled by `defaultVoicePrompt`
      (src/lib/voice/prompt.ts, tested — only facts Sol holds; no prices) and
      "Save and send to Retell" (`pushVoiceAgentAction` → `pushStoreAgent`,
      retell-api.ts): get-agent → a new draft when published
      (create-agent-version) → update-retell-llm (prompt, greeting, end_call +
      transfer_to_store = the store's own phone; the tool list REPLACES
      Retell's) → update-agent (webhook, POST_CALL_FIELDS) → publish-agent-version
      → update-phone-number (the store's AI number on 'latest_published'). The
      key is Sensitive on Vercel: only the server can use it, never this
      session. Audited per push (step + error, never the prompt text).
    - **Transfer number** (patches/0319; Eddy, 2026-12-18): `tenants.retell_transfer_number`
      (NULL = the store's phone) is where transfer_to_store rings — a store whose line
      forwards to the AI needs another number, or the transfer loops. Never the AI
      number (CHECK + `cleanVoiceInput` → `transfer_is_ai` — change both). Reaches
      Retell only with "Save and send to Retell".
    - **Phase 2** (patches/0320; Eddy, 2026-12-18). Transfer by time:
      `tenants.retell_transfer_schedule` rules [{days, from, to, number}], first
      match on the STORE's clock (`transferNumberAt`, transfer-schedule.ts,
      tested; `cleanTransferSchedule` AND the CHECK's 14 — change both). Retell's
      inbound webhook `/api/webhooks/retell/<tenant>/inbound` (set on the AI number
      by the push, `inbound_webhook_url`) returns `transfer_number`; the transfer
      tool dials `{{transfer_number}}`; `default_dynamic_variables` = the default
      transfer, so a Sol failure still transfers. Repair status: the custom
      function `repair_status` → `/api/webhooks/retell/<tenant>/repair-status`
      (signature by either RMS key, `verifyRetellRequest`; the call's agent must
      be the store's). Eddy's choice: ANYONE with the ticket / envelope number
      hears only ready / being worked on / picked up; the caller's phone on the
      repair's customer (merges followed) also hears the item + `balance_due`.
      Never the name. All wording is `repairAnswer` (repair-answer.ts, tested).
    - **More lookups** (patches/0322; Eddy, 2026-12-18): **pawn tickets are
      PRIVATE — never given on the phone, no lookup reads a loan** (the prompt
      refuses). `layaway_status`: balance ONLY while `active`, by number
      (L-… / envelope) or, when that is not an open layaway, by the FULL name
      (`voice_customers_by_name`; `voiceName` mirrors `voice_name_key` —
      change both); a number that is not open is never described.
      `my_open_items`: by the call's own number (`voice_customers_by_phone`), the
      caller's open repairs + open layaways. Answers in caller-lookup.ts
      (tested); every function route is `retellFunctionRoute` (function-route.ts).
    - **Settings → Phone agent** (patches/0323; Eddy, 2026-12-18, his
      questionnaire): owner / chain_admin (not a key), only with
      `has_voice_answering`. `tenants.retell_profile` = only what Sol does not
      hold (greeting, languages, callback time, price policy + text, IDs,
      repairs walk-in / appointment, payments, visit notes, website, other
      services, holiday hours, extra facts, never-say lines, lookup switches);
      rules `readVoiceProfile` / `cleanVoiceProfile` (agent-profile.ts,
      tested); defaults = the script before it. `defaultVoicePrompt(facts,
      profile)` builds the script (live preview in the browser). Save REBUILDS
      the script and sends it through `saveAndPushAgent`
      (agent-push-server.ts) — the ONE push, also Admin's button. A store's
      save overwrites a script edited on Admin. The live lookups obey the
      switches (`lookupsOf`; off = `LOOKUP_OFF` "not given on the phone").
      Pawn is never a switch. Transfer numbers stay Sol's (Admin).
    - Not built: (was: pawn payoff / layaway by phone — Eddy ruled pawn out; needs
      caller-scoped rules), creating agents / buying numbers through Retell's
      API, warm transfer.

85. **The RingCentral phone system is the store's OWN account, and its calls
    are written ONLY by phone_call_rc_event()** (patches/0324; Eddy,
    2026-12-18: "add the ring central like luna azul" — modeled on Luna Azul's
    RC1-RC4, read only, built again here). Everything is in
    `src/lib/ringcentral/`.
    - Switch `tenants.has_phone_system` (Admin > Tenants > Modules, off by
      default, NOT billed — the store pays RingCentral). Switching it off also
      takes call logging off RingCentral (`disableCallLogging`).
    - Settings → Phone system (`/settings/phone-system`, owner / chain_admin,
      not a key): client id on `tenants.ringcentral_client_id` (CHECK AND
      `cleanRcClientId` — change both); client secret + JWT ONLY in Vault
      (`ringcentral_client_secret` / `ringcentral_jwt`), never sent back to
      the browser (blank = keep). Save checks them at once (`rcIdentity` →
      `ringcentral_identity`). Credentials change only with call logging OFF.
      Every RingCentral call is `api-server.ts` (JWT-bearer token each use,
      15 s timeout); the service's own words go to the server log only.
    - Call logging = ONE account-wide telephony subscription
      (`ringcentral_subscription_id` / `_expires_at`; a multi-year expiry is
      asked, the owner presses Renew). Our verification token (≤ 32) goes to
      Vault `ringcentral_webhook_token` BEFORE the subscription is made; off
      deletes it (a leftover subscription then gets 401s).
    - Webhook `/api/webhooks/ringcentral/<tenant>`: Validation-Token echoed;
      else Verification-Token compared timing-safe (Vault not read = 503,
      never an unchecked event); after that always 200. `parseRcNotification`
      (events.ts, tested: the store's direction from the legs — the caller's
      leg arrives as 'Outbound') → `phone_call_rc_event` (the SAME
      `phone_calls` table as Retell, source 'ringcentral', one row per
      session, UNIQUE tenant + rc_session_id; forward-only ringing → answered
      → completed / missed, outbound → inbound once; customer = the ONE live
      customer with that phone or alternate phone; nothing while the switch
      is off). Its steps are `rcStepOf` AND the function — change both.
    - The softphone is RingCentral's Embeddable widget (each person signs in
      with their own RingCentral login), mounted by the staff layout ONLY with
      the switch AND `customers.softphone` (catalog 28, managers + clerks +
      techs): header button `PhoneSoftphone`, kept off-screen by globals.css
      until shown. The caller pop trusts only messages from the widget's own
      frame and asks `matchCallerAction` (same key). Click-to-call is
      `CallButton` (draws nothing without the widget) — add it next to a
      phone number anywhere. It uses RingCentral's built-in client id ("FOR
      DEMO PURPOSES ONLY" banner) until the store's own auth-code app is
      wired (to-do).
    - Messaging → Calls shows both sources (menu module 'voice' = either
      switch; `customers.phone_calls`). Not built: texting through
      RingCentral (Sol texts through Twilio, rules 39 / 83), a pop for people
      without the widget open (needs Realtime = an RLS policy, rule 1).
    - **The caller pop shows the caller's open pawn tickets and active layaways**
      (Eddy, 2026-12-19): `matchCaller(tenant, raw, { pawns, layaways, today })`
      — pawns only with `has_pawn` + `pawn.tickets`, layaways only with
      `has_retail` + `pos.sell`; past due from the shop's day; a failed read is
      null ("could not be looked up"), never "none". Pawns here are STAFF-only:
      the AI phone agent still never reads a loan (rule 84).

86. **Memo stock: a vendor's pieces are the vendor's until they sell, and the
    database writes the bill** (patches/0325; Eddy, 2026-12-19: "remind, staff
    returns it"; "vendor's terms from the sale day"). `inventory_memos` (vendor,
    agreed `cost` > 0, `return_by`, how it ENDED: sold | returned | bought |
    cancelled — `MEMO_END_KINDS` in `src/lib/inventory/memo.ts` AND the CHECK,
    change both). RLS on, NO policy: `memo-server.ts` after `inventory.memo`
    (catalog 29, managers by default; menu Inventory → Memo stock).
    - Writers: `memo_start` (many pieces, each skipped with a reason, never half
      a piece; the memo cost becomes `cost_basis`), `memo_edit`, `memo_end`
      (returned → status 'returned'; bought → a bill now; cancelled = marked by
      mistake). `inventory_items.memo_id` (the OPEN memo) only under flag
      `app.memo_write`. One open memo per piece.
    - **Every way a piece sells ends in status 'sold', so the BILL is written by
      the piece's own trigger** (`trg_inventory_items_memo`): an
      `inventory_receipts` row `kind = 'memo_bill'` (MB-######, counter
      `memo_bill`, one piece, no lines, due = the shop's sale day +
      `vendors.memo_terms` / `memo_net_days`), paid like any vendor bill
      (rule 38). Never write a memo bill from a sell path. Sold → available /
      held (void, return with restock, layaway reopened): bill UNPAID → voided
      by the trigger + a NEW memo row (`started_how 'sale_undone'`); anything
      paid → the piece stays the shop's. `inventory_receipt_void` refuses a
      memo bill.
    - While on memo: no delete (`memo` delete block), no scrap / transfer /
      repair part / consignment, and `cost_basis` changes only through
      `memo_edit` (`memo_piece_*` refusals → `memoErrorCode`). Return-by is a
      REMINDER only (red on Memo stock, banner on the inventory list) — Sol
      never pulls a piece.
    - **A delivery received ON MEMO** (patches/0328): Receiving's "Received on
      memo" → `inventory_receipt_create_memo()` = `inventory_receipt_create`
      + `on_memo` (guard, flag app.memo_write) + `memo_start` on every piece in
      ONE transaction (a piece skipped = the whole receipt refused). It owes
      nothing and takes no payment (trigger `payment_invoice_memo`); every
      owed sum uses `owesNothing()` (payables.ts: voided OR on memo), status
      'memo'. Voiding one ends its pieces' memos ('cancelled') first.
    - Inventory list: **Memo** badge (`memo_id`) and `?memo=1` filter (per
      piece, `inventory.memo`).
      Guide `docs/user-guides/memo-stock.md`. No assistant lookup (no policy).
    - **Undo** (patches/0332; Eddy, 2026-12-19: "in case I made a mistake").
      Nothing is erased: an ended memo (returned / bought / cancelled) is
      undone ONLY by `memo_end_undo()` — stamps `undone_at / _by / _to` once
      (guard flag `app.memo_undo`) and starts a NEW memo (`started_how
      'undo'`), voiding the MB- bill of a purchase while unpaid; refused when
      anything happened since (`memo_undo_*`, `memoErrorCode`). A change is
      undone ONLY by `memo_edit_undo()` from `inventory_memo_edits` (every
      memo_edit writes one; RLS on, NO policy): the latest not-undone change
      of an open memo. A sale's memo is undone by undoing the sale. Screens:
      the Undo bar after an action (`UndoBar`), Recently closed
      (`loadRecentlyEnded`, 30 days), Undo last change (`lastEditId`), the
      piece card's latest ended memo.

87. **The Sales CRM calendar: appointments are their own table, and a reminder
    goes out once** (patches/0326-0327; Eddy, 2026-12-19: "each user sees their
    own calendar and manager or owner see calendar with everyone"; reminders the
    day before; follow-ups shown; "everyone" = `clienteling.manage`).
    `customer_appointments` (customer, `assigned_to` = who it is WITH, start /
    end ≤ 12 h, kind, title, notes, status scheduled | done | no_show |
    cancelled — `APPOINTMENT_KINDS` / `APPOINTMENT_STATUSES` in
    `src/lib/clienteling/appointments.ts` AND the CHECKs, change both). RLS on,
    NO policy: `appointments-server.ts` after `clienteling.use` + the switch.
    Guard: no delete, closed = frozen, `assigned_to` must pass
    `clienteling_is_staff`, a customer of the store. A merge moves them; a
    customer delete cancels the scheduled ones.
    - **Whose rows a page reads is `calendarWho`** (without manage = always your
      own); acting = `mayActOnAppointment`, booking for someone =
      `mayBookFor`. Change / close take `expectedAssignedTo` and write
      conditionally (still scheduled, still that person's), like follow-ups.
    - Times are typed on the SHOP's clock (`cleanAppointment` →
      `wallClockToUtc`, rule 18) and drawn with `shopClock`.
    - **The reminder** (kind `appointment_reminder`, templates EN + ES, Settings
      → Communications): the hourly cron `appointment-reminders` →
      `appointment_reminder_claim()` (tomorrow in the store's day, the switch
      `settings.appointment_reminders` on, the CRM on) claims each ONCE, then
      `dispatchMessage` automatic (rule 39), then `appointment_reminder_done`.
      Never sent twice, never retried; a new time before it went out clears the
      claim (trigger). Switch on Settings → Sales CRM (both CRM keys).
    - Page `/clienteling/calendar` (menu `crmCalendar`, MENU_LINKS + Sidebar);
      card on the customer's Sales CRM page. Not in the timeline yet. No
      assistant lookup (no policy). Guide: sales-crm.md.

88. **Commissions are a ledger the DATABASE writes** (patches/0329; Eddy,
    2026-12-19: the clerk who rang it; % per person + optional % by category
    for everyone (category wins); after discounts, before tax and shipping;
    retail, layaways at payoff, repairs at pickup, online / channel sales).
    `commission_entries` is append-only (guard, flag app.commission_write),
    written ONLY by `commission_sync_sale` / `commission_sync_repair`, run by
    triggers on sales (status / voided_at), sale_items (returned_qty /
    deleted_at) and repair_tickets (status / deleted_at). The sync works out
    what each line SHOULD have earned now and writes the DIFFERENCE (a void,
    return, reopened layaway = a negative row on its own day; a return undone
    = 'restored'). A line's earner, rate and category are FROZEN at its first
    entry; the first entry only comes when the sale goes open → completed (or
    a repair → picked_up), so a rate set later never reaches back. Imported
    sales (legacy_ref) never earn. The triggers catch errors (WARNING):
    commissions never block a sale. Shipping = the line with no piece and
    description 'Shipping' (online_order_settle's).
    - Earner: `commission_earner_of_sale` = sales.created_by, else the live
      order's holder, else `commission_settings.online_user_id`, else nobody.
      Repair: repair_tickets.created_by, basis quote_amount, category 'repair'.
    - Rates: `commission_rates` (user_id XOR category; pct a FRACTION
      numeric(6,4)), typed as percents through `percentToRate`
      (src/lib/team/commissions.ts); categories = inventory categories +
      'repair' + 'other' (`commissionCategories`). Settings → Commissions
      (`/settings/commissions`, 'team.commissions_rules') replaces the
      store's rates on Save (settings, not money).
    - Report `/reports/commissions` + CSV / PDF ('team.commissions_view' =
      own; 'team.commissions_all' = everyone, `commissionsWho`); catalog 30,
      managers by default (view: managers + clerks + techs). All three tables
      RLS on, NO policy. Guide commissions.md.

89. **The time clock: shifts the DATABASE writes, fixes kept with a reason**
    (patches/0330; Eddy, 2026-12-19: clock in / out on a Time clock screen +
    header button with the counter PIN; a break = out then in; overtime past
    40 h a week shown (no payroll); a forgotten clock-out is FLAGGED for a
    manager, never closed by itself; the store picks the week's first day).
    `time_shifts` (one open per person, `timeclock_is_staff`, at most 24 h,
    no overlap, never deleted — voided with a reason) and the append-only
    `time_shift_changes`, written ONLY by `timeclock_punch` (clock_timestamp;
    a second punch within 15 s = `timeclock_too_soon`; an open shift past
    24 h = `timeclock_open_too_long` until a manager fixes it),
    `timeclock_fix` (add a missed shift / change times, reason required) and
    `timeclock_void` (flag app.timeclock_write). PL/pgSQL: keep `FOUND` in a
    variable before any PERFORM (PERFORM resets it).
    - A PIN punch: the screen's person holds team.timeclock; `matchPin` names
      who is clocking, and THAT person must hold the key too (`permissionsAt`
      with the service role). Keys catalog 31: `team.timeclock` (every staff
      role), `team.timeclock_manage` (managers).
    - Hours = `weekHours` / `weekOf` / `isForgotten` (src/lib/team/timeclock.ts,
      tested) on the SHOP's clock from `settings.timeclock_week_start`. Pages
      /timeclock + /timeclock/hours (menu `timeClock`, proxy prefix), header
      `TimeClockButton`; export `/api/timeclock/export` = hours + the week's
      commissions only as far as the caller may see them. Staff list =
      `loadActiveStaff` (src/lib/team/staff-server.ts, mirrors
      timeclock_is_staff — change both). RLS on, NO policy. Guide time-clock.md.

90. **A repair sent to an outside workshop stays the store's ticket; the
    send-out is written ONLY by the database** (patches/0331; Eddy,
    2026-12-19, plan `docs/superpowers/plans/2026-12-19-repair-handoff.md`, R1
    built on the recommended D1 / D2 / D6 / D8). `repair_sendouts` (SO-######,
    one trip of some of a ticket's items: workshop = a vendor with
    `is_repair_workshop`, expected back, declared value, quote, final price,
    how it ended) and `repair_sendout_items` (weight OUT required, weight BACK
    required on return): written ONLY by `repair_sendout_create / _update /
    _receive / _close` (flag `app.repair_sendout_write`, frozen once ended, no
    delete). Statuses `SENDOUT_STATUSES` (`src/lib/repair/sendout.ts`) AND the
    CHECK — change both. RLS on, NO policy: `sendout-server.ts` after
    `repair.send_out` (catalog 32, manager + clerk); LOST also needs
    `repair.manage`.
    - A send-out is NOT a ticket status. While one is out the database
      refuses tech_qa / ready / picked_up / abandoned / voided, a delete, and
      a timer (`repair_ticket_at_workshop`, triggers on repair_tickets and
      repair_time_logs) — error `repair_at_workshop`, translated on the
      ticket, board and My jobs. Quote / approval move as usual.
    - Accepted with a price → `inventory_receipts` kind `repair_bill`
      (RB-######, `sendout_id`, the workshop's `workshop_net_days`), paid like
      any vendor bill (rule 38); its price is the P/L's `workshopCost`
      (`repairProfit`). Rejected / damaged / lost / cancelled owe nothing;
      Send again = a new send-out with `previous_id`.
    - The workshop never gets the customer (D1): the slip
      (`/api/print/repair-sendout/<id>`, `sendoutSlipHtml`, EN + ES) has ticket
      + envelope numbers, items, weights, work. The customer's events say
      "At our workshop" (D2) — never the workshop's name.
    - `settings.repair_workshop_mode` in_house | send_out | both
      (`WORKSHOP_MODES` AND the CHECK): send_out hides `BENCH_LINKS` in the
      staff layout (display only, rule 52); set on Repair → Workshops
      (`repair.manage`). Photos go through `confirmIntakePhotos` (rule 28) as
      `repair_ticket_photos` kinds sendout_out / sendout_back. Guide
      repair-send-out.md.
    - **Bags** (patches/0333, R2): `repair_sendout_bags` (BG-######) groups
      several tickets' send-outs of ONE trip; `repair_sendouts.bag_id` set
      once, ONLY by `repair_sendout_bag_create()`, which calls
      `repair_sendout_create` per ticket (all or nothing). Everything after
      stays per send-out. Pages: Workshops → Send several (`BagForm`),
      `/repair/workshops/bags/<id>`, list `/api/print/repair-bag/<id>`
      (`bagListHtml`). Not built: the outside workshop's link (R2b).
    - **Sol store to Sol store (R3, patches/0334)**. The STORE (A) sends to a
      WORKSHOP (B) that is another Sol store. `repair_partnerships` (A, B, A's
      vendor for B = `vendors.partner_tenant_id`, B's trade customer for A =
      `customers.partner_tenant_id`; RLS on, NO policy) made / ended ONLY by
      `repair_partnership_create` / `_end` (superadmin, Admin > Tenants > a
      store > Modules → Repair partners, `RepairPartnersPanel`; D4), paused by
      B (`repair_partnership_pause`, `repair.manage`). Those link columns are
      written only under flag `app.repair_partner_write` (guard trigger); a
      live partnership's trade customer is never deleted or merged.
      `repair_sendout_create` (same signature) sees a partner vendor and, in the
      SAME transaction, `repair_partner_open_job` opens B's trade ticket
      (`repair_tickets.partner_sendout_id`, set once; envelope = A's ticket #;
      items copied, NEVER A's customer — D1; automatic messages held; no
      created_by, so nobody at B earns commission). Photos are COPIED both ways
      after the write (`copyPhotosToWorkshop` / `copyPhotosToStore`,
      partners-server.ts, best effort, `pairLines` by item order) — never a
      link into the other store's folder. B's status / quote reach A's
      send-out ONLY through the trigger `repair_partner_sync`
      (`partner_status` = `repair_partner_status_of`, mirrored by
      `PARTNER_STATUSES` in `src/lib/repair/partners.ts` AND a CHECK — change
      all three). A Sol workshop's quote is never typed at A
      (`repair_sendout_update` keeps it). D5: ONLY A approves B's quote —
      `approvePartnerQuoteAction` runs `approveRepairQuote` on B's ticket (rule
      35's one approver); B's Approve, pickup, deposit and abandon refuse a
      partner job (`partner_approves` / `partner_ship_back`) and B's Request
      approval texts nobody. B sends it back ONLY by
      `repair_partner_ship_back` (Ready → picked_up, `partner_price` = B's
      quote). A can receive it only once shipped back or cancelled
      (`repair_partner_not_shipped`); accepting writes A's RB- bill AND B's
      `repair_partner_charges` row (RC-######, same amount, due on A's vendor
      terms) in ONE transaction (D3); rejected / damaged = no money. A's
      Cancel voids B's ticket only while B has weighed nothing in
      (`repair_partner_started`); Lost leaves B's ticket. B's Receivables:
      Accounting → Receivables (`/accounting/receivables`, permission
      `repair.partner_charges`, catalog 33, managers), payments ONLY by
      `repair_partner_charge_pay` / `_payment_void` (a negative reversal row,
      `paid_total` kept by them; paid outside Sol). B's jobs:
      `/repair/incoming` (`repair.tickets`; linked from the Repair list only
      when B is a workshop for someone). Reads go through
      `partners-server.ts` with the admin client after the check, always
      naming the caller's store. `repair_sendouts` now has TWO links to
      `repair_tickets`: embed with `repair_tickets!repair_sendouts_ticket_id_fkey`.
      Free (D7). Guides repair-send-out.md, repair-partner-jobs.md,
      receivables.md. Not built: a workshop price list per partner (D6 for Sol
      workshops), A paying B by card (v2), a directory of workshops (R4).


91. **Social posting is `social` in code: a store's own Instagram account,
    connected through Sol's OWN Meta app** (patches/0335; Eddy, 2026-12-19;
    plan `docs/superpowers/plans/2026-12-19-social-posting.md`, S1 connect +
    S2 posting photos BUILT; reels, Sol's own pages, Facebook, app review prep
    not built). Everything is in `src/lib/social/`.
    - Switch `tenants.has_social_posting` (Admin > Tenants > Modules, off by
      default, unbilled). Sol's Meta app is Vercel `META_APP_ID` /
      `META_APP_SECRET` / `META_IG_CONFIG_ID` (`metaAppConfig`; unset = "Not
      set up yet", nothing calls Meta). Rule 17: never another app's.
    - **Instagram API with Unified Login** (Meta's docs read 2026-12-19; new
      apps cannot use the old Instagram Login): the dialog is
      `www.facebook.com/dialog/oauth` with `config_id` (NO `scope` — the
      permissions `instagram_basic` + `instagram_content_publish` are on the
      login configuration), the token is a business system-user token on
      `graph.facebook.com` `META_GRAPH_VERSION` (v27.0) whose lifetime is the
      configuration's — there is NO refresh call. Upgrading the version = read
      Meta's changelog first, then bump the one constant.
    - `social_channels` (kind `instagram` | `facebook_page`; status pending |
      connected | needs_reconnect | disconnected — `channels.ts` AND CHECKs,
      change both; RLS on, NO policy; never deleted, a disconnected row is
      frozen): ONE live account per store and kind, and an account belongs to
      ONE store (unique indexes — the real gate). `tenant_id` NULL is reserved
      for Sol's own pages (S4). The token is ONLY in Vault
      (`social_token:<channel id>`), sent to Meta in the Authorization header,
      never in a URL, log, audit row or the browser.
    - Connect = `/api/social/instagram/start` (state cookie: nonce + store) →
      Meta → `/callback` (`checkCallback`: state, same store, still owner) →
      `finishInstagramOAuth`: one shared account = connected; several =
      `pending` and the owner picks (`pickInstagramAccount` takes only an id
      Meta listed for that sign-in); the same account again = reconnect.
      Owner / chain_admin, NOT a permission key (a login, rule 56). Settings →
      Instagram (`/settings/social`, card in `SETTINGS_CARDS`). Disconnect
      clears the Vault token FIRST, then the row. Audited
      `social_channel_connect` / `_disconnect` / `_needs_reconnect`.
    - Daily cron `social-channel-check`: a token Meta REFUSES (code 190 / 102
      / HTTP 401, `graphFailure`), a missing or expired token =
      `needs_reconnect`; a network error or anything unclear changes NOTHING.
    - **Posting (S2, patches/0336)**. The DATABASE owns the queue, like the
      channel outbox (rule 73): `social_posts` (pending_approval → queued →
      publishing → posted | failed | cancelled — `POST_STATUSES` in
      `posts.ts` AND the CHECK, change both; ONE live post per piece and
      account, unique index), `social_post_media` (≤ 10 photos, main first),
      `social_settings` (mode ask | queue | auto — `SOCIAL_MODES` AND the
      CHECK). All RLS on, NO policy, written ONLY by `social_post_create` /
      `_decide` / `_claim` / `_progress` / `_done` / `social_settings_save` /
      `social_posts_cancel_channel` (flag `app.social_post_write`; a posted
      or cancelled post is frozen; nothing deleted).
    - **What may be posted is ONE rule**: `social_item_postable()` =
      `storefront_item_listed()` (rules 69 / 73: available, not held, not
      hidden, not a firearm, priced, not deleted) + a photo. Checked when a
      post is queued AND again when it publishes (sold meanwhile =
      cancelled). Never repeat that rule in TS.
    - **The job** (`publish-server.ts`; cron `social-publish` every minute +
      `kickSocialPublish` with `after()` on Post / Approve / Try again):
      claim (lease 5 min; a dead run is claimed again and resumes) → the
      containers, each SAVED before the next call → the container's status is
      ALWAYS asked before `media_publish` (PUBLISHED = an earlier publish went
      through: never publish twice) → publish → permalink (best effort).
      A token Meta refuses = the account `needs_reconnect` and the post WAITS;
      Meta's rate limit = wait an hour; the 50-a-day cap is in the claim (the
      rest wait, never fail); the 5th failed try = failed, Meta's reason kept.
    - **Photos reach Meta ONLY through `/api/social/media/<media id>.jpg`**:
      a link Sol signed (`media-link.ts`, HMAC from CRON_SECRET, 15 minutes)
      AND its post is `publishing` right now. It answers a JPEG fitted on a
      white canvas by `fitPlan` (never cropped; a carousel photo is square).
      Never a public bucket (rule 12), never the store's `/s/<slug>/img`.
    - Captions: `buildCaption` (posts.ts, tested) from the store's template
      (`CAPTION_VARIABLES`), built on the SERVER (`defaultCaption`); the clerk
      may edit the text. "Post automatically" = `social_auto_candidates`: only
      pieces added since the store turned it on, and in the last 7 days.
    - Permissions (catalog 34): `inventory.social_post` (manager + clerk) and
      `inventory.social_manage` (manager: approve, edit, cancel, retry,
      settings). In "queue" mode a post by someone without manage waits for
      approval. Screens: the item page's `ItemSocialCard`, Inventory →
      Instagram posts (`/inventory/social`, linked from the Inventory list
      only where the switch is on). Audited `social_post_create` / `_decide`
      / `_publish` / `social_settings_save`.
    - **Sol's OWN Instagram (S4, patches/0337; Eddy, 2026-12-19: "there is no
      inventory in admin just posts")**. Admin > Instagram (`/admin/social`,
      superadmin, AdminSidebar): Sol's accounts + a composer — 1 to 10 photos
      the superadmin UPLOADS and a caption, sent now or at a time (the
      browser's clock → an ISO moment). No store, no piece. Needs Sol's Meta
      app but NOT Meta's app review (accounts of people with a role on the
      app). **An account or post is a store's or Sol's own by `tenant_id` NULL**
      — `Owner = string | null` in `channels-server.ts` (`ownedBy`,
      `readChannelToken`, `auditSocial`, `markNeedsReconnect`): never write a
      second copy of connect / pick / disconnect / check for the platform.
      Sol's tokens are in `platform_secrets` (`set_platform_secret` /
      `get_platform_secret`, `readPlatformSecret` in vault.ts; RLS on, NO
      policy) — tenant_secrets is per store. Sol may hold several accounts and
      the sign-in usually shares accounts that are NOT Sol's, so
      `finishPlatformOAuth` connects NOTHING by itself: it reconnects Sol's
      own that came back, and the superadmin always PICKS among accounts
      nobody has connected (one pending sign-in at a time, unique index). The
      sign-in is the same two routes (`start?for=platform`, state cookie
      `{ nonce, platform: true }`, `checkPlatformCallback`) — one redirect URL
      on Meta. Posts are rows of the SAME `social_posts` queue with tenant_id
      AND inventory_item_id NULL (CHECK: both or neither), written ONLY by
      `social_post_create_platform` (superadmin checked inside; photos
      `platform/<uuid>.jpg`, the regex is also `isPlatformPhotoPath` — change
      both; `client_key` = one press of Post, twice = one post) and
      `social_post_reschedule`; `social_post_decide` / `_cancel_channel` take
      p_tenant NULL for Sol's (a store always passes its id, so it can never
      reach them). Scheduled = `queued` with `next_try_at` in the future +
      `scheduled_for` (display: `platformPostState`). The SAME job publishes
      them (`publish-server.ts` skips the piece check when there is no piece);
      the claim needs only the account connected. Photos: one per request to
      `/api/admin/social/photo` (superadmin; bytes sniffed, upright, JPEG) into
      the private bucket `platform-social`; the signed JPEG route picks the
      bucket by the media row's tenant_id; the daily job removes uploads no
      post used after a day (`sweepPlatformPhotos`). Rules in
      `src/lib/social/platform.ts` (tested), reads / writes in
      `platform-server.ts`. Audited as PLATFORM rows (`logPlatformAudit`).
      An admin change: ADMIN_UPDATES, no store guide.
    - Not built: reels, Facebook Pages, video in Admin posts, an email to
      the owner when the account needs reconnecting, Meta's deauthorize /
      data-deletion callbacks (needed for app review, before any store that
      is not Eddy's). **Nothing here has run against Meta yet** — no Meta app
      existed when S1 and S2 were written; expect fixes on the first live
      connect and post. Guides `docs/user-guides/social-posting.md` (connect)
      and `instagram-posts.md` (posting). No assistant lookup (no policy).

92. **Shipping labels go through RMS's EasyPost account, and a label's money
    and status are written ONLY by the database** (patches/0339; Eddy,
    2026-12-19, plan `docs/superpowers/plans/2026-12-19-shipping-labels.md`:
    D1 RMS's account — a STANDING EXCEPTION to rule 17 like Twilio / Resend;
    D2 Eddy's Jewelers only; D3 never taxed; D4 no commission; D5 markup
    $1.00 by default, changeable per store). Everything is in `src/lib/shipping/`.
    - Sol's OWN copy of RMS's key on Vercel `EASYPOST_API_KEY` (EZTK… = test,
      EZAK… = production; `easyPostKey()`), never a tenant column, never sent
      to the browser. Every shipment carries `reference = sol:<label id>` so
      the two apps' labels can be told apart on EasyPost's invoice. **Before
      ANY other store gets the switch, labels must be paid from a prepaid
      balance (like text credit, rule 83) or the store's own EasyPost key** —
      every label today is charged to RMS.
    - Switch `tenants.has_shipping_labels` (Admin > Tenants > Modules, off;
      menu module 'shipping' = it AND has_retail). Permissions (catalog 35):
      `pos.shipping_labels` (buy, print, track, ring up; manager + clerk),
      `pos.shipping_labels_void` (manager), `pos.shipping_labels_markup`
      (below the store's default markup + Settings → Shipping labels; manager).
    - `shipping_labels` / `shipping_label_settings`: RLS on, NO policy;
      service role after `shippingContext(key)`. Guard trigger (flag
      `app.shipping_label_write`): a new row is 'rated' with no money; status,
      money and tracking change ONLY through `shipping_label_claim` (rated →
      purchasing, ONE buy) / `_release` / `_apply` (what EasyPost says;
      total_charged = cost + markup worked out THERE; voided is final) /
      `_set_file`; no delete. Statuses = `LABEL_STATUSES` (labels.ts) AND the
      CHECK — change both.
    - **The browser never sets a price**: buying re-reads the shipment and
      checks the rate id is one of EasyPost's; the cost is EasyPost's
      `selected_rate`. A shipment that already has a label (a crashed try) is
      recorded, never bought twice. The buy, void, refresh and webhook all end
      in `applyShipment` (labels-server.ts) — the ONE writer of what EasyPost
      says.
    - **Ringing up** = `shipping_label_ring_up()` ONLY: an OPEN retail sale of
      one line at total_charged, flat tax 0 (the tax report counts it as a
      sale with no tax), on the register that takes `pos`, for the label's
      customer (alert gate + salesperson as a sale); paid and completed on the
      sale page. `sale_items.shipping_label_id` is set only there (guard). One
      live sale per label (`shipping_label_sale_of`: not voided). A label line
      never goes on New sale's cart (the tax mirror knows no untaxed line) —
      keep it that way or teach BOTH tax sides. `commission_sync_sale` skips a
      label line. Voiding a label refunds the STORE (EasyPost, days later),
      never the customer — that is a normal return.
    - Label files: private bucket `shipping-labels`
      (`<tenant>/<label id>.pdf|zpl`), copied once from EasyPost's host only
      (`labelHostAllowed`), opened by a 5-minute signed URL.
    - **Webhook** `/api/webhooks/easypost`: EasyPost sends EVERY event of the
      account to EVERY webhook (Luna Azul's labels arrive here, ours there).
      Sol's own webhook is made at the first buy (`ensureEasyPostWebhook`;
      id + mode in platform_settings 'easypost', the HMAC secret in Vault
      `easypost_webhook_secret:<mode>`); it deletes ONLY a webhook at Sol's own
      URL — never Luna Azul's. Signature `X-Hmac-Signature: hmac-sha256-hex=…`
      (NFKD secret). An unknown shipment = 200 ignored; a known one is RE-READ
      from EasyPost, never taken from the body.
    - System health `easypost` (critical: a store has it on and no key).
      Guide `docs/user-guides/shipping-labels.md`. No assistant lookup (no
      policy). Not built: L3 (other stores' billing), international, insurance.

---

## MULTI-STORE MODEL — DAY 1 BAKED IN

We're paying the design cost upfront. (Luna Azul deferred this and now has
unused columns sitting in prod.)

```text
tenants
  id                UUID PK
  parent_tenant_id  UUID NULL FK → tenants(id)   -- chain HQ for branches
  tenant_type       ENUM ('chain_hq','shop','standalone')
  has_pawn          BOOLEAN NOT NULL DEFAULT TRUE
  has_repair        BOOLEAN NOT NULL DEFAULT TRUE
  has_retail        BOOLEAN NOT NULL DEFAULT TRUE
  police_report_format  ENUM ('fl_leadsonline')  -- expandable; v1 ships FL only
  ...
```

Rules:
- A `chain_hq` tenant has no shop floor — it's the rollup container. Its
  user_tenants are the chain owner + chain managers. Children are queried
  via `parent_tenant_id`.
- A `shop` row has `parent_tenant_id IS NOT NULL` and represents one
  physical store. RLS isolates shops from siblings — chain HQ users get
  cross-shop access via a separate `chain_admin` role on the HQ row.
- A `standalone` row has `parent_tenant_id IS NULL` and is its own world.
  Same as Abacus's tenant model.
- Inventory transfers between sibling shops: dedicated `inventory_transfers`
  table with `from_tenant_id` + `to_tenant_id`, both children of the same
  HQ. Cross-chain transfers blocked at the trigger level.
- Reporting at HQ rolls up via `WHERE tenant_id IN (children of HQ)`.

---

## TECH STACK — LOCKED

| Layer | Technology | Notes |
|-------|-----------|-------|
| Framework | Next.js 16 (App Router) | TypeScript strict |
| Styling | Tailwind CSS v4 | `@theme` in globals.css, no config file |
| Components | shadcn/ui (token-overridden) | Tokens from DESIGN-airbnb.md |
| Database | Supabase PostgreSQL | RLS on every table |
| DB connection | Supavisor pooler (IPv4) | NOT direct DB host |
| Auth | Supabase Auth | Email/pw + magic link for portal users |
| Storage | Supabase Storage | Signed URLs only, never public |
| AI | Anthropic Claude API | Sonnet 4.6 (heavy) / Haiku 4.5 (parallel) |
| PDF | @react-pdf/renderer | Tickets, receipts, reports |
| Tables | TanStack Table v8 | Virtual scroll for large pawn books |
| Forms | React Hook Form + Zod | All financial forms |
| Charts | Recharts | KPIs |
| Icons | Phosphor Icons (React) | CLIENT COMPONENTS ONLY |
| Animation | Motion | Spring counters |
| Fonts | Inter (Cereal substitute) + JetBrains Mono | next/font; see DESIGN-airbnb.md §3 |
| i18n | Custom EN+ES context | Day 1 |
| SMS | Twilio | Per-tenant creds in `settings` |
| WhatsApp | Twilio WhatsApp Business | Same Twilio account, approved templates |
| Email | Resend | Per-tenant creds |
| Billing | Stripe Connect (per-tenant) | **Terminal AND Payment Links** |
| Hardware | Stripe Terminal (BBPOS, S700) | TBD, deferred to POS phase |

**Do NOT substitute libraries.** If something doesn't work, flag it.

---

## DESIGN SYSTEM — LOCKED

Visual identity is documented in [DESIGN-lunaazul.md](DESIGN-lunaazul.md)
at project root. That doc is the source of truth — never override hex
values, never substitute fonts, never introduce off-system accent colors.
CLAUDE.md just records the integration points; everything else lives there.

**The ONE exception: the staff side menu's colors + font per store / store
type** (patches/0231; Eddy, 2026-12-10, chose "themes + free colors + a font
list"). Everything is in `src/lib/nav/menu-style.ts`: `MENU_THEMES`, the font
list `MENU_FONTS` (extra faces self-hosted in `src/app/menu-fonts.ts`,
preload off), and a WCAG contrast check (`menuStyleProblems` — text 4.5,
dimmed rows 4.5, highlight 3) that refuses unreadable styles on screen AND on
the server (`cleanMenuStyle`). The Sidebar paints ONLY with the `--mn-*`
variables from `menuStyleVars` — never put a fixed color class back in it.
Stored in `tenants` / `store_types.menu_style` as the colors + font, never a
theme id (NULL = the FIRST theme, `DEFAULT_MENU_THEME_ID` — Onyx & champagne
since 2026-12-10, Eddy; it was navy & gold). Removing a theme never touches
saved styles: they show as custom colors. Read
through `loadStoreMenu` like the layout; edited with `MenuStyleEditor` on
Admin > Tenants > Menu / Store types. Nothing else in the app is restyled.

The system is adapted from the Luna Azul Web SaaS — navy chrome + light
canvas + gold (action) / blue (link). It replaces the previous Airbnb-
derived system. If you find references to `bg-rausch`, `text-ink`,
`bg-cloud`, `border-hairline`, `text-ash`, `text-charcoal`, `rounded-pill`,
or `shadow-elevation`, those are stale — see DESIGN-lunaazul.md §11 for
the find/replace map.

### Integration with our stack

- `src/lib/tokens.ts` exports the palette + radius + shadow scales as TS
  constants. `reportColors` (charcoal-on-paper for PDFs) is intentionally
  separate and stays.
- `globals.css` `@theme` block exposes the palette as Tailwind tokens
  (`--color-navy`, `--color-gold`, `--color-blue`, `--color-background`,
  `--color-card`, `--color-border`, `--color-foreground`,
  `--color-text-secondary`, `--color-muted`, `--color-success`,
  `--color-warning`, `--color-danger`, `--color-info`, etc.).
- **Fonts** — `next/font/local` loads three families, self-hosted in
  `src/app/fonts/` (latin variable woff2 + OFL license each; never go
  back to `next/font/google` — its build-time download failed Vercel
  builds):
  - **DM Sans** (`--font-dm-sans` / `font-sans`) — body / UI default,
    weight 400. Labels: 600. Buttons: 700.
  - **Playfair Display** (`--font-playfair` / `font-display`) — page
    titles + display headings only, weight 700/900. Never on body,
    never on buttons, never below 20px.
  - **JetBrains Mono** (`--font-jetbrains-mono` / `font-mono`) —
    tabular numerals (loan principal, ticket numbers, register
    totals, item SKUs).
- **Base font size:** `<html>` is `font-size: 17px` (one notch above
  browser default). Tailwind `text-base` = 17px, `text-sm` ≈ 14.875px.
- **Border radius scale:** 6 / 8 / 12 / 16 / 9999px. The workhorse is
  `rounded-xl` (12px) — used for cards, primary buttons, inputs, modals.
  Pick from the scale, never invent a value.
- **Shadow scale:** at-rest = none. Hover-lift = `shadow-lg`. Modals and
  dropdowns also use `shadow-lg`. There is no three-layer signature
  elevation — Luna Azul uses Tailwind's `shadow-lg` directly.

### Semantic colors — Tailwind-aligned

Status colors map to Tailwind's defaults:

- **Success** (`#22c55e` / Tailwind emerald-500) — active loans, paid
  invoices, redeemed pawn tickets, ready-for-pickup repair tickets,
  in-stock inventory.
- **Warning** (`#f59e0b` / Tailwind amber-500) — pending review,
  due-soon loan, repair waiting on parts, layaway falling behind,
  hold-period nearing expiration.
- **Danger** (`#ef4444` / Tailwind red-500) — form validation errors,
  destructive actions, banned customer flag, overdue loan past grace,
  abandoned repair.
- **Info** (`#3b82f6` / Tailwind blue-500) — informational badges,
  scheduled / queued status.

Use strictly semantically. Never decorative. Never for emphasis. Never
outside status communication. Action color is Gold (CTA) or Blue (link
/ focus) — not Success / Warning / Danger / Info.

### Motion budget

Four signature behaviors. CSS-only — no Framer Motion, no Motion
library:

1. **Card hover lift:** `hover:-translate-y-1` + `hover:shadow-lg` over
   `transition-all` (~150ms).
2. **Primary button hover lift:** `hover:-translate-y-0.5` +
   `hover:shadow-lg` + `hover:bg-gold-2`.
3. **Sidebar collapse:** `transition-[width] duration-150` between
   `w-52` and `w-16`. Persisted in localStorage.
4. **Sidebar group accordion:** chevron rotation via
   `transition-transform`.

No spring counters, no fade-ins on route transitions, no skeleton
pulses, no scale-up beyond `hover:scale-[1.01]` (and avoid even that).

### Iconography

**Phosphor Icons** (deviation from Luna Azul, which uses Lucide). Already
imported in 30+ files; visual difference at 16–20px is small enough that
Phosphor stays. Phosphor's weight variants (Regular / Bold / Fill /
Duotone) are useful for state expression.

- Sidebar parent items: 18px. Sidebar child items: 16px.
- Card icon (in tinted icon box): 18–20px. Inline button icon: 14–16px.
- Default `text-foreground` on light, `text-white/65` on dark sidebar,
  `text-gold` on active sidebar item.
- Phosphor is client-only: `'use client'` components or pass as
  `ReactNode` from a server component.

### Photography — workhorse, not brochure

- **Inventory items** — top-light, neutral seamless background, 4:3 or
  1:1. Multi-angle carousel inside the detail panel. Card thumbnails at
  `rounded-xl` (the same Card shell used everywhere).
- **Customer ID scans** — never rendered at hero scale, never shown in
  any browse surface. Locked behind admin-only signed URLs.
- **Repair before / in-progress / after** — 1:1 thumbnails in a
  carousel inside the ticket detail. `border-border` dividers between
  angles.
- **No stock photography. No marketing imagery.** The system is an ops
  console.

---

## USER ROLES

### Global role (`profiles.role`)
| Role | Access |
|------|--------|
| superadmin | Platform operator. `/admin/*`. Auto-member of every tenant they create. |
| (NULL) | Regular user. Per-tenant access via `user_tenants`. |

### Per-tenant role (`user_tenants.role` — `tenant_role` enum)
| Role | Access |
|------|--------|
| owner | Everything within the tenant. Settings, team, billing, delete. |
| chain_admin | HQ-only role. Read+write across child tenants. No team management on children. |
| manager | Full ops in one shop. No team / billing. |
| pawn_clerk | Pawn intake/redeem/extend, retail sale, customer mgmt. No reports beyond daily register. |
| repair_tech | Repair-ticket workflow (intake → work order → pickup). No financial admin. |
| appraiser | Read-only on pawn intake. Can quote / counter. No write to ledger. |
| client | Customer portal — own active loans, repair tickets, payoff link. |

A single auth user can hold different roles in different tenants
(e.g. chain owner = `chain_admin` at HQ + `owner` at standalone shop).

**Enforcement layers (all three required):**
1. **RLS** — every tenant-scoped policy joins through `user_tenants`.
   Helpers: `my_tenant_ids()`, `my_role_in_tenant()`, `my_is_staff()`,
   `my_chain_tenant_ids()` (children of any HQ I'm chain_admin at).
2. **Proxy middleware** (`src/proxy.ts`) — role-based route gating.
3. **Server-action guards** — `requireSuperAdmin()` /
   `requireRoleInTenant()` / `requirePermission()` at the top of every
   server action.

---

## DOMAIN MODULES

### 1. Customers
- Name, phone, email, address, photo
- ID type (DL / passport / state ID), number, expiry, issuing state
- ID scan (Storage, signed URL only)
- Signature on file (Storage)
- Banned-list flag with reason + set-by
- Communication preference (email / sms / whatsapp)
- Language (en / es)
- Multi-tenant scoped — a customer at shop A is NOT visible at shop B,
  even within the same chain. (HQ rollup queries the union.)

### 2. Inventory
- Item ID, description, category (ring / chain / watch / coin / etc.)
- Metal type, karat, weight (g + dwt)
- Stones (sub-table: count, type, cut, est_carat, color, clarity)
- Cost basis (acquisition cost), list price, sale price (after discount)
- Photos (Storage, multi-image)
- Location (case / safe / vault / display)
- Source enum: `pawn_forfeit | bought | consigned | new_stock | repair_excess`
- Status enum: `available | held | sold | scrapped | transferred`
- For forfeitures: `source_loan_id` FK back to the original pawn loan

### 3. Pawn loans (gated on `has_pawn`)
- Customer (FK), collateral items (M:N to inventory-style item snapshots
  — pawned items live in a separate `pawn_collateral_items` table, NOT
  `inventory`, until forfeiture)
- Principal, interest rate (per-state legal cap), term (days), due date
- Status: `active | extended | partial_paid | redeemed | forfeited | voided`
- Payment history (sub-table — every interest payment, partial principal,
  full redemption)
- Ticket number (auto-incremented per tenant, padded)
- Ticket print state (printed/unprinted) — printing locks core fields
- Customer signature (capture device or paper-scan upload)

### 4. Loan operations
- **Extension**: writes a new `loan_events` row, updates due date,
  optionally collects interest now or rolls into next term
- **Partial payment**: principal + interest split, recalculates balance
- **Redemption**: full payoff, releases collateral, item NEVER hits
  `inventory` table (because it was never ours to sell)
- **Forfeiture**: triggered manually after due-date + grace window;
  collateral items copy into `inventory` with `source='pawn_forfeit'`
  and `source_loan_id` set; loan status flips to `forfeited`

### 5. Buy outright
- Same intake form as pawn collateral (item description, photo,
  customer ID required)
- Item lands directly in `inventory` with `source='bought'`
- Hold period configurable per state (FL = 30 days for jewelry as of
  this writing — check current statute before going live in any state)
- During hold period, item is `status='held'`, NOT sellable
- Hold expiry trigger flips status to `available`

### 6. Repair tickets
- Customer (FK), item description (free-text + photos — NOT inventory,
  customer's item)
- `service_type` enum: `repair | stone_setting | sizing | restring |
  plating | engraving | custom`
- Work needed (free-text), quote, deposit collected, due date promised
- Stones (sub-table — for stone setting: customer-supplied or shop-
  supplied, mounting type, position, size)
- Technician assigned (FK to `user_tenants`)
- Status: `intake | quoted | in_progress | needs_parts | ready | picked_up | abandoned`
- Photos: intake (before), in-progress (with technician notes), final (after)
- Parts used (sub-table → links to `inventory` for shop-supplied stock)
- Time logs (sub-table — start/stop, technician)
- Pickup: final balance, customer signature, pickup-by name + ID check
- Abandoned items: jurisdiction-specific abandon period (FL = 90 days
  after promised pickup); abandoned items convert to inventory with
  `source='abandoned_repair'` and a notice trail

### 7. Retail / POS
- Sale: line items (inventory FK or non-inventory free-text), tax,
  discount, payment (cash / card via Stripe Terminal / split)
- Return: original-sale FK required, restock to inventory
- Layaway: deposit + payment schedule, item status flips to `held`,
  customer can pay over time, default cancellation policy per tenant
- Register close: end-of-day cash count, card batch reconciliation,
  variance flag

### 8. Customer portal (`/portal`)
- Active pawn loans with due dates, payment history, payoff balance
- Pay-by-link via Stripe Payment Link (per loan, real-time balance)
- Repair tickets — status, photos when ready, ready-for-pickup notice
- Layaway balances + pay-by-link
- Communication preferences

### 9. Communications
- Twilio SMS, Twilio WhatsApp (approved templates), Resend email
- Triggers:
  - Pawn maturity reminder (T-7, T-1, day-of, T+1, T+7)
  - Repair ready-for-pickup
  - Layaway payment reminder
  - Hold-period expiration (internal alert, not customer-facing)
- All bilingual, customer's `language` preference picks which one sends

### 10. Reporting + compliance
- Daily register (cash, card, totals, variance)
- Pawn aging (active loans by days-to-due)
- Redemptions / forfeitures / interest income
- Inventory turn (days from acquisition → sale, by source)
- Police-report export (FL LeadsOnline format v1)
- Chain-level rollup at HQ tenants
- Audit log per tenant

---

## DATABASE — CORE TABLES (skeleton only; full DDL ships in patches/)

```text
tenants                 (multi-tenant root + chain support + module gates)
profiles                (extends auth.users, global role only)
user_tenants            (per-tenant role + permissions)
settings                (per-tenant: Twilio/Resend/Stripe Connect)
tenant_billing_settings (1:1 with tenants — Stripe Connect tokens)
audit_log               (immutable mutation history)
compliance_log          (police-report source of truth — write-once)

customers
customer_documents      (ID scan, signature)

inventory_items
inventory_item_photos
inventory_item_stones
inventory_transfers     (between sibling shops in a chain)

loans                   (pawn — gated on has_pawn)
loan_collateral_items   (frozen-at-intake item snapshots)
loan_events             (extension, payment, redemption, forfeiture)
loan_payments

repair_tickets
repair_ticket_items     (parts used FK → inventory)
repair_ticket_stones    (stone-setting jobs)
repair_ticket_events    (status transitions)
repair_ticket_photos
repair_time_logs

sales
sale_items
sale_payments
returns
layaways
layaway_payments
register_sessions       (open/close + cash count)

message_templates
message_log
```

Every scoped table: `tenant_id` (NOT NULL FK), `created_at`, `updated_at`,
`deleted_at`. Mutations route through audit_log. Tickets/loans/sales freeze
on `is_posted = TRUE` via trigger.

---

## FOLDER STRUCTURE (target)

```text
pawn/
├── src/
│   ├── app/
│   │   ├── (auth)/login, magic-link, set-password, forgot-password
│   │   ├── (admin)/admin/tenants, /admin/billing
│   │   ├── (staff)/
│   │   │   ├── dashboard
│   │   │   ├── customers
│   │   │   ├── inventory
│   │   │   ├── pawn        (gated — sidebar entry hidden if !has_pawn)
│   │   │   ├── repair
│   │   │   ├── pos
│   │   │   ├── reports
│   │   │   ├── compliance
│   │   │   ├── team
│   │   │   └── settings
│   │   ├── (portal)/
│   │   │   ├── portal/loans
│   │   │   ├── portal/repairs
│   │   │   └── portal/layaways
│   │   └── api/
│   │       ├── stripe/{connect,webhook,terminal}
│   │       ├── ai/...
│   │       ├── compliance/police-report/[format]
│   │       └── ...
│   ├── components/
│   │   ├── ui/                shadcn customized
│   │   ├── layout/            Sidebar, TopBar, TenantSwitcher, etc.
│   │   ├── pawn/              ticket forms, payment dialog
│   │   ├── repair/            intake, work-order board, pickup dialog
│   │   ├── pos/               cart, payment, terminal binding
│   │   └── ...
│   ├── lib/
│   │   ├── tokens.ts          locked design tokens
│   │   ├── supabase/{client,server,admin,middleware,ctx,guards}.ts
│   │   ├── i18n/{config,en,es,context,use-lang}.ts
│   │   ├── ai/prompts.ts
│   │   ├── pdf/               TicketPDF, RepairTicketPDF, ReceiptPDF
│   │   ├── compliance/
│   │   │   └── police-report/
│   │   │       ├── index.ts                  format dispatcher
│   │   │       └── formats/fl-leadsonline.ts FL exporter
│   │   ├── pawn/              loan math (interest, payoff, extension)
│   │   ├── repair/            workflow state machine
│   │   ├── stripe/{client,terminal,payment-link}.ts
│   │   ├── twilio/{sms,whatsapp}.ts
│   │   ├── email/send.ts
│   │   └── validations/       Zod schemas
│   └── types/database.ts      Supabase-generated, NEVER hand-edited via `>`
├── patches/                   numbered SQL migrations
├── scripts/
│   ├── db-types.mjs           safe wrapper (write→tmp→atomic rename)
│   ├── seed.ts
│   └── audit-data-integrity.py  read-only diagnostic (carry from LunaAzul)
├── .githooks/pre-push         i18n drift + as-any drift watchdogs
├── dev-watchdog.mjs           cloned from Abacus, retargeted to :3060
├── proxy.ts                   role-based routing
├── next.config.ts             turbopack.root pinned to __dirname
├── package.json
├── .env.local                 GITIGNORED
├── CLAUDE.md                  this file
├── AGENTS.md                  Next.js 16 framework-level agent rules (stub)
├── DESIGN-airbnb.md           visual identity source of truth
└── Progress.txt               session log
```

---

## I18N — DAY 1

Every user-facing string flows through the i18n system. Every printable
ticket renders in BOTH languages on the same page (split layout) OR picks
based on customer's `language` preference, depending on document type.

- `lib/i18n/{config,en,es,context,use-lang}.ts` — same shape as Luna Azul.
- Pre-push hook: i18n drift check. New keys must land in BOTH `en.ts`
  and `es.ts` or the push fails.
- Print pages (pawn ticket, repair ticket, receipt, layaway agreement)
  always render bilingual on the same physical page.

---

## STRIPE — BOTH SURFACES

### Connect (per-tenant)
Same OAuth flow as Abacus (`/api/stripe/connect/start` → Stripe →
`/api/stripe/connect/callback`). Saves account ID + tokens to
`tenant_billing_settings`. Auto-provisions the webhook endpoint at
callback time. Both surfaces (Terminal + Payment Links) work off the
same connected account.

### Stripe Terminal (card-present, in-store)
- POS pairs to a physical reader (BBPOS WisePOS E or similar)
- Server creates a `PaymentIntent` with `payment_method_types: ['card_present']`
- Reader collects → captures → webhook fires `payment_intent.succeeded`
- Webhook posts the sale to `sales` + `sale_payments` rows

### Stripe Payment Links (online, customer portal)
- Customer portal renders a "Pay payoff balance" button per active loan
- Clicking generates a Checkout Session with `client_reference_id =
  loan_id` and `metadata.tenant_id`
- On success, webhook posts a `loan_payments` row + recalculates balance;
  if `loan_payments.SUM = principal+interest`, status flips to `redeemed`

Both flows share the same per-tenant webhook endpoint.

---

## COMPLIANCE — POLICE-REPORT EXPORT

- Source of truth: `compliance_log` table (write-once on intake).
- Exporter dispatcher at `lib/compliance/police-report/index.ts` reads
  `tenants.police_report_format` and routes to the right format module.
- v1 ships **`fl-leadsonline.ts`** ONLY. New states = new file under
  `formats/`, new enum value, no fork.
- Output: file format the agency expects (CSV / fixed-width / API call —
  varies by jurisdiction). FL LeadsOnline = upload format documented at
  https://leadsonline.com/ — confirm exact spec before going live.
- ID retention rules: `lib/compliance/retention.ts` — window per
  jurisdiction (`jurisdictions.record_retention_years`). FL = 3 years
  post-transaction. Customer DELETE blocked while any loan + any
  retention window is active.

---

## AUDIT LOG

Every mutation gets a row. Same shape as Abacus:

```text
audit_log
  user_id, tenant_id, customer_id?, action, table_name, record_id,
  changes JSONB, ip_address, created_at
```

Logged: every loan event, repair-ticket transition, sale, return,
inventory transfer, customer-record edit, compliance export run.
NEVER deletable.

---

## ENV VARS

```text
# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # server-only

# Database (Supavisor pooler URL)
DATABASE_URL=                     # postgres.<ref>@aws-1-us-east-1.pooler.supabase.com:6543

# Anthropic
ANTHROPIC_API_KEY=

# OpenAI (Whisper transcription for /api/ai/voice/pawn-intake)
OPENAI_API_KEY=

# Stripe (platform-level)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=

# Resend (platform-level fallback only — per-tenant creds in settings)
RESEND_API_KEY=

# App
NEXT_PUBLIC_APP_URL=http://localhost:3060
NEXT_PUBLIC_BASE_DOMAIN=          # for tenant-subdomain landing pages later

# Tocoloro (Sol's own website builder)
TOCOLORO_API_URL=                 # "Create my website" calls <this>/api/sol/v1/sites; https only; default https://tocoloro.com

# Tocoloro's reviews API (the promotion's "review on our website", rule 76) — server only
SOL_REVIEWS_API_KEY=              # rvk_…, made in Tocoloro's admin; unset = the manual tick on Admin > Billing
SOL_REVIEWS_API_URL=              # optional; default https://soljewelrysuite.com

# AI phone answering through RMS's Retell account (rule 84) — server only
RETELL_API_KEY=                   # RMS's Retell key Sol WRITES with (Send to Retell)
RETELL_WEBHOOK_KEY=               # the account key with Retell's WEBHOOK badge — the only one Retell signs calls with; unset = RETELL_API_KEY is tried

# WhatsApp through Kapso (rule 80) — RMS's Kapso account, server only
KAPSO_API_KEY=                    # unset = WhatsApp "not available yet" on Settings; stores text instead

# Shipping labels through RMS's EasyPost account (rule 92) — server only
EASYPOST_API_KEY=                 # EZTK… = test, EZAK… = production; unset = labels "not set up yet"

# Sol's own Meta app (social posting, rule 91) — server only
META_APP_ID=                      # the META app id (not an Instagram app id)
META_APP_SECRET=
META_IG_CONFIG_ID=                # the Unified Login configuration (instagram_basic + instagram_content_publish); unset = "Not set up yet"

# Cron
CRON_SECRET=                      # for /api/cron/* endpoints

# Vercel (the customer portal on a shop's own address, rule 72) — server only
VERCEL_DOMAINS_TOKEN=             # may change Sol's project domains; unset = "Not set up yet"
VERCEL_PROJECT_ID=                # Sol's own Vercel project (also read by System health)
VERCEL_TEAM_ID=                   # its team, when the project is a team's
```

Twilio creds + per-tenant Resend creds + Stripe Connect tokens live in
the DB (`settings` + `tenant_billing_settings`), not env. Per-tenant
config without redeploys.

---

## BUILD PHASES

### Phase 0 — Foundation skeleton (CURRENT)
- Next 16 scaffold (TS strict, Tailwind v4, src dir, App Router, Turbopack)
- dev-watchdog.mjs → port 3060, 4GB heap, 25-min cycle
- Supabase project + initial schema (tenants, user_tenants, profiles,
  settings, tenant_billing_settings, audit_log) + RLS + helper functions
  + tenant provisioning RPC
- `getCtx()`, guards, proxy
- i18n EN+ES skeleton
- Auth pages (login, magic-link, set-password, forgot-password)
- Three layouts: (admin), (staff), (portal) with role gating
- Tenant provisioning UI at `/admin/tenants` + license-key onboarding
- Vercel project linked, env imported, first deploy green
- Pre-push hooks (i18n drift, as-any drift) installed
- Progress.txt + CLAUDE.md committed

### Phase 1 — Customers + Inventory
Data spine. Customer CRUD with ID capture. Inventory item CRUD with
photos to Storage. Stone sub-records. NO pawn / repair / sale yet.

### Phase 2 — Pawn loans (gated on `has_pawn`)
Intake → active → redeem / extend / forfeit. Ticket print. Payment
history. Forfeit-to-inventory hook. Customer-portal loan view.

### Phase 3 — Repair / stone setting
Intake → work order board → pickup. Service-type enum drives variants.
Photo trail. Technician time logs.

### Phase 4 — Retail / POS
Sale, return, layaway, register close. Stripe Terminal binding.
Card-present payment flow.

### Phase 5 — Customer portal (full)
Loans + payoff link, repair status, layaway balance, pay-by-link.
Realtime updates on ticket status.

### Phase 6 — Communications
Twilio SMS + WhatsApp + Resend wired per-tenant. Maturity reminders,
repair-ready notifications, layaway reminders. Bilingual.

### Phase 7 — Reporting + compliance
Daily register, pawn aging, FL LeadsOnline exporter, inventory turn,
chain rollup at HQ tenants.

### Phase 8 — Polish
Mobile, audit viewer, real Stripe smoke test, dark mode (if Claude
Design palette includes one).

---

## QUICK REFERENCE — COMMANDS

```bash
npm run dev          # dev-watchdog → :3060
npm run dev:raw      # raw next dev :3060 (escape hatch)
npm run build        # production build
npm run start        # next start :3060
npm run lint
npm run typecheck    # tsc with a 6 GB heap — plain `npx tsc` runs out of memory
npm run db:types     # safe wrapper — write→tmp→atomic rename
npm run seed
```

---

## HANDOFF — see Progress.txt

Every session ends with a Progress.txt update. Start every session by
reading the RESUME HERE block in Progress.txt.
