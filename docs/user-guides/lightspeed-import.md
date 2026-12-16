<!-- summary: Import Lightspeed's sales history and move its open layaways into Sol Jewelry Suite: the file, the preview and its warnings, running it again, and what imported sales can and cannot do. -->
<!-- keywords: Lightspeed, import sales, sales history, import layaways, move layaways, CSV, sales export, re-import, imported sale, importar ventas, importar de Lightspeed, historial de ventas, apartados de Lightspeed, mover apartados, archivo CSV, venta importada -->
<!-- pages: /settings/import/sales, /pos/sales/import -->
<!-- module: retail -->
<!-- permission: inventory.import -->
# Import sales and layaways from Lightspeed

## What it is
Brings Lightspeed's sales history into Sol Jewelry Suite: every receipt with its lines and payments, as it was rung. Finished sales come in locked, for history and reports. Layaways still OPEN in Lightspeed move here and become live Sol Jewelry Suite layaways that the customer keeps paying here. You can run it again later with a newer file; it only adds what is new.

## How to get there
Side menu: **Settings** → **Data import** → under **Lightspeed Retail**, **Sales and layaways** (`/settings/import/sales`). The old address `/pos/sales/import` opens the same page.

## Before you start
Export the sales history from Lightspeed as a CSV file (it has the columns Date, Receipt Number, Line Type…). The whole history in one file is best.

## Import the file
1. Press **Choose CSV file** and pick the Lightspeed export.
2. Press **Preview**. Nothing is saved yet. A big file takes a moment.
3. Read the preview (below).
4. Press the button at the bottom. It says what it will do, for example "Import 1,234 sales", "Import 1,234 sales and move 12 layaways", "Move 12 layaways to Sol Jewelry Suite", "Update 5 layaways", or "Void 3 sales voided in Lightspeed".
5. Keep the page open while it says **Importing…**. A few years of sales take a minute or two.
6. **Sales imported** shows what was added. Press **View sale history**, **View layaways** (when layaways moved), or **Import another file**.

If it stops part way, the message says how many sales went in. Run it again with the same file: it continues where it stopped and never adds a receipt twice.

## The preview
The counts: **Sales to import**, **Completed**, **Finished layaways**, **Refunds**, **Voided**, **Already imported**, **Total of completed sales** and **Sales tax in them**. A few sample receipts are listed under them.

Warnings that may show:
- Sales imported before and voided in Lightspeed since — they will be voided here too.
- **Not imported yet (still open in Lightspeed)** — sales on account, parked sales, online orders waiting to ship or be picked up, and receipts in another state. They come in once they are finished in Lightspeed: import again later.
- Rows that could not be read — they are skipped.

### Receipts that look rung twice
If a Lightspeed receipt has the same total as a sale rung in Sol Jewelry Suite within 15 minutes, the preview lists both under "receipts look like a sale also rung in Sol Jewelry Suite", with a link to the Sol Jewelry Suite sale. A sale rung in both systems would count twice in the reports.
- **Leave these receipts out** is ticked: they are NOT imported. Open the Sol Jewelry Suite sale to compare.
- Untick it only if those really are two different sales. The preview reloads.

