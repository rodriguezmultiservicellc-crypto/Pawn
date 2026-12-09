import 'server-only'
import { cleanQgoldStyle, qgoldItemFromDetail, qgoldSearchHit } from './qgold-parse'
import type { CatalogRow } from './fields'

/**
 * ONE Quality Gold item from its PUBLIC product page data (rule 60; Eddy,
 * 2026-12-09). Exactly the two requests qgold.com makes for a visitor who is
 * NOT logged in — no cookie, no login, no account data — for one style the
 * clerk typed, when the clerk presses the button. Never call it in a loop,
 * never for a list: the whole catalog comes from Quality Gold's file.
 */
const API = 'https://jewelers.services/productcore/api'
// The public qgold.com catalog (the group the open site searches in).
const PUBLIC_GROUP = 72728
const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  Origin: 'https://qgold.com',
  Referer: 'https://qgold.com/',
}

export type QgoldLookup =
  | { ok: true; row: CatalogRow; discontinued: boolean }
  | { ok: false; error: 'bad_style' | 'not_found' | 'unavailable' }

async function post(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`qgold ${res.status}`)
  return res.json()
}

export async function lookupQgoldPublic(rawStyle: string): Promise<QgoldLookup> {
  const style = cleanQgoldStyle(rawStyle)
  if (!style) return { ok: false, error: 'bad_style' }
  try {
    const ps = await post(`${API}/ps/${encodeURIComponent(style)}`, {
      groupID: PUBLIC_GROUP,
      SearchTerms: style,
      page: 1,
      sortCode: 5,
      filters: [{ key: 'ItemsPerPage', value: '36' }],
    })
    const hit = qgoldSearchHit(ps, style)
    if (!hit) return { ok: false, error: 'not_found' }
    const slug = hit.urlDescription.toLowerCase()
    const pd = await post(`${API}/pd/${encodeURIComponent(slug)}/${encodeURIComponent(hit.style.toLowerCase())}`, { Context: null })
    const item = qgoldItemFromDetail(pd)
    if (!item) return { ok: false, error: 'not_found' }
    return { ok: true, ...item }
  } catch (e) {
    console.error('[supplier-catalog] qgold lookup', e instanceof Error ? e.message : e)
    return { ok: false, error: 'unavailable' }
  }
}
