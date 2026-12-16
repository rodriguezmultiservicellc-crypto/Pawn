# Storefront API sandbox + Sol approval for production — short plan

Date 2026-12-16. Build AFTER the pickup-QR / order-photos work. Builders write the code.

## Decisions (Eddy, 2026-12-16)
1. A SANDBOX: a demo shop ("Sol Demo Jewelers") with made-up pieces, photos and tax lines, on
   Stripe TEST mode (Sol's own test key, new Vercel env, never the live key). Its pieces are
   restored every night. Developers get `sf_test_…` tokens for it from /developers (self-service,
   rate-limited, email-verified or captcha — decide at build) and every route, order, ping and error
   behaves like live.
2. **Going to production is approved by Sol (the superadmin), not the store owner** — "the store
   owner doesn't really understand what that means". So:
   - An owner who adds a website gets it as **waiting for Sol's approval**: no live token can be
     made, the site is not billed, the API answers a clear error for it.
   - The owner (or the developer through the owner) asks for go-live; the superadmin reviews on a new
     Admin screen (site, hosts, who asked, the sandbox activity if any) and **approves** or
     **declines** with a reason. Approval is audited. Only then is the live token made (shown once,
     to the OWNER on their Websites page — Eddy, 2026-12-16: "the owner gets the token").
   - Existing live sites (Eddy's Jewelers / eddysjewelers.com) are grandfathered as approved.
   - A site's billing (rule 70) starts at approval, not at creation.

## DB (one patch)
- `storefront_sites.approval` pending | approved | declined (+ requested_at/by, decided_at/by,
  decline_reason), CHECK, written only by functions (guard flag), existing rows → approved.
- Token kind live | test; a live token only for an approved site; test tokens only on the demo shop.
- Demo shop tenant + its nightly reset (cron, rule 66).

## Tasks
Patch (dry run → apply) · token creation gated on approval · API error for a pending site ·
Admin > Website approvals (superadmin) · owner screen shows the state + "Ask Sol to go live" ·
billing counts approved sites only · sandbox shop seed + Stripe test key path + nightly reset ·
/developers: sandbox section + get a test token · docs (rule 67), What's new, CLAUDE.md rules 69/70.
