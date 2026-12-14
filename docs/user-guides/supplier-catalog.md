<!-- summary: The supplier catalog: connect a supplier like Quality Gold, import its catalog file, look items up, add one item by style number, and turn a catalog item into an inventory piece. -->
<!-- keywords: supplier catalog, Quality Gold, catalog, style number, item number, markup, customer price, import catalog file, CSV, Excel, look up, add one item, fill from Quality Gold, add to inventory, dealer cost, discontinued, no longer listed, catálogo del proveedor, proveedor, número de estilo, número de artículo, margen, precio al cliente, importar catálogo, buscar, agregar al inventario, costo, descontinuado -->
<!-- pages: /inventory/supplier-catalog -->
<!-- permission: inventory.supplier_catalog -->
# Supplier catalog

## What it is
The supplier catalog is a supplier's list of items (for example Quality Gold) that the store can look up and quote to a customer. It is NOT the store's inventory: nothing in the catalog is in stock at the store. A catalog item becomes inventory only when the store actually has the piece in hand — with **Add to inventory**, or when it is received from the vendor in Receiving with **Add by item number**.

Each store has its own catalog. The supplier's data belongs to the store's account with that supplier.

## How to get there
Side menu: **Inventory** → **Supplier catalog** (`/inventory/supplier-catalog`).

The page shows, from top to bottom: the **Supplier account** card, **Add one item**, **Look up**, **Import a catalog file**, and **Last imports**. When the store has more than one supplier connected, a button for each supplier appears at the top; press one to work with that supplier.

## Connect a supplier
The first time the page opens with no supplier, the connection form shows by itself. To add another supplier later, press **Connect a supplier** at the top right.

1. **Supplier** — pick **Quality Gold** or **Other supplier**.
2. **Vendor** — the supplier as one of the store's vendors (the same vendor list used in Receiving). Pick it from the list, or pick **New vendor…** and type the **Vendor name**. For Quality Gold the program fills in "Quality Gold" for you when that vendor does not exist yet.
3. **Account number** — the store's account number with the supplier (optional).
4. **Markup over cost (%)** — the customer price is the cost plus this percent. 100 means the customer price is twice the cost. It starts at 100.
5. **Notes** — anything the staff should know (optional).
6. Press **Save**.

To change the account number, markup or notes later, press **Edit** on the **Supplier account** card and then **Save**. The vendor cannot be changed on an existing connection.

The card shows the counts of **Items**, **In stock**, **No longer listed**, and the date of the **Last import**.

The program refuses to save when no vendor is picked and no vendor name is typed, or when that vendor is already connected (or a vendor with that name already exists).

## Look up an item
1. In **Look up**, type a style number or words in the search box (for example "14k rope chain").
2. The list updates as you type. **In stock only** is ticked at the start — untick it to also see items the supplier has out of stock.
3. Press **Show more** at the bottom to see more results.

