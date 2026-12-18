'use client'

import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { WordsEditor } from '../words-editor'

export default function NewCampaignContent({ storeName, rate }: { storeName: string; rate: string | null }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {c.title}
      </Link>
      <h1 className="font-display text-2xl font-bold text-navy">{c.newCampaign}</h1>
      <WordsEditor id={null} initial={{ name: '', bodyEn: '', bodyEs: '' }} storeName={storeName} rate={rate} />
    </div>
  )
}
