'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import {
  adoptExistingProfile,
  cancelSetup,
  type AdoptResult,
  lookupExistingNumber,
  runNextStep,
  saveDraft,
  submitSetup,
  switchSending,
  type SwitchError,
  type NumberLookupResult,
  type RunResult,
  type SetupError,
  resubmitMarketing,
  runNextMarketingStep,
  submitMarketing,
  type MarketingError,
} from '@/lib/twilio/onboarding-server'

/**
 * Admin → Tenants → a store → Texting (patches/0301). Superadmin only; every
 * action checks it first. The store comes from the URL id, the Twilio
 * subaccount ONLY from that store's texting_setups row (never the browser).
 */

const uuid = z.uuid()

function refresh(tenantId: string) {
  revalidatePath(`/admin/tenants/${tenantId}`)
}

export async function saveTextingDraftAction(tenantId: string, input: unknown): Promise<{ ok: true } | { ok: false; error: SetupError }> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, error: 'failed' }
  const res = await saveDraft(tenantId, userId, input)
  if (res.ok) refresh(tenantId)
  return res
}

/** READ-ONLY lookup of an existing number on RMS's main account (nothing is changed). */
export async function lookupTextingNumberAction(tenantId: string, phone: string): Promise<NumberLookupResult> {
  await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success || typeof phone !== 'string') return { ok: false, error: 'phone' }
  return lookupExistingNumber(phone.slice(0, 30))
}

export async function submitTextingAction(
  tenantId: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: SetupError; errors?: Record<string, string> }> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, error: 'failed' }
  const res = await submitSetup(tenantId, userId, input)
  if (res.ok) refresh(tenantId)
  return res
}

/** One Twilio step (the page calls it again while `more`). */
export async function runTextingStepAction(tenantId: string): Promise<RunResult> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, step: null, status: null, error: 'failed', more: false }
  const res = await runNextStep(tenantId, userId)
  if (!res.more) refresh(tenantId)
  return res
}

/** Use a business profile made by hand in the store's subaccount (Twilio refused the API). */
export async function adoptTextingProfileAction(tenantId: string, profileSid: string): Promise<AdoptResult> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success || typeof profileSid !== 'string') return { ok: false, error: 'bad_sid' }
  const res = await adoptExistingProfile(tenantId, userId, profileSid.slice(0, 40))
  if (res.ok) refresh(tenantId)
  return res
}

/** Sending moves to the store's own registered number (patches/0307). */
export async function switchTextingSendingAction(
  tenantId: string,
): Promise<{ ok: true; number: string } | { ok: false; error: SwitchError; detail?: string }> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, error: 'failed' }
  const res = await switchSending(tenantId, userId)
  if (res.ok) {
    refresh(tenantId)
    revalidatePath('/settings/communications')
  }
  return res
}

export async function cancelTextingAction(tenantId: string): Promise<{ ok: true } | { ok: false; error: SetupError }> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, error: 'failed' }
  const res = await cancelSetup(tenantId, userId)
  if (res.ok) refresh(tenantId)
  return res
}

/** The store's MARKETING registration for text campaigns (patches/0310): submit the frozen review. */
export async function submitMarketingAction(
  tenantId: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: MarketingError; errors?: Record<string, string> }> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, error: 'failed' }
  const res = await submitMarketing(tenantId, userId, input)
  if (res.ok) refresh(tenantId)
  return res
}

/** Fix and send again a marketing campaign the carriers rejected (patches/0321). */
export async function resubmitMarketingAction(
  tenantId: string,
  expectSid: string,
  input: unknown,
): Promise<Awaited<ReturnType<typeof resubmitMarketing>>> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success || typeof expectSid !== 'string') return { ok: false, error: 'failed' }
  const res = await resubmitMarketing(tenantId, userId, expectSid, input)
  refresh(tenantId)
  return res
}

/** One marketing step (the page calls it again while `more`). */
export async function runMarketingStepAction(tenantId: string): Promise<RunResult> {
  const { userId } = await requireSuperAdmin()
  if (!uuid.safeParse(tenantId).success) return { ok: false, step: null, status: null, error: 'failed', more: false }
  const res = await runNextMarketingStep(tenantId, userId)
  if (!res.more) {
    refresh(tenantId)
    revalidatePath('/campaigns')
  }
  return res
}
