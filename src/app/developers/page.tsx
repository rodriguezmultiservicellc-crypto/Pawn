import type { Metadata } from 'next'
import { DeveloperDocs } from '@/components/developers/DeveloperDocs'
import { pickLegalLang } from '@/components/legal/LegalPage'
import { buildDeveloperDoc } from '@/lib/developers/doc'
import { getDictionary } from '@/lib/i18n/config'

export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<{ lang?: string | string[] }> }

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const lang = await pickLegalLang((await searchParams).lang)
  const d = getDictionary(lang).developers
  return {
    title: d.metaTitle,
    description: d.metaDescription,
    alternates: { languages: { en: '/developers?lang=en', es: '/developers?lang=es' } },
  }
}

/**
 * Public developer documentation of the Storefront API (CLAUDE.md rule 69;
 * Eddy, 2026-12-16). No sign-in (proxy PUBLIC_PATHS). EN + ES: ?lang=, else
 * the browser's language, like /terms. Everything on it comes from
 * buildDeveloperDoc(), checked against the API's code by doc.test.ts.
 */
export default async function DevelopersPage({ searchParams }: Props) {
  const lang = await pickLegalLang((await searchParams).lang)
  return <DeveloperDocs doc={buildDeveloperDoc(lang)} />
}
