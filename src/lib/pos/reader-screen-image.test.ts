import { describe, expect, it } from 'vitest'
import { fitContain, padColor, READER_SCREENS } from './reader-screen-image'

describe('reader screen image', () => {
  it('sizes come from Stripe: WisePOS E 720x1280, S700 1080x1920', () => {
    expect(READER_SCREENS.map((s) => [s.device, s.width, s.height])).toEqual([
      ['bbpos_wisepos_e', 720, 1280],
      ['stripe_s700', 1080, 1920],
    ])
  })

  it('a wide logo fits the width, centred top to bottom - never cropped', () => {
    expect(fitContain(2000, 1000, 720, 1280)).toEqual({ x: 0, y: 460, w: 720, h: 360 })
  })

  it('a tall photo fits the height', () => {
    expect(fitContain(1000, 4000, 720, 1280)).toEqual({ x: 200, y: 0, w: 320, h: 1280 })
  })

  it('a small picture is scaled up to fit', () => {
    expect(fitContain(360, 640, 720, 1280)).toEqual({ x: 0, y: 0, w: 720, h: 1280 })
  })

  it('edge colour: the top-left pixel; transparent is white', () => {
    expect(padColor([10, 20, 30, 255])).toBe('rgb(10, 20, 30)')
    expect(padColor([10, 20, 30, 0])).toBe('rgb(255, 255, 255)')
  })
})
