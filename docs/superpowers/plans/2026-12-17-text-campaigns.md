# Sol — build plan: text campaigns with a credit balance

Date: 2026-12-17. Status: BUILT 2026-12-18 (C1-C5) with the recommendations D1-D8; see CLAUDE.md rule 83. Deviation: no store switch (has_text_campaigns) — the marketing registration being verified is the gate.

Eddy, 2026-12-17: "look at https://la.paracubasolutions.com/sms/campaigns"
(Luna Azul's SMS campaigns), then "credit balance like luna azul, build a plan".

Read for this plan: Luna Azul's campaigns (READ ONLY, its own lane —
`src/src/app/(dashboard)/sms/campaigns/*`, `src/src/actions/sms-campaigns.ts`,
`src/src/actions/sms-credit.ts`, `src/src/lib/messaging/credit.ts`), and in Sol
rules 17, 39, 53, 56, 66, 68, 70, 76, 77, 80 of CLAUDE.md. Sol's code is the
source of truth; Luna Azul's is a model, never copied (rule 17).

## 1. What we are building

A store sends ONE text to MANY of its customers at once (a sale, new arrivals,
holiday hours), paid from a prepaid **text credit** balance the store tops up.
Every text sent draws its cost from that balance; when the balance would not
cover a campaign, the campaign does not start.

## 2. Luna Azul's version (what we keep, what we change)

| Luna Azul | Sol |
|---|---|
| Audience: customers or imported leads; "added since"; leave out who got earlier campaigns; tick / search | Same picker, Sol's own filters (§5). Leads: decision D2. |
| Send type marketing / notice | Marketing only in v1 (decision D3). |
| Writer with SMS parts (GSM-7 / UCS-2) and cost | Same — one pure, tested `smsParts()` |
| Queue, Stop / Resume, detail page with delivery | Same, on Sol's cron + `withCronLog` (rule 66) |
| Do-not-send list (imported) | Sol already has the yes / no / STOP records (rule 39) and "Do not contact for sales" (rule 68). An extra imported list only if D2 brings leads. |
| Credit account: prepay OR postpay (limit), low-balance threshold, ledger of top-up / payment / adjustment posted BY THE SUPERADMIN, usage = every message charge | Prepay only (D4). Ledger is append-only and the BALANCE IS THE DATABASE'S (rule 19 style). Top-up by the store's card through Sol's Stripe (D5) AND superadmin entries. |
| Rate: one platform rate per SMS ($0.015) | One rate per SMS PART, set on Admin (D1). |

## 3. Rules that do not move

1. **Who may get a campaign text = `messageBlock()`** (rule 68, `src/lib/clienteling/messages.ts`):
   `text_consent = 'yes'` (rule 39) AND `marketing_opt_in` AND not banned AND
   not "Do not contact for sales" AND contact preference not none AND a phone.
   The SAME function, never a copy — checked when the audience is built AND
   again for each text at send time (a customer who said no after the campaign
   started is skipped, counted "skipped", never charged).
2. **Every text goes out through dispatch** (rule 39/80). A new narrow way out,
   `dispatchCampaignText` beside `dispatchInboxReply` /
   `dispatchLiveOrderText`: SMS only (never WhatsApp — a marketing WhatsApp
   needs MARKETING templates, rule 80), the STOP footer ALWAYS (`alwaysFooter`),
   `message_log` kind `campaign_text` with `related_campaign_id`.
