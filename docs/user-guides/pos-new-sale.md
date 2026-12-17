<!-- summary: Ringing a sale on New sale: adding items, the customer, discounts, the Tax field and Tax exempt, paying (cash, card, split, the store's own payment types), receipts, voids and Sale history. -->
<!-- keywords: new sale, sale, ring up, checkout, charge, cash, change, card reader, card machine, split payment, Zelle, tip, discount, tax, tax exempt, resale certificate, receipt, thermal, void sale, sale history, quick sale, custom line, venta, nueva venta, cobrar, caja, efectivo, cambio, tarjeta, lector de tarjetas, pago dividido, propina, descuento, impuesto, exento de impuestos, recibo, anular venta, historial de ventas -->
<!-- pages: /pos/sales, /pos/sales/new -->
<!-- module: retail -->
<!-- permission: pos.sell -->
# Ringing a sale (New sale)

## What it is
New sale is the counter screen where you sell items and take the payment. When the payment is taken the sale is finished at once: the pieces are marked sold, the money goes into the register that takes sales, and the program offers to print the receipt. Every sale is kept in Sale history.

## How to get there
- Side menu: **POS** → **New sale** (`/pos/sales/new`).
- Side menu: **POS** → **Sale history** (`/pos/sales`) lists every sale. **New sale** is also a button at the top of that list.
- On **Sessions** (`/sessions`), **New sale** shows at the top while the register that takes sales is open.

## Before you start
- The register that takes sales must be open. If it is closed, New sale sends you to the Sessions page instead (see the registers guide).
- You need the permission 'Sell, returns, layaways, online and live orders'. Managers and pawn clerks have it by default.

## Add items
1. Click in the big search box at the top ("Scan tag or search by SKU, item, or barcode…"). Scan the item's tag with the barcode gun, or type the SKU or part of the description and press Enter or **Add**.
   - An exact SKU or tag is added right away.
   - If several items match, a list opens to pick from. With the box empty, **Add** opens the inventory list to browse.
   - If nothing matches you see "No item found for '…'" and the cart does not change.
2. Quick sale buttons (if your store set them up) are under **Quick sale**, as a row above the cart or as big tiles on the left. One tap adds the item. A button tied to inventory sells the oldest piece in stock and shows how many are left. Someone with the permission 'Quick sale buttons' sees **Edit buttons** to change them.
3. To sell something that is not in inventory, press **Add custom line**. Type the **Description**, the price, and use the plus and minus buttons for the quantity. A custom line takes nothing out of inventory.
4. An inventory piece is one unit: its quantity is always 1. If you add the same piece twice, the program asks **Already in cart**. If there is another piece of the same item in stock it offers **Yes, add another**; otherwise it tells you there is none left.
5. If an item has none left in stock, a person with the permission 'Sell an item with none left in stock' (managers by default) can press **Add anyway**. It goes in as a separate line not taken from inventory, so no stock record is marked sold.
6. An inventory piece with photos shows its main photo next to its description; press it to see it big, and use the arrows to go through the others (a small +2, +3… on the photo says how many more). The magnifier on an inventory line opens **Item details** for that piece. The trash can removes a line. **Clear** empties the whole cart after asking.

Pieces held for an online order or a live sale cannot be sold here until the hold is released.

RFID tags: when the store uses RFID, reading a piece's tag in the scan box adds it like a barcode scan. Reading the same piece again does nothing. A tag on a sold or held piece, on a pledged item, or not linked to anything is not added, and the screen says why. See the RFID tags guide.

## The customer
- A customer is optional for a plain sale. Leave it empty for a walk-in; the receipt then says "Anonymous walk-in".
- Under **Customer**, search for the person. The plus button next to the search adds a new customer without leaving the sale; only the first and last name are required there (an address is asked only for a pawn or a buy). Once picked, the customer's earlier purchases and open layaways show under their name.
- If the customer has alerts for sales, a box with the alerts comes up when you pick them. A blocking alert (or a banned customer) stops the sale until someone with the permission 'Override a blocking customer alert (or a ban)' approves it. If you try to finish anyway, the sale is refused with "This customer has an alert that blocks this transaction."
- **Add note to sale** opens a **Notes** box for the sale.
- A layaway always needs a customer. **Save as layaway** turns the cart into a layaway (see the layaways guide).

## Change the price of one item
The price of an inventory piece or of a quick sale button's line can be typed right in its box in the Unit column of the cart.
1. Click the price and type the price you are selling it for. Press Enter or click anywhere else.
2. A lower price is recorded as a discount on that item, figured from its original price (the piece's list price, or the price on the quick sale button): under the box the program shows the original price and the discount, and the Amount column shows what the customer pays. The receipt prints the discount under the item.
3. A higher price is simply the new price; nothing is discounted.
4. To go back to the original price, type it again or empty the box.
5. On a line with a quantity of more than 1, the price you type is the price of each one; the discount covers the whole line and follows the quantity when you press plus or minus.

A quick sale button set at $0.00 and a line added with **Add custom line** have no original price: what you type is the price, with no discount.

In the totals at the bottom, **Subtotal** then shows the items at their original prices and a row **Item discounts** under it shows what the price changes took off. The row is only there when a price was lowered. The receipt (thermal, letter and PDF) prints the same two rows in its totals.

A consigned piece still cannot be sold below the consignor's minimum price. Anyone who can ring a sale can change a price, the same as the discount below.

## Discount
Next to **Discount**, press the "$" button for an amount or the "%" button for a percent of the subtotal, and type the number. The discount is taken off the whole sale, on top of any price you changed on an item, and can never be more than what is left after the item discounts. A percent is figured on that same amount (the subtotal less the item discounts).

## Tax and Tax exempt
- The **Tax** field starts filled with your store's sales tax, the total of the tax lines set in **Settings** → **Sales tax**. Under it the program shows what that rate is made of (state, county, and so on). Rates come from the store's settings, never from this guide.
- While the field shows the store's own rate, the sale is taxed by the store's tax lines, including any line that only taxes part of an item's price. You may type a different rate; then that rate is charged on the whole sale, and the breakdown disappears.
- For a customer who does not pay sales tax, tick **Tax exempt** instead of typing 0. Pick the **Reason for the exemption** (**Resale**, **Exempt organization**, **Government**, **Shipped out of state**, **Other**) and type the certificate number if they have one (optional). The sale keeps the reason and certificate, and they print on the receipt. Typing 0 in the Tax field charges no tax but records no reason.
- The exemption cannot be changed after the sale. A wrong exemption is fixed by voiding the sale and ringing it again.

## Take the payment
The **Total due** shows on the right. Press **Charge** (the button shows the amount). A popup opens with **One payment** and **Split payment**.

**One payment**
1. Pick the **Method**: **Cash**, **Card (terminal)**, **Check**, any of your store's own payment types (for example Zelle or Cash App, set in **Settings** → **Payment types**), or **Other**.
2. Cash: type what the customer handed you in **Cash received** (leave it blank for the exact amount). The **Change** shows before you finish. If the cash is short the program tells you how much.
3. Check: type the **Check number**. A store payment type may ask for a **Reference / confirmation**.
4. Press **Charge** to finish.

**Card**
- With **Card (terminal)** a card popup opens. If your store has a paired Stripe card reader, choose **Card reader** and press the "Send … to the reader" button. Ask the customer to tap, insert or swipe. The sale finishes by itself when the card is approved. If it is declined you can **Try again**; you can also **Cancel card charge**. If the card does not go through, nothing is charged, the unpaid sale is withdrawn (it shows as voided in Sale history), and you stay on New sale with the same cart. Exception: in a split payment the other parts were already recorded, so the sale stays open with them; press **Open the sale** and take the rest on its page.
- With **Card machine**, run the card on your own machine first. When it is approved, copy from the slip the **Last 4 digits**, the **Card brand** and the **Approval code (optional)**, then press **Record card payment**.
- If a reader is paired, a **Card reader** button also sits next to **Save as layaway**: it sends the whole total straight to the reader without the popup.

**Split payment**
1. Press **Split payment**, then add each part with the buttons (+ **Cash**, + **Card machine**, + **Check**, + your store's payment types) and type each amount.
2. The box shows **To pay**, **Still owed** and, when cash is more than needed, **Change**. Only cash gives change: card, check and transfer parts cannot add up to more than what is owed.
3. To put the rest on the card reader, tick **Charge the rest on the card reader**. The other parts are recorded first and the reader takes what is left.
4. Press **Take payment**.

A sale on New sale is always paid in full. If the customer wants to pay part now and the rest later, use **Save as layaway**.

## Paying with store credit
When the customer on the sale has store credit (and the store uses it), the Charge popup shows a box at the top: "Store credit: $X available". Type the amount in **Store credit to use**, or press the "Use $X" link to use as much as the sale allows. The popup then shows **Left to pay**, and you take that the usual way: cash, card, check, split, or the card reader.

- If the credit covers the whole sale, the button reads "Pay $X with store credit" and nothing else is taken.
- You cannot use more than the customer has, or more than the sale's total.
- The credit is taken off the customer's balance the moment the sale is charged. If the card then fails on the reader, the sale stays open with the credit on it: press **Open the sale** and either take the rest another way or take the credit back off in the **Store credit** box there.
- A sale needs a customer picked to use store credit. A layaway cannot be paid with store credit.

## Tips on the card reader
Only if the owner turned tips on (**Settings** → **Card reader** → **Tips**). The reader then asks the customer for a tip, added to the card charge on top of the sale; it is not part of the sale total and belongs to the employee who ran that card payment. The finished-sale message says "Tip on the card: …" and the sale page shows it on the card payment.

## After the sale
- A green message says the sale is completed and the cart empties for the next customer. The message has **Print receipt** and **View sale / receipt**.
- The popup **Print the receipt?** asks right away: **Thermal** (the receipt printer), **Letter** (full page, regular printer), or **No receipt**.
- To reprint later, open the sale from **Sale history** and press **Print receipt**.

## Sale history and the sale page
- **Sale history** lists sales newest first. Search by **Sale # or customer**, filter by **Status** (**Completed**, **Open**, **Voided**), **Type** (**Retail**, **Layaway**, **Metal**) and dates **From** / **To**, then press **Apply**. **Clear filters** shows everything again.
- Click a sale number to open the sale page: customer, items, totals, the tax or the exemption, and every payment. When a price was lowered on an item, **Subtotal** shows the items at their original prices and **Item discounts** next to it shows what came off, like the receipt.
- An open sale with money still owed shows **Add payment**; once nothing is owed, **Complete sale**.
- A card payment waiting on the reader shows **Check reader** and **Cancel card charge**. A person with 'Confirm a card payment by hand' (managers by default) also sees **Confirm card approved**, for when the reader shows the card was approved but the payment is still pending.

## Void a sale
1. Open the sale and press **Void sale**.
2. In the **Reason for return** box (the void popup uses this label), type why the sale is voided: at least 10 characters, unless your store made the reason optional.
3. Press **Void sale**.

What happens: cards taken on the card reader are refunded through Stripe first; if Stripe refuses, the sale is not voided. Card-machine payments must be refunded on the machine, and cash is handed back.

## Rules to know
- Voiding needs the permission 'Void a sale' (managers by default; owners always).
- A sale that already has a return cannot be voided: give back what is left with another return.
- The sale of an active layaway cannot be voided: cancel the layaway instead.
- A sale imported from Lightspeed cannot be voided here; void it in Lightspeed. Returns of it are done here.
- A firearm cannot be sold to a walk-in, and needs the buyer's Form 4473 and NICS number recorded first.
- A consigned piece cannot be sold below the consignor's minimum price.

## Common questions
**The New sale page keeps sending me to Sessions. Why?** The register that takes sales is closed. A manager or the owner opens it there.

**Can I give a discount on just one item?** Yes. Click that item's price in the cart and type the lower price; the difference is recorded as that item's discount. The **Discount** field is for the whole sale, as an amount or a percent.

**The customer is tax exempt but I already finished the sale. Can I fix it?** No. Void the sale (with a reason) and ring it again with **Tax exempt** ticked.

**The card reader declined the card. Is the sale saved?** Press **Try again**, or **Cancel card charge**. After a cancel nothing is charged, the unpaid sale is withdrawn (it shows as voided in Sale history), and the cart stays so you can take another payment. If other parts of a split payment were already taken, the sale stays open instead: finish it on its page.

**Where do I set Zelle or Cash App as a way to pay?** In **Settings** → **Payment types** (managers and owners). They then show in the Charge popup.
