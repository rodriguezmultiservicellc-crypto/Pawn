'use client'

import Link from 'next/link'
import { ArrowLeft, Handshake } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS } from '@/lib/ui/ledger'

/** The Sales CRM page's header: back to the customer, their name, the page title. */
export default function SalesCrmFrame({
  customerId,
  customerName,
  children,
}: {
  customerId: string
  customerName: string
  /** The CRM panel, rendered on the server. */
  children: React.ReactNode
}) {
  const { t } = useI18n()
  const c = t.clienteling
  return (
    <div className="space-y-6">
      <div className="flex min-w-0 items-center gap-4">
        <Link
          href={`/customers/${customerId}`}
          title={c.backToCustomer}
          aria-label={c.backToCustomer}
          className={`text-muted transition-colors hover:text-foreground ${FOCUS}`}
        >
          <ArrowLeft size={20} weight="bold" />
        </Link>
        <div className="min-w-0">
          <Link href={`/customers/${customerId}`} className="text-sm font-semibold text-blue hover:underline">
            {customerName}
          </Link>
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold text-navy">
            <Handshake size={26} weight="bold" />
            {c.tab}
          </h1>
        </div>
      </div>
      <div className="max-w-4xl">{children}</div>
    </div>
  )
}
