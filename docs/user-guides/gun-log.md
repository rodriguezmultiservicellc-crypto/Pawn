<!-- summary: The gun log: what is written on its own, the Form 4473 and NICS check before a firearm leaves, the buyer check-in link, transfers in and out, and corrections. -->
<!-- keywords: gun log, firearms, FFL, A&D book, acquisition and disposition, 4473, NICS, background check, gun, pistol, rifle, shotgun, transfer in, transfer out, buyer check-in, check-in link, 4473 by email, buyer details before the visit, QR code for the buyer, libro de armas, registro previo, enlace para el comprador, datos del comprador, armas de fuego, arma, pistola, rifle, escopeta, verificación de antecedentes, transferencia -->
<!-- pages: /ffl, /customers -->
<!-- module: firearms -->
<!-- permission: pawn.firearms -->
# The gun log (firearms book)

## What it is
The **Gun log** is the store's firearms acquisition and disposition record: one line per firearm, showing where it came from and where it went. Sol Jewelry Suite writes it from the counter as things happen; nobody types lines into it by hand. Lines are never deleted, and a correction keeps the old value and the reason.

It only exists in stores that have firearms turned on in Sol Jewelry Suite.

IMPORTANT: Sol Jewelry Suite keeps the record, but the store is responsible for its own federal and state firearm duties. Confirm what your license requires with the ATF or the store's lawyer before relying on this book.

## How to get there
Side menu: **FFL** → **Gun log** (`/ffl`). The same group has **Transfer in** and **Transfer out**.

## What gets written on its own
- A pawn of an item filed under the Firearms category adds a line (acquired by pawn), linked to the pawn ticket.
- A purchase of an item filed under the Firearms category adds a line (acquired by purchase). A firearm bought needs the customer who sold it.
- A forfeited firearm stays on its same line and goes into stock.
- A redemption closes the line once the redemption check is on the ticket (see below).
- A sale closes the line, with the buyer and the Form 4473 and NICS numbers.
- A transfer in adds a line; a transfer out closes it.
- Voiding a pawn ticket marks its firearm line **Void** ("Pawn ticket voided").

When a pawn ticket has a firearm, the New pawn ticket screen warns before issuing it: tell the customer that to take the firearm out they must fill out ATF Form 4473 and pass a background check (NICS) at pickup, that only the person on the ticket can take it out, and that a denied check means the firearm cannot be released. Press **Customer was told — issue ticket** to go on, or **Go back**.

## Read the gun log
1. Open **FFL** → **Gun log**.
2. Type a serial, maker, model or name in **Search**.
3. Choose **On hand** (firearms still here) or **All lines**, and press **Show**.
4. Each line shows the **Firearm** (maker, model, type, caliber, importer, serial), **Acquired** (date, how, from whom, and a **Pawn ticket** link when it came from a pawn) and **Disposed** (date, how, to whom, the 4473 and NICS numbers), or **On hand**. **In stock** opens the firearm's inventory page.
5. The CSV and PDF buttons at the top download the lines shown.

The store's **FFL number**, **License type** and **Expires** date are at the top. Only the owner can enter or change them, with **Save license**.

## Redeem a pawned firearm
A firearm cannot be redeemed until the pledgor's background check is recorded on the OPEN ticket.
1. Open the pawn ticket. The **Firearms on the gun log** box lists each firearm on it.
2. The customer fills out Form 4473 and the NICS check is run. Hand the firearm over only after NICS says proceed.
3. Type the **Form 4473 number** and the **NICS transaction number**, and press **Record 4473 and NICS**.
4. The box then says the numbers are recorded and the ticket can be redeemed. Take the payoff as usual. The gun log records the release.

Until the check is recorded, a payment that would close the ticket, and Redeem, are refused. Only the person on the pawn ticket can take the firearm out. A ticket with a firearm is paid off in the store, not online.

## Sell a firearm from stock
A firearm cannot be sold to a walk-in. The buyer's Form 4473 and NICS number come first.
1. Open the firearm in inventory (from **In stock** on the gun log, or from the inventory list). The box is titled with its gun log line number.
2. Pick the customer who filled out the Form 4473.
3. Type the **Form 4473 number** and the **NICS transaction number**, and press **Record 4473 and NICS**.
4. The box says the 4473 is recorded for that customer. Ring the sale on New sale to that same customer. The gun log closes the line with the sale.

