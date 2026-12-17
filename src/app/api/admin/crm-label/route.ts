import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { getDictionary } from '@/lib/i18n/config'
import { missingAddress, recipientLines } from '@/lib/crm/letters'
import { DEFAULT_LABEL_SIZE, LABEL_SIZES, addressLabelHtml, labelSize, returnAddressLines, type LabelSizeId } from '@/lib/crm/label-html'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/crm-label?letter=<id> | ?lead=<id> | (neither, who=from)
 * [&size=…] [&who=to|from] — a mailing label (Eddy, 2026-12-17): a page the
 * size of the label (or a #10 envelope) for the browser's print dialog.
 * `letter` = the recipient as stamped on that letter (what was mailed);
 * `lead` = the prospect's address as it is now; neither + `who=from` = Sol's
 * own return address alone (the button on Admin > Contact). Superadmin only;
 * platform tables have no policy (service role after the check). Reading it
 * changes nothing. The bar's words are in the reader's language.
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
  const { data: me } = await admin.from('profiles').select('language').eq('id', ctx.userId).maybeSingle()
  const ui = getDictionary(me?.language === 'es' ? 'es' : 'en').crm.letters.printPage

  let to: string[] | null = null
  if (letterId && uuid.test(letterId)) {
    const { data, error } = await admin.from('crm_letters').select('recipient').eq('id', letterId).is('deleted_at', null).maybeSingle()
    if (error) return new NextResponse('error', { status: 500 })
    to = data?.recipient ?? null
  } else if (leadId && uuid.test(leadId)) {
    const { data, error } = await admin
      .from('crm_leads')
      .select('company_name, contact_name, address, city, state, zip')
      .eq('id', leadId)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) return new NextResponse('error', { status: 500 })
    if (data && missingAddress(data).length > 0) return new NextResponse(ui.noAddress, { status: 409 })
    to = data ? recipientLines(data) : null
  }
  // No prospect: Sol's OWN address label alone (the button on Admin > Contact).
  const ownOnly = !letterId && !leadId && which === 'from'
  if (!ownOnly && (!to || to.length === 0)) return new NextResponse('Not found', { status: 404 })

  const contact = await getPlatformContact()
  const from = returnAddressLines(contact.company || 'Sol Jewelry Suite', contact.address)
  if (ownOnly && from.length < 2) return new NextResponse(ui.noOwnAddress, { status: 409 })
  const base = letterId ? `letter=${letterId}&` : leadId ? `lead=${leadId}&` : ''
  const href = (s: string, w: string) => `/api/admin/crm-label?${base}size=${s}&who=${w}`

  const html = addressLabelHtml({
    size,
    to: to ?? [],
    from,
    which,
    title: which === 'from' || !to ? ui.returnTitle : ui.labelTitle.replace('{name}', to[0]),
    ui: { print: ui.print, hint: ui.labelHint },
    links: {
      sizes: LABEL_SIZES.map((s) => ({ id: s.id, name: ui.sizes[s.id as LabelSizeId], href: href(s.id, which) })),
      other: ownOnly
        ? null
        : which === 'from'
          ? { label: ui.theirAddress, href: href(size.id, 'to') }
          : { label: ui.ourAddress, href: href(size.id, 'from') },
    },
  })
  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  })
}
