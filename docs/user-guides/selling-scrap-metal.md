<!-- summary: Selling the store's own scrap gold, silver or bullion to a refiner or a customer on the Sell metal page, priced at the store's sell rate over spot. -->
<!-- keywords: sell metal, scrap, sell scrap, refiner, refinery, melt, bullion, sell gold, metal sale, metal counter, vender metal, chatarra, oro de chatarra, refinería, fundir, vender oro, lingotes, venta de metal -->
<!-- pages: /buy/sell -->
<!-- permission: buys.sell_metal -->
# Selling scrap metal (Sell metal)

## What it is
**Sell metal** is where the store sells metal it owns, usually scrap gold or silver going to a refiner, or bullion going to a customer. It is rung up as a sale: it shows in the sales reports and on the register close (when a register is open), and an audit record is written. It is NOT a buy: no police-report record is written, because the store is selling, not acquiring.

To buy metal FROM a customer, use **Buy outright** instead (see the buying guide).

## How to get there
- Side menu: **System tools** → **Sell metal** (`/buy/sell`).
- In stores where buys are done on the **Buy gold (outright)** page, the top of that page has two tabs, **Buy** and **Sell**. **Sell** opens this page.

The page is for stores that have pawn or retail in Sol Jewelry Suite. A repair-only store does not have it.

## Sell metal step by step
1. Open **Sell metal**. A note at the top says whether a register is open: if one is, the sale is attached to it and shows on its close; if not, the sale is still recorded and shows in the sales summary, but not on any register close.
2. Under **Buyer**, pick a customer, or type the **Buyer / refiner name** (for example the refiner's company), or both. One of the two is required.
3. Fill in the first line under the metal lines:
   - **Description *** fills in by itself from the metal and purity (for example "Gold 14K scrap"). You may type your own.
   - Pick the **Metal** and the **Purity**.
   - Type the **Grams**.
   - The **Price *** fills in from the grams at the store's sell rate for that metal and purity. The line shows how it was figured (rate per gram = spot per gram × sell rate). You may type a different price to match what the refiner is paying; the grams stay.
   - To work the other way, switch to **Amount** and type the dollars: the grams fill in.
4. Press **Add line** for each more metal and purity (for example one line for 10K, one for 14K, one for sterling). **Remove** takes a line off.
5. To sell pieces that are already in inventory (for example forfeited or bought items in the safe), press **Add from inventory** and pick the piece. Its description, metal, purity and weight fill in, and the line shows "From inventory" with its SKU. Press **Unlink** if you added the wrong piece. When the sale is saved, those pieces are marked sold.
6. Under **Payment**, check **Total grams** and **Subtotal**.
7. **Tax rate (%)** starts at 0. Scrap sold to a refiner is normally tax-exempt; retail bullion may not be. Follow your state's rule. The **Tax** and **Total** update as you type.
8. Pick the **Payment method**: **Cash**, **Bank transfer**, **Mixed (cash + transfer)** or **Check**. For mixed, fill in the **Cash part** and the **Transfer part**; they must add up to the total to the cent.
9. Add **Notes** if needed (for example the refiner's lot number).
10. Press the gold button (it reads like "Sell 3 lines — $4,250.00").
11. The **Metal sale** page opens with **Sale completed**. Press **Print receipt** to print it. **Open in POS** opens the same sale in sale history (stores with retail). **New metal sale** starts another one; **Back to metal counter** returns to the form.

## Setting the sell rate
The price per gram is the spot price times the store's sell rate for that metal and purity. If no sell rate is set for a metal and purity, the line warns "No sell rate set" and prices at spot (100%). Sell rates are set on **Spot prices** (`/inventory/spot-prices`, side menu **System tools** → **Spot prices**). If there is no spot price for a metal, the line says **No spot price for this metal — enter the price by hand.**

## Rules to know
- Who can do it: anyone with the permission "Sell metal to refiners (Sell metal)". By default that is the owner, managers and pawn clerks.
- No police record is written for a metal sale.
- Only pieces that are available can be added from inventory. Consigned pieces, firearms on the gun log, pieces held for an online order, and deleted pieces are not offered, and the sale is refused if one is on it.
- Spot prices older than a day: the person ringing the sale must have the permission "Write a ticket with old metal prices" (managers by default) and tick the confirmation box. Without it the button stays gray.
- A metal sale counts as store money for the register that takes regular POS sales, not the pawn register.
- If the screen says the sale WAS saved but a piece from stock was not marked sold, do NOT enter the sale again. Have a manager check the sale and that piece in inventory.

## Common questions
**Does a metal sale go to LeadsOnline?** No. Only pawns and buys are reported. Selling the store's own metal is not.

**Do I have to pick a customer when selling to a refiner?** No. Typing the **Buyer / refiner name** is enough.

**Can I negotiate the price?** Yes. Type the price the refiner is paying in **Price *** on each line. The grams stay as typed.

**Why is the sale not on my register close?** No register that takes POS sales was open when it was saved. It is still recorded in the sales reports.

**Can a piece still in its buy hold be sold here?** No. Only available pieces are offered in **Add from inventory**; a held piece is not available until its hold ends.

**The button is gray. Why?** Every line needs grams and a price, the total must be more than zero, a mixed payment must match the total, and old spot prices need a confirmation.
