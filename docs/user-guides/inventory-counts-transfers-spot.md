<!-- summary: Stock counts and vault audits, moving stock between stores of a chain, the metal spot prices page, and consignment (consignors, floor price, paying a consignor out). -->
<!-- keywords: count, stock count, inventory count, vault audit, scan, missing item, shrinkage, transfer, move stock, other store, spot price, gold price, melt, pay rate, sell rate, refresh prices, consignment, consignor, payout, floor price, conteo, inventario, auditoría de bóveda, faltante, transferencia, traspaso, otra tienda, precio del oro, precio spot, fundición, consignación, consignador, pago al consignador, precio mínimo -->
<!-- pages: /inventory/counts, /inventory/transfers, /inventory/spot-prices, /consignors -->
<!-- permission: inventory.count, inventory.transfer, tools.spot_prices, inventory.consignment -->
# Stock counts, transfers, spot prices and consignment

## What it is
Four inventory tools in one guide. **Counts** lets you scan a case or the pawn vault and see what is missing or out of place. **Transfers** moves pieces to another store of the same chain. **Spot prices** shows the metal prices every melt value is figured from, and the rates your shop pays and charges against them. **Consignors** tracks goods the shop sells for someone else and what the shop owes them.

## How to get there
- Side menu: **Inventory** → **Counts** (`/inventory/counts`).
- Side menu: **Inventory** → **Transfers** (`/inventory/transfers`). This link shows only at a store that is a branch of a chain.
- Side menu: **System tools** → **Spot prices** (`/inventory/spot-prices`). Only for stores with pawn or retail turned on.
- Side menu: **Inventory** → **Consignors** (`/consignors`). Shows only when consignment is turned on for the store.

## Count a case (stock count)
1. Open **Counts**. Under **Start a count**, pick **Case count**.
2. Choose the **Location**. If you only want part of it, fill **Shelf / tray (optional)** (for example "Case 3, tray B") and/or pick a **Category** (or leave **All categories**). When the store has a floor plan, a tray can also be counted straight from **Floor plan** (**Count this tray**) — see the floor plan guide.
3. Add a **Note (optional)**, such as "Opening count", and press **Start count**.
4. The count opens. Click in the scan box ("Scan or type a code, then Enter") and scan each tag. A barcode scanner types the code and presses Enter for you; you can also type a code and press Enter. Keep the box selected while you scan.
5. Each scan shows a result: **Found**, **Already scanned**, **Not expected here** or **Unknown code**. A beep plays; turn it off with **Sound**.
6. The right side lists **Not yet seen** (what is still missing) and **Recent scans**. Press **Refresh** to update the list.
7. When you are done, read **Review and close** — it shows what will be recorded. Press **Close count** and confirm. What is listed is recorded and cannot be edited afterwards.
8. To throw a count away instead, press **Cancel count**. Nothing is reported.

RFID tags: when the store uses RFID, read a piece's tag into the same scan box (the NFC reader reads one tag at a time). A piece read by barcode and by its tag counts once. A tag that no longer names a piece (the piece was sold, redeemed or the tag removed) shows as not expected, and a tag nobody linked as an unknown tag. Reading a tag also works in the scan box of a new transfer. See the RFID tags guide.

A case count expects every available piece in that location (and shelf / category, if you picked them). A piece that is sold, put on hold or moved while you count is shown as **Sold, redeemed or moved during the count**, not as missing.

## Vault audit (pawn stores)
1. Open **Counts**, pick **Vault audit** and press **Start count**. (This choice appears only when the store has pawn turned on.)
2. Scan the tags on the pledged items. The audit expects every item pledged on an active loan.
3. A pledged item that was not found shows as **Pledged item missing**. Each one needs a **Note (required)** — where it is and who was told — before the audit can close.
4. Press **Close count**. Managers then see an alert on the Counts page until every missing pledge is settled.

## Settle the differences after a count
1. Open the closed count. **Result** shows Expected, Seen, Missing, Not expected and the missing value at cost.
2. Under **Exceptions**, each problem has a choice: **Found**, **Write off** or **Explained**. Pick one, type a note, and press **Save**.
3. **Write off** and **Explained** need a note, and so does every missing pledged item.

Settling a difference records the decision and who made it. It does not change the item itself — if a piece really is gone, fix the item on its own page.

## Send stock to another store (transfer)
1. Open **Transfers** and press **New transfer**.
2. Pick the **Destination shop** — only stores of your own chain are offered.
3. Under **Select items to transfer**, tick the pieces, or scan their tags in the scan box to tick them. Only pieces available in this store are listed.
4. Add **Notes** for the receiving store if you want, then press the send button ("Send transfer" with the number of pieces).
5. The transfer is **Pending**. The pieces stay at your store, locked as transferring: they cannot be sold until the other store answers.
6. While it is still pending you can open it and press **Cancel transfer** — the pieces go back on your floor.

## Receive a transfer
1. Open **Transfers**. Use **Incoming** / **Outgoing** and the status filters (**Pending**, **Accepted**, **Rejected**, **Cancelled**) to find it.
2. Open the transfer. Before accepting, you can press **Check by scan** and scan the box: anything missing or not on the transfer is listed. Use **Continue scan check** to go back to a check you started.
3. Press **Accept transfer** and confirm. The pieces move into your store as available.
4. Or press **Reject transfer**, type the **Reason for rejection** (at least 10 characters; the sending store sees it) and press **Submit rejection**. The pieces go back on the sending store's floor.

