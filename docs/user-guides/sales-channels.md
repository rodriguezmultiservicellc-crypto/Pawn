<!-- summary: Selling Sol pieces on the store's Shopify or WooCommerce store: connecting, Publish to / Remove from, what happens when a piece sells, channel orders and Needs attention. -->
<!-- keywords: Shopify, connect Shopify, Shopify app, link by SKU, myshopify, location, disconnect Shopify, conectar Shopify, vincular por SKU, ubicación, WooCommerce, Woo, sales channel, channel, other website, my Shopify store, publish, unpublish, list on Shopify, take off Shopify, sold out, sold twice, channel order, needs attention, refund on Shopify, Try again, Mark handled, not in drawer, canal de venta, canales, mi tienda de Shopify, publicar, quitar, despublicar, agotado, vendida dos veces, pedido de Shopify, requiere atención, reembolsar en Shopify, fuera de caja -->
<!-- pages: /settings/integrations/shopify -->
<!-- module: retail -->
<!-- permission: integrations.channels, pos.sell -->
# Selling on Shopify and WooCommerce (Sales channels)

## What it is
A store that already sells on its own Shopify store or WooCommerce site can sell its Sol pieces there too. Sol is the master: the price, the description, the photos and whether a piece is still for sale are sent from Sol to the channel. A change made to that product on Shopify or WooCommerce is replaced by the next update from Sol.

When a piece sells on the channel, the order comes back to Sol by itself and becomes a normal Sol sale. The channel took the money in the store's own Shopify or WooCommerce account: Sol never charges a card for it, and the sale is never counted in a cash drawer.

## Connecting Shopify
Side menu: **Settings** → **Integrations** → the Shopify card → **Open**. Only the owner connects or disconnects a store. WooCommerce is not ready yet: its card still says **Coming soon**.
1. In **Shopify store address**, type the store's Shopify address (for example your-store or your-store.myshopify.com — not the store's own web domain) and press **Connect**.
2. Shopify opens and asks to approve Sol. Approve it. Sol asks only for products, inventory, locations, orders and publishing to the Online Store.
3. Back in Sol, pick the Shopify **Location** whose counts Sol keeps, then press **Finish connecting**. A piece is 1 at that location while it is for sale in Sol, 0 when it is not.
4. Connecting adds the Sales channel add-on to the Sol bill from the next bill; nothing is charged that day (a complimentary store pays nothing).

Once connected, the page and the card show the store, whether Shopify's Online Store shows the pieces, **Pieces on the channel**, when Sol last sent an update, the **Last error** if something went wrong, and the **Nightly check** (below).

- **Test connection** asks Shopify for the store, checks the location still exists, and sets up again any order notification Shopify dropped.
- **Disconnect** sets every piece Sol put on Shopify to 0 first, then Sol stops updating the store and the add-on comes off the next bill. To remove Sol from Shopify too, uninstall the app in the Shopify admin. If someone uninstalls the app in Shopify, Sol disconnects by itself.
- If the page says Shopify no longer accepts Sol's access, press **Connect again** and approve Sol once more: the pieces stay linked.

## Products already on Shopify (link by SKU)
A store that already has products on Shopify presses **Link existing products by SKU** (managers and the owner, the same permission as publishing). A Shopify product is linked to a Sol piece ONLY when its SKU is exactly the piece's SKU, the product has one variant and it is stocked at Sol's location. From then on Sol updates it: Sol's text, price, photos and count replace Shopify's. Nothing is guessed and nothing is imported into Sol. The page lists what was not linked and why: no Sol piece with that SKU, a Sol piece that is not for sale online (set those to 0 or draft on Shopify yourself), a product with several variants, no SKU, or not stocked at the location.

## Nightly check
Every night Sol compares each piece on Shopify with Sol: product gone, not active, not on the Online Store, another SKU, another price, another count. A price, SKU or status that differs is sent again from Sol. A count on Shopify HIGHER than Sol's is set back at once; a count LOWER than Sol's is only reported, because a Shopify order may be on its way. The page shows the last check: pieces checked, differences, and how many were sent again.

