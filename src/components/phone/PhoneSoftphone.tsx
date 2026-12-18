'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { Package, Phone, PhoneIncoming, Receipt, UserPlus, X } from '@phosphor-icons/react'
import { formatMoney } from '@/lib/format/money'
import { formatCalendarDate } from '@/lib/format/date'
import { useI18n } from '@/lib/i18n/context'
import { matchCallerAction } from '@/app/(staff)/phone-system-actions'
import type { CallerMatch } from '@/lib/ringcentral/server'
import { RC_ADAPTER_ID, RC_ADAPTER_SRC, RC_FRAME_ID, setSoftphoneShown, softphoneShown, subscribeSoftphoneShown } from '@/lib/ringcentral/softphone'

/**
 * The RingCentral softphone (patches/0324, modeled on Luna Azul's RC2-RC3):
 * a header button that shows / hides RingCentral's own Embeddable widget
 * (each person signs in to it with their own RingCentral login), and a pop
 * naming the customer when a call rings in the widget. Mounted by the staff
 * layout ONLY for a store with the phone system and a person with
 * 'customers.softphone' — nobody else loads RingCentral's script.
 *
 * The widget is an app-wide singleton: injected once, never removed.
 */

const POP_MS = 45_000
// The same number ringing again within this window is the same call.
const RING_DEDUPE_MS = 30_000

type Pop = { key: string; number: string; matches: CallerMatch[] | null | 'error' }

/** The caller's open pawn tickets and active layaways under their name in the pop. */
function CallerOpenItems({ match, onOpen }: { match: CallerMatch; onOpen: () => void }) {
  const { t, lang } = useI18n()
  const x = t.phoneSystem.softphoneUi
  const showPawns = match.pawns !== undefined
  const showLays = match.layaways !== undefined
  if (!showPawns && !showLays) return null
  const none = (match.pawns?.length ?? 0) === 0 && (match.layaways?.length ?? 0) === 0 && match.pawns !== null && match.layaways !== null
  const row = 'flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs hover:bg-gold/10'
  return (
    <div className="space-y-0.5 border-t border-border px-1 py-1.5">
      {match.pawns === null ? <p className="px-2 text-xs text-muted">{x.pawnsFailed}</p> : null}
      {match.pawns?.map((p) => (
        <Link key={p.id} href={`/pawn/${p.id}`} onClick={onOpen} className={row}>
          <span className="flex items-center gap-1.5 text-foreground">
            <Receipt size={12} className="text-text-secondary" />
            <span className="font-mono">{p.ticket}</span>
            <span className="font-mono text-text-secondary">{formatMoney(p.principal)}</span>
          </span>
          <span className={p.overdue ? 'font-semibold text-danger' : 'text-text-secondary'}>
            {p.overdue ? x.overdue : x.due} {p.dueDate ? formatCalendarDate(p.dueDate, lang) : ''}
          </span>
        </Link>
      ))}
      {match.layaways === null ? <p className="px-2 text-xs text-muted">{x.layawaysFailed}</p> : null}
      {match.layaways?.map((l) => (
        <Link key={l.id} href={`/pos/layaways/${l.id}`} onClick={onOpen} className={row}>
          <span className="flex items-center gap-1.5 text-foreground">
            <Package size={12} className="text-text-secondary" />
            <span className="font-mono">{l.number}</span>
          </span>
          <span className="text-text-secondary">
            {x.balance} <span className="font-mono">{formatMoney(l.balance)}</span>
          </span>
        </Link>
      ))}
      {none ? <p className="px-2 text-xs text-muted">{showPawns && showLays ? x.noneOpen : showPawns ? x.noPawns : x.noLayaways}</p> : null}
    </div>
  )
}

function keyOf(raw: string): string {
  const d = raw.replace(/\D/g, '')
  return d.slice(-10) || raw
}

