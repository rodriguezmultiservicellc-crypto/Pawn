import 'server-only'

/**
 * A store's WhatsApp connection (rule 80, patches/0302) — the ONE engine
 * behind Settings → Communications → WhatsApp, the setup link's return and
 * the senders. No authorization here: callers prove the owner first.
 * `whatsapp_connections` has RLS on, NO policy: service role only.
 *
 *   startConnection   a Kapso customer for the store (once) + a fresh setup
 *                     link (they are single-use)
 *   finishConnection  the number the owner connected — checked to belong to
 *                     THIS store's Kapso customer, so a forged return cannot
 *                     attach another store's number — then the per-number
 *                     webhook (a secret only Sol holds, in Vault) and the
 *                     templates
 *   refreshTemplates  Meta's approval of each template; one missing on the
 *                     account is submitted
 *   usableTemplate    the template to send, or null (not approved)
 *   disconnect        Sol stops using the number (it stays on Kapso)
 */

import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { setTenantSecret } from '@/lib/secrets/vault'
import type { Json } from '@/types/database'
import { pickConnectedNumber } from './rules'
import {
  KapsoError,
  createCustomer,
  createPhoneWebhook,
  createSetupLink,
  createTemplate,
  deleteWebhook,
  getPhoneNumber,
  listCustomerPhoneNumbers,
  listTemplates,
  type KapsoPhoneNumber,
} from './kapso-client'
import {
  NOTICE_LANGS,
  WHATSAPP_TEMPLATES,
  templateCreateBody,
  templateLanguage,
  templateStatusKey,
  type NoticeLang,
  type TemplateSpec,
  type TemplateState,
} from './templates'

type Admin = ReturnType<typeof createAdminClient>

export const KAPSO_SECRET_KIND = 'kapso_webhook_secret' as const

export type WhatsappConnection = {
  tenantId: string
  status: 'pending' | 'connected' | 'disconnected'
  kapsoCustomerId: string | null
  setupLinkUrl: string | null
  phoneNumberId: string | null
  businessAccountId: string | null
  displayPhoneNumber: string | null
  verifiedName: string | null
  connectedAt: string | null
  webhookId: string | null
  templates: Record<string, TemplateState>
  templatesCheckedAt: string | null
  whatsappFirst: boolean
  lastError: string | null
}

/** A pending template is asked of Meta again at most this often by a send. */
const PENDING_RECHECK_MS = 15 * 60 * 1000

type Row = {
  tenant_id: string
  status: string
  kapso_customer_id: string | null
  setup_link_url: string | null
  phone_number_id: string | null
  business_account_id: string | null
  display_phone_number: string | null
  verified_name: string | null
  connected_at: string | null
  webhook_id: string | null
  templates: Json
  templates_checked_at: string | null
  whatsapp_first: boolean
  last_error: string | null
}

const COLUMNS =
  'tenant_id, status, kapso_customer_id, setup_link_url, phone_number_id, business_account_id, display_phone_number, verified_name, connected_at, webhook_id, templates, templates_checked_at, whatsapp_first, last_error'

function toConnection(r: Row): WhatsappConnection {
  return {
    tenantId: r.tenant_id,
    status: r.status as WhatsappConnection['status'],
    kapsoCustomerId: r.kapso_customer_id,
    setupLinkUrl: r.setup_link_url,
    phoneNumberId: r.phone_number_id,
    businessAccountId: r.business_account_id,
    displayPhoneNumber: r.display_phone_number,
    verifiedName: r.verified_name,
    connectedAt: r.connected_at,
    webhookId: r.webhook_id,
    templates: (r.templates && typeof r.templates === 'object' && !Array.isArray(r.templates)
      ? r.templates
      : {}) as Record<string, TemplateState>,
    templatesCheckedAt: r.templates_checked_at,
    whatsappFirst: r.whatsapp_first,
    lastError: r.last_error,
  }
}

/** The store's connection, or null. A failed read THROWS (rule 53). */
export async function loadWhatsappConnection(tenantId: string, admin: Admin = createAdminClient()): Promise<WhatsappConnection | null> {
  const { data, error } = await admin.from('whatsapp_connections').select(COLUMNS).eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(`whatsapp connection: ${error.message}`)
  return data ? toConnection(data as Row) : null
}

/** Is the store's WhatsApp connected? A failed read is false (a text goes instead) — never throws. */
export async function whatsappConnected(tenantId: string): Promise<WhatsappConnection | null> {
  try {
    const conn = await loadWhatsappConnection(tenantId)
    return conn?.status === 'connected' && conn.phoneNumberId ? conn : null
  } catch (e) {
    console.error('[whatsapp] connection read', tenantId, e instanceof Error ? e.message : e)
    return null
  }
}

