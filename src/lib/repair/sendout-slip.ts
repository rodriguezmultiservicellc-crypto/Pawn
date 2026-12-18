/**
 * The printed send-out slip that travels with a repair to an outside workshop
 * (patches/0331). Pure: data in, one HTML page out. Every label prints in
 * English AND Spanish (rule 6). Never the customer: the workshop gets the
 * ticket and envelope numbers, the items, their weight and the work (plan D1).
 */

import { escapeHtml as esc } from '@/lib/html/escape'
import { logoImgHtml } from '@/lib/branding/logo'
import type { en } from '@/lib/i18n/en'

type SlipText = (typeof en)['sendout']['slip']

export type SlipData = {
  shop: { name: string; address: string | null; phone: string | null }
  logo: string | null
  workshop: { name: string; phone: string | null; contact: string | null }
  number: string
  ticketNumber: string
  envelope: string | null
  sentOn: string
  expectedBack: string | null
  items: Array<{ index: number | null; title: string; weightOut: number }>
  work: string | null
  declaredValue: number | null
  quote: number | null
  i18n: { en: SlipText; es: SlipText }
}

const money = (n: number) => `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

export function sendoutSlipHtml(d: SlipData): string {
  const L = (k: keyof SlipText) => `${esc(d.i18n.en[k])} <span class="es">/ ${esc(d.i18n.es[k])}</span>`
  const row = (k: keyof SlipText, v: string | null) =>
    v ? `<tr><th>${L(k)}</th><td>${esc(v)}</td></tr>` : ''
  const items = d.items
    .map(
      (i) =>
        `<tr><td class="n">${i.index ?? ''}</td><td>${esc(i.title)}</td><td class="r mono">${i.weightOut.toFixed(2)} g</td></tr>`,
    )
    .join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.number)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:13px}
  .logo{max-height:56px;max-width:220px}
  h1{font-size:20px;margin:8px 0 2px}
  .es{color:#555;font-weight:normal}
  .num{font-family:monospace;font-size:22px;font-weight:bold}
  .grid{display:flex;gap:32px;margin:12px 0}
  .grid div{flex:1}
  table{border-collapse:collapse;width:100%;margin:8px 0}
  th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}
  th{background:#f2f2f2;width:38%}
  .items th{width:auto}
  .n{width:32px}.r{text-align:right}.mono{font-family:monospace}
  .work{white-space:pre-line}
  .sign{display:flex;gap:32px;margin-top:36px}
  .sign div{flex:1;border-top:1px solid #111;padding-top:4px}
  .note{margin-top:16px;color:#333}
  @media print{body{margin:12mm}}
</style></head><body onload="window.print()">
${logoImgHtml(d.logo)}
<h1>${L('title')}</h1>
<div class="num">${esc(d.number)}</div>
<div class="grid">
  <div><strong>${L('from')}</strong><br>${esc(d.shop.name)}${d.shop.address ? `<br>${esc(d.shop.address)}` : ''}${d.shop.phone ? `<br>${esc(d.shop.phone)}` : ''}</div>
  <div><strong>${L('to')}</strong><br>${esc(d.workshop.name)}${d.workshop.contact ? `<br>${esc(d.workshop.contact)}` : ''}${d.workshop.phone ? `<br>${esc(d.workshop.phone)}` : ''}</div>
</div>
<table>
  ${row('ticket', d.ticketNumber)}
  ${row('envelope', d.envelope)}
  ${row('sent', d.sentOn)}
  ${row('expectedBack', d.expectedBack)}
  ${row('declaredValue', d.declaredValue != null ? money(d.declaredValue) : null)}
  ${row('quote', d.quote != null ? money(d.quote) : null)}
</table>
<table class="items">
  <tr><th class="n">#</th><th>${L('item')}</th><th class="r">${L('weightOut')}</th></tr>
  ${items}
</table>
${d.work ? `<p><strong>${L('work')}</strong></p><p class="work">${esc(d.work)}</p>` : ''}
<p class="note">${L('note')}</p>
<div class="sign"><div>${L('takenBy')}</div><div>${L('receivedBack')}</div></div>
</body></html>`
}

