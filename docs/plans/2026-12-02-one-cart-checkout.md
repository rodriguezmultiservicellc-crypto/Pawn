# Future plan — One cart: pay a pawn, a sale, a repair and a layaway together

Asked by Eddy, 2026-12-02. **Not started.** Saved so a later session can build it.

## What Eddy wants

One cart at the counter. The clerk adds any mix of the customer's items to it:

- one or more **pawn tickets**: interest / extension / partial payment / payoff
- one or more **sales**: new items rung up, or the balance of an open sale
- one or more **repair tickets**: deposit or pickup balance
- one or more **layaways**: a payment

The customer then pays **everything at once**: one total, one tender or split
tenders (cash, card reader, card machine, store credit where allowed), one
receipt.

## Rules it must keep (from CLAUDE.md)

Every piece books through the path that already exists for it. The cart is a
front end over those paths and never adds a second way to price or book money:

| Piece | Existing path (never copy it) |
|---|---|
| Pawn | `planPayment` → `commitPayment` / `payLoansTogether` (rule 25), with `chargeModelOf(rules)` (rule 18), Principal first (rule 18), firearm check (rule 43) |
| Layaway | `layaway_add_payments()` (rule 46), `CashReceivedBox` change (rule 47) |
| Sale | `sale_create` + `sales_tax_quote()` (rule 20), store credit only via `store_credit_redeem_on_sale()` (rule 19) |
| Repair | `collectDepositAction` / `recordPickupAction` (`src/app/(staff)/repair/[id]/actions.ts`) → `repair_ticket_events.payment_method` |
| Card reader | ONE `reader_charges` row for the whole cart, booked only once the card is approved (rule 55), as the Pay togethers do today |
| Drawer | `loadDrawerCash` must count every cart tender exactly once (rule 24) |

## Design sketch

1. **One visit id.** A new `checkout_visits` row (tenant, customer, clerk, total,
   tenders). Each booked piece carries `checkout_visit_id`, the same way
   `loan_events.payment_group_id` and `layaway_payments.payment_group_id` already
   group a visit. That id prints the receipt and voids the visit.
2. **Plan everything, then commit.** The server prices every piece first. Any
   refusal (ticket changed, layaway paid off, sale line under a consignment
   floor, missing firearm check, closed register) means nothing is booked. Then
   all the pieces are committed in ONE database transaction: a new
   `checkout_commit()` SQL function calls the existing functions. Pawn pieces
   commit through the TS `commitPayment` today, so either move that into SQL or
   make the commit resumable by the visit id. **Decide this first.**
3. **Card reader.** New `reader_charges` kind `checkout_visit` (customer + lines).
   The card is charged EXACTLY the cart total. Approved → claim → step 2. If the
   card was charged but the cart can't be booked → `not_booked` + an audit row
   saying it needs a refund (rule 55).
4. **Split tenders** across the cart: each tender is assigned to pieces in a
   fixed order the server decides (pawn interest first? Eddy decides), never by
   the browser.
5. **Receipt.** One printed receipt (Letter / Thermal) built only from what was
   booked, grouped by kind, balance owed in large print (as in item 822), EN + ES.
6. **Void.** Owner / manager voids the whole visit with a reason, using each
   piece's own reversal (rules 23, 47; sale void; repair). A piece that can no
   longer be voided blocks the visit void (show which piece).
7. **UI.** A "Checkout" screen picked from the customer: lists their open
   tickets, layaways and repairs with what is owed. Tick a row → it goes in the
   cart with an amount. A "Ring up items" button adds a sale. Entry points: the
   customer page, POS, and the Pay together buttons (which become this cart).

## Open questions for Eddy

- Can one cart hold more than one customer? (Pay together today = one customer only.)
- Tender order when the money doesn't cover the whole cart, or refuse a partial cart?
- Store credit as a tender for pawn / layaway / repair? (Today only sales take it.)
- Should the existing Pay together screens be replaced by this cart or stay?
- Is the online / portal side in scope (one payment link for several items)?
