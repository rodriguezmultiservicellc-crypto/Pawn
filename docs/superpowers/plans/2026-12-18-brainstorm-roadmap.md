# Sol — build plan from the Dec 18 brainstorm

Source: Eddy's email "Sol - list for Armando (Dec 18 brainstorm)", 2026-12-18.
Written 2026-12-18 after checking what Sol already has.

## Rules for every item

- **Off by default.** Each feature is a store switch (`tenants.has_*`, Admin > Tenants > Modules),
  like every module today. It goes on at Eddy's Jewelers first, and other stores get it only after
  a week or two at a real counter.
- **Extra care on money.** Commissions, refinery payouts, financing and Abacus numbers follow the
  existing money rules: amounts are `numeric(18,4)`, the database owns the totals, and mistakes are
  voided, never edited.
- **Permissions.** Every new action gets a permission key: who can use it, and who can change its
  settings (CLAUDE.md rule 56).
- **The usual "done" list.** Each feature ships with its user guide, What's new entry, EN + ES words
  and tests (rules 65 and 67).

## What Sol already has

| # | Item | Status in Sol today |
|---|------|---------------------|
| 1 | Twilio line-type detection | **Not in Sol.** Nothing looks up whether a number is a cell phone. Missed-call text back (#3) needs it. |
| 2 | RingCentral dial pad out of the way | **Mostly done** (rule 85): a phone icon in the top bar, hidden until opened, and click-to-call opens it. Not built: popping it out into its own window. The Luna Azul part belongs to the Luna Azul session. |
| 4 | Review requests | Sol shows the store's Google reviews on its pages. **It does not ask** for reviews. |
| 7 | Per-employee permissions | **Half done.** Team > "What they can do" can *add* keys for one person, but cannot *take one away*. There is no "customized" marker. |
| 8 | Memo / consignment | **Consignment from customers is built** (rule 19: payables, minimum price, payouts). **Memo from vendors is not.** |
| 9 | Gold buying without pawn | Buying exists, but `/buy/new` requires `has_pawn`, and in Florida it opens the pawn form. A jewelry-only store cannot buy gold. |
| 12 | GIA lookup | A placeholder only (`src/lib/diamonds/cert.ts`): "verify on GIA" links, no real lookup. No loose-stone parcels. |
| 13 | Appraisals | **A module exists** (appraisals, stones, photos). It needs checking against the checklist in the email. |
| 3, 5, 6, 10, 11, 14–24 | | **Not built.** |

## Phase 1 — Eddy's priorities

1. **Memo inventory (#8).** Add the vendor side next to the existing customer consignment:
   - Mark a piece as memo: the vendor, the agreed cost, and the return-by date.
   - Keep memo pieces out of owned inventory value.
   - When a memo piece sells, it becomes a bill owed to the vendor through the existing vendor
     payables (rule 38).
   - When the return-by date comes, the piece is returned to the vendor.
   - Customer consignment stays as it is.
   - Permission `inventory.memo`.
2. **Commissions (#6a).** The store's rules: a flat percent, or a percent by category.
   - The database works out a commission line when a sale completes, and takes it back on a void or
     return. This works like consignment payables, by triggers only.
   - Each salesperson has a running total, and the hours and commissions can be exported.
   - No payroll.
   - Permissions: `team.commissions_view` (your own; managers see everyone's) and
     `team.commissions_rules`.
3. **Time clock (#6b).** Clock in / out at the counter with the PIN that already exists.
   - Weekly hours per person.
   - A manager fixes a missed punch with a reason, and the correction is kept.
   - Exported together with commissions.
4. **Gold buying without pawn (#9).** A "Buy gold" screen for stores that have retail but no pawn.
   - It uses the same intake and `recordBuy()` (rule 30), so the police report and compliance log
     work as they do now.
   - The hold period comes from a new **secondhand dealer** rule in `jurisdictions` (Florida
     chapter 538), never from the pawn timing.
   - **The Florida statute must be verified before building** (rule 18).
5. **Per-employee overrides (#7).** Add *switch off* for one person next to the existing *switch on*.
   - A "customized" marker shows on the employee page.
   - Every change is already audited, and the log will name each key that changed.
6. **Line-type detection (#1).** Ask Twilio Lookup once per phone number and keep the answer
   (mobile / landline / VoIP) on the customer. It costs about $0.008 per lookup on RMS's Twilio.
7. **Missed-call text back (#3).** When RingCentral reports a missed call (rule 85's events, which
   need the Call Control permission) or Retell does:
   - one text from the store's own number, to cell phones only;
   - at most one per number per day;
   - the store writes its own message;
   - the reply lands in the Text inbox.
   - Consent (Eddy, 2026-12-18): text only a customer with a recorded yes (rule 39). Every missed call
     is still tracked on Messaging → Calls with a call-back follow-up.
8. **Review request (#4).** After a repair pickup or a layaway payoff, the store's Google review
   link goes out through `dispatchMessage`, which follows the consent rules.
   - One per customer per 90 days.
   - The link is saved in Settings.
9. **Daily owner summary (#5).** At closing, per store: sales, pawns, redemptions, cash and open
   repairs.
   - Sent by WhatsApp through Kapso, using a UTILITY template that Meta must approve. Email is the
     fallback.
   - The numbers come from the same functions the reports use (`loadDrawerCash` and the others).

## Phase 2 — after launch

10. **Repair price book (#17).** Prices by job, metal / karat and amount of work. Jobs that add metal
    follow the gold price. A manager override is logged.
11. **Appraisals (#13).** Fill the gaps against the email's checklist:
    - the purpose and type of value, natural vs lab-grown, treatments, "estimated" when graded in
      the mounting;
    - the appraiser's credentials and signature, set per store, and a disclaimer each store can edit;
    - a branded PDF saved on the customer, and a re-appraisal reminder every 2–3 years.
12. **Refinery lots (#10).** A lot is made from bought scrap plus the store's own stock (unsold
    pieces, broken pieces, bench scrap).
    - Pieces still inside their buy hold are blocked.
    - The lot shows totals by karat, the cost, and an estimate at spot.
    - Stock that goes into the lot leaves inventory at cost.
    - The refiner's actual payout shows the profit and the difference from the estimate.
    - The money follows the same append-only rules as the rest of Sol.
13. **Special orders (#11).** The customer picks a Quality Gold piece and pays a deposit (booked like
    a layaway deposit). Sol tracks ordered → shipped → arrived → customer told → balance paid at
    pickup. The store orders by hand on QG's site until QG grants API access (Eddy is following up).
14. **Trade-ins / upgrades (#16).** The store sets its policy (full credit toward a piece worth more;
    for chains, credit by weight). Sol checks the rule, the credit is a sale line, the old piece goes
    back into inventory as pre-owned, and the Sales CRM can message past buyers.
15. **Care plans (#14)** and **watch battery plans (#15).** Both are a "plan" record sold on a sale,
    tied to the item and the customer, used up through repair tickets at no charge.
    - Care plans send a reminder every 6 months.
    - Battery plans print the plan number and date on a rat-tail / dumbbell tag. The DYMO / Zebra
      tag printing already exists.
    - **The Florida service-warranty rules must be checked before a lifetime plan is sold**
      (Fla. Stat. ch. 634).
16. **Calendar and booking (#18).** One calendar per store that *reads* every dated thing already in
    Sol: repairs promised, layaway due dates, special orders, follow-ups. Appointments are added on
    top, with online booking onto a salesperson and a reminder the day before.

## Phase 3 — financing

17. **Affirm / Klarna through Stripe (#21).** Check first whether they can be switched on for Checkout
    on the store's own Stripe account, in Stripe's current docs.
    - At the counter: the clerk sends a pay link by text, reusing the live-sale pay-link path
      (rule 42), and the sale closes when it is paid.
    - Cheapest of the three, so it goes first.
18. **One financing-provider layer, then Acima (#19), Snap and Progressive (#20).**
    - Each store connects its own account; the keys go in Vault.
    - "Pay with Acima" sends the application, and the sale closes as paid by Acima once it is
      approved.
    - Acima's full documentation must be requested through their form first.

## Phase 4 — add-ons and later

19. **Sol → Abacus (#22).** Sol sends a daily summary through a documented API (rule 17: separate
    apps, no shared database), and shows the P&L that Abacus sends back. **The Abacus side is built
    by the Abacus session** (session lanes).
20. **TV display (#23).** A paid add-on. A public screen with its own token shows live buying prices,
    new arrivals and offers; sold pieces drop off automatically. It reads only public data, like the
    Storefront API.
21. **GIA lookup + loose-stone parcels (#12).** First find out what software access GIA gives. Parcels
    are tracked by carat weight, and stones used on a repair job are costed to that job, like the
    bench-materials ledger (rule 37).
22. **Jewelers Mutual insurance (#24).** Research their jeweler program first.

## Eddy's decisions (2026-12-18)

1. **Missed-call text back: no text without a recorded yes.** Only a caller whose customer record has
   `text_consent = 'yes'` gets the automatic text. Every missed call is still **tracked**: it stays on
   Messaging → Calls as missed, with a follow-up for staff to call back.
2. **Commissions:**
   - Layaways earn commission when they are paid off.
   - A return takes the commission back.
   - Not decided by Eddy, so this is my assumption: commission is figured on the sale after discounts,
     before tax.
3. **Time clock:** the counter PIN is enough.
4. **Gold buying without pawn:** Eddy's Jewelers does not need it (it is already a pawnbroker). It ships
   with the **jewelry suite** plans for stores that have no pawnbroker license. Those stores buy as
   secondhand dealers, so the Florida chapter 538 hold must be verified before it is built.
5. **Line-type lookups:** RMS pays (on RMS's Twilio). My reading of Eddy's yes.
6. **Add-on prices:** Eddy enters them later on Admin → Add-ons billing.

## For Eddy (outside Sol)

- Follow up with Quality Gold about API access.
- RingCentral lines for stores: Sol's side is built (rule 85). Each store pays RingCentral directly.
- Luna Azul's dial pad change: it goes to the Luna Azul session.
