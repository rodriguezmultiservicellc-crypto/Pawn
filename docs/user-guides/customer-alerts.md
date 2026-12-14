<!-- summary: Customer alerts and bans: adding an alert, what comes up when the customer is picked, overriding a block, the banned list, OFAC matches and chain warnings. -->
<!-- keywords: alert, customer alert, warning, block, blocked customer, override, PIN, ban, banned, banned list, OFAC, sanctions, chain warning, warn other stores, bad check, alerta, aviso, advertencia, bloqueado, cliente bloqueado, anular, vetado, prohibido, lista negra, sanciones, otras tiendas, cadena -->
<!-- pages: /customers/chain-warnings -->
# Customer alerts and bans

## What it is
An alert is a message on a customer that comes up when that customer is picked for a pawn, buy, layaway, sale or repair ticket. A plain alert is a warning: the clerk reads it and continues. A BLOCKING alert stops the transaction until someone allowed to override approves it. A banned customer is treated as a blocking alert on every kind of transaction. Separate from alerts, an OFAC sanctions match stops pawns and buys and can never be overridden.

## How to get there
Side menu: **Customers**, open the customer, then **Edit customer** to reach the full record (`/customers/<id>`). The **Alerts** section is at the top of the record. The banned list is on the **Preferences & notes** tab. Chain warnings for a chain owner are at `/customers/chain-warnings`.

## Add an alert
1. Open the customer's record.
2. In **Alerts**, press **Add alert**.
3. Type the **Message** (for example "Paid with a bad check — cash only").
4. Tick **Block the transaction until someone allowed to override approves it** if the transaction must not go ahead without approval. Leave it unticked for a warning only.
5. Under **Comes up on**, keep ticked the transactions it applies to: **Pawn**, **Buy**, **Layaway**, **Sale**, **Repair** (all are ticked to start).
6. Press **Save alert**.

The alert shows on the record as **Warning** or **Blocks**, with the transactions it comes up on and who added it and when. Alerts are never edited: to change one, remove it and add a new one.

Who can add: the permission "Add customer alerts" (managers, pawn clerks and repair techs by default).

## What the clerk sees when the customer is picked
When you pick a customer with an alert on New pawn, Buy, New sale (sale or layaway), Live sale (layaway) or New repair, a popup comes up right away.

- Warnings only: the popup **Customer alert** lists them. Read them and press **OK, continue**.
- Something blocks: the popup **This customer is blocked** lists the alerts (and the ban, if any). You can press **Pick another customer**, or get an override (below).

Under the customer's name a small button stays on screen: the number of alerts, **Blocked — override needed**, or **Override approved**. Press it to see the alerts again.

If you try to save a blocked transaction without an override, the program refuses it and asks you to pick the customer again and have someone allowed to override approve it.

## Override a blocking alert
Overriding needs the permission "Override a blocking customer alert (or a ban)" (managers by default).

- If YOU have the permission: in the popup, optionally write a **Reason for the override (optional)**, then press **Override and continue**.
- If you do not, and the store uses counter PINs: a person who has the permission types their PIN in **PIN of someone allowed to override** on your screen and presses **Approve**. You stay signed in; the chip then says who approved.
- If neither applies, the popup tells you to ask someone allowed to override (a manager) to sign in on this device, or to turn on counter PINs (Team).

What the program records and checks:
- Every override is recorded: who asked, who approved, the reason, and which alerts it covered.
- An override covers ONE transaction, for the person who asked, for that customer and that kind of transaction, and only for 30 minutes.
- If a new blocking alert is added after the override, a new override is needed.
- Too many wrong PINs locks PIN approval for 10 minutes.

## Remove an alert
1. Open the customer's record.
2. In **Alerts**, press **Remove** on the alert and confirm.

Who can: the permission "Remove customer alerts" (managers by default). A removed alert stops coming up but stays in the store's records.

## The banned list
To ban a customer:
1. Open the record, go to the **Preferences & notes** tab.
2. Under **Banned-list status**, type the **Reason for ban**.
3. Press **On banned list**.

