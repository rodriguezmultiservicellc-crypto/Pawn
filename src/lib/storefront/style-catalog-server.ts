import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import {
  catalogDiff,
  catalogForDatabase,
  catalogHealth,
  MAX_CATALOG_BYTES,
  parseStyleCatalogText,
  type CachedStyle,
  type CatalogDiff,
  type CatalogHealth,
} from './style-catalog'

/**
 * Reads Tocoloro's style catalog (env TOCOLORO_STYLE_CATALOG_URL) into the
 * cache of patches/0257 — the daily cron `style-catalog` and the admin's
 * "Refresh now". Service role: call only after requireSuperAdmin() or the
 * cron secret.
 *
 * - No address configured = nothing happens (`not_configured`): the cached
 *   catalog (seeded with the 9 pairs) is used. Never an error.
 * - GET with If-None-Match (the stored ETag, only for the same address), 10 s,
 *   no redirects, 256 KB cap. 304 = only checked_at moves.
 * - The file goes ONLY through parseStyleCatalog and then
 *   storefront_style_catalog_apply (one transaction). Anything that fails —
 *   network, status, size, JSON, shape, the database — changes NOTHING in the
 *   catalog: only last_error / last_error_at are written, and System health
 *   shows it.
 */

export const CATALOG_TIMEOUT_MS = 10_000

export type RefreshResult =
  | { status: 'not_configured' }
  | { status: 'not_modified'; version: string }
  | { status: 'applied'; version: string; diff: CatalogDiff }
  | { status: 'failed'; error: string }

export function styleCatalogUrl(): string | null {
  const url = process.env.TOCOLORO_STYLE_CATALOG_URL?.trim()
  return url ? url : null
}

class FetchFailure extends Error {}

/** The body as text, refused past `cap` bytes (whatever Content-Length says). */
async function readCapped(res: Response, cap: number): Promise<string> {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > cap) throw new FetchFailure('too_large')
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > cap) {
      await reader.cancel().catch(() => {})
      throw new FetchFailure('too_large')
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(all)
}

export async function refreshStyleCatalog(fetchImpl: typeof fetch = fetch): Promise<RefreshResult> {
  const url = styleCatalogUrl()
  if (!url) return { status: 'not_configured' }

  const admin = createAdminClient()
  const fail = async (error: string): Promise<RefreshResult> => {
    const short = error.slice(0, 500)
    const { error: writeErr } = await admin
      .from('storefront_style_catalog')
      .update({ last_error: short, last_error_at: new Date().toISOString() })
      .eq('id', 1)
    if (writeErr) console.error('[style-catalog] record failure', writeErr.message)
    console.error('[style-catalog] refresh failed:', short)
    return { status: 'failed', error: short }
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  } catch {
    return fail('bad_source_url')
  }
  if (parsedUrl.protocol !== 'https:') return fail('bad_source_url')

  // A failed read is never "nothing cached" (rule 53).
  const { data: row, error: rowErr } = await admin
    .from('storefront_style_catalog')
    .select('version, etag, source_url')
    .eq('id', 1)
    .maybeSingle()
  if (rowErr || !row) return fail(`catalog_row_unreadable${rowErr ? `: ${rowErr.message}` : ''}`)

  let res: Response
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(row.etag && row.source_url === url ? { 'If-None-Match': row.etag } : {}),
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    return fail(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : `network: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (res.status === 304) {
    const { error } = await admin
      .from('storefront_style_catalog')
      .update({ checked_at: new Date().toISOString(), last_error: null, last_error_at: null })
      .eq('id', 1)
    if (error) return fail(`record_check: ${error.message}`)
    return { status: 'not_modified', version: row.version }
  }
  if (!res.ok) return fail(`HTTP ${res.status}`)

  let text: string
  try {
    text = await readCapped(res, MAX_CATALOG_BYTES)
  } catch (err) {
    return fail(err instanceof FetchFailure ? err.message : `read: ${err instanceof Error ? err.message : String(err)}`)
  }

  const parsed = parseStyleCatalogText(text)
  if (!parsed.ok) return fail(parsed.at ? `${parsed.error} at ${parsed.at}` : parsed.error)

  const current = await loadCachedStyles()
  if (!current) return fail('cache_unreadable')

  const { error: applyErr } = await admin.rpc('storefront_style_catalog_apply', {
    p_styles: catalogForDatabase(parsed.catalog),
    p_version: parsed.catalog.version,
    p_source_url: url,
    p_etag: res.headers.get('etag') ?? '',
  })
  if (applyErr) return fail(`apply: ${applyErr.message}`)

  return { status: 'applied', version: parsed.catalog.version, diff: catalogDiff(current, parsed.catalog) }
}

/** The cached styles and colors, removed ones included; null on a failed read. */
export async function loadCachedStyles(): Promise<CachedStyle[] | null> {
  const admin = createAdminClient()
  const [styles, colors] = await Promise.all([
    admin.from('storefront_styles').select('slug, removed_at'),
    admin.from('storefront_style_colors').select('style_slug, slug, removed_at'),
  ])
  if (styles.error || colors.error) {
    console.error('[style-catalog] read cache', styles.error?.message ?? colors.error?.message)
    return null
  }
  return (styles.data ?? []).map((s) => ({
    slug: s.slug,
    removed: s.removed_at !== null,
    colors: (colors.data ?? []).filter((c) => c.style_slug === s.slug).map((c) => ({ slug: c.slug, removed: c.removed_at !== null })),
  }))
}

/** System health's check of the catalog (rule 66). */
export async function styleCatalogHealth(): Promise<CatalogHealth> {
  const configured = styleCatalogUrl() !== null
  if (!configured) return catalogHealth(false, null, Date.now())
  const { data, error } = await createAdminClient()
    .from('storefront_style_catalog')
    .select('version, checked_at, last_error, last_error_at')
    .eq('id', 1)
    .maybeSingle()
  if (error) console.error('[style-catalog] health read', error.message)
  return catalogHealth(true, error ? null : (data ?? null), Date.now())
}
