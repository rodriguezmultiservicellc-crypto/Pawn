'use client'

import Link from 'next/link'
import { ArrowLeft, ArrowSquareOut, Printer, QrCode, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { Language } from '@/lib/i18n/config'
import { flyerHref, type FlyerLayout } from '@/lib/store/flyer'

const pill = 'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition-colors'
const on = 'border-navy bg-navy text-white'
const off = 'border-border bg-card text-foreground hover:bg-background'

/** Above the sheet, never printed: layout, flyer language, Print. The screen's own words follow the person's language. */
export default function FlyerToolbar({ layout, lang, storeUrl }: { layout: FlyerLayout; lang: Language; storeUrl: string }) {
  const { t } = useI18n()
  const f = t.storeFlyer
  return (
    <div className="mx-auto mb-5 max-w-4xl space-y-3 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm font-semibold text-blue hover:text-blue-2">
          <ArrowLeft size={16} /> {f.back}
        </Link>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-navy">
          <QrCode size={24} className="text-gold" /> {f.title}
        </h1>
        <a
          href={storeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-blue hover:text-blue-2"
        >
          {f.viewStore} <ArrowSquareOut size={14} />
        </a>
      </div>
      <p className="text-sm text-muted">{f.subtitle}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={flyerHref('portrait', lang)} className={`${pill} ${layout === 'portrait' ? on : off}`}>
          {f.portrait}
        </Link>
        <Link href={flyerHref('landscape', lang)} className={`${pill} ${layout === 'landscape' ? on : off}`}>
          {f.landscape}
        </Link>
        <span className="ml-3 text-sm font-semibold text-foreground">{f.language}</span>
        {(['en', 'es'] as const).map((l) => (
          <Link key={l} href={flyerHref(layout, l)} className={`${pill} ${lang === l ? on : off}`}>
            {l === 'en' ? 'English' : 'Español'}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
        >
          <Printer size={16} /> {f.print}
        </button>
      </div>
      <p className="text-xs text-muted">{f.printHelp}</p>
    </div>
  )
}

/** The online store is not open to the public: say what to turn on. */
export function FlyerUnavailable({ reason }: { reason: 'no_retail' | 'no_slug' | 'landing_off' | 'catalog_off' }) {
  const { t } = useI18n()
  const f = t.storeFlyer
  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-xl border border-warning/30 bg-warning/5 p-5">
      <h1 className="flex items-center gap-2 font-display text-xl font-bold text-navy">
        <Warning size={20} className="text-warning" /> {f.unavailable.title}
      </h1>
      <p className="text-sm text-foreground">{f.unavailable[reason]}</p>
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm font-semibold text-blue hover:text-blue-2">
          <ArrowLeft size={16} /> {f.back}
        </Link>
        {reason !== 'no_retail' ? (
          <Link href="/settings/general" className="text-sm font-semibold text-blue hover:text-blue-2">
            {f.openSettings}
          </Link>
        ) : null}
      </div>
    </div>
  )
}
