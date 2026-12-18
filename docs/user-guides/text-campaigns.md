<!-- summary: Text campaigns: sending one text to many customers (a sale, new arrivals), who can get one, what it costs, and buying the store's text credit. -->
<!-- keywords: text campaign, campaign, bulk text, mass text, text blast, send a text to all customers, promotion, marketing text, sale announcement, SMS campaign, text credit, buy credit, balance, prepaid, cost per text, SMS part, quiet hours, STOP, template, campaign template, saved message, leave out, plantilla, plantilla de campaña, dejar fuera, campaña de textos, campaña, texto masivo, enviar a todos los clientes, promoción, texto de promociones, crédito de textos, comprar crédito, saldo, costo por texto -->
<!-- pages: /campaigns, /campaigns/new, /campaigns/templates, /settings/text-credit -->
<!-- permission: customers.text_campaigns, customers.text_credit -->
# Text campaigns

## What it is
A campaign sends ONE text to many customers at once: a sale, new arrivals, holiday hours. It is a marketing text, so it goes ONLY to customers who said yes to texts AND said yes to marketing. Each text is paid from the store's prepaid **Text credit**.

## How to get there
- Side menu: **Messaging** → **Campaigns** (`/campaigns`).
- The balance and buying credit: **Settings** → **Text credit** (`/settings/text-credit`), or **Add credit** on the Campaigns page.

## Before the first campaign
Phone carriers must approve the store's marketing texts first. Sol does that registration for the store (it takes a few days) and campaign texts come from their own store number. Until it is approved, the Campaigns page says so: you can write campaigns, but not send them.

## Send a campaign
1. Press **New campaign**.
2. To start from saved words, pick one under **Start from a template** (yours, or one ready-made by Sol), then change what you need. Give it a name (only staff see it) and write the words in English. Spanish words are optional: customers whose language is Spanish get them when you write them.
3. Under each box you see the text exactly as the customer gets it: the store's name first (when your words do not already say it) and the STOP line last. It also shows how many SMS parts it takes and the cost of one text. Accents (á, é, í, ó, ú) and emoji make a text use more parts; the page lists those characters.
4. Press **Save draft**.
5. Under **Who gets it**, pick the customers: language, last purchase, birthday month, only pawn customers, only open layaways, a salesperson (with the Sales CRM), and earlier campaigns to leave out. Press **Build list**.
6. The page says how many customers will get it and how many were left out, and why. Below it, **Who will get it** lists each customer and phone number. Press **Leave out** to take one person off this campaign (building the list again brings them back).
7. Under **Send** check the cost against the **Text credit**. Tick the box that you are sending a marketing text and press **Start sending**.
- A list older than a day must be built again before starting.
- One text per phone number, even when two customers share it.

## Templates
Save words you send again and again (a holiday sale, "we buy gold").
- On a campaign draft, press **Save as template** to keep its name and words.
- On the Campaigns page press **Templates** (`/campaigns/templates`): **Add a template**, **Edit** or **Remove** your own, and see Sol's ready-made ones. **Use in a new campaign** opens a new campaign with those words; **Copy to my templates** makes a ready-made one yours to change.
- A template is only words: the list and sending are done on each campaign, as above.

## While it sends
- Texts go out a few each second, only between 9:00 and 20:00 store time. A campaign started at night waits until morning.
- The page updates by itself: **Sent**, waiting, **Not sent**, refused and **May have gone out**, and the cost so far.
- **Pause** stops it for now; **Resume** continues where it stopped. **Stop** ends it for good: what has not gone out yet is not sent.
- Every text is checked again just before it goes: a customer who said no, replied STOP, changed phone, or was banned since the list was built is skipped and not charged.
- When the credit runs out the campaign pauses by itself. Add credit and press **Resume**.
- Sometimes the page says the texts are waiting on Sol: Sol is topping up the texting account. They go out by themselves as soon as it is done, and nothing is charged while they wait.

## What it costs
- Each text costs its SMS parts times the rate shown on **Text credit** (a plain text up to 160 characters is one part). A campaign keeps the rate it started with.
- A text is charged when the phone company takes it. Skipped and refused texts are not charged. A text whose answer was lost ("may have gone out") is charged: it probably went.
- Automatic reminders, ready notices and inbox replies never use the text credit.

## Buy text credit
1. Open **Settings** → **Text credit**.
2. Press $25, $50 or $100, or type another amount from $10 to $1,000 and press **Buy**.
3. Pay by card on the secure Stripe page. You come back to Text credit and the credit is there.
- The statement lists every purchase, each campaign's texts by day, and any adjustment by Sol, with the balance after each.
- **Low-balance email**: the owners get one email when the balance falls under this amount. Leave it empty to use Sol's default.
- Unused credit can be refunded on request: contact Sol.

## Common questions
**Why are so few customers on the list?** Only customers who said yes to texts AND to marketing can get a campaign. Record both on the customer's page when they agree. The list page shows how many were left out for each reason.

**Can I send a test to just one person first?** Build the list, then press **Leave out** on everyone but that person. The test still needs the store's marketing texts to be approved and text credit, like any campaign.

**Can I put the customer's first name in the text?** Not yet. Campaign texts are sent exactly as written, the same to everyone.

**What happens when a customer replies STOP to a campaign?** They are marked "no texts" by themselves and get no more texts from the store, campaigns or reminders.

**Who can send campaigns?** Anyone whose role has "Write and send text campaigns to customers"; buying credit is "Buy text credit for campaigns". Managers have both by default; the owner can change it under Roles.