To lift a ban, press **Remove** in the same place. Each change is recorded with who did it.

A ban works like a blocking alert, so it uses the alerts' permissions: banning needs "Add customer alerts" (managers, pawn clerks and repair technicians by default), and lifting a ban needs "Remove customer alerts" (managers by default). Without the permission the button does not show.

A banned customer:
- shows **Banned** in the customer list (tick **Banned** on the list to see only them) and a red banner on their record;
- blocks EVERY kind of transaction, exactly like a blocking alert, so it can be overridden by someone with the override permission;
- still shows up in the customer box of a transaction, marked **Banned**, so the popup can come up.

## OFAC sanctions matches
When the store screens customers against the U.S. Treasury sanctions list, each pawn and buy checks the customer. The record shows the **OFAC sanctions screening** panel with the result; **Screen now** checks again.

- A possible match blocks pawns and buys until it is reviewed. This block is the law: nobody can override it.
- Reviewing needs the permission "Review an OFAC match" (managers by default). In the panel, compare the ID, date of birth and address with the list entry, pick **Not a match (false positive)** or **Confirmed match**, write why (at least 10 characters) and press **Save review**.
- **Confirmed match** puts the customer on the banned list and blocks all pawns and buys. Report the match as required.

When screening is turned off for the store (Settings, jurisdiction and legal rules), the panel says so.

A customer on the LeadsOnline Do Not Buy list is also refused: do not take the item and call the agency. That refusal cannot be overridden either.

## Chain warnings (stores of a chain only)
A store of a chain can warn the other stores about a customer. Once the chain owner approves, the warning blocks that customer at every store of the chain.

File a warning:
1. On the customer's record, in **Chain warnings**, press **Warn the other stores**.
2. Write **Why the other stores should be careful**.
3. Press **Send for approval**.

Who can: the permission "Warn the other stores of the chain about a customer" (managers by default). The customer needs an ID number, phone or email on file, because the other stores are matched on those, never on the name. One open warning per customer. While it waits, the record shows "Chain warning waiting for the chain owner's approval"; if turned down, "Chain warning not approved".

Approve (chain admin only):
1. Open **Customers**. A chain admin sees a "Chain warnings (n)" button; press it (`/customers/chain-warnings`).
2. Under **Waiting for approval**, optionally write **Notes (optional)**, then press **Approve** or **Reject**.
3. Under **Approved**, **Take it back** withdraws a warning.
4. Under **Review requests**, press **Accept (take it back)** or **Keep it**.

At the other stores:
- An approved warning comes up as a blocking alert (marked "Chain warning" with the store's name) on every kind of transaction, for a customer whose ID number, phone or email matches. It is overridden like any blocking alert.
- On the customer's record, press **Mark as seen** so the staff knows it was read (any staff member).
- If you think it is wrong, press **Ask for a review**, write **Why should it be looked at again?** and press **Send** (same permission as filing). One open review request per store. A store cannot remove a chain warning itself.

## Rules to know
- Everyone on staff sees alerts; adding, removing and overriding need the permissions named above.
- Warnings never stop a transaction; blocks, the ban and chain warnings stop it until overridden.
- OFAC and Do Not Buy refusals are never overridable.
- Alerts are never edited, only removed; every override is recorded.

## Common questions
**The popup says "This customer is blocked" and I am a clerk. What do I do?** Ask a manager to approve: either they type their PIN on your screen, or they sign in and override. Or pick another customer.

**I overrode a block but went to lunch. Does it still work?** Only for 30 minutes after it was approved, and only for the person who asked. After that, get a new override.

**Can I override an OFAC match?** No. A manager must review it on the customer's record; only a "Not a match" review lets the pawn or buy continue.

**Can I edit an alert?** No. Remove it and add a new one.

**Why can't I warn the other stores?** Your store is not in a chain, you lack the permission, the customer has no ID number, phone or email, or a warning is already open for that customer.
