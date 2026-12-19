'use client'

import { useI18n } from '@/lib/i18n/context'

/** A refusal of a repair-partner action (patches/0334) → words for the screen. */
export function usePartnerError(): (code: string) => string {
  const { t } = useI18n()
  return (code) => (t.repairPartners.errors as Record<string, string>)[code] ?? t.repairPartners.errors.failed
}