async function patch(admin: Admin, tenantId: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await admin
    .from('whatsapp_connections')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`whatsapp connection write: ${error.message}`)
}

function appBase(): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/$/, '')
  return /^https:\/\/[a-z0-9.-]+$/i.test(base) && !base.includes('localhost') ? base : null
}

export function whatsappWebhookUrl(tenantId: string): string | null {
  const base = appBase()
  return base ? `${base}/api/webhooks/kapso/${tenantId}` : null
}

/** A fresh setup link for the owner to open. */
export async function startConnection(tenantId: string, storeName: string, lang: NoticeLang): Promise<string> {
  const admin = createAdminClient()
  const base = appBase()
  if (!base) throw new Error('NEXT_PUBLIC_APP_URL is not an https address')
  let conn = await loadWhatsappConnection(tenantId, admin)
  if (!conn) {
    const { error } = await admin.from('whatsapp_connections').insert({ tenant_id: tenantId })
    if (error && error.code !== '23505') throw new Error(error.message)
    conn = await loadWhatsappConnection(tenantId, admin)
  }
  let customerId = conn?.kapsoCustomerId ?? null
  if (!customerId) {
    customerId = (await createCustomer(storeName.slice(0, 120) || 'Store', tenantId)).id
    await patch(admin, tenantId, { kapso_customer_id: customerId })
  }
  const back = `${base}/api/whatsapp/connected`
  const link = await createSetupLink(customerId, { successUrl: back, failureUrl: `${back}?result=failed`, language: lang })
  await patch(admin, tenantId, {
    setup_link_id: link.id,
    setup_link_url: link.url,
    setup_link_expires_at: link.expires_at,
    ...(conn?.status === 'connected' ? {} : { status: 'pending' }),
    last_error: null,
  })
  return link.url
}

export type FinishError = 'not_started' | 'no_number' | 'several_numbers' | 'other_account' | 'number_in_use' | 'app_url'

export class FinishConnectionError extends Error {
  constructor(readonly code: FinishError) {
    super(code)
  }
}

/**
 * The number the owner connected becomes the store's. Checked against THIS
 * store's Kapso customer. Billing has ALREADY been decided by the caller
 * (connecting turns on the two-way texting add-on).
 */
