<!-- summary: The Text inbox: reading the texts customers send to the store's number and answering them, who can be answered, STOP, and how the owner turns two-way texting on. -->
<!-- keywords: text inbox, texts, two-way texting, WhatsApp, WhatsApp message, reply on WhatsApp, reply to a text, answer a text, customer texted, incoming text, SMS, inbox, unread texts, STOP, opt out, shared inbox, Twilio, turn on two-way texting, bandeja de mensajes, mensajes de texto, responder un mensaje, mensaje entrante, el cliente escribió, sin leer, cancelar mensajes, mensajes en ambos sentidos, activar mensajes, mensaje de WhatsApp, responder por WhatsApp -->
<!-- pages: /messages, /messages/whatsapp, /settings/communications -->
<!-- permission: customers.text_inbox, customers.whatsapp -->
# Text inbox

## What it is
When a customer answers one of the store's texts, or texts the store's number on their own, the text lands in the **Text inbox**. Everyone with access sees the same inbox, so anyone at the counter can read it and answer. The store's automatic texts to that customer (reminders, ready notices) show in the same conversation, so you can see what the customer is answering.

## How to get there
- Side menu: **Messaging** → **Inbox** (`/messages`). A dot on the link means there are texts nobody has read. Text campaigns are under **Messaging** too.
- **Messaging** → **WhatsApp** (`/messages/whatsapp`) opens the inbox on its WhatsApp tab.
- The owner turns it on once under **Settings** → Communications (`/settings/communications`), in the **Two-way texting** box.

## Read and answer a text
1. Open **Messaging** → **Inbox**. Conversations are on the left, newest first. A gold number is how many texts in it are not read.
2. Press a conversation. It shows the customer's name when the phone number is on a customer's record, or just the number when it is not.
3. Type your answer in the box at the bottom and press **Send** (or Ctrl + Enter).
4. Opening a conversation marks it read for the whole store.
- The page checks for new texts by itself about every 20 seconds.
- A text that came with pictures says how many. Pictures are not kept: ask the customer to bring or email them.

## Who you can answer
- A customer who said yes to texts: any time.
- Anyone else (a customer who was never asked, or a number that is not a customer): for 7 days after their last text. The answer then ends with the line "Reply STOP to unsubscribe".
- A number that texted STOP, or a customer whose record says no to texts: never. The page says so instead of showing the box. Call them.
- To answer someone after the 7 days, record their yes on the customer's page first.

## WhatsApp messages
When the store has connected WhatsApp (**Settings** → Communications), customers' WhatsApp messages land in the same inbox, in the same conversation as that phone's texts, marked WhatsApp.
- Tabs above the list: **All**, **Texts** and **WhatsApp**. **WhatsApp** shows only the people who wrote on WhatsApp, and only the WhatsApp side of each conversation; **Texts** the same for texts. A link like `/messages?c=whatsapp&n=8135550142` opens one person's WhatsApp chat.
- In **All**: for 24 hours after their last WhatsApp message, your answer goes on WhatsApp (the note under the box says so). After that, WhatsApp does not allow a typed answer: it goes as a text, with the same rules as any text answer.
- In **WhatsApp**: your answer goes ONLY on WhatsApp. After the 24 hours the box is replaced by a note: answer by text from **Texts**.
- In **Texts**: your answer always goes as a text.
- Connecting WhatsApp turns the inbox on even when texting's two-way switch is off.

## STOP
A customer who texts STOP (or UNSUBSCRIBE, CANCEL, END, QUIT) is marked "no texts" by itself on every customer record with that phone, and the store's automatic texts to them stop. They can text START to open it again; then record their yes on the customer's page.

## Turn two-way texting on (owner)
1. Open **Settings** → Communications. The store's Twilio account and texting number must already be saved at the top of that page.
2. In the **Two-way texting** box press **Turn on two-way texting**.
3. If that number's incoming texts already go to another program, Sol Jewelry Suite names it and asks before taking them. Do not continue if the number is shared with another business or system: that program would stop receiving its texts.
4. **Turn off** puts Twilio back to what it did before.
- Only the owner (or a chain admin) can turn it on or off.

## Rules to know
- Only messages to the store's own texting number, or to its connected WhatsApp number, arrive.
- An answer you type is sent exactly as written. It cannot be edited or taken back after **Send**.
- If the page says an answer "may have gone out", look at the conversation before sending it again.

## Common questions
**Why is there no box to answer?** The page says why above where the box would be: the number texted STOP, the customer said no to texts, or more than 7 days passed since their last text and they never said yes to texts.

**A customer says they answered. Why is nothing in the inbox?** Two-way texting may be off (the inbox page says so), or they answered a number that is not the store's texting number.

**Who can see the inbox?** Texts: anyone whose role has "Read and answer customers' texts (Text inbox)". WhatsApp: anyone whose role has "Read and answer customers on WhatsApp". Managers and pawn clerks have both by default; the owner changes them under Roles, in the Messaging section. A person with only the texts permission sees only texts (no WhatsApp tab, no WhatsApp lines, answers go as texts); a person with only WhatsApp sees only the WhatsApp tab. Each role can also hide the **WhatsApp** link from its side menu there.

**Does the customer see who answered?** No. They see a text from the store's number.
