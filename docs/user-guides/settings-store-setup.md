<!-- summary: Setting up the store on the Settings page: store info, logo, void reasons, loan rates, sales tax, layaway terms, registers, ticket numbers, payment types, tags, legal rules, data export. -->
<!-- keywords: settings, setup, store settings, logo, store info, address, loan rates, interest rate, sales tax, tax rate, layaway terms, registers, drawer, ticket numbers, payment types, Zelle, pawn categories, tags, labels, price tags, cost code, compliance, jurisdiction, timezone, export, download data, void reason, configuración, ajustes, tienda, logotipo, tasas de préstamo, interés, impuesto, impuesto de venta, términos de apartado, cajas, caja registradora, números de boleta, formas de pago, categorías, etiquetas, código de costo, jurisdicción, zona horaria, exportar datos, motivo de anulación -->
<!-- pages: /settings -->
<!-- permission: settings.view -->
# Setting up the store (Settings)

## What it is
The **Settings** page is where the store is set up: its name and logo, the rates it lends at, its sales tax, layaway plans, cash drawers, ticket numbers, payment types, tags, and the legal rules of its state. Each part is a card on the Settings page. Open a card to change that part.

Not everyone sees every card. The owner sees all of them. A manager sees the cards for the settings they were given (by default a manager has the setup permissions such as **Loan rates**, **Sales tax**, **Layaway terms**, **Registers**, **Ticket numbers**, **Payment types**, **Pawn categories**, **Price tags** and **Compliance**). Some cards are owner-only: **Tenant info** (editing), **Voids need a reason**, **Your data**, roles, billing, loyalty, store credit and consignment. Cards for a part of Sol Jewelry Suite the store does not use (pawn, repair or retail) do not show; the **Card reader** card shows only in a store with retail. Sol Jewelry Suite can also hide a card for a store. Each card has a status pill: **Configured**, **Partial** or **Needs setup**.

## How to get there
Side menu: **Settings** (`/settings`). Every page inside has a **Back to settings** link.

## Store info, logo, voids and sister stores (Tenant info)
Owner only (`/settings/general`). Other people see the **Tenant info** card read-only.
- Store details: the legal name, the public name (DBA), phone, email and address. These print on receipts, invoices and customer messages. Press the save button at the bottom after changing them.
- The store's modules (pawn, repair, retail) and police-report format are shown but cannot be changed here — Sol Jewelry Suite sets them.

**Shop logo**
1. Press **Upload logo** (or **Replace logo** if there is one) and pick a PNG or JPG file.
2. A large file is made smaller for you. If it is still over 1 MB, it is refused: use a simpler PNG.
3. The logo prints at the top of receipts, repair tickets, quotes, buy receipts, appraisals and pawn payment receipts, and shows on the store's public pages and customer links. The legal pawn ticket is the state form and prints without it.
4. **Remove logo** takes it off.

**Voids need a reason**
- When it says **Asked**, every void, cancel and delete asks why. People given the permission "Void without a reason" may leave it empty.
- Press **Make it optional** to make the reason optional for everyone; a void with nothing typed is kept as "No reason given". Press **Ask a reason** to turn it back on.

**Share customers with my other stores** (only for a store that is part of a chain)
- Press **Turn on** to let staff here bring a customer over from another branch of the same chain, and let those branches bring customers over from here. BOTH stores must have it on. Only the name, contact, ID details and ID scans are copied.

## Loan rates
Pawn stores (`/settings/loan-rates`). The list of interest rates offered on a new pawn ticket.
1. Press **Add rate**. Fill in the **Monthly rate**, a **Label**, and optionally a **Minimum monthly charge (optional)** and a **Description (optional)**.
2. Tick **Default rate** to make it the one picked first. Only one rate is the default.
3. Save. A rate above what the store's state allows is refused; the state's limit is shown at the top of the page.
- To stop offering a rate press **Deactivate**. Loans already written keep their rate. The default rate cannot be deactivated: make another rate the default first. Only a deactivated rate can be deleted.
- **Loan policy**: **Minimum loan amount (optional)** — a pawn below it is refused. Leave empty for no minimum.
- **Pawn ticket backpage**: the legal text printed on the back of the ticket (English only). Leave it blank, or press **Reset to default**, to use the state's text. **Ticket paper** says whether the back is printed by Sol Jewelry Suite or is already printed on the paper.