export async function finishConnection(tenantId: string, phoneNumberId: string | null): Promise<WhatsappConnection> {
  const admin = createAdminClient()
  const conn = await loadWhatsappConnection(tenantId, admin)
  if (!conn?.kapsoCustomerId) throw new FinishConnectionError('not_started')
  const hookUrl = whatsappWebhookUrl(tenantId)
  if (!hookUrl) throw new FinishConnectionError('app_url')

  let number: KapsoPhoneNumber | null
  if (phoneNumberId) {
    number = await getPhoneNumber(phoneNumberId)
    if (number.customer_id !== conn.kapsoCustomerId) throw new FinishConnectionError('other_account')
  } else {
    // No id in the redirect: the new number, never the one used before (pickConnectedNumber).
    const picked = pickConnectedNumber(await listCustomerPhoneNumbers(conn.kapsoCustomerId), conn.phoneNumberId)
    if ('error' in picked) throw new FinishConnectionError(picked.error)
    number = picked.number
  }
  if (!number?.phone_number_id || !number.business_account_id) throw new FinishConnectionError('no_number')

  // Another store already has this number connected: refused before anything is made.
  const { data: taken, error: takenErr } = await admin
    .from('whatsapp_connections')
    .select('tenant_id')
    .eq('phone_number_id', number.phone_number_id)
    .eq('status', 'connected')
    .neq('tenant_id', tenantId)
    .limit(1)
  if (takenErr) throw new Error(takenErr.message)
  if ((taken ?? []).length > 0) throw new FinishConnectionError('number_in_use')

  // The webhook BEFORE the row says connected: a store is never "connected"
  // (and billed) without the address its customers' replies come to.
  const same = conn.phoneNumberId === number.phone_number_id
  let webhookId = same ? conn.webhookId : null
  if (!webhookId) {
    const secret = randomBytes(32).toString('hex')
    const saved = await setTenantSecret(tenantId, KAPSO_SECRET_KIND, secret)
    if (!saved.ok) throw new Error(`vault: ${saved.error}`)
    webhookId = (await createPhoneWebhook(number.phone_number_id, hookUrl, secret)).id
  }

  const { error } = await admin
    .from('whatsapp_connections')
    .update({
      phone_number_id: number.phone_number_id,
      business_account_id: number.business_account_id,
      display_phone_number: number.display_phone_number,
      verified_name: number.verified_name,
      status: 'connected',
      connected_at: same && conn.connectedAt ? conn.connectedAt : new Date().toISOString(),
      webhook_id: webhookId,
      ...(same ? {} : { templates: {}, templates_checked_at: null }),
      setup_link_url: null,
      setup_link_id: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
  if (error) {
    if (error.code === '23505') throw new FinishConnectionError('number_in_use')
    throw new Error(error.message)
  }

  // The store moved to another number: the old number's webhook to this store
  // is removed (its messages are no longer the store's). Best effort — the new
  // secret already makes Sol refuse anything it still sends.
  if (!same && conn.webhookId && conn.webhookId !== webhookId) {
    try {
      await deleteWebhook(conn.webhookId)
    } catch (e) {
      console.error('[whatsapp] old webhook not removed', tenantId, e instanceof Error ? e.message : e)
    }
  }

  const fresh = (await loadWhatsappConnection(tenantId, admin))!
  // Templates: Meta reviews them for minutes to days. A failure here is kept
  // on the row and retried by the next send / Refresh — the number IS connected.
  try {
    return await refreshTemplates(fresh)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'templates'
    await patch(admin, tenantId, { last_error: msg.slice(0, 2000) }).catch(() => undefined)
    return fresh
  }
}

/**
 * Meta's status of every template on the store's account; the ones not
 * there are submitted. An error on one is kept (`last_error`) and never stops
 * the others.
 */
export async function refreshTemplates(conn: WhatsappConnection): Promise<WhatsappConnection> {
  if (!conn.businessAccountId) return conn
  const admin = createAdminClient()
  const errors: string[] = []
  const states: Record<string, TemplateState> = {}
  const wanted = new Set(WHATSAPP_TEMPLATES.map((t) => t.name))
  for (const t of await listTemplates(conn.businessAccountId)) {
    if (!wanted.has(t.name)) continue
    states[templateStatusKey(t.name, t.language)] = {
      status: t.status,
      id: t.id,
      ...(t.rejected_reason ? { reason: t.rejected_reason } : {}),
    }
  }
  for (const spec of WHATSAPP_TEMPLATES) {
    for (const lang of NOTICE_LANGS) {
      const key = templateStatusKey(spec.name, templateLanguage(lang))
      if (states[key]) continue
      try {
        const created = await createTemplate(conn.businessAccountId, templateCreateBody(spec, lang))
        states[key] = { status: created.status || 'PENDING', id: created.id }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'failed'
        states[key] = { status: 'ERROR', reason: msg.slice(0, 300) }
        errors.push(`${key}: ${msg}`)
      }
    }
  }
  await patch(admin, conn.tenantId, {
    templates: states,
    templates_checked_at: new Date().toISOString(),
    last_error: errors.length ? errors.join(' | ').slice(0, 2000) : null,
  })
  return (await loadWhatsappConnection(conn.tenantId, admin))!
}

/**
 * The template to send in this language, or null when it is not approved. A
 * pending one is asked of Meta again at most every 15 minutes, so a template
 * approved later starts working with nobody pressing a button. Never throws.
 */
export async function usableTemplate(
  conn: WhatsappConnection,
  spec: TemplateSpec,
  lang: NoticeLang,
): Promise<{ name: string; language: string } | null> {
  const language = templateLanguage(lang)
  const key = templateStatusKey(spec.name, language)
  let state = conn.templates[key]
  const stale = !conn.templatesCheckedAt || Date.now() - Date.parse(conn.templatesCheckedAt) > PENDING_RECHECK_MS
  if ((!state || state.status === 'PENDING') && stale) {
    try {
      state = (await refreshTemplates(conn)).templates[key]
    } catch (e) {
      console.error('[whatsapp] template refresh', conn.tenantId, e instanceof KapsoError ? e.message : e)
    }
  }
  return state?.status === 'APPROVED' ? { name: spec.name, language } : null
}

/** Sol stops using the number. It stays on Kapso; incoming messages are ignored from now on. */
export async function disconnectWhatsapp(tenantId: string): Promise<void> {
  await patch(createAdminClient(), tenantId, { status: 'disconnected', setup_link_url: null, setup_link_id: null })
}

export async function setWhatsappFirst(tenantId: string, on: boolean): Promise<void> {
  await patch(createAdminClient(), tenantId, { whatsapp_first: on })
}