## Spot prices
1. Open **Spot prices** (the page is titled **Bullion spot prices**). Each card shows a metal and purity, the **Spot** price per gram and per ounce, and what **You pay** and **You sell** after your rates. The **24h price trend** is under the cards.
2. Prices update on their own on a schedule. To pull a new price now, press **Refresh now**. **Refresh history** lists every scheduled and manual refresh, and which ones failed.
3. Under **Pay and sell rates**, set per metal and purity (changing a rate needs the permission "Change the metal pay and sell rates", managers by default; everyone else sees the rates but cannot change them):
   - **Pay rate (%)** — the share of spot the shop pays a seller (100 = full spot).
   - **Sell rate (%)** — the share of spot charged when selling scrap or bullion. Blank (**Clear**) means not set; the sell counter then uses spot and says so.
4. Use **Hide this card** to hide a card you do not use on your screen, and **Show all** to bring them back. This only changes your own browser.
5. Owners also see **Dashboard display percent**: the dashboard's metal widget shows spot times this percent. It is display only — buy, sell and melt prices use the rates above.

What uses these prices: every melt value in the app — the metal value on pawn tickets and buys, the suggested loan, and the buy and sell-metal counters, which fill prices from your pay and sell rates.

When prices are old: if the newest price is more than a day old, pawn tickets, buys and metal sales that price metal show a warning. Writing one anyway needs someone allowed to confirm it, who ticks **I confirm issuing at a stale spot price**. Better: ask a manager to press **Refresh now** first.

## Consignment
Consignment is turned on in **Settings** → **Consignment** (**Enable consignment**). When it is off, the Consignors page and the consignment fields on inventory hide — but pieces already on consignment keep counting what is owed.

### Add a consignor
1. Open **Consignors** and press **New consignor**.
2. Pick the **Customer** (a consignor is always an existing customer record), and optionally a **Business name (optional)**.
3. Set the **Shop commission (%)** — what the shop keeps when an item sells — and the **Default payout method**. Press **Create consignor**.

### Take in a consigned piece
1. Add the item like any new item, and set **Source** to **Consigned**.
2. In the **Consignment** section pick the **Consignor**, check the **Shop commission (%)**, and fill **Floor price** (the lowest the piece may sell for) and **Agreement ends** if there is an end date.
3. Each piece keeps the commission it came in with. Changing the consignor's terms later never re-prices pieces already on the floor.

### Pay a consignor out
1. Open the consignor. The page shows **Owed to consignor** (or **Consignor owes the shop**), what is on the floor, the **Payable ledger** and past **Payouts**.
2. Press the pay out button ("Pay out" with the amount). In **Pay out consignor**, pick the **Payout method**, add a **Reference (optional)** such as a check number, and press **Record payout**.
3. The payout settles everything unpaid in one payment. Those lines are marked paid and cannot be paid twice.

### Give a piece back unsold
On the consignor's page, under **Items on the floor**, press **Return to consignor** next to the piece. It leaves the floor and nothing is owed either way.

## Rules to know
- **Counts**: starting, scanning and closing a count needs the permission "Count stock" (managers and pawn clerks by default). Settling the differences needs "Settle a stock count" (managers by default). Owners can do both.
- A closed count cannot be edited. A cancelled count records nothing.
- **Transfers**: need "Transfer stock between stores" (managers and pawn clerks by default). Only between stores of the same chain. Only the sending store can cancel, only the receiving store can accept or reject, and only while the transfer is pending.
- **Spot prices**: opening the page is "Spot prices page" (every role by default). **Refresh now** needs "Refresh metal prices" (managers by default). Writing a ticket on old prices needs "Write a ticket with old metal prices" (managers by default).
- **Consignment**: adding consignors, editing their terms and paying them out need "Manage consignors and pay them" (managers by default). The **Return to consignor** button shows only to people with "Manage consignors and pay them", and returning the piece also needs "Consigned items" (managers and pawn clerks by default).
- The register refuses to sell a consigned piece below its **Floor price**, discounts included.
- If a sale of a consigned piece is returned or voided after the consignor was paid, their balance can go negative; the next sale nets it off.
- A piece on an active layaway, or already sold, cannot go back to the consignor.

## Common questions
**Why don't I see Transfers in my menu?** It only shows at a store that is a branch of a chain. A single store has no other store to send to.

**I scanned a piece and it says Not expected here. What do I do?** The piece belongs to another location, shelf or category, or is on hold or sold. Finish the count; it is listed under **Exceptions** with the reason, and a manager settles it.

**Does Write off delete the item?** No. It only records the decision on the count. Change or delete the item from its own page if needed.

**Can I cancel a transfer after the other store accepted it?** No. Once accepted the pieces belong to the other store; they would have to send them back with a new transfer.

**Why is Refresh now missing?** Your role does not have "Refresh metal prices". Prices still update on their own.

**Does changing a consignor's commission change pieces already in the case?** No. Each piece keeps the rate it came in under.

**Where can I see counts over a period?** The **Counts and shrinkage** report (`/reports/counts`) lists closed counts, what went missing and what was written off.
