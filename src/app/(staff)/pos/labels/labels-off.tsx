'use client'

import { useI18n } from '@/lib/i18n/context'

/** The store's switch is off (Admin > Tenants > Modules). */
export function LabelsOff() {
  const { t } = useI18n()
  return (
    <div className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-text-secondary">
      <h1 className="font-display text-2xl font-bold text-foreground">{t.shippingLabels.title}</h1>
      <p className="mt-2">{t.shippingLabels.errors.not_enabled}</p>
    </div>
  )
}