## Firearm buyer check-in (before the visit)
A customer who is going to buy or redeem a firearm can type their own details ahead of time, so the counter has them ready: name, address, county, place and date of birth, height, weight, sex, ethnicity, race and country of citizenship.
1. Open the customer's page. The box **Firearm buyer check-in** is near the top (only in stores with firearms, for people who can use the gun log).
2. Press **Email the link** to send it to the customer's email, or **Show the code at the counter** for a code the customer scans with their own phone in the store. The link is shown once and works for 7 days.
3. When the customer has sent their details the box says **Filled in by the customer** and shows them under **What the customer entered**.
4. When the Form 4473 is completed, press **Done: clear these details**. Details are also cleared by themselves 30 days after the link was made.
- This is NOT the Form 4473 and never becomes one. The customer still completes and signs the federal form themselves, in person, in the store, and you check their ID as always. The link asks none of the form's yes / no questions, no Social Security number and no signature.
- What the customer typed is not checked by anyone. Use it to help them, not as a record.
- A new link cancels the customer's earlier one. **Cancel the link** stops it and clears anything entered.

## Transfer in (from another licensee)
1. Open **FFL** → **Transfer in**.
2. Under **Received from**, fill in **Their FFL number**, **Licensee name** and **Licensed address** (all required), the **Date**, and if you have them the **Carrier**, **Tracking number** and **Notes**. Add their **License copy** (a PDF or photo of their signed license, up to 3.5 MB).
3. Under **Firearms**, fill in each gun: **Manufacturer**, **Model** and **Type** are required; **Importer**, **Serial number**, **Caliber / gauge** and **Cost $** if known. Press **Add firearm** for more (up to 50).
4. Press **Receive firearms**. Each gun goes on the gun log and into stock.

## Transfer out (to another licensee)
1. Open **FFL** → **Transfer out**.
2. Under **Shipped to**, fill in the other licensee's details as above.
3. Under **Firearms to ship**, tick each firearm in stock that is leaving.
4. Press **Ship firearms**. Each one is closed on the gun log and leaves stock.

Both pages list **Past transfers** with a link to each license copy.

## Correct a line
Lines are never edited or deleted. A mistake is fixed with a correction that keeps the old value and the reason.
1. On the gun log, press **Correct** on the line.
2. Pick the **Field** (for example **Serial number**, **Model**, **Disposed to (name)**, **Form 4473 number**).
3. Type the **Correct value** and the **Reason** (required).
4. Press **Save correction**.

The line then shows how many corrections it has. Anyone who can see the gun log can open **History** to read the old value, the new value, the reason and when. A voided line cannot be corrected.

## What a firearm on the gun log cannot have done to it
- It leaves only by a sale with a Form 4473 or an FFL transfer out. It cannot be scrapped, deleted or moved to another store.
- It cannot be sold online, held for an online order, or sold on a live sale. Sell it at the counter with a Form 4473.
- It is not offered on Sell metal.
- A deleted firearm is never restored from the deleted list; it comes back only through the gun log.

## Rules to know
- Seeing the gun log, recording a 4473 and NICS, and transfers: the permission "Gun log: record a firearm check". By default that is the owner, managers and pawn clerks.
- Correcting a line: the permission "Gun log: correct a line". By default the owner and managers.
- Entering the store's FFL license: owner or chain admin only.

## Common questions
**Can a customer fill in the Form 4473 at home?** No. The federal form says it is prepared at the licensed premises, and the customer completes and signs it there. The buyer check-in link only collects their own details ahead of time so the visit is faster.

**Can I delete a wrong line?** No. Use **Correct** with a reason. A line from a voided pawn ticket is marked **Void** on its own.

**The ticket will not let me redeem. Why?** It has a firearm. Record the pledgor's Form 4473 and NICS numbers in the **Firearms on the gun log** box first.

**Can someone else pick up the firearm with the ticket?** No. Only the person on the pawn ticket.

**Can I sell a gun to a walk-in customer?** No. Pick the customer who filled out the Form 4473 and record the check on the item first.

**Does Sol Jewelry Suite tell me what the law requires?** No. It keeps the book. Confirm the store's duties with the ATF or the store's lawyer.
