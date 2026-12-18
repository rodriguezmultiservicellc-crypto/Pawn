import 'server-only'

/**
 * Kapso transport (rule 80, patches/0302) — WhatsApp for every Sol store
 * through RMS's ONE Kapso account (Eddy, 2026-12-17: "use RMS's Kapso
 * account"; Luna Azul uses the same account). One key, `KAPSO_API_KEY`
 * (Vercel, server only), header X-API-Key, two APIs behind it:
 *   - Platform API  https://api.kapso.ai/platform/v1           customers,
 *     setup links, phone numbers, per-number webhooks
 *   - Meta proxy    https://api.kapso.ai/meta/whatsapp/v24.0   Meta's own
 *     WhatsApp Cloud API shapes: messages, message_templates
 * Transport only: no database, no authorization. A failure throws a
 * KapsoError carrying Kapso's / Meta's own message; `uncertain` = the request
 * went and no answer was read (a timeout, a network error, a 5xx): the
 * message may have been sent.
 */

const PLATFORM_URL = 'https://api.kapso.ai/platform/v1'
const META_URL = 'https://api.kapso.ai/meta/whatsapp/v24.0'
const TIMEOUT_MS = 20_000

export class KapsoError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null = null,
    readonly uncertain = false,
  ) {
    super(message)
    this.name = 'KapsoError'
  }
}

function apiKey(): string | null {
  const k = process.env.KAPSO_API_KEY?.trim()
  return k ? k : null
}

/** Sol can reach Kapso (the key is set). */
export function kapsoConfigured(): boolean {
  return apiKey() !== null
}

