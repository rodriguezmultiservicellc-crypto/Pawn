import { describe, expect, it } from 'vitest'
import { choosePrinter, parseAvailable, parseDefault, type ZebraDevice } from './zebra'

const usb: ZebraDevice = { name: 'ZD421', uid: 'usb-1', connection: 'driver', deviceType: 'printer' }
const net: ZebraDevice = { name: 'GK420d', uid: 'net-2', connection: 'network', deviceType: 'printer' }

describe('Zebra Browser Print answers', () => {
  it('reads the printers of /available, ignoring scanners and junk', () => {
    expect(parseAvailable({ printer: [usb, { name: 'x' }, { ...net, deviceType: 'scanner' }] })).toEqual([usb])
    expect(parseAvailable(null)).toEqual([])
    expect(parseAvailable({ printer: 'nope' })).toEqual([])
  })

  it('reads /default: a device or nothing', () => {
    expect(parseDefault(usb)).toEqual(usb)
    expect(parseDefault(null)).toBeNull()
    expect(parseDefault({})).toBeNull()
  })
})

describe('choosePrinter', () => {
  it('the one saved on this computer wins while it is still connected', () => {
    expect(choosePrinter([usb, net], { uid: 'net-2' }, usb)).toEqual(net)
  })
  it('a saved printer that is gone falls back to the default, then the only one', () => {
    expect(choosePrinter([usb, net], { uid: 'gone' }, usb)).toEqual(usb)
    expect(choosePrinter([usb], { uid: 'gone' }, null)).toEqual(usb)
  })
  it('several printers and no choice: none (the clerk picks in Settings)', () => {
    expect(choosePrinter([usb, net], null, null)).toBeNull()
  })
  it('no list but a default: the default', () => {
    expect(choosePrinter([], null, usb)).toEqual(usb)
  })
})
