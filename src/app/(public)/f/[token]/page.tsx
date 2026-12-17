import type { Metadata } from 'next'
import { isCheckinToken } from '@/lib/ffl/buyer-checkin'
import { loadPublicCheckin, type PublicCheckin } from '@/lib/ffl/buyer-checkin-server'
import BuyerCheckinContent from './content'

/**
 * /f/<code> — a firearm buyer enters their own details before the visit
 * (patches/0298). NOT the Form 4473. The code is the only key; an unknown one
 * shows a plain "does not work" page. Never indexed, never cached.
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Your details',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default async function BuyerCheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  let checkin: PublicCheckin | null = null
  if (isCheckinToken(token)) {
    try {
      checkin = await loadPublicCheckin(token)
    } catch (e) {
      console.error('[f] load', e instanceof Error ? e.message : e)
    }
  }
  return <BuyerCheckinContent token={token} checkin={checkin} />
}
