<!-- summary: Taking money on a pawn ticket: interest, moving the due date, paying down the loan, Principal first, paying several tickets together, card reader, free time, voiding a payment, receipts. -->
<!-- keywords: pawn payment, interest payment, extend, renew, move due date, pay down, principal, pay together, card reader, card machine, free time, void payment, receipt, pago de empeño, pagar intereses, extender, renovar, abonar, abono al principal, pagar varias boletas, tiempo gratis, anular pago, recibo -->
<!-- module: pawn -->
<!-- permission: pawn.tickets -->
# Pawn payments

## What it is
Every payment on a pawn ticket goes through one dialog, **Payment / Extend**. The same payment can pay the interest, move the due date (extend or renew the ticket), and pay down the loan. You choose how far the due date moves and how much the customer gives; the program works out how the money is split and refuses anything that is not allowed. Paying the whole balance redeems the ticket (see the guide on redeeming).

## How to get there
- On the ticket page, press **Payment / Extend**.
- On the Pawns list (`/pawn`), press **Take payment** on the row, or **Extend / renew** in the row's "…" menu. The dialog shows the ticket number and customer at the top.
- The register that takes pawn money must be open. If it is closed you will see "Open the {name} register first." Open it on **Sessions** (`/sessions`).

## How the charge works, in plain words
- The interest rate and the way the charge is figured come from the store's settings and its state's rules. The numbers are not typed by the clerk.
- The first period (or the first few, as the store is set up) is charged in full from the day it starts. After that the charge runs by the day.
- Interest owed is paid before anything goes toward the loan. The dialog shows the split under **How this payment is applied**; you cannot change it.
- Money paid toward the loan lowers the charges that come AFTER it, because interest is figured on what is still owed. A charge already owed when the payment is made does not change.
- If the customer paid interest ahead for time that has not passed yet and then pays off, the unused part comes off what they owe. The ticket page shows it as **Interest paid ahead, not used**.
- No payment can be more than the payoff.

## Take a payment
1. Open **Payment / Extend**.
2. In **Move the due date**, pick how far the payment moves the due date. Each choice shows the days, the new due date and the interest it costs. The amount fills in with that interest.
   - Moves are counted from the CURRENT due date, not from today. The date moves only when the interest for that time is paid.
   - **Another date…** lets you pick a date; the dialog shows the days and the interest for it. Or type the amount the customer is paying instead: the date moves to the latest day that amount pays, and when you leave the box the amount is rounded down to what those days cost (cents that do not buy a whole day are not taken).
   - "Do not move it" keeps the due date, for a payment that only pays interest owed or pays down the loan.
3. Type the **Amount collected** if it is different. More than the move's interest goes first to interest owed today, then toward the loan; the dialog explains this under the split. If you pay down the loan, the move may cost less, and the dialog says so.
4. Pick the **Payment method**: **Cash**, **Card**, **Check** or **Other**.
5. Check the preview: the new due date after this payment, or a message that the payment pays everything and closes the ticket. If the ticket is still past due after the payment, a red message says so; pick a later date to bring it current.
6. Add **Notes** if needed and press **Record payment**.
7. A receipt dialog opens. Choose **Letter** or **Thermal** to print the customer's receipt.

If the amount is not enough for the move you picked, the dialog shows how much interest the move takes. Collect that much or pick a nearer date.

## Principal first (owner or manager)
Someone with the permission 'Take a payment as "Principal first"' (managers by default, and the owner) sees a box **Principal first (owner / manager)**. Ticked, the money goes on the loan before the interest. The interest owed stays owed on the ticket and the due date does not move. It cannot pay off all the principal while interest is still owed: take the full payoff instead.

## Card reader or card machine
When you pick **Card** and the store has a card reader paired, choose **Card reader** or **Card machine**.
- **Card reader**: the button becomes "Send {total} to the reader". The customer taps, inserts or swipes on the reader. NOTHING is recorded on the ticket until the card is approved; then the payment is booked and the receipt dialog opens. If the card is declined, try again or go back. You can cancel a charge that is still waiting with **Cancel card charge**.
- **Card machine**: run the card on your own card machine first, then press **Record payment**. The program does not charge the card.
- If the reader charged the card but the payment could not be recorded (for example, the ticket changed meanwhile), a message says the card WAS charged. Record the payment by hand or refund it in Stripe.

