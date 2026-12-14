<!-- summary: Open a layaway from New sale, find layaways, take payments (cash with change, card reader, split), pay several together, customer link, reminders, notes and receipts. -->
<!-- keywords: layaway, layaways, lay away, layby, down payment, deposit, layaway payment, pay layaway, envelope number, pay together, layaway receipt, customer link, reminder, apartado, apartados, abono, pago de apartado, depósito, enganche, número de sobre, sobre, recibo, pagar varios apartados -->
<!-- pages: /pos/layaways -->
<!-- module: retail -->
<!-- permission: pos.sell -->
# Layaways

## What it is
A layaway holds pieces for a customer while they pay for them over time. The items are held until the layaway is paid in full; then the sale completes and the customer takes the pieces. Every layaway belongs to a customer on file and has an envelope number — the number on the envelope the pieces go in.

## How to get there
- Side menu: **POS** → **Layaway list** (`/pos/layaways`) to find a layaway and take payments.
- Side menu: **POS** → **New sale** (`/pos/sales/new`) to open a new layaway.

Your store may have moved or renamed menu links; the page addresses stay the same.

## Open a new layaway
1. Go to **New sale**. The register that takes sales must be open, as for any sale.
2. Pick the customer. A layaway cannot be opened for a walk-in: the screen says "Layaway requires a customer on file." A customer who is not on file yet is added with the plus button next to the search; only the first and last name are required (no address is needed for a layaway).
3. Add the items to the cart, the same way as a sale (scan, search, discount, tax). To change one item's price, click its price in the cart and type the new one; a lower price is recorded as that item's discount.
4. Press **Save as layaway**. The **New layaway** popup opens.
5. If the customer was never asked about text messages, the popup asks first. Record their answer.
6. Under **Terms**, the store's default layaway terms are picked. They fill in the payment schedule, the **Cancellation fee**, the **First payment due** date, the **Final due date** and the smallest down payment. Pick other saved terms if the customer chose them, or **Custom** to type everything by hand.
7. Type the **Down payment**. Saved terms may ask for a smallest amount; to take less, choose **Custom**.
8. Choose the **Down payment method**:
   - **Cash** — type what the customer handed you in **Cash received**. The **Change** shows next to it. Leave it blank if they gave the exact amount.
   - **Card (terminal)** — when the store has a card reader, choose **Card reader** or **Card machine**. On the card machine, run the card first, then copy the last 4 digits, the brand and the approval code from the slip.
   - **Check**, **Other**, or one of the store's own payment types (Zelle and others). Some ask for a reference or check number.
   - **Split payment** — several ways at once. Tick **Charge the rest on the card reader** to put what is left on the reader.
9. Type the **Envelope #** if the envelope already has one.
10. Press the button at the bottom. It says what it will do: "Open layaway · collect $… now", or **Open layaway · no down payment**.
11. If you left **Envelope #** empty, a popup asks for it. Type the number on the envelope, or press **Generate a number** and write the number it shows on the envelope. Then confirm.
12. The layaway page opens and asks which printer to use for the receipt: **Letter**, **Thermal**, or **No receipt**. The layaway receipt lists the terms and the cancellation policy and has a line for the customer's signature.

### Down payment on the card reader
When the down payment (or the rest of a split) goes on the card reader, the layaway is opened FIRST, then the amount goes to the reader. The down payment is recorded only when the card is approved. If the card is declined or you cancel, the layaway stays open without that payment: press **Go to the layaway** and take the payment there with **Take payment**. Never open the layaway a second time.

## Find a layaway
1. Open **Layaway list**. It shows **Active** layaways first.
2. Use the tabs: **All**, **Active**, **Completed**, **Cancelled**, **Defaulted**. **Due soon** shows active layaways with a payment due in the next 7 days; press it again to turn it off.
3. Type in the search box: the customer's name or phone, the layaway number, or the envelope number. Press **Search**. Press **Clear** to empty it.
4. Click the layaway number to open it.

A layaway brought over from Lightspeed shows its Lightspeed receipt number under the layaway number. Layaways that were finished in Lightspeed show on **Completed** and **All** tagged **Lightspeed**; they open as a sale.

## The layaway page
- Top: the layaway number, the customer, the envelope number, the sale number and the date opened.
- Status: how much is left and when the next payment is due (in red with the days late when past due). A paid-off layaway shows **Paid in full**; a cancelled one shows where the money went.
- The items with discount, sales tax and total, then the payments, newest first (the down payment is marked).
- **Notes**, then three rows that open when clicked: **Terms**, **Customer link** and **Text messages**.

To change the envelope number, press **Edit** next to it, type the new number and press **Save**. It cannot be left empty.

