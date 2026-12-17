import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { draftCrmLetter } from './crm-letter'

// One real draft, only when asked for: CRM_LETTER_LIVE=1 npx vitest run src/lib/ai/crm-letter.live.test.ts
const live = process.env.CRM_LETTER_LIVE === '1'

function keyFromEnvFile(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY
  if (!existsSync('.env.local')) return undefined
  const m = /^ANTHROPIC_API_KEY=(.*)$/m.exec(readFileSync('.env.local', 'utf8'))
  return m?.[1].trim().replace(/^["']|["']$/g, '')
}

describe.skipIf(!live)('draftCrmLetter (the real model)', () => {
  it('writes a first letter from the facts it is given', async () => {
    const key = keyFromEnvFile()
    expect(key, 'ANTHROPIC_API_KEY').toBeTruthy()
    const r = await draftCrmLetter(key!, {
      kind: 'first_contact',
      language: process.env.CRM_LETTER_LANG === 'es' ? 'es' : 'en',
      notes: '',
      lead: { company: 'LA MINA DE ORO JOYERIA, LLC', contact: null, city: 'MIAMI', state: 'FL', filedOn: 'November 30, 2026' },
      facts: {
        sol: { company: 'Sol Jewelry Suite', phone: '(813) 296-2693', email: 'support@soljewelrysuite.com', website: 'soljewelrysuite.com' },
        senderName: 'Eddy Rodriguez',
        plans: [
          { name: 'Starter', monthly: '$39', promoMonthly: '$19', users: 1, description: 'Sales and POS with in-store layaway.' },
          { name: 'Jewelry', monthly: '$129', promoMonthly: '$79', users: 6, description: 'Sales + Repair.' },
        ],
        addons: [{ what: 'Store website (each website)', monthly: '$20' }],
        promo: { name: 'Promotional 2027', perState: 20, months: 6, openUntil: 'December 31, 2027' },
      },
    })
    console.log(JSON.stringify(r, null, 2))
    expect(r.ok).toBe(true)
  }, 60_000)
})
