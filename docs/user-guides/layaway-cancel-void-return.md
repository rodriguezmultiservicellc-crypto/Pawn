<!-- summary: When a layaway goes wrong: void a payment, cancel a layaway (cash refund, store credit, or move to another layaway), the cancellation fee, and returning items. -->
<!-- keywords: void layaway payment, cancel layaway, layaway refund, cancellation fee, move layaway payments, store credit, return layaway item, reopen layaway, defaulted layaway, anular pago de apartado, cancelar apartado, reembolso, cargo por cancelación, mover pagos, crédito de tienda, devolver artículo del apartado, devolución -->
<!-- module: retail -->
<!-- permission: pos.sell, pos.layaway_cancel, pos.layaway_void_payment -->
# When a layaway goes wrong: void, cancel, return

## What it is
Three fixes for a layaway, all from the layaway's own page: void a payment that was taken by mistake, cancel the whole layaway (the money goes back in cash, onto store credit, or onto another layaway of the same customer), or return some or all of its items. Nothing is erased: every fix is added to the layaway's history.

## How to get there
Side menu: **POS** → **Layaway list** (`/pos/layaways`), then open the layaway. The guide "Layaways" explains the page itself.

## Void a payment
Use this when a payment was recorded by mistake (wrong amount, wrong layaway, wrong method).
1. On the layaway page, find the payment in the payments list.
2. Press **Void** on its row. The **Void this payment** popup opens.
3. Type the **Reason**. It must be at least 3 characters, unless your store lets you void without a reason — then the field says "(optional)".
4. If the payment was paid together with other layaways in one visit, a box offers to void those payments too. It is ticked; untick it to void only this one.
5. Press **Void payment**.

What happens:
- The payment stays in the history marked **Voided**, with a reversal row under it. The balance goes back up.
- A cash payment counts as cash OUT of the drawer today.
- A card is NOT refunded here. A card machine payment is refunded on the machine it was run on.
- If the payment had paid the layaway off, the popup warns you: voiding it opens the layaway again with that amount owed, and its pieces go back on hold.

The **Void** button does not show for:
- a payment brought over from Lightspeed — void it in Lightspeed and import again;
- a payment made online (the customer paid from a link) — refund it in Stripe;
- money moved from another layaway when that layaway was cancelled;
- a payment already voided, or any payment on a cancelled layaway.

A paid-off layaway cannot be reopened by a void when the completed sale already did something a void cannot take back: a consigned piece already owed to its consignor, a firearm, or loyalty points already earned. The screen tells you to make a return instead.

## Cancel a layaway
1. On an open layaway, press **Cancel layaway** at the top.
2. Type the **Reason for cancellation** (at least 10 characters, unless your store makes it optional).
3. **Restock items to inventory** is ticked: the pieces go back to available stock. Untick it only if the pieces should not go back on sale.
4. Under **What happens to the money paid**, choose one (only the choices that apply show):
   - **Refund it** — what was paid, less the fee, is handed back in CASH. The popup shows **Cancellation fee withheld** and **Estimated refund**.
   - **Put it on store credit** — what was paid, less the fee, goes on the customer's store credit to spend at checkout. No cash leaves the drawer. Offered only when the store uses store credit. The popup shows **To store credit**.
   - **Move it to another layaway** — offered only when the same customer has another active layaway. Pick it under **Move to** (each choice shows what it still owes). The popup shows the fee, **Moved** and **Refunded in cash**: when the other layaway owes less than the money, only its balance is moved and the rest is refunded in cash.
5. Check the **Cancellation fee** (see below).
6. Press the button: **Cancel layaway**, **Cancel and give store credit**, or **Cancel and move**.

After a move, the other layaway opens. Its payments list shows the moved money as one payment, and both layaways have **Open the other layaway** next to it.

The cancelled layaway's page then shows "Cancelled" with the date and where the money went: refunded in cash, put on store credit, or moved, and the fee kept.

### The cancellation fee
- The fee starts at what this layaway's terms say (the cancellation fee percentage of the money paid). The terms come from the store's layaway terms when the layaway was opened.
- Most people cannot change it: the field says "Set by this layaway's terms. A manager or owner can change it."
- A person with the permission "Change the layaway cancellation fee" (managers by default) can type another amount, from $0 up to what was paid. Use 0 for no fee.
- The same fee rule applies to a refund, store credit and a move.

