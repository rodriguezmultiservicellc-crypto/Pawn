import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DYMO_TUNE,
  DYMO_PAPERS,
  DYMO_TEST_TAG,
  chooseDymoPrinter,
  dymoLabelXml,
  dymoPaperFor,
  normalizeDymoTune,
  placeOnPage,
  parseDymoPrinters,
  xmlEscape,
} from './dymo'
import { BUILTIN_TEMPLATES } from './templates'

const p30373 = DYMO_PAPERS[0]

describe('DYMO papers', () => {
  it('knows the 30373 preset and nothing else', () => {
    const dymo = BUILTIN_TEMPLATES.find((t) => t.name === 'DYMO 30373 rat-tail')!
    expect(dymoPaperFor(dymo)?.id).toBe('30373')
    expect(dymoPaperFor(BUILTIN_TEMPLATES.find((t) => t.name === 'Rat-tail tag')!)).toBeNull()
    expect(dymoPaperFor({ width_in: 0.94, height_in: 0.88, layout: 'single' })?.id).toBe('30373')
    expect(dymoPaperFor({ width_in: 0.94, height_in: 0.88, layout: 'split' })).toBeNull()
  })
})

describe('DYMO label XML', () => {
  const tune = DEFAULT_DYMO_TUNE
  const xml = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: '30373 Price Tag Label', tune })
  const boxesOf = (x: string) =>
    [...x.matchAll(/<Bounds X="(-?\d+)" Y="(-?\d+)" Width="(\d+)" Height="(\d+)" \/>/g)].map((m) => m.slice(1).map(Number))

  it('is a DieCutLabel on the 30373 paper with the head at the start of the page', () => {
    expect(xml).toMatch(/^<\?xml version="1\.0" encoding="utf-8"\?>\n<DieCutLabel Version="8\.0" Units="twips">/)
    expect(xml).toContain('<PaperName>30373 Price Tag Label</PaperName>')
    // 15/16" x 7/8" head, centered across the 1420-twip page, at Y 0.
    expect(xml).toContain('<RoundRectangle X="35" Y="0" Width="1350" Height="1260"')
    expect(xml.endsWith('</DieCutLabel>')).toBe(true)
  })

  it('prints the lines, the price in bold and a Code 128 of the barcode', () => {
    expect(xml).toContain('<String>14K YG · 1.9 g</String>')
    expect(xml).toMatch(/<String>\$420\.00<\/String><Attributes><Font Family="Arial" Size="9" Bold="True"/)
    expect(xml).toContain('<Text>000001</Text><Type>Code128Auto</Type>')
    expect(xml).toContain('<TextPosition>Bottom</TextPosition>')
  })

  it('standard tune = a quarter clockwise: first line at the right edge, barcode on the left', () => {
    expect(xml.match(/<Rotation>Rotation270<\/Rotation>/g)).toHaveLength(4)
    const xs = boxesOf(xml).map((b) => b[0])
    expect(xs).toEqual([...xs].sort((a, b) => b - a))
    // Inner head: x 80..1340, y 45..1215. Front half x 740..1340: the three
    // rows (663 twips) are squeezed to its 600, LINE1 at the right edge.
    expect(boxesOf(xml)[0]).toEqual([1166, 45, 174, 1170])
  })

  it('never prints across the fold: text on the front half, the barcode on the back half', () => {
    const fold = 35 + 1350 / 2 // the middle of the head's width
    for (const content of [DYMO_TEST_TAG, { ...DYMO_TEST_TAG, lines: ['14K YG · 4.3g'], headline: '$500' }]) {
      const boxes = boxesOf(dymoLabelXml(p30373, content, { paperName: 'p', tune }))
      const bar = boxes[boxes.length - 1]
      for (const [bx] of boxes.slice(0, -1)) expect(bx).toBeGreaterThanOrEqual(fold)
      // The barcode: 22/100 in tall as read (= page width), centered on the back half (x 80..680).
      expect(bar).toEqual([222, 45, 317, 1170])
      expect(bar[0] + bar[2]).toBeLessThanOrEqual(fold)
    }
    const tall = boxesOf(dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'p', tune: { ...tune, barHeight: 40 } }))
    expect(tall[tall.length - 1][2]).toBe(576)
  })

  it('keeps every object inside the head at every turn, and at the far end on request', () => {
    for (const turn of [0, 90, 180, 270] as const) {
      const x = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'p', tune: { ...tune, turn } })
      for (const [bx, by, bw, bh] of boxesOf(x)) {
        expect(bx).toBeGreaterThanOrEqual(35)
        expect(bx + bw).toBeLessThanOrEqual(35 + 1350)
        expect(by).toBeGreaterThanOrEqual(0)
        expect(by + bh).toBeLessThanOrEqual(1260)
      }
    }
    const end = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, headAtEnd: true } })
    expect(end).toContain('<RoundRectangle X="35" Y="1620" Width="1350" Height="1260"')
    expect(dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, turn: 0 } })).toContain('Rotation0')
    expect(dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, turn: 270 } })).toContain('Rotation90')
  })

  it('moves and sizes as set: right / down in 1/100 inch, as the tag is read', () => {
    const base = boxesOf(dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, turn: 0 } }))[0]
    const moved = boxesOf(
      dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, turn: 0, right: 5, down: -2 } }),
    )[0]
    expect(moved[0] - base[0]).toBe(72) // 5/100 in = 72 twips
    expect(moved[1] - base[1]).toBe(-29) // -2/100 in ≈ -29 twips
    const big = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', tune: { ...tune, priceSize: 12, lineSize: 5 } })
    expect(big).toMatch(/Size="12" Bold="True"/)
    expect(big).toMatch(/<String>14K YG · 1\.9 g<\/String><Attributes><Font Family="Arial" Size="5"/)
  })

  it('a turn by 90 maps reading boxes onto the page', () => {
    const area = { x: 0, y: 0, w: 100, h: 200 }
    // Reading top-left strip (y 0, height 10) → right edge, running down.
    expect(placeOnPage({ x: 0, y: 0, w: 200, h: 10 }, 90, area)).toEqual({ x: 90, y: 0, w: 10, h: 200 })
    expect(placeOnPage({ x: 0, y: 0, w: 200, h: 10 }, 270, area)).toEqual({ x: 0, y: 0, w: 10, h: 200 })
    expect(placeOnPage({ x: 0, y: 0, w: 100, h: 10 }, 180, area)).toEqual({ x: 0, y: 190, w: 100, h: 10 })
  })

  it('reads any stored tune safely', () => {
    expect(normalizeDymoTune(null)).toEqual(DEFAULT_DYMO_TUNE)
    expect(
      normalizeDymoTune({ turn: 45, right: 99, down: '-3', lineSize: 1, priceSize: 'x', headAtEnd: true, barHeight: 90 }),
    ).toEqual({
      ...DEFAULT_DYMO_TUNE,
      right: 25,
      down: -3,
      lineSize: 4,
      headAtEnd: true,
      barHeight: 40,
    })
    expect(normalizeDymoTune({ turn: 0 }).turn).toBe(0)
  })

  it('escapes what it prints', () => {
    expect(xmlEscape(`A&B <"x">'`)).toBe('A&amp;B &lt;&quot;x&quot;&gt;&apos;')
    const x = dymoLabelXml(p30373, { ...DYMO_TEST_TAG, lines: ['Ring <14K> & stone'] }, { paperName: 'p', tune })
    expect(x).toContain('<String>Ring &lt;14K&gt; &amp; stone</String>')
  })
})

