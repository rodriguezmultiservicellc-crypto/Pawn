import { describe, expect, it } from 'vitest'
import { siteConnectionState, type SiteConnectionInput } from './connection'

const base: SiteConnectionInput = {
  hasLiveToken: true,
  hasWebhook: true,
  suspended: false,
  lastDeliveredAt: null,
  failingSince: null,
}

describe("siteConnectionState — the website card's one status line", () => {
  it('no live token = Not connected, whatever was delivered', () => {
    expect(siteConnectionState({ ...base, hasLiveToken: false, lastDeliveredAt: '2026-12-16T10:00:00Z' })).toEqual({
      state: 'not_connected',
    })
  })

  it('no updates address, or turned off = Not connected', () => {
    expect(siteConnectionState({ ...base, hasWebhook: false })).toEqual({ state: 'not_connected' })
    expect(siteConnectionState({ ...base, suspended: true, lastDeliveredAt: '2026-12-16T10:00:00Z' })).toEqual({
      state: 'not_connected',
    })
  })

  it('token + address, nothing sent yet = Connected without a time', () => {
    expect(siteConnectionState(base)).toEqual({ state: 'connected', lastSentAt: null })
  })

  it('a delivered update = Connected with its time', () => {
    expect(siteConnectionState({ ...base, lastDeliveredAt: '2026-12-16T10:00:00Z' })).toEqual({
      state: 'connected',
      lastSentAt: '2026-12-16T10:00:00Z',
    })
  })

  it('an update not delivered, first tried after the last delivery = failing since that try', () => {
    expect(
      siteConnectionState({ ...base, lastDeliveredAt: '2026-12-16T10:00:00Z', failingSince: '2026-12-16T11:00:00Z' }),
    ).toEqual({ state: 'failing', since: '2026-12-16T11:00:00Z' })
  })

  it('failing with nothing ever delivered', () => {
    expect(siteConnectionState({ ...base, failingSince: '2026-12-16T11:00:00Z' })).toEqual({
      state: 'failing',
      since: '2026-12-16T11:00:00Z',
    })
  })

  it('a failure older than the last delivery does not count: the website answered since', () => {
    expect(
      siteConnectionState({ ...base, lastDeliveredAt: '2026-12-16T12:00:00Z', failingSince: '2026-12-16T11:00:00Z' }),
    ).toEqual({ state: 'connected', lastSentAt: '2026-12-16T12:00:00Z' })
  })

  it('an unreadable time is ignored, never a crash', () => {
    expect(siteConnectionState({ ...base, failingSince: 'garbage' })).toEqual({ state: 'connected', lastSentAt: null })
    expect(siteConnectionState({ ...base, lastDeliveredAt: 'garbage' })).toEqual({ state: 'connected', lastSentAt: null })
  })
})
