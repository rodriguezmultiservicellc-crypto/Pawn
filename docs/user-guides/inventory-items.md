<!-- summary: The inventory list, adding an item, the item page, photos, stones and certificates, custom fields, spot price when added, tags, statuses, the buy hold, delete and restore. -->
<!-- keywords: inventory, stock, item, piece, SKU, tag, label, photo, picture, stones, certificate, GIA, IGI, grading report, custom fields, spot price when added, gold spot, silver spot, karat, purity, weight, grams, dwt, cost, list price, margin, melt, buy hold, held, sold, delete, restore, deleted items, inventario, mercancía, artículo, pieza, etiqueta, foto, piedras, certificado, campos propios, precio spot al agregarla, kilates, quilates, pureza, peso, gramos, costo, precio, margen, fundición, retención, apartado, borrar, eliminar, restaurar -->
<!-- pages: /inventory -->
# Inventory: the list and one item

## What it is
The inventory is everything the store owns and can sell: pieces bought from customers, forfeited pawns, new stock from vendors, consigned pieces and more. Every physical piece is its own record with its own SKU and tag. The list groups pieces that are the same item, so you see one row per item with how many are in stock.

## How to get there
Side menu: **Inventory** → **View inventory** (`/inventory`). To add an item by hand: **Inventory** → **New item** (`/inventory/new`).

## The list: one row per item
- By default the list shows **By item**: one row per item. Pieces count as the same item when they have the same brand and model, or the same description when there is no model.
- **Qty available** is how many pieces of that item are in stock right now (status Available).
- When more than one piece of an item matches your search, the row shows a small "N pieces" link under the SKU. Press it to see all of those pieces; press **Back to the list** to return.
- Press **Every piece** at the top to see one row per piece instead. Press **By item** to go back.
- Press any row to open that piece's page.
- A blue **Online** badge next to the status means the item is showing on the store's online store right now. A row per item shows it when any available piece of that item is there. No badge means it is not there: the online store is off, or the piece is not Available, has no list price, is held for an order, is a firearm, or has **Hide from public catalog** ticked.

The columns are **SKU**, **Legacy code** (the code from the old system), **Description**, **Karat / weight**, **Category**, **Source**, **Status**, **Qty available** and **List price**. A plated or filled piece shows a warning badge next to its description because it is not solid metal.

## Search and filters
1. Type in the search box: a SKU, a legacy code, a karat (14k), a weight (2.4g) or any words from the description, then press **Search**.
2. If you scan a tag (or type one exact code with no spaces) and it matches a record, the program opens that record directly — the item, or a pawn ticket or repair ticket with that code. Anything else is searched as words.
3. Use the drop-downs to filter by **Status**, **Source**, **Category**, **Condition** and **Coating**. **Any coating (not solid)** shows every plated, filled, vermeil or PVD piece.
4. Press **Needs tag** to see only Available or Held pieces whose tag was never printed.
   When the store uses RFID, **Needs RFID tag** lists the Available or Held pieces with no RFID tag (one row per piece), a tagged piece shows a small **RFID** mark next to its SKU, and reading an RFID tag in the search box opens its piece. **Tag pieces** at the top links tags in bulk. See the RFID tags guide.
5. Press **Online** to see only the items that are showing on the online store right now. Press it again to see everything. The button is there only when the store has at least one item online. It works with the search and the other filters, by item and by piece.
6. Press **Clear** to remove the search and every filter.

## Add a new item
1. Side menu: **Inventory** → **New item**.
2. **Description** is required. Leave **SKU** blank and the program gives the next number for this store.
3. Pick the **Category**, and fill **Brand**, **Model**, **Serial number**, **Condition** and **Size / Length** when they apply.
4. In **Metal**, pick the metal. The purity field follows the metal:
   - Gold shows **Karat** (1K to 24K).
   - Silver, platinum and palladium show **Purity** in parts per thousand (sterling is 925). Picking silver fills 925 and platinum fills 950; you can change it.
   - Base metals (steel, tungsten, titanium…) have no purity field.
5. Type the weight in **Weight (g)** or **Weight (dwt)** — typing one fills the other.
6. If the piece is plated or filled, set **Coating**. A coated piece is left out of every melt value.
7. Under **Pricing**, **Cost basis** is required (what the store paid). Fill **List price**. **Suggest price** fills the list price from the cost and the store's target margin (set in Settings).
8. Under **Sourcing**, pick the **Source** (Bought, Pawn forfeit, Consigned, New stock, Repair excess, Abandoned repair), the **Vendor**, **Acquired on** and **Acquired cost**. **Held until** is the end of the hold for a piece bought from a customer.
9. Under **Location & status**, pick the **Location** (Case, Safe, Vault, Display, Workshop, Off-site, Transfer), the **Shelf / tray** and the **Status**. When the store has a floor plan, **Shelf / tray** is a list of the trays of that Location (pick **Other…** to type a place that is not on the drawing) — see the floor plan guide.
10. Under **Custom fields**, press **Add field** for anything else you want to keep about the piece: type a **Label** (for example Collection or Ring style) and its **Value**. Labels already used on other pieces of the store are offered as you type. Up to 20 per piece, staff only.
11. Under **Staff only**: **Notes**, **Staff memo** (never shown to customers), **Tags** (press Enter after each word), **Hide from public catalog** (keeps it off the online store) and **Live sale: layaway OK** (a live sale winner may put this piece on layaway).
12. Press **Create item**. The item page opens and asks "Item saved. Print its tag now?" — press **Print tag**, or **Not now**.

