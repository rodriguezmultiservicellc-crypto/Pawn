<!-- summary: How to open a repair ticket: customer, items with photos and work, price, quote approved at drop-off, envelope number, drafts, moving to another device, and phone quick intake. -->
<!-- keywords: new repair ticket, open repair, repair intake, drop off, envelope number, draft, quick intake, phone, QR code, quote, deposit, promised date, reparación, nueva reparación, boleta de reparación, sobre, número de sobre, borrador, foto, cotización, presupuesto, depósito, fecha de entrega, joyero, arreglo -->
<!-- pages: /repair/new, /repair/quick, /repair/drafts -->
<!-- module: repair -->
<!-- permission: repair.tickets, repair.quick_intake -->
# Opening a repair ticket

## What it is
A repair ticket records the customer's pieces when they drop them off: one line per item, with photos, the work needed and (if you know it) the price. Every repair ticket also carries the number of the envelope the pieces go in. You can open the ticket in one go, park it as a draft, move it to another device with a QR code, or start it from a phone with Quick intake.

## How to get there
- Side menu: **Repair** → **New repair** (`/repair/new`).
- From the Repair list (`/repair`), the **New repair ticket** button.
- Saved drafts: on the Repair list press **Drafts** (`/repair/drafts`).
- Phone: side menu **Repair** → **Quick intake (phone)** (`/repair/quick`).

## Open a ticket (Classic view)
At the top of the page you can switch between **Classic** and **Simple**. The browser remembers your choice. Both views open the same ticket. These steps are for Classic.

1. **Customer**: Search and pick the customer, or scan their license. If they are not on file, press **Create new customer**; only the first and last name are required (no address is needed for a repair). The customer must be on file before the ticket can open. Once picked, their earlier repairs show next to their name.
2. If the screen asks whether the customer agrees to receive texts, ask them and record the answer. Without a "yes", the shop sends no texts to them (emails still go if there is one on file).
3. **Items**: Press the pill for the kind of piece: **Ring**, **Necklace**, **Bracelet**, **Earrings**, **Pendant**, **Nameplate**, **Chain**, **Watch** or **Other**. A popup opens for that item with three steps: **Photos**, **Item**, **Service**.
   - **Photos**: take or upload photos of the piece before any work starts. An item can have up to 6 photos.
   - **Item**: the item type, **Metal / karat**, **Weight (g)** and **Length / size**.
   - **Service**: pick the service (**Repair**, **Stone setting**, **Sizing**, **Restring**, **Plating**, **Engraving**, **Nameplate** or **Custom**), then describe the job in **Work needed**. The **Common work** list on the left adds a ready-made phrase; a "#" in it is selected so you can type the number over it. Type the **Price** of this item's work if you know it.
4. Press **Next** to move between steps, then **Add item**. The program will not add an item until **Work needed** is filled in. Closing the popup of a new item with Cancel or X throws that item away.
5. Repeat for each piece. In the table, **Edit** reopens an item and **Remove** takes it off.
6. If any item is a stone setting or custom job, a **Stones** box appears. Press **Add stone** for each stone and fill in its type, size, color and so on, and its **Source** (**Customer-supplied** or **Shop-supplied**).
7. **Repair notes (tech)** is a note for the bench. It is staff only and never prints on the customer's ticket.
8. In the bottom bar: **Assign technician** (optional), **Promised pickup date**, **Deposit** (with **Deposit paid by** when you type an amount) and **Envelope #**.
9. Press **Open ticket**. The ticket page opens.

While **Open ticket** is grey, a line next to it says the one thing still missing: **Pick the customer first. The ticket cannot be saved without one.**, then **Add at least one item.**, then **Describe the work needed on every item** (in Simple also **Pick what each item needs**). Fix that one and the next shows, until the button turns on.

