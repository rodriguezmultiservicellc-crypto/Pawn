'use client'

import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ExportJobsPanel } from '@/components/data-export/ExportJobsPanel'
import type { ExportJob } from '@/lib/data-export/server'
import { exportDownloadAction, requestExportAction } from './actions'

export default function DataExportContent({ jobs }: { jobs: ExportJob[] }) {
  const { t } = useI18n()
  const d = t.dataExport
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {t.settingsHub.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{d.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{d.intro}</p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
        <li>{d.whatTables}</li>
        <li>{d.whatFiles}</li>
        <li>{d.whatNot}</li>
        <li>{d.whatKept}</li>
      </ul>
      <ExportJobsPanel jobs={jobs} onRequest={requestExportAction} onDownload={exportDownloadAction} />
    </div>
  )
}
