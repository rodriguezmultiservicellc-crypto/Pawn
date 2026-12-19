import 'server-only'

/**
 * EasyPost REST transport (patches/0339; rule 92). Plain fetch, no SDK, HTTP
 * Basic with the key as the user (https://docs.easypost.com/docs, v2). Every
 * call is one function here. An EasyPost error becomes an EasyPostError
 * carrying its code; the actions map it to an error key and never send
 * EasyPost's own text to the browser (only an address-verification reason,
 * which names what the clerk has to fix).
 *
 * The key is Sol's copy of RMS's EasyPost key (Vercel EASYPOST_API_KEY,
 * rule 17's exception; EZTK… = test, EZAK… = production) — never a tenant
 * column, never sent to the browser.
 */

const BASE = 'https://api.easypost.com/v2'

export class EasyPostError extends Error {
  constructor(
    message: string,
    public code: string | null,
    public status: number,
  ) {
    super(message)
    this.name = 'EasyPostError'
  }
}

async function ep<T>(key: string, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    /* a non-JSON error body */
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; errors?: { field?: string; message?: string }[] } } | null)?.error
    const detail = (err?.errors || []).map((e) => [e.field, e.message].filter(Boolean).join(': ')).filter(Boolean).join('; ')
    throw new EasyPostError([err?.message || `EasyPost ${res.status}`, detail].filter(Boolean).join(' — '), err?.code || null, res.status)
  }
  return json as T
}

// ── Shapes (the fields Sol reads; EasyPost returns more) ──────────────────

export type EpAddressInput = {
  name?: string | null
  company?: string | null
  street1: string
  street2?: string | null
  city: string
  state: string
  zip: string
  country?: string
  phone?: string | null
  email?: string | null
}

export type EpVerification = { success: boolean; errors?: { message?: string; field?: string }[] }

export type EpAddress = EpAddressInput & {
  id: string
  verifications?: { delivery?: EpVerification; zip4?: EpVerification }
}

export type EpRate = {
  id: string
  carrier: string
  service: string
  rate: string
  currency?: string
  delivery_days?: number | null
  est_delivery_days?: number | null
}

export type EpTracker = {
  id: string
  status?: string | null
  status_detail?: string | null
  est_delivery_date?: string | null
  tracking_code?: string | null
  shipment_id?: string | null
}

export type EpShipment = {
  id: string
  mode?: 'test' | 'production'
  reference?: string | null
  rates?: EpRate[]
  messages?: { carrier?: string; message?: string; type?: string }[]
  selected_rate?: EpRate | null
  tracking_code?: string | null
  postage_label?: {
    label_url?: string | null
    label_pdf_url?: string | null
    label_zpl_url?: string | null
    label_file_type?: string | null
  } | null
  tracker?: EpTracker | null
  refund_status?: string | null
}

export type EpWebhook = { id: string; url: string; mode?: string; disabled_at?: string | null }

// ── Calls ──────────────────────────────────────────────────────────────────

/** Create an address and ask EasyPost to verify it is deliverable. */
export function createVerifiedAddress(key: string, address: EpAddressInput): Promise<EpAddress> {
  return ep<EpAddress>(key, 'POST', '/addresses', { address: { ...address, country: 'US' }, verify: true })
}

export function createShipment(
  key: string,
  args: {
    toAddressId: string
    fromAddressId: string
    parcel: { weight: number; length?: number; width?: number; height?: number }
    labelFormat: 'PDF' | 'ZPL'
    reference: string
  },
): Promise<EpShipment> {
  return ep<EpShipment>(key, 'POST', '/shipments', {
    shipment: {
      to_address: { id: args.toAddressId },
      from_address: { id: args.fromAddressId },
      parcel: args.parcel,
      reference: args.reference,
      options: { label_format: args.labelFormat, label_size: '4x6' },
    },
  })
}

export function getShipment(key: string, id: string): Promise<EpShipment> {
  return ep<EpShipment>(key, 'GET', `/shipments/${encodeURIComponent(id)}`)
}

export function buyShipment(key: string, id: string, rateId: string): Promise<EpShipment> {
  return ep<EpShipment>(key, 'POST', `/shipments/${encodeURIComponent(id)}/buy`, { rate: { id: rateId } })
}

/** Ask for the label in another format (fills postage_label.label_pdf_url / label_zpl_url). */
export function convertLabel(key: string, id: string, format: 'PDF' | 'ZPL'): Promise<EpShipment> {
  return ep<EpShipment>(key, 'GET', `/shipments/${encodeURIComponent(id)}/label?file_format=${format}`)
}

/** Refund an unused label. EasyPost answers refund_status "submitted"; the money comes back later. */
export function refundShipment(key: string, id: string): Promise<EpShipment> {
  return ep<EpShipment>(key, 'POST', `/shipments/${encodeURIComponent(id)}/refund`)
}

export async function listWebhooks(key: string): Promise<EpWebhook[]> {
  const r = await ep<{ webhooks?: EpWebhook[] }>(key, 'GET', '/webhooks')
  return r.webhooks || []
}

export function createWebhook(key: string, url: string, secret: string): Promise<EpWebhook> {
  return ep<EpWebhook>(key, 'POST', '/webhooks', { webhook: { url, webhook_secret: secret } })
}

export async function deleteWebhook(key: string, id: string): Promise<void> {
  await ep<unknown>(key, 'DELETE', `/webhooks/${encodeURIComponent(id)}`)
}

/** Only EasyPost's own file hosts are fetched (the label link comes from its answer). */
export function labelHostAllowed(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'easypost-files.s3.amazonaws.com' || u.hostname.endsWith('.easypost.com') || /^easypost-files[a-z0-9.-]*\.s3[a-z0-9.-]*\.amazonaws\.com$/.test(u.hostname))
  } catch {
    return false
  }
}

/** The label file itself (PDF bytes or ZPL text), downloaded once to keep Sol's own copy. */
export async function fetchLabelFile(url: string): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  if (!labelHostAllowed(url)) throw new Error('label_host_not_allowed')
  const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`label_download_${res.status}`)
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength > 5 * 1024 * 1024) throw new Error('label_too_large')
  return { bytes, contentType: res.headers.get('content-type') || 'application/octet-stream' }
}
