<!-- summary: Card payments with Stripe: setting up the store's Stripe account and card reader, tips, the reader screen picture, and charging sales, pawn and layaway payments on the reader. -->
<!-- keywords: card reader, Stripe, terminal, WisePOS, S700, pair reader, card machine, tip, tips, declined card, charged but not recorded, online payments, webhook, tarjeta, lector de tarjetas, terminal de tarjetas, propina, pago con tarjeta, tarjeta rechazada, máquina de tarjetas, pagos en línea -->
<!-- pages: /settings/card-reader -->
<!-- permission: settings.card_reader, pos.sell -->
# Card reader and Stripe

## What it is
Sol Jewelry Suite takes card payments through Stripe. A Stripe card reader at the counter (for example a WisePOS E or an S700) is paired with the store once; after that, a sale, a pawn payment or a layaway payment can be sent to the reader and the customer taps, inserts or swipes their card. A store without a paired reader can still take cards on its own card machine and type in what the slip says.

The same Stripe account is used for online payments (pawn payoff and layaway links, the website store and live sales) when the store has set them up.

## How to get there
Side menu: **Settings** → **Card reader** (`/settings/card-reader`). The card shows on the Settings page only in a store with retail.

Anyone with the permission "Card reader" can open the page (by default managers, plus the owner). Only the owner (or a chain admin) can change it: pick the Stripe account, pair or remove a reader, and change tips and the reader screen.

## Choose the Stripe account (owner)
The **Stripe account** box shows which account card charges run on, marked LIVE or TEST.
1. Pick one:
   - **Stripe Connect (under RMS)**: the store opens its own Express account under the Sol Jewelry Suite platform. This is done on Settings → Integrations (`/settings/integrations`) with **Connect with Stripe** (or **Continue onboarding** if Stripe still needs information).
   - **The shop’s own Stripe key**: paste the secret key from the store's own Stripe dashboard (Developers → API keys) in **Secret key**. Sol Jewelry Suite checks it with Stripe and stores it encrypted. If a key is already saved, leave the box blank to keep it.
2. Press **Save Stripe account**.

Changing the account unlinks the paired reader (a reader belongs to one Stripe account). Pair it again on the new account.

### Online payments on the store's own account
With the store's own key saved, the box **Online payments on this account** says whether customers can pay online. Saving a new key already tries to set this up; if the box still says it is not set up yet, press **Set up online payments**. Sol Jewelry Suite then registers itself with that Stripe account so it can record every online payment. Until this is done, customers are not offered online payment at all. **Set up again** redoes it if ever needed.

## Pair a reader (owner)
The store's address (street, city, state, ZIP) must be filled in on Settings → General first; Stripe needs it to place the reader.
1. On the reader, open its settings and generate a pairing code.
2. On the Card reader page, under **Pair a reader**, type the words the reader shows in **Registration code**.
3. Give it a **Reader name** (for example "Front counter").
4. Press **Pair reader**.

The **Paired reader** box then shows its name, whether it is **Online** or **Offline**, the device and the **Reader ID**. To pair a different one, use **Replace the reader**. **Remove reader** unlinks it from Sol Jewelry Suite (it stays registered on Stripe); card payments then use the card machine until a reader is linked again.

If a reader is already registered on the same Stripe account, it is listed under **Readers on this Stripe account**. Press **Use this reader** to link it without a pairing code.

## Tips on the reader (owner)
In the **Tips** box, tick **Ask for a tip on the card reader** and fill in up to three **Tip choices (%)** (whole numbers from 1 to 100, shown on the reader in that order). Press **Save tips**. A reader must be paired first. Tips are turned on only if Stripe accepts the settings; a change can take a few minutes to reach the reader.

A tip is added to the card charge on top of the sale. It is never part of the sale total or the balance, and it is credited to the employee who ran that card payment. The **Tips** report shows each employee's tips. Pawn and layaway payments on the reader never ask for a tip.

