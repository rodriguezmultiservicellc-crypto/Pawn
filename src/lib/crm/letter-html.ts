/**
 * The printed page of a CRM letter (patches/0294): US Letter, Sol's letterhead
 * (Admin > Contact), the date, the recipient block, then the letter. Pure —
 * letter-html.test.ts. Everything typed by a person is escaped.
 */

import { letterDate, letterParagraphs, type LetterLanguage } from './letters'

export type LetterPage = {
  sol: { company: string; address: string; phone: string; email: string; website: string }
  /** An absolute or site-relative logo address; null = the company name alone. */
  logoUrl: string | null
  language: LetterLanguage
  /** YYYY-MM-DD. */
  letterDate: string
  recipient: readonly string[]
  title: string
  body: string
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export function letterPageHtml(p: LetterPage): string {
  const site = p.sol.website.replace(/^https:\/\//, '').replace(/\/$/, '')
  const contactLine = [p.sol.phone, p.sol.email, site].filter((x) => x.trim() !== '').map(esc).join(' &nbsp;·&nbsp; ')
  const paragraphs = letterParagraphs(p.body)
    .map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
  return `<!doctype html>
<html lang="${p.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(p.title)}</title>
<style>
@page { size: Letter; margin: 0.9in 1in 1in 1in; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #1a1a1a; }
body { font-family: Georgia, 'Times New Roman', serif; font-size: 12pt; line-height: 1.5; }
.sheet { max-width: 6.5in; margin: 0 auto; padding: 0.4in 0; }
.head { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #c9a227; padding-bottom: 12px; }
.head img { max-height: 64px; max-width: 220px; width: auto; height: auto; object-fit: contain; }
.head .name { font-size: 20pt; font-weight: 700; letter-spacing: 0.01em; color: #0f1b33; line-height: 1.15; }
.head .line { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #444; line-height: 1.4; }
.date { margin-top: 0.35in; }
.to { margin-top: 0.3in; line-height: 1.35; }
.body { margin-top: 0.35in; }
.body p { margin: 0 0 0.16in 0; }
.bar { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; background: #f3f4f6; border-bottom: 1px solid #d1d5db; padding: 10px 16px; display: flex; gap: 12px; align-items: center; }
.bar button { font: inherit; font-weight: 700; padding: 6px 14px; border-radius: 8px; border: 1px solid #0f1b33; background: #0f1b33; color: #fff; cursor: pointer; }
@media print { .bar { display: none; } .sheet { padding: 0; } }
</style>
</head>
<body>
<div class="bar"><button type="button" onclick="window.print()">Print</button><span>${esc(p.title)} — US Letter, margins as set. The address block fits a standard window envelope when the page is folded in three.</span></div>
<div class="sheet">
  <div class="head">
    ${p.logoUrl ? `<img src="${esc(p.logoUrl)}" alt="">` : ''}
    <div>
      <div class="name">${esc(p.sol.company)}</div>
      ${p.sol.address.trim() ? `<div class="line">${esc(p.sol.address)}</div>` : ''}
      ${contactLine ? `<div class="line">${contactLine}</div>` : ''}
    </div>
  </div>
  <div class="date">${esc(letterDate(p.letterDate, p.language))}</div>
  <div class="to">${p.recipient.map((l) => esc(l)).join('<br>')}</div>
  <div class="body">
${paragraphs}
  </div>
</div>
</body>
</html>`
}