## Pay several tickets of one customer together
1. On the Pawns list, tick the box on each ticket you want to pay. Only tickets of the same customer can be ticked together.
2. Press the "Pay together ({n})" button (two tickets or more). The **Pay several tickets** dialog opens.
3. For each ticket choose how far to move its due date, **Another date…**, pay it off, or not move it, and the amount for it. Each ticket shows its own split and new due date.
4. Pick the **Payment method** (the card reader works here too, as one charge for the whole visit). The **Total to collect** shows at the bottom.
5. Press the "Take {amount}" button. Each ticket gets its own payment, but nothing is saved unless every ticket can be paid as entered.
6. One receipt prints for the whole visit.

## Free time (managers)
Free time moves the due date without charging the interest for that time. No money is taken.
1. On the ticket page press **Free time**. For several tickets of one customer, tick them on the list and press the "Free time ({n})" button.
2. In **Give free time**, enter **How many** and pick months or days.
3. The dialog shows the **New due date** and the **Interest not charged**. Add a **Reason (optional)**.
4. Press **Give free time**. Your name is recorded on the ticket.
Who: permission "Give free time (and void it)" (managers by default, and the owner). The time is counted from the current due date.

## Void a payment
A payment taken by mistake is voided, never edited or deleted.
1. On the ticket page, find the payment in the **Event log**. The last payment that can be voided has a **Void payment** button.
2. Read what will happen: the due date goes back if the payment moved it, and a ticket the payment paid off opens again.
3. Type the **Reason** (at least 10 characters, unless the store made the reason optional) and press **Void payment**.
4. The payment stays in the log, crossed out and marked **Voided**, and a "Payment voided" line with your reason is added. Your name is recorded with it.

Voiding hands no money back by itself, and it does not refund a card. For a cash payment, the drawer's expected cash goes down by that amount on the day of the void: if the customer had handed you the cash, give it back from the drawer; if no cash was ever taken (a payment recorded by mistake), there is nothing more to do. Do not also subtract it from your count.

What cannot be voided:
- Any payment except the LAST one. To undo an older payment, void the newer ones first.
- A payment brought over from the old system.
- A payment the customer made online: refund the card in Stripe instead.
- A payment with free time given after it: void the free time first.
- Payments on a forfeited or voided ticket.

Free time is voided the same way with **Void free time**: the interest it forgave is owed again and the due date goes back. Only the last thing done on the ticket can be voided.

Who: voiding a payment needs "Void a pawn payment"; voiding free time needs "Give free time (and void it)". Both are managers by default, and the owner.

## Receipts
- The receipt dialog opens after every payment: **Payment / Extend**, Pay together and the **Redeem** button. The receipt shows the interest, the principal, any unused interest given back, the principal balance and the new due date.
- To reprint, press **Print receipt** on the payment in the **Event log**.
- **Print for customer** on the **Payments by period** box prints the whole payment history of the ticket.

## Rules to know
- Taking payments needs "Write pawn tickets, take payments, redeem, print" (managers and pawn clerks by default, and the owner).
- A ticket on police hold still takes interest payments, but it cannot be paid off until the hold is released.
- A ticket with a firearm cannot be paid off until the firearm check (Form 4473 and NICS) is recorded on it.
- A closed ticket takes no payments.

## Common questions
**Can I take a partial payment that does not move the due date?** Yes. Choose not to move it and type the amount. It pays interest owed first, then the loan.

**Why did the move cost less than the list said?** Part of the payment went toward the loan, so the interest for the time ahead is figured on a smaller balance.

**The customer hands me an amount and wants to know how far it takes the ticket. How?** Choose **Another date…** and type the amount: the date shows the latest day it pays. (In Pay several tickets, leave "Toward principal" empty.)

**The customer wants to extend from today, not from the due date. Can I?** Moves always count from the current due date. Use **Another date…** to pick the date they want.

**Can I charge a fee?** There is no fee field; only interest and principal are taken.

**I voided a cash payment. Is the cash back in the drawer count?** The drawer's expected cash already goes down by the voided payment on the day of the void. Give the customer the cash back from the drawer (if they had paid it); do not subtract it from the count yourself.
