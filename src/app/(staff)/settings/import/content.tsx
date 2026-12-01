'use client'

import Link from 'next/link'
import { ArrowLeft, ArrowRight, Database, FileCsv, Storefront } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'

type Kind = 'customers' | 'inventory' | 'sales' | 'pawnLoans'
/** href = an import wizard; null = done with Sol support (no screen yet). */
type Entry = { kind: Kind; href: string | null }
type Source = { id: 'xpawn' | 'lightspeed' | 'csv'; icon: React.ReactNode; entries: Entry[] }

export default function ImportHubContent({ hasRetail, hasPawn }: { hasRetail: boolean; hasPawn: boolean }) {
  const { t } = useI18n()
  const h = t.importHub

  const sources: Source[] = [
    {
      id: 'xpawn',
      icon: <Database size={20} />,
      entries: [
        { kind: 'customers', href: '/settings/import/customers' },
        ...(hasPawn ? [{ kind: 'pawnLoans' as const, href: null }] : []),
      ],
    },
    {
      id: 'lightspeed',
      icon: <Storefront size={20} />,
      entries: [
        { kind: 'inventory', href: '/settings/import/inventory' },
        ...(hasRetail ? [{ kind: 'sales' as const, href: '/settings/import/sales' }] : []),
      ],
    },
    {
      id: 'csv',
      icon: <FileCsv size={20} />,
      entries: [{ kind: 'customers', href: '/settings/import/customers' }],
    },
  ]

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {t.common.backToSettings}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{h.title}</h1>
        <p className="text-sm text-muted">{h.subtitle}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {sources.map((s) => (
          <section key={s.id} className="flex flex-col rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2">
              <span className="text-gold">{s.icon}</span>
              <h2 className="font-bold text-foreground">{h.sources[s.id].name}</h2>
            </div>
            <p className="mt-1 text-xs text-muted">{h.sources[s.id].desc}</p>
            <ul className="mt-3 space-y-2">
              {s.entries.map((e) => (
                <li key={e.kind}>
                  {e.href ? (
                    <Link
                      href={e.href}
                      className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground transition-all hover:-translate-y-0.5 hover:border-gold hover:shadow-lg"
                    >
                      {h.kinds[e.kind]}
                      <ArrowRight size={14} className="text-muted" />
                    </Link>
                  ) : (
                    <div className="rounded-xl border border-dashed border-border px-3 py-2 text-sm">
                      <span className="font-semibold text-foreground">{h.kinds[e.kind]}</span>
                      <span className="block text-xs text-muted">{h.byRequest}. {h.byRequestHelp}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="text-sm text-muted">{h.moreComing}</p>
    </div>
  )
}
