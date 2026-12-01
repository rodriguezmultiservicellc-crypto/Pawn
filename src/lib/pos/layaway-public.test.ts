import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/inventory/photos-server', () => ({ signItemPhotos: async () => new Map() }))

const { layawayTrackingUrl, publicLayawayPayments } = await import('./layaway-public')

describe('layaway customer page', () => {
  it('builds /l/<token> only for a real token', () => {
    expect(layawayTrackingUrl('0123456789abcdef0123456789abcdef', 'https://x.app/')).toBe('https://x.app/l/0123456789abcdef0123456789abcdef')
    expect(layawayTrackingUrl('nope', 'https://x.app')).toBeNull()
    expect(layawayTrackingUrl(null, 'https://x.app')).toBeNull()
  })

  it('leaves out a voided payment and its reversal, keeps a refund, newest first', () => {
    const rows = [
      { id: 'down', amount: 50, occurred_at: '2026-11-04T16:55:34Z', reverses_payment_id: null },
      { id: 'test', amount: 1, occurred_at: '2026-12-01T21:19:36Z', reverses_payment_id: null },
      { id: 'void', amount: -1, occurred_at: '2026-12-01T21:26:11Z', reverses_payment_id: 'test' },
      { id: 'pay2', amount: 25, occurred_at: '2026-11-20T15:00:00Z', reverses_payment_id: null },
      { id: 'refund', amount: -40, occurred_at: '2026-12-02T15:00:00Z', reverses_payment_id: null },
    ]
    expect(publicLayawayPayments(rows, 'America/New_York')).toEqual([
      { date: '2026-12-02', kind: 'refund', amount: 40 },
      { date: '2026-11-20', kind: 'payment', amount: 25 },
      { date: '2026-11-04', kind: 'payment', amount: 50 },
    ])
  })
})
