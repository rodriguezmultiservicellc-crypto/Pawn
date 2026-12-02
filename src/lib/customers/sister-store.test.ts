import { describe, expect, it } from 'vitest'
import { idTail, sisterCopyRow, sisterFilePath, SISTER_COPY_FIELDS } from './sister-store'

describe('sisterCopyRow', () => {
  it('copies identity and ID, never history, money, consent, ban or login', () => {
    const row = sisterCopyRow({
      first_name: 'Ana',
      last_name: 'Diaz',
      id_number: 'D123456789',
      phone: '8135550100',
      store_credit_balance: 50,
      loyalty_points_balance: 300,
      notes: 'regular',
      tags: ['vip'],
      is_banned: true,
      text_consent: 'yes',
      marketing_opt_in: true,
      auth_user_id: 'u1',
      tenant_id: 'old',
      legacy_ref: 'xpawn:customer:1',
    } as Record<string, unknown>)
    expect(row).toEqual({ first_name: 'Ana', last_name: 'Diaz', id_number: 'D123456789', phone: '8135550100' })
  })
  it('the list holds none of the left-behind columns', () => {
    for (const bad of ['notes', 'tags', 'store_credit_balance', 'loyalty_points_balance', 'is_banned', 'text_consent', 'marketing_opt_in', 'auth_user_id', 'tenant_id', 'merged_into_id']) {
      expect(SISTER_COPY_FIELDS as readonly string[]).not.toContain(bad)
    }
  })
})

describe('sisterFilePath', () => {
  const from = { tenantId: 't1', customerId: 'c1' }
  const to = { tenantId: 't2', customerId: 'c2' }
  it('moves a file of that customer under the new store and customer', () => {
    expect(sisterFilePath('t1/c1/id_scan/abc.jpg', from, to)).toBe('t2/c2/id_scan/abc.jpg')
  })
  it('refuses anything else', () => {
    expect(sisterFilePath('t1/c9/id_scan/abc.jpg', from, to)).toBeNull()
    expect(sisterFilePath('t1/c1/', from, to)).toBeNull()
    expect(sisterFilePath('t1/c1/../c9/x.jpg', from, to)).toBeNull()
  })
})

describe('idTail', () => {
  it('only the last four', () => {
    expect(idTail('D123 456 789')).toBe('…6789')
    expect(idTail('123')).toBe('123')
    expect(idTail(null)).toBe('')
  })
})
