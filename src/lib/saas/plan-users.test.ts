import { describe, expect, it } from 'vitest'
import { extraUsersFor, isPlanUser, planUserIds, planUsersAfter, planUsersByStore, seatDecision, type MembershipRow } from './plan-users'

const row = (over: Partial<MembershipRow> = {}): MembershipRow => ({
  tenant_id: 'shop',
  user_id: 'u1',
  role: 'pawn_clerk',
  is_active: true,
  quick_intake_only: false,
  ...over,
})
const none = new Set<string>()

describe('isPlanUser (rule 76)', () => {
  it('counts an active staff member of any staff role', () => {
    for (const role of ['owner', 'chain_admin', 'manager', 'pawn_clerk', 'repair_tech', 'appraiser']) {
      expect(isPlanUser(row({ role }), none)).toBe(true)
    }
  })
  it('never counts the phone, a portal customer, an inactive member or Sol’s superadmin', () => {
    expect(isPlanUser(row({ quick_intake_only: true }), none)).toBe(false)
    expect(isPlanUser(row({ role: 'client' }), none)).toBe(false)
    expect(isPlanUser(row({ is_active: false }), none)).toBe(false)
    expect(isPlanUser(row({ user_id: 'sa' }), new Set(['sa']))).toBe(false)
  })
  it('a null quick_intake_only counts like false', () => {
    expect(isPlanUser(row({ quick_intake_only: null }), none)).toBe(true)
  })
})

describe('planUserIds', () => {
  it('counts one person once across the stores of a chain', () => {
    const rows = [
      row({ user_id: 'a' }),
      row({ user_id: 'a', role: 'manager' }),
      row({ user_id: 'b' }),
      row({ user_id: 'c', role: 'client' }),
      row({ user_id: 'd', is_active: false }),
    ]
    expect([...planUserIds(rows, none)].sort()).toEqual(['a', 'b'])
  })
  it('a person active at one store and inactive at another still counts', () => {
    expect(planUserIds([row({ user_id: 'a', is_active: false }), row({ user_id: 'a' })], none).size).toBe(1)
  })
})

describe('extraUsersFor', () => {
  it('only users above the plan', () => {
    expect(extraUsersFor(6, 6)).toBe(0)
    expect(extraUsersFor(8, 6)).toBe(2)
    expect(extraUsersFor(1, 6)).toBe(0)
  })
  it('no limit = none extra', () => {
    expect(extraUsersFor(40, null)).toBe(0)
  })
})

describe('seatDecision', () => {
  const base = { users: 6, next: 7, included: 6, comp: false, extraUserCents: 1000 }
  it('within the plan: written, not billed', () => {
    expect(seatDecision({ ...base, users: 5, next: 6 })).toEqual({ ok: true, billed: false })
  })
  it('above the plan with a price: billed', () => {
    expect(seatDecision(base)).toEqual({ ok: true, billed: true })
  })
  it('above the plan with no price (null or 0): refused with the plan’s number', () => {
    expect(seatDecision({ ...base, extraUserCents: null })).toEqual({ ok: false, error: 'plan_user_limit', included: 6 })
    expect(seatDecision({ ...base, extraUserCents: 0 })).toEqual({ ok: false, error: 'plan_user_limit', included: 6 })
  })
  it('complimentary or no limit: never refused, never billed', () => {
    expect(seatDecision({ ...base, comp: true, extraUserCents: null, next: 50 })).toEqual({ ok: true, billed: false })
    expect(seatDecision({ ...base, included: null, extraUserCents: null, next: 50 })).toEqual({ ok: true, billed: false })
  })
  it('lowering is always allowed, even far above the plan', () => {
    expect(seatDecision({ ...base, users: 9, next: 8, extraUserCents: null })).toEqual({ ok: true, billed: false })
  })
  it('a store already over the plan (moved down) may not add one more without a price', () => {
    expect(seatDecision({ ...base, users: 8, next: 9, extraUserCents: null }).ok).toBe(false)
  })
  it('Starter: the second user is refused without a price', () => {
    expect(seatDecision({ users: 1, next: 2, included: 1, comp: false, extraUserCents: null }).ok).toBe(false)
  })
})

describe('planUsersAfter — one membership changes, the whole set is counted again', () => {
  const staff = [row({ user_id: 'a' }), row({ user_id: 'b' })]
  it('a new person: +1', () => {
    expect(planUsersAfter(staff, none, { tenantId: 'shop', userId: 'c', after: { role: 'pawn_clerk', is_active: true } })).toEqual({ before: 2, after: 3 })
  })
  it('invited again while active: no change', () => {
    expect(planUsersAfter(staff, none, { tenantId: 'shop', userId: 'a', after: { role: 'manager', is_active: true } })).toEqual({ before: 2, after: 2 })
  })
  it('already staff at a sister store of the chain: no change', () => {
    const rows = [...staff, row({ tenant_id: 'branch', user_id: 'c' })]
    expect(planUsersAfter(rows, none, { tenantId: 'shop', userId: 'c', after: { role: 'pawn_clerk', is_active: true } })).toEqual({ before: 3, after: 3 })
  })
  it('Sol’s superadmin added: no change', () => {
    expect(planUsersAfter(staff, new Set(['sa']), { tenantId: 'shop', userId: 'sa', after: { role: 'owner', is_active: true } })).toEqual({ before: 2, after: 2 })
  })
  it('a portal customer made staff: +1', () => {
    const rows = [...staff, row({ user_id: 'c', role: 'client' })]
    expect(planUsersAfter(rows, none, { tenantId: 'shop', userId: 'c', after: { role: 'pawn_clerk', is_active: true } })).toEqual({ before: 2, after: 3 })
  })
  it('the phone keeps its lock when the change does not name it; unlocking it counts', () => {
    const rows = [...staff, row({ user_id: 'p', quick_intake_only: true })]
    expect(planUsersAfter(rows, none, { tenantId: 'shop', userId: 'p', after: { role: 'pawn_clerk', is_active: true } }).after).toBe(2)
    expect(planUsersAfter(rows, none, { tenantId: 'shop', userId: 'p', after: { role: 'pawn_clerk', is_active: true, quick_intake_only: false } }).after).toBe(3)
  })
  it('deactivated: −1', () => {
    expect(planUsersAfter(staff, none, { tenantId: 'shop', userId: 'a', after: { role: 'pawn_clerk', is_active: false } })).toEqual({ before: 2, after: 1 })
  })
})

describe('planUsersByStore (Admin > Websites billing)', () => {
  it('a branch counts on its HQ, a person once; comp pays for nobody; unknown stores are skipped', () => {
    const parentOf = new Map<string, string | null>([['hq', null], ['b1', 'hq'], ['solo', null], ['gift', null]])
    const out = planUsersByStore({
      memberships: [
        row({ tenant_id: 'hq', user_id: 'a' }),
        row({ tenant_id: 'b1', user_id: 'a' }),
        row({ tenant_id: 'b1', user_id: 'b' }),
        row({ tenant_id: 'solo', user_id: 'c' }),
        row({ tenant_id: 'solo', user_id: 'd' }),
        row({ tenant_id: 'gift', user_id: 'e' }),
        row({ tenant_id: 'gift', user_id: 'f' }),
        row({ tenant_id: 'deleted', user_id: 'g' }),
      ],
      superadmins: none,
      parentOf,
      included: (s) => (s === 'hq' ? 20 : 1),
      comp: new Set(['gift']),
    })
    expect(Object.fromEntries(out)).toEqual({
      hq: { users: 2, extra: 0 },
      solo: { users: 2, extra: 1 },
      gift: { users: 2, extra: 0 },
    })
  })
})
