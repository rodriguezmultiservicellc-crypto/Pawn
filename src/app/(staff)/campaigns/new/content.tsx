'use client'

import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fromTemplate, starterTemplates, type CampaignTemplate } from '@/lib/campaigns/templates'
import { WordsEditor } from '../words-editor'

export default function NewCampaignContent({
  storeName,
  rate,
  ownTemplates,
  templateId,
}: {
  storeName: string
  rate: string | null
  ownTemplates: CampaignTemplate[] | null
  templateId: string | null
}) {
  const { t, lang } = useI18n()
  const c = t.textCampaigns
  const start = templateId ? [...(ownTemplates ?? []), ...starterTemplates(lang)].find((x) => x.id === templateId) : undefined
  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {c.title}
      </Link>
      <h1 className="font-display text-2xl font-bold text-navy">{c.newCampaign}</h1>
      <WordsEditor
        id={null}
        initial={start ? fromTemplate(start) : { name: '', bodyEn: '', bodyEs: '' }}
        storeName={storeName}
        rate={rate}
        ownTemplates={ownTemplates}
      />
    </div>
  )
}
