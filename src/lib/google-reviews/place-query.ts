// src/lib/google-reviews/place-query.ts
//
// "Find my shop" (Settings > Integrations > Google Reviews) searches Google
// with the shop's NAME AND ADDRESS together — never the address alone, which
// returns the building, not the business (Eddy's Jewelers at 3306 W Columbus
// Dr sits next to another business at 3308). Pure: no I/O.

export type ShopProfileForSearch = {
  name: string | null
  dba: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
}

export type ShopProfileGap = 'name' | 'address' | 'city_or_zip'

/** At most this many matches are shown to the owner. */
export const PLACE_MATCH_MAX = 3

/** Lookups per shop per rolling hour (counted in audit_log). */
export const PLACE_LOOKUPS_PER_HOUR = 5

const clean = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()

/** What the profile lacks for a search; empty = ready. */
export function shopProfileGaps(p: ShopProfileForSearch): ShopProfileGap[] {
  const gaps: ShopProfileGap[] = []
  if (!clean(p.dba) && !clean(p.name)) gaps.push('name')
  if (!clean(p.address)) gaps.push('address')
  if (!clean(p.city) && !clean(p.zip)) gaps.push('city_or_zip')
  return gaps
}

/**
 * "<store name>, <street>, <city>, <state> <zip>". The trade name (DBA) is
 * what the Google listing carries, so it wins over the legal name.
 * Returns null while the profile has gaps.
 */
export function placeSearchQuery(p: ShopProfileForSearch): string | null {
  if (shopProfileGaps(p).length > 0) return null
  const name = clean(p.dba) || clean(p.name)
  const stateZip = [clean(p.state), clean(p.zip)].filter(Boolean).join(' ')
  return [name, clean(p.address), clean(p.city), stateZip].filter(Boolean).join(', ')
}

export type PlaceMatch = {
  placeId: string
  name: string
  address: string
  rating: number | null
  reviewCount: number | null
}

/** Reads Places API (New) searchText's body; keeps at most PLACE_MATCH_MAX. */
export function parsePlaceMatches(body: unknown): PlaceMatch[] {
  const places = (body as { places?: unknown[] } | null)?.places
  if (!Array.isArray(places)) return []
  const out: PlaceMatch[] = []
  for (const raw of places) {
    const p = raw as {
      id?: unknown
      displayName?: { text?: unknown }
      formattedAddress?: unknown
      rating?: unknown
      userRatingCount?: unknown
    }
    if (typeof p.id !== 'string' || !p.id) continue
    out.push({
      placeId: p.id,
      name: typeof p.displayName?.text === 'string' ? p.displayName.text : '',
      address: typeof p.formattedAddress === 'string' ? p.formattedAddress : '',
      rating: typeof p.rating === 'number' ? p.rating : null,
      reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
    })
    if (out.length === PLACE_MATCH_MAX) break
  }
  return out
}