export function PhoneSoftphone() {
  const { t } = useI18n()
  const x = t.phoneSystem.softphoneUi
  // Server snapshot = hidden, so hydration matches; the stored choice follows.
  const shown = useSyncExternalStore(subscribeSoftphoneShown, softphoneShown, () => false)
  const [pop, setPop] = useState<Pop | null>(null)
  const last = useRef<{ key: string; at: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const ring = useCallback((raw: string) => {
    const number = raw.trim()
    if (!number) return
    const key = keyOf(number)
    const now = Date.now()
    if (last.current && last.current.key === key && now - last.current.at < RING_DEDUPE_MS) return
    last.current = { key, at: now }
    setPop({ key, number, matches: null })
    matchCallerAction(number)
      .then((r) => setPop((cur) => (cur && cur.key === key ? { ...cur, matches: r.matches ?? 'error' } : cur)))
      .catch(() => setPop((cur) => (cur && cur.key === key ? { ...cur, matches: 'error' } : cur)))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setPop((cur) => (cur && cur.key === key ? null : cur)), POP_MS)
  }, [])

  useEffect(() => {
    document.body.classList.toggle('rc-softphone-shown', shown)
    return () => document.body.classList.remove('rc-softphone-shown')
  }, [shown])

  // RingCentral's adapter, once per page.
  useEffect(() => {
    if (document.getElementById(RC_ADAPTER_ID)) return
    const s = document.createElement('script')
    s.id = RC_ADAPTER_ID
    s.src = RC_ADAPTER_SRC
    s.async = true
    document.body.appendChild(s)
  }, [])

  // A ringing call, as the widget reports it — only from the widget's own frame.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const frame = document.getElementById(RC_FRAME_ID) as HTMLIFrameElement | null
      if (!frame || e.source !== frame.contentWindow) return
      const data = e.data as { type?: unknown; call?: Record<string, unknown> } | null
      if (!data || data.type !== 'rc-call-ring-notify' || !data.call) return
      const dir = typeof data.call.direction === 'string' ? data.call.direction.toLowerCase() : 'inbound'
      if (dir !== 'inbound') return
      const from = data.call.from as string | { phoneNumber?: string; extensionNumber?: string } | undefined
      const number = typeof from === 'string' ? from : from?.phoneNumber || from?.extensionNumber || ''
      if (number) ring(number)
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [ring])

  return (
    <>
      <button
        type="button"
        onClick={() => setSoftphoneShown(!shown)}
        aria-pressed={shown}
        aria-label={shown ? x.hide : x.show}
        title={shown ? x.hide : x.show}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-sm font-semibold transition-colors sm:px-3 ${
          shown ? 'border-navy bg-navy text-white' : 'border-border bg-card text-text-secondary hover:bg-background hover:text-foreground'
        }`}
      >
        <Phone size={16} weight="bold" />
      </button>

      {pop ? (
        <div role="status" className="fixed right-4 top-20 z-[100] w-96 max-w-[calc(100vw-2rem)]rounded-xl border border-border bg-card p-4 shadow-lg print:hidden">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold/15 text-navy">
                <PhoneIncoming size={16} weight="bold" />
              </span>
              <div>
                <p className="text-sm font-semibold text-navy">{x.incoming}</p>
                <p className="font-mono text-sm text-text-secondary">{pop.number}</p>
              </div>
            </div>
            <button type="button" onClick={() => setPop(null)} aria-label={x.dismiss} className="text-muted hover:text-foreground">
              <X size={16} />
            </button>
          </div>
          {pop.matches === null ? <p className="text-xs text-muted">{x.searching}</p> : null}
          {pop.matches === 'error' ? <p className="text-xs text-muted">{x.lookupFailed}</p> : null}
          {Array.isArray(pop.matches) && pop.matches.length > 0 ? (
            <div className="max-h-[60vh] space-y-2 overflow-y-auto">
              {pop.matches.map((m) => (
                <div key={m.id} className="rounded-lg border border-border bg-background">
                  <Link
                    href={`/customers/${m.id}`}
                    onClick={() => setPop(null)}
                    className="block rounded-lg px-3 py-2 text-sm font-semibold text-navy hover:bg-gold/10"
                  >
                    {m.name} →
                  </Link>
                  <CallerOpenItems match={m} onOpen={() => setPop(null)} />
                </div>
              ))}
            </div>
          ) : null}
          {Array.isArray(pop.matches) && pop.matches.length === 0 ? (
            <div>
              <p className="mb-2 text-xs text-muted">{x.noMatch}</p>
              <Link
                href={`/customers/new?phone=${encodeURIComponent(pop.number)}`}
                onClick={() => setPop(null)}
                className="inline-flex items-center gap-2 rounded-lg bg-gold px-3 py-2 text-sm font-semibold text-navy hover:bg-gold-2"
              >
                <UserPlus size={14} weight="bold" />
                {x.createCustomer}
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