## Sales tax
Retail stores (`/settings/sales-tax`). List each tax the store collects: state, county, and a city or special district if there is one.
1. Under **Add a tax**, type the **Name**, pick **Charged by** (**State**, **County**, **City**, **Special district** or **Other**) and the **Rate (%)**.
2. If a tax only applies to part of each item's price, fill in **Only on the first ($ per item)**. Leave it empty to tax the whole price. It counts per item.
3. Press **Add tax**.
- **Total charged** is the sum of the lines that have **Charge it** ticked. That total fills the Tax field on every new sale and layaway (the clerk can still change it or mark the sale tax exempt) and is charged on online orders picked up or shipped inside the store's state.
- A rate can have up to two decimals. **Remove** takes a line off; sales already rung up keep the tax they were charged.

## Layaway terms
Retail stores (`/settings/layaway-terms`). Saved layaway plans the clerk picks when opening a layaway.
1. Press **Add terms**. Fill in the **Name**, **Down payment (%)**, **First payment due (days after opening)**, **Paid off within (days)** and **Cancellation fee (%)**.
2. Tick **Offer in New layaway** so clerks can pick it.
3. Press **Make default** on the plan that should be picked first.
- Changing or removing terms never changes layaways already opened. Without any saved terms, the clerk types the terms for every layaway.

## Registers
`/settings/registers`. The store's cash drawers and which money goes in each.
1. Press **Add register** and give it a **Name**. **In use** turns it on or off.
2. In the **Takes** table, tick which register takes each kind of money: **Sales & layaways**, **Repairs**, **Consignor payouts**, **Pawn loans & payments**, **Buys**, **Vendor payments**. Each kind goes in exactly one register.
3. Press **Save registers**.
- A store with one drawer keeps everything on one register. Registers can only be changed when every register is closed.

## Ticket numbers
Pawn stores (`/settings/ticket-numbers`). Where new pawn (PT-) and buy (BT-) numbers continue — for example right after the last number of the old system.
1. Type the **Next number** for pawn tickets or buys. The page shows what the next ticket will look like.
2. Press **Save**.
- A number already printed can never be used again: a number at or below the **Highest already printed** is refused. The number must be from 1 to 999999.

## Payment types
`/settings/payment-types`. Extra ways the store is paid, such as Zelle, Cash App, Venmo, financing or gift cards. They show on New sale (Split), layaway payments and repair pickup.
1. Under **Add a payment type**, type the **Name** and pick what it **Counts as** (**Transfer**, **Check**, **Card**, **Other** or **Cash (in the drawer)**). Tick **Ask for a reference** if the clerk should type one.
2. Press **Add**.
- "Counts as" decides how the register close and reports add it up: Zelle counts as a transfer, never as cash in the drawer. A type is never deleted, only turned off, so old payments keep its name.

## Pawn categories
Pawn stores (`/settings/pawn-categories`). The category buttons on a new pawn ticket (jewelry, electronics, tools and so on). Add a top-level category or a sub-category, edit its label, icon and order, or deactivate it. Only the owner can switch the store's firearms setting on this page.

