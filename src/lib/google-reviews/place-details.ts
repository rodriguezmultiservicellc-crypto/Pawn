// src/lib/google-reviews/place-details.ts
//
// Places API (New) — GET places/{id} — answers in its own shape. The cache
// row, the filters, the hide list and the public widget all read the legacy
// PlaceDetails shape, so the answer is turned into that here and nowhere
// else. Pure: no I/O.
//
// A review's `time` is its publish time in unix seconds — the same value the
// legacy API returned — so reviews hidden before the move stay hidden.

import type { GoogleReview, PlaceDetails } from './types'

/** Fields asked of Places API (New). Keep in step with placeDetailsFromNew. */
export const PLACE_DETAILS_FIELD_MASK =
  'displayName,rating,userRatingCount,reviews,googleMapsUri,businessStatus'

/** Google returns at most 5 reviews; never keep more. */
const REVIEW_MAX = 5

const BUSINESS_STATUSES = new Set(['OPERATIONAL', 'CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY'])

type NewReview = {
  rating?: unknown
  text?: { text?: unknown }
  originalText?: { text?: unknown }
  relativePublishTimeDescription?: unknown
  publishTime?: unknown
  authorAttribution?: { displayName?: unknown; uri?: unknown; photoUri?: unknown }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

function reviewFromNew(r: NewReview): GoogleReview | null {
  const rating = num(r.rating)
  const publishedMs = typeof r.publishTime === 'string' ? Date.parse(r.publishTime) : NaN
  // A review without a rating or a publish time cannot be filtered or hidden.
  if (rating == null || !Number.isFinite(publishedMs)) return null
  return {
    author_name: str(r.authorAttribution?.displayName) ?? '—',
    author_url: str(r.authorAttribution?.uri),
    profile_photo_url: str(r.authorAttribution?.photoUri),
    rating,
    relative_time_description: str(r.relativePublishTimeDescription),
    text: str(r.text?.text) ?? str(r.originalText?.text),
    time: Math.floor(publishedMs / 1000),
  }
}

/** Places API (New) place → the stored PlaceDetails shape. */
export function placeDetailsFromNew(body: unknown): PlaceDetails | null {
  if (!body || typeof body !== 'object') return null
  const p = body as {
    displayName?: { text?: unknown }
    rating?: unknown
    userRatingCount?: unknown
    reviews?: unknown
    googleMapsUri?: unknown
    businessStatus?: unknown
  }
  const out: PlaceDetails = {}
  const name = str(p.displayName?.text)
  if (name) out.name = name
  const rating = num(p.rating)
  if (rating != null) out.rating = rating
  const total = num(p.userRatingCount)
  if (total != null) out.user_ratings_total = total
  const url = str(p.googleMapsUri)
  if (url) out.url = url
  if (typeof p.businessStatus === 'string' && BUSINESS_STATUSES.has(p.businessStatus)) {
    out.business_status = p.businessStatus as PlaceDetails['business_status']
  }
  if (Array.isArray(p.reviews)) {
    out.reviews = (p.reviews as NewReview[])
      .map(reviewFromNew)
      .filter((r): r is GoogleReview => r !== null)
      .slice(0, REVIEW_MAX)
  }
  return out
}