### Open layaways that move to Sol Jewelry Suite
Lightspeed layaways that are still open show in their own box, with **Still owed**, **Customers found in Sol Jewelry Suite**, **Customers to create** and **Paid in full (completed)**, and a row per layaway (receipt, opened, customer, total, paid, balance, final due).
- Each becomes a live Sol Jewelry Suite layaway: its items, what the customer already paid in Lightspeed (on the day they paid) and the balance they keep paying here.
- Its due dates follow the store's default layaway terms, counted from the day it was opened in Lightspeed.
- The customer: one linked by an earlier import, else the ONE Sol Jewelry Suite customer with that name, else a new customer made from the name only. If several Sol Jewelry Suite customers share the name, a new customer is made — merge it on the customer page if it is one of them. A new customer has only a name: add the phone and ID.
- A layaway already paid in full in Lightspeed comes in completed.
- **Stop automatic messages on these layaways (testing)** is ticked: no automatic reminders go out on the moved layaways until someone turns them back on (on each layaway's **Text messages** row).
- IMPORTANT: after moving them, take these layaway payments in Sol Jewelry Suite only, and close them in Lightspeed so no one pays twice.

## Running it again with a newer file
- Receipts already imported are skipped.
- Sales voided in Lightspeed since are voided here too — but never a sale that was returned here.
- Newly finished sales and newly opened-and-closed layaways come in.
- Layaways that moved earlier are brought up to date from Lightspeed, while you are still testing with both systems. The box lists **New payments**, **Amount**, **Paid off** and **Voided in Lightspeed**, and for each layaway **What happens**:
  - **Payments added** — payments taken in Lightspeed since the last import are added here;
  - **Paid off: completed** — paid off in Lightspeed, so it completes here;
  - **Cancelled (voided in Lightspeed)** — voided there, so the layaway is cancelled and its sale voided here;
  - **Nothing changed**.
- Differences are ONLY shown, never changed: **Total is different in Lightspeed: check it**, **A payment here is no longer in Lightspeed: check it**, **Has a payment taken in Sol Jewelry Suite: check it is not in Lightspeed too**, **Closed in Lightspeed with a balance left here: check it**. Fix those by hand.

## What an imported sale is
- It is LOCKED. It keeps its Lightspeed receipt number; a number Lightspeed used twice gets -2, -3.
- Its sale page says **Imported from Lightspeed: void it in Lightspeed (returns are done here)**. There is no **Void sale** button: void it in Lightspeed and import again.
- A RETURN of it is done here: open the sale and press **Issue return**. Its lines are not linked to inventory, so nothing goes back in stock. Its card was never charged through Sol Jewelry Suite, so a card refund cannot go back on the card here — refund it another way (for example **Other**, refunded outside Sol).
- It counts in the sales and sales tax reports.
- It NEVER counts in the register drawer — not the sales, not the Lightspeed payments added to a moved layaway.

## Moved layaways afterwards
- A moved layaway is a normal Sol Jewelry Suite layaway: take payments, cancel it, void a payment taken in Sol Jewelry Suite, return items — all here.
- The **Layaway list** shows its Lightspeed receipt number under the layaway number, and the layaway's own page shows it at the top, next to the sale number.
- A payment that came from Lightspeed cannot be voided here: void it in Lightspeed and import again.
- Layaways that were already finished in Lightspeed show on the **Layaway list** under **Completed** and **All**, tagged **Lightspeed**. They open as a sale.

## Rules to know
- Who can import: the permission "Import data" (managers and owners by default). Without it the page is not offered, and the import answers "Only an owner or manager can import sales."
- Only stores that sell (retail) have this import.
- The file must be Lightspeed's sales export. Another file is refused: "This is not a Lightspeed sales export…".
- Safe to run again: nothing is added twice.
- Imported money is never drawer cash.

## Common questions
**Will importing twice double my sales?** No. Receipts already imported are skipped.

**Some receipts are missing after the import. Why?** They were still open in Lightspeed (on account, parked, online orders waiting), or they matched a sale rung in Sol Jewelry Suite and **Leave these receipts out** was ticked. Finish them in Lightspeed and import again.

**How do I void an imported sale?** Void it in Lightspeed, then run the import again with a newer file.

**Can I return an item from an imported sale?** Yes, from the sale page with **Issue return**. Nothing goes back to stock, and the card part cannot be refunded to the card here.

**A customer paid a moved layaway in Lightspeed. What happens?** The next import adds that payment to the Sol Jewelry Suite layaway. It is not counted as drawer cash.

**Why doesn't the imported money show in my register close?** Imported sales and payments never count in the drawer.

**The moved layaway's customer has no phone or ID. Why?** A new customer is made from the name only. Add the phone and ID on the customer page, or merge it into the existing customer.
