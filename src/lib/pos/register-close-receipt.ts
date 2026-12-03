/**
 * The printed register close (patches/0189) — receipt printer (40 columns)
 * and Letter. Pure: data in, page out. Both formats take their rows from
 * closeRows() so they cannot disagree. Labels print "English / Español"
 * (rule 6). Money comes only from what the close STORED (tenders, float,
 * bank) and the cash lines of the register's window.
 */

import type { Dictionary } from '@/lib/i18n/en'
import { reportColors } from '@/lib/tokens'
import { DRAWER_LINES_IN, DRAWER_LINES_OUT, DRAWER_TENDERS, type DrawerCashLines, type DrawerTender } from './drawer-cash-lines'
import { DENOMINATIONS, varianceKind, type Denomination } from './registers'
import { THERMAL_WIDTH, bi, center, money, row, shopDateTime, wrap } from './receipt-thermal'
import { escapeHtml, receiptPage, thermalReceiptPage } from './receipt-html'
import { logoImgHtml } from '@/lib/branding/logo'
import type { ReceiptFormat } from './receipt-format'

export type RegisterCloseDoc = {
  tenant: { name: string; dba: string | null; address: string | null; city: string | null; state: string | null; zip: string | null; phone: string | null }
  logo: string | null
  timezone: string
  register_name: string
  closure_number: number | null
  opened_at: string
  closed_at: string | null
  opened_by: string | null
  closed_by: string | null
  opening_cash: number
  /** The register's cash lines over its window (its sources only). */
  cash: DrawerCashLines
  tenders: Record<DrawerTender, { expected: number; counted: number }>
  denominations: Partial<Record<Denomination, number>> | null
  closing_float: number
  cash_to_bank: number
  notes: string | null
  i18n: { en: Dictionary; es: Dictionary }
}

type Pair = [string, string]

/** Every row of the printout, in order. */
export function closeRows(doc: RegisterCloseDoc): {
  title: string
  meta: Pair[]
  tenders: Array<{ label: string; expected: number; counted: number; diff: number }>
  totals: { expected: number; counted: number; diff: number }
  cashLines: Pair[]
  denominations: Pair[]
  ending: Pair[]
  variance: Pair
  notes: string | null
  signature: string
} {
  const en = doc.i18n.en.registers
  const es = doc.i18n.es.registers
  const lineEn = doc.i18n.en.pos.drawerCash.lines as Record<keyof DrawerCashLines, string>
  const lineEs = doc.i18n.es.pos.drawerCash.lines as Record<keyof DrawerCashLines, string>
  const L = (k: keyof typeof en & keyof typeof es) => bi(en[k] as string, es[k] as string)

  const meta: Pair[] = [
    [L('register'), doc.register_name],
    [L('closureNumber'), doc.closure_number == null ? '-' : String(doc.closure_number)],
    [L('openingTime'), shopDateTime(doc.opened_at, doc.timezone)],
  ]
  if (doc.closed_at) meta.push([L('closingTime'), shopDateTime(doc.closed_at, doc.timezone)])
  if (doc.opened_by) meta.push([L('openedBy'), doc.opened_by])
  if (doc.closed_by) meta.push([L('closedBy'), doc.closed_by])

  const tenders = DRAWER_TENDERS.map((k) => {
    const v = doc.tenders[k]
    return { label: bi(en.tenders[k], es.tenders[k]), expected: v.expected, counted: v.counted, diff: round2(v.counted - v.expected) }
  }).filter((r, i) => i === 0 || r.expected !== 0 || r.counted !== 0)
  const totals = tenders.reduce(
    (a, r) => ({ expected: a.expected + r.expected, counted: a.counted + r.counted, diff: a.diff + r.diff }),
    { expected: 0, counted: 0, diff: 0 },
  )

  const cashLines: Pair[] = [[L('openingFloat'), money(doc.opening_cash)]]
  for (const k of DRAWER_LINES_IN) if (doc.cash[k] !== 0) cashLines.push([bi(lineEn[k], lineEs[k]), money(doc.cash[k])])
  for (const k of DRAWER_LINES_OUT) if (doc.cash[k] !== 0) cashLines.push([bi(lineEn[k], lineEs[k]), money(-doc.cash[k])])
  cashLines.push([L('expectedCash'), money(doc.tenders.cash.expected)])

  const denominations: Pair[] = doc.denominations
    ? DENOMINATIONS.filter((d) => (doc.denominations?.[d] ?? 0) > 0).map((d) => {
        const q = doc.denominations?.[d] ?? 0
        return [`${q} x $${d}`, money(round2(q * Number(d)))]
      })
    : []

  const ending: Pair[] = [
    [bi(en.tenders.cash, es.tenders.cash) + ` (${L('counted')})`, money(doc.tenders.cash.counted)],
    [L('closingFloat'), money(doc.closing_float)],
    [L('cashToBank'), money(doc.cash_to_bank)],
  ]

  const cashDiff = round2(doc.tenders.cash.counted - doc.tenders.cash.expected)
  const kind = varianceKind(cashDiff)
  const variance: Pair = [bi(en[kind], es[kind]), money(cashDiff)]

  return {
    title: bi(en.print_.header, es.print_.header),
    meta,
    tenders,
    totals: { expected: round2(totals.expected), counted: round2(totals.counted), diff: round2(totals.diff) },
    cashLines,
    denominations,
    ending,
    variance,
    notes: doc.notes?.trim() || null,
    signature: bi(en.print_.signature, es.print_.signature),
  }
}

