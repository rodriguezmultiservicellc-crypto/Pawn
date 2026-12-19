import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { appBaseUrl } from '@/lib/store/orders'
import { getPlatformSetting } from '@/lib/platform/settings-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readPlatformSecret, setPlatformSecret } from '@/lib/secrets/vault'
import { createWebhook, deleteWebhook, listWebhooks } from './easypost-server'
import { keyMode } from './labels'

/**
 * Sol's OWN webhook on RMS's EasyPost account (patches/0339; rule 92).
 *
 * EasyPost sends EVERY event of the account to EVERY webhook on it, so Luna
 * Azul's webhook and Sol's both get everything: Sol registers its own URL
 * (/api/webhooks/easypost), deletes only a webhook whose URL is Sol's own —
 * never another (Luna Azul's tracking would stop) — and answers 200 "ignored"
 * for a shipment it does not know.
 *
 * A webhook belongs to a key mode: a test key has its own. The id + mode are
 * in platform_settings 'easypost'; the HMAC secret is in Vault
 * (platform_secrets 'easypost_webhook_secret:<mode>'), never a column.
 */

export const EASYPOST_WEBHOOK_PATH = '/api/webhooks/easypost'

type Stored = { webhook_id?: string | null; webhook_mode?: 'test' | 'production' | null; webhook_url?: string | null }

/** Sol's key (Vercel EASYPOST_API_KEY), or null when it is not set. */
export function easyPostKey(): string | null {
  const k = process.env.EASYPOST_API_KEY?.trim()
  return k && /^EZ[A-Z]{2}[A-Za-z0-9]{10,}$/.test(k) ? k : null
}

export function webhookUrl(): string {
  return `${appBaseUrl()}${EASYPOST_WEBHOOK_PATH}`
}

/**
 * Make sure Sol's webhook is on the account for the key's mode. Idempotent:
 * an existing one at Sol's URL with a secret Sol still holds is kept. Never
 * throws; answers whether a webhook is in place.
 */
export async function ensureEasyPostWebhook(key: string): Promise<boolean> {
  const mode = keyMode(key)
  const url = webhookUrl()
  if (!url.startsWith('https://')) return false // a local dev server cannot receive them
  try {
    const stored = ((await getPlatformSetting('easypost')).value ?? {}) as Stored
    const secret = await readPlatformSecret(`easypost_webhook_secret:${mode}`)
    if (!secret.ok) return false
    const hooks = await listWebhooks(key)
    const ours = hooks.filter((h) => h.url === url)
    const keep = ours.find((h) => h.id === stored.webhook_id && !h.disabled_at)
    if (keep && secret.value && stored.webhook_mode === mode) return true

    // Start clean: only webhooks at Sol's own URL are ever deleted.
    for (const h of ours) await deleteWebhook(key, h.id)
    const fresh = randomBytes(32).toString('hex')
    const saved = await setPlatformSecret(`easypost_webhook_secret:${mode}`, fresh)
    if (!saved.ok) return false
    const made = await createWebhook(key, url, fresh)
    // No person made it (a buy or the check did): updated_by stays empty.
    const { error } = await createAdminClient()
      .from('platform_settings')
      .upsert({ key: 'easypost', value: { webhook_id: made.id, webhook_mode: mode, webhook_url: url }, updated_by: null }, { onConflict: 'key' })
    if (error) return false
    return true
  } catch (e) {
    console.error('[easypost] webhook', e instanceof Error ? e.message : e)
    return false
  }
}

/** Is Sol's webhook registered for this key's mode (System health)? */
export async function easyPostWebhookState(key: string): Promise<'ok' | 'missing' | 'unknown'> {
  try {
    const stored = ((await getPlatformSetting('easypost')).value ?? {}) as Stored
    if (!stored.webhook_id || stored.webhook_mode !== keyMode(key)) return 'missing'
    return 'ok'
  } catch {
    return 'unknown'
  }
}

/**
 * EasyPost's signature: X-Hmac-Signature = "hmac-sha256-hex=" +
 * hex(HMAC-SHA256(NFKD(secret), raw body)) — as EasyPost's own client
 * libraries check it.
 */
export function validEasyPostSignature(secret: string, rawBody: string, header: string | null): boolean {
  if (!header || !secret) return false
  const digest = 'hmac-sha256-hex=' + createHmac('sha256', Buffer.from(secret.normalize('NFKD'), 'utf8')).update(rawBody, 'utf8').digest('hex')
  const a = Buffer.from(digest)
  const b = Buffer.from(header.trim())
  return a.length === b.length && timingSafeEqual(a, b)
}

/** The secret of the mode an event came in (the event's own `mode`). */
export async function webhookSecretFor(mode: 'test' | 'production'): Promise<string | null> {
  const r = await readPlatformSecret(`easypost_webhook_secret:${mode}`)
  return r.ok ? r.value : null
}
