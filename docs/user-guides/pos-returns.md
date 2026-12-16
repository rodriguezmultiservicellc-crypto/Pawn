<!-- summary: Returning items from a sale: finding the sale, choosing what comes back and whether it restocks, how the money goes back (split refunds, card at end of day), and undoing a return. -->
<!-- keywords: return, refund, give money back, issue return, restock, store credit refund, card refund, split refund, undo return, cancel return, Lightspeed return, exchange, devolución, devolver, reembolso, reintegro, devolver dinero, crédito de la tienda, deshacer devolución, cancelar devolución, reembolso a la tarjeta -->
<!-- pages: /pos/returns/new -->
<!-- module: retail -->
<!-- permission: pos.sell -->
# Returns

## What it is
A return takes items back from a sale that was completed and paid, and gives the customer their money back. It always starts from the original sale. The refund is worked out by the program: the price paid for the items, less their share of any discount, plus their tax, and never more than what was paid and not already refunded. A return can be undone later by a manager if it was a mistake.

## How to get there
There are two ways to start a return:
- From the sale: open the sale (side menu **POS** → **Sale history**, click the sale number) and press **Issue return**.
- From New sale: side menu **POS** → **New sale**, then press **Return** at the top. The **Return an item** popup opens to find the sale.

A layaway's sale can also be returned from the layaway page (see the layaways guide). Returning a layaway's sale, whichever way you start, needs the permission 'Cancel a layaway'.

## Find the sale (New sale → Return)
1. In the search box, type one of these:
   - the sale number,
   - the customer's name or phone,
   - or what was sold, in your own words: karat, metal or color, stone, the kind of piece, a SKU, a weight such as "8g". Every word must match the same line of the sale. Spanish words work too (for example "anillo" also finds "ring").
2. To narrow it down, fill **From** and **To** with dates. **Clear dates** removes them.
3. With the box empty you see the most recent sales (**Recent sales**). Press **Show more** to see older ones.
4. Each result shows the sale number, the customer (or "No customer"), the date and the total. Tags show when it is a **Lightspeed** sale, a **Layaway**, or "partly returned".
5. Click the sale. The return screen opens.

Only sales that can still be returned are listed: completed, or partly returned. If nothing matches you see "No sale that can still be returned matches." A layaway sale is greyed out if you do not have the permission to cancel layaways.

## Issue the return
The return screen shows the sale's items in a table: **Sold**, **Return**, **Unit price**, **Items returned** and **Restock**.
1. In the **Return** column, type how many of each item come back. Whole pieces only (1, 2, 3…), and never more than what is left to return on that line.
2. **Restock**: ticked means the piece goes back into inventory as available. Untick it if the piece is not going back on sale. Lines that were not from inventory (custom lines, Lightspeed lines) cannot be restocked.
3. Type the **Reason for return**. It needs at least 10 characters, unless your store made the reason optional.
4. Check the amounts: **Items returned**, **Discount share** (when the sale had a discount), **Tax**, and the big **Refund** total.
5. Choose the **Refund method** (see below).
6. Press the gold "Issue return …" button with the amount.

When it is done, the sale page opens. The sale shows "Partial return" or "Fully returned", and the return is listed in its **Returns** section.

## How the money goes back
Pick one way in **Refund method**: **Cash**, **Card (terminal)**, **Check**, **Other**, or **Store credit**.
- **Store credit** shows only when the store has store credit turned on AND the sale has a customer. The amount goes on the customer's account to spend later; no cash leaves the drawer.
- **Other** means it was refunded outside Sol Jewelry Suite (for example in Lightspeed). No drawer cash, nothing is sent to Stripe.
- **Cash** comes out of the drawer and counts on today's register.

**Split refund**: to give the money back more than one way, press **Split refund**. Type the amount for each way; the last line takes whatever is left so they always add up to the refund. Each way can be used only once. **Remove** takes a line off.

**Card refunds**
- If the sale was paid on the Stripe card reader, the card part is NOT sent right away. It waits until the end of the store's day and is then sent to the card. Until then the return can still be undone, and the card refund is canceled and never reaches the card. The sale's Returns section shows its state ("goes to the card after closing", "being sent", "sent", or a failure).
- If Stripe can only give back part of it (for example part was already refunded), the screen tells you how much Stripe can give back on the card and splits the rest to another way. Choose how the rest goes back and press the button again.
- If the sale was paid on the card machine, refund it on the machine yourself. With **Card (terminal)** as the only refund way, Sol Jewelry Suite records the card refund but sends nothing to Stripe. In a split refund, a card part on a sale with no card-reader payment is refused: the screen moves it to another way.
- If a card refund fails at Stripe, the Returns section says how much Stripe refunded; give the rest back another way.

## Undo a return
For a return made by mistake (for example the customer changed their mind before leaving).
1. Open the sale. In the **Returns** section, press **Undo return** on that return.
2. The popup says what will happen:
   - The sale is sold again and the items leave stock again.
   - A card refund still waiting for tonight is canceled and never reaches the card.
   - Store credit given on the return is taken back off the customer.
   - Anything else that went out (cash, check, a card-machine refund…) must be taken back from the customer. Under **Take back from the customer**, the lines start as the ways the money went out; change them if needed. Each way once, and the lines must add up to what the customer hands back. Card here means charged on the card machine.
3. Type the **Reason** and press **Undo return**.

The return stays on the sale marked as undone. Cash taken back counts on the drawer the day of the undo.

## Rules to know
- Issuing a return needs 'Sell, returns, layaways, online and live orders' (managers and pawn clerks by default). Returning a layaway's sale needs 'Cancel a layaway' (managers by default).
- Undoing a return needs 'Undo a return' (managers by default; owners always).
- Only a completed, paid sale can be returned. An open sale is voided instead.
- A return is refused if nothing is left to refund on the sale.
- An undo is refused when: the customer already spent the store credit; a returned piece was restocked and is no longer available (sold, held or moved); a consigned item was returned; loyalty points were taken back on the return; the card refund is being sent at that very moment (try again in a minute); or the sale was voided or changed since. In the consignment and loyalty cases, ring a new sale instead.
- A sale imported from Lightspeed is returned here like any sale, but its pieces do not restock (they point at no inventory), and its card was never on Stripe, so Sol Jewelry Suite cannot send a card refund for it: give the money back another way, or choose **Other** if it was refunded in Lightspeed. (Choosing **Card (terminal)** alone only records a card refund you make yourself outside Sol Jewelry Suite.) Voiding an imported sale is still done in Lightspeed.
- A sale that already has a return cannot be voided. Give back what is left with another return.

## Common questions
**The customer has no receipt. Can I still find the sale?** Yes. Search by their name or phone, or by what was sold (for example "14k ring 8g"), and add a date range if you know roughly when.

**Can I return just one item from a sale with three?** Yes. Type the quantity only on that item's line.

**I put the card refund on the wrong sale. Can I stop it?** If it is still waiting for the end of the day, undo the return (a manager): the card refund is canceled and never reaches the card.

**Why can't I choose Store credit?** The store has store credit turned off, or the sale has no customer.

**Why is the Restock box greyed out?** That line was not taken from inventory (a custom line or a Lightspeed sale), so there is nothing to put back.

**The refund is less than the item's price. Why?** The item's share of the sale's discount is taken off, and the refund can never be more than what was paid and not already refunded.
