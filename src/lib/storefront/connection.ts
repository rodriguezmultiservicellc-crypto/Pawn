/**
 * The ONE status line on a website's card in Settings → Online store → Manage
 * websites (Eddy, 2026-12-16: "does the client need to see it?" — the owner
 * sees whether the website is connected, never the webhook / token parts).
 * Pure — the browser may import it; the inputs are read on the server
 * (`loadSitesForSettings`, storefront_events through the service role).
 */

/** How far back a ping Sol could not deliver still counts (older ones are history, not today's state). */
export const CONNECTION_FAILURE_LOOKBACK_MS = 7 * 24 * 3600 * 1000

export type SiteConnectionInput = {
  /** A token of the website that is not revoked. */
  hasLiveToken: boolean
  /** Sol has an address to send updates to (storefront_sites.webhook_url). */
  hasWebhook: boolean
  /** Turned off because the shop's Sol subscription ended (patches/0257). */
  suspended: boolean
  /** The latest update the website took (storefront_events.delivered_at). */
  lastDeliveredAt: string | null
  /**
   * The earliest FIRST try of an update Sol has not delivered — still retrying
   * or given up — tried after the last delivery (storefront_events with
   * first_tried_at set and delivered_at empty). Null = none.
   */
  failingSince: string | null
}

export type SiteConnection =
  | { state: 'connected'; lastSentAt: string | null }
  | { state: 'failing'; since: string }
  | { state: 'not_connected' }

const ms = (iso: string | null): number | null => {
  if (!iso) return null
  const n = Date.parse(iso)
  return Number.isFinite(n) ? n : null
}

/**
 * - no live token, no updates address, or turned off → Not connected;
 * - an update Sol could not deliver, first tried after the last one it did
 *   deliver → Not connected, could not reach it since that first try;
 * - else Connected (with the last update sent, when there is one).
 */
export function siteConnectionState(i: SiteConnectionInput): SiteConnection {
  if (!i.hasLiveToken || !i.hasWebhook || i.suspended) return { state: 'not_connected' }
  const failing = ms(i.failingSince)
  const delivered = ms(i.lastDeliveredAt)
  if (failing !== null && (delivered === null || failing > delivered)) {
    return { state: 'failing', since: i.failingSince as string }
  }
  return { state: 'connected', lastSentAt: delivered === null ? null : i.lastDeliveredAt }
}