export type BagListData = {
  shop: SlipData['shop']
  logo: string | null
  workshop: SlipData['workshop']
  number: string
  sentOn: string
  expectedBack: string | null
  notes: string | null
  rows: Array<{ sendout: string; ticket: string; envelope: string | null; index: number | null; title: string; weightOut: number; work: string | null }>
  i18n: { en: SlipText; es: SlipText }
}

/** The printed list of a bag (patches/0333): one line per piece, the total
 *  weight, two signature lines. EN + ES; never the customer (plan D1). */
export function bagListHtml(d: BagListData): string {
  const L = (k: keyof SlipText) => `${esc(d.i18n.en[k])} <span class="es">/ ${esc(d.i18n.es[k])}</span>`
  const total = d.rows.reduce((g, r) => g + Math.round(r.weightOut * 10000), 0) / 10000
  const rows = d.rows
    .map(
      (r) =>
        `<tr><td class="mono">${esc(r.sendout)}</td><td class="mono">${esc(r.ticket)}</td><td class="mono">${esc(r.envelope ?? '')}</td><td>${r.index ?? ''}. ${esc(r.title)}${r.work ? `<div class="work">${esc(r.work)}</div>` : ''}</td><td class="r mono">${r.weightOut.toFixed(2)} g</td><td class="chk"></td></tr>`,
    )
    .join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.number)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:12px}
  .logo{max-height:56px;max-width:220px}
  h1{font-size:20px;margin:8px 0 2px}
  .es{color:#555;font-weight:normal}
  .num{font-family:monospace;font-size:22px;font-weight:bold}
  .grid{display:flex;gap:32px;margin:12px 0}
  .grid div{flex:1}
  table{border-collapse:collapse;width:100%;margin:8px 0}
  th,td{border:1px solid #999;padding:5px;text-align:left;vertical-align:top}
  th{background:#f2f2f2}
  .r{text-align:right}.mono{font-family:monospace}.chk{width:40px}
  .work{color:#444;white-space:pre-line;margin-top:2px}
  .sign{display:flex;gap:32px;margin-top:36px}
  .sign div{flex:1;border-top:1px solid #111;padding-top:4px}
  @media print{body{margin:10mm}}
</style></head><body onload="window.print()">
${logoImgHtml(d.logo)}
<h1>${L('bagTitle')}</h1>
<div class="num">${esc(d.number)}</div>
<div class="grid">
  <div><strong>${L('from')}</strong><br>${esc(d.shop.name)}${d.shop.address ? `<br>${esc(d.shop.address)}` : ''}${d.shop.phone ? `<br>${esc(d.shop.phone)}` : ''}</div>
  <div><strong>${L('to')}</strong><br>${esc(d.workshop.name)}${d.workshop.contact ? `<br>${esc(d.workshop.contact)}` : ''}${d.workshop.phone ? `<br>${esc(d.workshop.phone)}` : ''}</div>
  <div><strong>${L('sent')}</strong><br>${esc(d.sentOn)}${d.expectedBack ? `<br><strong>${L('expectedBack')}</strong><br>${esc(d.expectedBack)}` : ''}</div>
</div>
${d.notes ? `<p>${esc(d.notes)}</p>` : ''}
<table>
  <tr><th>${L('sendout')}</th><th>${L('ticket')}</th><th>${L('envelope')}</th><th>${L('item')}</th><th class="r">${L('weightOut')}</th><th class="chk">✓</th></tr>
  ${rows}
  <tr><th colspan="4" class="r">${L('totalPieces').replace('{n}', String(d.rows.length))}</th><th class="r mono">${total.toFixed(2)} g</th><th></th></tr>
</table>
<p>${L('note')}</p>
<div class="sign"><div>${L('takenBy')}</div><div>${L('receivedBack')}</div></div>
</body></html>`
}
