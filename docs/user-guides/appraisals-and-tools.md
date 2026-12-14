<!-- summary: Appraisals (writing, finalizing, printing and voiding a formal valuation) and System tools: the bench calculators (ring size, weight units, alloy, karat, mix lots, melt) and the spot prices link. -->
<!-- keywords: appraisal, appraise, valuation, insurance appraisal, appraisal certificate, replacement value, bench tools, calculator, ring size, weight units, pennyweight, troy ounce, alloy down, raise karat, mix lots, melt value, payout, spot prices, system tools, avalúo, tasación, valuación, certificado, valor de reemplazo, seguro, calculadora, talla de anillo, peso, quilates, aleación, fundición, precio del oro, herramientas -->
<!-- pages: /appraisals, /tools -->
<!-- permission: appraisals.use, tools.calculators -->
# Appraisals and System tools

## What it is
**Appraisals** are formal written valuations of an item, for insurance, an estate, a sale, a pawn intake, a collateral review or a customer's request. Each one gets its own number, can carry stones and photos, and prints as an appraisal certificate.

**Bench tools** are calculators for the bench and the counter: ring sizes, weight units, alloying gold down or up, mixing lots, and melt value. Nothing in the calculators writes to a ticket; you can only keep a list of your own calculations.

## How to get there
- Side menu: **System tools** → **Appraisals** (`/appraisals`). Press **New appraisal** to start one (`/appraisals/new`).
- Side menu: **System tools** → **Bench tools** (`/tools`).
- Side menu: **System tools** → **Spot prices** opens the metal prices page.

Each link only shows for people who have its permission (see Rules to know).

## Write a new appraisal
1. Open **Appraisals** and press **New appraisal**.
2. **Subject**: pick a customer under **Pick a customer (optional)**, or pick a piece of the store's stock under **Pick an inventory item (optional)**. Both may be left blank for an appraisal not tied to anyone. Picking an inventory item fills in the description, metal, purity and weight when those are still empty.
3. **Item**: type the **Item description** (required). Fill in the **Metal**, the purity (karats for gold, parts per thousand for silver, platinum and palladium) and the **Weight (g)**.
4. **Stones**: press **Add stone** for each stone and fill in what you know (count, type, cut, carat, color, clarity, whether it is certified, the lab and certificate number). **Remove** takes one off.
5. **Photos**: press **Add photos** and pick the pictures (front, back, detail, serial number). JPG, PNG, WEBP or HEIC.
6. **Valuation**: choose the **Purpose** (**Insurance**, **Estate**, **Sale**, **Pawn intake**, **Collateral review** or **Customer request**). Type the **Appraised value (USD)** (required, above zero). For insurance, also type the **Replacement value (USD)**. Optionally describe the **Valuation method** and add **Notes**.
7. **Validity**: **Valid from** starts as today; change it if needed. **Valid until (optional)** may be left empty (insurance appraisals usually expire after a year).
8. Press **Save as draft**. The appraisal's page opens with its number.

You are recorded as the appraiser of the appraisals you write.

## Finalize, print and void
On the appraisal's page (open it from the **Appraisals** list):
- **Finalize**: press it and confirm. Finalizing locks the headline figures. It is refused if there is no appraised value above zero or no **Valid from** date.
- **Print PDF**: shows once the appraisal is finalized. It opens the appraisal certificate (customer, item, photos, stones, valuation, a legal disclosure and signature lines) to print. The first print locks the appraisal for good: from then on its value, item, customer and dates can never change (it can still be voided).
- **Void**: press it, type the reason in **Void reason**, then press **Void** again. A voided appraisal stays in the list marked **Voided**; its page shows the reason. Whether a reason is required depends on the store's settings; a reason that is typed must be at least 10 characters.

While an appraisal is a **Draft** that has never been printed, you can add or remove stones (**Add stone**) and photos (**Add photo**, pick the kind of photo, then **Upload**) on its page. After it is finalized, stones and photos cannot be changed. The item, value and dates cannot be edited on the page after saving; if they are wrong, void the appraisal and write a new one.

## Find an appraisal
1. Open **Appraisals**.
2. Press a status to filter: **Draft**, **Finalized**, **Voided** or **All**. Draft, Finalized and Voided show how many there are.
3. Search by number, customer or item description and press **Search**, or pick a purpose in the list next to it. **Clear** removes the filters.
4. Press a row to open it.

## Bench tools (calculators)
Open **Bench tools** and pick a calculator at the top:
- **Ring size**: convert a ring size between US / Canada / Mexico, EU, Japan and the inside diameter in millimeters. Japan sizes are approximate.
- **Weight units**: convert between grams, pennyweight, troy ounces and everyday (avoirdupois) ounces. Bullion is priced in troy ounces, not everyday ounces.
- **Alloy down**: how much alloy to add to bring a lot of gold DOWN to a lower karat.
- **Raise karat**: how much pure (24K) gold to add to bring a lot UP to a higher karat.
- **Mix lots**: add several lots with their weight and karat (**Add lot**) and see the resulting karat, fineness and total weight.
- **Melt / payout**: pick the metal and purity and type the weight in grams. It shows the melt at spot, what the store pays (using the store's pay rate) and, if a sell rate is set, what the store sells at. It is the same number the buy counter would suggest.

Each calculator has a **How this is calculated** section showing the formula.

To keep a result, press **Keep this**. It goes into **Recent calculations** on the same page, newest first. Only you see your list. Press **Forget** on one to remove it.

If the metal prices are old, a warning shows at the top of the page; melt and payout numbers then use those old prices.

## Spot prices
The **Spot prices** link under **System tools** opens the store's metal prices page: the latest gold, silver, platinum and palladium prices and the store's pay and sell rates per metal and purity. These rates are what **Melt / payout** and the buy counter use. **Refresh now** on that page fetches new prices; it needs the permission "Refresh metal prices" (managers by default).

## Rules to know
- Appraisals need the permission "Appraisals". By default every staff role has it.
- Bench tools need the permission "Bench calculators"; the Spot prices page needs "Spot prices page". Both are on for every staff role by default. The owner can take them off a role.
- An appraisal goes Draft → Finalized → Voided. A finalized appraisal cannot go back to draft, and a voided one cannot be brought back.
- Printing a finalized appraisal locks it.
- The calculators never change a ticket, a price or inventory.

## Common questions
**Can I change the value on an appraisal after saving it?** No. Void it and write a new one.

**Why is there no Print PDF button?** The appraisal is still a draft. Press **Finalize** first.

**Finalize says a value is missing. What do I do?** The appraised value must be above zero. Void the draft and write it again with the value.

**Does an appraisal have to be for a customer?** No. The customer and the inventory item are both optional.

**Who sees my kept calculations?** Only you.

**Why does Melt / payout say there is no spot price?** No price is loaded for that metal yet. Open **Spot prices** and refresh, or ask a manager.
