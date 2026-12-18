<!-- summary: RingCentral in Sol: connecting the store's account (Settings → Phone system), the softphone, who is calling, click-to-call, and the calls under Messaging → Calls. -->
<!-- keywords: RingCentral, phone system, softphone, phone button, click to call, call a customer, incoming call, who is calling, caller ID, screen pop, caller open pawns, caller layaways, empeños de quien llama, call log, call logging, JWT, client ID, client secret, phone calls, teléfono, sistema telefónico, llamar con un clic, llamar a un cliente, llamada entrante, quién llama, identificador de llamadas, registro de llamadas -->
<!-- pages: /settings/phone-system, /calls -->
<!-- permission: customers.softphone, customers.phone_calls -->
# Phone system (RingCentral)

## What it is
A store that uses RingCentral for its phones can bring it into Sol:
- a phone inside Sol (RingCentral's own softphone) to answer and make calls from the computer;
- the customer's name pops up while a call rings, with a link to their page;
- a phone icon next to a customer's number calls it;
- every call on the store's RingCentral account listed under **Messaging** → **Calls**.

The store uses its OWN RingCentral account and pays RingCentral itself; each person who answers in Sol needs their own RingCentral login. Sol turns the phone system on for the store; ask Sol.

## Connect the account (owner)
1. Open **Settings** → **Phone system** (`/settings/phone-system`). Only the owner sees it.
2. In RingCentral's developer site (developers.ringcentral.com), signed in as a RingCentral admin, create an app: REST API, "JWT auth flow", server-side. Give it the permissions Read Accounts, Call Control and Webhook Subscriptions.
3. Copy the app's Client ID and Client Secret into the page. Under your RingCentral profile → Credentials, create a JWT credential for the app and paste it.
4. Press **Save and check**. Sol asks RingCentral and shows who the account signs in as. The secret and the JWT are never shown again; leave those boxes empty to keep them.
5. Press **Turn call logging on**. From then on every call on the account is listed under **Calls**.
- **Check again** asks RingCentral again. **Remove the account** forgets it (turn call logging off first).
- The page shows until when RingCentral keeps call logging on; press **Renew** before that day.

## Use the phone
1. Press the phone button at the top of Sol (**Show the phone**). RingCentral's phone opens at the bottom right.
2. Sign in to it with your own RingCentral login, once per computer. Press the button again to hide it; calls still ring while it is hidden.
3. When a call rings, a card **Incoming call** comes up with the customer whose phone it is. Press the name to open the customer. Under the name the card lists that customer's open pawn tickets (ticket number, amount, due date — **Past due** in red) and open layaways (layaway number and **Balance**); press one to open it. Pawn tickets show only to people who can work pawn tickets, layaways only to people who can sell. No customer has the number? **New customer** opens a new customer with the number filled in.
4. To call a customer, press the phone icon next to their number on the customer page (or next to a call on **Calls**). Sol opens the phone and dials.

## The calls list
- **Messaging** → **Calls** lists the RingCentral calls marked **RingCentral**, newest first, with the customer when exactly one customer has that number. **Ringing** and **On the call** show a call still going on; **Missed** a call nobody answered.
- A store that also has AI phone answering sees both kinds on the same page; **All calls** shows them all.

## Common questions
**Who sees the phone button?** Anyone whose role has "Use the softphone (RingCentral): answer and make calls in Sol" (Settings → Roles, Messaging section). Managers, pawn clerks and repair techs have it by default.

**Who sees the calls list?** Anyone whose role has "See the store's calls (the AI's and RingCentral's) and the messages the AI took". Managers and pawn clerks have it by default.

**Why does the phone say "FOR DEMO PURPOSES ONLY"?** That is RingCentral's own banner on its standard phone. It still works; Sol can later connect the store's own phone app to remove it.

**Can Sol text through RingCentral?** No. Texts still go out the way they do today (Settings → Communications).

**Why is a call missing from Calls?** Check on **Settings** → **Phone system** that call logging is on and not past its date. Calls made before call logging was on are not listed.
