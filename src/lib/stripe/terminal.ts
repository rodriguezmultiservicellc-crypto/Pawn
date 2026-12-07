/**
 * Stripe Terminal — server-side PaymentIntent creation for card-present
 * payments at the POS.
 *
 * SCOPE FOR THIS PHASE:
 *   - Create a PaymentIntent on the per-tenant Connect account
 *     (`tenant_billing_settings.stripe_account_id`) with
 *     `allowed_payment_method_types: ['card_present']` and
 *     `capture_method: 'automatic'`.
 *   - Cancel a PaymentIntent (reader timeout / clerk back-out).
 *   - Refund a card payment (return flow).
 *
 * DEFERRED (next agent, when hardware is available):
 *   - Browser-side reader pairing via `@stripe/terminal-js` (createTerminal,
 *     discoverReaders, connectReader, collectPaymentMethod, processPayment).
 *   - `payment_intent.payment_failed` → card_present_status 'failed'.
 *   - Real BBPOS WisePOS E / S700 firmware testing.
 *
 * HOW A CARD TENDER COUNTS (patches/0071, lib/pos/card-settle.ts):
 *   Creating the PaymentIntent adds a 'pending' sale_payments row and does
 *   NOT touch sales.paid_total. The tender counts when it settles — the
 *   Stripe webhook on `payment_intent.succeeded`, or an owner / manager /
 *   chain_admin confirming the reader approved it
 *   (/pos/sales/[id]/actions.ts: confirmCardPaymentAction). A sale cannot
 *   complete on a pending card.
 *
 * ENV VARS REQUIRED:
 *   STRIPE_SECRET_KEY — platform-level (used to act on behalf of the
 *                       connected account via Stripe-Account header).
 *
 * RUNTIME:
 *   This file is server-only — never import from a client component.
 *   The actions in /pos/.../actions.ts call these helpers AFTER guarding
 *   tenant + role.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripeFetch, stripeUploadFile, type StripeFormBody } from './http'
import { READER_SCREENS, type ReaderScreenDevice } from '@/lib/pos/reader-screen-image'
import { getTenantSecret } from '@/lib/secrets/vault'
import { isStripeTestKey } from '@/lib/pos/reader'

export type StripeChargeMode = 'connect' | 'own_key' | 'platform'

/** Where a shop's card calls go: which key, and (Connect only) which account. */
export type StripeTarget = { mode: StripeChargeMode; accountId?: string; apiKey?: string }

/**
 * Resolve the Stripe account a shop's card charges run on
 * (settings.stripe_charge_mode, patches/0087):
 *   connect   its Express account under the RMS platform (Stripe-Account)
 *   own_key   its own secret key from Vault
 *   platform  the RMS account itself (superadmin-set; testing / RMS shops)
 * Throws 'tenant_stripe_not_connected' when the chosen mode is not set up
 * yet — surfaced cleanly in the action layer.
 */
export async function stripeTarget(tenantId: string): Promise<StripeTarget> {
  const admin = createAdminClient()
  const { data: s } = await admin
    .from('settings')
    .select('stripe_charge_mode')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const mode = (s?.stripe_charge_mode ?? 'connect') as StripeChargeMode

  if (mode === 'platform') {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('stripe_secret_key_missing')
    return { mode }
  }
  if (mode === 'own_key') {
    const apiKey = await getTenantSecret(tenantId, 'stripe_own_secret_key')
    if (!apiKey) throw new Error('tenant_stripe_not_connected')
    return { mode, apiKey }
  }

  const { data, error } = await admin
    .from('tenant_billing_settings')
    .select('stripe_account_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) {
    throw new Error(`tenant_billing_lookup_failed: ${error.message}`)
  }
  if (!data?.stripe_account_id) {
    throw new Error('tenant_stripe_not_connected')
  }
  return { mode, accountId: data.stripe_account_id }
}

export type CardPresentPaymentIntent = {
  id: string
  client_secret: string | null
  status: string
  amount: number
  currency: string
}

