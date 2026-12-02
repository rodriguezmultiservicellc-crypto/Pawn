import type { Metadata } from 'next'
import { LegalPage, pickLegalLang } from '@/components/legal/LegalPage'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Privacy Policy · Política de privacidad — Sol Pawn',
  description: 'How Sol Pawn handles your information. Cómo maneja Sol Pawn su información.',
}

/** Public Privacy Policy (patches/0173), edited at /admin/legal-pages. */
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ lang?: string | string[] }> }) {
  const lang = await pickLegalLang((await searchParams).lang)
  return <LegalPage doc="privacy" lang={lang} />
}
