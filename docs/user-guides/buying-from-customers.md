<!-- summary: Buying items outright from a customer: picking the seller, entering items, photos and prices, paying the seller, the buy ticket number, the hold before resale, and printing. -->
<!-- keywords: buy, buy outright, purchase, buy gold, gold buying, buy ticket, BT number, hold period, seller, payout, purchase form, transaction form, comprar, compra, compra de oro, comprar oro, boleta de compra, vendedor, retención, pago al vendedor -->
<!-- pages: /buy -->
<!-- module: pawn -->
<!-- permission: buys.write -->
# Buying items from customers

## What it is
A buy is when the store pays a customer for an item and the item becomes the store's. Every buy is recorded for the police the moment it is saved, the items go into inventory as held, and they can only be sold after the store's hold period ends.

There are two screens, and the store does not choose between them: the store's state decides. In a state where a buy is written on the pawnbroker transaction form, the buy is done on the New pawn ticket screen with **Buy outright** selected. In other states it is done on the **Buy gold (outright)** page. The side menu link is the same in both cases.

## How to get there
- Side menu: **Pawns** → **Buy outright**. In a state that writes buys on the transaction form, this opens the New pawn ticket screen with **Buy outright** already selected. Otherwise it opens the **Buy gold (outright)** page (`/buy/new`).
- On the New pawn ticket screen (`/pawn/new`) you can also switch between **Pawn loan** and **Buy outright** with the buttons at the top left.
- The list of every buy: side menu **Pawns** → **Buys** (`/buy`). Press **New buy** there to start one.

Buying only shows for stores that have the pawn part of Sol Jewelry Suite turned on.

## Before you start
- The register (drawer) that takes buys must be open. If it is closed, the buy is refused with the message "Open the {name} register first." Open that register on POS first.
- The seller must be a customer in this store's records, with a complete record. If anything the law requires is missing (name, address, date of birth, description, ID type, ID number, issuing state, ID expiry and so on), a yellow **Customer record incomplete** box appears under the customer. Press **Complete customer record** and fill in only what is missing. An ID that has no expiry date, or has expired, counts as missing: take a new ID.

## Buy on the transaction form (states that write buys on the form)
1. Side menu **Pawns** → **Buy outright**. The New pawn ticket screen opens with **Buy outright** selected.
2. Under **Customer**, search for the seller, or scan the driver's license, or press **New customer** to add them.
3. Look at the boxes under the customer: the record-incomplete box, the Do Not Buy check, and any customer alert. Deal with them before going on (see Rules to know).
4. Under **Items bought**, press the button for the kind of item. A popup opens with its steps (**Photos**, **Item**, **Stones**).
5. Take or add the photos, fill in the item (metal, purity, weight, description) and the **Price paid** for that item. Press **Next** to move between steps.
6. Press **Add item** to put it on the purchase. Repeat for every item. To change one, press **Edit** on its row; to take one off, press **Remove**.
7. In the bottom box, pick how the seller is paid in the **Method** list (see "Paying the seller").
8. Check the **Paid to the seller** total. The box also shows how long the items are held and until which date.
9. Press **Complete purchase**.
10. The buy's page opens and asks to print. Press **Print transaction form**. The seller signs the printed form and keeps the customer copy. For a Spanish-speaking seller, **Spanish copy** prints a courtesy translation (the signed English form is the legal one).

On this screen there is no signature upload and no "Continue on another device": a purchase cannot be saved as a draft. The seller signs the printed form.

## Buy on the Buy gold (outright) page (other states)
1. Side menu **Pawns** → **Buy outright**. The page shows the store's **Hold period** at the top.
2. Under **Customer**, pick the seller (or press **+ New** to add one).
3. For each item fill in **Description *** (required), **Category**, **Serial / engraving**, **Metal**, the purity, **Weight (g)**, **Coating**, and add a **Photo**.
4. The **Payout *** fills in from the weight and the store's pay rate for that metal and purity. You may type a different payout to negotiate. Switch **Enter by** to **Amount** to type the dollars and see how many grams that is.
5. A plated, filled or other coated piece has no melt value: type its payout yourself.
6. Press **Add item** for another item (up to 20). **Remove** takes one off.
7. Under **Payout**, check **Total melt**, **Total grams** and **Total payout**, and pick the **Method**.
8. Add **Notes** if needed.
9. Press the gold button at the bottom (it reads like "Buy 2 items — $350.00").
10. The buy's page opens and asks to print. Press **Print** for the receipt the seller signs, or **Later**.