/**
 * Create a card-present PaymentIntent on the tenant's connected account.
 * Amount is dollars (numeric(18,4)) — converted to integer cents inline.
 */
export async function createCardPresentPaymentIntent(args: {
  tenantId: string
  amount: number
  /** A sale's charge (New sale). A pawn / layaway payment passes metadata instead. */
  saleId?: string
  currency?: string
  description: string
  metadata?: Record<string, string>
}): Promise<CardPresentPaymentIntent> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  const cents = Math.max(1, Math.round(args.amount * 100))
  const currency = (args.currency ?? 'usd').toLowerCase()

  const body: Record<string, string | number> = {
    amount: cents,
    currency,
    // endive (STRIPE_API_VERSION) refuses payment_method_types; a Terminal
    // payment must list card_present here instead.
    'allowed_payment_method_types[0]': 'card_present',
    capture_method: 'automatic',
    description: args.description,
    'metadata[tenant_id]': args.tenantId,
  }
  if (args.saleId) body['metadata[sale_id]'] = args.saleId
  if (args.metadata) {
    for (const [k, v] of Object.entries(args.metadata)) {
      body[`metadata[${k}]`] = v
    }
  }

  return stripeFetch<CardPresentPaymentIntent>('/payment_intents', {
    method: 'POST',
    body,
    accountId,
    apiKey,
  })
}

/**
 * Cancel a PaymentIntent (reader timeout / clerk back-out).
 */
export async function cancelPaymentIntent(args: {
  tenantId: string
  paymentIntentId: string
}): Promise<{ id: string; status: string }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<{ id: string; status: string }>(
    `/payment_intents/${encodeURIComponent(args.paymentIntentId)}/cancel`,
    {
      method: 'POST',
      accountId,
      apiKey,
    },
  )
}

/**
 * Refund a card payment. Used by the return action when the original
 * payment was on a card and the customer wants their card credited.
 */
export async function refundCardPayment(args: {
  tenantId: string
  paymentIntentId: string
  amount: number
  reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer'
  metadata?: Record<string, string>
  /** Same key → Stripe returns the first refund instead of making a second. */
  idempotencyKey?: string
}): Promise<{ id: string; status: string; amount: number }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  const cents = Math.max(1, Math.round(args.amount * 100))
  const body: Record<string, string | number> = {
    payment_intent: args.paymentIntentId,
    amount: cents,
    reason: args.reason ?? 'requested_by_customer',
  }
  if (args.metadata) {
    for (const [k, v] of Object.entries(args.metadata)) {
      body[`metadata[${k}]`] = v
    }
  }
  return stripeFetch<{ id: string; status: string; amount: number }>(
    '/refunds',
    {
      method: 'POST',
      body,
      accountId,
      apiKey,
      idempotencyKey: args.idempotencyKey,
    },
  )
}

// ── Server-driven reader (patches/0086) ─────────────────────────────────────
//
// One paired reader per shop (Pawn runs one open register per shop). The
// app pushes each PaymentIntent to the reader and polls the intent — no
// browser SDK, no reader discovery in the browser. Every call acts on the
// shop's connected account.

/**
 * True when this shop's charges run on a Stripe TEST key (simulated readers
 * and "simulate tap" allowed): its own key in own_key mode, else the platform
 * key.
 */
export async function tenantStripeTestMode(tenantId: string): Promise<boolean> {
  try {
    const t = await stripeTarget(tenantId)
    return isStripeTestKey(t.apiKey ?? process.env.STRIPE_SECRET_KEY)
  } catch {
    return false
  }
}

/** The shop's chosen Stripe account is set up, so it can take card charges. */
export async function tenantStripeReady(tenantId: string): Promise<boolean> {
  try {
    const t = await stripeTarget(tenantId)
    // own_key carries its own key; the other modes need the platform key.
    return t.mode === 'own_key' || !!process.env.STRIPE_SECRET_KEY
  } catch {
    return false
  }
}

