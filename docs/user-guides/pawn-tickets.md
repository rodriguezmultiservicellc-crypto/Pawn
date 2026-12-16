<!-- summary: Finding a pawn ticket on the Pawns list and reading the ticket page: payoff, due date, items, payment history, printing, same-day principal change, customer link, messages, notes, police hold. -->
<!-- keywords: pawns list, pawn ticket, find ticket, search ticket, payoff, due date, reprint, customer link, messages, notes, police hold, imported ticket, old system, xPawn, change principal, change the loan amount, more money, less money, wrong amount, empeños, cambiar el capital, cambiar el monto, más dinero, monto equivocado, boleta, buscar boleta, saldo, fecha de vencimiento, reimprimir, mensajes, notas, retención policial, boleta vieja -->
<!-- pages: /pawn -->
<!-- module: pawn -->
<!-- permission: pawn.tickets -->
# Pawn tickets: the list and the ticket page

## What it is
The Pawns list shows every pawn ticket of the store, with what is owed today and when it is due. Opening a ticket shows everything about it: the payoff, the items and their photos, every payment, the printed ticket, the customer's own link, the messages sent, staff notes and police holds. Taking payments, redeeming, forfeiting and voiding are explained in their own guides.

## How to get there
Side menu: **Pawns** → **Pawns** (`/pawn`). Click any row to open that ticket.

## Find a ticket
1. The list opens on **Active** tickets. The cards at the top show **On loan now**, **Due soon (7 days)**, **Overdue** and **Redeemed (30 days)** for the whole store.
2. Use the tabs to change what is listed: **Active**, **Overdue**, **Due soon**, **On police hold**, **Redeemed**, **Forfeited**, **Voided** or **All**.
3. To search, type a ticket number, the customer's name or phone in the search box and press **Search**. The search looks in the tab you are on: if a closed ticket does not show, press **All**.
4. The drop-down next to the search narrows by due date: **All due dates**, **Past due**, **Due in 7 days**, **Due in 14 days**. Press **Clear** to remove every filter.
5. Click a column title (**Ticket**, **Customer**, **Collateral**, **Principal**, **Payoff due**, **Due**) to sort by it.
6. Each open row has **Take payment** and a "…" menu with **View ticket**, **Extend / renew**, **Redeem**, **Print ticket** and **Mark forfeited**. A closed row has **View**. A row on police hold shows a **Police hold** tag.

## What the ticket page shows
- The header: the ticket number, the customer (click the name to open the customer), the issue date and the due date. The due date box turns yellow when the ticket is due within a week and red when it is overdue, with the days to due or days overdue. Open tickets also show the **Last day to redeem** and the date from which the ticket may be forfeited. Badges show the status and whether the ticket is **Printed** or **Unprinted**.
- The action buttons: **Payment / Extend**, **Free time** (only for people allowed to give it), **Redeem**, **Forfeit**, **Void**, **Spanish copy** and **Print ticket** (or **Reprint**).
- **Payoff balance**: the **Principal**, the **Principal outstanding**, the **Interest accrued**, any **Interest not charged (free time)**, the **Interest outstanding**, any **Interest paid ahead, not used**, and the **Total payoff today**. A closed ticket shows the **Balance when closed** instead.
- **Collateral (locked at intake)**: every item with its photos (click a photo to see it bigger), description, metal, purity, weight, estimated value and details such as stones, brand, model and serial number. These cannot be changed after the ticket is issued.
- **Payments by period**: a timeline of the time the ticket has run. Each box is a stretch of time and the payment that paid for it; free time is marked; the red box is the time nobody has paid for yet. It also shows the total paid on the ticket. Press **Print for customer** to print it.
- **Event log**: every event on the ticket, newest first (issued, payments, extensions, free time, redemption, forfeiture, void), with the amount, how it was split between interest and principal, and the new due date. A voided payment is crossed out and marked **Voided**. Each standing payment has **Print receipt**.

## Print or reprint the ticket
1. On the ticket page press **Print ticket**. The ticket opens as a PDF to print and the ticket becomes **Printed**: from then on its customer, items, principal, rate and due date are locked.
2. Press **Reprint** to print it again; reprinting changes nothing.
3. The legal ticket is in English. A Spanish-speaking customer's ticket also includes a Spanish courtesy translation stamped "NOT LEGALLY VALID". **Spanish copy** prints only that translation; it never locks the ticket.
4. **Envelope label** prints the label for the bag the items go in. **Collateral labels** prints tags for the items.

