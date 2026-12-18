<!-- summary: Memo stock from vendors: putting pieces on memo, return-by dates and the reminder, returning or buying a piece, and the memo bill when a memo piece sells. -->
<!-- keywords: memo report, reporte de memo, memo, on memo, memo stock, memo goods, vendor memo, consignment from a vendor, return to vendor, return-by date, due back, memo bill, MB-, sold memo piece, buy a memo piece, vendor terms, net 30, a memo, mercancía a memo, memo de proveedor, devolver al proveedor, fecha de devolución, factura de memo, términos del proveedor -->
<!-- pages: /inventory/memo, /reports/memo -->
<!-- permission: inventory.memo -->
# Memo stock from vendors

## What it is
A vendor can leave pieces with the store on memo: they sit on your floor and sell like any piece, but they stay the vendor's until they sell. Sol keeps them apart from what the store owns:
- When a memo piece sells — at the counter, when a layaway is paid off, on the website, on Shopify or WooCommerce — Sol writes the vendor's bill by itself. It is listed under **Inventory** → **Receiving** with a number starting MB- and the tag **Memo**, and you pay it there like any vendor bill.
- The bill is due on the vendor's memo terms, counted from the day of the sale.
- A piece that does not sell goes back to the vendor by its return-by date. Sol reminds you; a person presses the button when the piece really ships back. Sol never takes a piece off the floor by itself.

Open it from the side menu: **Inventory** → **Memo stock** (`/inventory/memo`).

This is different from consignment from a customer (**Consignors**), which pays a person a share of the sale.

## Put pieces on memo
Three ways:
1. A new delivery that comes on memo: on **Receiving** → new receipt, tick **Received on memo** (and a return-by date if there is one). The receipt records the delivery and each piece's cost but owes nothing; it shows **On memo** in the list. Every piece goes on memo at its cost — a piece with no cost stops the whole receipt. It cannot be paid at the counter, and takes no payment: each piece is billed when it sells. A memo receipt entered by mistake is voided like any receipt.
2. Many pieces of one vendor at once: on **Memo stock**, in **Put pieces on memo**: pick the vendor, then the supplier name typed on the pieces (the list shows how many in stock have each name), optionally a return-by date and a note, and press **Put on memo**. Every piece in stock with exactly that supplier name goes on memo at its own cost. Sol lists any piece it skipped and why (no cost, already on memo, consigned, held for an order, not in stock).
3. One piece: open the piece. On its **Memo** card press **Put this piece on memo**, pick the vendor, check the memo cost (what the vendor is owed if it sells), add a return-by date if there is one, and press **Put on memo**.

The vendor must exist first: add it on **Inventory** → **Receiving** → **Vendors**.

A piece can go on memo only while it is in stock, not consigned, not held for an online or live order, and not a firearm. Its memo cost must be more than $0.

