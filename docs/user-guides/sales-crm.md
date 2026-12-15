<!-- summary: The Sales CRM: a customer's salesperson, follow-ups, the My day page, the Sales team page for managers, important dates, what the customer likes, and staff notes. -->
<!-- keywords: sales crm, salesperson, my customer, hand over, clienteling, follow-up, follow up, my day, reminder, snooze, appointment, sales team, reassign, anniversary, birthday, ring size, preferences, budget, notes, vendedor, mi cliente, traspasar, seguimiento, mi día, recordatorio, posponer, cita, equipo de ventas, reasignar, aniversario, cumpleaños, talla de anillo, preferencias, presupuesto, notas, crm de ventas -->
<!-- pages: /clienteling, /clienteling/team -->
<!-- module: clienteling -->
<!-- permission: clienteling.use -->
# Sales CRM: salespeople, follow-ups, My day, dates and preferences

## What it is
Each customer can belong to one salesperson. The customer's page keeps their follow-ups (what someone promised to do for them, and when), their important dates, what they like, and notes for the staff, so anyone who helps them next knows where to start. The My day page lists your own follow-ups, and the Sales team page shows a manager who has which customers. Having a salesperson never hides a customer: everyone at the store still sees and serves every customer.

## How to get there
A customer's Sales CRM tab:
1. Side menu: **Customers** (`/customers`). Click the customer.
2. Press **Edit customer** to open the full record.
3. Press the **Sales CRM** tab.

Your follow-ups: side menu **Sales CRM** → **My day** (`/clienteling`).

For managers: side menu **Sales CRM** → **Sales team** (`/clienteling/team`).