const round2 = (x: number): number => Math.round(x * 100) / 100

function shopName(doc: RegisterCloseDoc): { name: string; lines: string[] } {
  const t = doc.tenant
  const city = [t.city, [t.state, t.zip].filter(Boolean).join(' ')].filter((p) => p && p.trim()).join(', ')
  return { name: t.dba?.trim() || t.name, lines: [t.address, city, t.phone].filter((p): p is string => !!p && !!p.trim()) }
}

/** The 40-column printout. */
export function registerCloseLines(doc: RegisterCloseDoc, width: number = THERMAL_WIDTH): string[] {
  const W = width
  const r = closeRows(doc)
  const en = doc.i18n.en.registers
  const es = doc.i18n.es.registers
  const rule = '-'.repeat(W)
  const heavy = '='.repeat(W)
  const out: string[] = []
  const push = (...l: string[]) => out.push(...l)
  const shop = shopName(doc)

  push(...center(shop.name.toUpperCase(), W))
  for (const l of shop.lines) push(...center(l, W))
  push(heavy)
  push(...center(r.title.toUpperCase(), W))
  for (const [l, v] of r.meta) push(...row(l, v, W))
  push(rule)

  push(...wrap(bi(en.paymentTypes, es.paymentTypes).toUpperCase(), W))
  const exp = bi(en.print_.expectedShort, es.print_.expectedShort)
  const cnt = bi(en.print_.countedShort, es.print_.countedShort)
  const dif = bi(en.print_.diffShort, es.print_.diffShort)
  for (const t of r.tenders) {
    push(...wrap(t.label, W))
    push(...row(`  ${exp}`, money(t.expected), W))
    push(...row(`  ${cnt}`, money(t.counted), W))
    push(...row(`  ${dif}`, money(t.diff), W))
  }
  push(rule)
  push(...wrap(bi(en.totals, es.totals).toUpperCase(), W))
  push(...row(`  ${exp}`, money(r.totals.expected), W))
  push(...row(`  ${cnt}`, money(r.totals.counted), W))
  push(...row(`  ${dif}`, money(r.totals.diff), W))
  push(heavy)

  push(...wrap(bi(en.cashMovements, es.cashMovements).toUpperCase(), W))
  for (const [l, v] of r.cashLines) push(...row(l, v, W))
  if (r.denominations.length) {
    push(rule)
    for (const [l, v] of r.denominations) push(...row(l, v, W))
  }
  push(rule)
  for (const [l, v] of r.ending) push(...row(l, v, W))
  push(heavy)
  push(...row(r.variance[0].toUpperCase(), r.variance[1], W))
  push(heavy)
  if (r.notes) {
    push(...wrap(`${bi(en.note, es.note)}: ${r.notes}`, W))
    push(rule)
  }
  push('', '', '_'.repeat(W), ...center(r.signature, W))
  return out
}