## The reader screen picture (owner)
In the **Reader screen** box, choose a JPG or PNG picture (your logo works well) and press **Send to reader**. It is fitted to the reader's tall screen, never cropped. It shows within a few minutes, or right away after restarting the reader. **Back to Stripe screen** takes it off (tips are not changed).

## Charge a sale on the reader
On New sale, once the cart is ready:
- Press **Card reader** under the total to send the whole sale straight to the reader, or
- Press the Charge button, choose **One payment** → **Card (terminal)**, then in the card popup pick **Card reader** and press the "Send … to the reader" button, or
- Choose **Split payment**, enter the other payments (for example cash), and tick **Charge the rest on the card reader**.

The screen says to ask the customer to tap, insert or swipe their card. Then:
- Approved: the sale completes. If the customer added a tip, the banner shows it.
- Declined: the reason shows. Press **Try again** (the customer can use another card) or **Cancel card charge**.
- Taking too long: press **Keep waiting** or **Cancel card charge**.

When the card charge does not go through, the unpaid sale is normally withdrawn and you stay on New sale to take the payment another way. If part of it was already paid (a split), the sale stays saved and open: press **Open the sale** and take the rest on its page.

To use the store's card machine instead, pick **Card machine** in the card popup, run the card on the machine, copy the **Last 4 digits** and **Card brand** from the slip, and press **Record card payment**.

## Take a pawn or layaway payment on the reader
1. Open the pawn ticket and press **Record payment**, or open the layaway and press **Add layaway payment**.
2. Enter the amount as usual and pick **Card** (pawn) or **Card (terminal)** (layaway).
3. Choose **Card reader** (or **Card machine** to type the slip from your own machine).
4. Press the "Send … to the reader" button.
5. When the card is approved, the screen says "Card approved" with the amount recorded. Press **Done**.

Paying several tickets or layaways of one customer together can also go on the reader as one card charge.

## Booked only once the card is approved
For a pawn or layaway payment, NOTHING is put on the ticket or layaway until the card is approved. Sol Jewelry Suite first works out the payment, sends it to the reader, and records it only after Stripe says yes.
- A declined or cancelled card leaves the ticket exactly as it was. The screen says the charge was cancelled and nothing was recorded. Take the payment another way.
- Closing the popup while the reader is still waiting cancels the card charge, so a charge is never left hanging.
- The card is charged exactly the payment amount.

## A card charged but not recorded
Rarely, the card is charged but the payment cannot be put on the ticket (for example the ticket changed, the layaway was already paid off, or the amount no longer matches). The screen then says the card WAS charged and the payment could not be recorded. Sol Jewelry Suite notes it in the audit log for a manager. Do not charge the card again. Tell a manager or the owner: either record the payment by hand (as a card payment on the card machine), or refund the charge in Stripe.

## Rules to know
- Changing the account, pairing, tips and the reader screen: owner or chain admin only.
- Taking card payments at the counter: anyone allowed to take that payment (for sales and layaways, the permission "Sell, returns, layaways, online and live orders").
- A tip is never part of the sale, never part of what is owed, and never asked for on pawn or layaway payments.
- Online payments are offered to customers only once the store's Stripe account is set up to record them.
- Voiding a sale paid on the reader refunds the card through Stripe first; if Stripe refuses, the sale is not voided. Card-machine payments are refunded on the machine.

## Common questions
**The page says the Stripe account is not set up. What do I do?** The owner chooses an account under **Stripe account** (or finishes Stripe Connect on Integrations), then pairs the reader.

**Pairing fails with an address message. Why?** Stripe needs the store's full address. Fill it in on Settings → General, then pair again.

**The reader shows Offline. Can I still take cards?** Not on the reader until it is online again. Use **Card machine** in the meantime.

**The card was declined on a pawn payment. Was anything recorded?** No. Nothing goes on the ticket until a card is approved.

**Why didn't the reader ask for a tip on a pawn payment?** Pawn and layaway payments on the reader never ask for a tip; only sales do, and only when tips are turned on.

**Customers cannot pay online. Why?** On the store's own Stripe key, the owner must press **Set up online payments** on the Card reader page.