/** Name + id of the account the shop charges on, for the settings page. */
export async function stripeAccountInfo(tenantId: string): Promise<{ id: string; name: string | null; live: boolean } | null> {
  try {
    const t = await stripeTarget(tenantId)
    const path = t.accountId ? `/accounts/${encodeURIComponent(t.accountId)}` : '/account'
    const a = await stripeFetch<{
      id: string
      livemode?: boolean
      business_profile?: { name?: string | null } | null
      settings?: { dashboard?: { display_name?: string | null } | null } | null
    }>(path, { method: 'GET', apiKey: t.apiKey })
    const key = t.apiKey ?? process.env.STRIPE_SECRET_KEY ?? ''
    return {
      id: a.id,
      name: a.business_profile?.name ?? a.settings?.dashboard?.display_name ?? null,
      live: !isStripeTestKey(key),
    }
  } catch {
    return null
  }
}

/** Check a pasted secret key against Stripe before saving it (own_key mode). */
export async function verifyStripeKey(apiKey: string): Promise<{ ok: true; id: string; name: string | null } | { ok: false; error: string }> {
  try {
    const a = await stripeFetch<{ id: string; business_profile?: { name?: string | null } | null }>('/account', {
      method: 'GET',
      apiKey,
    })
    return { ok: true, id: a.id, name: a.business_profile?.name ?? null }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'stripe_error' }
  }
}

export type StripeReader = {
  id: string
  label: string | null
  /** Terminal Location id the reader is registered at. */
  location?: string | null
  device_type: string | null
  status: 'online' | 'offline' | null
  serial_number: string | null
  action: {
    type?: string | null
    status?: string | null
    failure_message?: string | null
    process_payment_intent?: { payment_intent?: string | { id: string } | null } | null
  } | null
}

/** Create the shop's Terminal Location (Stripe requires one per reader). */
export async function createTerminalLocation(args: {
  tenantId: string
  displayName: string
  address: { line1: string; city: string; state: string; postal_code: string }
}): Promise<{ id: string }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<{ id: string }>('/terminal/locations', {
    method: 'POST',
    accountId,
    apiKey,
    body: {
      display_name: args.displayName.slice(0, 100),
      'address[line1]': args.address.line1,
      'address[city]': args.address.city,
      'address[state]': args.address.state,
      'address[postal_code]': args.address.postal_code,
      'address[country]': 'US',
      'metadata[tenant_id]': args.tenantId,
    },
  })
}

/** Pair a reader with the code it shows on screen (test mode: 'simulated-wpe'). */
export async function registerTerminalReader(args: {
  tenantId: string
  registrationCode: string
  label: string
  locationId: string
}): Promise<StripeReader> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<StripeReader>('/terminal/readers', {
    method: 'POST',
    accountId,
    apiKey,
    body: {
      registration_code: args.registrationCode,
      label: args.label.slice(0, 60),
      location: args.locationId,
      'metadata[tenant_id]': args.tenantId,
    },
  })
}

export async function getTerminalReader(args: { tenantId: string; readerId: string }): Promise<StripeReader> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<StripeReader>(`/terminal/readers/${encodeURIComponent(args.readerId)}`, {
    method: 'GET',
    accountId,
    apiKey,
  })
}

/**
 * Hand a PaymentIntent to the reader; it starts asking for the card.
 * `askForTip` (settings.reader_tips_enabled, patches/0096): when false the
 * reader is told to skip its tip screen for this charge. When true nothing
 * is sent and the reader offers the shop's tip choices — if the shop's
 * Terminal Configuration has any (ensureReaderTipChoices).
 */
export async function processPaymentIntentOnReader(args: {
  tenantId: string
  readerId: string
  paymentIntentId: string
  askForTip: boolean
}): Promise<StripeReader> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<StripeReader>(
    `/terminal/readers/${encodeURIComponent(args.readerId)}/process_payment_intent`,
    {
      method: 'POST',
      accountId,
      apiKey,
      body: {
        payment_intent: args.paymentIntentId,
        ...(args.askForTip ? {} : { 'process_config[skip_tipping]': true }),
      },
    },
  )
}

