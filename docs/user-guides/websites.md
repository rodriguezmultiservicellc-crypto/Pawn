<!-- summary: The store's own websites: Create my website, the card's Connected line, For your developer, approval, style, pieces, cost, tokens, updates and website orders. -->
<!-- keywords: website, web site, own website, storefront, API, API token, token, domain, own domain, Tocoloro, online store, website order, checkout on our website, sitio web, página web, propio sitio, tienda en línea, token del API, dominio, pedido del sitio web, webhook, updates, signing secret, avisos, firma, secreto de firma, style, template, theme, colors, look, Luxe, Modern, Deals, Noir, estilo, plantilla, colores, diseño del sitio, premium, price, cost, Sol bill, add-on, second website, another website, every website billed, is my website free, online store free, segundo sitio, cada sitio se cobra, otro sitio web, suspended, turned off, precio, costo, factura de Sol, complemento, suspendido, apagado, pieces on the website, only pieces with photos, pieces without photos, which pieces, piezas en el sitio, solo piezas con fotos, piezas sin fotos, qué piezas, developer, web developer, developer documentation, API documentation, approval, approve, go live, waiting for Sol, not approved, declined, ask Sol, aprobación, aprobar, salir en vivo, esperando a Sol, no aprobado, rechazado, pedir a Sol, desarrollador, programador, documentación para desarrolladores, documentación de la API, create my website, build my website, make me a website, Sol builds my website, try again, open my website, crear mi sitio web, hacer mi sitio web, Sol me hace el sitio, intentar de nuevo, abrir mi sitio web, connected, not connected, could not reach the website, status, for your developer, conectado, no conectado, no ha podido llegar al sitio, estado, para su desarrollador -->
<!-- pages: /settings/store/websites -->
<!-- module: retail -->
<!-- owner: true -->
# Your own website (Websites)

## What it is
A website of the store's own, on its own address, can show the store's online catalog and take orders through Sol. The website does not keep a copy of the stock: it asks Sol for the pieces and prices every time. When a shopper checks out, Sol holds the pieces, takes the card payment on the store's own Stripe account (or holds the pieces for Zelle), and records the sale, the same way as an order from the store's catalog page on Sol.

The website's server talks to Sol with a token, like a password. Whoever runs the website puts the token in the website's server; it is never typed into a web page.

## How to get there
**Settings** → **Online store** → the **Websites** card → **Manage websites** (`/settings/store/websites`). Only the owner sees it, and only in a store with retail.

## The website's card: what the owner sees
Each website has a simple card: its name, its address (and **Open my website** for a website Sol built), **Style**, **Pieces on this website**, what it costs, **Edit** and **Delete website**, and ONE status line under the name:
- **Connected** — the website is working. When Sol has already sent it an update, the line says when: "Connected · last update sent" and the date and time.
- "Not connected — Sol could not reach the website since" a date and time, in red: Sol has been trying to send the website its updates and the website does not answer. The website may be down: tell whoever runs it (for a website Sol built, contact Sol support).
- **Not connected** — the website has no working token yet (for example, it is still waiting for Sol's approval), it has no address for updates yet, or it is turned off because the Sol subscription ended.

The owner does not need to touch anything technical. On a website Sol built there is no technical part at all. A website added by hand (for an outside web developer) keeps everything technical — the **API address**, the **Developer documentation** link, its web addresses, its **API tokens** and **Updates to the website** — in ONE section at the bottom of its card, **For your developer**, closed until it is clicked. Open it only to make a token or when the developer asks for something.

A store whose website is built by its own web developer sends them the **Developer documentation** link from **For your developer** (`/developers`, a public page in English and Spanish): it explains everything the developer needs to connect the website to Sol, with the token the owner makes there.

## Let Sol build your website (Create my website)
A store without a web developer can have Sol build its website in one click. Sol's own website builder makes a website with the store's name, details (phone, email, address, hours, about) and pieces, at the store's address on soljewelrysuite.com (for example acme.soljewelrysuite.com, from the store's web address on the Online store page). It works only while the store's public catalog is on.
1. On **Manage websites**, find the **Create my website** box (it shows while the store has no website made by Sol).
2. Under **Style**, pick how the website looks, and under **Pieces on this website** which pieces it shows (see below). Both can be changed later on the website's card.
3. Read the price line: every website adds the website price to the Sol bill, and a premium style adds its own price, from the next bill (the button asks first). The store's free online store on Sol is not a website here and stays free.
4. Press **Create my website**. It can take up to a minute: keep the page open.
5. The website's card shows its address and **Open my website**. If it says the address is still being set up, the website is there but HTTPS may take a few minutes.

