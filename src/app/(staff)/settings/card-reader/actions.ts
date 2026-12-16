'use server'

/**
 * /settings/card-reader — pair or remove the shop's Stripe Terminal reader
 * (patches/0086). Owners and chain admins (settings RLS: owner write). The
 * reader lives on the shop's connected Stripe account; the app keeps only
 * its id, label and Terminal Location id on `settings`.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner, requireSuperAdmin } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { logAudit } from '@/lib/audit'
import { loadShopReader } from '@/lib/pos/reader-server'
import {
  createTerminalLocation,
  ensureReaderConfiguration,
  ensureReaderTipChoices,
  readReaderScreen,
  readerScreenBody,
  uploadReaderScreenFile,
  getTerminalReader,
  registerTerminalReader,
  stripeAccountInfo,
  stripeTarget,
  tenantStripeReady,
  verifyStripeKey,
  type StripeChargeMode,
} from '@/lib/stripe/terminal'
import { pairReaderSchema, readerTipsSchema, type PairReaderInput, type ReaderTipsInput } from '@/lib/pos/reader'
import { setupOwnWebhook, type OwnWebhookResult } from '@/lib/stripe/online'
import { sniffLogoType } from '@/lib/branding/logo'
import { READER_SCREENS, type ReaderScreenDevice } from '@/lib/pos/reader-screen-image'

export type ReaderActionResult =
  | {
      ok: true
      /** own_key: whether online payments were set up on the shop's account (patches/0183). */
      online?: { ok: true } | { ok: false; error: Extract<OwnWebhookResult, { ok: false }>['error']; detail?: string }
    }
  | {
      ok: false
      error:
        | 'invalid'
        | 'notConnected'
        | 'stripeMissing'
        | 'addressMissing'
        | 'pairFailed'
        | 'keyInvalid'
        | 'keyRejected'
        | 'notAllowed'
        | 'tipsInvalid'
        | 'tipsNeedReader'
        | 'tipsSetupFailed'
        | 'screenInvalid'
        | 'screenNeedReader'
        | 'screenPlatform'
        | 'screenFailed'
        | 'generic'
      detail?: string
    }

async function owner() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requireOwner(ctx.tenantId)
  return { supabase, userId, tenantId: ctx.tenantId }
}