3. **The carriers must allow it.** Eddy's Jewelers' approved A2P campaign is
   `ACCOUNT_NOTIFICATION`. Marketing on it breaks the registration. Phase C5
   registers a MARKETING campaign on the store's Messaging Service through
   "Set up texting" (rule 17's onboarding) — **no campaign is sent from a
   store until its marketing registration is VERIFIED** (checked at send).
4. **Money is the database's.** Balance = SUM of an append-only ledger,
   written only by SECURITY DEFINER functions; numeric(18,4); charge per part
   × rate frozen on the campaign at start. No app code writes a balance.
5. **Quiet hours.** Campaigns send only 9:00–20:00 in the SHOP'S timezone
   (rule 18; TCPA/FL telemarketing). Outside it the queue waits.
6. **Permission** (rule 56): new keys `comms.campaigns` (create / send / stop;
   managers by default) and `comms.campaign_credit` (buy credit; owner always,
   managers when given). The store switch `tenants.has_text_campaigns`
   (Admin > Tenants > Modules, off by default).

## 4. Data (patch C1)

- `text_credit_entries` — the ledger. tenant, kind (`topup` | `charge` |
  `refund` | `adjustment`), amount numeric(18,4) (+ in, − out), campaign_id
  (charge / refund), stripe_session / payment_intent (topup, UNIQUE — a webhook
  twice books once), note, who, when. Append-only (guard trigger), RLS on, NO
  policy. Written ONLY by `text_credit_topup()`, `text_credit_charge()`,
  `text_credit_refund()`, `text_credit_adjust()` (superadmin, reason required).
- `text_credit_balance(tenant)` — the SUM; `text_credit_settings` — the
  platform rate per part (Admin), low-balance threshold per store.
- `text_campaigns` — name, body, status (`draft` | `queued` | `sending` |
  `paused` | `done` | `stopped`), rate frozen at start, parts, audience filter
  as JSON (for the record), counts (queued / sent / failed / skipped),
  created_by, started / finished.
- `text_campaign_recipients` — one per customer (UNIQUE campaign + customer),
  phone frozen, status (`queued` | `sent` | `failed` | `skipped`), skip
  reason, message_log id, charged parts.
- All: RLS on, NO policy, service role after the permission check; lists in
  TS AND CHECKs (change both). In the data export except nothing secret; not
  copied by `tenant_copy_setup`.

## 5. Audience (C2)

Built on the SERVER from the store's own data, paged past 1,000 (rule 22):
- everyone who may get a marketing text (rule 3.1);
- filters: last purchase within / before N days, has a pawn on file, a
  layaway open, a salesperson, a birthday month, a wish-list piece of a kind,
  language (EN / ES body chosen per customer when both are written);
- leave out who got any of the chosen earlier campaigns (by phone key —
  `text_phone_key`, rule 77);
- one text per PHONE even when two customers share it;
- the screen shows: N may receive, M left out and why (no yes to texts, no
  marketing yes, banned, do-not-contact, no phone, already sent).

Cap: 5,000 recipients per campaign (Luna Azul caps too); more = split.

## 6. Cost and the credit check (C2–C3)

- `smsParts(body + footer)`: GSM-7 160 / 153, UCS-2 (emoji, ñ is GSM-7 but
  many accents are not) 70 / 67 — pure, tested against Twilio's own
  examples. The writer shows parts and the warning, like Luna Azul.
- Cost shown = recipients × parts × rate (whole cents in the UI, numeric(18,4)
  in the DB).
- **Start** = `text_campaign_start()`: re-builds nothing — takes the recipient
  rows, freezes the rate, and REFUSES (`credit_short`) when balance < queued
  × parts × rate. It does NOT charge yet.
- **Each text** = `text_credit_charge()` the moment Twilio ACCEPTS it (that is
  what Twilio bills RMS for), parts from Twilio's answer (`num_segments`) ×
  frozen rate. A text refused before Twilio took it = no charge. Twilio's
  later "undelivered" is still charged (Twilio charged RMS) — the detail page
  says so. An UNCERTAIN send (rule 68 wording) is charged as sent and marked
  "may have gone out".
- The balance may not go below zero: the sender stops the campaign
  (`paused: credit`) when the next text would.

## 7. Sending (C3)

- Cron `/api/cron/text-campaigns` every minute (`withCronLog`, `CRON_JOBS`,
  vercel.json): claims up to N recipients per store per run (lease, like
  storefront pings — rule 69), respects quiet hours and Twilio's MPS for one
  number (A2P brand tier — start at 1 text / second per store, 40 per run).
- Per recipient: `messageBlock` again → `dispatchCampaignText` → charge →
  recipient row. Stop = no new claims; Resume = claims again.
- Delivery: the existing Twilio status callbacks (if wired) or a nightly read
  of `message_log` statuses for the detail page.
- STOP replies already come into the Text inbox (rule 77) and set
  `text_consent = 'no'` → later sends skip them.

## 8. Buying credit (C4)

- Settings → Text credit (`comms.campaign_credit`): balance, statement
  (ledger with a running balance, CSV), **Buy credit** $25 / $50 / $100 / other
  (min $10) → Stripe Checkout on **Sol's platform account** (Sol sells the
  credit; rule 70's `platformStripeReady`), webhook → `text_credit_topup()`
  idempotent on the session id. Receipt from Stripe.
- Admin > Text credit: every store's balance; post an adjustment (reason);
  the rate per part; low-balance threshold default.
- Low balance: banner on the campaigns page + one email to the owner when it
  drops under the threshold (`text_credit_low_notified_at`, reset on top-up).
- Refund of unused credit: by hand by the superadmin (adjustment) — D6.

## 9. The marketing registration (C5)

"Set up texting" gains a second A2P campaign: use case MARKETING (or MIXED) on
the same brand and Messaging Service, its own sample messages (EN / ES) and
the opt-in description ("customers say yes at the counter; the yes is recorded
in Sol with who and when"). Reviewed by carriers (days). `texting_setups`
gains `marketing_campaign_sid` / `_status`; the campaign page and the sender
refuse until it is VERIFIED.

## 10. Phases

| # | What | Size |
|---|---|---|
| C1 | Ledger + balance + rate (DB, functions, guards), Admin adjustments, Settings → Text credit (read only) | M |
| C2 | Campaign writer: audience, filters, parts + cost, drafts | M |
| C3 | Queue + cron + Stop / Resume + charge per text + detail page | M |
| C4 | Buy credit with Stripe Checkout, statement, low-balance email | S–M |
| C5 | Marketing A2P registration in "Set up texting" | S |

C5 can run in parallel with C1–C2 (carrier review takes days). Nothing sends
before C3 AND C5.

Every phase: user guide (`docs/user-guides/text-campaigns.md`), `npm run kb`,
What's new (store side) / Admin updates (rate, adjustments), CLAUDE.md rule,
permission keys in the catalog (rule 56), EN + ES.

## 11. Decisions for Eddy (recommendation first)

- **D1 Rate per SMS part.** Twilio charges RMS about $0.0083 per part plus
  carrier fees (~$0.003–0.005). Luna Azul charges $0.015 per SMS.
  Recommended: **$0.02 per part**, set on Admin (changeable; a running
  campaign keeps its frozen rate).
- **D2 Leads (imported numbers).** They cannot receive a campaign until they
  say yes (rule 39). Recommended: **no leads in v1** — campaigns go to
  customers who said yes; a later "text JOIN to opt in" keyword can bring new
  people in properly.
- **D3 Notice campaigns** (non-marketing: "we are closed Monday"). Recommended:
  **marketing only in v1**; notices need only text consent, add later.
- **D4 Prepay only** (Luna Azul also has postpay with a limit). Recommended:
  **prepay only** — no collections.
- **D5 Top-up by card** in Sol (Stripe Checkout) as well as superadmin
  entries. Recommended: **yes**.
- **D6 Unused credit** — refundable on request, or not refundable.
  Recommended: **refundable by hand on request** (simpler for trust; say so
  in the terms).
- **D7 Free starter credit** for stores (e.g. $5) to try it. Recommended: no,
  comp stores get adjustments by hand.
- **D8 Eddy's Jewelers** (comp). Recommended: comp covers the plan, NOT texts
  — RMS pays Twilio per text; give it credit by adjustment when wanted.

## 12. Must not break

- Automatic reminders and replies (rules 39, 77, 80) never draw credit and
  never wait on it.
- No text without `text_consent = 'yes'`; marketing also needs the marketing
  yes; STOP stops everything.
- The balance can only be read from the ledger; a webhook delivered twice adds
  credit once; a cron run that dies never sends a recipient twice (lease +
  status checked in the claim).
- Another store's customers / credit are never reachable (tenant filter +
  service role after the check).

## 13. Not in this build

WhatsApp campaigns (need MARKETING templates per campaign), MMS / pictures,
A/B tests, scheduling for a later date (v2: a `send_after` on the campaign),
leads import, postpay credit lines.

## 14. Not verified

Twilio's current per-part price for 10DLC (check before D1); whether
"Set up texting" can add a second campaign to an approved brand through the
API without a new brand review (Twilio docs say yes for a new use case —
confirm in C5); the MPS tier of Eddy's Jewelers' brand.
