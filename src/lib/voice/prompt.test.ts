import { describe, expect, it } from 'vitest'
import { beginMessage, defaultVoicePrompt, hoursLines, spokenTime, usE164, type VoiceStoreFacts } from './prompt'

const day = (open: string, close: string) => ({ open, close, closed: false })
const EDDYS: VoiceStoreFacts = {
  name: "Eddy's Jewelers",
  address: '3306 W columbus Dr.',
  city: 'Tampa',
  state: 'FL',
  zip: '33607',
  phone: '813-876-3119',
  email: 'eddysjewelers@gmail.com',
  hours: { mon: day('09:00', '18:00'), tue: day('09:00', '18:00'), wed: day('09:00', '18:00'), thu: day('09:00', '18:00'), fri: day('09:00', '18:00'), sat: day('09:00', '18:00'), sun: { open: null, close: null, closed: true } },
  hasPawn: true,
  hasRepair: true,
  hasRetail: true,
}

describe('spoken times and hours', () => {
  it('reads times the way people say them', () => {
    expect(spokenTime('09:00')).toBe('9 a.m.')
    expect(spokenTime('18:00')).toBe('6 p.m.')
    expect(spokenTime('12:30')).toBe('12:30 p.m.')
    expect(spokenTime('00:00')).toBe('12 a.m.')
    expect(spokenTime('25:00')).toBeNull()
  })
  it('one line per day, closed days included; missing hours = null', () => {
    expect(hoursLines(EDDYS.hours)).toEqual([
      'Monday: 9 a.m. to 6 p.m.',
      'Tuesday: 9 a.m. to 6 p.m.',
      'Wednesday: 9 a.m. to 6 p.m.',
      'Thursday: 9 a.m. to 6 p.m.',
      'Friday: 9 a.m. to 6 p.m.',
      'Saturday: 9 a.m. to 6 p.m.',
      'Sunday: closed',
    ])
    expect(hoursLines(null)).toBeNull()
    expect(hoursLines({ mon: day('09:00', '18:00') })).toBeNull()
  })
})

describe('usE164', () => {
  it('US numbers only', () => {
    expect(usE164('813-876-3119')).toBe('+18138763119')
    expect(usE164('+1 (813) 876-3119')).toBe('+18138763119')
    expect(usE164('876-3119')).toBeNull()
    expect(usE164(null)).toBeNull()
  })
})

describe('defaultVoicePrompt', () => {
  const p = defaultVoicePrompt(EDDYS)
  it('is the store’s own: name, address, phone, email, hours — nothing of RMS', () => {
    expect(p).toContain("phone receptionist for Eddy's Jewelers")
    expect(p).toContain('3306 W columbus Dr., Tampa, Florida 33607')
    expect(p).toContain('813-876-3119')
    expect(p).toContain('eddysjewelers@gmail.com')
    expect(p).toContain('Sunday: closed')
    expect(p).not.toMatch(/Cuba|remesa|Rodriguez Multi|Luna Azul/i)
  })
  it('never lets the agent quote money, and uses the two tools', () => {
    expect(p).toContain('Do NOT quote any prices')
    expect(p).toContain('end_call')
    expect(p).toContain('transfer_to_store')
    expect(p).toContain(beginMessage("Eddy's Jewelers"))
  })
  it('no phone = no transfer tool promised; no hours = says a team member confirms them', () => {
    const q = defaultVoicePrompt({ ...EDDYS, phone: null, hours: null })
    expect(q).not.toContain('transfer_to_store')
    expect(q).toContain('you do not have the store hours')
  })
  it('pawn tickets are never discussed; layaway and caller lookups follow the modules', () => {
    expect(p).toContain('Pawn tickets are private')
    expect(p).toContain('my_open_items')
    expect(defaultVoicePrompt({ ...EDDYS, hasPawn: false })).not.toContain('Pawn tickets are private')
    expect(p.includes('layaway_status')).toBe(EDDYS.hasRetail)
    expect(defaultVoicePrompt({ ...EDDYS, hasRetail: false })).not.toContain('layaway_status')
  })
  it('a repair store uses the repair_status tool; a store without repairs never mentions it', () => {
    expect(p).toContain('repair_status')
    expect(defaultVoicePrompt({ ...EDDYS, hasRepair: false })).not.toContain('repair_status')
  })
  it('a repair-only store does not talk about pawns', () => {
    expect(defaultVoicePrompt({ ...EDDYS, hasPawn: false, hasRetail: false })).not.toMatch(/pawn loans|to pawn an item/)
  })
})
