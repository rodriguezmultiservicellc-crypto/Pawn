<!-- summary: Working a repair ticket from the counter: the Repair list, quote and approval, technician, statuses, parts, deposit, ready notice, pickup, void, abandoned, notes and profit. -->
<!-- keywords: repair ticket, repair list, quote, approve quote, assign technician, needs parts, QA, ready for pickup, pickup, deposit, void repair, abandoned repair, parts, profit, reminder, stop messages, reparación, boleta, cotización, aprobar, técnico, piezas, listo para recoger, recogida, depósito, anular, abandonado, ganancia, recordatorio, notas -->
<!-- pages: /repair, /repair/board -->
<!-- module: repair -->
<!-- permission: repair.tickets -->
# Working a repair ticket

## What it is
After a repair ticket is opened, it moves through steps until the customer picks the piece up: quote, customer approval, the technician's work, a quality check, ready, picked up. The ticket page shows where it stands, the ONE next step, the money, the parts, the photos, the messages sent and the staff notes.

## How to get there
- Side menu: **Repair** → **Repairs** (`/repair`). Click a row to open the ticket.
- Managers: **Open work-order board** on the Repair list (`/repair/board`).

## Find a ticket
- Type in the search box: ticket number, envelope number, customer name or phone, or the ticket's title, then press Search.
- The chips filter the list: **In progress** (every open ticket, the default), **Overdue**, **Due soon**, **Ready**, **Picked up**, **Abandoned**, **Voided**, **All**. You can also filter by service and by promised date (**Past promised**, **Due in 7 days**).
- The list shows the envelope number in large type, the technician (**Tech**), the **Balance** and the status.
- A person whose role is repair technician sees only the tickets assigned to them on this list.
- The **Work-order board** (managers) shows open tickets in columns by stage. Drag a card to another column to move it; a move that is not allowed is refused. A card cannot be dragged to **In progress** until the technician has weighed in every item, the same as Claim and Start, and starting a job this way stops that technician's timer on any other job. Filter by technician with the picker at the top.

## The statuses
**Intake** → **Quoted** → **Awaiting approval** → **Assigned** → **In progress** → (**Needs parts**) → **In QA** → **Ready** → **Picked up**. A ticket can also end **Abandoned** or **Voided**. The bar under the ticket number shows the step, and the "Next step" band shows a sentence and the gold button for what to do now.

## Quote and approval
1. Ticket in **Intake**: press **Set quote**, type the **Quote amount** (and notes if you want) and save. The ticket becomes **Quoted**. (If every item was priced when the ticket was opened, it is already quoted.)
2. Press **Request approval**. The ticket becomes **Awaiting approval** and the program sends the customer the quote (the **Repair quote** message: the amount, and to call or visit to approve it). A line under the buttons tells you what happened: the quote was texted or emailed, or it was NOT sent and why. When it was not sent, call the customer.
   - A text goes only to a customer who said yes to texts; otherwise it goes by email when there is one on file.
   - Nothing is sent while automatic messages are stopped on the ticket, or when the **Repair quote** message is turned off in Settings > Communications.
   - The customer cannot approve from the message. They call or come in, and you press **Approve quote**.
3. When the customer says yes, press **Approve quote**. The ticket goes to **Assigned** if a technician is on it, otherwise straight to **In progress**.
4. **Edit quote** changes the quote any time before the work is ready.

If the customer approved at the counter when the ticket was opened, these steps were already done.

## Technician
- The **Technicians** card shows who it is assigned to and each technician's time on the job. A manager presses **Change** to pick another technician (or none). You can pick the technician while the ticket is still awaiting approval: the ticket stays **Awaiting approval**, and when you press **Approve quote** it goes to that technician as **Assigned**.
- The technician starts the job with **Claim & start** on the ticket (on My jobs the same step is the **Start** button). Before that, every item must be weighed in at the bench: if it was not, the weigh-in window opens first. Claiming starts their timer.
- **Start work** puts a ticket that is waiting for parts back into **In progress**. It is not offered while the ticket is awaiting approval: only **Approve quote** moves that ticket on, so the customer's yes is always on record.