## The list and the reminder
**Memo stock** lists every piece on memo with its vendor, memo cost and return-by date. The top shows how many pieces are on memo and what they cost (not the store's until sold), how many are past their return-by date and how many are due back within 7 days. Past-due dates are red, dates in the next 7 days are amber. Pick a vendor to see only theirs. The **Search** box finds pieces by SKU, description, vendor or note — every word typed must match, and it works together with the vendor picked.

On the inventory list, memo pieces carry a **Memo** tag, and the **Memo** filter shows only them (one row per piece).

When any memo piece is past its return-by date, the inventory list shows a red reminder at the top with a link to **Memo stock**.

## Return, buy, change
On the list, or on the piece's **Memo** card:
- **Return to vendor** — when the piece actually goes back. It leaves your stock (status **Returned**) and nothing is owed. Only a piece on the shelf can go back: not one that is sold, on a layaway or held for an order.
- **We bought it** — the store keeps the piece as its own now. Sol writes the vendor's bill for the memo cost under **Receiving**, due on the vendor's memo terms from today.
- **Change** — the memo cost, the return-by date or the note.
- **Not memo** (on the piece's card) — for a piece marked memo by mistake. It stays in stock as the store's and nothing is owed.

### Undo a mistake
Right after **Return to vendor**, **We bought it**, **Change** or **Not memo**, a bar says what was done with an **Undo** button. Later:
- **Recently closed** on **Memo stock** lists the pieces returned, bought or taken off memo in the last 30 days, each with **Undo**. On the piece's **Memo** card, the latest ended memo has **Undo** too.
- A piece whose memo was changed shows **Undo last change** on the list: the cost, return-by date and note go back to what they were. Press it again to undo the change before that.

Undo puts the piece back on memo with the same vendor, cost and return-by date. It works only if nothing happened to the piece since: a returned piece must still be marked returned, and an undone purchase voids its memo bill — so not once anything is paid on that bill. A memo ended by a sale is undone by undoing the sale.

While a piece is on memo it cannot be deleted, scrapped, transferred to another store, used as a repair part or consigned, and its cost is changed only on the **Memo** card. The piece's page says so if someone tries.

## When a memo piece sells
Nothing to do at the counter: ring it like any piece. The moment the sale is complete, Sol ends the memo and writes the bill (MB-…) for the memo cost, due on the vendor's memo terms from the sale day. The bill's page shows the piece and links to the sale. Pay it from **Receiving** like any bill; one payment can pay several bills of the same vendor.

If the sale is undone — the sale is voided, the piece is returned and put back in stock, or a paid-off layaway is reopened:
- If nothing was paid on the bill yet, Sol voids the bill and the piece goes back on memo with the same vendor, cost and return-by date.
- If anything was already paid on the bill, the piece stays the store's own (you paid for it).

A memo bill is never voided by hand.

## The vendor's memo terms
At the bottom of **Memo stock**, **Vendor terms for memo bills** sets, per vendor, when a memo bill is due: **Due on the sale day**, or **Net days** with the number of days. Change it any time; it applies to the next bill.

## The memo report
**Reports** → **Memo Stock** (`/reports/memo`), or **Memo report** at the top of **Memo stock**. It has four parts:
- **On memo now** — per vendor: pieces, what they cost, how many are past their return-by date and how many are due back in 7 days.
- **By vendor (dates picked)** — for the dates you pick: pieces put on memo, sold, bought and returned, what the vendor is owed for them (the memo cost), what they sold for and your margin.
- **Activity** — each event in those dates, newest first, with links to the piece, the sale and the bill. A sale that was undone later is marked **Sale undone** and is not counted.
- For each piece that sold (or that the store bought): the sale day, its weight and karat, the 24k gold price at the moment of the sale, and what the piece's gold was worth at that price (weight × karat ÷ 24 × the gold price per gram). By vendor adds those up as the gold value — for a vendor who is paid on the price of gold the day the piece sold. Plated, filled or vermeil pieces, and pieces with no weight or karat, show no gold value. The gold price is the latest one Sol fetched before the sale (none if Sol had no price in the 3 days before).
- **Owed on memo bills** — every memo bill with a balance left, as of today; overdue ones in red.

**Export PDF** and **Export CSV** download it.

## Common questions
**Who can use memo stock?** Anyone whose role has "Memo stock from vendors (mark, return, buy)" (Settings → Roles, Inventory section). Managers have it by default; owners always do.

**Does a memo piece count as the store's inventory value?** No. Memo stock shows what memo pieces cost separately, as "not yours until sold".

**A memo piece sold — where is the money the vendor gets?** Under **Inventory** → **Receiving**, the MB- bill for that piece. Paying it is a vendor payment like any other.

**The customer returned a memo piece. Is the vendor still owed?** If the bill was not paid yet, no: Sol voids it and the piece is back on memo. If you already paid something on it, the piece is now the store's.

**The return-by date passed. Will Sol send the piece back or hide it?** No. It stays for sale and shows as past due until someone presses **Return to vendor**, buys it, or changes the date.
