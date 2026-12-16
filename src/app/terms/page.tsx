import type { Metadata } from 'next'
import { LegalPage, pickLegalLang } from '@/components/legal/LegalPage'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Terms of Service · Términos de servicio — Sol Jewelry Suite',
  description: 'The terms for using Sol Jewelry Suite. Los términos de uso de Sol Jewelry Suite.',
}

/** Public Terms of Service (patches/0173), edited at /admin/legal-pages. */
export default async function TermsPage({ searchParams }: { searchParams: Promise<{ lang?: string | string[] }> }) {
  const lang = await pickLegalLang((await searchParams).lang)
  return <LegalPage doc="terms" lang={lang} />
}
