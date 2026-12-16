'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowSquareOut, Copy } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PortalSettingsView } from '@/lib/portal/settings-server'

export default function CustomerPortalContent({ view }: { view: PortalSettingsView }) {
  const { t } = useI18n()
  const p = t.portal.settings
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {t.settingsHub.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{p.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{p.subtitle}</p>
      </div>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-semibold text-foreground">{p.linkTitle}</h2>
        {!view.access.link ? (
          <p className="text-sm text-muted">{p.linkNotInPlan}</p>
        ) : !view.linkUrl ? (
          <p className="text-sm text-warning">{p.noPublicAddress}</p>
        ) : (
          <>
            <p className="text-sm text-text-secondary">{p.linkHelp}</p>
            <CopyLine value={view.linkUrl} />
          </>
        )}
      </section>
    </div>
  )
}

/** One address with Copy and Open. */
export function CopyLine({ value }: { value: string }) {
  const { t } = useI18n()
  const p = t.portal.settings
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
        className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm text-foreground hover:bg-background"
      >
        <Copy size={14} weight="bold" /> {copied ? p.copied : p.copy}
      </button>
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm text-blue hover:bg-background"
      >
        <ArrowSquareOut size={14} weight="bold" /> {p.open}
      </a>
    </div>
  )
}
