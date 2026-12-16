'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Heart } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'

const PAGE = '/clienteling/website-wishes'

/**
 * Website wishes waiting for a customer (patches/0277; Eddy, 2026-12-16: "I
 * didn't know I got this, no message or banner"). On every staff page for a
 * person with the Sales CRM (switch + 'clienteling.use'), while any wish is
 * open; it goes away when each one is put on a customer or dismissed. Not on
 * the Website wishes page itself.
 */
export function WebsiteWishesBanner({ count }: { count: number }) {
  const { t } = useI18n()
  const pathname = usePathname()
  if (count <= 0 || pathname === PAGE) return null
  const b = t.clienteling.websiteWishes.banner
  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-info/40 bg-info/10 p-4 print:hidden" role="status">
      <Heart size={18} weight="fill" className="shrink-0 text-danger" />
      <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">
        {count === 1 ? b.one : b.many.replace('{n}', String(count))}
      </p>
      <Link
        href={PAGE}
        className="shrink-0 rounded-lg bg-info px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90"
      >
        {b.open}
      </Link>
    </div>
  )
}