async function call<T>(
  base: string,
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string> } = {},
): Promise<T> {
  const key = apiKey()
  if (!key) throw new KapsoError('WhatsApp is not set up on Sol (KAPSO_API_KEY missing)', 0)
  const qs = init.query ? `?${new URLSearchParams(init.query).toString()}` : ''
  let res: Response
  try {
    res = await fetch(`${base}${path}${qs}`, {
      method: init.method ?? 'GET',
      headers: { 'X-API-Key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    throw new KapsoError(e instanceof Error ? e.message : 'network error', 0, null, (init.method ?? 'GET') !== 'GET')
  }
  const text = await res.text().catch(() => '')
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const j = json as { error?: unknown; message?: string } | null
    const metaErr =
      j && typeof j.error === 'object' && j.error
        ? (j.error as { message?: string; code?: number; error_data?: { details?: string } })
        : null
    const msg = metaErr
      ? [metaErr.message, metaErr.error_data?.details].filter(Boolean).join(' — ')
      : (typeof j?.error === 'string' ? j.error : j?.message) || text.slice(0, 300) || `Kapso answered ${res.status}`
    throw new KapsoError(msg, res.status, metaErr?.code ?? null, res.status >= 500 && (init.method ?? 'GET') !== 'GET')
  }
  return json as T
}

// ── Platform API ─────────────────────────────────────────────────────────

export type KapsoCustomer = { id: string; name: string; external_customer_id: string | null }

/** A Kapso customer for one store; `externalId` = the store's tenant id. */
export async function createCustomer(name: string, externalId: string): Promise<KapsoCustomer> {
  const r = await call<{ data: KapsoCustomer }>(PLATFORM_URL, '/customers', {
    method: 'POST',
    body: { customer: { name, external_customer_id: externalId } },
  })
  return r.data
}

export type KapsoSetupLink = { id: string; url: string; status: string; expires_at: string | null }

export async function createSetupLink(
  customerId: string,
  opts: { successUrl: string; failureUrl: string; language: 'en' | 'es' },
): Promise<KapsoSetupLink> {
  const r = await call<{ data: KapsoSetupLink }>(PLATFORM_URL, `/customers/${encodeURIComponent(customerId)}/setup_links`, {
    method: 'POST',
    body: {
      setup_link: {
        success_redirect_url: opts.successUrl,
        failure_redirect_url: opts.failureUrl,
        // The STORE pays Meta's WhatsApp fees with its own Meta account.
        meta_billing_mode: 'customer_managed',
        language: opts.language,
        theme_config: { primary_color: '#0d1b2a', background_color: '#ffffff', text_color: '#0d1b2a' },
      },
    },
  })
  return r.data
}

export type KapsoPhoneNumber = {
  phone_number_id: string
  customer_id: string | null
  business_account_id: string | null
  display_phone_number: string | null
  verified_name: string | null
  status: string | null
}

export async function getPhoneNumber(phoneNumberId: string): Promise<KapsoPhoneNumber> {
  const r = await call<{ data: KapsoPhoneNumber }>(PLATFORM_URL, `/whatsapp/phone_numbers/${encodeURIComponent(phoneNumberId)}`)
  return r.data
}

/** The customer's connected numbers, newest first. */
export async function listCustomerPhoneNumbers(customerId: string): Promise<KapsoPhoneNumber[]> {
  const r = await call<{ data: KapsoPhoneNumber[] }>(PLATFORM_URL, '/whatsapp/phone_numbers', {
    query: { customer_id: customerId, per_page: '10' },
  })
  return r.data ?? []
}

export const KAPSO_WEBHOOK_EVENTS = [
  'whatsapp.message.received',
  'whatsapp.message.delivered',
  'whatsapp.message.failed',
] as const

export async function createPhoneWebhook(phoneNumberId: string, url: string, secret: string): Promise<{ id: string }> {
  const r = await call<{ data: { id: string } }>(PLATFORM_URL, `/whatsapp/phone_numbers/${encodeURIComponent(phoneNumberId)}/webhooks`, {
    method: 'POST',
    body: { whatsapp_webhook: { kind: 'kapso', url, events: KAPSO_WEBHOOK_EVENTS, secret_key: secret } },
  })
  return r.data
}

// ── Meta proxy ───────────────────────────────────────────────────────────

export type KapsoTemplate = { id: string; name: string; language: string; status: string; rejected_reason?: string }

/**
 * Remove a webhook (project-level path, https://docs.kapso.ai — openapi-platform
 * deleteWhatsappProjectWebhook: DELETE /whatsapp/webhooks/{webhook_id}, 204).
 * A webhook already gone (404) counts as removed.
 */
export async function deleteWebhook(webhookId: string): Promise<void> {
  try {
    await call<unknown>(PLATFORM_URL, `/whatsapp/webhooks/${encodeURIComponent(webhookId)}`, { method: 'DELETE' })
  } catch (e) {
    if (e instanceof KapsoError && e.status === 404) return
    throw e
  }
}

export type KapsoBusinessProfile = {
  about?: string
  address?: string
  description?: string
  email?: string
  websites?: string[]
  vertical?: string
  profile_picture_url?: string
}

/** GET /{phone_number_id}/whatsapp_business_profile (Kapso Meta proxy). */
export async function getBusinessProfile(phoneNumberId: string): Promise<KapsoBusinessProfile> {
  const r = await call<{ data?: KapsoBusinessProfile[] }>(META_URL, `/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`, {
    query: { fields: 'about,address,description,email,profile_picture_url,websites,vertical' },
  })
  return r.data?.[0] ?? {}
}

/** POST /{phone_number_id}/whatsapp_business_profile — the body from businessProfileBody(). */
export async function updateBusinessProfile(phoneNumberId: string, body: Record<string, unknown>): Promise<void> {
  await call<unknown>(META_URL, `/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`, { method: 'POST', body })
}

export async function listTemplates(businessAccountId: string): Promise<KapsoTemplate[]> {
  const r = await call<{ data: KapsoTemplate[] }>(META_URL, `/${encodeURIComponent(businessAccountId)}/message_templates`, {
    query: { limit: '100' },
  })
  return r.data ?? []
}

export async function createTemplate(businessAccountId: string, template: unknown): Promise<{ id: string; status: string }> {
  return call<{ id: string; status: string }>(META_URL, `/${encodeURIComponent(businessAccountId)}/message_templates`, {
    method: 'POST',
    body: template,
  })
}

type SendResponse = { messages?: { id: string }[] }

function wamidOf(r: SendResponse): string {
  const id = r.messages?.[0]?.id
  if (!id) throw new KapsoError('WhatsApp accepted the message but returned no id', 200, null, true)
  return id
}

/** An approved template (any time). Returns Meta's message id (wamid). */
export async function sendTemplateMessage(
  phoneNumberId: string,
  to: string,
  template: { name: string; language: string; params: Record<string, string> },
): Promise<string> {
  const r = await call<SendResponse>(META_URL, `/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        components: [
          {
            type: 'body',
            parameters: Object.entries(template.params).map(([name, text]) => ({ type: 'text', parameter_name: name, text })),
          },
        ],
      },
    },
  })
  return wamidOf(r)
}

/** Free text — only inside the 24 hours after the customer last wrote. */
export async function sendTextMessage(phoneNumberId: string, to: string, body: string): Promise<string> {
  const r = await call<SendResponse>(META_URL, `/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: true } },
  })
  return wamidOf(r)
}
