import type { Dictionary } from '@/lib/i18n/en'

/**
 * A payment type's label on screen (sale page, sale history, metal sale).
 * 'store_credit' would otherwise show as a raw enum with an underscore.
 */
export function paymentMethodLabel(method: string, t: Dictionary): string {
  switch (method) {
    case 'cash':
      return t.pos.payment.methodCash
    case 'card':
      return t.pos.payment.methodCard
    case 'check':
      return t.pos.payment.methodCheck
    case 'transfer':
      return t.pos.payment.methodTransfer
    case 'store_credit':
      return t.storeCredit.title
    case 'layaway_credit':
      return t.pos.payment.methodLayawayCredit
    default:
      return t.pos.payment.methodOther
  }
}
