<!-- summary: Customers: finding and adding customers, scanning a license, the record a pawn or buy needs, ID scans, store credit, loyalty, portal, merging, deleting and restoring. -->
<!-- keywords: customer, customers, new customer, add customer, search customer, scan ID, driver license, license, ID expired, ID number, merge, duplicate, delete customer, restore, store credit, loyalty, points, portal invite, sister store, other store, bring over, cliente, clientes, nuevo cliente, buscar cliente, licencia, licencia de conducir, identificación, ID vencida, fusionar, duplicado, borrar cliente, restaurar, crédito de tienda, puntos, portal, otra tienda -->
<!-- pages: /customers -->
# Customers

## What it is
Every person the store does business with is a customer record: name, contact, address, government ID, ID scans and the history of their pawns, sales, layaways and repairs. A pawn or a buy can only be written for a customer whose record has everything the ticket needs. Each store has its own customer list; customers of another store are not visible here.

## How to get there
Side menu: **Customers** (`/customers`). Clicking a customer in the list opens their dashboard (`/customers/dashboard/<id>`) with lifetime numbers. Press **Edit customer** there to open the full record (`/customers/<id>`).

## Find a customer
1. Open **Customers**.
2. Type in the search box (name, phone, email or ID number) and press **Search**. Every word must match something, so "maria lopez" works.
3. Or press **Scan ID** and scan the back of the customer's driver license. If the license number is on file (or, for a renewed license with a new number, the same name and date of birth), their dashboard opens. If not, the screen says "No customer found with that DL on file." and offers **New customer**.
4. Tick **Banned** to see only banned customers.

The list shows the newest customers first and only the last 4 characters of each ID number. Search to find older customers.

You can also search from inside a transaction: the customer box on New pawn, New sale, New repair and Buy finds customers by name, phone or license number. Where that box shows a **Scan ID** button, scanning the license picks the customer; if nobody has that license, a popup offers **Search another way** and, where the screen allows it, **Add customer** (filled from the license).

## Add a new customer
1. On **Customers**, press **New customer** (`/customers/new`).
2. Press **Scan ID** and scan the back of the driver license with the USB scanner. The form fills in: name, date of birth, address, ID type, ID number, issuing state and expiration. Check everything before saving; you can correct any field.
3. If the scanned license is already expired, a warning says so. You can still save, but a pawn or buy will not go through with an expired ID (see below).
4. Fill in what is missing. Only **First name** and **Last name** are required to save the record.
5. Press **Create customer**. The customer's record opens.

The form has these parts: **Identity**, **Contact**, **Address**, **Government ID**, **Physical description & employment** (only in stores with pawns), **Preferences** and **Staff only** (**Internal notes** and **Tags**, never shown to the customer). Every staff member can add and edit customers.

If the store belongs to a chain and shares customers with its sister stores, a scan can also show "This person is a customer at another of your stores" (see "Bring a customer over from another store").

## What a pawn or a buy needs
Before a pawn ticket or a buy is written, the customer's record must have every field the ticket needs: last and first name, full address (street, city, state, ZIP), home phone, place of employment, date of birth, sex, race, height, weight, hair, eyes, ID type, ID number, ID issuing agency / state, and an ID expiration date.

- An ID with NO expiration date on file counts as missing.
- An ID that expired before today counts as missing too.