export async function pairReaderAction(input: PairReaderInput): Promise<ReaderActionResult> {
  const { supabase, userId, tenantId } = await owner()
  const parsed = pairReaderSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  if (!(await tenantStripeReady(tenantId))) return { ok: false, error: 'notConnected' }

  // A Terminal Location is required per reader; create it once from the
  // shop's address and keep it.
  const current = await loadShopReader(tenantId)
  // settings is owner-only under RLS and sees direct membership only (rule 53):
  // every settings read / write in this file uses the service role after owner().
  const { data: s } = await createAdminClient()
    .from('settings')
    .select('stripe_terminal_location_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  let locationId = s?.stripe_terminal_location_id ?? null
  try {
    if (!locationId) {
      const { data: t } = await supabase
        .from('tenants')
        .select('name, address, city, state, zip')
        .eq('id', tenantId)
        .maybeSingle()
      if (!t?.address || !t.city || !t.state || !t.zip) return { ok: false, error: 'addressMissing' }
      const loc = await createTerminalLocation({
        tenantId,
        displayName: t.name ?? 'Shop',
        address: { line1: t.address, city: t.city, state: t.state, postal_code: t.zip },
      })
      locationId = loc.id
    }

    const reader = await registerTerminalReader({
      tenantId,
      registrationCode: parsed.data.registration_code,
      label: parsed.data.label,
      locationId,
    })

    const { data: saved, error } = await createAdminClient()
      .from('settings')
      .update({
        stripe_terminal_location_id: locationId,
        stripe_terminal_reader_id: reader.id,
        stripe_terminal_reader_label: parsed.data.label,
      })
      .eq('tenant_id', tenantId)
      .select('tenant_id')
      .maybeSingle()
    if (error || !saved) {
      console.error('[card-reader] save failed', error?.message)
      return { ok: false, error: 'generic' }
    }

    // Replacing a reader only unlinks the old one from Pawn. It is NOT
    // deleted on Stripe — a reader can be shared with another app.

    await logAudit({
      tenantId,
      userId,
      action: 'terminal_reader_pair',
      tableName: 'settings',
      recordId: tenantId,
      changes: { reader_id: reader.id, label: parsed.data.label, device_type: reader.device_type, replaced: current?.readerId ?? null },
    })
  } catch (e) {
    const detail = e instanceof Error ? e.message : undefined
    console.error('[card-reader] pair failed', detail)
    return { ok: false, error: 'pairFailed', detail }
  }

  revalidatePath('/settings/card-reader')
  revalidatePath('/pos/sales/new')
  return { ok: true }
}

export async function removeReaderAction(): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  const current = await loadShopReader(tenantId)
  if (!current) return { ok: true }

  // Unlink only. The reader stays registered on Stripe: it may be shared
  // with another app (e.g. Luna Azul), and deleting it there would take it
  // away from that app too. Remove it in the Stripe dashboard if wanted.
  const { data: saved, error } = await createAdminClient()
    .from('settings')
    .update({ stripe_terminal_reader_id: null, stripe_terminal_reader_label: null })
    .eq('tenant_id', tenantId)
    .select('tenant_id')
    .maybeSingle()
  if (error || !saved) return { ok: false, error: 'generic' }

  await logAudit({
    tenantId,
    userId,
    action: 'terminal_reader_remove',
    tableName: 'settings',
    recordId: tenantId,
    changes: { reader_id: current.readerId },
  })
  revalidatePath('/settings/card-reader')
  revalidatePath('/pos/sales/new')
  return { ok: true }
}

const STRIPE_SECRET_KEY_RE = /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/

/**
 * Choose which Stripe account the shop's card charges run on (patches/0087).
 *   connect   owner — the shop's Express account (Settings → Integrations)
 *   own_key   owner — the shop's own secret key, checked against Stripe and
 *             stored in Vault; blank keeps a key already saved
 *   platform  SUPERADMIN only — the RMS account; written with the service
 *             role, which is the only role the 0087 trigger lets into this
 *             mode
 * A reader + Terminal Location belong to one Stripe account, so a real
 * change of account clears them (pair the reader again on the new account).
 */
