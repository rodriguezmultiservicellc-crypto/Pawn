import { describe, expect, it } from 'vitest'
import { parsePlaceMatches, placeSearchQuery, shopProfileGaps } from './place-query'

const eddys = {
  name: "Eddy's Jewelers Corp.",
  dba: "Eddy's Jewelers",
  address: '3306 W columbus Dr.',
  city: 'Tampa',
  state: 'FL',
  zip: '33607',
}

describe('placeSearchQuery', () => {
  it('searches by trade name and full address together', () => {
    expect(placeSearchQuery(eddys)).toBe(
      "Eddy's Jewelers, 3306 W columbus Dr., Tampa, FL 33607",
    )
  })

  it('falls back to the legal name without a DBA', () => {
    expect(placeSearchQuery({ ...eddys, dba: '  ' })).toBe(
      "Eddy's Jewelers Corp., 3306 W columbus Dr., Tampa, FL 33607",
    )
  })

  it('never searches the address alone', () => {
    expect(placeSearchQuery({ ...eddys, name: null, dba: null })).toBeNull()
    expect(shopProfileGaps({ ...eddys, name: null, dba: '' })).toEqual(['name'])
  })

  it('needs a street and a city or zip', () => {
    expect(shopProfileGaps({ ...eddys, address: '' })).toEqual(['address'])
    expect(shopProfileGaps({ ...eddys, city: null, zip: null })).toEqual(['city_or_zip'])
    expect(placeSearchQuery({ ...eddys, city: null })).toBe(
      "Eddy's Jewelers, 3306 W columbus Dr., FL 33607",
    )
  })
})

describe('parsePlaceMatches', () => {
  it('keeps at most three matches and skips ones without an id', () => {
    const place = (id: string) => ({
      id,
      displayName: { text: `Shop ${id}` },
      formattedAddress: 'Tampa',
      rating: 4.8,
      userRatingCount: 92,
    })
    const got = parsePlaceMatches({ places: [{ displayName: { text: 'x' } }, place('a'), place('b'), place('c'), place('d')] })
    expect(got.map((m) => m.placeId)).toEqual(['a', 'b', 'c'])
    expect(got[0]).toEqual({ placeId: 'a', name: 'Shop a', address: 'Tampa', rating: 4.8, reviewCount: 92 })
  })

  it('reads no results as an empty list', () => {
    expect(parsePlaceMatches({})).toEqual([])
    expect(parsePlaceMatches(null)).toEqual([])
  })
})
