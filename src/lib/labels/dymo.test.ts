import { describe, expect, it } from 'vitest'
import {
  DYMO_PAPERS,
  DYMO_TEST_TAG,
  chooseDymoPrinter,
  dymoLabelXml,
  dymoPaperFor,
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
  const xml = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: '30373 Price Tag Label', headAtEnd: false })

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

  it('turns every object a quarter clockwise: first line at the right edge, barcode on the left', () => {
    expect(xml.match(/<Rotation>Rotation270<\/Rotation>/g)).toHaveLength(4)
    expect(xml).not.toContain('Rotation0')
    const xs = [...xml.matchAll(/<Bounds X="(\d+)" Y="(\d+)" Width="(\d+)" Height="(\d+)" \/>/g)].map((m) => Number(m[1]))
    // LINE1, LINE2, PRICE, BARCODE — right to left.
    expect(xs).toEqual([...xs].sort((a, b) => b - a))
    expect(xml).toMatch(/<Bounds X="1150" Y="45" Width="190" Height="1170" \/><\/ObjectInfo>/)
  })

  it('keeps every object inside the head, and moves it to the end on request', () => {
    const boxes = [...xml.matchAll(/<Bounds X="(\d+)" Y="(\d+)" Width="(\d+)" Height="(\d+)" \/>/g)].map((m) => m.slice(1).map(Number))
    expect(boxes.length).toBe(4)
    for (const [x, y, w, h] of boxes) {
      expect(x).toBeGreaterThanOrEqual(35)
      expect(x + w).toBeLessThanOrEqual(35 + 1350)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y + h).toBeLessThanOrEqual(1260)
    }
    const end = dymoLabelXml(p30373, DYMO_TEST_TAG, { paperName: 'x', headAtEnd: true })
    expect(end).toContain('<RoundRectangle X="35" Y="1620" Width="1350" Height="1260"')
  })

  it('escapes what it prints', () => {
    expect(xmlEscape(`A&B <"x">'`)).toBe('A&amp;B &lt;&quot;x&quot;&gt;&apos;')
    const x = dymoLabelXml(p30373, { ...DYMO_TEST_TAG, lines: ['Ring <14K> & stone'] }, { paperName: 'p', headAtEnd: false })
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
