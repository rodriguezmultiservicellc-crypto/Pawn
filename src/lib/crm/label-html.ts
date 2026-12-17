/**
 * The mailing label of a CRM letter (Eddy, 2026-12-17): the recipient's
 * address — or Sol's return address — as a page the SIZE of the label, so the
 * browser's own print dialog sends it to a label printer (DYMO, Zebra) or
 * straight onto a #10 envelope. Pure — label-html.test.ts. Everything typed
 * by a person is escaped.
 */

export type LabelSize = {
  id: string
  /** Inches, as fed: width × height. */
  w: number
  h: number
  /** Shown in the size picker (paper names are the makers' own). */
  name: string
  /** An envelope prints BOTH addresses: ours top left, theirs in the middle. */
  envelope?: true
}

export const LABEL_SIZES: readonly LabelSize[] = [
  { id: 'address', w: 3.5, h: 1.125, name: 'Address label 1-1/8 × 3-1/2 in (DYMO 30252)' },
  { id: 'large', w: 3.5, h: 1.4, name: 'Large address label 1-4/10 × 3-1/2 in (DYMO 30321)' },
  { id: 'shipping', w: 4, h: 2.3125, name: 'Shipping label 2-5/16 × 4 in (DYMO 30256)' },
  { id: 'zebra', w: 4, h: 2, name: 'Label 4 × 2 in (Zebra)' },
  { id: 'envelope', w: 9.5, h: 4.125, name: 'Envelope #10 (9-1/2 × 4-1/8 in)', envelope: true },
]
export const DEFAULT_LABEL_SIZE = 'address'

export function labelSize(id: string | null | undefined): LabelSize {
  return LABEL_SIZES.find((s) => s.id === id) ?? LABEL_SIZES[0]
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Sol's return address as label lines: the company, then the address split at its first comma. */
export function returnAddressLines(company: string, address: string): string[] {
  const a = address.trim()
  const cut = a.indexOf(',')
  const rest = cut < 0 ? [a] : [a.slice(0, cut).trim(), a.slice(cut + 1).trim().replace(/,\s*(\d{5}(-\d{4})?)$/, ' $1')]
  return [company.trim(), ...rest].filter((l) => l !== '')
}

/**
 * The largest type (points) at which `lines` fit a box of `w` × `h` inches:
 * every line on one row (about 0.56 em a character in Arial) and all rows in
 * the height. Between 7 and `max` points.
 */
export function fitPoints(lines: readonly string[], w: number, h: number, max = 16): number {
  const rows = Math.max(1, lines.length)
  const longest = Math.max(1, ...lines.map((l) => l.length))
  const byHeight = (h * 72) / (rows * 1.22)
  const byWidth = (w * 72) / (longest * 0.56)
  return Math.max(7, Math.min(max, Math.floor(Math.min(byHeight, byWidth) * 2) / 2))
}

export type LabelPage = {
  size: LabelSize
  /** The address this label is for (the prospect's, or ours when `which` is 'from'). */
  to: readonly string[]
  /** Sol's return address (printed on an envelope; the 'from' label). */
  from: readonly string[]
  which: 'to' | 'from'
  title: string
  /** The same page for another size / the other address (the bar's links). */
  /** `other` null = there is no other address (Sol's own label from Admin > Contact). */
  links: { sizes: Array<{ id: string; name: string; href: string }>; other: { label: string; href: string } | null }
}

const block = (lines: readonly string[]) => lines.map((l) => `<div>${esc(l)}</div>`).join('')

export function addressLabelHtml(p: LabelPage): string {
  const { size } = p
  const pad = size.envelope ? 0.3 : 0.08
  const main = p.which === 'from' && !size.envelope ? p.from : p.to
  // An envelope: the recipient sits in the middle band; a label: the whole face.
  const boxW = size.envelope ? 4.2 : size.w - pad * 2
  const boxH = size.envelope ? 1.5 : size.h - pad * 2
  const pt = fitPoints(main, boxW, boxH, size.envelope ? 13 : 16)
  const fromPt = fitPoints(p.from, 3.2, 0.9, 10)
  const body = size.envelope
    ? `<div class="from" style="font-size:${fromPt}pt">${block(p.from)}</div>${
        p.to.length > 0 ? `\n<div class="to env" style="font-size:${pt}pt">${block(p.to)}</div>` : ''
      }`
    : `<div class="to" style="font-size:${pt}pt">${block(main)}</div>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(p.title)}</title>
<style>
@page { size: ${size.w}in ${size.h}in; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #e5e7eb; color: #000; font-family: Arial, Helvetica, sans-serif; }
.bar { font-size: 13px; background: #f3f4f6; border-bottom: 1px solid #d1d5db; padding: 10px 16px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.bar button { font: inherit; font-weight: 700; padding: 6px 14px; border-radius: 8px; border: 1px solid #0f1b33; background: #0f1b33; color: #fff; cursor: pointer; }
.bar a { color: #1d4ed8; text-decoration: none; padding: 4px 8px; border-radius: 6px; border: 1px solid #d1d5db; background: #fff; }
.bar a.on { border-color: #0f1b33; font-weight: 700; color: #0f1b33; }
.bar .hint { flex-basis: 100%; color: #4b5563; }
.label { position: relative; width: ${size.w}in; height: ${size.h}in; margin: 24px auto; background: #fff; padding: ${pad}in; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,.25); }
.to { height: 100%; display: flex; flex-direction: column; justify-content: center; line-height: 1.22; white-space: nowrap; }
.to.env { position: absolute; left: 4in; top: 1.75in; height: 1.5in; width: 4.6in; }
.from { position: absolute; left: 0.3in; top: 0.3in; line-height: 1.22; white-space: nowrap; }
@media print { html, body { background: #fff; } .bar { display: none; } .label { margin: 0; box-shadow: none; } }
</style>
</head>
<body>
<div class="bar">
  <button type="button" onclick="window.print()">Print</button>
  ${p.links.sizes.map((s) => `<a href="${esc(s.href)}"${s.id === size.id ? ' class="on"' : ''}>${esc(s.name)}</a>`).join('\n  ')}
  ${size.envelope || !p.links.other ? '' : `<a href="${esc(p.links.other.href)}">${esc(p.links.other.label)}</a>`}
  <span class="hint">In the print window pick the label printer and the SAME paper size, margins "None", scale 100%. The white box below is the label at its real size.</span>
</div>
<div class="label">
${body}
</div>
</body>
</html>`
}