Photos and stones are added on the item page after it is created.

A firearm cannot be created here. Firearms come into inventory through a buy, a forfeited pawn or a transfer, because they must be on the gun log.

## The item page
Open a row from the list. At the top: the description, the SKU, the status, and chips for an **Online store** link (only when the online store really shows the piece), a consigned piece, or a piece imported from another system. The buttons are **Print tag**, **More** (holds **Delete**) and **Save changes**.

- **Description** card: two tabs. **Details** has the description, category, condition, size, brand, model, serial number, SKU (cannot be changed) and legacy code. **Online store** holds the **Online store description**: a longer text shown only on this piece's page in the online store (up to 5,000 characters). Tags, receipts and the register keep the short description.
- **Metal & stones** card: metal, purity, weights, coating, finish, and the stones table.
- **Sourcing** card: source, vendor, acquired date, held until. A gold piece (gold, rose gold, white gold) also shows **Gold spot when added** and a silver piece **Silver spot when added**: the spot market price per troy ounce of the pure metal on the day the piece was added to Sol, with the time of that price. Sol saves it by itself; nobody can change it. Other metals keep nothing.
- **Custom fields** card: your own label and value boxes (see Add a new item). **Add field** adds one, the X removes one; press **Save changes** to keep them.
- **Pricing** card (right side): **List price**, **Cost**, **Sale price**, **Wholesale price**, and **Margin at list** — the list price minus the cost, in dollars and percent (red when the list price is under the cost).
  - When the list price is under the piece's full melt value, a warning says "Below melt" and by how much.
  - **Estimated melt value** shows the **Full melt (100%)**, what **You pay** at the store's pay rate, today's spot of the pure metal (24K for gold) per troy ounce and per gram — the same basis as the spot when added, so the two can be compared — and the spot per gram at the piece's purity, with when the price was last fetched. It shows only for a solid precious-metal piece with a purity and a weight.
- **Location & status** card: status, location, shelf / tray.
- **Selling channels** card: **Hide from public catalog**, **Live sale: layaway OK**, the **TikTok link** and **Instagram link** of a post showing the piece, and the eBay row.
- **Staff only** card: notes, staff memo, tags.

Change what you need and press **Save changes**.

## Photos
On the item page, in **Photos**:
1. Press **Add photo** and pick a picture (a phone photo is shrunk and converted automatically).
2. Drag a thumbnail (mouse or finger) to change the order, or drop it on the large photo to make it the main one. The first photo is the main photo and has a gold border.
3. The star on a thumbnail makes it the main photo; the X removes it.
4. Press the large photo to open the viewer, where you can also make a photo the main one, remove it or replace it.

## Stones
In the **Metal & stones** card, fill **Count**, **Type**, **Cut**, **Carat**, **Color** and **Clarity** (tick **Total carat (across the row)** when the carat is for all the stones in the row) and press **Add stone**. **Remove** takes a stone row off.

A stone with a grading report (a diamond certificate):
1. Press **Add certificate** under the stone fields.
2. Fill **Lab** (GIA, IGI, AGS… or type another), **Certificate #** and **Certificate details** (shape, measurements, carat, color, clarity, cut, polish, symmetry, fluorescence — whatever the report says).
3. Press **Add stone**.

To add or fix a certificate on a stone already on the piece, press **Edit** on its row, change what you need and press **Save stone** (**Cancel** leaves it as it was). The certificate shows under the stone's row. It is staff only: never on the online store or a channel.

## RFID tag
When the store uses RFID, the item page has an RFID tag box: **Link RFID tag** reads a tag and links it to the piece; **Replace** puts a new tag on; **Remove** takes it off. A linked tag is always shown, even while RFID is turned off. A sold or scrapped piece cannot get a tag. See the RFID tags guide.