A website made this way is live at once: Sol does not need to approve it, because Sol built it. Its token and its updates are set up by Sol and the website builder: nobody sees them, there is nothing to copy, and its card has no technical part — just the status line, which should say **Connected**. The store's name, phone, address and hours on the website follow Sol: change them in Sol.

If something went wrong (the builder was busy, the catalog was off, it did not answer in time), the card says what happened and shows **Try again**. Fix what it says first, then press **Try again**. Pressing it again never makes a second website.

Common questions:
- "I pressed the button twice." Only one website is made; the second press is refused.
- "It says the builder did not answer in time." It may have built the website anyway: press **Try again** — if it already exists, the card shows its address.
- "The button is not there." The store already has a website made by Sol (see its card), or the page asks to turn on the public catalog first.

## Add a website
This is for a website someone else builds for the store (its own web developer). Press **Add your website** (or **Add another website** when the store has one): another website for the same store, like a second shop front, reads the same stock and checks out through Sol, so a piece sold on one is gone from both. The form says what it costs: every website adds the website price to the Sol bill (see What a website costs). **Cancel** closes the form.

1. Open the form (**Add your website** or **Add another website**).
2. **Name**: it is already filled in with the shop's name (with 2, 3… when another website of the store has that name). Change it only to tell two websites apart.
3. Under **Style**, pick how the website looks (see below), and under **Pieces on this website** which pieces it shows. A new website starts on the first style of the list (Luxe · Noir today) and all public pieces.
4. Press **Save website**. That is all: there are no web addresses to type.

The web addresses, order page and product page are under **Advanced — your developer or website builder fills these in**, closed, and all optional. Leave them empty: the website sets them itself when it connects with its token. Until then the card says **Addresses: set by the website when it connects.**, order emails and texts link to Sol's own order page, and the website cannot start a checkout yet. If the developer asks for them to be typed here instead:
- **Web addresses**: the website's addresses, one per line, for example the address with and without www. Up to 5.
- **Order page address**: the website's page for one order, starting with https:// on one of those addresses, with {token} where the order goes. Order emails and texts for orders made on the website link there.
- **Product page address (optional)**: the website's page for one piece, with {sku} where the SKU goes. When it is set, the Google product feed and the store's catalog pages on Sol point to the website.

To change it later press **Edit** on its card (on a website Sol built, **Edit** changes only the name). A store can connect up to 5 websites. The card then shows the web addresses the website has under **For your developer**.

A new website is NOT live yet: Sol approves every website before it goes live (see the next section).

The website sets its own web addresses, order page and product page with its token: once its token is saved in the website builder, there is nothing to type here. The same rules apply as in the form, and the card then shows what the website saved. Every change the website makes is recorded with its token. A website that is not public yet (not shown on Google) leaves its product page empty, so the Google product feed keeps pointing to Sol's own pages until it goes live.

## Going live: Sol approves every website
Sol reviews every website before it goes live, so a store's website never starts selling by mistake. Until Sol approves it, no token can be made for it, it does not work, and it is not on the Sol bill.

Each website's card has a **Going live** box with where it stands:
- **Not live yet**: added, not sent to Sol yet. When the website is ready (its builder has tested it), press **Ask Sol to go live**. Sol gets an email.
- **Waiting for Sol**: Sol is reviewing it. The box says the day you asked. Sol emails you the answer, in English and Spanish.
- **Live — approved by Sol**: open **For your developer**, make its token under **API tokens** and give it to whoever builds the website.
- **Not approved**: Sol said no and the box shows Sol's reason. Fix what it says, then press **Ask Sol again**. Sol can also withdraw an approval later (for example, a website showing something it should not): the website stops working at once and the box shows the reason.

While a website waits, whoever builds it can test everything with a sandbox token from the developer page — a demo store with made-up pieces, where nothing is real.

