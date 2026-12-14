<!-- summary: How to write a new pawn ticket: pick the customer, add items in the item popup, photos, voice, set the loan, save a draft or move it by QR code, issue and print. -->
<!-- keywords: new pawn, pawn ticket, write a ticket, issue ticket, collateral, item, photo, voice, draft, QR code, another device, print ticket, empeño, nuevo empeño, boleta, boleta de empeño, prenda, artículo, foto, borrador, imprimir boleta, préstamo -->
<!-- pages: /pawn/new, /pawn/drafts -->
<!-- module: pawn -->
<!-- permission: pawn.tickets -->
# New pawn ticket

## What it is
The screen where you write a pawn loan: who the customer is, what they leave as collateral, how much you lend, and the printed ticket they sign. When you press **Issue pawn ticket** the ticket gets its number and the program sends you back to the Pawns list, where it asks you to print it.

## How to get there
Side menu: **Pawns** → **New pawn** (`/pawn/new`). On the Pawns list (`/pawn`) there is also a **New pawn ticket** button, and a **Drafts** button for tickets you saved to finish later (`/pawn/drafts`).

## Before you start
- The register that takes pawn money must be open. If it is closed the ticket is refused with "Open the {name} register first." Open it on **Sessions** (`/sessions`), then issue the ticket again.
- If the metal prices have not been updated recently, a red **Spot prices are stale** banner shows. A ticket that lends on metal then needs a manager to tick **I confirm issuing at a stale spot price** (permission "Write a ticket with old metal prices").

## Step 1: Pick the customer
1. Type the customer's name or phone in the customer box and pick them, or scan their ID.
2. Not on file yet? Press **New customer**, fill in the form and save. The new customer is picked for you.
3. Read what comes up under the customer:
   - **Customer record incomplete** means the law requires fields that are missing (address, date of birth, height, ID number, ID expiry and so on). Press **Complete customer record** and fill in only what is asked. An ID with no expiry date on file, or one that has expired, counts as missing: enter the new ID. The ticket cannot be issued until this is complete.
   - A **Customer alert** popup shows notes staff left on this customer. A warning only needs **OK, continue**. If it says **This customer is blocked**, the ticket can go ahead only if someone allowed to override approves it: either that person is signed in and presses **Override and continue**, or they type their counter PIN in **PIN of someone allowed to override** and press **Approve**. Otherwise press **Pick another customer**.
   - The shop may ask you to record whether the customer agrees to receive texts. Ask them and press the answer.
4. If you are allowed to see past pawns (permission "Suggested loan and past pawns on New pawn"), the customer's pawn history shows next to their name.

## Step 2: Add the items
1. Under "Add collateral" press the category pill for the item (for example jewelry). The item popup opens. If the category has sub-categories, pick one.
2. The popup has steps across the top: **Photos**, **Item**, and for jewelry **Stones**. Press **Next** to move on, or press a step's name to jump to it.
3. **Photos**: press **Add photo** to take or pick photos. The first photo is the main one; use **Make this the main photo** to change it. An item can have up to six photos.
4. **Item**: fill in the fields. For jewelry pick the **Metal** first; the purity field follows the metal:
   - Gold is in karats (the field is **Karat**, 1 to 24).
   - Silver, platinum and palladium are in parts per 1,000 (the field is **Purity**, for example 925 for sterling). Picking silver fills 925 and platinum 950; change it if the stamp says otherwise.
   - Steel, tungsten, titanium and similar metals have no purity field.
   - Use **Other…** to type a purity that is not in the list.
   Then **Weight**, **Color**, size, style and **Unique marks**.
5. **Stones** (jewelry): one line per kind of stone, with **Qty**, **Stone**, **Carats (total)**, **Color**, **Cut / shape** and **Clarity**. Press **Add stone** for another line. Anything else goes in **Other stones / notes (prong-set, one missing…)**.
6. **Est. value** is at the top of the popup. For jewelry in gold, silver, platinum or palladium the **Metal value** box beside it shows weight × today's price × the shop's pay percent, and the Est. value follows it until you type your own. Press **Use** to put the metal value back.
7. **Description** is written for you in English from the fields as you fill them, because the legal ticket must be in English. You can change it.
8. Press **Add item** (or **Done** when editing). If a required field is empty, the popup jumps to it. Pressing Enter in a field does the same as **Add item**; it never issues the ticket.
9. Each item shows as a row in the table. Use **Edit** to open it again or **Remove** to take it off. A row marked **Needs details** is missing something required.
10. If the customer pawned pieces before and picked them up, a **Pawned before** pill shows. Press it and **Add** the pieces they brought back; each comes in filled out.

