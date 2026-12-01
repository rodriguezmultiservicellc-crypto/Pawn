import { describe, expect, it } from 'vitest'
import { placeDetailsFromNew } from './place-details'

const review = (over: Record<string, unknown> = {}) => ({
  rating: 5,
  text: { text: 'Great service', languageCode: 'en' },
  originalText: { text: 'Great service', languageCode: 'en' },
  relativePublishTimeDescription: '2 weeks ago',
  publishTime: '2026-11-10T15:04:05.123456Z',
  authorAttribution: {
    displayName: 'Ana P.',
    uri: 'https://www.google.com/maps/contrib/1',
    photoUri: 'https://lh3.googleusercontent.com/a/1',
  },
  ...over,
})

describe('placeDetailsFromNew', () => {
  it('maps a Places API (New) place onto the stored legacy shape', () => {
    expect(
      placeDetailsFromNew({
        displayName: { text: "Eddy's Jewelers", languageCode: 'en' },
        rating: 4.8,
        userRatingCount: 92,
        googleMapsUri: 'https://maps.google.com/?cid=1',
        businessStatus: 'OPERATIONAL',
        reviews: [review()],
      }),
    ).toEqual({
      name: "Eddy's Jewelers",
      rating: 4.8,
      user_ratings_total: 92,
      url: 'https://maps.google.com/?cid=1',
      business_status: 'OPERATIONAL',
      reviews: [
        {
          author_name: 'Ana P.',
          author_url: 'https://www.google.com/maps/contrib/1',
          profile_photo_url: 'https://lh3.googleusercontent.com/a/1',
          rating: 5,
          relative_time_description: '2 weeks ago',
          text: 'Great service',
          // unix seconds, like the legacy `time` — the hide list keys on it
          time: Math.floor(Date.parse('2026-11-10T15:04:05Z') / 1000),
        },
      ],
    })
  })

  it('drops reviews without a rating or publish time, keeps at most 5', () => {
    const got = placeDetailsFromNew({
      reviews: [
        review({ rating: undefined }),
        review({ publishTime: 'not a date' }),
        ...Array.from({ length: 6 }, (_, i) =>
          review({ publishTime: `2026-11-0${i + 1}T00:00:00Z` }),
        ),
      ],
    })
    expect(got?.reviews).toHaveLength(5)
  })

  it('falls back to the original text and a placeholder author', () => {
    const got = placeDetailsFromNew({
      reviews: [review({ text: undefined, authorAttribution: undefined })],
    })
    expect(got?.reviews?.[0]).toMatchObject({ text: 'Great service', author_name: '—', author_url: null })
  })

  it('a review with stars only has no text', () => {
    const got = placeDetailsFromNew({ reviews: [review({ text: undefined, originalText: undefined })] })
    expect(got?.reviews?.[0].text).toBeNull()
  })

  it('leaves out what Google did not send and refuses a non-object', () => {
    expect(placeDetailsFromNew({ businessStatus: 'SOMETHING_NEW' })).toEqual({})
    expect(placeDetailsFromNew(null)).toBeNull()
  })
})
