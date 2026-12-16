<!-- summary: The customer portal from the store's website: the My account link the website shows, which plans have it, and what customers see. -->
<!-- keywords: customer portal, portal, my account, account button, website link, portal link, customers sign in, customer login, portal address, plan, Pro, Chain, portal de clientes, mi cuenta, botón de cuenta, enlace del portal, enlace del sitio web, clientes entran, inicio de sesión de clientes, dirección del portal -->
<!-- pages: /settings/customer-portal -->
<!-- owner: true -->
# Customer portal (link for your website)

## What it is
The customer portal is where a store's customers sign in to see their own pawn tickets, repairs and layaways, and pay online where the store allows it. It runs on Sol. The store's website does not show any of that: it only shows a "My account" button that opens the portal. The customers' tickets, balances and IDs never go to the website.

The portal opens with the store's logo and name, and only the store's own customers can sign in there. Someone who is a customer of another store is told that account is not a customer of this store.

## Which plans have it
- Basic: no link for the website.
- Pro: the link for the website.
- Chain: the link, and the portal on the store's own address.
A store whose websites are complimentary gets everything.

## How to get there
**Settings** → **Customer portal** (`/settings/customer-portal`). Only the owner sees it.

## Get the link
1. Open **Customer portal**.
2. Under **Link for your website**, press **Copy** to copy the address, or **Open** to see the portal as a customer sees it.
3. A website Sol built shows the "My account" button on its own: there is nothing to do. A website made by an outside web developer gets the same address from Sol through the API, so the developer does not need to copy it either.

## Common questions
**Why does the page say the plan does not include it?** The store's plan is Basic. The link comes with the Pro and Chain plans.

**Why does the page say the store has no public address?** The link uses the store's web address. Set it on the General settings page (the public page section), then come back.

**Can a customer see another store's tickets from our link?** No. The portal only signs in customers of this store, and each customer only ever sees their own records.

**How does a customer get into the portal the first time?** The store sends them a portal invite from their customer page. After that they sign in from the website's button with their email.