## Change the principal the same day
The customer took $100 and, before leaving (or later that day), wants $200 against the same items. You do not have to void the ticket:

1. On the ticket page press **Change principal**. It shows only for people allowed to change a pawn's principal (managers by default, and the owner), and only while it is allowed: the ticket was written here (not brought from the old system), it is active, nothing was done on it yet (no payment, no free time), less than 24 hours have passed, and LeadsOnline does not have it yet. Tickets go to LeadsOnline overnight, so in practice it is the same day.
2. Type the **New principal** and **Why**. Sol shows how much to give the customer or take back. The drawer that takes pawn money must be open: the difference goes out of it (more) or back in (less).
3. Press **Save new principal**. The ticket keeps its number; the interest follows the new principal, and LeadsOnline gets the new amount.
4. A yellow line says to print the ticket again. Press **Print ticket** (or **Reprint**) and have the customer sign the new one.

Every change is listed on the ticket page with the old and new amounts, who made it, when and why. A change is refused when the new amount is below the shop's minimum loan, or when the ticket's rate is over the state's limit for the new amount: then void the ticket and write a new one.

## The customer's own page (Customer link)
The **Customer link** box on the ticket page gives the customer a page for this ticket, with no login: the due date, the amount to pick up today, the items and the payments.
- **Send by text** texts the link to the customer. The customer must have agreed to texts first.
- **Copy link** copies it to paste somewhere else. **Open** shows the page.
- **New link** makes a new link; the old one stops working. **Revoke** turns the page off.

## Messages
The **Messages** box shows whether the customer **Agreed to texts**, every message sent about this ticket, and whether automatic messages are on.
1. To record the customer's answer about texts, press **Record answer** (permission "Record text-message consent"). No text goes to a customer until they agree; email still goes if one is on file.
2. To stop the automatic reminders and notices for this ticket only, press **Stop automatic messages**, give a reason if you like, and confirm with **Stop them**. Press **Turn back on** to start them again. You can still send a message by hand.
3. **Send reminder** at the top of the page sends a reminder by hand (due-soon, due-today, overdue or your own text).

## Staff notes
The **Notes** box is for staff only; the customer never sees it. Type in the box and press **Add note**. Notes are never edited. You can **Remove** your own; removing someone else's needs the permission "Remove notes (anyone’s)" (managers by default). Writing notes needs "Write notes on layaways, pawn tickets, sales, repair tickets and customers".

## Police hold
When the police ask the store to hold a ticket:
1. On the ticket page, in the **Police hold** box, press **Place police hold**.
2. Fill in **Agency / jurisdiction** and **Badge #** (both required), and if you have them **Officer name**, **Case #** and **Notes**. Under **Item** pick one item or **Whole ticket**.
3. Press **Place hold**.
While a hold is on, the ticket cannot be redeemed or forfeited; interest payments are still taken. To lift it, press **Release hold** and answer **Why is the hold released?**. Placing a hold needs "Place a police hold" (managers and pawn clerks by default); releasing it needs "Release a police hold" (managers by default).

## Tickets brought over from the old system
Tickets imported from the store's previous pawn software keep the number printed on the customer's paper ticket (a plain number). Tickets written here are numbered with PT- and six digits, so the two never collide. Imported tickets are paid, redeemed and forfeited like any other, but a payment that came from the old system cannot be voided here. While the store is still switching over, automatic messages about imported tickets may be held; the Messages box says so, and you can still send one by hand.

## Rules to know
- Who: anyone with "Write pawn tickets, take payments, redeem, print" (managers and pawn clerks by default, and the owner).
- A printed ticket is locked. Mistakes are fixed by voiding it and writing a new one. The one exception is the principal, the same day (see "Change the principal the same day").
- Nothing on a ticket is ever erased: voids and reversals stay in the Event log.

## Common questions
**I searched a name and the customer's old ticket is not there. Why?** The search looks only in the tab you are on, which starts on Active. Press **All**.

**Can the customer see the ticket online?** Yes, through the Customer link. It shows the ticket and the amount to pick up today, not the customer's personal details.

**Why can't I press Redeem?** The ticket is closed, or it is on a police hold.

**Does printing from the list lock the ticket?** No. **Print ticket** in the list's "…" menu only opens the PDF; the ticket stays **Unprinted**. **Print ticket** on the ticket page (or in the **Ticket saved** popup right after issuing) prints it and locks it.
