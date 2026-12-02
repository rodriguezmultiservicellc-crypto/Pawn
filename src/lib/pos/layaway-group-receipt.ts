/**
 * One receipt for several layaways of one customer paid together
 * (layaway_payments.payment_group_id, patches/0163). Pure: what was
 * RECORDED in, a receipt out — never a refigured payment.
 *
 * Each layaway prints its number, its items, what was paid on it now, its
 * total, what is paid to date after this payment and the balance left; then
 * the visit's total. One customer, one tender, one moment (the function
 * books them in one transaction), so those print once at the top.
 *
 * Bilingual on the same page (rule 6). Formats as the sale and pawn
 * receipts: 'thermal' (40 columns) and 'letter'.
 */

import { logoImgHtml } from '@/lib/branding/logo'
import type { Dictionary } from '@/lib/i18n/en'
import { reportColors } from '@/lib/tokens'
import { LETTER_CSS, shopLines, type PaymentReceiptDoc } from '@/lib/pawn/payment-receipt'
import { escapeHtml, receiptPage, thermalReceiptPage } from './receipt-html'
import type { ReceiptFormat } from './receipt-format'
import { THERMAL_WIDTH, bi, bigBalance, center, money, paymentLabel, row, shopDateTime, wrap } from './receipt-thermal'

export type LayawayGroupReceiptLine = {
  layaway_number: string
  /** Item descriptions on the layaway, in sale-line order. */
  items: string[]
  /** Paid on this layaway in this visit. */
  amount: number
  total_due: number
  /** Everything paid on the layaway up to and including this payment. */
  paid_to_date: number
  /** This payment was voided later (patches/0164): a reprint says so. */
  voided?: boolean
}

export type LayawayGroupReceiptDoc = {
  logo?: string | null
  tenant: PaymentReceiptDoc['tenant']
  timezone: string
  i18n: { en: Dictionary; es: Dictionary }
  customer_name: string
  paid_at: string
  payment_method: string
  layaways: LayawayGroupReceiptLine[]
}

const r2 = (x: number): number => Math.round(x * 100) / 100

export function layawayLineBalance(l: LayawayGroupReceiptLine): number {
  return r2(Math.max(0, l.total_due - l.paid_to_date))
}

export function layawayGroupTotal(doc: LayawayGroupReceiptDoc): number {
  return r2(doc.layaways.reduce((s, l) => s + l.amount, 0))
}

type Labels = Dictionary['pos']['layaway']['groupReceipt']

/** The rows both formats print, so they cannot drift. */
function rows(doc: LayawayGroupReceiptDoc) {
  const en: Labels = doc.i18n.en.pos.layaway.groupReceipt
  const es: Labels = doc.i18n.es.pos.layaway.groupReceipt
  const L = (k: keyof Labels) => bi(en[k], es[k])
  return {
    L,
    title: L('title'),
    meta: [
      [L('layaways'), doc.layaways.map((l) => l.layaway_number).join(', ')],
      [L('date'), shopDateTime(doc.paid_at, doc.timezone)],
      [L('customer'), doc.customer_name],
      [L('method'), paymentLabel(doc.payment_method, doc.i18n.en.pos.print, doc.i18n.es.pos.print)],
    ] as Array<[string, string]>,
    sections: doc.layaways.map((l) => {
      const balance = layawayLineBalance(l)
      return {
        head: [L('layaway'), l.layaway_number] as [string, string],
        items: l.items,
        paid: [L('paidNow'), money(l.amount)] as [string, string],
        after: [
          [L('layawayTotal'), money(l.total_due)],
          [L('paidToDate'), money(l.paid_to_date)],
          [L('balance'), money(balance)],
        ] as Array<[string, string]>,
        // The thermal receipt prints this one large (bigBalance), not in `after`.
        balance,
        paidOff: balance <= 0 && !l.voided ? L('paidOff') : null,
        voided: l.voided ? L('voided') : null,
      }
    }),
    total: [L('grandTotal'), money(layawayGroupTotal(doc))] as [string, string],
    keep: L('keep'),
  }
}

