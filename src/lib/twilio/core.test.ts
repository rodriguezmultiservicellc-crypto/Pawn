import { describe, expect, test } from 'vitest'
import { withBilingualComplianceFooter, withComplianceFooter } from './compliance'

const FOOTER = '\n\nReply STOP to unsubscribe. Msg&Data Rates may apply.'

describe('withComplianceFooter', () => {
  test('appends the TCPA opt-out footer to a plain body', () => {
    expect(withComplianceFooter('Your loan is due tomorrow.')).toBe(
      'Your loan is due tomorrow.' + FOOTER,
    )
  })

  test('is idempotent — does not double-stack when body already has a STOP instruction', () => {
    const once = withComplianceFooter('Hello')
    expect(withComplianceFooter(once)).toBe(once)
  })

  test('skips bodies that already mention "Reply STOP" (any case)', () => {
    const body = 'Promo! reply stop to opt out.'
    expect(withComplianceFooter(body)).toBe(body)
  })

  test('returns empty body untouched (no footer on nothing)', () => {
    expect(withComplianceFooter('')).toBe('')
  })

  test('appends the Spanish footer for Spanish-speaking customers', () => {
    expect(withComplianceFooter('Su boleto vence mañana.', 'es')).toBe(
      'Su boleto vence mañana.\n\nResponda STOP para cancelar. Pueden aplicar tarifas de mensajes y datos.',
    )
  })

  test('recognizes a Spanish STOP instruction already in the body', () => {
    const body = 'Feliz cumpleaños. Responda STOP para no recibir más.'
    expect(withComplianceFooter(body, 'es')).toBe(body)
    expect(withComplianceFooter('Aviso. Responde STOP.', 'es')).toBe('Aviso. Responde STOP.')
  })
})

describe('withBilingualComplianceFooter', () => {
  test('adds the English then the Spanish footer, once', () => {
    const out = withBilingualComplianceFooter('Pay: x\n\nPaga: x')
    expect(out).toBe(
      'Pay: x\n\nPaga: x\n\nReply STOP to unsubscribe. Msg&Data Rates may apply.\nResponda STOP para cancelar. Pueden aplicar tarifas de mensajes y datos.',
    )
    expect(withBilingualComplianceFooter(out)).toBe(out)
    expect(withComplianceFooter(out)).toBe(out)
  })
})
