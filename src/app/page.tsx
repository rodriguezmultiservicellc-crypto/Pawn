import { redirect } from 'next/navigation'
import { MARKETING_SITE } from '@/lib/marketing/retired-host'

/**
 * The app's "/" for a visitor who is not signed in. Sol's marketing lives on
 * ONE site, soljewelrysuite.com (built by Tocoloro; Eddy, 2026-12-17) — the
 * old landing page here had its own prices typed in and fell behind the
 * plans, so it is gone. Signed-in people never reach this page: the proxy
 * routes them to /admin, /dashboard or /portal first.
 */
export default function Home() {
  redirect(MARKETING_SITE)
}