## Return items from an OPEN layaway
Use this when the customer no longer wants some of the pieces but keeps the layaway.
1. On the layaway page, in the items section, tick **Return** next to each item that comes off.
2. Press the "Return selected" button.
   - If you ticked every item, the **Cancel layaway** popup opens instead — returning everything is a cancellation.
   - **Return all items** also opens the **Cancel layaway** popup.
3. The **Return items from this layaway** popup works out the new numbers: **Total before**, **Items returned**, **New sales tax**, **New total**, and **Paid so far (stays on the layaway)**.
4. Then either:
   - **Left to pay** — the customer keeps paying the new, lower balance; or
   - **Paid beyond the new total, to give back** — the customer already paid more than the new total. The layaway becomes paid off, and you choose **Give it back as**: **Cash**, **Card** (refunded through Stripe to the card used on the card reader — a card machine payment cannot be refunded here, so choose **Cash**), or **Store credit** when the store uses it.
5. Type the **Reason** (at least 10 characters, unless your store makes it optional).
6. **Put the items back in stock** is ticked; leave it on to put them back on sale.
7. Press **Return items**.

The money paid STAYS on the layaway for the items left. The returned pieces show under **Returned items** on the page, with the date and anything given back.

A line that came from Lightspeed as a credit has no **Return** box. A layaway with only one item has no **Return** box either: use **Return all items**.

## Return items from a PAID-OFF layaway
1. On the layaway page, tick **Return** on the items, then press the "Return selected" button — or press **Return all items**.
2. The return screen opens with those lines filled in. Finish it there like any return: check the quantities, the **Refund method** and the **Reason for return**, then press **Issue return**.

On a return, the part refunded to a card on the card reader is sent to the card after the store closes that day. The return shows under **Returns** on the layaway page. Until the card part is sent, **Undo return** can cancel it (permission "Undo a return", managers by default).

## Rules to know
- Voiding a layaway payment: the permission "Void a layaway payment" (managers by default).
- Cancelling a layaway and returning its items (open or paid off): the permission "Cancel a layaway" (managers by default).
- Changing the cancellation fee: the permission "Change the layaway cancellation fee" (managers by default).
- Owners can do all of these.
- A reason is required unless the store turned that off (Settings → General); then anyone may leave it empty. While it is required, a person with the permission "Void without a reason" (owners always) may still leave it empty.
- Nothing is deleted. A void adds a reversal row; a cancel records the refund, credit or move; a return is listed on the page.
- Card money: a payment run on the card machine is voided here and you refund it on the machine yourself. A payment taken on the card READER is refunded by the void: the popup says so, the card is refunded through Stripe first, and only then is the payment voided. If Stripe refuses the refund, nothing is voided. A payment made online cannot be voided here: refund it in Stripe.
- A cash refund on a cancel or a cash void counts as cash out of the drawer on that day.
- A cancelled layaway's payments cannot be voided.
- Money moved to another layaway can never be voided.

## Common questions
**The customer stopped paying. How do I close the layaway?** Press **Cancel layaway**. Choose **Refund it** (cash), **Put it on store credit**, or **Move it to another layaway**. The fee comes from the layaway's terms.

**Why can't I change the cancellation fee?** You need the permission "Change the layaway cancellation fee". Ask a manager or the owner.

**Why is there no Void button on a payment?** It came from Lightspeed, was paid online, was moved from another layaway, is already voided, or the layaway is cancelled. You may also not have the permission "Void a layaway payment".

**I voided the payment that paid the layaway off. What now?** The layaway is open again with that amount owed, and its pieces are back on hold.

**Does voiding a card payment refund the card?** It depends on how the card was taken. On the card reader: yes, the void refunds the card through Stripe. On the card machine: no, refund it on the machine. Online: it cannot be voided here; refund it in Stripe.

**The customer wants to return one of three items. Do I cancel the layaway?** No. Tick that item under **Return** and use "Return selected". What was paid stays on the layaway.

**Why did the Cancel popup open when I returned items?** You picked every item. Returning all items is a cancellation.

**Can I give the extra back on the card?** Only for card reader payments, through Stripe. A card machine payment goes back as **Cash** or **Store credit**.