## Tags & labels
`/settings/tags`. Templates for price tags, pawn collateral labels, and pawn and repair envelope labels. Only the owner changes templates and the cost code; others can still print with them.
- Built-in templates print until you save your own. Press **New template**, set the size, **Layout**, **Barcode and number** and what to **Print on the tag**, then **Save template**. **Test print** checks it on your printer.
- The number on a price tag: with **Number only (000123) — fits small tags** the tag prints just the six digits of the item number (EAR-AU-003384 prints 003384), in the barcode and under it. **Full code (EAR-AU-000123)** prints the whole item number. Tick **Legacy code instead of the number (when the piece has one)** to print the code from your old system under the barcode instead; a piece without one prints its number. The barcode itself always carries the piece's own number, so a scan finds that exact piece.
- The number prints as large as the tag has room for. On a DYMO, set its size per computer in **DYMO printer on this computer**: **Number size (pt)** (6 to 18; a long code shrinks to fit). A larger number makes the bars shorter.
- **RFID**: the owner ticks **Use RFID tags in this store** to link RFID / NFC tags to pieces. **Download the computer setup (Windows)** gets what each shop computer needs once: unzip it and double-click "Set up this computer" â it installs the small program an ACR122U reader needs (it then starts with Windows, an icon next to the clock, no window) and lets Chrome reach the DYMO / Zebra label printer. Then click a Sol scan box and place the tag on the reader. **Test read** shows what the reader typed and whether the tag is linked here. See the RFID tags guide.
- **Cost code**: ten different letters standing for 1, 2 … 9, 0 so staff can read the cost on a tag and customers cannot. Type the **Code word** and press **Save code word**.

## Jurisdiction & legal rules (Compliance)
`/settings/compliance`. Managers can look; only the owner can change these.
- **Jurisdiction**: the state the store operates in. It sets the legal limits Sol Jewelry Suite enforces: rate cap, loan term, grace before forfeiture, buy hold and record retention. If your state is not in the list, contact Sol Jewelry Suite support.
- **Shop timezone**: due dates, holds and forfeiture are counted on this calendar.
- **Grace period after maturity (days)**, **Buy-outright hold (days)** and **Repair abandonment period (days)**: the store may set longer than the state requires, never shorter.
- **Pawn charge: full months before it is prorated**: the state sets the most; the store may choose fewer. Changing it changes what every open ticket owes right away.

## Your data (download everything)
Owner only (`/settings/data`).
1. Press **Prepare a new export**. The page updates when it is ready.
2. Press **Download**. The link lasts one hour; press it again for a new one.
- The ZIP has every record as one CSV per table and every file (ID scans, photos, the logo). Logins, passwords, PINs and outside-service keys are left out. Nothing is deleted from Sol Jewelry Suite. Only one export can be prepared at a time.

## Other cards
**Card reader** (see the card payments guide), **Communications**, **Integrations**, **Data import**, store credit, loyalty and consignment each have their own card and guide.

The owner also connects the store's own website on the **Online store** page: **Manage websites** (`/settings/store/websites`, see the Websites guide).

When the online store is open to the public, the **Online store** page (`/settings/store`) also has **Print QR flyer** (a sign customers scan to open the online store; see the QR flyer guide) and **View public store**.

At a store with the Sales CRM, the **Sales CRM** card (`/settings/clienteling`) holds the ready-made messages salespeople start from when they text or email a customer, and the automatic follow-ups: which of the seven occasions (a birthday or a saved date coming, a thank-you after a sale, a custom quote with no answer, a layaway paid off, a wish-list piece in stock, an opportunity going cold) add a follow-up every morning, how many days, and the thank-you's minimum. The program only adds follow-ups; it never texts or emails anyone. It shows only for a person who holds both Sales CRM permissions (to use it and to manage it). See the Sales CRM guide.

## Rules to know
- Every setting applies to this store only.
- Legal limits (rates, grace, holds) come from the store's state, never typed numbers; Sol Jewelry Suite refuses anything the state does not allow.
- Changing a rate, tax or layaway plan never changes tickets, sales or layaways already written.

## Common questions
**Why can't I see a card?** It needs a permission you were not given, it is owner-only, the store does not use that part of Sol Jewelry Suite, or Sol Jewelry Suite hid it for this store. Ask the owner.

**Can I change the store's state or timezone?** Only the owner can, on the Compliance card.

**Why was my new ticket number refused?** It is at or below a number already printed. Choose a higher number.

**Why can't I save the registers?** A register is open. Close every register first.