The tab and **My day** show only at a store that has the Sales CRM turned on, and only for people with the permission 'Use the Sales CRM (a customer's salesperson, dates, preferences)'. Managers and pawn clerks have it by default; owners always. **Sales team** shows only for people who hold that permission AND the permission 'Manage the Sales CRM (change another person's customers)' (managers by default; owners always). A person needs both: with only the second one there is no **Sales CRM** group in the side menu at all. This guide calls a person with both "a person who manages the Sales CRM".

## How a customer gets a salesperson
- A customer with no salesperson shows "No salesperson yet" under **Salesperson**.
- The person who rings that customer's next sale, layaway or custom quote becomes their salesperson. Nothing has to be pressed. A layaway made from a live sale counts too.
- It happens only when the sale, layaway or quote has the customer on it, and only when the person ringing it is allowed to use the Sales CRM.
- Only a NEW custom quote counts, not a change to one already written. Pawn tickets, buys, repair tickets, returns and payments never give a customer a salesperson.
- A customer who already has a salesperson keeps them, whoever rings the next sale.
- Once a customer has a salesperson, the tab shows the person's name and since when.

## Take a customer
1. Open the customer's **Sales CRM** tab.
2. Press **Make this my customer**. It is done as soon as you press it.

You can take a customer nobody has. On a customer who belongs to someone else the button shows only for a person who manages the Sales CRM.

## Hand a customer over
1. On the **Sales CRM** tab, press **Hand over**.
2. Under **Hand over to**, choose the person. The list has the people who work at this store and are allowed to use the Sales CRM. At a store that belongs to a chain, the chain's admins are on the list too.
3. Under **Why (optional)**, type the reason if you want to.
4. Press **Save**. It stays off until a person is chosen. **Cancel** closes the box without changing anything.

**Hand over** shows on your own customers. A person who manages the Sales CRM sees it on every customer, including one nobody has.

## Leave a customer with nobody
Press **Remove salesperson**. It is done as soon as you press it. The button shows on your own customers, and on anyone's for a person who manages the Sales CRM. The next sale, layaway or custom quote gives the customer a salesperson again.

## See who had the customer before
Once the customer has had a salesperson, **History** shows under the buttons. Press it to see the latest changes, newest first: the day, from whom, to whom, how it happened (for example rang a sale, opened a layaway, wrote a custom quote, took the customer, handed over, changed by a manager, reassigned with others), who did it, and the reason when one was typed.

## Follow-ups on a customer's page
A follow-up is something a person promised to do for a customer: a call, a visit, an appointment. On the **Sales CRM** tab, **Follow-ups** sits right under **Salesperson**. It lists every open follow-up for this customer, whoever it is for. With none it says "No open follow-ups."

When the customer has **Do not contact for sales** ticked (see "What they like"), a warning line shows above the list: This customer is marked "Do not contact for sales". It only warns. You can still add and work follow-ups.

Each line shows what to do, how (**Call**, **Text**, **Visit** and so on), the day (or "today") and the time when one was set, how many days late it is, who it is for ("for nobody yet" when nobody has it), and the note.

## Add a follow-up
1. Open the customer's **Sales CRM** tab and press **Add follow-up**.
2. Under **What to do**, type what you promised, for example "Call about the chain she liked". Up to 120 characters.
3. Under **How**, choose **Call**, **Text**, **Email**, **Visit**, **Appointment** or **Other**.
4. Under **Day**, choose the day. It starts on today.
5. Under **Time**, set a time if there is one. An **Appointment** needs a time; for the others it is optional.
6. Under **For**, choose who will do it: **Me**, **Nobody yet**, or the customer's salesperson. A person who manages the Sales CRM can choose anyone on the list.
7. Under **Note (optional)**, add anything that helps (up to 1,000 characters).
8. Press **Save follow-up**. It stays off until something is typed under **What to do**. **Cancel** closes the form without saving.

Anyone allowed to use the Sales CRM can add a follow-up on any customer, whoever the salesperson is.

**Text** and **Email** only say how you plan to reach the customer. The program does NOT send a text or an email from a follow-up. You send it yourself, the way you do today, and then mark the follow-up done. Sending from the Sales CRM is not built yet.

## My day
**My day** (`/clienteling`) is your own list. It shows only the groups that have something in them:
- **Overdue**: yours, due before today. Each one says how many days late it is.
- **Today**: yours, due today. The ones with a time come first.
- **Coming up (next 7 days)**: yours, due in the next 7 days. This group starts closed, showing only its name and how many there are: press the name to open the list. A follow-up further ahead is not on this page yet; it shows on the customer's **Sales CRM** tab.
- **Nobody has these yet**: every open follow-up at the store that nobody has, whatever its day. A follow-up whose person no longer works at the store, or can no longer use the Sales CRM, shows here too.

Each line starts with the customer's name. Press the name to open that customer's **Sales CRM** tab. With nothing to show, the page says "Nothing due. Add a follow-up from a customer's Sales CRM tab."

When you have follow-ups of your own due today or overdue, the **Dashboard** (`/dashboard`) shows a blue bar, for example "You have 3 follow-up(s) due today or overdue." Press it (**Open My day**) to go to the list. Follow-ups nobody has are not counted there.

## Work a follow-up: Call, Done, Snooze, Not needed
The buttons are the same on **My day**, on the customer's **Sales CRM** tab and on the **Sales team** page. They show only on a follow-up you may act on (see "Rules to know").
- **Call**: opens the phone's own dialer with the customer's number. On a computer it opens whatever calling program the computer has. It shows only when the customer has a phone on file. An extension typed after the number (for example "x12") is not dialed. Pressing it does not mark the follow-up done.
- **Done**: you did it. A box asks **What happened** (optional, up to 300 characters, for example "Reached her, coming in Saturday"). Press **Save**.
- **Not needed**: it no longer has to be done. The same box shows; press **Save**.
- **Snooze**: move it to a later day. Press **Tomorrow**, **In 3 days** or **Next week**: it moves as soon as you press, counted from today, not from the day it was due. Or choose a day under **Pick a day** and press **Save**; the day must be after today. The time and the person stay the same.
- **Take it**: shows on a follow-up nobody has. It becomes yours as soon as you press it.
- **Give to** (only for a person who manages the Sales CRM): choose the person and press **Save**. The list starts on the person who has the follow-up now, or on **Nobody yet** when nobody has it. Choosing **Nobody yet** leaves the follow-up with nobody.

Pressing **Done**, **Not needed**, **Snooze** or **Give to** a second time closes its box without changing anything. What you typed or chose in a box is not kept when you open another box or another follow-up.

Every button acts on the follow-up as your page shows it. If it changed hands since the page loaded (someone took it, it was given to another person, or the customer changed salesperson), nothing is saved and the page says "Someone else already took this follow-up. Reload the page." This is so for a manager too.

A follow-up marked **Done** or **Not needed** leaves every list. On the customer's **Sales CRM** tab, press **Finished lately** to see the last ten finished ones: the day, what it was, **Done** or **Not needed**, and what happened. One the program closed because the customer was deleted says "the customer was deleted".

## When a customer changes salesperson
- When a customer is taken, handed over or given to another person, that customer's open follow-ups that were the old salesperson's go to the new one.
- A follow-up on that customer that had been given to a third person stays with that person.
- When a customer with no salesperson gets one (for example when someone rings their next sale), that customer's open follow-ups that nobody had go to the new salesperson.
- **Remove salesperson** leaves the old salesperson's open follow-ups on that customer with nobody. They show under **Nobody has these yet** for anyone to take.

## The Sales team page (managers)
Side menu: **Sales CRM** → **Sales team** (`/clienteling/team`). Only for a person who manages the Sales CRM: it needs both permissions, the one to use the Sales CRM and the one to manage it. With only one of them the page sends you back to the dashboard.
- The table has one line per person who can use the Sales CRM at this store: **Salesperson**, **Customers** (how many customers are theirs), **Open follow-ups** and **Overdue**. At a store that belongs to a chain, the chain's admins have a line too.
- **No longer on the sales team** shows when someone who left the store, or who still works there but can no longer use the Sales CRM, still holds customers or follow-ups. A person whose name is not known shows as "Former employee". Reassign what they hold.
- **Follow-ups nobody has** shows how many there are and lists them, with the same buttons as **My day**. The list stops at 100; when there are more the page says so, for example "Showing the first 100 of 240."

## Reassign everything of one person (managers)
1. On the **Sales team** page, press **Reassign everything** on the person's line. The button shows only when the person has a customer or an open follow-up.
2. The box shows what will move: that person's **Customers** and **Open follow-ups**, with the numbers from the page.
3. Under **Give it all to**, choose who gets it: a person, or **Nobody (leave unassigned)** to leave everything with nobody. The list starts on **Choose…** with nothing chosen.
4. Under **Why**, type the reason if you want to.
5. Press **Reassign**. It stays off until you have chosen a person or **Nobody (leave unassigned)**. It is done as soon as you press it; the program does not ask a second time. **Cancel** closes the box without changing anything.

What moves: every customer of that person, each with its open follow-ups that were that person's, and also that person's open follow-ups on other people's customers. The page then says, for example, "Reassigned: 12 customer(s) and every open follow-up that person had." The number counts customers only, so it can say 0 when the person had follow-ups but no customers. Each customer's **History** shows the change as reassigned with others.

If it stops with "It could not be saved. Try again.", part may already have moved: the page shows what the person still holds. Press **Reassign everything** again to finish.

## Important dates
The customer's own **Birthday** shows first when it is on file. It is changed on the **Personal** tab, not here.

To add a date:
1. Under **Date**, choose **Anniversary**, **Partner's birthday** or **Other**.
2. Under **What is it**, type a name for the date (for example "Graduation"). It is required for **Other**. For the other two it is optional; when typed, the date is listed under that name.
3. Choose the **Month** and type the **Day**.
4. Under **Year (optional)**, type the year if you know it.
5. Press **Add date**. It stays off until a day is typed.

A date that does not exist (February 30, or February 29 of a year that has none) is refused with "That is not a real date. Check the month, the day and the year." Press **Remove** next to a date to take it off. The birthday has no **Remove**.

## What they like
1. Under **What they like**, fill what you know: **Ring size**, **Partner's name**, **Partner's ring size**, **Budget from**, **Budget to** and the **Style notes**.
2. Under **Metals**, tick every metal the customer likes.
3. Tick **Do not contact for sales** for a customer who asked not to be called or written to about sales.
4. Press **Save preferences**. "Saved." shows next to the button.

Nothing in this part is kept until **Save preferences** is pressed, the **Do not contact for sales** box included. A budget is an amount in dollars; **Budget to** cannot be below **Budget from**.

**Do not contact for sales** is about sales contact only. It does not stop the store's other messages, such as payment reminders or a repair that is ready. Today it is a mark for the staff to read: the program does not stop a person from writing a follow-up for this customer by hand. Once the box is saved, **Follow-ups** on this tab shows a warning line above the list: This customer is marked "Do not contact for sales". **My day** and the **Sales team** page do not show the warning, so open the customer's **Sales CRM** tab before you call about a sale.

## Notes
Under **Notes**, type a note and press **Add note**. Notes are for the staff only and are never shown to the customer. A note cannot be changed after it is saved; it can be removed with **Remove**.

- Writing a note needs the permission 'Write notes on layaways, pawn tickets, sales, repair tickets and customers' (managers, pawn clerks and repair technicians by default). Without it you read the notes but see no box to write one.
- With that permission you can remove your own notes. Removing someone else's also needs the permission 'Remove notes (anyone’s)' (managers by default). The program asks "Remove this note? It stays in the audit log." first.
- Notes written on a record that was merged into this customer show here too.

## Rules to know
- Anyone allowed to use the Sales CRM can take a customer nobody has, hand over or release their own, and fill dates and preferences or add a follow-up on any customer, whoever the salesperson is.
- Changing the salesperson of a customer who belongs to someone else, or giving a customer nobody has to another person, needs a person who manages the Sales CRM.
- Only people who work at this store, or the admins of its chain, can be a customer's salesperson, and a customer can be handed over only to someone allowed to use the Sales CRM.
- Every change of salesperson is recorded and cannot be erased. **History** shows the latest ones.
- Who may mark a follow-up **Done** or **Not needed**, **Snooze** it or take it: the person it is for; anyone allowed to use the Sales CRM when nobody has it, or when its person no longer works at the store or can no longer use the Sales CRM; and a person who manages the Sales CRM, on any follow-up.
- On a follow-up that is for someone else you see the line but no buttons.
- When you add a follow-up you can make it for yourself, for nobody, or for the customer's salesperson. A person who manages the Sales CRM can make it for anyone on the list. A follow-up can only be for someone who works at this store (or is an admin of its chain) and is allowed to use the Sales CRM.
- Giving a follow-up to another person with **Give to**, the **Sales team** page and **Reassign everything** need a person who manages the Sales CRM, which means both permissions.
- A button on a follow-up works only while the follow-up is still whose your page shows. If it changed hands since, nothing is saved; reload the page.
- What a follow-up says, how, and its time cannot be edited after it is saved. Only its day (**Snooze**) and its person can change. If it is wrong, mark it **Not needed** and write a new one.
- A finished follow-up (**Done** or **Not needed**) cannot be changed or reopened. Write a new one. A follow-up is never deleted.
- Days are the store's own calendar day, not the clock of the phone or computer you are on. "Today", days late and **Snooze** all count from the store's day.
- Deleting a customer closes their open follow-ups as not needed, with "the customer was deleted" as what happened. Restoring the customer does not reopen them. When two customer records are merged, the follow-ups move to the record that is kept, for the same people as before.
- The program sends nothing to the customer from a follow-up. **Text** and **Email** on a follow-up are only a label.

## Common questions
**Does having a salesperson stop other people from helping the customer?** No. Every customer is still seen and served by everyone at the store.

**Why does the customer page have no Sales CRM tab?** The store does not have the Sales CRM turned on, or you are not allowed to use it. Sol Jewelry Suite turns it on for a store; ask the owner. The owner gives the permission on **Settings** → **Roles** (`/settings/roles`), or to one person with **What they can do** on **Team** (`/team`). Also check you are on the full record: from the customer's dashboard, press **Edit customer**.

**A customer was rung up by someone else. Did they lose their salesperson?** No. Only a customer with no salesperson gets one automatically.

**Why do I not see Make this my customer?** The customer is already yours, or belongs to someone else and you do not manage the Sales CRM. Ask a manager to hand the customer over.

**Why does it say "This customer belongs to another salesperson. A manager can change it."?** The customer belongs to someone else and you are not allowed to manage the Sales CRM. A manager or the owner can change it.

**Why does it say "Someone just changed this customer's salesperson. Reload the page and try again."?** Someone else changed who has the customer a moment before you pressed the button. Nothing of yours was saved. Reload the page to see who has them now.

**I rang a sale and the customer still has no salesperson. Why?** The sale had no customer on it, or you are not allowed to use the Sales CRM. Open the customer's **Sales CRM** tab and press **Make this my customer**, or ask a manager.

**I chose Text on a follow-up. Did the customer get a text?** No. The program sends nothing from a follow-up. **Text** and **Email** only say how you plan to reach the customer; you send the message yourself.

**Why does it say "This follow-up is for someone else. A manager can change it."?** The follow-up is for another person who still works at the store, and you do not manage the Sales CRM. Only that person or a person who manages the Sales CRM can act on it.

**Why does it say "You can give a follow-up to yourself, to nobody yet, or to the customer's salesperson."?** When you add a follow-up, only a person who manages the Sales CRM can make it for anyone else. Choose **Me**, **Nobody yet** or the customer's salesperson under **For**.

**Why do I see a follow-up but no buttons on it?** It is for someone else who still works at the store. Only that person or a person who manages the Sales CRM can act on it.

**Can I change or reopen a follow-up I marked Done?** No. A finished follow-up stays as it is. Press **Add follow-up** and write a new one.

**Why is a follow-up of mine not on My day?** It is under **Coming up (next 7 days)**, which starts closed (press its name to open it); or it is due more than 7 days from now (open the customer's **Sales CRM** tab to see it), it was finished, or it now belongs to someone else, for example because the customer changed salesperson.

**Why does the dashboard not show the follow-ups bar?** It shows only when at least one follow-up of your own is due today or overdue. Follow-ups nobody has, and ones due later, do not count.

**Why does it say "Someone else already took this follow-up. Reload the page."?** The follow-up changed hands after your page loaded: someone took it, it was given to another person, or the customer changed salesperson. Nothing of yours was saved, even if you manage the Sales CRM. Reload the page to see who has it now, then press the button again if it is still needed.

**Why do I not see Sales team in the side menu?** It needs both permissions: the one to use the Sales CRM and the one to manage it. The owner gives them on **Settings** → **Roles** (`/settings/roles`).

**Why is the Reassign button off?** Nothing is chosen under **Give it all to** yet. Choose a person, or **Nobody (leave unassigned)**.

**Why does a follow-up show a line saying the customer is marked "Do not contact for sales"?** Someone ticked **Do not contact for sales** for this customer under **What they like**. It is a warning for the staff; it does not stop a follow-up.

**Why does it say "This follow-up is already finished."?** Someone marked it done or not needed just before you pressed. Reload the page.

**Why does it say "Pick a day after today."?** A follow-up can be snoozed only to a later day. Choose tomorrow or after.

**A salesperson left the store. What happens to their customers and follow-ups?** Their open follow-ups show under **Nobody has these yet** on **My day**, for anyone to take. Their customers stay under their name until a manager opens **Sales team**, finds them under **No longer on the sales team** and presses **Reassign everything**.
