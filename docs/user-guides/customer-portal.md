<!-- summary: The customer portal from the store's website: the My account link, the portal on the store's own address (account.yourstore.com), plans, and what customers see. -->
<!-- keywords: customer portal, portal, my account, account button, website link, portal link, customers sign in, customer login, portal address, own address, own domain, account subdomain, CNAME, DNS record, waiting for DNS, plan, Pro, Chain, dirección propia, dominio propio, registro DNS, esperando el DNS, portal de clientes, mi cuenta, botón de cuenta, enlace del portal, enlace del sitio web, clientes entran, inicio de sesión de clientes, dirección del portal -->
<!-- pages: /settings/customer-portal -->
<!-- owner: true -->
# Customer portal (link for your website)

## What it is
The customer portal is where a store's customers sign in to see their own pawn tickets, repairs and layaways, and pay online where the store allows it. It runs on Sol. The store's website does not show any of that: it only shows a "My account" button that opens the portal. The customers' tickets, balances and IDs never go to the website.

The portal opens with the store's logo and name, and only the store's own customers can sign in there. Someone who is a customer of another store is told that account is not a customer of this store.

## Which plans have it
- Starter, Pawn and Jewelry: no link for the website.
- Jewelry Suite and Jewelry + Pawn Suite: the link for the website.
- Chain: the link, and the portal on the store's own address.
A store whose websites are complimentary gets everything.

## How to get there
**Settings** → **Customer portal** (`/settings/customer-portal`). Only the owner sees it.

## Get the link
1. Open **Customer portal**.
2. Under **Link for your website**, press **Copy** to copy the address, or **Open** to see the portal as a customer sees it.
3. A website Sol built shows the "My account" button on its own: there is nothing to do. A website made by an outside web developer gets the same address from Sol through the API, so the developer does not need to copy it either.

## Your own portal address (Chain plan)
The portal can also run on an address of the store's own domain, for example account.yourstore.com. Sol still keeps all the information: that address shows only this store's portal (its sign-in and the customer's pages), never Sol's staff screens or another store.
1. Open **Customer portal** and find **Your own portal address**.
2. Type the address under **Address** (it must be under the store's domain, like account.yourstore.com — not the domain itself) and press **Add address**.
3. The page shows a DNS record (a CNAME, sometimes also a TXT). Add it where the domain's DNS is managed — the company the domain was bought from, or whoever runs the store's website.
4. The status says **Waiting for DNS** until the record works. It can take a few minutes up to a few hours. Press **Check now** to look again.
5. When it says **Live**, the website's "My account" button and the sign-in emails use the new address on their own. Customers already signed in on Sol's address sign in once more on the new one.
To stop using it, press **Remove address**: customers go back to the link on Sol.

If the section says it is not set up yet, Sol has not turned this on: ask Sol support.

## Common questions
**Can the own address show the store's staff screens?** No. On that address everything except the customer portal is "not found". Staff keep using Sol's address.

**Why does Check now still say Waiting for DNS?** The DNS record is not there yet, or not right. Check the Name / Host and the Value against the page; DNS changes can take a few hours.

**Can we use the store's main domain (yourstore.com)?** No. Use an address under it, like account.yourstore.com: the main domain usually shows the store's website.

**Why does the page say the plan does not include it?** The store's plan does not include it. The link comes with the Jewelry Suite, Jewelry + Pawn Suite and Chain plans.

**Why does the page say the store has no public address?** The link uses the store's web address. Set it on the General settings page (the public page section), then come back.

**Can a customer see another store's tickets from our link?** No. The portal only signs in customers of this store, and each customer only ever sees their own records.

**How does a customer get into the portal the first time?** The store sends them a portal invite from their customer page. After that they sign in from the website's button with their email.
