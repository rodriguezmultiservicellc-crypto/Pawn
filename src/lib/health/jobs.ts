/**
 * The scheduled jobs and how long each may go without a successful run before
 * Admin > System health calls it late (patches/0234). Pure.
 *
 * The keys are the route folder names under src/app/api/cron (the name
 * withCronLog writes) and MUST match vercel.json — jobs.test.ts fails when a
 * job is added there and not here, or the other way round. `maxGapHours` is
 * the schedule's own gap plus slack; a job that only runs on weekdays
 * (`weekdays`) is never late across a weekend.
 */
export const CRON_JOBS: Record<string, { maxGapHours: number; weekdays?: true }> = {
  'refresh-spot-prices': { maxGapHours: 2 },
  'refresh-ofac': { maxGapHours: 26 },
  'maturity-reminders': { maxGapHours: 26 },
  'layaway-reminders': { maxGapHours: 26 },
  'repair-ready-reminders': { maxGapHours: 26 },
  'lifecycle-messages': { maxGapHours: 26 },
  'release-buy-holds': { maxGapHours: 26 },
  'release-online-orders': { maxGapHours: 1 },
  'leadsonline-export': { maxGapHours: 26 },
  'purge-customer-files': { maxGapHours: 26 },
  'leadsonline-send-tickets': { maxGapHours: 26 },
  'leadsonline-no-transactions': { maxGapHours: 26 },
  // Runs 13:00–21:30 UTC on weekdays: its own longest gap is the night (15.5 h).
  'ebay-sync': { maxGapHours: 17, weekdays: true },
  'refresh-google-reviews': { maxGapHours: 7 },
  'send-email-campaigns': { maxGapHours: 1 },
  'embed-market-data': { maxGapHours: 1 },
  'sunbiz-sync': { maxGapHours: 26 },
  'sync-laser-orders': { maxGapHours: 1 },
  'data-exports': { maxGapHours: 1 },
  'return-card-refunds': { maxGapHours: 2 },
  'health-check': { maxGapHours: 26 },
  'clienteling-followups': { maxGapHours: 26 },
  // Hourly: the day-before reminder of Sales CRM appointments (patches/0327).
  'appointment-reminders': { maxGapHours: 3 },
  // Every minute: the pings to shops' websites (patches/0254).
  'storefront-deliver': { maxGapHours: 1 },
  // Every minute: text campaigns go out (patches/0310); quiet hours leave nothing to do at night.
  'text-campaigns': { maxGapHours: 1 },
  // Hourly: what Twilio really charged for campaign texts (patches/0314).
  'text-campaign-costs': { maxGapHours: 3 },
  // Every minute: the sales channels' outbox — Shopify / WooCommerce (patches/0275).
  'channel-outbox': { maxGapHours: 1 },
  // Daily: Tocoloro's website style catalog (patches/0257); a missed day changes nothing.
  'style-catalog': { maxGapHours: 48 },
  // Nightly: the Storefront API sandbox goes back to its pieces (patches/0267).
  'storefront-sandbox-reset': { maxGapHours: 26 },
  // Nightly: the channel check (Shopify + WooCommerce) — webhooks, drift, what Sol sends again (patches/0276, 0283).
  'channel-reconcile': { maxGapHours: 26 },
  // Daily: each store's connected Instagram account still answers (patches/0335).
  'social-channel-check': { maxGapHours: 26 },
  // Every minute: the social posting queue — auto-queue, then publish to Instagram (patches/0336).
  'social-publish': { maxGapHours: 1 },
  // Every 5 minutes: WooCommerce orders read from each site, in case a webhook was lost (patches/0283).
  'channel-poll': { maxGapHours: 1 },
  // Daily: a store whose promo months ended without both reviews goes to list price (patches/0289).
  'promo-expiry': { maxGapHours: 26 },
  // Daily: the carriers' review of each store's texting brand / campaign (patches/0301).
  'texting-review': { maxGapHours: 3 },
}

export type JobState = 'ok' | 'late' | 'failing' | 'not_seen'

/**
 * A job's state from its last successful run and its last run (ms since
 * epoch, null = none since logging began at `since`):
 *   late     — no success for longer than its gap (weekday jobs: weekdays only)
 *   failing  — its LAST run failed (it may still be within its gap)
 *   not_seen — no run at all yet, and logging began less than a gap ago
 */
export function jobState(
  job: string,
  lastOkMs: number | null,
  lastRunOk: boolean | null,
  nowMs: number,
  sinceMs: number,
): JobState {
  const def = CRON_JOBS[job]
  if (!def) return 'ok'
  const gapMs = def.maxGapHours * 3_600_000
  const from = lastOkMs ?? sinceMs
  const waited = def.weekdays ? weekdayMs(from, nowMs) : nowMs - from
  if (waited > gapMs) return lastOkMs === null && nowMs - sinceMs <= gapMs ? 'not_seen' : 'late'
  if (lastRunOk === false) return 'failing'
  return lastOkMs === null ? 'not_seen' : 'ok'
}

/** Milliseconds between two instants that fall on Monday–Friday (UTC). */
function weekdayMs(from: number, to: number): number {
  let total = 0
  let t = from
  while (t < to) {
    const d = new Date(t)
    const next = Math.min(to, Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1))
    const day = d.getUTCDay()
    if (day !== 0 && day !== 6) total += next - t
    t = next
  }
  return total
}
