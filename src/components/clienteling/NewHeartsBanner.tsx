'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Heart } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { NewHeart } from '@/lib/clienteling/website-wishes-server'
import { markHeartsSeenAction } from '@/app/(staff)/clienteling/website-wishes-actions'

/**
 * A customer saved a piece on the website / online store (patches/0281; Eddy,
 * 2026-12-16: "notify me right away"). On every staff page for a person with
 * the Sales CRM until they press Got it; each line opens that customer's
 * Sales CRM. Shoppers not on file yet are WebsiteWishesBanner's.
 */
export function NewHeartsBanner({ hearts }: { hearts: { total: number; rows: NewHeart[] } | null }) {
  const { t } = useI18n()
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  const [pending, start] = useTransition()
  if (!hearts || hearts.total === 0 || hidden) return null
  const h = t.clienteling.websiteWishes.hearts
  const rest = hearts.total - hearts.rows.length
  const gotIt = () =>
    start(async () => {
      const r = await markHeartsSeenAction()
      if (r.ok) {
        setHidden(true)
        router.refresh()
      }
    })
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-info/40 bg-info/10 p-4 print:hidden" role="status">
      <Heart size={18} weight="fill" className="mt-0.5 shrink-0 text-danger" />
      <ul className="min-w-0 flex-1 space-y-1 text-sm text-foreground">
        {hearts.rows.map((r) => (
          <li key={r.wishId} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">
              {(r.fromStore ? h.oneStore : h.oneSite).replace('{customer}', r.customerName).replace('{piece}', r.description)}
            </span>
            <Link href={`/customers/${r.customerId}/sales-crm`} className="text-blue hover:underline">
              {h.open}
            </Link>
          </li>
        ))}
        {rest > 0 ? <li className="text-xs text-muted">{h.more.replace('{n}', String(rest))}</li> : null}
      </ul>
      <button
        type="button"
        disabled={pending}
        onClick={gotIt}
        className="shrink-0 rounded-lg bg-info px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
      >
        {h.gotIt}
      </button>
    </div>
  )
}
