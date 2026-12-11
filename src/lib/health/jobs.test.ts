import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CRON_JOBS, jobState } from './jobs'

const root = resolve(__dirname, '../../..')

describe('CRON_JOBS', () => {
  it('lists exactly the jobs vercel.json runs and the cron folders', () => {
    const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')) as { crons: Array<{ path: string }> }
    const scheduled = [...new Set(vercel.crons.map((c) => c.path.replace('/api/cron/', '')))].sort()
    const folders = readdirSync(resolve(root, 'src/app/api/cron')).sort()
    expect(Object.keys(CRON_JOBS).sort()).toEqual(scheduled)
    expect(folders).toEqual(scheduled)
  })

  it('every job is logged under its folder name', () => {
    for (const job of Object.keys(CRON_JOBS)) {
      const src = readFileSync(resolve(root, `src/app/api/cron/${job}/route.ts`), 'utf8')
      expect([job, src.includes(`withCronLog('${job}', handle)`)]).toEqual([job, true])
    }
  })
})

describe('jobState', () => {
  const H = 3_600_000
  const now = Date.UTC(2026, 11, 10, 12) // a Thursday
  const since = now - 100 * H

  it('ok, late, failing', () => {
    expect(jobState('refresh-ofac', now - 2 * H, true, now, since)).toBe('ok')
    expect(jobState('refresh-ofac', now - 30 * H, true, now, since)).toBe('late')
    expect(jobState('refresh-ofac', now - 2 * H, false, now, since)).toBe('failing')
  })

  it('not seen yet while logging is newer than the gap', () => {
    expect(jobState('refresh-ofac', null, null, now, now - 3 * H)).toBe('not_seen')
    expect(jobState('refresh-ofac', null, null, now, now - 30 * H)).toBe('late')
  })

  it('a weekday job is not late over a weekend', () => {
    const fridayLast = Date.UTC(2026, 11, 11, 21, 30) // its last run of the week
    // Monday's first run is 13:00: Fri 21:30→24 + Mon 0→13 = 15.5 weekday hours.
    expect(jobState('ebay-sync', fridayLast, true, Date.UTC(2026, 11, 14, 13, 5), since)).toBe('ok')
    expect(jobState('ebay-sync', fridayLast, true, Date.UTC(2026, 11, 13, 20), since)).toBe('ok')
    // Still nothing by Monday 16:00 = 18.5 weekday hours.
    expect(jobState('ebay-sync', fridayLast, true, Date.UTC(2026, 11, 14, 16), since)).toBe('late')
  })

  it('a job that sleeps overnight is not late at the morning checkup', () => {
    // ebay-sync runs 13:00–21:30 UTC; the daily checkup is at 9:30 UTC.
    const lastNight = Date.UTC(2026, 11, 10, 21, 30)
    expect(jobState('ebay-sync', lastNight, true, Date.UTC(2026, 11, 11, 9, 30), since)).toBe('ok')
  })
})
