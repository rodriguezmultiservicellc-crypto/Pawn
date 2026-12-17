# Sol texting as an ISV on RMS's Twilio — plan (2026-12-17)

Decisions (Eddy, 2026-12-17):
- ONE Twilio account for all stores: RMS's company account (Luna Azul uses it too).
- Every store that texts gets its own subaccount, A2P brand (legal name + EIN),
  campaign, Messaging Service and number. A number is never shared across
  businesses (carrier rule).
- $99 texting setup (one time) — registration + the store's own number.
- $29 / month two-way texting (rule 77's inbox) on the same number.
- The system's own messages (reminders, ready, layaway) come with the plan.
  A store without texting setup gets email.
- Sol uses its OWN Main API key on RMS's account, never the auth token.
- First store: Eddy's Jewelers (off the temporary rule-17 exception).

## Waiting on Eddy
1. In RMS's Twilio console: create a **Main** API key named "Sol Jewelry
   Suite"; put on Vercel project "pawn" (Production): `TWILIO_ACCOUNT_SID`
   (RMS's AC…), `TWILIO_API_KEY_SID` (SK…), `TWILIO_API_KEY_SECRET`. Redeploy.
2. Eddy's Jewelers: legal name as on the IRS paperwork + EIN.
3. Confirm with Twilio support (one message): "ISV, subaccount + own A2P brand /
   campaign / number per end business" — and whether RMS's primary customer
   profile is already approved (Luna Azul registered it).

## Build (in order)
1. `src/lib/twilio/platform.ts` — the Main-key client (server only); refuses to
   act on any subaccount not in `texting_setups` (never Luna Azul's).
2. `texting_setups` table (one per store; RLS on, NO policy): subaccount SID,
   customer profile, brand, campaign, messaging service, number, `step` +
   status per step, Twilio's rejection reasons. Each step idempotent and
   resumable (a stopped run picks up where it was).
3. Admin > Tenants > store > **Set up texting** (superadmin): reads the store's
   legal name / EIN / address / contact / website / sample messages, shows
   them for review, then runs: subaccount → secondary customer profile →
   A2P brand → campaign (use case: account notifications / customer care) →
   buy a local number in the store's area → Messaging Service. Status shown
   while carriers review (days). Nightly job polls review status
   (`withCronLog`, `CRON_JOBS`).
4. Sending: `dispatchMessage` uses the store's subaccount + Messaging Service
   when its setup is approved; otherwise the store's own Twilio settings (until
   moved) or email. Consent rules (rule 39) unchanged.
5. Inbound / two-way (rule 77): the inbox webhook on the store's own number;
   signature checked with the SUBACCOUNT's credentials. Turned on by the $29
   add-on only.
6. Billing (rule 70 writer): `texting_setup` one-time $99 (an invoice item on
   the next bill, no proration) and add-on `two_way_texting` $29 / month;
   prices on Admin > Add-ons billing; comp stores pay nothing.
7. Eddy's Jewelers: run the setup, wait for approval, switch sending, then
   remove its copied Luna Azul token from Vault and the rule-17 note.

## Not decided
- Texts included per plan / overage price (messaging overage on the sheet).
