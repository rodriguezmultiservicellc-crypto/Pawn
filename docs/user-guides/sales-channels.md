<!-- summary: Selling Sol pieces on Shopify or WooCommerce: connecting, linking or importing the products already there, publishing, what happens when a piece sells, channel orders. -->
<!-- keywords: Shopify, WooCommerce key, consumer key, consumer secret, REST API key, WordPress, permalinks, conectar WooCommerce, clave de cliente, secreto de cliente, clave API, connect Shopify, Shopify app, link by SKU, import products, import from Shopify, import from WooCommerce, bring products into Sol, importar productos, importar de Shopify, traer productos a Sol, myshopify, location, disconnect Shopify, conectar Shopify, vincular por SKU, ubicación, WooCommerce, Woo, sales channel, channel, other website, my Shopify store, publish, unpublish, list on Shopify, take off Shopify, sold out, sold twice, channel order, needs attention, refund on Shopify, Try again, Mark handled, not in drawer, canal de venta, canales, mi tienda de Shopify, publicar, quitar, despublicar, agotado, vendida dos veces, pedido de Shopify, requiere atención, reembolsar en Shopify, fuera de caja -->
<!-- pages: /settings/integrations/shopify, /settings/integrations/woocommerce -->
<!-- module: retail -->
<!-- permission: integrations.channels, pos.sell -->
# Selling on Shopify and WooCommerce (Sales channels)

## What it is
A store that already sells on its own Shopify store or WooCommerce site can sell its Sol pieces there too. Sol is the master: the price, the description, the photos and whether a piece is still for sale are sent from Sol to the channel. A change made to that product on Shopify or WooCommerce is replaced by the next update from Sol.

When a piece sells on the channel, the order comes back to Sol by itself and becomes a normal Sol sale. The channel took the money in the store's own Shopify or WooCommerce account: Sol never charges a card for it, and the sale is never counted in a cash drawer.

## Connecting Shopify
Side menu: **Settings** → **Integrations** → the Shopify card → **Open**. Only the owner connects or disconnects a store.
1. In **Shopify store address**, type the store's Shopify address (for example your-store or your-store.myshopify.com — not the store's own web domain) and press **Connect**.
2. Shopify opens and asks to approve Sol. Approve it. Sol asks only for products, inventory, locations, orders and publishing to the Online Store.
3. Back in Sol, pick the Shopify **Location** whose counts Sol keeps, then press **Finish connecting**. A piece is 1 at that location while it is for sale in Sol, 0 when it is not.
4. Connecting adds the Sales channel add-on to the Sol bill from the next bill; nothing is charged that day (a complimentary store pays nothing).

Once connected, the page and the card show the store, whether Shopify's Online Store shows the pieces, **Pieces on the channel**, when Sol last sent an update, the **Last error** if something went wrong, and the **Nightly check** (below).

- **Test connection** asks Shopify for the store, checks the location still exists, and sets up again any order notification Shopify dropped.
- **Disconnect** sets every piece Sol put on Shopify to 0 first, then Sol stops updating the store and the add-on comes off the next bill. To remove Sol from Shopify too, uninstall the app in the Shopify admin. If someone uninstalls the app in Shopify, Sol disconnects by itself.
- If the page says Shopify no longer accepts Sol's access, press **Connect again** and approve Sol once more: the pieces stay linked.
- Shopify always finishes on app.soljewelrysuite.com. If that address has another shop open, nothing is connected and the page says so: switch to the shop you want there and press Connect again. Shopify is only ever connected to the shop where you pressed Connect.