## Choose the website's style
The website's look is chosen in Sol: a style and one of its colors. The website switches within about a minute of saving (when updates are set up; otherwise at its next check).
1. On the website's card, under **Style**, pick one of the styles. Each card shows a picture of the style, a line about it and its colors; **See the demo** opens that style's live demo. The one the website has now is marked **Current**.
   - The list comes from the website builder and can grow: a new style shows up here on its own, no Sol update needed. Today there are Luxe (dark, elegant, gold accents), Modern (white and minimal) and Deals (bold and price-first, for pawn shops).
2. Under **Colors**, pick one. Each color shows as a two-color dot: the background and the accent.
3. Press **Save style**.

**See the styles** opens the live demos of every style in a new tab. Every change of style is recorded with who made it and when.

When the builder stops offering a style, a website already on it keeps it and keeps working; the card says so. Once the website is changed to another style it cannot go back to the old one.

## Choose which pieces the website shows
Each website shows either every piece of the public catalog or only the pieces that have photos. It is chosen in Sol, per website, and Sol applies it: the website cannot show, quote or sell a piece outside it, and its page for such a piece answers "not found".
1. On the website's card, under **Pieces on this website**, pick **All public pieces** or **Only pieces with photos**. Each choice shows how many pieces it shows right now. The one the website has now is marked **Current**.
2. Press **Save pieces**. The website gets the new list within a minute or two (when updates are set up; otherwise at its next check).

With **Only pieces with photos**, a piece shows up on the website when its first photo is added and leaves when its last photo is removed — nothing else to do. A new website starts with **All public pieces**. Every change is recorded with who made it and when. The Google product feed already lists only pieces with photos; the store's catalog pages on Sol point to the website only for pieces that website shows.

## What a website costs
A website is billed from the day Sol approves it, never while it waits or after Sol declines it. EVERY website adds the website price to the Sol bill, the first one too; the page says how much under its title ("Each website adds …"). The store's online store on Sol (the public catalog at /s/ and the shop's address) is not a website here: it stays free. If no website price is set, a website adds nothing. Some styles are premium: their card always shows **Premium** and the price, like Premium · $15/month (or per year on a yearly plan). A style with no price shows **Free**.
- Adding a website shows what it will add once Sol approves it (the website price, plus a premium style's price) and asks before saving. Nothing is charged before Sol approves it; then it starts with the next Sol bill (after the trial, during a trial). Moving an approved website onto a premium style starts with the next bill.
- Moving off a premium style, or deleting a website, takes its price off from the next bill. Deleting the last website takes the website price off entirely. The current bill is not refunded.
- When the store's Sol subscription is not active (not started, past due or ended), the page says so with **Open Billing**, and a website or a premium style that adds to the bill cannot be added. Deleting a website or leaving a premium style always works.
- A premium style the builder stops offering keeps its price while a website is on it. Moving the website to another style takes it off from the next bill.
- The prices on the page are Sol's prices today. If Sol changes a price, the store keeps paying what it paid until Sol moves it to the new price, from a next bill.
- A store whose websites are complimentary still sees every price, so it knows what a style or a website costs, with **Included for this store** under it: nothing is added to its bill.
- If the store's Sol subscription ends (after the reminders about a failed payment), its websites are turned off; the card says so. While a website is turned off, the store's order messages link to Sol's own order page, and updates to the website wait; they are sent once it is back on. They come back on when the subscription starts again. Complimentary websites are never turned off; if Sol ends a store's complimentary websites while the store has no Sol subscription, they are turned off until it subscribes.

## Give the website its token
Only a website Sol approved gets a token; until then the card says "Tokens can be made once Sol approves this website." A website Sol built gets its token from Sol: there is nothing to do.
1. On the website's card, open **For your developer**, and under **API tokens** press **Make a token**.
2. Press **Copy** and send the token to whoever runs the website. It is shown only ONCE: Sol keeps only a fingerprint of it and can never show it again.
3. Press **Done**.

Each token is listed by its last four characters, when it was made, and when it was last used. A website can have 2 tokens at once, so a new one can be put in place before the old one is revoked.

## Stop a token or a website
- **Revoke** on a token: that token stops working at once. The website stops working until it gets a new token.
- **Delete website**: Sol tells the website it was deleted (a website Sol built takes its store down by itself), its tokens stop working at once and its order emails link to Sol's own order page again. It cannot be undone; add the website again if needed. Orders already made stay on Online orders.

## Updates to the website
Sol can tell the website's server right away when a piece sells, changes or comes back, when the store's details change, and when one of the website's orders moves. The website then shows the change within about a minute instead of at its next check.

The website sets this up by itself. Once its token is saved in the website builder, the website gives Sol its address and gets its signing secret directly from Sol — there is nothing to copy. The card's status line then says **Connected**. On a website added by hand, **For your developer** shows the address under **Webhook address** with the line "Set by the website". Sol sends the website a test right away. On a website Sol built, all of it is set up by Sol and not shown.

On a website added by hand, the owner (or the developer, with the owner) can still do it by hand under **For your developer**, or change it:
1. Paste the address the website's builder gives you in **Webhook address** and press **Save address**. It must be an https:// address with a public name (like hooks.example.com): no IP address, no port, not localhost, and not one of Sol's own addresses. A website hosted on Vercel (an address ending in .vercel.app) is fine.
2. When the address was typed here the first time, a signing secret shows ONCE: copy it and give it to the website builder, then press **Done**. Sol keeps it only in its vault and can never show it again.
3. **Send a test** sends one update now and shows what the website answered.

**New signing secret** replaces the secret: the old one stops working at once, so the website must get the new one (a website that set itself up can simply register again). **Stop sending updates** turns the updates off and forgets the secret. The website keeps working either way. Every change is recorded: by the owner, or by the website with its token.

Updates that cannot be delivered are tried again for 24 hours from the first try, then dropped. When many pieces change at once (a bulk price change, a large delivery), the website gets them all within minutes: Sol keeps sending while the website answers, and only the newest update of each piece is sent. The card's status line says when the last update was sent, or, in red, since when Sol could not reach the website; **Updates to the website** also shows how many could not be delivered in the last 24 hours.

The website stays correct even without updates: it asks Sol again for what it shows, and a piece is checked again when the shopper pays, so a sold piece is never sold twice.

## Your own domain and the website
If the store's domain is set under **Your own domain** on the Online store page (Sol serves the store's catalog there), that domain cannot also show the website. Before the domain is pointed at the website, open **Settings** → **Online store**, go to **Your own domain** and press **Remove**. The Websites page warns about it when a website uses the same address.

