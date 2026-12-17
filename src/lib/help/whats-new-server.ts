import 'server-only'

/**
 * What a store sees on What's new: the code's list plus the admin updates
 * the superadmin pushed to stores (platform_settings 'whats_new_pushed';
 * rules in store-updates.ts). Staff layout, the Help page and its "seen"
 * action all read it through `loadStoreWhatsNew`. A failed read gives the
 * code's list alone — the Help page never breaks for it.
 */

import { getPlatformSetting, setPlatformSetting } from '@/lib/platform/settings-server'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { ADMIN_UPDATES } from '@/lib/admin/admin-updates'
import { WHATS_NEW, type WhatsNewEntry } from './whats-new'
import { cleanPushed, pushSortDay, storeWhatsNew, type PushedUpdate } from './store-updates'

export async function loadPushedUpdates(): Promise<PushedUpdate[]> {
  const { value } = await getPlatformSetting('whats_new_pushed')
  return cleanPushed(value)
}

export async function loadStoreWhatsNew(): Promise<WhatsNewEntry[]> {
  try {
    return storeWhatsNew(await loadPushedUpdates())
  } catch (e) {
    console.error('[whats-new] pushed updates read failed', e instanceof Error ? e.message : e)
    return [...WHATS_NEW]
  }
}

/**
 * Show an admin update to stores too, or stop showing it. Call AFTER
 * requireSuperAdmin(). Pushing puts it on top of every store's What's new
 * (dated today, Sol's day) with the New mark; stopping takes it off.
 */
export async function setUpdatePushed(id: string, on: boolean, userId: string): Promise<{ ok: boolean; error?: 'unknown' | 'failed' }> {
  if (!ADMIN_UPDATES.some((u) => u.id === id)) return { ok: false, error: 'unknown' }
  const current = await loadPushedUpdates()
  const without = current.filter((p) => p.id !== id)
  let next = without
  if (on) {
    if (current.some((p) => p.id === id)) return { ok: true }
    const day = todayInTimezone('America/New_York')
    next = [...without, { id, at: new Date().toISOString(), day, sort: pushSortDay(day, storeWhatsNew(without)) }]
  }
  const r = await setPlatformSetting('whats_new_pushed', { pushed: next }, userId)
  return r.ok ? { ok: true } : { ok: false, error: 'failed' }
}
