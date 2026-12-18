import { describe, expect, it } from 'vitest'
import { BASE_ROLES, CATALOG_VERSION, PERMISSIONS, PERMISSION_GROUPS, PERMISSION_KEYS, defaultPermissions, grantable } from './catalog'
import { cleanPermissionList, effectivePermissions, roleKeys } from './effective'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'

describe('permission catalog', () => {
  it('every key has a valid shape, a known group, and a label in both languages', () => {
    for (const k of PERMISSION_KEYS) {
      expect(k).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/)
      expect(PERMISSION_GROUPS).toContain(PERMISSIONS[k].group)
      expect(PERMISSIONS[k].since).toBeLessThanOrEqual(CATALOG_VERSION)
      expect((en.permissions.keys as Record<string, string>)[k], `en label ${k}`).toBeTruthy()
      expect((es.permissions.keys as Record<string, string>)[k], `es label ${k}`).toBeTruthy()
    }
    for (const g of PERMISSION_GROUPS) {
      expect(en.permissions.groups[g]).toBeTruthy()
      expect(es.permissions.groups[g]).toBeTruthy()
    }
  })

  it('a default is always grantable to its role', () => {
    for (const base of BASE_ROLES) for (const k of defaultPermissions(base)) expect(grantable(k, base)).toBe(true)
  })

  it('settings keys go only to roles built on manager', () => {
    expect(grantable('settings.sales_tax', 'manager')).toBe(true)
    expect(grantable('settings.sales_tax', 'pawn_clerk')).toBe(false)
    expect(grantable('pawn.void_payment', 'pawn_clerk')).toBe(true)
  })
})