## Describe from photo
After adding a photo, press **Describe from photo** on the Photos step. The AI fills in what it can see in the photo. It never knows the real stones: every stone is entered as cubic zirconia until you test it. It does not fill a value or carats, and fills a karat only from a stamp it can read and a weight only from a scale display shown in the photo. Check every field before pressing **Add item**. If it moved the item to another category, press **Change back** to undo that. It runs only when you press it.

## Voice intake
Press and hold **Hold to talk**, say the customer's name, the loan amount and the item, then let go. The form fills in. An item filled by voice is NOT on the ticket until you check it: its row says **Filled by voice: open and check it**, its popup opens, and the **Issue pawn ticket** button stays off. Check every field against the item and the customer, then press **Done**. If voice created a new customer, check that customer's details too.

## Step 3: Set the loan
- **Principal** is the loan amount. It follows the items' Est. values as you add them; type your own amount if you lend a different figure. The shop may have a minimum loan.
- **Interest rate (monthly)**: pick one of the shop's rates. The rate list is kept in Settings → Loan rates. A rate above what the store's state allows is refused.
- **Term (days)** and the due date come from the store's state rules; in some states the term is fixed and cannot be changed. **Issue date** is always today.
- The summary shows **Collateral value**, how much of it you are lending, the interest and **Redemption at due date**.
- **Customer signature**: you may press **Upload signed ticket** to attach a photo or scan of the signed ticket. **Notes** are optional.

## Step 4: Issue and print
1. Press **Issue pawn ticket**. If an item is a firearm, a **This ticket has a firearm** message asks you to tell the customer how the firearm comes back (Form 4473 and a background check at pickup, only the person on the ticket). Press **Customer was told — issue ticket**, or **Go back**.
2. The Pawns list opens with **Ticket saved**. Press **Print ticket** for the ticket the customer signs, and **Envelope label** for the bag the items go in. Press **Done** (or **Later**).
3. The legal ticket prints in English. For a customer whose language is Spanish, a Spanish courtesy translation prints after it, stamped "NOT LEGALLY VALID". You can print only that translation later with **Spanish copy** on the ticket page.

## Save a draft
Press **Save as draft** to park the ticket and finish it later (a customer must be picked). It goes to **Drafts** (`/pawn/drafts`), where **Continue** opens it again with every item, field and photo, and **Discard** removes it. An item filled by voice stays unchecked in the draft. Issuing the ticket removes its draft.

## Continue on another device
To finish the ticket on an iPad, phone or laptop, pick the customer and press **Continue on another device**. A QR code shows. Scan it with the other device (signed in to the app). The ticket opens there as it is, and this screen closes its copy so the same ticket is never issued twice. The code works once and expires after a few minutes; press **New code** for another, or **Keep it here** to stay.

## Rules to know
- Who: anyone with the permission "Write pawn tickets, take payments, redeem, print" (managers and pawn clerks by default, and the owner).
- Once a ticket is printed, its customer, items, principal, rate and due date are locked. A mistake is fixed by voiding the ticket and writing a new one.
- The pawn, its customer and its items are recorded for the police report automatically.
- Rates, term, maximum interest and the minimum loan are the store's settings and state rules, not the clerk's choice.

## Common questions
**Why is Issue pawn ticket greyed out?** A customer, a principal and at least one item are needed, and every item filled by voice must be opened and checked with **Done**. A rate above the state's limit also blocks it.

**Can I back-date a ticket?** No. The issue date is always the shop's today.

**The customer's ID expired. Can I still pawn?** Not until a current ID is entered. Use **Complete customer record**.

**Can I change an item after the ticket is printed?** No. Void the ticket and write a new one.
