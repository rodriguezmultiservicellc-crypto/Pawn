import { describe, expect, it } from 'vitest'
import { FIELDS } from './config'
import { normalize, parseFileDate, parseRecord, parseSunbizFile } from './parser'
import {
  buildActiveKeywords,
  cleanSunbizConfig,
  DEFAULT_ENABLED_LABELS,
  isOlderFiling,
  matchName,
  sunbizSearchUrl,
} from './keywords'

/** A 1440-character record with the given fields at their columns. */
function record(values: Partial<Record<keyof typeof FIELDS, string>>): string {
  const line = Array.from({ length: 1440 }, () => ' ')
  for (const [k, v] of Object.entries(values)) {
    const { start, len } = FIELDS[k as keyof typeof FIELDS]
    v.slice(0, len).split('').forEach((ch, i) => (line[start - 1 + i] = ch))
  }
  return line.join('')
}

describe('parser', () => {
  it('reads a fixed-width record', () => {
    const rec = parseRecord(
      record({
        number: 'L26000512345',
        name: 'JOYERÍA EL SOL PAWN LLC',
        status: 'A',
        filingType: 'FLAL',
        princAddr1: '123 MAIN ST',
        princAddr2: 'STE 4',
        princCity: 'TAMPA',
        princZip: '33607',
        mailAddr1: 'PO BOX 9',
        mailCity: 'TAMPA',
        fileDate: '11282026',
      }),
    )
    expect(rec).toEqual({
      docNumber: 'L26000512345',
      name: 'JOYERÍA EL SOL PAWN LLC',
      statusCode: 'A',
      filingType: 'FLAL',
      principalAddress: '123 MAIN ST STE 4',
      principalCity: 'TAMPA',
      principalState: '',
      principalZip: '33607',
      mailingAddress: 'PO BOX 9',
      mailingCity: 'TAMPA',
      fileDate: '2026-11-28',
    })
  })

  it('skips blank and short lines', () => {
    const body = `${record({ number: 'P1', name: 'A PAWN INC' })}\r\n\r\nshort\n${record({ number: 'P2', name: 'B' })}`
    expect(parseSunbizFile(body).map((r) => r.docNumber)).toEqual(['P1', 'P2'])
  })

  it('reads MMDDYYYY dates and refuses bad ones', () => {
    expect(parseFileDate('01022026')).toBe('2026-01-02')
    expect(parseFileDate('13012026')).toBeNull()
    expect(parseFileDate('')).toBeNull()
  })

  it('normalizes accents, case and spaces', () => {
    expect(normalize('  Joyería   EMPEÑO ')).toBe('joyeria empeno')
  })
})

describe('keywords', () => {
  const core = buildActiveKeywords({ enabledLabels: DEFAULT_ENABLED_LABELS, customTerms: [], syncStartDate: '2026-11-01' })
  const hit = (name: string) => matchName(normalize(name), core)

  it('core catches pawn shops and jewelers in English and Spanish', () => {
    expect(hit('SUNSHINE PAWNBROKERS LLC')).toEqual(['pawn'])
    expect(hit("EDDY'S JEWELERS CORP")).toEqual(['jewelry'])
    expect(hit('JOYERÍA LA HABANA')).toEqual(['joyeria'])
    expect(hit('CASA DE EMPEÑO MIAMI')).toEqual(['empeno'])
    expect(hit('ACME PLUMBING LLC')).toEqual([])
  })

  it('broader words stick to whole words', () => {
    const all = buildActiveKeywords({ enabledLabels: ['gold', 'oro', 'coins'], customTerms: [], syncStartDate: '2026-11-01' })
    expect(matchName(normalize('CASH FOR GOLD LLC'), all)).toEqual(['gold'])
    expect(matchName(normalize('GOLDEN STATE TRUCKING'), all)).toEqual([])
    expect(matchName(normalize('ORO Y PLATA'), all)).toEqual(['oro'])
    expect(matchName(normalize('TORO SERVICES'), all)).toEqual([])
    expect(matchName(normalize('RARE COIN EXCHANGE'), all)).toEqual(['coins'])
  })

  it('watches skips house-sitting "home watch" companies', () => {
    const w = buildActiveKeywords({ enabledLabels: ['watches'], customTerms: [], syncStartDate: '2026-11-01' })
    expect(matchName(normalize('MIAMI WATCH LUXURY LLC'), w)).toEqual(['watches'])
    expect(matchName(normalize('JOYAS AND WATCHES EU, INC.'), w)).toEqual(['watches'])
    expect(matchName(normalize('FIDDLERS HOME WATCH LLC'), w)).toEqual([])
    expect(matchName(normalize('PARKING WATCH LLC'), w)).toEqual([])
  })

  it('custom terms are plain text, not regex', () => {
    const kw = buildActiveKeywords({ enabledLabels: [], customTerms: ['Cash 4 (Gold)'], syncStartDate: '2026-11-01' })
    expect(matchName(normalize('CASH 4 (GOLD) LLC'), kw)).toEqual(['cash 4 (gold)'])
    expect(matchName(normalize('CASH 4 GOLD LLC'), kw)).toEqual([])
  })

  it('cleans saved settings', () => {
    expect(
      cleanSunbizConfig({
        enabledLabels: ['pawn', 'nope'],
        customTerms: ['ab', 'Pawn', 'Coin  Shop', 'coin shop'],
        syncStartDate: '2026-10-01',
      }),
    ).toEqual({ enabledLabels: ['pawn'], customTerms: ['coin shop'], syncStartDate: '2026-10-01' })
    expect(cleanSunbizConfig({ enabledLabels: [], customTerms: [], syncStartDate: '2026-10-01' })).toBeNull()
    expect(cleanSunbizConfig({ enabledLabels: ['pawn'], customTerms: [], syncStartDate: '2021-12-31' })).toBeNull()
  })

  it('flags a reinstatement as an older filing', () => {
    expect(isOlderFiling('2019-05-01', '20261130c.txt')).toBe(true)
    expect(isOlderFiling('2026-11-25', '20261130c.txt')).toBe(false)
    expect(isOlderFiling(null, '20261130c.txt')).toBe(false)
  })

  it('opens Sunbiz by name', () => {
    expect(sunbizSearchUrl('A & B PAWN')).toBe(
      'https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults?inquiryType=EntityName&searchTerm=A%20%26%20B%20PAWN',
    )
  })
})
