<!-- summary: Live sale holds for TikTok buyers (pay link by text or WhatsApp, card, Zelle or layaway) and website orders: preparing, shipping, pickup handover and its QR code, Waiting for Zelle, releasing a hold. -->
<!-- keywords: live sale, TikTok, live, hold, buyer, pay link, send link, text, WhatsApp, Zelle, Zelle received, online order, website order, online store, ship, shipping, tracking, pickup, handover, release, needs refund, QR code, pickup code, scan the code, ready for pickup email, photo ID, WO number, venta en vivo, en vivo, apartar, comprador, enlace de pago, mensaje de texto, pedido en línea, tienda en línea, envío, número de rastreo, recoger, entrega, liberar, código QR, código de recogida, escanear el código, identificación con foto -->
<!-- pages: /pos/live, /pos/online-orders -->
<!-- module: retail -->
<!-- permission: pos.sell -->
# Live sales and online orders

## What it is
Two ways the store sells without the customer at the counter:
- **Live sale**: during a TikTok live, you scan a piece and hold it for the buyer's TikTok username. The piece leaves stock and the buyer gets a pay link. They pay by card, by Zelle, or the hold can be turned into a layaway. Unpaid holds go back to stock on their own after the number of hours set in the store's online store settings.
- **Online orders**: orders placed on the store's website. You prepare them, then hand them over at the counter or ship them.

A paid live hold becomes an online order too, so after payment both are handled on Online orders.

## How to get there
- Side menu: **POS** → **Live sale** (`/pos/live`).
- Side menu: **POS** → **Online orders** (`/pos/online-orders`).

Both need online checkout turned on in **Settings** → **Online store**. If it is off, Live sale shows "Holds need online checkout turned on (the buyer pays on your website)." with a link to **Online store settings**.

## Hold a piece for a live buyer
1. In **Tag or SKU**, scan or type the piece's tag and press Enter or **Find**. The piece shows with its tag price.
2. Type the **Buyer’s TikTok username** (without the @).
3. **Price ($)**: leave it empty to use the tag price, or type the price agreed on the live.
4. Press **Hold for buyer**.

The piece is held and the hold appears under **Waiting for payment** with its number, the buyer, the pieces, the total and until when it is held. If the same username already has a hold waiting, the piece is added to that hold: one link, one shipping.

The hold is refused when the piece is already held or sold, has no tag price and no price was typed, is priced below a consignor's minimum, is above the store's online card limit (sell it at the counter instead), or is a firearm (a firearm is sold only at the counter with a Form 4473).

## Send the pay link to the buyer
On the hold's row:
- **Copy link** copies the pay link to paste anywhere (for example TikTok messages).
- **Send** opens a row with the buyer's phone ("@username's phone"). Type the phone, then:
  - **Text from this device** opens this phone's own Messages app with the message already written in English and Spanish. Press Send there.
  - **WhatsApp** opens WhatsApp the same way.
  - **Send text** sends the pay link by text from the store's number through Sol Jewelry Suite. It works ONLY after you tick the box "The buyer asked us to text the pay link to this number." Your name and the time are recorded, and that yes covers this one pay link only. Never tick it unless the buyer really asked.

The message gives the order number, the total and the link. When the store has Zelle set up it adds a Zelle line, and when every piece is marked "Live sale: layaway OK" it adds a layaway line.

If **Send text** is refused: the number replied STOP (use **Copy link**), texting is not set up for the store, or the phone number is not valid.

## How the buyer pays
- **Card**: the buyer opens the link and pays on the store's website. While they are paying, the hold shows "Paying now". When paid, the sale is recorded by itself and the hold moves to **Paid and ended (last 14 days)**. The page refreshes by itself during the live.
- **Zelle**: on the pay page the buyer chooses Zelle and sees the total with tax and where to send it. The hold then shows **Chose Zelle**. When the money is in the bank, press **Zelle received** on the hold, type the Zelle confirmation number (optional) and confirm. The sale is recorded and the buyer gets the confirmation. If the buyer has not opened the link yet, you see "The buyer has not opened the link yet — the total with tax is figured there."
- **Layaway**: only when every piece is marked "Live sale: layaway OK" on its inventory item.
  1. Press **Layaway** on the hold.
  2. Pick the customer, or press **New customer** to add them (only the first and last name are required; no address is needed). A layaway needs a customer on file. Customer alerts come up here like at the counter.
  3. Press **Next: terms** and fill the layaway terms, envelope number and down payment as for any layaway. The register that takes sales must be open.
  The hold is released and a layaway is opened at the held prices with the store's tax. The hold then shows the layaway number.

