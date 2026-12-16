import type { Metadata } from 'next'
import Link from 'next/link'
import { pickLegalLang } from '@/components/legal/LegalPage'
import { DOCS_API_BASE } from '@/lib/developers/doc'
import { getDictionary } from '@/lib/i18n/config'
import { SANDBOX_LIMITS, sandboxCode } from '@/lib/storefront/sandbox'
import SandboxForm from './form'

export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<{ lang?: string | string[]; code?: string | string[] }> }

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const lang = await pickLegalLang((await searchParams).lang)
  return { title: getDictionary(lang).developers.sandboxForm.metaTitle, robots: { index: false } }
}

/**
 * /developers/sandbox — get a Storefront API sandbox token (patches/0267).
 * Public (proxy PUBLIC_PATHS: /developers). With ?code= (the emailed link) it
 * shows the button that reveals the token — never on load, so a mail
 * scanner opening the link cannot use it up.
 */
export default async function SandboxPage({ searchParams }: Props) {
  const sp = await searchParams
  const lang = await pickLegalLang(sp.lang)
  const t = getDictionary(lang).developers
  const code = sandboxCode(Array.isArray(sp.code) ? sp.code[0] : sp.code)
  const other = lang === 'en' ? 'es' : 'en'
  return (
    <div lang={lang} className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-6 py-4 text-sm">
          <Link href={`/developers?lang=${lang}`} className="font-semibold text-navy hover:underline">
            {t.sandboxForm.back}
          </Link>
          <Link href={`/developers/sandbox?lang=${other}`} hrefLang={other} className="font-semibold text-blue hover:underline">
            {t.language}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
        <div>
          <h1 className="font-display text-3xl font-bold text-navy">{code ? t.sandboxForm.claimTitle : t.sandboxForm.title}</h1>
          <p className="mt-2 text-text-secondary">{code ? t.sandboxForm.claimIntro : t.sandboxForm.intro}</p>
        </div>
        <SandboxForm
          lang={lang}
          code={code}
          strings={t.sandboxForm}
          apiBase={DOCS_API_BASE}
          minutes={SANDBOX_LIMITS.linkMinutes}
        />
      </main>
    </div>
  )
}
