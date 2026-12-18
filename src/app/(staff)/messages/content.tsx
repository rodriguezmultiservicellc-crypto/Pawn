'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, PaperPlaneRight } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { INBOX_TABS, REPLY_MAX, formatPhoneKey, inboxHref, type InboxTab } from '@/lib/inbox/text-inbox'
import type { InboxConversation, InboxThread } from '@/lib/inbox/server'
import { sendInboxReplyAction } from './actions'

/** How often an open inbox asks for new texts. */
const REFRESH_MS = 20_000

/** The Text inbox (patches/0296): conversations on the left, the open one on the right. */
export default function TextInboxContent({
  enabled,
  isOwner,
  threads,
  conversation,
  openKey,
  tab,
  counts,
  showTabs,
}: {
  enabled: boolean
  isOwner: boolean
  /** null = could not be read. */
  threads: InboxThread[] | null
  conversation: InboxConversation | null
  openKey: string | null
  /** All / Texts / WhatsApp (?c=). */
  tab: InboxTab
  counts: Record<InboxTab, number>
  /** Tabs only once the store has WhatsApp (or WhatsApp conversations). */
  showTabs: boolean
}) {
  const { t } = useI18n()
  const x = t.textInbox
  const router = useRouter()

  // New texts come in while the page is open.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, REFRESH_MS)
    return () => window.clearInterval(id)
  }, [router])

  const nameOf = (th: { customers: Array<{ name: string }>; phoneKey: string }) =>
    th.customers.length > 0 ? th.customers.map((c) => c.name).join(' / ') : formatPhoneKey(th.phoneKey)

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{x.subtitle}</p>
      </header>

      {!enabled ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
          <p className="font-semibold">{x.offTitle}</p>
          <p className="mt-1">{isOwner ? x.offOwner : x.offStaff}</p>
          {isOwner ? (
            <Link href="/settings/communications" className="mt-2 inline-block font-semibold text-blue hover:underline">
              {x.openSettings}
            </Link>
          ) : null}
        </div>
      ) : null}

      {showTabs ? (
        <nav className="flex flex-wrap gap-2" aria-label={x.tabsLabel}>
          {INBOX_TABS.map((k) => (
            <Link
              key={k}
              href={inboxHref(k, openKey)}
              aria-current={tab === k ? 'page' : undefined}
              className={`rounded-xl border px-4 py-1.5 text-sm font-semibold ${
                tab === k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
              }`}
            >
              {x.tabs[k]} <span className={tab === k ? 'text-white/70' : 'text-muted'}>{counts[k]}</span>
            </Link>
          ))}
        </nav>
      ) : null}

      {threads === null ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger">{x.readFailed}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <aside className={`rounded-xl border border-border bg-card ${openKey ? 'hidden lg:block' : ''}`} aria-label={x.conversations}>
            {threads.length === 0 ? <p className="p-4 text-sm text-muted">{tab === 'whatsapp' ? x.noneWhatsapp : tab === 'sms' ? x.noneSms : x.none}</p> : null}
            <ul className="divide-y divide-border">
              {threads.map((th) => (
                <li key={th.phoneKey}>
                  <Link
                    href={inboxHref(tab, th.phoneKey)}
                    className={`block px-4 py-3 hover:bg-background ${openKey === th.phoneKey ? 'bg-background' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`truncate text-sm ${th.unread > 0 ? 'font-bold text-foreground' : 'font-semibold text-foreground'}`}>
                        {nameOf(th)}
                      </span>
                      {th.unread > 0 ? (
                        <span className="ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-navy" aria-label={x.unread.replace('{n}', String(th.unread))}>
                          {th.unread}
                        </span>
                      ) : null}
                    </div>
                    {th.customers.length > 0 ? <div className="font-mono text-xs text-muted">{formatPhoneKey(th.phoneKey)}</div> : null}
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {th.lastChannel === 'whatsapp' ? `${x.whatsappTag} · ` : ''}
                      {th.lastDirection === 'out' ? `${x.you}: ` : ''}
                      {th.lastBody}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>

          <section className={`lg:col-span-2 ${openKey ? '' : 'hidden lg:block'}`}>
            {conversation ? (
              <Conversation key={`${tab}-${conversation.phoneKey}`} conversation={conversation} name={nameOf(conversation)} tab={tab} />
            ) : (
              <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted">{openKey ? x.readFailed : x.pick}</div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function Conversation({ conversation, name, tab }: { conversation: InboxConversation; name: string; tab: InboxTab }) {
  const { t } = useI18n()
  const x = t.textInbox
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [text, setText] = useState('')
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const count = conversation.lines.length

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [count])

  const send = () => {
    const body = text.trim()
    if (!body) return
    setError(null)
    start(async () => {
      const r = await sendInboxReplyAction(conversation.phoneKey, body, tab)
      if (r.ok) setText('')
      else setError(x.errors[r.error])
      router.refresh()
    })
  }

  const kinds = t.comms.kindLabels as Record<string, string>
  return (
    <div className="flex h-[70vh] flex-col rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <Link href={inboxHref(tab)} className="text-muted hover:text-foreground lg:hidden" aria-label={x.back}>
          <ArrowLeft size={18} />
        </Link>
        <div>
          <div className="text-sm font-semibold text-foreground">{name}</div>
          <div className="font-mono text-xs text-muted">{formatPhoneKey(conversation.phoneKey)}</div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {conversation.customers.map((c) => (
            <Link key={c.id} href={`/customers/${c.id}`} className="rounded-xl border border-border px-3 py-1 text-xs font-semibold text-blue hover:bg-background">
              {x.openCustomer.replace('{name}', c.name)}
            </Link>
          ))}
        </div>
      </div>
      {conversation.customers.length === 0 ? <p className="border-b border-border bg-background px-4 py-2 text-xs text-muted">{x.notACustomer}</p> : null}
      {conversation.customers.length > 1 ? <p className="border-b border-border bg-background px-4 py-2 text-xs text-muted">{x.sharedPhone}</p> : null}

      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {conversation.lines.map((l) => (
          <div key={`${l.direction}-${l.id}`} className={`flex ${l.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${l.direction === 'out' ? 'bg-navy text-white' : 'bg-background text-foreground'}`}>
              <p className="whitespace-pre-wrap break-words">{l.body || (l.media > 0 ? '' : '—')}</p>
              {l.media > 0 ? <p className="mt-1 text-xs italic opacity-80">{x.pictures.replace('{n}', String(l.media))}</p> : null}
              <p className={`mt-1 text-[11px] ${l.direction === 'out' ? 'text-white/70' : 'text-muted'}`}>
                {shortDateTime(l.at, timeZone)}
                {l.channel === 'whatsapp' ? ` · ${x.whatsappTag}` : ''}
                {l.direction === 'out' && l.kind && l.kind !== 'inbox_reply' ? ` · ${kinds[l.kind] ?? x.automatic}` : ''}
                {l.direction === 'out' && (l.status === 'failed' || l.status === 'opted_out') ? ` · ${x.notSent}` : ''}
              </p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>

      <div className="border-t border-border p-3">
        {tab === 'whatsapp' && conversation.replyOn !== 'whatsapp' ? (
          <p className="text-sm text-foreground">
            {x.whatsappClosed}{' '}
            <Link href={inboxHref('sms', conversation.phoneKey)} className="font-semibold text-blue hover:underline">
              {x.tabs.sms}
            </Link>
          </p>
        ) : conversation.reply.ok ? (
          <>
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                maxLength={REPLY_MAX}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send()
                }}
                placeholder={x.replyPlaceholder}
                aria-label={x.reply}
                className="min-h-[2.75rem] flex-1 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none"
              />
              <button
                type="button"
                disabled={pending || text.trim() === ''}
                onClick={send}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
              >
                <PaperPlaneRight size={16} weight="fill" /> {pending ? x.sending : x.send}
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              {tab === 'whatsapp'
                ? x.replyOnWhatsappTab
                : tab === 'all' && conversation.replyOn === 'whatsapp'
                  ? x.replyOnWhatsapp
                  : conversation.reply.footer
                    ? x.footerNote
                    : x.consentNote}
            </p>
          </>
        ) : (
          <p className="text-sm text-foreground">{x.cannotReply[conversation.reply.reason]}</p>
        )}
        {error ? <p role="alert" className="mt-1 text-sm text-danger">{error}</p> : null}
      </div>
    </div>
  )
}
