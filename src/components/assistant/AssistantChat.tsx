'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  ArrowRight,
  ChatCircleDots,
  Lifebuoy,
  NotePencil,
  PaperPlaneRight,
  ThumbsDown,
  ThumbsUp,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useCan } from '@/lib/permissions/context'
import { splitAnswer } from '@/lib/assistant/links'
import { chatIsStale, parseSavedChat, saveChat } from '@/lib/assistant/chat-session'
import { APP_ROUTES } from '@/lib/assistant/routes.generated'
import { screenText } from '@/lib/assistant/screen-read'
import { ticketRef } from '@/lib/help/tickets'
import { setPendingReport } from '@/lib/help/pending-report'
import { assistantFeedbackAction, loadAssistantChatAction } from '@/app/(staff)/assistant-actions'
import { FOCUS } from '@/lib/ui/ledger'
import { AnswerText } from './AnswerText'

/**
 * The help assistant's chat (CLAUDE.md rule 67): a button in the header and
 * a panel under it — at the top right, so it never covers the bar New sale
 * and the Return screen dock at the bottom of the window. It lives in the
 * staff layout, so the conversation stays while the person moves between
 * pages, and every question carries the page they are on.
 *
 * Asking is the streaming route /api/ai/assistant. What the assistant wrote
 * is drawn as text (AnswerText); its links become buttons only when they
 * open a real page of the app (splitAnswer).
 */

type Msg = {
  /** The saved answer's id (thumbs up / down); null until it is saved. */
  id: string | null
  role: 'user' | 'assistant'
  raw: string
  feedback: -1 | 1 | null
  /** The problem report this answer sent for the person (its card). */
  ticket?: { id: string; ref: number } | null
}
type ErrorCode = 'capped' | 'disabled' | 'busy' | 'failed' | 'forbidden'
type Status = 'thinking' | 'guides' | 'lookup' | 'screen' | null

const ERROR_CODES: ReadonlyArray<ErrorCode> = ['capped', 'disabled', 'busy', 'failed', 'forbidden']
const asError = (v: unknown): ErrorCode => (ERROR_CODES.includes(v as ErrorCode) ? (v as ErrorCode) : 'failed')