## Print tags
- One piece: on the item page press **Print tag** and pick the tag layout or printer.
- Several pieces: on the list, tick the boxes on the left (or the box at the top for the whole page), then press the "Print tags (N)" button. Up to 200 tags per print. **Clear selection** unticks everything.
- A printed tag is recorded, so the piece no longer shows under **Needs tag**.
- What number the tag shows depends on its tag layout: a layout set to **Number only (000123) — fits small tags** prints the short item number (003384 instead of EAR-AU-003384); a layout set to **Full code (EAR-AU-000123)** prints the whole SKU. When the layout ticks **Legacy code instead of the number (when the piece has one)**, a piece with a code from the old system prints that code instead. A piece whose SKU was typed by hand always prints its SKU. The layouts are set in Settings > Tags (see the store setup guide). Typing or scanning the short number in a search box finds the piece.

**The number on my tags is too small or too long. Can I change it?** Yes, in Settings > Tags: choose **Number only (000123) — fits small tags** for the layout, and on a DYMO raise **Number size (pt)**.

## Statuses
- **Available** — in stock, can be sold.
- **Held** — not sellable now, for example still in its buy hold or on a layaway.
- **Sold** — sold.
- **Scrapped** — scrapped.
- **Transferred** — part of a transfer to another store; the piece is locked and cannot be edited until the other store accepts or rejects it.
- **Returned** — returned.
- **Used in repair** — used as a part on a repair ticket. The page names the ticket. Only removing the part from the ticket puts it back in stock; you cannot change this status on the item.

## The buy hold
A piece bought from a customer comes in **Held** with a **Held until** date (the hold period comes from the store's state rules). While the hold lasts, saving the item keeps its source, status and hold date no matter what is typed, so it cannot be sold early. Once the date arrives, the program releases it to Available on its own.

## Delete an item and restore it
Deleting needs the permission "Delete and restore stock" (owners, chain admins and managers by default).
1. Open the item, press **More** → **Delete**.
2. Pick a reason: **Entered by mistake**, **Damaged**, **Lost or stolen**, **Scrapped outside the app** or **Other** (Other needs a note).
3. Press **Delete**. The piece leaves the list and every count. Nothing is erased; who deleted it, when and why are kept.

The program refuses to delete a piece that is:
- sold, or used as a part on a repair ticket (the Delete button is greyed out),
- in a transfer to another store,
- held for an online or live order (release the order first),
- on an active layaway (cancel the layaway first),
- consigned (return it to the consignor instead),
- still in its buy hold,
- a firearm on the gun log.

To bring one back: on the list press **Deleted** (top right; only people with the permission see it). The **Deleted items** list shows who deleted each piece, when and why. Press **Restore**. A firearm is never restored here — only through the gun log. A piece that came on a voided receipt is not restored either.

## Rules to know
- Every staff member can open the list, add an item and edit an item. Deleting and restoring needs "Delete and restore stock".
- The SKU cannot be changed after the item is created.
- A firearm stays a firearm: its category cannot be changed, and nothing else can become a firearm on the item page.
- The spot price when added is kept only for gold and silver pieces. A piece brought in from another system (Lightspeed, Shopify, WooCommerce) keeps the spot price of the day it was imported into Sol.
- Melt values use the store's spot prices and pay rate; a plated or filled piece never gets one.

## Common questions
**Tags will not print: it says Chrome is not letting Sol reach the printer app. What do I do?** Chrome must allow this Sol address to talk to DYMO Connect (or Zebra Browser Print) on this computer. Click the icon at the left of the address bar, open Site settings, set Local network access to Allow, reload, and try again. Chrome asks this once per address: after Sol's address changes, allow it again and pick the printer again in Settings > Tags. To fix it for good on that computer (and set up the NFC reader too), press **Download the computer setup (Windows)** in the **RFID** card of Settings > Tags, unzip it and double-click "Set up this computer"; Windows asks for administrator once, then close every Chrome window and open Chrome again.

**Tags will not print: it says Sol could not reach DYMO Connect. What do I do?** Print from the computer the DYMO is plugged into: each computer prints to its own DYMO. On that computer, run "Set up this computer" (see the question above). It starts DYMO Connect, makes it start with Windows, lets Chrome and Edge reach it, and saves a file named "Sol DYMO check" on the Desktop that says what is wrong: DYMO Connect not installed, its certificate not trusted, or no LabelWriter plugged in. Then close every browser window, open it again and print a test tag in Settings > Tags.

**Why does an item show Qty available 0 but still appear?** The list shows items that match your filters even when none of their pieces are in stock (for example, all sold). Filter **Status** to **Available** to see only what is in stock.

**Why can't I change the status of a bought piece?** It is still in its buy hold. The program keeps it Held until the hold date arrives.

**Where do I add photos to a new item?** Create the item first, then add photos on its page.

**How do I see each piece separately?** Press **Every piece** at the top of the list, or press the "N pieces" link on a row.

**Can I change the spot price saved when the piece was added?** No. Sol saves it when the piece is added. If you change the metal between gold and silver, Sol takes the other metal's spot price of that same day.

**Can I undo a delete?** Yes, a manager or owner can press **Restore** under **Deleted** — except for a firearm or a piece from a voided receipt.
