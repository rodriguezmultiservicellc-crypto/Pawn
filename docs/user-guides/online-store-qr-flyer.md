<!-- summary: Print a QR flyer (portrait or landscape, English or Spanish) that sends customers' phones to the store's free online store, and open the public store. -->
<!-- keywords: QR flyer, QR code, flyer, sign, poster, print flyer, scan, scan here, online store, public store, public catalog, view public store, shop from your phone, counter sign, window sign, landscape, portrait, volante, volante QR, código QR, letrero, cartel, imprimir volante, escanear, tienda en línea, tienda pública, catálogo público, ver tienda pública, compre desde su teléfono, horizontal, vertical -->
<!-- pages: /pos/online-store/flyer -->
<!-- module: retail -->
<!-- permission: pos.sell -->
# QR flyer for the online store

## What it is
A one-page sign for the counter or the window. Customers point their phone camera at the QR code and the store's online store opens on their phone: the public catalog of the pieces for sale. The online store is free; it is not one of the paid websites.

The flyer shows the store's logo (or its name when there is no logo), "Shop from your phone", the store's tagline, the QR code, and the store's address on the web. The landscape flyer also shows the store's name, phone and street address.

## How to get there
- Dashboard (`/dashboard`): the buttons at the top right — **Print QR flyer** (portrait), **QR flyer — landscape**, and **View public store**, which opens the online store in a new tab.
- Settings → Online store (`/settings/store`): **Print QR flyer** and **View public store** at the top right.
- The flyer page itself is `/pos/online-store/flyer`.

The buttons show only when the online store is open to the public. If they are missing, see Common questions.

## Print the flyer
1. Press **Print QR flyer** (or **QR flyer — landscape**).
2. Pick the layout: **Portrait** or **Landscape**.
3. Pick the **Flyer language**: English or Español. It starts in the language of your own screens. One flyer is one language; print one of each for a bilingual counter.
4. Press **Print**. In the print window choose Letter paper and turn on "Background graphics" so the dark blue and gold print.
5. **Back** returns to the dashboard.

## What it shows
- The subtitle under "Shop from your phone" is the store's tagline from Settings → Online store, in the flyer's language. With no tagline it says "Jewelry · Gold · Diamonds · Watches & more".
- The QR code always opens the store's catalog on Sol's public address (for example app.soljewelrysuite.com/s/your-store/catalog), the same address printed under it, so a customer can also type it.
- The logo is the one uploaded in Settings → General.

## Rules to know
- Who: anyone who can sell at the counter (managers and clerks by default). The owner always can.
- Only a store that sells retail, with its public page and its public catalog turned on (Settings → General, under Public landing page). Otherwise the flyer page says what to turn on.
- Changing the tagline, the logo or the store's address changes the next flyer you print. The QR code stays the same as long as the store's web address (slug) does not change; if it changes, print new flyers.

## Common questions
**Why do I not see the flyer buttons on the dashboard?** The online store is not public yet (turn on the public page and public catalog in Settings → General), the store does not sell retail, or your role cannot sell at the counter.

**Does the online store cost anything?** No. The online store is free. A separate website connected to Sol is billed (see the websites guide).

**Why did the colors not print?** Turn on "Background graphics" (or "Print backgrounds") in the print window, then print again.

**Can I make it in Spanish?** Yes: pick Español under **Flyer language** before pressing **Print**.
