<!-- summary: Receiving stock from a vendor: vendors, a new receipt priced per piece, per gram or by group weight, terms, what is owed, vendor payments and voids. -->
<!-- keywords: receiving, receive inventory, vendor, supplier, invoice, bill, receipt, cost group, per gram, accounts payable, owed, pay vendor, net 30, void receipt, recibir mercancía, proveedor, factura, cuenta por pagar, pagar proveedor, costo por gramo, anular recibo -->
<!-- pages: /inventory/receiving -->
<!-- permission: inventory.receiving -->
# Receiving stock from a vendor

## What it is
Receiving is where new stock that came in from a vendor is entered: who sold it, the vendor's invoice, and what each piece cost. One delivery is one receipt (numbered RCV-…). Every piece on it becomes its OWN inventory item with its own SKU and tag, so a box of 10 rings is 10 items. The receipt also keeps track of what you still owe the vendor and the payments you made.

## How to get there
Side menu: **Inventory** → **Receiving** (`/inventory/receiving`). The page lists every receipt with its vendor, invoice number, due date, total cost, paid, balance and status. The **Vendors** button opens the vendor list (`/inventory/receiving/vendors`).

## Vendors
1. On **Receiving**, press **Vendors**.
2. Press **Add vendor**. Fill in **Name** (required), and if you like **Contact**, **Phone**, **Email** and **Notes**. Press **Save**.
3. To change a vendor, press **Edit** on its row. To stop using one, press **Deactivate** (press **Activate** to bring it back). An inactive vendor no longer shows in the vendor list of a new receipt, but its old receipts stay.
4. Click a vendor's name to open its account: what is owed, what is overdue, **All invoices** and **Payments**.

Two vendors cannot have the same name ("A vendor with that name already exists.").

## Receive a delivery (new receipt)
Press **Receive inventory**. The screen has three steps: **Vendor**, **Items**, **Review**.

### Step 1 — Vendor
1. Pick the **Vendor**. If it is not there, press **New vendor** and add it without leaving the screen.
2. Type the **Invoice # (optional)** from the vendor's paper.
3. Check **Date received** (today by default; it cannot be in the future).
4. **Notes (optional)** for anything else.
5. Pick the **Payment terms**:
   - **Due on receipt** — owed now.
   - Net (a number of days) — owed that many days after the date received. Pick **Net — other number of days** and type the **Days** for a number not in the list.
   - **Paid now** — you paid the vendor at the counter. Then pick **Paid by** (Cash, Check, Card, Bank transfer, Other) and an optional **Check # / reference (optional)**. For Cash, tick **Taken from the register drawer** if the money came out of the open register drawer.
   The screen shows the due date that the terms give.
6. Press **Next**.

### Step 2 — Items, in cost groups
Items are entered in cost groups. A group is a set of pieces priced ONE way. Pick the way at the top of the group:
- **Per piece** — every piece costs the same. Type the **Cost per piece**.
- **Per gram** — each piece costs its own weight times the rate. Type the **Cost per gram**; every piece must be weighed.
- **Group by gram** — the whole group is priced on its total weight: type the **Cost per gram** and the **Group weight (g)**. Each piece gets its share of the cost by its weight. If not every piece is weighed, the cost is split equally. When the pieces' weights add up to something different from the group weight, the screen says so and offers a link to use the pieces' total.

For each group:
1. Choose the **Metal** and the purity (karats for gold, parts per thousand for silver and platinum). These apply to every piece in the group.
2. Optionally give it a **Group name (optional)**.
3. Fill one row per piece: **Description**, **Category**, **Weight (g)**, **Qty** and **List price** (the price you will sell it for). The **Cost** column fills itself from the group's pricing.
4. **Qty** makes copies: a row with Qty 3 becomes 3 separate items, each with its own SKU.
5. Press **Add piece** for another row. The trash button removes a row; **Remove group** removes the whole group.
6. To start another group, use **Add a cost group:** and pick **Per piece**, **Per gram** or **Group by gram**.

Each group shows its item count and cost, and the bottom of the screen shows the total. Mistakes show in red (for example "Enter the cost.", "Per gram needs every piece weighed.").