export async function setChargeModeAction(input: { mode: StripeChargeMode; key?: string }): Promise<ReaderActionResult> {
  const mode = input.mode
  if (mode !== 'connect' && mode !== 'own_key' && mode !== 'platform') return { ok: false, error: 'invalid' }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  let userId: string
  if (mode === 'platform') {
    if (ctx.globalRole !== 'superadmin') return { ok: false, error: 'notAllowed' }
    userId = (await requireSuperAdmin()).userId
  } else {
    userId = (await requireOwner(tenantId)).userId
  }

  const before = await stripeTarget(tenantId).catch(() => null)
  // The Stripe account charges run on now — a reader belongs to exactly one.
  const beforeAccount = (await stripeAccountInfo(tenantId))?.id ?? null
  let newAccount: string | null = null

  if (mode === 'own_key') {
    const key = (input.key ?? '').trim()
    if (key) {
      if (!STRIPE_SECRET_KEY_RE.test(key)) return { ok: false, error: 'keyInvalid' }
      const v = await verifyStripeKey(key)
      if (!v.ok) return { ok: false, error: 'keyRejected', detail: v.error }
      newAccount = v.id
      const saved = await setTenantSecret(tenantId, 'stripe_own_secret_key', key)
      if (!saved.ok) return { ok: false, error: 'generic' }
    } else {
      // Blank keeps a key already saved; own_key with no key at all is refused.
      if (!(await getTenantSecret(tenantId, 'stripe_own_secret_key'))) return { ok: false, error: 'keyInvalid' }
    }
  }

  // service_role write (guarded above): the only path into 'platform'.
  const admin = createAdminClient()
  // Clear the reader only when the Stripe ACCOUNT really changes: another
  // mode, or a new own key that belongs to a different account.
  const changed = !before || before.mode !== mode || (newAccount !== null && newAccount !== beforeAccount)
  const { error } = await admin
    .from('settings')
    .update({
      stripe_charge_mode: mode,
      // The account the own key belongs to (patches/0183): online sessions and
      // the shop webhook check it.
      ...(newAccount ? { stripe_own_account_id: newAccount } : {}),
      ...(changed
        ? { stripe_terminal_reader_id: null, stripe_terminal_reader_label: null, stripe_terminal_location_id: null }
        : {}),
    })
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[card-reader] charge mode save failed', error.message)
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'stripe_charge_mode_change',
    tableName: 'settings',
    recordId: tenantId,
    changes: { from: before?.mode ?? null, to: mode, key_replaced: mode === 'own_key' && !!(input.key ?? '').trim(), reader_cleared: changed },
  })
  // A new own key: create Sol Jewelry Suite's webhook on that account so online
  // payments are recorded (patches/0183). The reader works either way.
  let online: Extract<ReaderActionResult, { ok: true }>['online']
  if (mode === 'own_key' && newAccount) {
    const w = await setupOwnWebhook(tenantId)
    online = w.ok ? { ok: true } : { ok: false, error: w.error, detail: w.detail }
    await logAudit({
      tenantId,
      userId,
      action: 'update',
      tableName: 'settings',
      recordId: tenantId,
      changes: { stripe_own_webhook: w.ok ? { endpoint_id: w.endpointId } : { failed: w.error } },
    })
  }

  revalidatePath('/settings/card-reader')
  revalidatePath('/settings/integrations')
  revalidatePath('/pos/sales/new')
  return { ok: true, online }
}

/**
 * Set up (again) Sol Jewelry Suite's webhook on the shop's OWN Stripe account, so
 * online payments are taken and recorded there (patches/0183). Owners /
 * chain admins, own_key mode with a key saved.
 */
export async function setupOnlinePaymentsAction(): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  const { data: s } = await createAdminClient()
    .from('settings')
    .select('stripe_charge_mode, stripe_own_account_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (s?.stripe_charge_mode !== 'own_key') return { ok: false, error: 'notConnected' }

  // A key saved before 0183 has no account id yet: read it from Stripe.
  if (!s.stripe_own_account_id) {
    const key = await getTenantSecret(tenantId, 'stripe_own_secret_key')
    if (!key) return { ok: false, error: 'keyInvalid' }
    const v = await verifyStripeKey(key)
    if (!v.ok) return { ok: false, error: 'keyRejected', detail: v.error }
    const { error } = await createAdminClient()
      .from('settings')
      .update({ stripe_own_account_id: v.id })
      .eq('tenant_id', tenantId)
    if (error) return { ok: false, error: 'generic' }
  }

  const w = await setupOwnWebhook(tenantId)
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { stripe_own_webhook: w.ok ? { endpoint_id: w.endpointId } : { failed: w.error } },
  })
  revalidatePath('/settings/card-reader')
  revalidatePath('/settings/integrations')
  return { ok: true, online: w.ok ? { ok: true } : { ok: false, error: w.error, detail: w.detail } }
}

/**
 * Use a reader that is ALREADY registered on the shop's Stripe account (e.g.
 * one another RMS app paired) — no pairing code. Owners / chain admins. The
 * reader must exist on the account this shop charges on; its Terminal
 * Location comes with it.
 */
