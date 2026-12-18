<!-- summary: Messages to customers: text, WhatsApp and email, recording text consent, sending a reminder, automatic reminders and how to stop them, the Messages panel and Settings > Communications. -->
<!-- keywords: message, messages, text, SMS, WhatsApp, email, consent, text consent, STOP, reminder, send reminder, automatic messages, stop messages, templates, communications, Twilio, connect WhatsApp, WhatsApp number, Meta, Kapso, mensaje, mensajes, texto, correo, consentimiento, recordatorio, enviar recordatorio, mensajes automáticos, detener mensajes, plantillas, comunicaciones -->
<!-- pages: /settings/communications -->
# Messages to customers and text consent

## What it is
The store can reach customers by text (SMS), WhatsApp or email: reminders about a pawn ticket's due date, a repair ready for pickup, a layaway payment, and links to the customer's own page. Some messages go out on their own (automatic messages); others a clerk sends by hand. No text or WhatsApp message ever goes to a customer until the store has recorded that the customer agreed to receive texts.

## How to get there
- The customer's answer about texts: the customer's record (`/customers/<id>`), and the **Messages** panel on every pawn ticket, repair ticket and layaway.
- Sending by hand: the **Send reminder** button on a pawn ticket, a repair ticket or a layaway.
- Setup: Side menu **Settings** → **Communications** (`/settings/communications`).

## How a message picks its channel and language
- The customer's **Communication preference** (SMS, Email, WhatsApp or No contact) decides the channel. With **No contact**, nothing is sent.
- If the preferred channel has nothing on file (no phone, or no email), the other one is used.
- A text (SMS or WhatsApp) goes ONLY when the customer's answer about texts is Yes. Otherwise the message goes by email if there is one on file; if not, it is not sent.
- The customer's **Preferred language** (English or Español) picks the message's language. If the store has no Spanish version of that message, the English one is sent.

## Text consent: Not asked, Yes, No
Every customer starts as **Not asked**, imported customers too. The answer shows as **Agreed to texts** with **Yes**, **No** or **Not asked**.

Record the customer's answer:
1. On the customer's record (or in the **Messages** panel of a ticket), press **Record answer**.
2. Pick **Yes, they agree** or **No**.
3. Under **How**, pick **Signed at the counter**, **Told the clerk** or **Online**. Add a **Note (optional)**.
4. Press **Save**.

The screens also ask for you: after you pick a customer on New pawn (not in Purchase mode) and New repair, and in the new layaway window, a yellow box asks "may we text them about this ticket?" (only when the customer has a phone on file). Pick how they answered, then tap **Yes, they agree** or **No**. Once answered it shows **Agreed to texts** or **Said no to texts**, with **Change** to correct it. It never blocks the ticket. The layaway page may ask the same question before you send a reminder.

Rules:
- Who can record an answer: the permission "Record text-message consent" (managers, pawn clerks and repair techs by default).
- A Yes needs a phone number on file. Add one first.
- When the customer's phone number changes, the answer goes back to **Not asked** on its own ("Phone number changed"). Ask again.
- When a customer has replied STOP to the store's texts, the next text to them is refused by the phone company; the program then records **No** ("Replied STOP") and that message shows **Blocked (STOP)**.
- Every answer is kept: the customer's record shows the **Text consent history** (when, the answer, how, who, the note).

## Send a message by hand
1. Open the pawn ticket, repair ticket or layaway.
2. Press **Send reminder**. The **Send a message** window opens.
3. Under **Template**, pick the message:
   - pawn ticket: the loan reminders and past-due notices, or **Custom message**;
   - repair ticket: **Repair ready for pickup**, **Repair pickup reminder** or **Custom message**;
   - layaway: **Layaway payment due**, **Layaway overdue** or **Custom message**.

   **Custom message** sends the store's Custom message template as written in Settings → Communications; this window has no box to type your own text. At a store with the Sales CRM, a text or an email in your own words is sent from the customer's **Sales CRM** page (see "A message you write yourself" below).
4. Under **Channel**, keep **Use customer's preferred channel**, or pick **SMS**, **WhatsApp** or **Email**.
5. Press **Send**. "Sent." confirms it.