Each row shows the **Style**, the **Item** (description, category, metal, purity, size), **Weight**, **Cost** (the store's cost), **Price** (the customer price — cost plus the markup), **MSRP**, **Stock**, and an **Image**. Click the small picture to open the supplier's picture. An item the supplier dropped shows "no longer listed" in the Stock column.

The price is worked out from the cost and the current markup every time — change the markup and every price changes. An item with no cost shows no price.

If the catalog is empty, the screen says to import the supplier's file first (or add items one at a time in **Add one item**, above **Look up**).

## Add one item (by style number)
Use this to add a single item from the supplier's printed book.

1. In **Add one item**, type the **Style number** from the book.
2. For a Quality Gold connection, press **Fill from Quality Gold** (or press Enter in the style number box). The program reads Quality Gold's public product page for that one item and fills in the description, category, metal, purity, weight, size, MSRP, stock and the picture links. Nothing is saved yet.
3. Check every field. Type **Your cost** from the book — Quality Gold's public page does NOT show the dealer cost, so the cost is never filled in for you. A cost you already typed stays when you fill.
4. If Quality Gold marks the item discontinued, the screen says so.
5. Press **Save item**. The screen says the item was saved, and it now shows in **Look up**.

Press **Clear** to empty the form and start again.

For an **Other supplier** connection there is no fill button: type the fields by hand. The fields are **Description**, **Category**, **Metal**, **Karat / purity**, **Weight (grams)**, **Dimensions**, **Your cost**, **MSRP**, **Quantity in stock**, **In stock (yes / no)** and **Image links (one per line)**.

If the same style number is already in the catalog, saving updates it.

### Change a saved item (for example the cost)
1. Find the item in **Look up**.
2. Press **Edit** under its style number. The item opens in **Add one item** at the top of the page.
3. Change what you need and press **Save item**.

## Add a catalog item to inventory
Do this only when the store HAS the piece in hand. One press adds ONE piece.

1. Find the item in **Look up**.
2. Under its style number press **Add to inventory**.
3. The screen asks "Add one piece to inventory?" — press **Yes, add** (or **Cancel**).
4. The screen shows the new piece's SKU (and how many pictures were copied). Click it to open the new inventory item.

What the new piece gets:
- The catalog description, category, metal, purity and weight.
- The catalog cost as its cost, and the customer price (cost plus markup) as its price.
- The supplier as the brand and the style number as the model, the vendor as where it came from, and condition New.
- Status available, location case, dated today.
- The supplier's pictures are copied onto the piece as its own photos (the first one is the main photo).

The item needs a cost first. With no cost, the row says "Type a cost (Edit) to add it to inventory" — press **Edit**, type **Your cost**, **Save item**, then add it.

When the store buys several pieces from the supplier on an invoice, receive them in Receiving instead (**Receiving** → **Receive inventory** → **Add by item number**): the pieces go on the vendor's bill, and the pictures are copied onto every piece when the receipt is saved. See the receiving guide.

## Import the supplier's catalog file
For the whole catalog, import the file the supplier sends.

1. In **Import a catalog file**, press **File** and pick the supplier's file — CSV or Excel (.xlsx / .xls).
2. The screen shows how many rows it read.
3. Pick the **Kind of file**:
   - Full catalog — items not in the file are marked "no longer listed".
   - Update — only the items in the file change (stock / price).
4. Match the columns: for each of our fields, pick the column of the file that holds it (or leave it "— not used —"). The **First row** column shows the file's first row so you can check. The style number column is required. The program guesses the matching the first time, and remembers it for the next file from that supplier.
5. Press the import button ("Import" with the number of rows). The screen shows the progress.
6. When it is done, it shows how many items are new, updated, had a price change, were refused, and are no longer listed.

The **Last imports** list shows each file, when it was imported, and its result. Under it, "Rows with a problem" lists the first 50 refused rows of the latest import with the reason (no style number, style number repeated, cost / MSRP / weight not a number, quantity not a whole number, image is not a web link).

If an import stops part way, the items before the stopping row were loaded and nothing after it. Only one import per supplier can run at a time.

## Rules to know
- Who can use this page: anyone with the permission "Supplier catalog (connect, import, look up)" — managers by default; the owner can give it to others.
- The catalog is never the store's stock. It does not show in the inventory list, sales or counts. Only **Add to inventory** or receiving creates a real piece.
- **Fill from Quality Gold** works one item at a time, only for a Quality Gold connection, and reads only the public page — never the dealer cost.
- A wrong number in a field is refused, not left blank: fix it and save again.
- A full-catalog import marks items the file did not list as no longer listed; it does not delete them.

## Common questions
**Why is there no cost after Fill from Quality Gold?** Quality Gold does not show the dealer cost without logging in. Type it from the book in **Your cost**.

**Why can't I add an item to inventory?** It has no cost. Press **Edit**, type **Your cost**, press **Save item**, then **Add to inventory**.

**How is the customer price figured?** Cost plus the **Markup over cost (%)** on the supplier account. Change the markup with **Edit** on the **Supplier account** card.

**Does adding a style number put it in stock?** No. **Save item** only adds it to the catalog. The store has the piece only after **Add to inventory** or receiving it.

**Quality Gold says it has no item with that style number — what now?** Check the number in the book. You can also type the item by hand and press **Save item**.

**What does "no longer listed" mean?** The supplier's last full catalog file did not include the item, so it is probably discontinued.

**Can I import an Excel file?** Yes — CSV, .xlsx or .xls.