## While the work is going on
- **Needs parts**: the job is waiting on parts; the timer stops. When they arrive press **Parts received** and work resumes.
- **Send to QA**: the technician is done; the ticket goes to **In QA** and the timer stops. (On My jobs the technician does this with **Finish**, which also asks for the ending weights.)
- In QA: **Approve & mark ready** (the ticket becomes **Ready**) or **Send back for more work** (back to **In progress**, the technician's timer starts again).
- **Mark ready** skips QA and marks the ticket ready directly.

## Parts and materials
1. In **Parts & materials** press **Add part**.
2. Pick a piece **From inventory** (narrow the list with **Category**), or leave it on ad-hoc for something not in stock. Fill **Description**, **Quantity** and **Unit cost**; the total is figured for you.
3. Save with **Add part**.

A piece taken from inventory LEAVES stock at once. If someone else already sold or used it, the program refuses and asks you to pick another. **Remove** on a part takes it off the ticket and, for an inventory piece, puts it back in stock. If parts cost more than the quote, the card points it out. Bench materials the technician weighed on the job are listed under the parts.

A CLOSED ticket (picked up, abandoned or voided) is locked. Only someone with the permission "Change parts on a closed ticket" (owners and managers) can still add or remove a part, and they must write a **Reason**. This changes only the job's cost: what the customer paid does not change.

## Deposit
Press **Collect deposit** (on the money card or in the Next step band). It is offered once the ticket is **Awaiting approval**, **Assigned** or **In progress**. (A deposit paid at drop-off is typed on New repair ticket and is already on the ticket.) Type the **Deposit amount** and the **Payment method** (**Cash**, **Card**, **Check**, **Other**). The amount you type is the TOTAL deposit the ticket should show: if $50 was already taken and you type 80, only the $30 difference is recorded as money taken now.

## Customer link and messages
- **Customer tracking link**: a page the customer opens without logging in to see progress, promised date and balance. Use **Copy link** or **Send by SMS**; **New link** or **Revoke** stops the old link. The stage the customer sees moves on its own with the status, or by hand with **Next stage**.
- **Send reminder** (top of the ticket) sends a message by hand, such as the ready notice or a pickup reminder.
- When a ticket becomes ready, the shop sends the "ready for pickup" message right away if the shop turned on "Text the customer when ready" in Settings > Repair stages; otherwise the daily job sends it. Then at most 3 pickup reminders go out on their own; after that, only messages sent by hand.
- **Messages** on the ticket lists every message sent about it. A text goes only to a customer who **Agreed to texts**; use **Record answer** to save their answer (permission "Record text-message consent"). Otherwise the message goes by email if there is one.
- To stop automatic reminders for THIS ticket only, press **Stop automatic messages**, then **Stop them**. **Turn back on** restarts them. Messages sent by hand still go.

## Pickup
1. Ticket in **Ready**: press **Record pickup**.
2. **Picked up by** (required), **ID check (optional)**.
3. **Amount collected today** starts at the balance due. Pick the **Payment method**, or **Split payment** to take it in several ways. A check asks for its number.
4. **Pickup signature**: upload a photo or scan of the customer signing (optional).
5. Press **Record pickup**. The ticket becomes **Picked up** and is locked.

## Void a ticket
**Void ticket** (bottom of the right column) is for mistakes or fraud, never a normal pickup. It is offered until the ticket is picked up. Write the **Reason** (at least 10 characters; the shop may make the reason optional for people allowed to void without one). The ticket becomes **Voided** and locks, any timer stops, and parts taken from inventory go back to stock. The void itself records no money handed back.

## Abandoned repairs
When a customer never comes back, open **More** → **Mark abandoned** (the **More** button shows only while the ticket is **Assigned**, **In progress**, **Needs parts**, **In QA** or **Ready**), write a **Reason** (at least 10 characters) and confirm. The program refuses until the waiting time has passed: the longer of the store's own setting and its state's rule, counted from the promised date (or, without one, the day it was ready or opened). The ticket is locked and the piece becomes one inventory item (cost zero, location safe). This cannot be undone.

## Staff notes
Under the parts there is a **Notes** box for the staff. Write the note and press **Add note**. Notes are never edited; **Remove** hides one (it stays in the audit log). You can always remove your own; removing anyone's needs "Remove notes (anyone’s)". Customers never see notes. Writing notes needs "Write notes on layaways, pawn tickets, sales, repair tickets and customers".

## Profit / loss
The money card shows **Profit / loss** only to people with the permission to see a repair ticket's profit / loss (owners and managers by default; an owner can give it to a role or a person in Settings > Roles). It is: money in (after pickup) or the quote (before), less **Parts cost**, **Bench materials**, and labor (all timer hours at the shop's labor rate). If no labor rate is set (Settings > Repair stages, **Labor rate**), labor is left out. Before pickup it shows **Expected profit**.

## Rules to know
- Working tickets needs "Write and work repair tickets". Assigning technicians and the board need "Repair board, assign work, bench stock". Claim, QA and Finish need "My jobs: timers, weigh in, finish".
- The promised date and "Overdue" use the store's own calendar.
- Photos can be moved from one item to another only while the ticket is being written (new ticket or draft), not after it is opened.
- A locked ticket's details cannot change; void it and open a new one to correct it.

## Common questions
**Does Request approval text the customer?** Yes, when they agreed to texts (otherwise it emails them, when an email is on file). The line under the buttons says whether the quote went out. If it says it was NOT sent, call the customer. Either way, press **Approve quote** when they say yes.

**Why don't I see Profit / loss on the ticket?** Your role does not have that permission. An owner can turn it on in Settings > Roles.

**Why can't the technician start?** Every item must be weighed in first (**Confirm received**).

**Can I change the deposit?** Yes, with **Collect deposit** while the ticket is still open: type the new total.

**Why can't I mark it abandoned?** The waiting time has not passed yet; the message gives the first allowed date.

**I added the wrong inventory part. What happens to stock?** Press **Remove** on the part; the piece goes back in stock.
