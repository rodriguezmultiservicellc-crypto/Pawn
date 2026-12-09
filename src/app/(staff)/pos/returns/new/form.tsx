'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  ReturnPicker,
  type ReturnPickerSaleItem,
} from '@/components/pos/ReturnPicker'
import { isReturnableSaleStatus } from '@/lib/pos/returns'
import { createReturnAction } from './actions'
import type { SaleStatus } from '@/types/database-aliases'

export type NewReturnSale = {
  id: string
  sale_number: string
  status: SaleStatus
  subtotal: number
  discount_amount: number
  tax_amount: number
  total: number
  paid_total: number
  returned_total: number
}

export default function NewReturnForm({
  sale,
  items,
  storeCreditEnabled = false,
  hasCustomer = false,
  preselect = [],
  layawayId = null,
}: {
  /** Lines picked before arriving (the layaway page): pre-filled. */
  preselect?: string[]
  /** Came from this layaway: back and done go there. */
  layawayId?: string | null
  sale: NewReturnSale
  items: ReturnPickerSaleItem[]
  storeCreditEnabled?: boolean
  hasCustomer?: boolean
}) {
  const { t } = useI18n()
  const router = useRouter()

  async function onSubmit(
    fd: FormData,
  ): Promise<{ error?: string; ok?: boolean; cardAvailable?: number }> {
    const res = await createReturnAction(fd)
    // Stripe can give back only part of it: the picker splits the rest.
    if (res.error === 'cardRefundShort' && res.cardAvailable != null) return { cardAvailable: res.cardAvailable }
    if (res.error) {
      const errors = t.pos.errors as Record<string, string>
      const storeCreditErrors = t.storeCredit.errors as Record<string, string>
      const returnErrors = t.pos.return.errors as Record<string, string>
      return {
        error: (errors[res.error] ?? storeCreditErrors[res.error] ?? returnErrors[res.error] ?? errors.generic).replace(
          '{detail}',
          res.detail ?? '',
        ),
      }
    }
    if (layawayId) router.push(`/pos/layaways/${layawayId}`)
    else if (res.redirectTo) router.push(res.redirectTo)
    return { ok: true }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={layawayId ? `/pos/layaways/${layawayId}` : `/pos/sales/${sale.id}`}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {layawayId ? t.pos.return.backToLayaway : t.pos.return.backToSale}
        </Link>
        {/* One line, like New sale: no big header cards (Eddy, 2026-12-09). */}
        <h1 className="text-base font-semibold text-foreground">
          {t.pos.return.new}
          <span className="font-normal text-text-secondary"> · {t.pos.return.saleLookup} </span>
          <span className="font-mono">{sale.sale_number}</span>
        </h1>
      </div>

      {isReturnableSaleStatus(sale.status) ? (
        <ReturnPicker
          saleId={sale.id}
          sale={sale}
          saleItems={items}
          onSubmit={onSubmit}
          storeCreditEnabled={storeCreditEnabled}
          hasCustomer={hasCustomer}
          preselect={preselect}
        />
      ) : (
        <div className="rounded-md border border-border bg-background/40 p-6 text-center text-sm text-muted">
          {t.pos.errors.saleNotReturnable}
        </div>
      )}
    </div>
  )
}