## Take a payment
1. Open the layaway and press **Take payment**. The **Layaway payment** popup shows the **Balance remaining**.
2. Choose **One payment** (the usual) or **Split payment**.
3. Tap the method: **Cash**, **Card (terminal)**, **Check**, one of the store's payment types, or **Other**.
4. Cash: type what the customer handed you in **Cash received** (blank = exact amount). **Apply to the layaway** follows it, up to the balance, and the **Change** shows. To apply less, type the amount in **Apply to the layaway**.
5. Card: with a card reader, choose **Card reader** or **Card machine**. For the card machine, run the card first and copy the slip details.
6. Other methods: type the **Amount**.
7. Add **Notes** if needed, then press the button: "Record $…" or, for the reader, "Send $… to the reader".
8. Cash with change: the popup shows **Give the customer this change** in large numbers. Hand it back, then press **Done**.
9. The print popup opens for the receipt.

The payment can never be more than the balance. Only the amount applied to the layaway is recorded; change is not.

On the card reader NOTHING is recorded until the card is approved. If the reader is slow, press **Keep waiting**, or **Cancel card charge** to stop.

### Split payment
Type the **Amount to pay now**, add each way the customer pays, and press **Take payment**. Only cash gives change. **Charge the rest on the card reader** puts the remainder on the reader.

## Pay several layaways of one customer together
1. In **Layaway list**, search for the customer.
2. Tick the box on each active layaway to pay. You can only tick one customer's layaways at a time; clear the selection to pick another customer. A bar shows how many are picked and their balance.
3. Press **Pay selected**.
4. Type an amount under **Pay now** for each layaway, or press **Full** for its whole balance. Leave one blank to skip it this time.
5. Pick the **Method**. **Total to collect** shows the sum. Cash takes **Cash received** and shows the change; card can go on the **Card reader** as ONE charge for the whole visit.
6. Press "Record $…".
7. **Payments recorded** lists each layaway with what it paid and what is left, and marks any **Paid off**. Press **Print receipt** for ONE combined receipt of the visit, and **Done**.

All the payments go in together, or none do. Later, a payment made this way shows **Print combined receipt** on each layaway's page to reprint that receipt.

## Customer link
Open **Customer link** on the layaway page. It is the customer's own page for this layaway: the items, what is paid, the balance and the next payment date. No login.
- **Copy link** or **Open** — makes the link the first time.
- **Send by text** — only if the customer agreed to texts; if never asked, record their answer first.
- **New link** replaces it (the old one stops working); **Revoke** turns it off.

## Messages and reminders
- **Send reminder** (top of an open layaway) sends a payment reminder now. It stands out when the layaway is past due.
- **Text messages** shows **Agreed to texts** (Yes / No / Not asked). Press **Record answer**, choose **Yes, they agree** or **No**, pick **How**, and save. No text goes to a customer who has not said yes; email still goes if there is one.
- **Automatic messages** shows **On** or **Stopped**. To stop the automatic reminders for THIS layaway, press **Stop automatic messages**, add a **Reason (optional)** and press **Stop them**. **Turn back on** restarts them. You can still send one by hand.
- Every message sent about the layaway is listed; click a row to see the text.

## Notes
The **Notes** section is for staff only — the customer never sees it. Type the note and press **Add note**. Each note shows who wrote it and when. A note is never edited; press **Remove** on your own note (a manager can remove anyone's). A removed note stays in the audit log.

## Receipts
**Print receipt** on the layaway page reprints the layaway receipt at any time (**Letter** or **Thermal**). After each payment the print popup opens by itself.

## When it is paid off
The payment that clears the balance completes the layaway and its sale: the status becomes **Completed**, the page shows **Paid in full**, and the pieces count as sold. The combined receipt says **Paid in full — ready for pickup**. Give the customer the pieces.

## Rules to know
- Opening layaways and taking payments: the permission "Sell, returns, layaways, online and live orders" (managers and clerks by default).
- A layaway needs a customer on file and an envelope number. The envelope number is for the store only; it never shows on the customer's page.
- Terms, fees and due dates come from the store's layaway terms (Settings → Layaway terms), or what was typed under **Custom**.
- A card on the reader is recorded only when it is approved.
- The cash drawer counts only the money applied, never the change.
- Notes: the permission "Write notes on layaways, pawn tickets, sales, repair tickets and customers".
- Recording a customer's answer about texts: the permission "Record text-message consent".
- Cancelling, voiding a payment and returning items are in the guide "When a layaway goes wrong".

## Common questions
**The customer gave me more cash than the payment. What do I do?** Type what they handed you in **Cash received**. The payment is the amount applied (never more than the balance) and the screen shows the change to give back.

**The card was declined on a new layaway. Is the layaway lost?** No. The layaway is open without that down payment. Open it and press **Take payment**.

**Why can't I tick two layaways in Pay selected?** They belong to different customers. Only one customer's layaways can be paid together.

**The envelope has no number. What do I type?** Leave **Envelope #** empty and press the open button; then press **Generate a number** and write that number on the envelope.

**What does "Live sale: layaway OK" on an inventory item mean?** It decides whether a live sale winner may be offered a layaway for that piece, and nothing else. At the counter you decide: any piece can go on layaway from **New sale**, whether the box is ticked or not.
