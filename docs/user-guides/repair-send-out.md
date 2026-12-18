<!-- summary: Sending a repair to an outside workshop and getting it back: workshops, the send-out slip, weights out and back, the workshop's price and bill, late send-outs, and a store with no bench of its own. -->
<!-- keywords: sol workshop, partner store, sol store, approve workshop quote, tienda socia, taller sol, send out, outside workshop, workshop, send to jeweler, trade shop, repair shop, sent out, at workshop, back from workshop, send-out slip, SO-, workshop bill, RB-, weight out, weight back, lost, damaged, send again, no bench, taller, taller externo, enviar a taller, enviar fuera, mandar a arreglar, hoja de envío, factura del taller, peso al salir, peso al regresar, perdida, dañada -->
<!-- pages: /repair, /repair/workshops -->
<!-- module: repair -->
<!-- permission: repair.send_out -->
# Sending a repair to an outside workshop

## What it is
Not every store fixes repairs itself. When a piece goes to another shop to be fixed, the customer's repair ticket stays in your store; Sol records a send-out: which items went, to which workshop, their weight going out and coming back, the workshop's price, and how it ended. The workshop never sees the customer's name — the slip carries only the ticket and envelope numbers.

While a piece is at a workshop the ticket cannot be finished, sent to QA, picked up, abandoned or voided, and nobody can start a timer on it. Quoting and the customer's approval still work as usual: the workshop's price often comes in while it has the piece.

## Your workshops
Open **Workshops** in the Repair menu (`/repair/workshops`).
1. Press **Add a workshop**: name, contact, phone, email, the usual days to fix (it fills the expected-back date) and how many days you have to pay them (blank = when it comes back).
2. A vendor you already have can be made a workshop: pick it and press **Make it a workshop**.
3. **Stop using** takes a workshop off the list. Its past send-outs stay.

Everything at workshops now — envelope, ticket, workshop, sent and due back, late ones in red — is on the Repair list's "At workshops" tab (`/repair`), next to **Tickets**. Workshops shows the same list.

## Send a piece out
1. Open the repair ticket. In the **Workshop** card press **Send to a workshop**.
2. Pick the workshop and tick the items going. Each item's weight starts from the technician's weigh-in (or the intake weight) — weigh it again and correct it.
3. Write what the workshop should do, the expected-back date (blank = the workshop's usual days), the declared value and the workshop's quote if you have it. Take photos before it leaves.
4. Press **Send out**, then **Print slip** and put the slip with the piece. The slip prints in English and Spanish.

When the workshop calls with a price or a new date, press **Quote / date** on the send-out.

## When it comes back
1. Press **Back from the workshop** on the send-out.
2. Pick how it came back: **Done — accept it**, **Not right — send it again**, or **Damaged** (a note is required).
3. Weigh every item. A difference from the weight out is shown; it is never refused.
4. For an accepted job type the workshop's price. Press **Receive back**.

An accepted job with a price writes the workshop's bill (RB-…) under Receiving, due on the workshop's terms; pay it there like any vendor bill. The price also shows on the ticket's profit / loss as **Outside workshop**.

When it came back not right, press **Send again** on that send-out: a new send-out starts with the same items.

## Several tickets in one bag
When the workshop's driver picks up a bag with pieces of several tickets:
1. On the Repair list open the "At workshops" tab and press **Send several** (Workshops has the same button). A popup opens.
2. Pick the workshop (and the expected-back date). Find tickets by ticket, envelope or customer and tick the pieces going — weigh each one as it goes in the bag.
3. Press the send button. Each ticket becomes its own send-out (SO-…), all in one bag (BG-…).
4. On the bag's page press **Print list** and put the list in the bag: every piece, its send-out, ticket and envelope, the weights and the total weight.

When the bag comes back, open it from **Bags** on **Workshops**. Scan or type a send-out, ticket or envelope number in **Find a ticket** to jump to it, then press **Back from the workshop** on each one, as on the ticket.

## When the workshop is another Sol store
Sol can connect your store to another Sol store that does repairs (Sol sets it up — ask Sol). That store shows in the workshop list marked "Sol store".
1. Send it out as above. You do not type a quote: the workshop quotes in its own Sol, and the job appears there as a ticket of theirs — they never see your customer.
2. The send-out shows how far the workshop is (on its way, quoted, being worked on, done, shipped back).
3. When the workshop sends its quote, the send-out says it is waiting for your OK. Get your customer's yes first, then press **Approve workshop quote**. The workshop cannot start before you approve.
4. When the workshop ships it back, press **Back from the workshop** and weigh it in as usual. The price is the one the workshop charged — you do not type it. Accepting it writes your bill to them (RB-…) and their charge to you, for the same amount. You pay them outside Sol and record it under Receiving like any vendor bill.

Cancelling a send-out to a Sol store also cancels their ticket — only while they have not weighed the piece in.

## Closing one that never came back
Press **Close** on the send-out and write a note:
- **Cancelled** — it was entered by mistake and the piece never left the store.
- **Lost** — the piece never came back. Only a manager can choose this.

## A store with no bench
On **Workshops**, a manager answers "Does this store fix repairs itself?". When the store sends every repair out, the menu stops showing the technician pages (My jobs, bench stock). It changes only the menu.

## Common questions
**Who can send repairs out?** People with "Send repairs to an outside workshop" — managers and clerks by default (Settings → Roles).
**Does the workshop see my customer?** No. The slip shows the ticket number, envelope number, items, weights and the work — never the customer's name or phone.
**Where do I pay the workshop?** Under Receiving: the bill is tagged **Workshop** and links back to the repair ticket.
**Why can't I mark the ticket ready?** A piece of it is still at a workshop. Receive it back first.
**What does the customer see?** "At our workshop" — never the workshop's name.
**Why can't I receive a Sol store's job back?** The workshop has not shipped it back yet. They press Ship back on their side when it is done.
**Can I change a Sol workshop's price?** No. It comes from their ticket; if it is wrong, call them so they change their quote before you approve it.
