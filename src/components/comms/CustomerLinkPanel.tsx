'use client'

import { useState, useTransition } from 'react'
import { ArrowSquareOut, ChatText, Copy, LinkSimple } from '@phosphor-icons/react'
import { FOCUS, OUTLINE_BTN } from '@/lib/ui/ledger'
import type { Dictionary } from '@/lib/i18n/en'

/** What every link action answers (pawn link-actions, layaway link-actions). */
export type CustomerLinkResult = {
  ok?: boolean
  /** labels.errors[code] */
  error?: string
  link?: string | null
}

export type CustomerLinkActions = {
  ensure: (id: string) => Promise<CustomerLinkResult>
  renew: (id: string) => Promise<CustomerLinkResult>
  revoke: (id: string) => Promise<CustomerLinkResult>
  send: (id: string) => Promise<CustomerLinkResult>
}

/** The pawn ticket's labels; a layaway passes its own of the same shape. */
export type CustomerLinkLabels = Dictionary['pawn']['detail']['customerLink']

/**
 * "Customer link": the customer's own page — a pawn ticket (/p/<token>,
 * patches/0127) or a layaway (/l/<token>, patches/0166). Made the first time
 * it is copied, opened or sent. The owner's actions and words come in.
 */
export function CustomerLinkPanel({
  ownerId,
  initialLink,
  actions,
  labels: tl,
  bare = false,
  confirmSend,
}: {
  ownerId: string
  initialLink: string | null
  actions: CustomerLinkActions
  labels: CustomerLinkLabels
  /** Inside a collapsed row (the layaway page): no card, title or help text. */
  bare?: boolean
  /** Runs before "Send by text" (e.g. ask the customer's text consent first). */
  confirmSend?: (send: () => void) => void
}) {
  const [link, setLink] = useState(initialLink)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [pending, start] = useTransition()

  const errText = (code: string) => (tl.errors as Record<string, string>)[code] ?? tl.errors.failed

  function run(action: (id: string) => Promise<CustomerLinkResult>, onOk: (r: CustomerLinkResult) => void) {
    setMsg(null)
    start(async () => {
      const r = await action(ownerId)
      if (r.link !== undefined) setLink(r.link)
      if (r.error) setMsg({ tone: 'error', text: errText(r.error) })
      else onOk(r)
    })
  }

  const send = () => run(actions.send, () => setMsg({ tone: 'ok', text: tl.sent }))

  return (
    <section className={bare ? '' : 'mt-3 rounded-xl border border-border bg-card p-4'} title={tl.help}>
      {bare ? null : (
        <>
          <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <LinkSimple size={16} weight="bold" />
            {tl.title}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">{tl.help}</p>
        </>
      )}

      <div className={`${bare ? '' : 'mt-3 '}flex flex-wrap gap-2`}>
        <button
          type="button"
          disabled={pending}
          onClick={() => (confirmSend ? confirmSend(send) : send())}
          className={`${OUTLINE_BTN} min-h-9`}
        >
          <ChatText size={14} weight="bold" />
          {tl.send}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(actions.ensure, (r) => {
              if (!r.link) return
              void navigator.clipboard.writeText(r.link).then(
                () => setMsg({ tone: 'ok', text: tl.copied }),
                () => setMsg({ tone: 'ok', text: r.link ?? '' }),
              )
            })
          }
          className={`${OUTLINE_BTN} min-h-9`}
        >
          <Copy size={14} weight="bold" />
          {tl.copy}
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex min-h-9 items-center gap-1 rounded-md font-semibold text-blue hover:underline ${FOCUS}`}
          >
            {tl.open}
            <ArrowSquareOut size={13} weight="bold" />
          </a>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(actions.ensure, (r) => {
                if (r.link) window.open(r.link, '_blank', 'noopener,noreferrer')
              })
            }
            className={`inline-flex min-h-9 items-center gap-1 rounded-md font-semibold text-blue hover:underline disabled:opacity-50 ${FOCUS}`}
          >
            {tl.open}
            <ArrowSquareOut size={13} weight="bold" />
          </button>
        )}
        {link ? (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(tl.newConfirm)) return
                run(actions.renew, () => setMsg({ tone: 'ok', text: tl.renewed }))
              }}
              className={`inline-flex min-h-9 items-center rounded-md font-semibold text-blue hover:underline disabled:opacity-50 ${FOCUS}`}
            >
              {tl.renew}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(tl.revokeConfirm)) return
                run(actions.revoke, () => setMsg({ tone: 'ok', text: tl.revoked }))
              }}
              className={`inline-flex min-h-9 items-center rounded-md font-semibold text-danger hover:underline disabled:opacity-50 ${FOCUS}`}
            >
              {tl.revoke}
            </button>
          </>
        ) : null}
      </div>

      {msg ? (
        <p role="status" className={`mt-2 break-all text-xs font-semibold ${msg.tone === 'ok' ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
  )
}
