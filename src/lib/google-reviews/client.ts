// src/lib/google-reviews/client.ts
//
// Google Places API (New) — the only Places API this app calls. One key
// covers both calls: the shop's own key (Vault) or the platform's
// GOOGLE_PLACES_API_KEY; the caller resolves it. Server-only: the key never
// reaches the browser. Neither function throws.
import 'server-only'
import type { PlaceDetails } from './types'
import { PLACE_MATCH_MAX, parsePlaceMatches, type PlaceMatch } from './place-query'
import { PLACE_DETAILS_FIELD_MASK, placeDetailsFromNew } from './place-details'

const PLACES_URL = 'https://places.googleapis.com/v1/places'
/** No answer by then = a `network: …` failure, like any other. */
const TIMEOUT_MS = 15_000
// The confirm cards need name, address, rating and review count — that is
// the Text Search "Pro" tier (monthly free allowance; ~1 lookup per shop).
const SEARCH_FIELD_MASK =
  'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount'

type GoogleCall = { ok: true; body: unknown } | { ok: false; error: string }

/**
 * One Places API (New) request. A failure is Google's own status in lower
 * case (`permission_denied` = Places API (New) not enabled for the key,
 * `not_found` / `invalid_argument` = a bad Place ID), `http_<n>`, or
 * `network: …`. It is stored in tenant_google_reviews.last_error and shown
 * to the operator, never to the public.
 */
async function callPlaces(url: string, init: RequestInit, apiKey: string, fieldMask: string): Promise<GoogleCall> {
  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      // The callers' DB cache is the cache layer.
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        ...(init.headers ?? {}),
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': fieldMask,
      },
    })
  } catch (e) {
    return { ok: false, error: `network: ${e instanceof Error ? e.message : 'unknown'}` }
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    if (res.ok) return { ok: false, error: 'invalid_json' }
  }
  if (!res.ok) {
    const status = (body as { error?: { status?: unknown } } | null)?.error?.status
    return { ok: false, error: typeof status === 'string' ? status.toLowerCase() : `http_${res.status}` }
  }
  return { ok: true, body }
}

/**
 * Rating, review count and up to 5 reviews for one place, in the stored
 * PlaceDetails shape (`placeDetailsFromNew`). English for cache stability —
 * the widget re-renders relative times through Intl.
 */
export async function fetchPlaceDetails(opts: {
  placeId: string
  apiKey: string
}): Promise<PlaceDetails | { error: string }> {
  const url = `${PLACES_URL}/${encodeURIComponent(opts.placeId.trim())}?languageCode=en`
  const res = await callPlaces(url, { method: 'GET' }, opts.apiKey, PLACE_DETAILS_FIELD_MASK)
  if (!res.ok) return { error: res.error }
  return placeDetailsFromNew(res.body) ?? { error: 'no_result' }
}

/** "Find my shop": Text Search with the shop's name + address. */
export async function searchPlaces(opts: {
  query: string
  apiKey: string
}): Promise<{ matches: PlaceMatch[] } | { error: string }> {
  const res = await callPlaces(
    `${PLACES_URL}:searchText`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ textQuery: opts.query, pageSize: PLACE_MATCH_MAX, languageCode: 'en' }),
    },
    opts.apiKey,
    SEARCH_FIELD_MASK,
  )
  if (!res.ok) return { error: res.error }
  return { matches: parsePlaceMatches(res.body) }
}
