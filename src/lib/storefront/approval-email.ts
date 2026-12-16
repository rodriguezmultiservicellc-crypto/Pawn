/**
 * The two emails of a website's approval (patches/0265). Pure.
 *
 * - To SOL (the operator, English — Sol's own inbox): a store asked for a
 *   website to go live. Never carries a token or a secret.
 * - To the store's OWNER (customer-facing: English AND Spanish on the same
 *   email, rule 6): Sol approved / declined / withdrew the approval, with the
 *   reason.
 *
 * Text a person typed (the site's name, hosts, the reason) is escaped for the
 * HTML part.
 */

export type ApprovalDecision = 'approved' | 'declined' | 'withdrawn'

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function para(lines: string[]): string {
  return lines.map((l) => `<p style="margin:0 0 12px">${esc(l)}</p>`).join('')
}

/** Sol's own inbox: "a store asked for a website to go live". */
export function approvalRequestEmail(args: {
  storeName: string
  siteName: string
  hosts: readonly string[]
  askedBy: string
  reviewUrl: string
}): { subject: string; text: string; html: string } {
  const lines = [
    `${args.storeName} asked Sol to put a website live through the Storefront API.`,
    `Website: ${args.siteName}`,
    `Addresses: ${args.hosts.length ? args.hosts.join(', ') : '(not set yet: the website sets them when it connects)'}`,
    `Asked by: ${args.askedBy}`,
    `Review it (approve or decline with a reason): ${args.reviewUrl}`,
  ]
  return {
    subject: `Website waiting for approval: ${args.siteName} (${args.storeName})`,
    text: lines.join('\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b">${para(lines)}</div>`,
  }
}

/** The store owner's email: the decision, English then Spanish. */
export function approvalDecisionEmail(args: {
  siteName: string
  decision: ApprovalDecision
  reason: string | null
  websitesUrl: string
}): { subject: string; text: string; html: string } {
  const reason = (args.reason ?? '').trim()
  const en: string[] =
    args.decision === 'approved'
      ? [
          `Sol approved your website "${args.siteName}" to go live.`,
          `Open Settings > Online store > Manage websites and press Make a token. The token is shown once: copy it and give it to the person who builds your website.`,
          `The website is now on your Sol bill (the first website is included with your plan).`,
        ]
      : [
          args.decision === 'withdrawn'
            ? `Sol withdrew the approval of your website "${args.siteName}". It is off until Sol approves it again, and it is no longer on your Sol bill.`
            : `Sol did not approve your website "${args.siteName}" to go live yet.`,
          `Reason: ${reason}`,
          `When it is fixed, open Settings > Online store > Manage websites and press Ask Sol to go live again.`,
        ]
  const es: string[] =
    args.decision === 'approved'
      ? [
          `Sol aprobó que su sitio web "${args.siteName}" salga en vivo.`,
          `Abra Ajustes > Tienda en línea > Administrar sitios web y pulse Crear token. El token se muestra una sola vez: cópielo y déselo a quien construye su sitio web.`,
          `El sitio web ya está en su factura de Sol (el primer sitio web está incluido en su plan).`,
        ]
      : [
          args.decision === 'withdrawn'
            ? `Sol retiró la aprobación de su sitio web "${args.siteName}". Está apagado hasta que Sol lo apruebe de nuevo, y ya no está en su factura de Sol.`
            : `Sol todavía no aprobó que su sitio web "${args.siteName}" salga en vivo.`,
          `Motivo: ${reason}`,
          `Cuando esté corregido, abra Ajustes > Tienda en línea > Administrar sitios web y pulse de nuevo Pedir a Sol que lo publique.`,
        ]
  const link = args.websitesUrl
  const subject =
    args.decision === 'approved'
      ? `Your website is approved / Su sitio web fue aprobado — ${args.siteName}`
      : args.decision === 'withdrawn'
        ? `Website approval withdrawn / Aprobación retirada — ${args.siteName}`
        : `Website not approved yet / Sitio web sin aprobar — ${args.siteName}`
  const text = [...en, link, '', '— Español —', ...es, link].join('\n')
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b">` +
    para(en) +
    `<p style="margin:0 0 20px"><a href="${esc(link)}">${esc(link)}</a></p>` +
    `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0">` +
    para(es) +
    `<p style="margin:0"><a href="${esc(link)}">${esc(link)}</a></p></div>`
  return { subject, text, html }
}
