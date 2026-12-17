import { describe, expect, it } from 'vitest'
import {
  NOTICE_LANGS,
  WHATSAPP_NOTICES,
  WHATSAPP_TEMPLATES,
  noticeParams,
  renderNotice,
  templateCreateBody,
  templateLanguage,
  templateParam,
  templateStatusOf,
} from './templates'

const PARAM = /\{\{(\w+)\}\}/g

describe('WhatsApp templates follow Meta’s rules', () => {
  for (const spec of WHATSAPP_TEMPLATES) {
    for (const lang of NOTICE_LANGS) {
      const body = spec.body[lang]
      it(`${spec.name} (${lang})`, () => {
        // Name: lowercase + underscores.
        expect(spec.name).toMatch(/^sol_[a-z0-9_]{1,90}$/)
        // Never starts or ends with a parameter.
        expect(body.trimStart().startsWith('{{')).toBe(false)
        expect(body.trimEnd().endsWith('}}')).toBe(false)
        // Exactly the declared parameters, each with an example.
        const used = [...new Set([...body.matchAll(PARAM)].map((m) => m[1]))]
        expect(used.sort()).toEqual([...spec.params].sort())
        for (const p of spec.params) {
          expect(p).toMatch(/^[a-z_]+$/)
          expect(spec.example[p]).toBeTruthy()
        }
        // Meta's body limit.
        expect(body.length).toBeLessThanOrEqual(1024)
      })
    }
  }

  it('names are unique and every mapped kind points at a listed template', () => {
    const names = WHATSAPP_TEMPLATES.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
    for (const spec of Object.values(WHATSAPP_NOTICES)) expect(WHATSAPP_TEMPLATES).toContain(spec)
  })

  it('the create request is a UTILITY template with named examples', () => {
    const spec = WHATSAPP_TEMPLATES[0]
    const body = templateCreateBody(spec, 'es')
    expect(body).toMatchObject({ name: spec.name, category: 'UTILITY', language: 'es', parameter_format: 'NAMED' })
    expect(body.components[0].example.body_text_named_params.map((p) => p.param_name)).toEqual([...spec.params])
    expect(templateLanguage('en')).toBe('en_US')
  })
})

describe('parameter values', () => {
  it('are one line, never empty', () => {
    expect(templateParam('a\nb\tc')).toBe('a b c')
    expect(templateParam('a      b')).toBe('a   b')
    expect(templateParam('')).toBe('-')
    expect(templateParam(null)).toBe('-')
    expect(templateParam('x'.repeat(2000))).toHaveLength(900)
  })

  it('come from dispatch’s vars and render the words the customer reads', () => {
    const spec = WHATSAPP_NOTICES.repair_ready!
    const params = noticeParams(spec, { customer_first_name: 'Ana', shop_name: 'Gold Co', ticket_number: 'RT-1', amount: '$5.00', extra: 'x' })
    expect(params).toEqual({ customer_first_name: 'Ana', shop_name: 'Gold Co', ticket_number: 'RT-1', amount: '$5.00' })
    expect(renderNotice(spec, 'en', params)).toContain('Your repair ticket RT-1 is ready for pickup. Balance due: $5.00.')
  })

  it('a template with no status yet reads NOT_SUBMITTED', () => {
    const spec = WHATSAPP_TEMPLATES[0]
    expect(templateStatusOf({}, spec, 'en')).toBe('NOT_SUBMITTED')
    expect(templateStatusOf({ [`${spec.name}:en_US`]: { status: 'APPROVED' } }, spec, 'en')).toBe('APPROVED')
  })
})
