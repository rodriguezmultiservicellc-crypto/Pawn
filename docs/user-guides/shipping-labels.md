<!-- summary: Shipping labels at the counter: buy a USPS or UPS label for a customer, print it, ring it up as a sale, track it, void an unused one, and the label settings (markup, boxes, ship-from). -->
<!-- keywords: shipping label, ship a package, mail a package, postage, USPS, UPS, tracking number, print label, label printer, Zebra, 4x6, EasyPost, markup on labels, void a label, refund a label, saved boxes, ship from address, etiqueta de envío, enviar un paquete, franqueo, número de rastreo, imprimir etiqueta, anular etiqueta, recargo, cajas guardadas, dirección de origen -->
<!-- pages: /pos/labels, /pos/labels/new, /settings/shipping-labels -->
<!-- module: retail -->
<!-- permission: pos.shipping_labels, pos.shipping_labels_markup -->
# Shipping labels

## What it is
The store can buy a USPS or UPS shipping label for a customer right at the counter, print it, and charge the customer for it. The customer pays the carrier's price plus the store's markup. A label never has sales tax and earns no commission.

Shipping labels are switched on per store by Sol. When they are on, open them from the side menu: **POS** → **Shipping labels** (`/pos/labels`).

## Buy a label
1. On **Shipping labels** press **New label** (`/pos/labels/new`).
2. Pick the customer. Their address fills the ship-to block; check it and change anything that is wrong.
3. The ship-from address is the store's. Press **Change** to ship from somewhere else this one time.
4. Type the package weight in pounds and ounces. If the store saved its boxes, pick one and its sizes fill in; or type the length, width and height (all three or none).
5. Press **Get prices**. Sol checks both addresses with the carriers and lists their prices, cheapest first. If an address cannot be checked, Sol says why — fix it and press **Get prices** again.
6. Pick a price. The store's markup is filled in; you may charge more. Charging less than the store's markup needs a manager.
7. Press **Buy label**. The label is bought and its tracking number shows.
8. Press **Print label**, then **Ring up** to charge the customer.

If the screen says the label was bought but not saved, do NOT buy it again: open **Shipping labels** a minute later, it will be there.

## Charge the customer
**Ring up** makes a sale for the customer with one line, the label, at its price — no tax. It opens the sale page: take the payment there with **Add payment** like any open sale (cash, card, the card reader). The POS register must be open.

A label that was bought and not charged yet shows **Not rung up** on the list, with its own **Ring up** button. A label is on one sale only.

## Track a label
The list shows each label's status: Bought, In transit, Delivered, Returned to sender, Problem. Sol updates it by itself as the carrier scans the package; press **Update tracking** to check now.

## Void an unused label
A label that was never used (not scanned by the carrier yet) can be voided: press **Void** on the list. The carrier refunds it to the store over a few days — the status shows Refund asked, then Voided. Only a manager can void, by default.

Voiding does NOT give the customer their money back. If the customer paid, give it back with a return on the sale (**Issue return** on the sale page).

## Label settings
Managers open **Label settings** from the list, or **Settings** → **Shipping labels** (`/settings/shipping-labels`):
- **Markup per label ($)** — added to the carrier's price on every label. It starts at $1.00.
- **Label format** — PDF prints on any printer (4 × 6); ZPL is for a Zebra label printer.
- **Saved boxes** — the boxes the store uses often, so their sizes fill in with one pick.
- **Ship from** — leave a box empty to use the store's own address.

## Common questions
**Why can't I press Get prices?** The line next to the button says what is missing: the customer, the ship-to address, the ship-from address, or the weight.

**What does "not set up yet" mean?** Sol's carrier account key is missing. Report it with the bug button; nothing can be bought until Sol sets it.

**What is test mode?** Labels bought in test mode are not real and cost nothing; they are only for trying the screens.

**Is there tax on a label?** No. A label is never taxed.

**Can I ship outside the United States?** Not yet: only addresses in the United States.

## Rules to know
- Buying, printing and ringing up labels: **Buy, print and ring up shipping labels** (clerks and managers by default). Ringing up also needs the right to sell.
- Voiding: **Void an unused shipping label** (managers by default).
- Charging less than the store's markup and the settings: **Charge less than the store's label markup, and change the label settings** (managers by default).
- Labels go up to 150 lb, each side up to 120 in.
