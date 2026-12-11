import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DYMO_TUNE,
  DYMO_PAPERS,
  DYMO_TEST_TAG,
  chooseDymoPrinter,
  dymoBackRows,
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
    // DYMO's own 6pt number is off: we draw the number ourselves, bold and larger.
    expect(xml).toContain('<TextPosition>None</TextPosition>')
    expect(xml).toMatch(
      /<Name>CODE<\/Name>.*?<HorizontalAlignment>Center<\/HorizontalAlignment>.*?<String>000001<\/String><Attributes><Font Family="Arial" Size="12" Bold="True"/,
    )
  })

  it('prints the old code as the number when the tag carries one, the bars unchanged', () => {
    const x = dymoLabelXml(p30373, { ...DYMO_TEST_TAG, code: '16692' }, { paperName: 'p', tune })
    expect(x).toContain('<Text>000001</Text><Type>Code128Auto</Type>')
    expect(x).toMatch(/<Name>CODE<\/Name>.*?<String>16692<\/String>/)
  })

  it('standard tune = a quarter clockwise: first line at the right edge, barcode on the left', () => {
    expect(xml.match(/<Rotation>Rotation270<\/Rotation>/g)).toHaveLength(5)
    const xs = boxesOf(xml).map((b) => b[0])
    expect(xs).toEqual([...xs].sort((a, b) => b - a))
    // Inner head: x 80..1340, y 45..1215. Front half x 740..1270 (70 clear
    // of the outer edge): the three rows (663 twips) squeezed to its 530.
    expect(boxesOf(xml)[0]).toEqual([1117, 45, 153, 1170])
  })

  it('never prints across the fold: text on the front half, the barcode on the back half', () => {
    const fold = 35 + 1350 / 2 // the middle of the head's width
    for (const content of [DYMO_TEST_TAG, { ...DYMO_TEST_TAG, lines: ['14K YG · 4.3g'], headline: '$500' }]) {
      const boxes = boxesOf(dymoLabelXml(p30373, content, { paperName: 'p', tune }))
      const [bar, code] = boxes.slice(-2)
      for (const [bx] of boxes.slice(0, -2)) expect(bx).toBeGreaterThanOrEqual(fold)
      // The back half (x 80..680) as read: the bars on top, the number under
      // them at 12pt (288 twips), together filling the half.
      expect(bar).toEqual([368, 45, 312, 1170])
      expect(code).toEqual([80, 45, 288, 1170])
      expect(bar[0] + bar[2]).toBeLessThanOrEqual(fold)
    }
  })

  it('the bars give way to the number, never below a scannable height', () => {
    // Standard: bars as tall as before (32/100 in less DYMO's old number row).
    expect(dymoBackRows(600, { barHeight: 32, codeSize: 6 })).toEqual({ bars: 460.8 - 130, code: 144 })
    expect(dymoBackRows(600, { barHeight: 40, codeSize: 6 })).toEqual({ bars: 446, code: 144 })
    // A larger number takes its row from the bars...
    expect(dymoBackRows(600, { barHeight: 32, codeSize: 12 })).toEqual({ bars: 312, code: 288 })
    // ...down to 150 twips of bars; then the number's row is what is left.
    expect(dymoBackRows(500, { barHeight: 32, codeSize: 18 })).toEqual({ bars: 150, code: 350 })
    const rows = dymoBackRows(600, { barHeight: 10, codeSize: 18 })
    expect(rows.bars + rows.code).toBeLessThanOrEqual(600)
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
