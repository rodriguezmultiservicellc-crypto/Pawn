import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { letterPageHtml } from '@/lib/crm/letter-html'
import { loadPlatformLogo } from '@/lib/platform/logo-server'
import { getDictionary } from '@/lib/i18n/config'
import type { LetterLanguage } from '@/lib/crm/letters'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/crm-letter/<letter id> — the printable page of a CRM letter
 * (patches/0294): Sol's letterhead (Admin > Contact), the date and recipient
 * stamped when the letter was saved, and its words. Superadmin only; the
 * table has RLS on with no policy (service role after the check). Reading it
 * changes nothing: the Letters card stamps a print (markCrmLetterPrintedAction)
 * before it opens this page.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const ctx = await getCtx()
  if (!ctx || ctx.globalRole !== 'superadmin') return new NextResponse('Not found', { status: 404 })
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('Not found', { status: 404 })

  const [{ data: letter, error }, contact, logo, { data: me }] = await Promise.all([
    createAdminClient()
      .from('crm_letters')
      .select('title, body, language, letter_date, recipient')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle(),
    getPlatformContact(),
    // Sol's own logo (Admin > Contact); none = the app icon.
    loadPlatformLogo(),
    // The bar above the sheet is in the reader's language (the letter keeps its own).
    createAdminClient().from('profiles').select('language').eq('id', ctx.userId).maybeSingle(),
  ])
  const ui = getDictionary(me?.language === 'es' ? 'es' : 'en').crm.letters.printPage
  if (error) return new NextResponse('Could not read the letter.', { status: 500 })
  if (!letter) return new NextResponse('Not found', { status: 404 })

  const html = letterPageHtml({
    sol: {
      company: contact.company || 'Sol Jewelry Suite',
      address: contact.address,
      phone: contact.phone,
      email: contact.email,
      website: contact.website,
    },
    logoUrl: logo ?? '/icon-192.png',
    language: letter.language as LetterLanguage,
    letterDate: letter.letter_date,
    recipient: letter.recipient,
    title: letter.title,
    body: letter.body,
    ui: { print: ui.print, hint: ui.letterHint },
  })
  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  })
}
