'use client'

import { useI18n } from '@/lib/i18n/context'
import type { LabelError } from '@/lib/shipping/labels'

/** A label action's refusal in the reader's words; an address reason is added as EasyPost gave it. */
export function useLabelError() {
  const { t } = useI18n()
  return (r: { error: LabelError; detail?: string }) => {
    const words = t.shippingLabels.errors[r.error] ?? t.shippingLabels.errors.failed
    if (r.detail && (r.error === 'invalid_to' || r.error === 'invalid_from' || r.error === 'bought_not_saved')) {
      return `${words} (${r.detail})`
    }
    return words
  }
}