/** Stop whatever the reader is doing (clerk cancelled at the counter). */
export async function cancelReaderAction(args: { tenantId: string; readerId: string }): Promise<StripeReader> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<StripeReader>(`/terminal/readers/${encodeURIComponent(args.readerId)}/cancel_action`, {
    method: 'POST',
    accountId,
    apiKey,
  })
}

export type CardPresentIntentStatus = {
  id: string
  status: string
  /** Cents charged — includes the tip once the charge succeeds. */
  amount?: number
  /** Tip added on the reader, cents: null = not asked, 0 = none chosen. */
  amount_details?: { tip?: { amount?: number | null } | null } | null
  last_payment_error?: { message?: string | null; code?: string | null; decline_code?: string | null } | null
  latest_charge?: {
    id: string
    /** Cents charged / already refunded on this charge. */
    amount?: number
    amount_refunded?: number
    payment_method_details?: {
      card_present?: { brand?: string | null; last4?: string | null } | null
    } | null
  } | string | null
}

/** The intent with its latest charge expanded (brand + last 4 after approval). */
export async function retrievePaymentIntent(args: {
  tenantId: string
  paymentIntentId: string
}): Promise<CardPresentIntentStatus> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  return stripeFetch<CardPresentIntentStatus>(
    `/payment_intents/${encodeURIComponent(args.paymentIntentId)}?expand[]=latest_charge`,
    { method: 'GET', accountId, apiKey },
  )
}

/** TEST MODE ONLY: make a simulated reader "tap" a test card. */
export async function simulateReaderTap(args: { tenantId: string; readerId: string }): Promise<StripeReader> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  if (!isStripeTestKey(apiKey ?? process.env.STRIPE_SECRET_KEY)) throw new Error('stripe_not_test_mode')
  return stripeFetch<StripeReader>(
    `/test_helpers/terminal/readers/${encodeURIComponent(args.readerId)}/present_payment_method`,
    { method: 'POST', accountId, apiKey },
  )
}

/** Readers already registered on the shop's Stripe account (to reuse one without re-pairing). */
export async function listTerminalReaders(tenantId: string): Promise<StripeReader[]> {
  const { accountId, apiKey } = await stripeTarget(tenantId)
  const r = await stripeFetch<{ data: (StripeReader & { location?: string | null })[] }>('/terminal/readers?limit=50', {
    method: 'GET',
    accountId,
    apiKey,
  })
  return r.data
}

/**
 * Put the shop's tip choices on its reader (patches/0096).
 *
 * A reader only shows a tip screen when the Terminal Configuration that
 * applies to its Location has tip choices for the currency. This keeps
 * those choices in ONE configuration and returns its id:
 *   - the configuration this app saved before → its tip choices are updated;
 *   - else the configuration the Location already uses, if any → tip choices
 *     are added to it (its other settings are left alone);
 *   - else a new configuration is created and set on the Location.
 * Stripe says a change can take a few minutes to reach the reader.
 * Turning tips OFF does not touch Stripe: each charge is sent with
 * skip_tipping instead.
 */
export async function ensureReaderTipChoices(args: {
  tenantId: string
  readerId: string
  locationId: string | null
  configId: string | null
  percentages: number[]
}): Promise<{ configId: string }> {
  const tipping: StripeFormBody = {}
  args.percentages.forEach((p, i) => {
    tipping[`tipping[usd][percentages][${i}]`] = p
  })
  return ensureReaderConfiguration({ ...args, body: tipping })
}

/**
 * Write settings onto the shop's ONE reader Terminal Configuration and return
 * its id (settings.stripe_terminal_tip_config_id — despite the name, it is
 * "the reader configuration": tips AND the screen image live on it). A
 * Location has ONE configuration_overrides, so a second configuration would
 * silently drop the other's settings. Order:
 *   - the configuration this app saved before → updated;
 *   - else the one the Location already uses → updated (its other settings
 *     are left alone);
 *   - else a new one is created and set on the Location.
 */
