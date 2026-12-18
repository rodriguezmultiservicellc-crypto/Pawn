import { describe, expect, it } from 'vitest'
import { EXCLUDED_TABLES, exportReadme, keepColumn, tableCsv } from './spec'

describe('Sol cost of text campaigns (patches/0314)', () => {
  it('never exports what Twilio charged Sol', () => {
    expect(EXCLUDED_TABLES.has('text_cost_days')).toBe(true)
    for (const c of ['twilio_parts', 'twilio_price', 'twilio_status', 'cost_checked_at']) {
      expect(keepColumn('text_campaign_recipients', c)).toBe(false)
    }
    expect(keepColumn('text_campaign_recipients', 'charged')).toBe(true)
    expect(keepColumn('text_campaign_recipients', 'parts')).toBe(true)
  })
})

describe('keepColumn', () => {
  it('leaves secrets out of every table', () => {
    expect(keepColumn('customers', 'portal_token')).toBe(false)
    expect(keepColumn('staff', 'password_hash')).toBe(false)
    expect(keepColumn('x', 'api_key')).toBe(false)
    expect(keepColumn('customers', 'first_name')).toBe(true)
  })

  it('leaves outside-service logins out of settings only', () => {
    expect(keepColumn('settings', 'twilio_account_sid')).toBe(false)
    expect(keepColumn('settings', 'leadsonline_api_username')).toBe(false)
    expect(keepColumn('settings', 'default_tax_rate')).toBe(true)
    expect(keepColumn('sale_payments', 'stripe_payment_intent_id')).toBe(true)
  })

  it('never exports the secret tables', () => {
    expect(EXCLUDED_TABLES.has('tenant_secrets')).toBe(true)
    expect(EXCLUDED_TABLES.has('staff_pins')).toBe(true)
    expect(EXCLUDED_TABLES.has('customers')).toBe(false)
    expect(EXCLUDED_TABLES.has('storefront_tokens')).toBe(true)
    expect(EXCLUDED_TABLES.has('storefront_idempotency')).toBe(true)
    expect(EXCLUDED_TABLES.has('storefront_rate_windows')).toBe(true)
    expect(EXCLUDED_TABLES.has('storefront_sites')).toBe(false)
    expect(keepColumn('storefront_sites', 'webhook_url')).toBe(false)
  })
})

describe('tableCsv', () => {
  it('writes every column any row has, quotes, JSON and booleans', () => {
    const csv = tableCsv('customers', [
      { id: 1, name: 'Ana, "La"', note: '=1+1', vip: true, extra: null },
      { id: 2, name: 'Bob', tags: { a: 1 }, portal_token: 'xyz' },
    ])
    expect(csv).toBe(
      'id,name,note,vip,extra,tags\r\n' +
        '1,"Ana, ""La""",\'=1+1,true,,\r\n' +
        '2,Bob,,,,"{""a"":1}"\r\n',
    )
    expect(csv).not.toContain('xyz')
  })

  it('an empty table is an empty file', () => {
    expect(tableCsv('x', [])).toBe('')
  })
})

describe('exportReadme', () => {
  it('lists every table with its rows and the files', () => {
    const r = exportReadme({ storeName: 'S', madeAt: '2026-12-04', tables: [{ table: 'loans', rows: 3 }], files: 2 })
    expect(r).toContain('tables/loans.csv — 3')
    expect(r).toContain('Files / Archivos: 2')
  })
})