export async function adoptReaderAction(readerId: string): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  if (!/^tmr_[A-Za-z0-9]+$/.test(readerId)) return { ok: false, error: 'invalid' }
  if (!(await tenantStripeReady(tenantId))) return { ok: false, error: 'notConnected' }

  let reader: Awaited<ReturnType<typeof getTerminalReader>>
  try {
    reader = await getTerminalReader({ tenantId, readerId })
  } catch (e) {
    return { ok: false, error: 'pairFailed', detail: e instanceof Error ? e.message : undefined }
  }

  const { data: saved, error } = await createAdminClient()
    .from('settings')
    .update({
      stripe_terminal_reader_id: reader.id,
      stripe_terminal_reader_label: (reader.label ?? reader.id).slice(0, 60),
      stripe_terminal_location_id: reader.location ?? null,
    })
    .eq('tenant_id', tenantId)
    .select('tenant_id')
    .maybeSingle()
  if (error || !saved) {
    console.error('[card-reader] use existing failed', error?.message)
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'terminal_reader_pair',
    tableName: 'settings',
    recordId: tenantId,
    changes: { reader_id: reader.id, label: reader.label, device_type: reader.device_type, existing: true },
  })
  revalidatePath('/settings/card-reader')
  revalidatePath('/pos/sales/new')
  return { ok: true }
}

/**
 * Tips on the reader (patches/0096). Owners only.
 *
 * ON: the shop's tip choices are put on the reader through Stripe first; the
 * switch is saved only if that worked, so "on" always means the reader can
 * ask. OFF: nothing changes on Stripe — every charge is sent with
 * skip_tipping, so the screen is gone on the very next sale.
 */
export async function saveReaderTipsAction(input: ReaderTipsInput): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  const parsed = readerTipsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'tipsInvalid' }
  const v = parsed.data

  let configId: string | null = null
  if (v.enabled) {
    const reader = await loadShopReader(tenantId)
    if (!reader) return { ok: false, error: 'tipsNeedReader' }
    if (!(await tenantStripeReady(tenantId))) return { ok: false, error: 'notConnected' }
    const { data: s } = await createAdminClient()
      .from('settings')
      .select('stripe_terminal_tip_config_id')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    try {
      configId = (
        await ensureReaderTipChoices({
          tenantId,
          readerId: reader.readerId,
          locationId: reader.locationId,
          configId: s?.stripe_terminal_tip_config_id ?? null,
          percentages: v.percentages,
        })
      ).configId
    } catch (e) {
      const detail = e instanceof Error ? e.message : undefined
      console.error('[card-reader] tips setup failed', detail)
      return { ok: false, error: 'tipsSetupFailed', detail }
    }
  }

  const { data: saved, error } = await createAdminClient()
    .from('settings')
    .update({
      reader_tips_enabled: v.enabled,
      reader_tip_percentages: v.percentages,
      ...(configId ? { stripe_terminal_tip_config_id: configId } : {}),
    })
    .eq('tenant_id', tenantId)
    .select('tenant_id')
    .maybeSingle()
  if (error || !saved) {
    console.error('[card-reader] tips save failed', error?.message)
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { section: 'reader_tips', enabled: v.enabled, percentages: v.percentages, configuration: configId },
  })
  revalidatePath('/settings/card-reader')
  revalidatePath('/pos/sales/new')
  return { ok: true }
}

// ── Reader screen image (Stripe splash screen; Eddy, 2026-12-07) ────────────

/** Stripe's limit for a JPG / PNG reader screen. */
const SCREEN_MAX_BYTES = 2 * 1024 * 1024

/**
 * The reader's account must be the SHOP's: own key or its Connect account.
 * In 'platform' mode the reader sits on Rodriguez Multi Service's own Stripe
 * account — a picture there is refused (the conservative choice).
 */