export async function ensureReaderConfiguration(args: {
  tenantId: string
  readerId: string
  locationId: string | null
  configId: string | null
  body: StripeFormBody
}): Promise<{ configId: string }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  const update = (id: string) =>
    stripeFetch<{ id: string }>(`/terminal/configurations/${encodeURIComponent(id)}`, {
      method: 'POST',
      accountId,
      apiKey,
      body: args.body,
    })

  if (args.configId) {
    try {
      return { configId: (await update(args.configId)).id }
    } catch (e) {
      // Deleted on Stripe's side, or from another account: set it up again.
      console.warn('[terminal] saved reader configuration could not be updated', e instanceof Error ? e.message : e)
    }
  }

  const locationId =
    args.locationId ?? (await getTerminalReader({ tenantId: args.tenantId, readerId: args.readerId })).location ?? null
  if (!locationId) throw new Error('reader_has_no_location')

  const location = await stripeFetch<{ id: string; configuration_overrides?: string | null }>(
    `/terminal/locations/${encodeURIComponent(locationId)}`,
    { method: 'GET', accountId, apiKey },
  )
  if (location.configuration_overrides) {
    return { configId: (await update(location.configuration_overrides)).id }
  }

  const created = await stripeFetch<{ id: string }>('/terminal/configurations', {
    method: 'POST',
    accountId,
    apiKey,
    body: { ...args.body, name: 'Counter reader' },
  })
  await stripeFetch<{ id: string }>(`/terminal/locations/${encodeURIComponent(locationId)}`, {
    method: 'POST',
    accountId,
    apiKey,
    body: { configuration_overrides: created.id },
  })
  return { configId: created.id }
}

// ── Reader screen image (Stripe "splash screen") ────────────────────────────

type StripeFile = { id: string; links?: { data?: Array<{ url?: string | null }> } }

/** Upload one picture for the reader screen (purpose terminal_reader_splashscreen). */
export async function uploadReaderScreenFile(args: {
  tenantId: string
  file: Blob
  filename: string
}): Promise<{ fileId: string; url: string | null }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  const upload = (withLink: boolean) =>
    stripeUploadFile<StripeFile>({
      file: args.file,
      filename: args.filename,
      purpose: 'terminal_reader_splashscreen',
      withLink,
      accountId,
      apiKey,
    })
  let f: StripeFile
  try {
    f = await upload(true)
  } catch (e) {
    // The preview link is a nice-to-have: if Stripe refuses it, upload
    // without it (the reader still gets the picture). Luna Azul's same call
    // got a bare "Invalid request" on 2026-12-07.
    console.warn('[terminal] screen upload with link refused, retrying without', e instanceof Error ? e.message : e)
    f = await upload(false)
  }
  return { fileId: f.id, url: f.links?.data?.[0]?.url ?? null }
}

/**
 * Put the pictures on the reader configuration — or, with null, take them
 * off ('' tells Stripe to clear the field; the configuration and its tips
 * stay).
 */
export function readerScreenBody(fileIds: Partial<Record<ReaderScreenDevice, string>> | null): StripeFormBody {
  const body: StripeFormBody = {}
  for (const s of READER_SCREENS) body[`${s.device}[splashscreen]`] = fileIds ? (fileIds[s.device] ?? '') : ''
  return body
}

/**
 * What the WisePOS E shows now: the file on the reader configuration and a
 * link to look at it. An image set from Stripe's dashboard may have no link
 * (url null, fileId set).
 */
export async function readReaderScreen(args: {
  tenantId: string
  configId: string
}): Promise<{ fileId: string | null; url: string | null }> {
  const { accountId, apiKey } = await stripeTarget(args.tenantId)
  const cfg = await stripeFetch<Record<string, { splashscreen?: string | null } | null | undefined>>(
    `/terminal/configurations/${encodeURIComponent(args.configId)}`,
    { method: 'GET', accountId, apiKey },
  )
  const fileId = cfg.bbpos_wisepos_e?.splashscreen ?? null
  if (!fileId) return { fileId: null, url: null }
  const f = await stripeFetch<StripeFile>(`/files/${encodeURIComponent(fileId)}`, { method: 'GET', accountId, apiKey })
  return { fileId, url: f.links?.data?.[0]?.url ?? null }
}