## The price and the quote
- If EVERY item has a price, the ticket opens already quoted at the total of the item prices. The bar shows **Items total** and warns how many items are not priced yet.
- If the customer agreed to the price at the counter, tick **Customer was quoted and approved at drop-off**. No call is needed: the ticket opens approved and goes to the bench. With a technician picked in **Assign technician** it opens as **Assigned** (on that technician's My jobs); without one it opens straight in **In progress**. The box can only be ticked when every item has a price.
- If some items have no price, the ticket opens without a quote and you set it later on the ticket page.

## The deposit
Type what the customer pays now in the **Deposit** box (in Simple: **Deposit today ($)**). A **Deposit paid by** list appears: pick **Cash**, **Card**, **Check** or **Other**. When you press **Open ticket** the deposit is recorded as money taken, exactly like **Collect deposit** on the ticket page: it shows on the ticket and a cash deposit counts in the drawer. Leave the box empty (or 0) for no deposit.

- The deposit cannot be more than the items total when every item is priced.
- A draft remembers the amount and how it was paid; nothing is recorded until the ticket opens.
- If the ticket page opens with a red line saying the deposit could NOT be recorded, the ticket exists but no money was written: take it there with **Collect deposit**.
- To change a deposit later, use **Collect deposit** on the ticket page (see the guide on working a repair ticket).

## The envelope number
Every repair ticket needs an envelope number. Type the number written on the envelope in **Envelope #**. If you leave it empty and press **Open ticket**, a window titled **Envelope number** asks for it:
- type the number on the envelope, or
- press **Generate a number** to get the shop's next number, write that number on the envelope, then confirm.

Generated numbers continue the shop's own numbers and skip any number already in use on an open repair, an active layaway or a repair draft. The number is free text (up to 40 characters) and is for the staff only; the customer never sees it. You can change it later on the ticket page.

## Simple view
Simple shows one column: the customer, then a card per item (**What is it?**, **Metal**, **What does it need?**, **Notes for the bench**, ring size, length, weight, price), then **Pickup and price** with quick dates (**Today**, **Tomorrow**, **3 days**, **1 week**, or **Pick a date**), **Deposit today ($)** and the envelope number. In Simple you must pick a service for every item before the ticket can open. Photos are taken in the item popup of the Classic view.

## Save a draft and continue later
1. Pick the customer first. The draft buttons stay off until you do, and the page says so under them: **Pick the customer to save this as a draft or move it to another device.**
2. Press **Save as draft**. Everything typed so far, photos included, is kept, and the list of saved drafts opens.
3. To finish it later, go to the Repair list → **Drafts**. Each draft shows the customer, envelope, number of items and photos, total and when it was saved.
4. Press **Continue** to open it on New repair ticket with every field back, or **Discard** to throw it away.

Opening the ticket from a draft closes the draft.

## Continue on another device (QR code)
Use this to move a ticket from the counter computer to an iPad or phone (or the other way).
1. Pick the customer, then press **Continue on another device**.
2. A QR code shows. Scan it with the other device. That device must already be signed in to the app.
3. The ticket opens on the other device exactly as it was, and this screen says the ticket moved there. Finish it on the other device.

The code works once and only for a few minutes (the screen says how long). If it expires, press **New code**, or **Keep it here** to stay on this screen. The moved ticket also appears in Drafts until it is opened.

## Quick intake from a phone
For taking in pieces fast at the counter: only the envelope number and photos on the phone; everything else on the computer.
1. On the phone open **Quick intake (phone)** (`/repair/quick`). Fastest way: on the computer, the dashboard (`/dashboard`) shows a QR code in its right column — point the phone camera at it. The buttons under the code pick which page it opens (**Repair quick intake** for now); **Hide** puts it away and **Phone QR code** brings it back.
2. **Step 1 · Envelope number**: type the number with the number pad, or press **Give me the next number** and write it on the envelope. Press **Next: photos**.
3. **Step 2 · Photos**: take photos of the first item. For more pieces in the same envelope press **Another item in this envelope** and take their photos. At least one photo is required.
4. Press **Save for the computer**. The phone says the envelope was saved. Press **Next envelope** for the next one.
5. On the computer: Repair list → **Drafts**. The quick intake shows as "Quick intake — pick the customer". Press **Continue**, pick the customer, fill in each item's details, work and price, then press **Open ticket**.

## Print the ticket
After the ticket opens, press **Print ticket** on the ticket page. The printed ticket is in English and Spanish and has a QR code the customer can scan to follow the repair. **Envelope label** prints a label for the envelope.

## Rules to know
- Opening tickets and drafts needs the permission "Write and work repair tickets". A person with only "Quick intake from a phone only (envelope number + photos)" can use Quick intake and nothing else.
- Every item needs a description of the work; the server refuses a ticket with an item missing it.
- Every ticket needs an envelope number; the server refuses one without it.
- If the customer has an alert that blocks repairs (or is banned), a popup shows when you pick them. The ticket can only be opened if someone allowed to override approves it with **Override and continue**.
- If a photo did not finish uploading, the ticket will not open: remove that photo and take it again.

## Common questions
**Can I open a ticket without a price?** Yes. Leave the price empty; the ticket opens in Intake and you set the quote later.

**Why can't I tick "quoted and approved at drop-off"?** Every item needs a price first.

**I took a photo for the wrong item. What do I do?** Open the item, find the photo and use **Move to…** to send it to another item, or to **A new item**.

**Does the deposit I typed on New repair ticket go in the drawer?** Yes. It is recorded as money taken when the ticket opens, by the way you picked in **Deposit paid by**. A cash deposit counts in the drawer.

**Open ticket and Save as draft are grey. Why?** No customer is picked yet. A ticket continued from a phone's quick intake has its items and photos but no customer: pick the customer and both buttons turn on. The page says what is missing next to the buttons, and the assistant can tell you too (ask it "Why can't I save this?").

**Where do phone quick intakes go?** To Repair → **Drafts**, marked "Quick intake — pick the customer", until someone continues them on the computer.

**The envelope already has a number. Do I still generate one?** No. Type the number that is on the envelope. Generate one only when the envelope has none.