async function screenTarget(tenantId: string): Promise<{ ok: true; reader: { readerId: string; locationId: string | null }; configId: string | null } | { ok: false; error: 'screenNeedReader' | 'screenPlatform' | 'notConnected' }> {
  const reader = await loadShopReader(tenantId)
  if (!reader) return { ok: false, error: 'screenNeedReader' }
  if (!(await tenantStripeReady(tenantId))) return { ok: false, error: 'notConnected' }
  if ((await stripeTarget(tenantId)).mode === 'platform') return { ok: false, error: 'screenPlatform' }
  const { data: s } = await createAdminClient()
    .from('settings')
    .select('stripe_terminal_tip_config_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return { ok: true, reader, configId: s?.stripe_terminal_tip_config_id ?? null }
}

async function saveConfigId(tenantId: string, configId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from('settings')
    .update({ stripe_terminal_tip_config_id: configId })
    .eq('tenant_id', tenantId)
  if (error) console.error('[card-reader] reader configuration id not saved', error.message)
}

/** What the reader shows now (for the preview). Owners only. */
export async function loadReaderScreenAction(): Promise<
  { ok: true; image: { url: string | null } | null } | { ok: false; error: 'screenNeedReader' | 'screenPlatform' | 'notConnected' | 'screenFailed' }
> {
  const { tenantId } = await owner()
  const target = await screenTarget(tenantId)
  if (!target.ok) return target
  if (!target.configId) return { ok: true, image: null }
  try {
    const r = await readReaderScreen({ tenantId, configId: target.configId })
    return { ok: true, image: r.fileId ? { url: r.url } : null }
  } catch (e) {
    console.error('[card-reader] read screen failed', e instanceof Error ? e.message : e)
    return { ok: false, error: 'screenFailed' }
  }
}

/**
 * Send the shop's picture to the reader. The browser already fitted it
 * (src/lib/pos/reader-screen-image.ts); here each size is checked again
 * (JPG / PNG by its bytes, under 2 MB), uploaded to the shop's Stripe, and
 * set on the ONE reader configuration (tips stay). Owners only.
 */
export async function setReaderScreenAction(formData: FormData): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  const files: Array<{ device: ReaderScreenDevice; file: File }> = []
  for (const s of READER_SCREENS) {
    const f = formData.get(s.device)
    if (!(f instanceof File) || f.size === 0 || f.size > SCREEN_MAX_BYTES) return { ok: false, error: 'screenInvalid' }
    if (!sniffLogoType(new Uint8Array(await f.slice(0, 8).arrayBuffer()))) return { ok: false, error: 'screenInvalid' }
    files.push({ device: s.device, file: f })
  }

  const target = await screenTarget(tenantId)
  if (!target.ok) return { ok: false, error: target.error }

  let configId: string
  const fileIds: Partial<Record<ReaderScreenDevice, string>> = {}
  try {
    for (const { device, file } of files) {
      fileIds[device] = (await uploadReaderScreenFile({ tenantId, file, filename: `reader-screen-${device}.jpg` })).fileId
    }
    configId = (
      await ensureReaderConfiguration({
        tenantId,
        readerId: target.reader.readerId,
        locationId: target.reader.locationId,
        configId: target.configId,
        body: readerScreenBody(fileIds),
      })
    ).configId
  } catch (e) {
    const detail = e instanceof Error ? e.message : undefined
    console.error('[card-reader] set screen failed', detail)
    return { ok: false, error: 'screenFailed', detail }
  }
  await saveConfigId(tenantId, configId)

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { section: 'reader_screen', files: fileIds, configuration: configId },
  })
  revalidatePath('/settings/card-reader')
  return { ok: true }
}

/** Back to Stripe's own screen: the pictures come off, the configuration (and its tips) stays. Owners only. */
export async function clearReaderScreenAction(): Promise<ReaderActionResult> {
  const { userId, tenantId } = await owner()
  const target = await screenTarget(tenantId)
  if (!target.ok) return { ok: false, error: target.error }
  let configId: string
  try {
    configId = (
      await ensureReaderConfiguration({
        tenantId,
        readerId: target.reader.readerId,
        locationId: target.reader.locationId,
        configId: target.configId,
        body: readerScreenBody(null),
      })
    ).configId
  } catch (e) {
    const detail = e instanceof Error ? e.message : undefined
    console.error('[card-reader] clear screen failed', detail)
    return { ok: false, error: 'screenFailed', detail }
  }
  await saveConfigId(tenantId, configId)
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { section: 'reader_screen', cleared: true, configuration: configId },
  })
  revalidatePath('/settings/card-reader')
  return { ok: true }
}
