'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { claimSandboxTokenAction, requestSandboxTokenAction, type SandboxRequestError } from './actions'

type Strings = {
  email: string
  purpose: string
  purposeHelp: string
  host: string
  hostHelp: string
  send: string
  sending: string
  sent: string
  claim: string
  claiming: string
  tokenOnce: string
  copy: string
  copied: string
  website: string
  apiBase: string
  next: string
  errors: Record<SandboxRequestError | 'invalid', string>
}

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const goldBtn =
  'inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'

/** The request form, or — with the emailed code — the button that shows the token once. */
export default function SandboxForm({
  lang,
  code,
  strings: s,
  apiBase,
  minutes,
}: {
  lang: 'en' | 'es'
  code: string | null
  strings: Strings
  apiBase: string
  minutes: number
}) {
  const [v, setV] = useState({ email: '', purpose: '', host: '' })
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [shown, setShown] = useState<{ token: string; host: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()

  if (code) {
    if (shown) {
      return (
        <div className="space-y-3 rounded-xl border border-warning bg-card p-5">
          <p className="text-sm font-semibold text-warning">{s.tokenOnce}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
              {shown.token}
            </code>
            <button
              type="button"
              className="rounded-xl border border-border px-3 py-2 text-xs font-semibold"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shown.token)
                  setCopied(true)
                } catch {
                  /* the token is selectable text */
                }
              }}
            >
              {copied ? s.copied : s.copy}
            </button>
          </div>
          <p className="text-sm text-text-secondary">
            {s.website}: <code className="font-mono">{shown.host}</code> · {s.apiBase}: <code className="font-mono">{apiBase}</code>
          </p>
          <p className="text-sm">
            <Link href={`/developers?lang=${lang}`} className="font-semibold text-blue hover:underline">
              {s.next}
            </Link>
          </p>
        </div>
      )
    }
    return (
      <div className="space-y-3">
        <button
          type="button"
          className={goldBtn}
          disabled={pending}
          onClick={() => {
            setErr(null)
            start(async () => {
              const r = await claimSandboxTokenAction(code)
              if (!r.ok) setErr(s.errors[r.error])
              else setShown({ token: r.token, host: r.host })
            })
          }}
        >
          {pending ? s.claiming : s.claim}
        </button>
        {err ? <p className="text-sm text-danger">{err}</p> : null}
      </div>
    )
  }

  if (sent) return <p className="rounded-xl border border-success bg-card p-5 text-sm text-foreground">{s.sent.replace('{minutes}', String(minutes))}</p>

  const field = (k: 'email' | 'purpose' | 'host', label: string, help?: string, area = false) => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      {area ? (
        <textarea rows={3} maxLength={500} value={v[k]} onChange={(e) => setV((p) => ({ ...p, [k]: e.target.value }))} className={inputCls} />
      ) : (
        <input
          type={k === 'email' ? 'email' : 'text'}
          value={v[k]}
          onChange={(e) => setV((p) => ({ ...p, [k]: e.target.value }))}
          className={inputCls}
          autoComplete={k === 'email' ? 'email' : 'off'}
        />
      )}
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
    </label>
  )

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      {field('email', s.email)}
      {field('purpose', s.purpose, s.purposeHelp, true)}
      {field('host', s.host, s.hostHelp)}
      <button
        type="button"
        className={goldBtn}
        disabled={pending}
        onClick={() => {
          setErr(null)
          start(async () => {
            const r = await requestSandboxTokenAction(v, lang)
            if (!r.ok) setErr(s.errors[r.error])
            else setSent(true)
          })
        }}
      >
        {pending ? s.sending : s.send}
      </button>
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}