The details (ticket number, amounts, due date, the customer's page) are filled in from the ticket. On a pawn ticket the reminder says the payoff and what it takes to bring the ticket up to date. Every staff member can send by hand. A message sent by hand goes out even when automatic messages are stopped on that ticket.

If it is refused, the window says why: the customer has not agreed to texts (record their answer first, or pick **Email**), the customer opted out of messages, there is no phone or email for that channel, the message is missing or turned off in Settings → Communications, or the store has no email or texting set up ("Email is not set up for this store yet (Settings → Communications)." / "Texting is not set up for this store yet (Settings → Communications)."). The owner or a chain admin enters the store's accounts under **Provider credentials** there.

The **Customer link** panel on a pawn ticket and a layaway sends the customer their own page (due date, amount to pick up, payments) with **Send by text**. It is always a text, so it goes only when the customer's answer is Yes (it never falls back to email).

## A message you write yourself (stores with the Sales CRM)
At a store that has the Sales CRM turned on, a person allowed to use it can send a customer a text or an email in their own words: the customer's record → **Sales CRM** (at the top of the record; it opens its own page) → **Contact** → **Send text or email**. The Sales CRM guide has the steps. What is different from a reminder:
- It counts as a marketing message, so it goes only to a customer marked **Opted in to marketing**. A text also needs the customer's Yes to texts, like every text.
- The person chooses **Text** or **Email**. Nothing switches to the other one: a way that cannot be used is greyed out, with the reason.
- It never goes to a customer whose **Communication preference** is **No contact**, or who is marked **Do not contact for sales**.
- An email carries a link that lets the customer stop these emails; using it unticks **Opted in to marketing** on their record.
- It is not about one ticket, so it does not show in a ticket's **Messages** panel. It shows on the **Timeline** of the customer's **Sales CRM** page, with the name of who sent it. That timeline also lists the reminders and notices the program sent the customer.

## Automatic messages
What goes out on its own:
- Pawn tickets: two reminders before the due date, one on the due date, two past-due notices, and a final notice before the forfeiture date. The days are set in Settings.
- Repair tickets: the ready-for-pickup notice once the ticket is ready (right away when the store ticked **Send immediately when a ticket becomes ready** on Settings → **Repair stages**, otherwise with the daily run), then pickup reminders, at most one a day. At most 3 reminders that actually went out; failed tries do not count. After that the program stops; you can still send one by hand.
- Repair tickets: pressing **Request approval** sends the customer the quote (**Repair quote**). It counts as an automatic message, so it is not sent while automatic messages are stopped on that ticket.
- Layaways: a notice when a payment is due soon or due today, and one when it is past due.
- Marketing messages (birthday greeting, we miss you, after a forfeiture, thank you after a redemption): off until the store turns them on, and only for customers marked **Opted in to marketing**, at most one per customer per week.

## Stop automatic messages for ONE ticket
1. Open the pawn ticket, repair ticket or layaway and find the **Messages** panel.
2. Next to **Automatic messages** (**On**), press **Stop automatic messages**.
3. Optionally write a **Reason (optional)**, then press **Stop them**.

The panel then shows **Stopped**, with when, who and the reason. No reminder or notice about that ticket goes out on its own; you can still send by hand. Press **Turn back on** to restart them.

Who can: the person needs the ticket's own permission: pawn ticket "Write pawn tickets, take payments, redeem, print"; repair ticket "Write and work repair tickets"; layaway "Sell, returns, layaways, online and live orders".

## Imported pawn tickets
Pawn tickets imported from the store's old system get NO automatic messages while the store still takes payments in the old system, because Sol Jewelry Suite's copy can be out of date. Their Messages panel shows **Stopped** and explains it. Messages sent by hand still go.

On the day the store switches over, the owner or a chain admin opens Settings → **Communications**, finds **Imported pawn tickets: hold automatic messages** and presses **Start sending**. **Hold them** puts the hold back.

## See what was sent
The **Messages** panel on a pawn ticket, repair ticket or layaway lists every message about that ticket: **When**, **Message**, **Channel**, **To** and **Status** (**Sending**, **Sent**, **Delivered**, **Failed** or **Blocked (STOP)**). Click a row (or **Show the text**) to read the exact text that went out, and the error if it failed.

## Settings → Communications
Open with the permission "Automatic messages" (managers by default). On the page:
- **Provider credentials**: the store's Twilio account (SMS) and Resend (email). Owner or chain admin only.
- **Automations**: one line per automatic message. Tick it on or off, set the number of days (and **before the due date** or **after the due date** for pawn reminders), then press **Save**. Lines still at the standard setting show "default". Permission "Automatic messages".
- **WhatsApp**: the owner connects the store's own WhatsApp number (see below).
- **Message templates**: every text and email message by language (EN / ES). **Enabled** turns one on or off. **Edit** changes the **Subject (email only)** and **Body** (with placeholders such as the ticket number and due date, listed in the editor) and shows a preview. **Test send** sends it to one **Recipient** you type, with sample details. Templates are changed by the owner or a chain admin.

## WhatsApp
The store sends its reminders and notices on WhatsApp from its OWN WhatsApp number, and customers' WhatsApp messages arrive in the Text inbox.
1. The owner opens **Settings** → Communications, finds the **WhatsApp** box and presses **Connect WhatsApp**.
2. A Facebook window opens: sign in with the store's own Meta (Facebook) business account and pick or add the store's WhatsApp number. The number must not be in use on the WhatsApp app.
3. Back on the page the box says **Connected**, with the number and the name customers see.
- Meta must approve each WhatsApp message, in English and in Spanish, before it goes out on WhatsApp (minutes to a day). The box lists each message and whether it is **Approved** or **Waiting for Meta**. **Check again** asks Meta now; Sol also checks by itself.
- Which messages go on WhatsApp: pawn ticket reminders (due, past due, final notice), repair ready and pickup reminders, layaway payment due and past due, and an online order ready for pickup. Every other message goes as a text.
- **Send WhatsApp first to customers who prefer texts**: on, customers whose preference is SMS get WhatsApp too; off, only customers whose preference is WhatsApp get it.
- When WhatsApp cannot reach a customer (no WhatsApp on that phone, or the message failed), the same message goes as a text instead — or by email when the store has no texting set up.
- WhatsApp is part of two-way texting on the store's Sol bill (the price shows in the box). Meta charges the store for WhatsApp messages on its own Meta account.
- **Disconnect** stops Sol sending and reading WhatsApp for the store; customers get texts again.
- **Business profile** (in the WhatsApp box, owner): what customers see when they open the store's WhatsApp chat — about, description, address, email, up to two websites and the kind of business. Empty boxes are filled from the store's details in Sol; press **Save to WhatsApp**. The profile picture is set in Kapso's dashboard or Meta's WhatsApp Manager (Meta takes it only through a Facebook sign-in). The business NAME on the chat appears once Meta approves it (a day or two after connecting).
- To change the store's WhatsApp number, press **Disconnect**, then **Connect WhatsApp** and add the new number. The store's texting number can be its WhatsApp number too: during the setup Meta sends a code to the number, and with two-way texting on that code arrives in the Text inbox. Meta reviews the messages again for the new number.

## Rules to know
- No text or WhatsApp without a recorded Yes. Email still goes when on file. A customer who writes STOP on WhatsApp is marked "no texts", like a text STOP.
- The stop switch stops only automatic messages, only for that one ticket.
- A new phone number resets the answer to Not asked; STOP records No.
- Messages are in the customer's language; English when no Spanish version exists.
- Every email to a customer comes inside the store's own header and footer: the logo from Settings → General (or the store's name on its color), the color from Settings → Online store, and the address, phone and website at the bottom. The words of the message are not changed. A campaign the store designed itself goes out exactly as it was made.

