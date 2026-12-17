/**
 * Admin updates the superadmin chose to show to stores too (Eddy, 2026-12-17:
 * "a button in the admin list … it pushes to the user side as well"). Pure —
 * store-updates.test.ts. The reads / the write are whats-new-server.ts.
 *
 * A pushed entry is an ADMIN_UPDATES entry listed in `platform_settings`
 * 'whats_new_pushed'. On the store's What's new it shows with the day it was
 * pushed, and sits where that push happened in the list: `sort` is frozen at
 * the push as the later of the push day and the newest entry then on the
 * list, so it lands on top (and shows as New) and later entries go above it.
 */

import { ADMIN_UPDATES, type AdminUpdate } from '@/lib/admin/admin-updates'
import { WHATS_NEW, type WhatsNewEntry } from './whats-new'

export type PushedUpdate = {
  /** An ADMIN_UPDATES id. */
  id: string
  /** When it was pushed (ISO). */
  at: string
  /** YYYY-MM-DD shown on the store side (the push day, Sol's day). */
  day: string
  /** YYYY-MM-DD it sorts by (frozen at the push). */
  sort: string
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

/** The stored list, cleaned: known shape only, one row per id (the first wins). */
export function cleanPushed(raw: unknown): PushedUpdate[] {
  const list = (raw as { pushed?: unknown } | null)?.pushed
  if (!Array.isArray(list)) return []
  const out: PushedUpdate[] = []
  const seen = new Set<string>()
  for (const x of list) {
    const r = x as Partial<PushedUpdate> | null
    if (!r || typeof r.id !== 'string' || typeof r.at !== 'string' || typeof r.day !== 'string' || typeof r.sort !== 'string') continue
    if (!YMD.test(r.day) || !YMD.test(r.sort) || Number.isNaN(Date.parse(r.at)) || seen.has(r.id)) continue
    seen.add(r.id)
    out.push({ id: r.id, at: r.at, day: r.day, sort: r.sort })
  }
  return out
}

/** The sort day of a push made `today`: on top of everything on the list now. */
export function pushSortDay(today: string, list: readonly WhatsNewEntry[]): string {
  const newest = list.reduce((m, e) => ((e.sort ?? e.date) > m ? (e.sort ?? e.date) : m), '')
  return newest > today ? newest : today
}

/**
 * What a store sees on What's new: the code's entries plus the pushed admin
 * updates, newest first. A pushed id that is no longer an admin update is
 * skipped. On the same day a pushed entry sits above the code's entries (it
 * was pushed after they existed).
 */
export function storeWhatsNew(
  pushed: readonly PushedUpdate[],
  adminUpdates: readonly AdminUpdate[] = ADMIN_UPDATES,
  code: readonly WhatsNewEntry[] = WHATS_NEW,
): WhatsNewEntry[] {
  const byId = new Map(adminUpdates.map((u) => [u.id, u]))
  const codeIds = new Set(code.map((e) => e.id))
  const extra: WhatsNewEntry[] = []
  for (const p of [...pushed].sort((a, b) => b.at.localeCompare(a.at))) {
    const u = byId.get(p.id)
    if (!u || codeIds.has(p.id)) continue
    extra.push({ id: u.id, date: p.day, sort: p.sort, en: u.en, es: u.es })
  }
  if (extra.length === 0) return [...code]
  const key = (e: WhatsNewEntry) => e.sort ?? e.date
  const out: WhatsNewEntry[] = []
  let i = 0
  for (const c of code) {
    while (i < extra.length && key(extra[i]) >= key(c)) out.push(extra[i++])
    out.push(c)
  }
  while (i < extra.length) out.push(extra[i++])
  return out
}