When something is missing, New pawn and Buy show **Customer record incomplete** with the list of missing fields. Press **Complete customer record**: a popup asks for only the missing fields (for an expired ID, the new ID's number, expiry and agency). Press **Save** and continue the ticket. You can also press **Open the full record** to edit everything.

When a returning customer brings a renewed license, scan it in the customer box. If the customer is found by name and date of birth instead of the number, the screen offers **Put the new license on file**, which saves the new number, expiry and state.

## The customer record
The record (`/customers/<id>`) has tabs:
- **Personal**, **Identification**, **Preferences & notes**: the editable fields. Press **Save changes** after editing.
- **Documents**: ID scans and signatures.
- **Pawn loans**, **Repair tickets**, **Recent purchases**, **Layaways**: the newest 10 of each, with **View all** to see the full list. These tabs show only for the modules your store uses.

At the top of the record, **Sales CRM** opens the customer's Sales CRM on a page of its own (`/customers/<id>/sales-crm`): the customer's salesperson, a card to log a call or visit and to send a text or email, opportunities, follow-ups, important dates, what they like, staff notes, and a timeline of everything that happened with the customer. The button shows only at a store that has the Sales CRM turned on, and only for people allowed to use it. The Sales CRM guide has the steps.

On the right side you see **Quick info** (the latest ID scan, phones, email, city, ID with its expiration, marked "expired" in red when past), **Activity** (counts; click a line to open its tab), and the panels for OFAC screening, store credit, loyalty, text messages and portal access.

**Preferred language** (English or Español) decides which language the customer's messages are written in. **Communication preference** (SMS, Email, WhatsApp, No contact) decides how messages reach them. See the guide on messages and text consent.

The customer's photo: click the round photo at the top to add one, or to see it bigger, replace or remove it.

## ID scans and documents
1. Open the record and go to the **Documents** tab.
2. Press **Upload ID scan** to pick a picture or PDF, **Capture front of license** to take a picture with the computer's camera, or **Upload signature**.
3. Press **View** on a document to see it.

ID scans are private. They are never public and open only for signed-in staff, through links that expire. Removing a document (the trash button) needs the permission "Delete a customer document" (managers by default). The program refuses to remove the only copy on file while the customer still has records the law says to keep.

## Store credit
The **Store credit** panel on the record shows the balance the store owes the customer and the recent activity. Credit comes from refunds, buys paid in credit, cancelled layaways or a manual adjustment. It is spent on New sale, in the Charge popup (**Store credit to use**).

To change it by hand:
1. Press **Adjust credit**.
2. Pick **Add credit** or **Remove credit**, type the **Amount** and a **Reason**.
3. Press **Save adjustment**.

Who can: the permission "Adjust store credit" (managers by default). You cannot remove more than the customer has. Store credit must be turned on in Settings (**Store credit** card). When it is turned off, existing balances still show: the store still owes them, and nothing expires on its own.

## Loyalty points
When the store uses loyalty points, the Loyalty panel shows the points, what they are worth in store credit, the customer's referral code and recent activity. Changing points by hand or resetting the referral code needs the permission "Adjust loyalty points and referral codes" (managers by default). When loyalty is off, the panel says so.

## Customer portal access
The **Customer portal access** panel lets the customer see their loans, repairs and layaways online.
- **Send portal invite** emails them an invitation. The customer needs an email on file.
- **Resend invite** sends it again; **Revoke pending invites** cancels unused invites.
- **Generate sign-in link** makes a one-hour sign-in link for a customer standing at the counter who already activated their portal.

Who can: the permission "Manage a customer's portal access" (managers by default).

## Merge duplicate customers
When the same person was entered twice:
1. On **Customers**, press **Merge duplicates** (`/customers/merge`). Or, on the record you want to keep, press **Merge a duplicate into this customer**.
2. The page lists **Possible duplicates** (same ID number, or same name plus phone, email or date of birth). Press **Review merge** on a group, or pick the two customers yourself under **Keep this record** and **Duplicate to merge away**. **Swap** switches them.
3. Read **What will move** and any warnings (for example, different ID numbers).
4. Optionally write a reason, then press **Merge customers** and **Yes, merge**.

Every loan, sale, repair, layaway, message and document moves to the kept customer; store credit and points move over too. The duplicate is hidden and its old links open the kept customer. It cannot be undone from the screen. Who can: the permission "Merge customers" (managers by default).

## Delete and restore a customer
1. On the record, press **Delete**.
2. Pick a reason (**Duplicate record**, **Entered by mistake**, **Customer asked** or **Other**; "Other" needs a note; to join two records of the same person, use Merge instead; the reason is optional only if your store turned off required void reasons). Press **Delete**.

The program refuses the delete while the customer has an open pawn loan, a closed loan or a purchase still inside the legal record-retention period, a repair in progress, an active layaway, unspent store credit, or consigned goods / an unsettled consignment balance. It tells you which, and for retention, until what date. The retention period comes from the store's state.

Deleting is never permanent. On **Customers**, press **Deleted** (`/customers/deleted`) to see deleted customers and press **Restore**. A merged customer cannot be restored: their records live on the customer they were merged into. Who can: the permission "Delete and restore customers" (managers by default).

## Bring a customer over from another store
Only for a store that is part of a chain, and only when BOTH stores turned on **Share customers with my other stores** (Settings → **Tenant info**, owner or chain admin).
- When a scanned license is not on file here but is at a sister store, the screen shows "This person is a customer at another of your stores". Press **Bring over**.
- On **New customer**, open **Find in my other stores** and search by ID number, or first name + last name + birth date.

Bring over makes a COPY here: name, contact, ID details and ID scans. History, notes, store credit, loyalty and text consent stay at the other store. If the person is banned there, it is shown ("Banned at …") but not copied. If this store already has the person, you can **Open that customer** or **Bring over anyway**.

## Rules to know
- Every staff member can find, add and edit customers. Deleting, merging, store credit, documents and portal access need the permissions named above.
- A pawn or a buy is refused until the record is complete and the ID is not expired.
- Banning a customer is done on the **Preferences & notes** tab; see the guide on customer alerts and bans.
- Nothing about a customer is ever erased for good from the screen: deletes can be restored.

## Common questions
**Why can't I write a pawn for this customer?** Their record is missing something the ticket needs, or their ID has no expiration date or has expired. Use **Complete customer record** on the ticket screen.

**The scan filled the wrong state or name. Can I fix it?** Yes. The scan is only a fill-in; correct the field before you save.

**Why can't I delete this customer?** The message lists what blocks it: an open loan, a record still inside the retention period, an open repair or layaway, store credit, or consignment. Resolve those first, or wait until the date shown.

**I deleted the wrong customer. Can I get them back?** Yes. Customers → **Deleted** → **Restore** (managers by default).

**Can I see a customer from our other store?** Only by bringing them over, when both stores share customers.
