import { describe, expect, it } from 'vitest'
import { cleanCampaign } from './model'
import { STARTER_TEMPLATES, fromTemplate, starterTemplates } from './templates'

const LONG_STORE = "Eddy's Jewelers & Pawn of Tampa"

describe('starter templates', () => {
  it('every starter passes the campaign rules and fits in 2 parts with a long store name', () => {
    for (const s of STARTER_TEMPLATES) {
      const r = cleanCampaign({ name: s.name.en, bodyEn: s.bodyEn, bodyEs: s.bodyEs }, LONG_STORE)
      expect(r.ok, s.key).toBe(true)
      if (r.ok) {
        expect(r.value.partsEn, `${s.key} en`).toBeLessThanOrEqual(2)
        expect(r.value.partsEs, `${s.key} es`).toBeLessThanOrEqual(2)
      }
    }
  })
  it('keys are unique', () => {
    expect(new Set(STARTER_TEMPLATES.map((s) => s.key)).size).toBe(STARTER_TEMPLATES.length)
  })
  it('names follow the language; words are both', () => {
    const es = starterTemplates('es')
    expect(es[0].name).toBe(STARTER_TEMPLATES[0].name.es)
    expect(es[0].id).toBe(`starter:${STARTER_TEMPLATES[0].key}`)
    expect(fromTemplate(es[0])).toEqual({ name: es[0].name, bodyEn: STARTER_TEMPLATES[0].bodyEn, bodyEs: STARTER_TEMPLATES[0].bodyEs })
  })
  it('a template without Spanish starts the draft with an empty Spanish box', () => {
    expect(fromTemplate({ id: 'x', name: 'A', bodyEn: 'Hi', bodyEs: null, starter: false }).bodyEs).toBe('')
  })
})
