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
  ): Promise<{ error?: string; ok?: boolean }> {
    const res = await createReturnAction(fd)
    if (res.error) {
      const errors = t.pos.errors as Record<string, string>
      const storeCreditErrors = t.storeCredit.errors as Record<string, string>
      return {
        error: (errors[res.error] ?? storeCreditErrors[res.error] ?? errors.generic).replace(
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
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href={layawayId ? `/pos/layaways/${layawayId}` : `/pos/sales/${sale.id}`}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {layawayId ? t.pos.return.backToLayaway : t.pos.return.backToSale}
        </Link>
        <h1 className="text-lg font-semibold text-foreground">
          {t.pos.return.new}
        </h1>
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="text-xs uppercase tracking-wide text-muted">
          {t.pos.return.saleLookup}
        </div>
        <div className="mt-1 font-mono text-base font-semibold text-foreground">
          {sale.sale_number}
        </div>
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
