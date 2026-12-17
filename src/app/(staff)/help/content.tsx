'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CaretRight, Lifebuoy, PaperPlaneTilt, Sparkle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate, shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { hasUnseenWhatsNew, latestWhatsNewId, unseenWhatsNewIds, type WhatsNewEntry } from '@/lib/help/whats-new'
import {
  STATUS_CHIP,
  SUBJECT_MAX,
  BODY_MAX,
  TICKET_CATEGORIES,
  TICKET_SEVERITIES,
  ticketRef,
  type TicketCategory,
  type TicketSeverity,
  type TicketStatus,
} from '@/lib/help/tickets'
import { ScreenshotPicker, uploadScreenshots } from '@/components/help/ScreenshotPicker'
import { FOCUS, INPUT, LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { clearPendingReport, peekPendingReport } from '@/lib/help/pending-report'
import { attachMyTicketAction, fileTicketAction, markWhatsNewSeenAction } from './actions'

type Tab = 'new' | 'report'
type MyTicket = {
  id: string
  ref: number
  subject: string
  status: TicketStatus
  created_at: string
  reporter_unread: boolean
}

export default function HelpContent({
  initialTab,
  seen,
  canReport,
  tickets,
  version,
  builtAt,
  entries,
}: {
  initialTab: Tab
  /** What this store sees: the code's list plus admin updates pushed to stores. */
  entries: WhatsNewEntry[]
  seen: string | null
  canReport: boolean
  tickets: MyTicket[]
  version: string
  builtAt: string | null
}) {
  const { t, lang } = useI18n()
  const h = t.help
  const timeZone = useShopTimeZone()
  const [tab, setTab] = useState<Tab>(initialTab)
  // What was new when the page opened keeps its badge for this visit.
  const [fresh] = useState(() => unseenWhatsNewIds(seen, entries))

  useEffect(() => {
    if (tab === 'new' && hasUnseenWhatsNew(seen, entries)) void markWhatsNewSeenAction(latestWhatsNewId(entries))
  }, [tab, seen, entries])

  const tabBtn = (id: Tab, label: string) => (
    <button
      type="button"
      onClick={() => {
        setTab(id)
        window.history.replaceState(null, '', id === 'report' ? '/help?tab=report' : '/help')
      }}
      aria-current={tab === id ? 'page' : undefined}
      className={`inline-flex h-10 items-center rounded-md px-4 text-sm font-semibold ${
        tab === id ? 'bg-navy text-white' : 'text-text-secondary hover:bg-background hover:text-foreground'
      } ${FOCUS}`}
    >
      {label}
    </button>
  )

  const shortVersion = version === 'dev' ? 'dev' : version.slice(0, 7)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-start gap-3">
        <Lifebuoy size={28} className="mt-1 text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{h.title}</h1>
          <p className="mt-1 text-sm text-muted">{h.subtitle}</p>
          <p className="mt-1 font-mono text-xs text-muted">
            {h.version.replace('{v}', shortVersion)}
            {builtAt ? ` · ${h.updated.replace('{when}', shortDateTime(builtAt, timeZone))}` : ''}
          </p>
        </div>
      </header>

      <nav className="flex flex-wrap gap-2 border-b border-border pb-2">
        {tabBtn('new', h.tabNew)}
        {tabBtn('report', h.tabReport)}
        {/* Its own page (patches/0233). */}
        <Link
          href="/help/videos"
          className={`inline-flex h-10 items-center rounded-md px-4 text-sm font-semibold text-text-secondary hover:bg-background hover:text-foreground ${FOCUS}`}
        >
          {h.tabVideos}
        </Link>
      </nav>

      {tab === 'new' ? (
        entries.length === 0 ? (
          <p className="text-sm text-muted">{h.noEntries}</p>
        ) : (
          <ul className="space-y-3">
            {entries.map((e) => {
              const txt = lang === 'es' ? e.es : e.en
              return (
                <li key={e.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <Sparkle size={16} className="shrink-0 text-gold" />
                    <h2 className="font-semibold text-foreground">{txt.title}</h2>
                    {fresh.has(e.id) ? (
                      <span className="rounded-full bg-info/10 px-2 py-0.5 text-[11px] font-semibold text-info">
                        {h.newBadge}
                      </span>
                    ) : null}
                    <span className="ml-auto shrink-0 text-xs text-muted">{shortDate(`${e.date}T12:00:00Z`, timeZone)}</span>
                  </div>
                  <p className="mt-2 text-sm text-text-secondary">{txt.body}</p>
                </li>
              )
            })}
          </ul>
        )
      ) : (
        <div className="space-y-8">
          {canReport ? <ReportForm /> : <p className="text-sm text-muted">{h.report.noPermission}</p>}
          <section>
            <h2 className={`mb-3 ${LABEL}`}>{h.report.myTickets}</h2>
            {tickets.length === 0 ? (
              <p className="text-sm text-muted">{h.report.none}</p>
            ) : (
              <ul className="space-y-2">
                {tickets.map((tk) => (
                  <li key={tk.id}>
                    <Link
                      href={`/help/tickets/${tk.id}`}
                      className={`flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 hover:border-gold ${FOCUS}`}
                    >
                      <span className="font-mono text-xs text-muted">{ticketRef(tk.ref)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{tk.subject}</p>
                        <p className="text-xs text-muted">
                          {h.report.opened.replace('{date}', shortDate(tk.created_at, timeZone))}
                        </p>
                      </div>
                      {tk.reporter_unread ? (
                        <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-navy">
                          {h.report.answered}
                        </span>
                      ) : null}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[tk.status]}`}>
                        {h.status[tk.status]}
                      </span>
                      <CaretRight size={14} className="text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function ReportForm() {
  const { t } = useI18n()
  const r = t.help.report
  const router = useRouter()
  const [pending, start] = useTransition()
  // From the assistant's chat: a question it could not answer, not a bug.
  const [category, setCategory] = useState<TicketCategory>(() => (peekPendingReport()?.description ? 'question' : 'bug'))
  const [severity, setSeverity] = useState<TicketSeverity>('normal')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState(() => peekPendingReport()?.description ?? '')
  // The header's Report a problem button may have left a screen picture and
  // the page it was pressed on (lib/help/pending-report); taken once.
  const [left] = useState(() => peekPendingReport())
  const [files, setFiles] = useState<File[]>(() => (left?.file ? [left.file] : []))
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  // The page the person came from, so we can see where it happened.
  const [pageUrl] = useState(() => left?.pageUrl ?? (typeof document !== 'undefined' ? document.referrer : ''))
  const subjectRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!peekPendingReport()) return
    clearPendingReport()
    subjectRef.current?.scrollIntoView({ block: 'center' })
    subjectRef.current?.focus()
  }, [])

  const errorText = (code: string) =>
    (t.help.errors as Record<string, string>)[code] ?? t.help.errors.generic

  function submit() {
    setError(null)
    setSent(false)
    if (!subject.trim() || !description.trim()) {
      setError(t.help.errors.validation_failed)
      return
    }
    start(async () => {
      const res = await fileTicketAction({ category, severity, subject, description, pageUrl })
      if (!res.ok) {
        setError(errorText(res.error))
        return
      }
      const failed = await uploadScreenshots(files, (fd) => attachMyTicketAction(res.id, null, fd))
      if (failed) setError(errorText(failed))
      setSubject('')
      setDescription('')
      setFiles([])
      setSent(true)
      router.refresh()
    })
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="font-semibold text-foreground">{r.title}</h2>
        <p className="mt-1 text-sm text-muted">{r.intro}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{r.category}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)} className={INPUT}>
            {TICKET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {r.categories[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{r.severity}</span>
          <select value={severity} onChange={(e) => setSeverity(e.target.value as TicketSeverity)} className={INPUT}>
            {TICKET_SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {r.severities[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className={`mb-1 block ${LABEL}`}>{r.subject}</span>
        <input
          ref={subjectRef}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={SUBJECT_MAX}
          placeholder={r.subjectPlaceholder}
          className={INPUT}
        />
      </label>
      <label className="block">
        <span className={`mb-1 block ${LABEL}`}>{r.description}</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={5}
          maxLength={BODY_MAX}
          placeholder={r.descriptionPlaceholder}
          className={`${INPUT} h-auto min-h-[120px] py-2`}
        />
      </label>
      <div>
        <span className={`mb-1 block ${LABEL}`}>{r.screenshots}</span>
        <ScreenshotPicker files={files} onChange={setFiles} disabled={pending} />
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {sent ? <p className="text-sm text-success">{r.sent}</p> : null}
      <button type="button" onClick={submit} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
        <PaperPlaneTilt size={14} weight="bold" />
        {pending ? r.submitting : r.submit}
      </button>
    </section>
  )
}