## Paying the seller
The **Method** list offers **Cash**, **Bank transfer**, **Mixed (cash + transfer)**, **Check**, **Card (terminal)**, **Other**, and **Store credit** when the store has store credit turned on.
- **Mixed (cash + transfer)** asks for the **Cash part** and the **Transfer part**. They must add up to the total to the cent, or the buy cannot be saved.
- **Store credit** pays the seller in credit at this store instead of cash. The credit goes on the customer's account right away.
- A cash payout is counted as cash out of the drawer that takes buys, and shows on that register's close.

## The buy ticket number
Sol Jewelry Suite gives every buy its own ticket number, starting with BT- (for example BT-021668). You never type it. It shows on the buy's page, on the printed form, in the **Buys** list and in the police report. Older buys made before these numbers may show none. The owner or a manager sets where the numbers continue on Settings → Ticket numbers (`/settings/ticket-numbers`).

## The hold before resale
Each bought item goes into inventory as held, not for sale. How many days it is held comes from the store's state, and the store may set a longer hold on Settings → Compliance (`/settings/compliance`) under **Buy-outright hold (days)**. It can never be set shorter than the state's minimum. When the hold ends, the item becomes available for sale on its own. Nobody can release it early, and a purchase hold cannot be shortened. The buy's page shows the date each item's hold ends.

## Find or reprint a buy
1. Side menu **Pawns** → **Buys**.
2. Search by ticket number or customer name, then press **Search**.
3. Open the buy. Press **Print** (or **Print transaction form**) to print it again. Press an item's SKU to open it in inventory.

## Rules to know
- Who can buy: anyone with the permission "Buy from customers". By default that is the owner, managers and pawn clerks.
- Every buy writes a police-report record at the moment it is saved, with the customer and items as they were then. Nothing extra needs to be done for the police record; it is sent to LeadsOnline with the other tickets.
- Do Not Buy: when the seller is picked, Sol Jewelry Suite checks the LeadsOnline Do Not Buy list. If the seller is **On the LeadsOnline Do Not Buy list**, do not take the item and call the agency: the buy will be refused. If LeadsOnline cannot be reached, the buy can still be written and this is noted in the audit log.
- Customer alerts: if the seller has an alert that blocks buys (or is banned), the buy is refused until someone allowed to override it approves it on the alert popup.
- Metal prices older than a day: a buy priced on old spot prices needs a confirmation from someone with the permission "Write a ticket with old metal prices".
- Purity follows the metal: karats for gold, parts per thousand for silver, platinum and palladium (for example 925). A purity the metal cannot have stops the buy.
- In a state that writes buys on the transaction form, the **Buy gold (outright)** page will not save a buy; it sends you to New pawn ticket.

## Common questions
**The buy button is gray. Why?** On the transaction form: pick a customer and add at least one item with a price paid, and check every item filled by voice. With a mixed payment, the cash and transfer parts must match the total. On the **Buy gold (outright)** page it also stays gray while a purity does not fit the metal, or while metal prices older than a day wait for a confirmation.

**It says the register is closed. What do I do?** Open the register named in the message (the one that takes buys), then save the buy again.

**Can I sell a bought item right away?** No. It stays held until the hold period ends, then it becomes available on its own.

**Can I fix a mistake on a saved buy?** Not on the buy screen. The police record is written once and does not change. Ask a manager.

**Do I need to report the buy to the police myself?** No. Sol Jewelry Suite records it and sends it to LeadsOnline. See the police reporting guide.

**Can the seller be paid partly in cash and partly by transfer?** Yes, choose **Mixed (cash + transfer)** and enter both parts.
