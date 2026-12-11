import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SETTINGS_CARDS, cleanHiddenCards } from './hub-cards'

describe('Settings page cards', () => {
  it('lists exactly the cards the Settings page shows', () => {
    const src = readFileSync(resolve(__dirname, '../../app/(staff)/settings/content.tsx'), 'utf8')
    // Business info is a link for owners and a read-only box for others: one key.
    const onPage = [...new Set([...src.matchAll(/card="([^"]+)"/g)].map((m) => m[1]))]
    expect(onPage).toEqual(SETTINGS_CARDS.map((c) => c.key))
  })

  it('keeps only known keys, once, in page order', () => {
    expect(cleanHiddenCards(['/settings/tags', 'nope', '/settings/communications', '/settings/tags'])).toEqual([
      '/settings/communications',
      '/settings/tags',
    ])
    expect(cleanHiddenCards('x')).toEqual([])
  })
})