## Release a hold
Press **Release** on the hold and confirm. The pieces go back to stock and the link stops working. If the buyer's card payment page could not be closed first (they may be paying right now), the release is refused and the pieces stay held; try again in a minute.

## Online orders
The list has tabs: **Needs action**, **Waiting for Zelle**, **Needs refund**, **Completed**, **All**. Two more tabs, **Shopify / WooCommerce** and **Needs attention**, list the orders paid on the store's Shopify or WooCommerce store (see the Sales channels guide). Each row shows the **Order**, **Customer**, **Delivery** (**Pickup** or **Ship**), **Status**, **Paid** and **Total**. Click the order number to open it. An order started on the store's own website has a **Website** tag next to the customer; it is handled the same way (see the Websites guide).

### Pickup order
1. **Start preparing** (optional) marks it **Being prepared**.
2. **Ready for pickup — notify customer** marks it ready and tells the customer. The customer's email carries a QR code with "Show this code at the counter", the order number, and a reminder to bring a photo ID; a text message carries the photo ID reminder (no code).
3. When the customer comes, find the order with the code (see below), then under **Hand over to customer** fill **Picked up by (name)**, **ID checked (type and number)**, and attach **Signature (photo or scan)**. All three are required.
4. Press **Complete handover**.

### Find the order from the customer's pickup code
The customer shows the QR code from the ready-for-pickup email (or says the order number, like WO-000123).
- With a counter scanner: scan the code into **Scan a pickup code** at the top of **Online orders** (or type the order number there) and press **Open**. The header search box works too: scan or type the code there and press Enter.
- With a phone camera: point the phone's camera at the code and open the link. It opens the order in Sol after you sign in; for anyone who is not staff of the store it opens nothing.
- The code only finds the order. Still check the photo ID and take the signature at **Hand over to customer**.
- Scanned into New sale's scan box, the code is not added to the sale: Sol says which online order it is.

### Shipped order
1. **Start preparing** (optional).
2. Type the **Carrier** and **Tracking number**, then press **Mark shipped — notify customer**. Both are required.
3. When it arrives, press **Mark delivered**.

The order page also shows **Contact**, **Ship to** (with "Signature required on delivery" when asked), the **Items**, **Subtotal**, **Shipping**, **Tax**, **Total**, a **Timeline**, and links **Open the sale** and **Open the customer**.

## Waiting for Zelle (website orders)
A shopper who chooses Zelle on the website gets the pieces held for the time set in the store's settings. They show on the **Waiting for Zelle** tab with "held until …". A live hold whose buyer chose Zelle shows on this tab too.
- When the transfer is in the bank, press **Zelle received**, type the confirmation number (optional) and confirm. The sale is recorded.
- **Release** puts the pieces back in stock and cancels the order.

## Needs refund
An order shows **Needs refund** when the customer was charged but the order could not be filled (the reason is shown). Refund the payment in the store's Stripe dashboard, then note it on the customer.

## Tax on online orders
The order keeps the tax it was quoted when the shopper paid; it is never figured again. An order picked up or shipped inside the store's state is charged the store's sales tax. An order shipped out of the store's state is charged no sales tax and is recorded as exempt, "Shipped out of state". Shipping itself is never taxed. Rates come from the store's settings.

## Rules to know
- Live sale and Online orders need 'Sell, returns, layaways, online and live orders' (managers and pawn clerks by default).
- Zelle is never drawer cash: it counts as a transfer.
- A held piece cannot be sold at the counter until the hold is released or paid.
- Sol Jewelry Suite sends nothing by itself when you use **Text from this device** or **WhatsApp**: you press Send on the phone.

## Common questions
**The buyer won two pieces. Do I make two holds?** Hold each piece with the same username. The second one joins the first hold: one link, one shipping.

**The buyer says they sent the Zelle. Do I press Zelle received?** Only once the money is in the store's bank.

**Can I text the link without the buyer asking?** Not through **Send text**: it needs the box ticked that the buyer asked. Use **Copy link** or the phone's own apps instead.

**The hold expired. Where did the piece go?** Back to stock, and the link stopped working. Hold it again if the buyer still wants it.

**The customer lost the email with the code. What now?** Type the order number (WO-…) in **Scan a pickup code** on **Online orders**, or find the order in the list. The code is a shortcut, never a requirement; the photo ID is.

**Does the QR code show the customer's information?** No. It only carries the address of the order's page in Sol, which opens only for the store's staff after signing in.

**Why is the Layaway button greyed out?** Not every piece in the hold is marked "Live sale: layaway OK", or the buyer is paying by card right now.
