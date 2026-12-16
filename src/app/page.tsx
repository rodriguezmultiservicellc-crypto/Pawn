import type { Metadata } from 'next'
import LandingPage from '@/components/marketing/LandingPage'
import { detectLanguageFromHeaders } from '@/lib/i18n/server'
import { getPlatformContact } from '@/lib/platform/contact-server'

/**
 * Apex "/" is the public marketing landing. The proxy passes unauthenticated
 * visitors through to this page (logged-in users are role-routed to
 * /admin, /dashboard, or /portal before it renders). Tenant subdomains are
 * rewritten to /s/<slug> upstream, so this only serves the platform apex.
 */
export const metadata: Metadata = {
  title: 'Sol Jewelry Suite — Pawn, jewelry & repair shop software',
  description:
    'One system for pawn loans, repair tickets, retail POS, inventory, and compliance. Built for pawn and jewelry shops. Bilingual (EN/ES).',
  openGraph: {
    title: 'Sol Jewelry Suite — Pawn, jewelry & repair shop software',
    description:
      'One system for pawn loans, repair tickets, retail POS, inventory, and compliance. Bilingual (EN/ES).',
    siteName: 'Sol Jewelry Suite',
    type: 'website',
  },
}

/**
 * Accept-Language picks the first render's language (no client flicker);
 * the nav EN|ES toggle takes over from there. The footer's contact comes
 * from /admin/contact (patches/0173).
 */
export default async function Home() {
  const [initialLang, contact] = await Promise.all([detectLanguageFromHeaders(), getPlatformContact()])
  return <LandingPage initialLang={initialLang} contact={contact} />
}
