import Link from 'next/link'
import { getDictionary } from '@/lib/i18n/config'
import { detectLanguageFromHeaders } from '@/lib/i18n/server'
import { legalBlocks, type LegalDocKey, type LegalLang } from '@/lib/legal/content'
import { getLegalContent } from '@/lib/legal/server'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { phoneDigits, whatsappLink } from '@/lib/platform/contact'

/**
 * The public /terms and /privacy pages (patches/0173). Language: ?lang=en|es,
 * else the browser's Accept-Language; a link switches to the other one.
 * Text from /admin/legal-pages, contact block from /admin/contact.
 */
export async function pickLegalLang(param: string | string[] | undefined): Promise<LegalLang> {
  if (param === 'es' || param === 'en') return param
  return detectLanguageFromHeaders()
}

export async function LegalPage({ doc, lang }: { doc: LegalDocKey; lang: LegalLang }) {
  const [{ content, updatedAt }, contact] = await Promise.all([getLegalContent(), getPlatformContact()])
  const d = content[lang][doc]
  const t = getDictionary(lang).legalPublic
  const other: LegalLang = lang === 'en' ? 'es' : 'en'
  const otherDoc: LegalDocKey = doc === 'terms' ? 'privacy' : 'terms'
  const wa = contact.whatsapp ? whatsappLink(contact.whatsapp) : null
  const dateText = updatedAt
    ? new Date(updatedAt).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : null

  return (
    <div lang={lang} className="min-h-screen bg-card">
      <main className="mx-auto max-w-3xl px-6 py-14">
        <div className="mb-8 flex items-center justify-between gap-3 text-sm">
          <Link href="/" className="font-display text-xl font-bold text-navy">Sol Jewelry Suite</Link>
          <Link href={`/${doc}?lang=${other}`} className="font-semibold text-blue hover:underline" hrefLang={other}>
            {t.language}
          </Link>
        </div>

        <h1 className="mb-2 font-display text-4xl font-bold text-navy">{d.title}</h1>
        <p className="mb-10 text-sm text-text-secondary">
          {[contact.company || null, dateText ? t.updated.replace('{date}', dateText) : null].filter(Boolean).join(' · ')}
        </p>

        {d.intro ? <p className="mb-10 leading-relaxed text-text-secondary">{d.intro}</p> : null}

        {d.sections.map((s, i) => (
          <section key={i} className="mb-9">
            {s.heading ? <h2 className="mb-3 font-display text-xl font-bold text-navy">{s.heading}</h2> : null}
            <div className="space-y-3 leading-relaxed text-text-secondary">
              {legalBlocks(s.body).map((b, j) =>
                b.kind === 'p' ? (
                  <p key={j}>{b.text}</p>
                ) : (
                  <ul key={j} className="list-disc space-y-1.5 pl-6">
                    {b.items.map((it, k) => (
                      <li key={k}>{it}</li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          </section>
        ))}

        {contact.email || contact.phone || contact.address ? (
          <section className="mb-9">
            <h2 className="mb-3 font-display text-xl font-bold text-navy">{t.contactTitle}</h2>
            <div className="space-y-1 leading-relaxed text-text-secondary">
              <p>
                {t.contactLine}{' '}
                {contact.email ? (
                  <a className="text-blue underline" href={`mailto:${contact.email}`}>{contact.email}</a>
                ) : null}
                {contact.phone ? (
                  <>
                    {contact.email ? ' · ' : ''}
                    <a className="text-blue underline" href={`tel:${phoneDigits(contact.phone)}`}>{contact.phone}</a>
                  </>
                ) : null}
                {wa ? (
                  <>
                    {' · '}
                    <a className="text-blue underline" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  </>
                ) : null}
              </p>
              {contact.company && contact.address ? (
                <p>{t.writeTo.replace('{company}', contact.company).replace('{address}', contact.address)}</p>
              ) : null}
            </div>
          </section>
        ) : null}

        <p className="mt-14 flex flex-wrap gap-4 text-xs text-muted">
          <Link href="/" className="hover:text-navy">{t.back}</Link>
          <Link href={`/${otherDoc}?lang=${lang}`} className="hover:text-navy">
            {otherDoc === 'terms' ? t.terms : t.privacy}
          </Link>
        </p>
      </main>
    </div>
  )
}
