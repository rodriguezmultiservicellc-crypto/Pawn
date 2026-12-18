'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import QRCode from 'qrcode'
import { DeviceMobile, EyeSlash, QrCode } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, OUTLINE_BTN } from '@/lib/ui/ledger'

const noSubscribe = () => () => {}

/** A page of THIS site a phone can open by scanning (paths only). */
export type PhoneQrLink = { key: string; label: string; path: string }

/**
 * A QR code a phone scans to open a page of Sol (Eddy, 2026-12-19: "a QR code
 * to access /repair/quick, with buttons under it to change the QR code").
 * The buttons pick which page the code opens; the first link is the default.
 * The phone still signs in as staff first (the code is never a login).
 * Drawn in the browser from this site's own address; nothing is stored but
 * the person's choice to hide it (this browser only).
 */
export function PhoneQrCard({ links, storageKey }: { links: PhoneQrLink[]; storageKey: string }) {
  const { t } = useI18n()
  const x = t.phoneQr
  const [picked, setPicked] = useState(links[0]?.key ?? '')
  const [qr, setQr] = useState<{ url: string; svg: string | null } | null>(null)
  // Hidden in this browser? Read from localStorage after hydration (the
  // server draws it shown); a press here overrides it until reload.
  const stored = useSyncExternalStore(
    noSubscribe,
    () => window.localStorage.getItem(`phone-qr:${storageKey}`) === 'hidden',
    () => false,
  )
  const [override, setOverride] = useState<boolean | null>(null)
  const hidden = override ?? stored

  const link = links.find((l) => l.key === picked) ?? links[0]

  useEffect(() => {
    if (!link) return
    const full = `${window.location.origin}${link.path}`
    let live = true
    QRCode.toString(full, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(
      (s) => live && setQr({ url: full, svg: s }),
      () => live && setQr({ url: full, svg: null }),
    )
    return () => {
      live = false
    }
  }, [link])

  const svg = qr?.svg ?? null
  const url = qr?.url ?? ''

  function toggle(next: boolean) {
    setOverride(next)
    window.localStorage.setItem(`phone-qr:${storageKey}`, next ? 'hidden' : 'shown')
  }

  if (!link) return null
  if (hidden) {
    return (
      <button type="button" onClick={() => toggle(false)} className={`${OUTLINE_BTN} ${FOCUS}`}>
        <QrCode size={16} weight="bold" />
        {x.show}
      </button>
    )
  }

  return (
    <section className="flex flex-wrap items-start gap-4 rounded-xl border border-border bg-card p-4">
      <div className="h-36 w-36 shrink-0 rounded-md bg-white p-1">
        {svg ? (
          // The SVG is generated locally by the qrcode library from our own URL.
          <div className="h-full w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : null}
      </div>
      <div className="min-w-[12rem] flex-1 space-y-2">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          <DeviceMobile size={18} weight="bold" className="text-text-secondary" />
          {x.title.replace('{page}', link.label)}
        </h2>
        <p className="max-w-xl text-sm text-text-secondary">{x.help}</p>
        <p className="break-all font-mono text-xs text-muted">{url}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={x.pick}>
          {links.map((l) => (
            <button
              key={l.key}
              type="button"
              aria-pressed={l.key === link.key}
              onClick={() => setPicked(l.key)}
              className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${FOCUS} ${
                l.key === link.key ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
              }`}
            >
              {l.label}
            </button>
          ))}
          <button type="button" onClick={() => toggle(true)} className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-text-secondary hover:text-foreground ${FOCUS}`}>
            <EyeSlash size={14} />
            {x.hide}
          </button>
        </div>
      </div>
    </section>
  )
}