## Connecting WooCommerce
Side menu: **Settings** → **Integrations** → the WooCommerce card → **Open**. Only the owner connects or disconnects a site. WooCommerce needs no app: the site gives Sol a key.
1. In WordPress: WooCommerce → Settings → Advanced → REST API → Add key. Give it a description (Sol Jewelry Suite), pick a user who is a shop manager or administrator, set Permissions to Read/Write and generate the key.
2. In Sol, type the **Site address** (it must start with https://), paste the **Consumer key** and the **Consumer secret**, and press **Connect**. WordPress shows the secret only once: copy it before leaving that page.
3. Sol checks the site first and says what is wrong in plain words: the site's address does not answer, WordPress permalinks are set to "Plain" (Settings → Permalinks: pick any other), the key is wrong or can only read, or the store does not sell in US dollars.
4. Connecting adds the Sales channel add-on to the Sol bill from the next bill; nothing is charged that day (a complimentary store pays nothing). Sol then adds its own notifications (webhooks) on the site, named Sol Jewelry Suite.

Sol keeps the key and secret encrypted and never shows them again. To change the key, press **Use a new key**, paste the new one and press **Save the new key** (the pieces stay linked). **Test connection** checks the key still works and sets up again any notification the site dropped or switched off. **Disconnect** sets every piece Sol put on the site to 0 first, removes Sol's notifications, and the add-on comes off the next bill; the key can then be deleted in WordPress too.

Sol also reads the site's orders every 5 minutes (**Orders last checked** on the page). A self-hosted site sometimes loses notifications (security plugins, some hosts, or WooCommerce switching one off after failures): the order still arrives, a few minutes later. On WooCommerce each piece is a simple product whose stock WooCommerce keeps, 1 while it is for sale here and 0 when it is not; ending a listing sets it to draft, never deletes it.

## Products already on Shopify (link by SKU)
A store that already has products on Shopify presses **Link existing products by SKU** (managers and the owner, the same permission as publishing). A Shopify product is linked to a Sol piece ONLY when its SKU is exactly the piece's SKU, the product has one variant and it is stocked at Sol's location. From then on Sol updates it: Sol's text, price, photos and count replace Shopify's. Nothing is guessed. The page lists what was not linked and why: no Sol piece with that SKU, a Sol piece that is not for sale online (set those to 0 or draft on Shopify yourself), a product with several variants, no SKU, or not stocked at the location.

On WooCommerce the same button links a product ONLY when it is a simple product (no variations) whose SKU is exactly the piece's SKU and no other product on the site has that SKU.

## Products Sol does not have yet (Import products)
A store that already sells on Shopify or WooCommerce can bring those products into Sol as pieces, photos included. Under the connection, in **Import products** (managers and the owner, the same permission as linking):
1. Press **Find products to import**. Sol reads the products on the channel and lists the ones it can bring in, each with its picture, title, SKU, price and stock. Every product on the list starts ticked: untick what should stay out (**Select all** and **Select none** help).
2. Press the gold Import button (it says how many products and pieces). Sol reads the ticked products from the channel again before it writes anything; a product that changed since the list was read is left out and reported.
3. Sol then shows **Import done**: the pieces it made (each one opens the piece), which products are linked to the channel, which are not and why, the photos copied, and anything that changed or could not be imported.

How a product becomes pieces:
- Each one in stock becomes its own Sol piece: a product with 3 in stock becomes 3 pieces. Only the FIRST piece is linked to the channel product; the other pieces sell at the counter.
- Sol is the master from then on: Sol's text, price and photos replace the product's on the channel, and its count there becomes 1 (whatever it was before).
- The first piece keeps the channel's SKU when no Sol piece uses it; otherwise, and for every other piece, Sol gives the next SKU and sends it to the channel.
- The photos are copied into each piece's own photos (up to 6 per product). On Shopify only pictures on Shopify's own image server are copied; on WooCommerce only pictures on the site's own address. Any other picture is counted in the report and not copied.
- The channel gives no cost: every new piece has a cost of 0 until someone fills it in on the piece.
- The pieces are new stock, available, in the case. A metal is filled in only when the title names one; purity, weight and stones are left for staff to add.
- At most 200 pieces per import, and at most 50 pieces from one product. Press Find products to import again for more.

Not offered (the list says why): a product already linked or already imported, one whose SKU is already a Sol piece (use **Link existing products by SKU** for it), a product with several variants (Shopify) or variations (WooCommerce), one not on sale on the channel (draft, archived, not published), out of stock, without a price, or (Shopify) not stocked at Sol's location. A WooCommerce product whose stock the site does not count comes in as 1 piece, marked on the list.

If the store's online catalog is off (Settings, Online store), the pieces are still made in Sol but are NOT linked: the list warns first. Turn the catalog on, then press **Link existing products by SKU**.

## Nightly check
Every night Sol compares each piece on Shopify or WooCommerce with Sol: product gone (or in the trash), not active (not published), not on the Online Store, another SKU, another price, another count. A price, SKU or status that differs is sent again from Sol. A count on Shopify HIGHER than Sol's is set back at once; a count LOWER than Sol's is only reported, because a Shopify order may be on its way. The page shows the last check: pieces checked, differences, and how many were sent again.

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
- Publishing and removing pieces, linking by SKU and importing products: a manager or the owner by default (the owner can give it to other roles in Settings, **Roles**, group **Sales channels**). Connecting a store: the owner only.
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

**I imported a product with 3 in stock. Why does Shopify show 1?** Sol made 3 pieces; only the first is linked to the Shopify product, and Sol keeps that product at 1 while the piece is for sale. The other 2 sell at the counter.

**Why do my imported pieces have a cost of 0?** Shopify and WooCommerce do not give Sol the cost. Open each piece (the links in the report) and fill in the cost.

**Why was a product not offered for import?** The list under the button says why for each one: already in Sol, several variants, out of stock, no price, and so on. A product whose SKU is already a Sol piece is linked with **Link existing products by SKU** instead.

**WooCommerce says the REST API did not answer. What do I do?** In WordPress, open Settings → Permalinks and pick any setting but "Plain", save, and connect again. WooCommerce itself must be on.

**Why does WooCommerce say the key can only read?** Make a new key with Permissions Read/Write (WooCommerce → Settings → Advanced → REST API) and paste it.

**Why has an order paid on my WooCommerce site not come in yet?** Sol reads the site's orders every 5 minutes, so wait a few minutes. An order waiting for payment (on hold, or cash on delivery before it is marked completed) comes in once the site marks it paid.