describe('effectivePermissions', () => {
  it('owner and chain admin can do everything; client nothing', () => {
    expect(effectivePermissions({ role: 'owner', stored: null, extras: [] }).size).toBe(PERMISSION_KEYS.length)
    expect(effectivePermissions({ role: 'chain_admin', stored: null, extras: [] }).size).toBe(PERMISSION_KEYS.length)
    expect(effectivePermissions({ role: 'client', stored: null, extras: ['pos.sell'] }).size).toBe(0)
    expect(effectivePermissions({ role: null, stored: null, extras: [] }).size).toBe(0)
  })

  it('standard roles keep exactly what they could do before 0191', () => {
    const clerk = effectivePermissions({ role: 'pawn_clerk', stored: null, extras: [] })
    expect(clerk.has('pawn.tickets')).toBe(true)
    expect(clerk.has('pawn.void_ticket')).toBe(true)
    expect(clerk.has('pawn.void_payment')).toBe(false)
    expect(clerk.has('pos.see_cost')).toBe(false)
    expect(clerk.has('repair.tickets')).toBe(true)
    expect(clerk.has('repair.bench')).toBe(false)
    const tech = effectivePermissions({ role: 'repair_tech', stored: null, extras: [] })
    // System tools (catalog 4; solitaire 8): every staff role opens them.
    const TOOLS = ['tools.calculators', 'tools.game', 'tools.solitaire', 'tools.spot_prices']
    // + record notes (catalog 6): techs wrote repair notes before; + customer alerts (catalog 11);
    // + quick intake (catalog 13), which repair.tickets already covered;
    // + Report a problem (catalog 14) and the assistant (catalog 15): every staff role;
    // + the RingCentral softphone (catalog 28): techs answer the store's phone too;
    // + their own commissions (catalog 30): a tech who takes in a repair earns.
    expect([...tech].sort()).toEqual(['appraisals.use', 'customers.alerts', 'customers.record_notes', 'customers.softphone', 'customers.text_consent', 'help.assistant', 'help.report_problem', 'repair.bench', 'repair.quick_intake', 'repair.tickets', 'team.commissions_view', 'team.timeclock', ...TOOLS])
    const appraiser = effectivePermissions({ role: 'appraiser', stored: null, extras: [] })
    expect([...appraiser].sort()).toEqual(['appraisals.use', 'help.assistant', 'help.report_problem', 'pawn.suggest_loan', 'team.timeclock', ...TOOLS])
    const manager = effectivePermissions({ role: 'manager', stored: null, extras: [] })
    // A manager could do everything that existed at 0191 (since 1).
    expect([...manager].filter((k) => PERMISSIONS[k].since === 1).length).toBe(PERMISSION_KEYS.filter((k) => PERMISSIONS[k].since === 1).length)
  })

  it('System tools + Sell metal (catalog 4) reach a role saved before, as it could before', () => {
    // Saved at catalog 3: the new keys arrive at their defaults.
    const tech = roleKeys('repair_tech', { base_role: 'repair_tech', permissions: ['repair.tickets'], catalog_version: 3 })
    expect(tech.has('tools.calculators') && tech.has('tools.game') && tech.has('tools.spot_prices')).toBe(true)
    expect(tech.has('buys.sell_metal')).toBe(false)
    const clerk = roleKeys('pawn_clerk', { base_role: 'pawn_clerk', permissions: ['buys.write'], catalog_version: 3 })
    expect(clerk.has('buys.sell_metal')).toBe(true)
    // Saved at catalog 4 without them: the owner took them off.
    const off = roleKeys('manager', { base_role: 'manager', permissions: ['buys.write'], catalog_version: 4 })
    expect(off.has('tools.game') || off.has('buys.sell_metal')).toBe(false)
  })

  it('changing the layaway cancellation fee reaches managers only (catalog 5)', () => {
    const mgr = roleKeys('manager', { base_role: 'manager', permissions: ['pos.layaway_cancel'], catalog_version: 4 })
    expect(mgr.has('pos.layaway_cancel_fee')).toBe(true)
    const clerk = roleKeys('pawn_clerk', { base_role: 'pawn_clerk', permissions: ['pos.sell'], catalog_version: 4 })
    expect(clerk.has('pos.layaway_cancel_fee')).toBe(false)
    expect(grantable('pos.layaway_cancel_fee', 'pawn_clerk')).toBe(true)
  })

  it('record notes reach a role saved before (catalog 6)', () => {
    const clerk = roleKeys('pawn_clerk', { base_role: 'pawn_clerk', permissions: ['pos.sell'], catalog_version: 5 })
    expect(clerk.has('customers.record_notes')).toBe(true)
    expect(clerk.has('customers.record_notes_remove')).toBe(false)
    const mgr = roleKeys('manager', { base_role: 'manager', permissions: [], catalog_version: 5 })
    expect(mgr.has('customers.record_notes_remove')).toBe(true)
  })

  it('Stripe deposits start with the owner only (catalog 2)', () => {
    for (const base of BASE_ROLES) expect(effectivePermissions({ role: base, stored: null, extras: [] }).has('reports.stripe')).toBe(false)
    expect(grantable('reports.stripe', 'pawn_clerk')).toBe(true)
  })

  it('a per-person extra adds a power; one the base role may not hold is dropped', () => {
    const p = effectivePermissions({ role: 'pawn_clerk', stored: null, extras: ['pawn.void_payment', 'settings.sales_tax', 'nope.key'] })
    expect(p.has('pawn.void_payment')).toBe(true)
    expect(p.has('settings.sales_tax')).toBe(false)
  })

  it("an edited role replaces the defaults; a role on another base doesn't apply", () => {
    const stored = { base_role: 'pawn_clerk', permissions: ['pos.sell'], catalog_version: CATALOG_VERSION }
    expect([...effectivePermissions({ role: 'pawn_clerk', stored, extras: [] })]).toEqual(['pos.sell'])
    const other = { base_role: 'manager', permissions: ['pos.sell'], catalog_version: CATALOG_VERSION }
    expect(effectivePermissions({ role: 'pawn_clerk', stored: other, extras: [] }).has('pawn.tickets')).toBe(true)
  })

  it('a role saved under an older catalog gets newer keys at their default', () => {
    // Saved at version 0: every key (all since 1) the clerk has by default is added.
    const keys = roleKeys('pawn_clerk', { base_role: 'pawn_clerk', permissions: ['pos.sell'], catalog_version: 0 })
    expect(keys.has('pos.sell')).toBe(true)
    expect(keys.has('pawn.tickets')).toBe(true)
    expect(keys.has('pawn.void_payment')).toBe(false)
    // Saved at the current version: only what it stored.
    expect([...roleKeys('pawn_clerk', { base_role: 'pawn_clerk', permissions: ['pos.sell'], catalog_version: CATALOG_VERSION })]).toEqual(['pos.sell'])
  })

  it('cleans an edited list: known, allowed, catalog order', () => {
    expect(cleanPermissionList(['pos.sell', 'x.y', 'settings.view', 'pawn.tickets'], 'pawn_clerk')).toEqual(['pawn.tickets', 'pos.sell'])
  })
})
