import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NIGHTLY_SEND_UTC, NO_TRANSACTIONS_UTC, shopClockTime } from './schedule'

const crons = (
  JSON.parse(readFileSync(resolve(__dirname, '../../../vercel.json'), 'utf8')) as {
    crons: Array<{ path: string; schedule: string }>
  }
).crons

const scheduleOf = (path: string) => crons.find((c) => c.path === path)?.schedule

describe('LeadsOnline night jobs', () => {
  it('the page states the times vercel.json runs them', () => {
    expect(scheduleOf('/api/cron/leadsonline-send-tickets')).toBe(
      `${NIGHTLY_SEND_UTC.minute} ${NIGHTLY_SEND_UTC.hour} * * *`,
    )
    expect(scheduleOf('/api/cron/leadsonline-no-transactions')).toBe(
      `${NO_TRANSACTIONS_UTC.minute} ${NO_TRANSACTIONS_UTC.hour} * * *`,
    )
  })

  it('tickets go before the No Transactions Day job', () => {
    const mins = (t: { hour: number; minute: number }) => t.hour * 60 + t.minute
    expect(mins(NIGHTLY_SEND_UTC)).toBeLessThan(mins(NO_TRANSACTIONS_UTC))
  })

  it('shows the time on the shop clock, daylight saving included', () => {
    expect(shopClockTime(NIGHTLY_SEND_UTC, 'America/New_York', '2026-12-01', 'en-US')).toBe('5:15 AM')
    expect(shopClockTime(NIGHTLY_SEND_UTC, 'America/New_York', '2026-07-01', 'en-US')).toBe('6:15 AM')
  })
})
