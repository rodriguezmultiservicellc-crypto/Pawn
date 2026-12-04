'use client'

import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/**
 * A moment printed in the shop's timezone. The zone is explicit (never the
 * machine's), so the server render and the browser give the same text and
 * there is no hydration mismatch (React #418) — no need to wait for mount.
 */
export function ClientTime({ iso }: { iso: string }) {
  const timeZone = useShopTimeZone()
  return <>{shortDateTime(iso, timeZone)}</>
}
