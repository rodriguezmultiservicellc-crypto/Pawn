'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import {
  checkPhoneSystem,
  disableCallLogging,
  enableCallLogging,
  removePhoneSystemCredentials,
  savePhoneSystemCredentials,
  type PhoneSystemResult,
} from '@/lib/ringcentral/server'

/**
 * Settings → Phone system (patches/0324): the store's RingCentral account.
 * Owner / chain_admin — a login and an outside account, like Websites (rule
 * 56): not a permission key. The store id is the active store, never the
 * browser's.
 */
async function owner(): Promise<{ tenantId: string; userId: string }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

function done(r: PhoneSystemResult): PhoneSystemResult {
  revalidatePath('/settings/phone-system')
  revalidatePath('/settings')
  // The service's own words go to the server log, never to the screen.
  if (!r.ok && r.detail) console.warn('[ringcentral] settings', r.error, r.detail)
  return r.ok ? r : { ok: false, error: r.error }
}

export async function savePhoneSystemAction(input: { clientId: string; clientSecret: string; jwt: string }): Promise<PhoneSystemResult> {
  const { tenantId, userId } = await owner()
  return done(await savePhoneSystemCredentials(tenantId, userId, input ?? {}))
}

export async function testPhoneSystemAction(): Promise<PhoneSystemResult> {
  const { tenantId } = await owner()
  return done(await checkPhoneSystem(tenantId))
}

export async function removePhoneSystemAction(): Promise<PhoneSystemResult> {
  const { tenantId, userId } = await owner()
  return done(await removePhoneSystemCredentials(tenantId, userId))
}

export async function setCallLoggingAction(on: boolean): Promise<PhoneSystemResult> {
  const { tenantId, userId } = await owner()
  return done(on === true ? await enableCallLogging(tenantId, userId) : await disableCallLogging(tenantId, userId))
}