## Put pieces on the channel
Only pieces the online store would show can go on a channel: available, with a price, not hidden from the online store, and never a firearm. A pawned piece is never shown.
1. Open **Inventory** and tick the pieces.
2. In the bar above the list, press **Publish to…** and pick the channel.
3. Sol says how many went out, how many were already there and how many were left out (sold, held, hidden, no price, or a firearm).

From a piece's own page, the **Sales channels** card shows each channel: whether the piece is on it, the quantity Sol last sent and the last error. Press **Publish** or **Remove** there for one piece.

To take pieces off a channel, tick them and press **Remove from…**, then the channel. The product is taken off sale on the channel, not deleted.

If no channel is connected, **Publish to…** and **Remove from…** only explain that an owner connects one first.

On Shopify each piece is its own product with one variant and a quantity of 1 (0 once it is not for sale here). Ending a listing sets the product to draft; it is never deleted.

## When a piece sells in Sol
Selling a piece at the counter, putting it on a layaway, holding it for an online order or a live sale, transferring it, hiding it or deleting it takes it off every channel by itself, within seconds. Nobody has to touch Shopify or WooCommerce.

A small window is left: a shopper who is ALREADY paying on the channel when the piece sells here can still finish. Sol never makes a second sale of the same piece: that order goes to Needs attention (below).

## Channel orders
Side menu: **Online orders**, tab **Shopify / WooCommerce**. Every order PAID on a channel is listed (an order still waiting for payment on Shopify comes in when it is paid) with its channel, order number, customer, status and total. When the sale was made, the order links to its Sol sale. The sale keeps the tax, shipping and discount the channel charged: Sol does not work the tax out again.

## Needs attention
Tab **Needs attention** (with how many are waiting). These orders were paid on the channel but Sol made NO sale, and the list says why, line by line. For a piece already sold here it names the Sol sale and when it was sold. Other reasons: a line whose SKU is not a Sol piece, a piece that is no longer shown publicly or not on that channel, a consigned piece below the price promised to the consignor, a banned customer, totals that do not add up, or an order not in US dollars.
1. If the problem can be fixed in Sol (for example the piece's SKU was wrong), fix it and press **Try again**. Sol checks everything again and makes the sale if it can.
2. If the order cannot be filled (the piece is gone), refund it on Shopify or WooCommerce, then press **Mark handled** and write what was done.

## Rules to know
- Publishing and removing pieces, and linking by SKU: a manager or the owner by default (the owner can give it to other roles in Settings, **Roles**, group **Sales channels**). Connecting a store: the owner only.
- The channel orders and Needs attention tabs: anyone who can sell at the counter.
- Channel sales are not drawer money. The daily register report shows them on their own lines, **Shopify (not in drawer)** and **WooCommerce (not in drawer)**, and they count in the sales and sales tax reports like any sale.
- A refund or a cancellation made on the channel does not come back to Sol by itself: the order shows "Refunded on Shopify" or "Cancelled on Shopify" and staff do the Sol return by hand.

## Common questions
**I changed the price on Shopify. Why did it go back?** Sol is the master: the next update from Sol replaces it. Change the price in Sol.

**Can the same piece be sold twice?** Not without Sol noticing. A piece sold here leaves the channel within seconds; if a shopper was already paying, the order lands in **Needs attention** and no second sale is made. Refund it on the channel.

**Where is the money from a Shopify order?** In the store's own Shopify (or WooCommerce) payment account. It is never in a Sol drawer and never on Sol's card reader.

**Why was a piece left out when I published?** It is not shown publicly: sold, held, hidden from the online store, without a price, or a firearm.

**Why does the Shopify page say "Not set up yet"?** The Sol Shopify app must be set up by Sol support first; nothing can be connected until then.

**A Shopify product was deleted. What happens to the piece?** Sol takes the piece off that channel (it stays in Sol). Publish it again to make a new Shopify product.
