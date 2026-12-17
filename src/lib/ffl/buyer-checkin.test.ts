import { describe, expect, it } from 'vitest'
import {
  buyerMayFill,
  checkinState,
  cleanAnswers,
  hashCheckinToken,
  isCheckinToken,
  newCheckinToken,
  pastKeepWindow,
  storedAnswers,
} from './buyer-checkin'

const good = {
  last_name: ' Perez ',
  first_name: 'Maria',
  middle_name: '',
  street: '6620 W Flagler St',
  city: 'Miami',
  state: 'fl',
  zip: '33144',
  county: 'Miami-Dade',
  in_city_limits: 'yes',
  birth_city: 'Tampa',
  birth_state: 'FL',
  birth_country: '',
  height_ft: '5',
  height_in: '4',
  weight_lbs: 140,
  sex: 'female',
  birth_date: '1990-02-28',
  ethnicity: 'hispanic',
  races: ['white'],
  citizenship: 'usa',
}
const TODAY = '2026-12-17'

describe('cleanAnswers', () => {
  it('accepts a complete answer and tidies it', () => {
    const r = cleanAnswers(good, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answers.last_name).toBe('Perez')
      expect(r.answers.state).toBe('FL')
      expect(r.answers.height_ft).toBe(5)
      expect(r.answers.races).toEqual(['white'])
    }
  })
  it('names every field that is wrong', () => {
    const r = cleanAnswers({ ...good, last_name: ' ', zip: '3314', height_in: 12, sex: 'x', races: [], birth_date: '2026-13-40' }, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.fields.sort()).toEqual(['birth_date', 'height_in', 'last_name', 'races', 'sex', 'zip'])
  })
  it('born abroad needs the country, not a U.S. city and state', () => {
    const r = cleanAnswers({ ...good, birth_city: '', birth_state: '', birth_country: 'Cuba' }, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.answers.birth_country).toBe('Cuba')
    const bad = cleanAnswers({ ...good, birth_city: '', birth_state: '', birth_country: '' }, TODAY)
    expect(bad.ok).toBe(false)
  })
  it('a birth date must be a real day in the past', () => {
    expect(cleanAnswers({ ...good, birth_date: TODAY }, TODAY).ok).toBe(false)
    expect(cleanAnswers({ ...good, birth_date: '1990-02-30' }, TODAY).ok).toBe(false)
    expect(cleanAnswers({ ...good, birth_date: '1899-01-01' }, TODAY).ok).toBe(false)
  })
  it('never keeps a field it does not ask for', () => {
    const r = cleanAnswers({ ...good, ssn: '123-45-6789', felony: 'no', signature: 'x' }, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(Object.keys(r.answers)).not.toContain('ssn')
      expect(Object.keys(r.answers)).not.toContain('felony')
      expect(Object.keys(r.answers)).not.toContain('signature')
    }
  })
  it('stored answers read back; junk is null', () => {
    const r = cleanAnswers(good, TODAY)
    expect(r.ok && storedAnswers(r.answers)?.first_name).toBe('Maria')
    expect(storedAnswers({ first_name: 'x' })).toBeNull()
    expect(storedAnswers(null)).toBeNull()
  })
})

describe('the link', () => {
  it('a code is 43 url-safe characters and only its hash is kept', () => {
    const { token, hash } = newCheckinToken()
    expect(isCheckinToken(token)).toBe(true)
    expect(hash).toBe(hashCheckinToken(token))
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(isCheckinToken('short')).toBe(false)
    expect(isCheckinToken(`${token}/..`)).toBe(false)
  })
  const row = (status: string) => ({ status, expires_at: '2026-12-24T00:00:00Z' })
  it('states', () => {
    expect(checkinState(row('waiting'), '2026-12-20T00:00:00Z')).toBe('waiting')
    expect(checkinState(row('waiting'), '2026-12-25T00:00:00Z')).toBe('expired')
    expect(checkinState(row('submitted'), '2026-12-25T00:00:00Z')).toBe('submitted')
    expect(checkinState(row('closed'), '2026-12-20T00:00:00Z')).toBe('closed')
    expect(checkinState(row('cancelled'), '2026-12-20T00:00:00Z')).toBe('cancelled')
  })
  it('the buyer may fill or correct only while the link is open', () => {
    expect(buyerMayFill(row('waiting'), '2026-12-20T00:00:00Z')).toBe(true)
    expect(buyerMayFill(row('submitted'), '2026-12-20T00:00:00Z')).toBe(true)
    expect(buyerMayFill(row('submitted'), '2026-12-25T00:00:00Z')).toBe(false)
    expect(buyerMayFill(row('closed'), '2026-12-20T00:00:00Z')).toBe(false)
    expect(buyerMayFill(row('cancelled'), '2026-12-20T00:00:00Z')).toBe(false)
  })
  it('answers are cleared after 30 days', () => {
    expect(pastKeepWindow('2026-11-01T00:00:00Z', '2026-12-17T00:00:00Z')).toBe(true)
    expect(pastKeepWindow('2026-12-01T00:00:00Z', '2026-12-17T00:00:00Z')).toBe(false)
  })
})
