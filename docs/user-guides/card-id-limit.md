<!-- summary: ID for card payments: over the store's limit a counter card payment needs the customer's ID on file; the chargeback proof Sol keeps, and the manager override. -->
<!-- keywords: chargeback, card ID, ID for card, card limit, card over 200, customer ID, proof, dispute, credit card, debit card, manager override, contracargo, identificación, tarjeta, límite, disputa, prueba, autorización del gerente -->
<!-- pages: /settings/general -->
# ID for card payments

## What it is
A protection against chargebacks. The store sets an amount. A card payment at the counter of that amount or more needs a customer whose ID is on file and not expired. Sol keeps, with each of those payments, who the customer was, their ID as it was on file, the ID scan, who took the payment and when: the proof the store sends the card company if the customer disputes the charge.

It counts only what goes on the card: the card reader, the card machine, a payment type that is a card, or the card part of a split. Cash next to it never counts. Online payments (the customer's link, the website) are not covered: the customer is not at the counter.

It covers every counter card payment: New sale, the sale page, layaway payments and down payments, Pay together, pawn payments and Redeem, and repair deposits and pickup.

## Turn it on (owner)
Side menu: Settings → General → **ID for card payments**.
1. In **Ask for the ID from (card amount)** type the amount, for example 200.
2. Optional: in **Also ask for phone and full address from (optional)** type a higher amount, for example 1000. From that amount the customer's phone and full address (street, city, state, ZIP) must be on file too.
3. Press **Save**. Leave a box empty to turn that part off.

## At the counter
When a card payment is over the limit and something is missing, Sol does not charge the card and shows what is missing:
- No customer on the sale: pick the customer, or scan their ID with the license scanner (it finds or adds the customer), then charge again.
- The customer has no ID number, no expiry date, or an expired ID: press **Open the customer (new tab)**, complete the record from the ID the customer hands you, then charge again.
- Over the second amount, the phone or the address is missing: add them the same way.

Nothing is charged or recorded until the check passes. On New sale the check runs before the sale is written.

## Manager override
A manager can let one payment through without the ID, with a reason the store keeps with the payment.
1. Under **Manager override**, type the **Reason**.
2. A manager signed in presses **Approve**. If the clerk is signed in, a manager types their **Manager PIN** on the clerk's screen (the store's counter PINs must be on), then **Approve**.
3. Charge the card again. The approval covers that clerk, that customer (or no customer), up to that amount, for 30 minutes, once.

## Common questions
**Who can approve without the ID?** A manager or the owner by default: the permission "Let a card payment over the ID limit go through without the customer's ID". The owner can give it to other roles in Settings → Roles.

**Who can change the amounts?** The owner (or the chain's admin).

**Does a cash payment ever need the ID?** No. Only the card part of a payment counts.

**A split of $150 cash and $100 card on a $200 limit?** No ID: only the $100 on the card counts.

**Where is the proof kept?** With each card payment over the limit, Sol keeps the customer, their ID number, state and expiry, phone, email, address, the ID scan on file, who took the payment and when. It is never edited or deleted.

**A pawn customer always has their ID on file. Why was it refused?** Their ID expired since the ticket was written. Update the expiry from the new ID on the customer's record, then charge again.