For Eddy's Jewelers: remove eddysjewelers.com from **Your own domain** before eddysjewelers.com is pointed at the new website.

## What the website can and cannot see
- It sees ONLY what the store's public catalog shows: the piece's description, online description, category, metal, karat, weight, stones, condition, list price and photos, and the store's public details (name, logo, address, phone, email, hours, delivery choices, policies, and whether it takes Zelle).
- It never sees cost, consignors, customers, serial numbers, staff notes, firearms, hidden pieces (**Hide from public catalog**), pawned items, or pieces held for an order.
- For an order, it sees only that order: the pieces, the amounts, the status, the tracking number and each piece's main photo. The photo stays visible to the website for that order even after the piece is sold (only with the order's own key — never in the public catalog). It never sees other orders or the customer's record.
- It cannot change a price, a piece or a setting. Prices are changed in Sol, on the piece.
- On the Jewelry Suite, Jewelry + Pawn Suite and Chain plans the website gets a link to the store's customer portal and shows a "My account" button. The button only opens the portal on Sol (on the Chain plan it can be the store's own address, like account.yourstore.com), where the customer signs in; the website never sees the customer's tickets or balances. See **Customer portal** in **Settings** (`/settings/customer-portal`).

## Website orders
- Orders started on the website show on **Online orders** with a **Website** tag next to the customer, and are handled exactly like the other online orders (preparing, pickup, shipping, Zelle, refunds).
- The price, the sales tax, shipping and the order limit are Sol's, from the store's settings. A piece is held the moment the shopper starts paying, so it cannot be sold twice. If the shopper does not pay, the pieces go back to stock when the hold runs out, or at once when the website cancels a card order. The website cannot cancel a Zelle order (the shopper may already have sent the money): its pieces stay held until the store records the Zelle or the hold runs out.
- After paying by card, Stripe sends the shopper back to the website's order page.

## Rules to know
- Only the owner can add websites and make or revoke tokens. A token is like a password: whoever has it can read the catalog and start checkouts for the store. If it may have leaked, make a new one and revoke the old one.
- Every change on this page is recorded with who made it and when (never the token itself).
- The website works only while the store's public catalog is on; it takes orders only while **Online checkout** is on.

## Common questions
**I added the website. Why can't I make a token?** Sol has not approved it yet. Press **Ask Sol to go live** in its **Going live** box; Sol emails you the answer. Its builder can test meanwhile with a sandbox token from the developer page.

