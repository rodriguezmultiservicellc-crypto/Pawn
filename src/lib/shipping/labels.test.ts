import { describe, expect, it } from 'vitest'
import {
  addressComplete,
  canRingUp,
  canVoid,
  cleanAddress,
  cleanParcel,
  isBought,
  keyMode,
  labelFormat,
  markupVerdict,
  moneyToCents,
  parseBoxPresets,
  rateViews,
  saleLineDescription,
  shipmentReference,
  statusFromShipment,
  statusFromTracker,
  toOunces,
} from './labels'

describe('statuses', () => {
  it('bought = past the claim', () => {
    expect(isBought('rated')).toBe(false)
    expect(isBought('purchasing')).toBe(false)
    expect(isBought('purchased')).toBe(true)
    expect(isBought('voided')).toBe(true)
  })
  it('only an unused label with no refund asked can be voided', () => {
    expect(canVoid({ status: 'purchased' })).toBe(true)
    expect(canVoid({ status: 'purchased', refund_status: 'submitted' })).toBe(false)
    expect(canVoid({ status: 'in_transit' })).toBe(false)
  })
  it('ring up: bought, money to charge, not voided, not already on a sale', () => {
    expect(canRingUp({ status: 'purchased', total_charged: 8.73 }, false)).toBe(true)
    expect(canRingUp({ status: 'delivered', total_charged: 8.73 }, false)).toBe(true)
    expect(canRingUp({ status: 'purchased', total_charged: 8.73 }, true)).toBe(false)
    expect(canRingUp({ status: 'voided', total_charged: 8.73 }, false)).toBe(false)
    expect(canRingUp({ status: 'refund_requested', total_charged: 8.73 }, false)).toBe(false)
    expect(canRingUp({ status: 'rated', total_charged: null }, false)).toBe(false)
    expect(canRingUp({ status: 'purchased', total_charged: 0 }, false)).toBe(false)
  })
  it('tracker words', () => {
    expect(statusFromTracker('out_for_delivery')).toBe('in_transit')
    expect(statusFromTracker('delivered')).toBe('delivered')
    expect(statusFromTracker('return_to_sender')).toBe('returned')
    expect(statusFromTracker('error')).toBe('failure')
    expect(statusFromTracker('pre_transit')).toBe('purchased')
    expect(statusFromTracker(null)).toBe('purchased')
    expect(statusFromTracker('something_new')).toBe(null)
  })
  it('shipment → status: refund first, then the label, then the tracker', () => {
    expect(statusFromShipment('purchased', { postage_label: {}, refund_status: 'refunded' })).toBe('voided')
    expect(statusFromShipment('purchased', { postage_label: {}, refund_status: 'submitted' })).toBe('refund_requested')
    expect(statusFromShipment('purchasing', {})).toBe('rated')
    expect(statusFromShipment('purchasing', { postage_label: {} })).toBe('purchased')
    expect(statusFromShipment('in_transit', { postage_label: {}, tracker: { status: 'something_new' } })).toBe('in_transit')
    expect(statusFromShipment('purchased', { postage_label: {}, tracker: { status: 'delivered' } })).toBe('delivered')
  })
})

describe('money', () => {
  it('dollars → cents', () => {
    expect(moneyToCents('7.23')).toBe(723)
    expect(moneyToCents(1)).toBe(100)
    expect(moneyToCents('')).toBe(null)
    expect(moneyToCents('abc')).toBe(null)
  })
  it('markup: never negative, below the default needs the permission', () => {
    expect(markupVerdict(100, 100, false)).toBe('ok')
    expect(markupVerdict(250, 100, false)).toBe('ok')
    expect(markupVerdict(50, 100, false)).toBe('below_default')
    expect(markupVerdict(0, 100, true)).toBe('ok')
    expect(markupVerdict(-1, 100, true)).toBe('invalid')
    expect(markupVerdict(null, 100, true)).toBe('invalid')
  })
})

describe('the package', () => {
  it('lb + oz → oz', () => {
    expect(toOunces(1, 4)).toBe(20)
    expect(toOunces('', '3.25')).toBe(3.3)
  })
  it('parcel: weight limits, sizes all or none', () => {
    expect(cleanParcel({ weightOz: 8 })).toEqual({ weight: 8 })
    expect(cleanParcel({ weightOz: 0 })).toBe(null)
    expect(cleanParcel({ weightOz: 2401 })).toBe(null)
    expect(cleanParcel({ weightOz: 8, length: 6, width: 4, height: 2 })).toEqual({ weight: 8, length: 6, width: 4, height: 2 })
    expect(cleanParcel({ weightOz: 8, length: 6 })).toBe(null)
    expect(cleanParcel({ weightOz: 8, length: 121, width: 4, height: 2 })).toBe(null)
  })
  it('boxes: bad rows dropped, at most 30', () => {
    expect(parseBoxPresets([{ name: 'Small', length: 6, width: 4, height: 2 }, { name: '', length: 1, width: 1, height: 1 }, { name: 'Big', length: 0, width: 1, height: 1 }]))
      .toEqual([{ name: 'Small', length: 6, width: 4, height: 2 }])
    expect(parseBoxPresets('x')).toEqual([])
    expect(parseBoxPresets(Array.from({ length: 40 }, (_, i) => ({ name: `B${i}`, length: 1, width: 1, height: 1 })))).toHaveLength(30)
  })
})

describe('addresses', () => {
  it('cleaned and checked', () => {
    const a = cleanAddress({ name: ' Ana ', street1: '1 Main St', city: 'Tampa', state: 'fl', zip: '33601', phone: '(813) 555-0100' })
    expect(a.state).toBe('FL')
    expect(a.phone).toBe('8135550100')
    expect(addressComplete(a)).toBe(true)
    expect(addressComplete({ ...a, zip: '336' })).toBe(false)
    expect(addressComplete({ ...a, name: '', company: '' })).toBe(false)
    expect(addressComplete({ ...a, name: '', company: 'Shop' })).toBe(true)
  })
})

describe('rates and words', () => {
  it('cheapest first, non-prices left out', () => {
    const r = rateViews([
      { id: 'b', carrier: 'UPS', service: 'Ground', rate: '9.10', delivery_days: 3 },
      { id: 'a', carrier: 'USPS', service: 'Priority', rate: '7.23', est_delivery_days: 2 },
      { id: 'c', carrier: 'X', service: 'Y', rate: 'n/a' },
    ])
    expect(r.map((x) => x.id)).toEqual(['a', 'b'])
    expect(r[0]).toEqual({ id: 'a', carrier: 'USPS', service: 'Priority', costCents: 723, deliveryDays: 2 })
  })
  it('sale line, reference, key mode, format', () => {
    expect(saleLineDescription('USPS', 'Priority', '9400X')).toBe('Shipping label — USPS Priority — 9400X')
    expect(saleLineDescription(null, null, null)).toBe('Shipping label')
    expect(shipmentReference('abc')).toBe('sol:abc')
    expect(keyMode('EZTK123')).toBe('test')
    expect(keyMode('EZAK123')).toBe('production')
    expect(labelFormat('ZPL')).toBe('ZPL')
    expect(labelFormat('x')).toBe('PDF')
  })
})
