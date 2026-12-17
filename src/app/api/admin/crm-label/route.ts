import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { missingAddress, recipientLines } from '@/lib/crm/letters'
import { DEFAULT_LABEL_SIZE, LABEL_SIZES, addressLabelHtml, labelSize, returnAddressLines } from '@/lib/crm/label-html'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/crm-label?letter=<id> | ?lead=<id> [&size=…] [&who=to|from]
 * — the mailing label of a CRM prospect (Eddy, 2026-12-17): a page the size
 * of the label (or a #10 envelope) for the browser's print dialog.
 * `letter` = the recipient as stamped on that letter (what was mailed);
 * `lead` = the prospect's address as it is now. `who=from` = Sol's return
 * address (Admin > Contact). Superadmin only; platform tables have no policy
 * (service role after the check). Reading it changes nothing.
 */
export async function GET(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx || ctx.globalRole !== 'superadmin') return new NextResponse('Not found', { status: 404 })
  const q = req.nextUrl.searchParams
  const letterId = q.get('letter')
  const leadId = q.get('lead')
  const uuid = /^[0-9a-f-]{36}$/i
  const size = labelSize(q.get('size') ?? DEFAULT_LABEL_SIZE)
  const which = q.get('who') === 'from' ? 'from' : 'to'

  const admin = createAdminClient()
  let to: string[] | null = null
  if (letterId && uuid.test(letterId)) {
    const { data, error } = await admin.from('crm_letters').select('recipient').eq('id', letterId).is('deleted_at', null).maybeSingle()
    if (error) return new NextResponse('Could not read the letter.', { status: 500 })
    to = data?.recipient ?? null
  } else if (leadId && uuid.test(leadId)) {
    const { data, error } = await admin
      .from('crm_leads')
      .select('company_name, contact_name, address, city, state, zip')
      .eq('id', leadId)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) return new NextResponse('Could not read the prospect.', { status: 500 })
    if (data && missingAddress(data).length > 0) {
      return new NextResponse('This prospect has no full mailing address. Fill it in under Details.', { status: 409 })
    }
    to = data ? recipientLines(data) : null
  }
  // No prospect: Sol's OWN address label alone (the button on Admin > Contact).
  const ownOnly = !letterId && !leadId && which === 'from'
  if (!ownOnly && (!to || to.length === 0)) return new NextResponse('Not found', { status: 404 })

  const contact = await getPlatformContact()
  const from = returnAddressLines(contact.company || 'Sol Jewelry Suite', contact.address)
  if (ownOnly && from.length < 2) {
    return new NextResponse('Save the company name and address on Admin > Contact first.', { status: 409 })
  }
  const base = letterId ? `letter=${letterId}&` : leadId ? `lead=${leadId}&` : ''
  const href = (s: string, w: string) => `/api/admin/crm-label?${base}size=${s}&who=${w}`

  const html = addressLabelHtml({
    size,
    to: to ?? [],
    from,
    which,
    title: which === 'from' || !to ? 'Return address label' : `Label: ${to[0]}`,
    links: {
      sizes: LABEL_SIZES.map((s) => ({ id: s.id, name: s.name, href: href(s.id, which) })),
      other: ownOnly
        ? null
        : which === 'from'
          ? { label: 'The prospect’s address', href: href(size.id, 'to') }
          : { label: 'Our return address', href: href(size.id, 'from') },
    },
  })
  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  })
}