**How long does Sol take to approve a website?** Sol reviews it after you press **Ask Sol to go live** and emails you either way. Asking again while it waits sends nothing more.

**Sol did not approve our website. What now?** The **Going live** box shows Sol's reason. Fix it (often the web addresses or the order page), then press **Ask Sol again**.

**Our web developer wants to test before we go live. How?** They get a test token themselves on the developer page (open **Developer documentation**, then the Sandbox part). It works only on a made-up demo store with test card payments, so nothing they do touches your store. When they are ready, press **Ask Sol to go live**.

**Are we billed while the website waits for Sol?** No. A website is billed only from the day Sol approves it.

**Our website is built by our own web developer. What do I send them?** Two things: the link **Developer documentation** on this page (`/developers`, it opens without signing in, in English or Spanish) and a token from **Make a token**. The page explains how the website reads the catalog, checks out through Sol and gets updates, so the developer can connect it without calling Sol.
**Do I have to put the pieces on the website?** No. Every piece on the public catalog shows there by itself, with its price, photos and online description — or only the pieces with photos, if the website is set to **Only pieces with photos** under **Pieces on this website**. Photos make a big difference.

**Why does a piece not show on the website?** If the website is set to **Only pieces with photos**, the piece needs at least one photo. It must also be on the public catalog (available, priced, not hidden, not held for an order).

**Why does the website show pieces without photos?** It is set to **All public pieces**. On the website's card, under **Pieces on this website**, pick **Only pieces with photos** and press **Save pieces**.

**A shopper paid on the website. Where is the sale?** Like any online order: on **Online orders**, with the **Website** tag. The sale is recorded when the payment comes in.

**Can the website change a price?** No. Prices are changed in Sol, on the piece.

**I lost the token. Can I see it again?** No. Make a new one, give it to whoever runs the website, then revoke the old one.

**A piece sold. Why does the website still show it?** Without updates the website shows the change at its next check; with updates, within about a minute. The shopper still cannot buy it: Sol checks every piece when the shopper pays. Look at the status line on the website's card: **Connected** means the website takes its updates.

**I lost the signing secret. Can I see it again?** No. Press **New signing secret** and give the new one to the website builder — or, if the website set itself up, let it register again: it gets a new secret by itself.

**Do I have to copy the webhook address and the secret?** No. Once the website's token is saved in the website builder, the website registers itself; under **For your developer** its card says "Set by the website", and the status line says **Connected**.

**Do I need to open For your developer?** No. It is only for whoever builds or runs the website (to make a token, or when they ask for something). A website Sol built has no such section: Sol sets everything up.

**The card says Not connected. What do I do?** If it says Sol could not reach the website since a date, the website is not answering: tell whoever runs it (for a website Sol built, contact Sol support). If it only says **Not connected**, the website has no token or no updates address yet — usually it is still waiting for Sol's approval, or the developer has not connected it yet — or it is turned off because the Sol subscription ended.

**Do I have to type the website's web addresses?** No. Once the website's token is saved in the website builder, the website sends Sol its own web addresses, order page and product page. They can still be changed with **Edit** on its card, but the website may set them again the next time it checks.

**I saved a new style. Why does the website still look the same?** With updates set up, it changes within about a minute; without them, at the website's next check. Look at the status line on the website's card: **Connected** means the website takes its updates.

**Can each website have its own style?** Yes. The style is saved on each website's card.

**Why did the website stop working?** Check that its **Going live** box still says **Live — approved by Sol** (Sol may have withdrawn the approval; the box shows why), that its token was not revoked, that the website was not deleted, that the store's public catalog and online checkout are on, and that the card does not say the website is turned off because the Sol subscription ended (then **Open Billing**).

**Is my first website free?** No: every website adds the website price to the Sol bill, the first one too, and a premium style adds its own price. What stays free is the store's online store on Sol (the public catalog). A complimentary store pays nothing.

**How do I add a second website?** Press **Add another website** under the websites you have. The form says what it costs before you save.

**Why can I not add a website or pick a premium style?** The store's Sol subscription is not active (not started, past due or ended). Press **Open Billing**, fix it, then try again. Leaving a premium style or deleting a website always works.

**Will I be charged today?** No. What is added starts with the next Sol bill; what is removed comes off the next bill. The current bill is not refunded.
