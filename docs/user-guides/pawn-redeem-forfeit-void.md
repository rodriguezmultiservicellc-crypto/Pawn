<!-- summary: Closing a pawn ticket: redeeming (payoff), the firearm check before a firearm goes back, forfeiting items to inventory after the grace period, voiding a ticket, and the Collections list. -->
<!-- keywords: redeem, payoff, pick up, forfeit, forfeiture, pull, overdue, grace period, void ticket, cancel ticket, firearm, 4473, NICS, collections, overdue list, desempeñar, rescatar, sacar la prenda, pagar todo, decomiso, perder la prenda, vencido, anular boleta, cancelar boleta, arma, cobranza, cobros -->
<!-- pages: /collections -->
<!-- module: pawn -->
<!-- permission: pawn.tickets, pawn.collections -->
# Redeem, forfeit or void a pawn ticket

## What it is
A pawn ticket closes in one of three ways:
- **Redeemed**: the customer pays everything owed and takes the items back.
- **Forfeited**: the customer did not come back in time, and the items become the store's stock.
- **Voided**: the ticket was a mistake (or fraud) and is cancelled.
A closed ticket takes no more payments. The Collections page lists everyone who owes the store money, so you can follow up on overdue tickets before they reach forfeiture.

## How to get there
- Open the ticket from **Pawns** (`/pawn`). The **Redeem**, **Forfeit** and **Void** buttons are on the ticket page.
- In the list's "…" menu, **Redeem** and **Mark forfeited** open the ticket page.
- Collections: side menu **Collections** (`/collections`).

## Redeem a ticket (payoff)
1. Open the ticket. The **Payoff balance** box shows the **Total payoff today**. Any interest the customer paid ahead and did not use is already taken off.
2. If the ticket has a firearm, record the firearm check first (see below).
3. Press **Redeem**. The **Redeem loan** dialog shows **Payoff today**.
4. Pick the **Payment method**:
   - **Card reader** (shown when the store has a card reader, and picked first): press **Continue on the card reader**. The payment window opens with the full payoff on the card reader; send it to the reader. Once the card is approved the ticket is Redeemed.
   - Any other method: press **Mark redeemed**. **Card machine (already charged)** only records the payment: run the card on your card machine first.
5. The full payoff is recorded as a payment and the ticket becomes Redeemed; the items are released. A receipt dialog opens: choose **Letter** or **Thermal** to print the customer's receipt. To print it again later, press **Print receipt** on the payoff payment in the **Event log**.

The register that takes pawn money must be open to redeem, the same as for any pawn payment. If it is closed, the dialog says which register to open.

You can also take the payoff on the card reader from **Payment / Extend**: enter the full payoff and the dialog says the payment pays everything owed and closes the ticket. See the pawn payments guide.

The items never go into inventory when a ticket is redeemed: they belong to the customer.

## The firearm check before redeeming
Only in stores that take firearms. When a ticket has a firearm, the ticket page shows a **Firearms on the gun log** box.
1. The person on the ticket fills out ATF Form 4473 and the background check (NICS) must say proceed. Only the person on the ticket can take the firearm out.
2. In the box, enter the Form 4473 number and the NICS number and press **Record 4473 and NICS** (permission "Gun log: record a firearm check", managers and pawn clerks by default).
3. The box then says both numbers are recorded and the ticket can be redeemed. Redeem it as above; the gun log records the release.
Until the check is recorded, the program refuses to redeem the ticket or take a payment that pays it off. If the background check is denied, the firearm cannot be released.

## Forfeit a ticket
1. Open the ticket. Its header shows the **Last day to redeem** and the date from which forfeiture is allowed. That date is the due date plus the grace period of the store's state; it is not set by the clerk.
2. The **Forfeit** button stays greyed out until that date.
3. Press **Forfeit**. The **Forfeit loan** dialog warns that every item moves to inventory and that this cannot be undone.
4. Add **Notes (optional)** and press **Forfeit**.
5. Each item becomes an inventory piece, available for sale, marked as a pawn forfeit and linked to the ticket. It keeps its description, metal, purity, weight, stones, brand, model, serial number and all its photos. Its cost is the item's estimated value from the ticket. A firearm keeps its line on the gun log.
Who: "Forfeit a pawn ticket" (managers and pawn clerks by default, and the owner).

## Void a ticket
Void is for a ticket written by mistake or a fraud, NEVER for a normal pickup.
1. Open the ticket and press **Void**.
2. Read the warning in **Void loan**.
3. Type the **Reason** (at least 10 characters, unless the store made the reason optional) and press **Void loan**.
4. The ticket becomes Voided and the void, with your reason, is added to the **Event log**; your name is recorded with it. Nothing is erased.
What happens on its own for a ticket written in this app:
- A void record is added to the police report automatically.
- The drawer counts it as the customer handing the loan money back in cash that day.
Who: "Void a pawn ticket" (managers and pawn clerks by default, and the owner). Only an open ticket can be voided.

To fix a printed ticket (wrong item, wrong amount, wrong customer), void it and write a new one: a printed ticket's core fields are locked.

## What stops a ticket from closing
- A police hold: **Redeem** and **Forfeit** are greyed out until the hold is released. Interest payments are still taken.
- A firearm without its recorded check: no redemption.
- Forfeit before the allowed date: refused.
- An already closed ticket: refused.

## Collections
Collections lists everyone who owes the store money as of today: open pawn tickets (balance = payoff today), layaways and repair balances.
1. The top shows **Total owed**, **Overdue**, **Avg. days to collect**, **Promised payments kept** and **Top 5 by balance**.
2. The four boxes below group the rows by how late they are, from **On time** to the most urgent. Press a box to see only those rows; press it again to see all.
3. Under **Source**, pick **Pawn loan** to see only pawn tickets (or **Layaway**, **Repair balance**).
4. Each row shows the customer, the ticket, the due date, how many days late and the balance. **Call** dials the customer's phone, **Text** opens the reminder dialog, and **Record payment** opens the ticket to take the payment.
5. The day ranges of the groups are set in Settings by the owner.
Who: "Collections list" (managers and pawn clerks by default, and the owner). The page only lists; every payment is taken on the ticket itself.

## Rules to know
- Redeem, forfeit and void cannot be undone from the ticket. A redemption that was a mistake is reopened by voiding the payment that paid it off (a manager, from the **Event log**; see the pawn payments guide).
- The grace period, the term and the charge all come from the store's state and settings.
- A closed ticket keeps all its history; nothing is deleted.

## Common questions
**The customer is one day past the due date. Can they still redeem?** Yes. A ticket can be redeemed until it is forfeited. The payoff includes the interest owed to today.

**Why is the Forfeit button greyed out?** The forfeiture date has not come yet, the ticket is on police hold, or it is already closed.

**Can I undo a forfeit?** No. The items are already in inventory.

**Should I void a ticket the customer paid off?** No. Use **Redeem**. Void is only for mistakes or fraud.

**Can someone else pick up a pawned firearm with the ticket?** No. Only the person on the ticket, after Form 4473 and a background check that says proceed.