export function AssistantChat({
  tenantId,
  modules,
}: {
  tenantId: string
  modules: { has_pawn: boolean; has_repair: boolean; has_retail: boolean }
}) {
  const { t } = useI18n()
  const a = t.assistant
  const can = useCan()
  const router = useRouter()
  const pathname = usePathname()
  const storageKey = `assistant-chat:${tenantId}`

  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [status, setStatus] = useState<Status>(null)
  const [error, setError] = useState<ErrorCode | null>(null)
  const conversation = useRef<string | null>(null)
  // When this chat was last used (asked, answered, or the panel closed).
  const lastUsed = useRef<number | null>(null)
  const restored = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const busy = status !== null

  /** The chat was just used: it carries on for a while from now. */
  const touch = useCallback(() => {
    lastUsed.current = Date.now()
    if (conversation.current) {
      window.sessionStorage.setItem(storageKey, saveChat(conversation.current, lastUsed.current))
    }
  }, [storageKey])

  const closePanel = useCallback(() => {
    touch()
    setOpen(false)
  }, [touch])

  // The chat of this browser tab comes back after a reload — unless it was
  // left alone too long (chat-session.ts): then the tab starts a new one.
  useEffect(() => {
    if (!open || restored.current) return
    restored.current = true
    const saved = parseSavedChat(window.sessionStorage.getItem(storageKey))
    if (!saved || chatIsStale(saved.at, Date.now())) {
      window.sessionStorage.removeItem(storageKey)
      return
    }
    void loadAssistantChatAction(saved.id).then((rows) => {
      if (!rows) {
        window.sessionStorage.removeItem(storageKey)
        return
      }
      conversation.current = saved.id
      lastUsed.current = saved.at
      setMessages((now) =>
        now.length ? now : rows.map((r) => ({ id: r.id, role: r.role, raw: r.content, feedback: r.feedback })),
      )
    })
  }, [open, storageKey])

  // Newest words stay in view while the answer arrives.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, status, error])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closePanel])

  const patchLast = (fn: (m: Msg) => Msg) =>
    setMessages((now) => (now.length ? [...now.slice(0, -1), fn(now[now.length - 1])] : now))

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim()
      if (!question || busy) return
      setError(null)
      setInput('')
      setStatus('thinking')
      setMessages((now) => [
        ...now,
        { id: null, role: 'user', raw: question, feedback: null },
        { id: null, role: 'assistant', raw: '', feedback: null },
      ])
      // The empty answer bubble leaves when nothing came back.
      const fail = (code: ErrorCode) => {
        setMessages((now) => (now.length && now[now.length - 1].role === 'assistant' && !now[now.length - 1].raw ? now.slice(0, -1) : now))
        setError(code)
      }
      try {
        const res = await fetch('/api/ai/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // What is on the page right now goes along, read here in the browser
          // (never this panel). The assistant sees it only if it asks to.
          body: JSON.stringify({ conversationId: conversation.current, message: question, pagePath: pathname ?? '/', screen: screenText(pathname ?? '/') }),
        })
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          fail(asError(body?.error))
          return
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        const take = (line: string) => {
          if (!line.trim()) return
          let ev: { t?: string; v?: string; id?: string | null; conversationId?: string; ref?: number }
          try {
            ev = JSON.parse(line)
          } catch {
            return
          }
          if (ev.t === 'start' && ev.conversationId) {
            conversation.current = ev.conversationId
            touch()
          } else if (ev.t === 'text' && typeof ev.v === 'string') {
            const piece = ev.v
            setStatus('thinking')
            patchLast((m) => ({ ...m, raw: m.raw + piece }))
          } else if (ev.t === 'status') {
            setStatus(ev.v === 'lookup' ? 'lookup' : ev.v === 'screen' ? 'screen' : 'guides')
          } else if (ev.t === 'ticket' && typeof ev.id === 'string' && typeof ev.ref === 'number') {
            const ticket = { id: ev.id, ref: ev.ref }
            patchLast((m) => ({ ...m, ticket }))
          } else if (ev.t === 'done') {
            patchLast((m) => ({ ...m, id: ev.id ?? null }))
          } else if (ev.t === 'error') {
            fail(asError(ev.v))
          }
        }
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          lines.forEach(take)
        }
        take(buffer)
      } catch {
        fail('failed')
      } finally {
        setStatus(null)
        touch()
      }
    },
    [busy, pathname, touch],
  )

  function newChat() {
    conversation.current = null
    lastUsed.current = null
    window.sessionStorage.removeItem(storageKey)
    setMessages([])
    setError(null)
    inputRef.current?.focus()
  }

  /** The header button: a chat left alone too long starts over when opened. */
  function togglePanel() {
    if (open) {
      closePanel()
      return
    }
    if (!busy && chatIsStale(lastUsed.current, Date.now())) newChat()
    setOpen(true)
  }

  function rate(index: number, value: -1 | 1) {
    const m = messages[index]
    if (!m?.id) return
    const next = m.feedback === value ? null : value
    setMessages((now) => now.map((x, i) => (i === index ? { ...x, feedback: next } : x)))
    void assistantFeedbackAction(m.id, next)
  }

  /** Report a problem, starting from the last question and its answer. */
  function report() {
    const lastQ = [...messages].reverse().find((m) => m.role === 'user')
    const lastA = [...messages].reverse().find((m) => m.role === 'assistant' && m.raw)
    const description = lastQ
      ? a.reportPrefill
          .replace('{question}', lastQ.raw)
          .replace('{answer}', lastA ? splitAnswer(lastA.raw, APP_ROUTES).text : '—')
          .slice(0, 4500)
      : undefined
    setPendingReport({ file: null, pageUrl: window.location.pathname + window.location.search, description })
    closePanel()
    router.push(`/help?tab=report&r=${Date.now()}`)
  }

  const examples = [
    modules.has_pawn ? a.examples.pawn : null,
    modules.has_retail ? a.examples.retail : null,
    modules.has_repair ? a.examples.repair : null,
    a.examples.lookup,
    a.examples.stuck,
  ].filter((x): x is string => !!x)

  return (
    <>
      <button
        type="button"
        onClick={togglePanel}
        aria-label={a.button}
        aria-expanded={open}
        title={a.button}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-sm font-semibold transition-colors sm:px-3 ${
          open
            ? 'border-navy bg-navy text-white'
            : 'border-border bg-card text-text-secondary hover:bg-background hover:text-foreground'
        }`}
      >
        <ChatCircleDots size={16} weight="bold" />
        <span className="hidden lg:inline">{a.buttonShort}</span>
      </button>

      {open ? (
        <section
          aria-label={a.title}
          // Nothing inside this panel is read when the page is read for a question.
          data-assistant-panel=""
          className="fixed right-3 top-[4.5rem] z-40 flex h-[min(42rem,calc(100dvh-5.5rem))] w-[min(26rem,calc(100vw-1.5rem))] flex-col rounded-xl border border-border bg-card text-left shadow-lg print:hidden"
        >
          <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ChatCircleDots size={18} weight="bold" className="text-gold" />
              {a.title}
            </h2>
            <div className="flex items-center gap-1">
              {messages.length > 0 ? (
                <button
                  type="button"
                  onClick={newChat}
                  disabled={busy}
                  title={a.newChatHint}
                  className={`inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-40 ${FOCUS}`}
                >
                  <NotePencil size={16} weight="bold" />
                  {a.newChat}
                </button>
              ) : null}
              <button
                type="button"
                onClick={closePanel}
                title={a.close}
                aria-label={a.close}
                className={`rounded-md p-2 text-muted hover:bg-background hover:text-foreground ${FOCUS}`}
              >
                <X size={18} />
              </button>
            </div>
          </header>

          <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-3 text-sm leading-relaxed">
            {messages.length === 0 ? (
              <div className="space-y-3 px-1">
                <p className="text-text-secondary">{a.intro}</p>
                <div className="flex flex-col items-start gap-2">
                  {examples.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => void ask(ex)}
                      disabled={busy}
                      className={`rounded-xl border border-border bg-background px-3 py-2 text-left text-sm text-foreground hover:border-blue ${FOCUS}`}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m, i) => {
              if (m.role === 'user') {
                return (
                  <div key={i} className="flex justify-end">
                    <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-xl bg-navy px-3.5 py-2.5 text-white">{m.raw}</p>
                  </div>
                )
              }
              const { text, links } = splitAnswer(m.raw, APP_ROUTES)
              const waiting = busy && i === messages.length - 1
              return (
                <div key={i} className="space-y-2">
                  {text ? (
                    <div className="max-w-[94%] break-words rounded-xl border border-border bg-background px-3.5 py-2.5 text-foreground">
                      <AnswerText text={text} />
                    </div>
                  ) : null}
                  {waiting ? (
                    <p role="status" className="px-1 text-xs text-muted">
                      {status === 'lookup' ? a.statusLookup : status === 'screen' ? a.statusScreen : status === 'guides' ? a.statusGuides : a.thinking}
                    </p>
                  ) : null}
                  {m.ticket ? (
                    <div role="status" className="max-w-[94%] rounded-xl border border-success/40 bg-success/5 px-3.5 py-2.5">
                      <p className="text-sm font-semibold text-foreground">{a.ticketSent.replace('{ref}', ticketRef(m.ticket.ref))}</p>
                      <p className="mt-0.5 text-xs text-text-secondary">{a.ticketSentHelp}</p>
                      <button
                        type="button"
                        onClick={() => {
                          router.push(`/help/tickets/${m.ticket?.id}`)
                          closePanel()
                        }}
                        className={`mt-2 inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-background ${FOCUS}`}
                      >
                        {a.ticketOpen}
                        <ArrowRight size={12} weight="bold" />
                      </button>
                    </div>
                  ) : null}
                  {links.length ? (
                    <div className="flex flex-wrap gap-2">
                      {links.map((l) => (
                        <button
                          key={l.path}
                          type="button"
                          onClick={() => {
                            router.push(l.path)
                            closePanel()
                          }}
                          className={`inline-flex items-center gap-1 rounded-md bg-gold px-3 py-1.5 text-xs font-bold text-navy hover:bg-gold-2 ${FOCUS}`}
                        >
                          {l.label}
                          <ArrowRight size={12} weight="bold" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {m.id && !waiting ? (
                    <div className="flex items-center gap-1 px-1">
                      <button
                        type="button"
                        onClick={() => rate(i, 1)}
                        aria-pressed={m.feedback === 1}
                        title={a.helped}
                        aria-label={a.helped}
                        className={`rounded-md p-1.5 hover:bg-background ${m.feedback === 1 ? 'text-success' : 'text-muted'} ${FOCUS}`}
                      >
                        <ThumbsUp size={15} weight={m.feedback === 1 ? 'fill' : 'regular'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => rate(i, -1)}
                        aria-pressed={m.feedback === -1}
                        title={a.notHelped}
                        aria-label={a.notHelped}
                        className={`rounded-md p-1.5 hover:bg-background ${m.feedback === -1 ? 'text-danger' : 'text-muted'} ${FOCUS}`}
                      >
                        <ThumbsDown size={15} weight={m.feedback === -1 ? 'fill' : 'regular'} />
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            })}

            {error ? (
              <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                {a.errors[error]}
              </p>
            ) : null}
          </div>

          <footer className="space-y-2 border-t border-border p-3">
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void ask(input)
              }}
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void ask(input)
                  }
                }}
                rows={2}
                maxLength={2000}
                placeholder={a.placeholder}
                aria-label={a.placeholder}
                disabled={busy}
                className={`block max-h-32 min-h-11 w-full resize-none rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue disabled:opacity-60 ${FOCUS}`}
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label={a.send}
                title={a.send}
                className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gold text-navy hover:bg-gold-2 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`}
              >
                <PaperPlaneRight size={18} weight="bold" />
              </button>
            </form>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] leading-snug text-muted">{a.disclaimer}</p>
              {can('help.report_problem') ? (
                <button
                  type="button"
                  onClick={report}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue hover:underline ${FOCUS}`}
                >
                  <Lifebuoy size={13} weight="bold" />
                  {a.report}
                </button>
              ) : null}
            </div>
          </footer>
        </section>
      ) : null}
    </>
  )
}