export function layawayGroupReceiptLines(doc: LayawayGroupReceiptDoc, width: number = THERMAL_WIDTH): string[] {
  const W = width
  const rule = '-'.repeat(W)
  const heavy = '='.repeat(W)
  const r = rows(doc)
  const shop = shopLines(doc.tenant)
  const out: string[] = []
  out.push(...center(shop.name.toUpperCase(), W))
  if (shop.address) out.push(...center(shop.address, W))
  if (shop.city) out.push(...center(shop.city, W))
  if (shop.phone) out.push(...center(shop.phone, W))
  out.push(heavy)
  out.push(...center(r.title.toUpperCase(), W))
  for (const [l, v] of r.meta) out.push(...row(l, v, W))
  for (const s of r.sections) {
    out.push(heavy)
    out.push(...row(s.head[0].toUpperCase(), s.head[1], W))
    for (const it of s.items) out.push(...wrap(`  ${it}`, W))
    out.push(rule)
    out.push(...row(s.paid[0], s.paid[1], W))
    const balanceLabel = r.L('balance')
    for (const [l, v] of s.after) if (l !== balanceLabel) out.push(...row(l, v, W))
    if (s.balance > 0 && !s.voided) out.push(...bigBalance(balanceLabel, s.balance, W))
    if (s.paidOff) out.push(...center(s.paidOff.toUpperCase(), W))
    if (s.voided) out.push(...center(`*** ${s.voided} ***`, W))
  }
  out.push(heavy)
  out.push(...row(r.total[0].toUpperCase(), r.total[1], W))
  out.push(heavy)
  out.push(...wrap(r.keep, W))
  return out
}

export function layawayGroupReceiptHtml(doc: LayawayGroupReceiptDoc, format: ReceiptFormat): string {
  const title = `${doc.i18n.en.pos.layaway.groupReceipt.title} ${doc.layaways.map((l) => l.layaway_number).join(', ')}`
  if (format === 'thermal') return thermalReceiptPage(title, layawayGroupReceiptLines(doc, THERMAL_WIDTH), doc.logo)

  const e = escapeHtml
  const r = rows(doc)
  const shop = shopLines(doc.tenant)
  const line = ([l, v]: [string, string], cls = '') =>
    `<div class="line ${cls}"><span>${e(l)}</span><span class="num">${e(v)}</span></div>`
  const sections = r.sections
    .map(
      (s) => `<div class="box">
${line(s.head, 'tk')}
${s.items.length ? `<ul class="items">${s.items.map((it) => `<li>${e(it)}</li>`).join('')}</ul>` : ''}
${line(s.paid, 'sub')}
${s.after.map((x) => line(x, 'after')).join('\n')}
${s.paidOff ? `<div class="done">${e(s.paidOff)}</div>` : ''}
${s.voided ? `<div class="done void">${e(s.voided)}</div>` : ''}
</div>`,
    )
    .join('\n')
  const body = `<div class="wrap">
${logoImgHtml(doc.logo)}
<h1>${e(shop.name)}</h1>
<div class="shop">${[shop.address, shop.city, shop.phone].filter(Boolean).map((s) => e(s as string)).join(' · ')}</div>
<h2>${e(r.title)}</h2>
${r.meta.map((m) => line(m)).join('\n')}
${sections}
<div class="grand">${line(r.total, 'total')}</div>
<div class="keep">${e(r.keep)}</div>
</div>`
  return receiptPage(title, `${LETTER_CSS}
.tk{font-weight:700;border-bottom:1pt solid ${reportColors.divider};margin-bottom:4pt}
.items{margin:2pt 0 6pt 14pt;padding:0;font-size:10.5pt;color:${reportColors.body}}
.sub{font-weight:700}
.after{font-size:10.5pt;color:${reportColors.muted}}
.grand{margin-top:14pt}
.void{color:#b91c1c;letter-spacing:.2em}`, body)
}