### Add by item number (from the supplier catalog)
At the top of step 2 is **Add by item number**. Type the supplier's style number (one number, no spaces) and press **Add item**.
- The program looks in your store's supplier catalog first (the vendor you picked first). If it is not there and the store is connected to Quality Gold, it looks up that one item on Quality Gold's public page.
- The item comes in as its own **Per piece** group with the description, metal, purity, weight and a list price (the cost plus the markup set for that supplier). Check it before going on.
- If the catalog has no cost (Quality Gold's public page never shows one), the message asks you to type the cost yourself in **Cost per piece**.
- If the item has pictures, they are shown small on the group. They are copied onto the pieces as their photos when you receive them.
- If nothing is found: "No item with that number in your supplier catalog or at Quality Gold." Type the item by hand instead.

### Step 3 — Review
1. Check the terms, vendor, invoice, date, total cost and every item.
2. Press the receive button (it reads, for example, "Receive 12 items"). Press **Back** to fix something.
3. The receipt opens with "Received. Print the tags now?" and a **Print tag** button for the new pieces.

Vendor stock comes in as new. One receipt holds at most 500 items.

## The receipt page
Click a receipt number on the list. It shows the invoice number, date received, who received it, the item count and the total cost, then the **Payment** box and every group with its pieces (SKU, description, cost, list price and status). Click a SKU to open that item. **Print tag** prints the tags again (very large receipts print in batches).

## What is owed to vendors
- The top of **Receiving** shows **Owed to vendors** and **Overdue** (with the number of invoices). Click either one to filter the list.
- The filters **All**, **Unpaid**, **Overdue** and **Paid**, and the **Vendor** picker, narrow the list.
- Each receipt has a status: **Open**, **Partly paid**, **Paid**, **Overdue** (past its due date with a balance) or **Voided**.
- To change a receipt's terms, open it and press **Change terms**, pick the new terms and press **Save terms**. The due date follows.
- A receipt with the status **On memo** was received on memo: it owes nothing and takes no payment (see the Memo stock guide).
- Bills numbered MB- with the tag **Memo** are memo bills: Sol writes one by itself when a piece on memo from a vendor sells (or the store buys it). Its page shows the piece and the sale. You pay it like any receipt; it has no **Void receipt** button — when its sale is undone before anything is paid, Sol voids it and the piece goes back on memo. See the Memo stock guide.

## Record a vendor payment
From one receipt: open it and press **Record payment** in the **Payment** box. From the vendor: open the vendor's account and press **Pay vendor**.
1. Type the **Amount**, the **Date paid**, and **Paid by**.
2. Optional: **Check # / reference (optional)** and **Notes (optional)**.
3. For Cash, tick **Taken from the register drawer** if the cash came out of the open drawer. Only then is it counted as cash out of the drawer at the register close. Ask each time.
4. Under **Apply to invoices**, type how much goes on each open invoice in the **Pay** column, or press **Apply oldest first** to fill the oldest due first. One payment can pay several invoices of the same vendor.
5. The invoices must add up to the payment exactly; otherwise the screen shows how much is not applied. No invoice can get more than what is left on it.
6. Press **Record payment**.

Opened from one receipt, the dialog starts with that receipt's full balance.

## Void a vendor payment
A payment entered by mistake is voided, never deleted.
1. In **Payments** (on the receipt or the vendor's account), press **Void** on the payment.
2. Type why (the shop may make the reason optional) and press **Void payment**.
The invoices it paid are owed again. A voided cash payment that came from the drawer counts back on the day of the void.

## Void a receipt
For a receipt entered by mistake:
1. Open the receipt and press **Void receipt**. The button shows only while nothing is paid on it.
2. Type a **Reason** (the shop may make it optional) and press **Void receipt**.
The receipt then owes nothing, and its pieces still in stock are removed from inventory (entered in error). They cannot be restored, and the receipt can no longer be changed or paid.

The program refuses when:
- Something was paid on it — void those payments first.
- Any piece on it is no longer in stock (sold, held, on layaway, held for an order, or a firearm).

## Rules to know
- Who can do it: the permission "Receiving and vendor bills". Owners have it; managers have it by default. Without it the Receiving pages do not open. Receiving shows what stock cost, so clerks usually do not have it.
- The program figures every cost again when you receive, the same way the screen shows it.
- A purity must fit its metal ("A purity does not fit its metal.").
- Payments and receipts are never deleted — mistakes are voided with a reason.
- Only cash can come out of the register drawer.

## Common questions
**I received 5 of the same ring. Is that one item?** No. A row with Qty 5 becomes 5 items, each with its own SKU and tag.

**Which pricing do I pick for a scrap-weight lot billed by the gram?** **Group by gram** when the invoice gives one weight for the whole lot; **Per gram** when each piece is weighed and billed on its own.

**Can I pay several invoices with one check?** Yes. Use **Pay vendor** on the vendor's account and spread the amount under **Apply to invoices**.

**Why is there no Void receipt button?** Something has been paid on it, or it is already voided. Void the payments first.

**Why did the void say pieces are no longer in stock?** One or more pieces were sold, put on layaway or held. A receipt can only be voided while every piece is still in stock.

**Where did the supplier's pictures go?** When a group came from **Add by item number**, its pictures are copied onto each piece's photos when you receive the receipt.