## Common questions
**Why did the customer get an email instead of a text?** Their answer about texts is not Yes (or they have no phone). Record their answer with **Record answer**.

**It says "This customer has not agreed to receive texts." What do I do?** Ask the customer, record **Yes, they agree** if they agree, then send again. Or pick **Email** as the channel.

**A customer asked us to stop the reminders on one ticket. How?** Open that ticket's **Messages** panel and press **Stop automatic messages**.

**A customer wants no messages at all. What do I do?** Set their **Communication preference** to **No contact** on their record, and record **No** for texts.

**Why are imported tickets not getting reminders?** They are held until the store switches over; the owner turns it off in Settings → Communications.

**Can I see the exact text that was sent?** Yes, click the message in the ticket's **Messages** panel.

**Why does it say texting or email is not set up?** The store has no texting (Twilio) or email (Resend) account entered, so nothing can go that way to any customer: nothing was sent, and no company refused it. The owner or a chain admin enters it under **Provider credentials** on Settings → Communications (`/settings/communications`), then you send again.

**Saving the email key says "Not a Resend API key". What do I paste?** The key itself, from Resend → API Keys: it starts with "re_" and is shown only once, when the key is made. The name you gave the key is not the key. Before saving, the program checks the key with Resend; nothing is saved when Resend does not accept it. If you no longer have the key, make a new one in Resend and paste that.