export function registerCloseHtml(doc: RegisterCloseDoc, format: ReceiptFormat): string {
  const r = closeRows(doc)
  const title = `${r.title} ${doc.register_name} #${doc.closure_number ?? ''}`
  if (format === 'thermal') return thermalReceiptPage(title, registerCloseLines(doc, THERMAL_WIDTH), doc.logo)

  const en = doc.i18n.en.registers
  const es = doc.i18n.es.registers
  const e = escapeHtml
  const shop = shopName(doc)
  const pair = ([l, v]: Pair, cls = '') =>
    `<div class="line ${cls}"><span>${e(l)}</span><span class="num">${e(v)}</span></div>`
  const tenderRows = r.tenders
    .map(
      (t) =>
        `<tr><td>${e(t.label)}</td><td class="num">${e(money(t.expected))}</td><td class="num">${e(money(t.counted))}</td><td class="num ${Math.abs(t.diff) < 0.005 ? '' : 'bad'}">${e(money(t.diff))}</td></tr>`,
    )
    .join('')
  const body = `<div class="wrap">
${logoImgHtml(doc.logo)}
<h1>${e(shop.name)}</h1>
<div class="shop">${shop.lines.map(e).join(' · ')}</div>
<h2>${e(r.title)}</h2>
${r.meta.map((m) => pair(m)).join('\n')}
<h2>${e(bi(en.paymentTypes, es.paymentTypes))}</h2>
<table><thead><tr><th></th><th class="num">${e(bi(en.expected, es.expected))}</th><th class="num">${e(bi(en.counted, es.counted))}</th><th class="num">${e(bi(en.difference, es.difference))}</th></tr></thead>
<tbody>${tenderRows}</tbody>
<tfoot><tr><td>${e(bi(en.totals, es.totals))}</td><td class="num">${e(money(r.totals.expected))}</td><td class="num">${e(money(r.totals.counted))}</td><td class="num">${e(money(r.totals.diff))}</td></tr></tfoot></table>
<h2>${e(bi(en.cashMovements, es.cashMovements))}</h2>
${r.cashLines.map((p) => pair(p)).join('\n')}
${r.denominations.length ? `<div class="box">${r.denominations.map((p) => pair(p)).join('\n')}</div>` : ''}
<div class="box">${r.ending.map((p) => pair(p)).join('\n')}</div>
${pair(r.variance, 'total')}
${r.notes ? `<p class="note"><b>${e(bi(en.note, es.note))}:</b> ${e(r.notes)}</p>` : ''}
<div class="sign">${e(r.signature)}</div>
</div>`
  return receiptPage(
    title,
    `@page{size:letter;margin:0.6in}
body{font-family:Helvetica,Arial,sans-serif;font-size:11.5pt;line-height:1.4}
.wrap{max-width:6.6in;margin:0 auto}
h1{font-size:18pt;margin:0;color:${reportColors.ink}}
.shop{font-size:10pt;color:${reportColors.muted}}
h2{font-size:12.5pt;margin:16pt 0 6pt;padding-bottom:3pt;border-bottom:1.5pt solid ${reportColors.ink};text-transform:uppercase;letter-spacing:.04em}
.line{display:flex;justify-content:space-between;gap:16pt;padding:2pt 0}
.num{font-family:"Courier New",Courier,monospace;font-weight:700;white-space:nowrap;text-align:right}
table{width:100%;border-collapse:collapse}
th,td{padding:3pt 4pt;border-bottom:.5pt solid ${reportColors.divider};text-align:left}
tfoot td{font-weight:700;border-top:1pt solid ${reportColors.ink}}
.bad{color:#b91c1c}
.box{margin-top:10pt;padding:6pt 10pt;border:1pt solid ${reportColors.divider};border-radius:6px}
.total{margin-top:10pt;padding-top:6pt;border-top:1.5pt solid ${reportColors.ink};font-size:14pt;font-weight:700}
.note{margin-top:12pt}
.sign{margin-top:42pt;border-top:1pt solid ${reportColors.ink};width:3in;padding-top:3pt;font-size:10pt;color:${reportColors.muted}}
.logo{display:block;max-height:60px;max-width:240px;object-fit:contain;margin:0 0 6px}`,
    body,
  )
}
