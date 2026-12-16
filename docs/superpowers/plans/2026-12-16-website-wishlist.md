# Website wishlist → Sales CRM (built 2026-12-16)

Eddy: "a wishlist on the site that we can pull in the app" … "how about if
it's a customer that doesn't exist in Sol". Said "go wishlist"; the choices
below were made by the session (Eddy may change any).

## Decisions
1. The website sends a heart with the shopper's email and / or phone (+ name,
   language): `POST /api/storefront/v1/wishlist`; un-heart = `DELETE`.
2. ONE live customer of the shop with that email or phone (last 10 digits,
   main or alt) → the wish goes on that customer's Sales CRM wish list, source
   `website`. None or several → a waiting website wish (no customer is made).
3. The API answers the same in both cases (202 `{ accepted: true }`) — a
   website can never learn who is a customer.
4. Waiting wishes: Sales CRM > Website wishes — Put on a customer / New
   customer (prefilled) / Dismiss. One also links by itself when a customer
   with that email / phone is added or edited and is then the ONE match.
5. The website removes only what it sent. Staff wishes are never touched.
6. Nothing sends a message; contacting follows rule 68's marketing rule.
7. Only when the store's Sales CRM is on (`GET /shop.wishlist`); else 403
   `wishlist_off`. Only pieces the calling website shows.

## Database (patches/0277)
customer_wishlist_items: + source, storefront_site_id, removed_via_site;
added_by nullable for website wishes; guard extended. New table
storefront_wish_leads. Functions storefront_wish_match / _put / _add /
_remove / _lead_link / _lead_dismiss; trigger on customers.

## Open
- Tocoloro (S-8): show the heart, ask email/phone, send POST / DELETE.
- Possible later: an automatic follow-up "hearted on the website" for the
  salesperson (a new RULE_KEYS entry), and a purge of dismissed leads'
  contact details after N months.
