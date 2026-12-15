'use client'

import { useI18n } from '@/lib/i18n/context'
import { autoTitle } from '@/lib/clienteling/auto-followups'

export type TitledFollowup = { title: string; rule_key: string | null; rule_vars: Record<string, string> | null }

/**
 * A follow-up's title in the reader's language: a program-made one
 * (patches/0251) is written from its rule_vars; one a person typed shows as
 * typed. Every screen that shows a follow-up's title goes through this.
 */
export function useFollowupTitle(): (f: TitledFollowup) => string {
  const { t } = useI18n()
  const a = t.clienteling.auto
  const words = { titles: a.titles, dayMonth: a.dayMonth, dateKinds: t.clienteling.dates.kinds }
  return (f) => (f.rule_key && f.rule_vars ? (autoTitle(f.rule_key, f.rule_vars, words, t.clienteling.months) ?? f.title) : f.title)
}