describe('DYMO printers', () => {
  const xml =
    '<Printers><LabelWriterPrinter><Name>DYMO LabelWriter 450</Name><ModelName>DYMO LabelWriter 450</ModelName><IsConnected>True</IsConnected><IsLocal>True</IsLocal><IsTwinTurbo>False</IsTwinTurbo></LabelWriterPrinter><LabelWriterPrinter><Name>Old &amp; gone</Name><ModelName>LW 400</ModelName><IsConnected>False</IsConnected></LabelWriterPrinter></Printers>'

  it('reads the XML, raw or as a JSON string', () => {
    const a = parseDymoPrinters(xml)
    expect(a).toEqual([
      { name: 'DYMO LabelWriter 450', modelName: 'DYMO LabelWriter 450', isConnected: true },
      { name: 'Old & gone', modelName: 'LW 400', isConnected: false },
    ])
    expect(parseDymoPrinters(JSON.stringify(xml))).toEqual(a)
    expect(parseDymoPrinters('nope')).toEqual([])
  })

  it('uses the saved printer, else the only connected one', () => {
    const list = parseDymoPrinters(xml)
    expect(chooseDymoPrinter(list, 'Old & gone')?.name).toBe('Old & gone')
    expect(chooseDymoPrinter(list, 'Missing')?.name).toBe('DYMO LabelWriter 450')
    expect(chooseDymoPrinter([], null)).toBeNull()
  })
})
