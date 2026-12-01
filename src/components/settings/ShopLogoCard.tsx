'use client'

import { useRef, useState, useTransition } from 'react'
import { ImageSquare } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { LOGO_MAX_BYTES } from '@/lib/branding/logo'
import { fitLogoForUpload } from '@/lib/branding/fit-logo'
import { removeLogoAction, uploadLogoAction } from '@/app/(staff)/settings/general/logo-actions'

/**
 * Settings → General: the shop's logo (patches/0150). It prints at the top
 * of receipts, repair tickets, quotes, buy receipts, appraisals and pawn
 * payment receipts, and shows on the public store and customer links.
 */
export function ShopLogoCard({ logoUrl }: { logoUrl: string | null }) {
  const { t } = useI18n()
  const tl = t.shopLogo
  const [url, setUrl] = useState(logoUrl)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)

  function upload(picked: File) {
    setMsg(null)
    start(async () => {
      // A big logo is made smaller here first (800 px is plenty to print).
      const file = await fitLogoForUpload(picked)
      if (file.size > LOGO_MAX_BYTES) { setMsg({ ok: false, text: tl.errors.too_large }); return }
      const fd = new FormData()
      fd.set('logo', file)
      const r = await uploadLogoAction(fd)
      if (r.ok) { setUrl(r.logoUrl); setMsg({ ok: true, text: tl.saved }) }
      else setMsg({ ok: false, text: tl.errors[r.error] })
      if (input.current) input.current.value = ''
    })
  }

  function remove() {
    setMsg(null)
    start(async () => {
      const r = await removeLogoAction()
      if (r.ok) { setUrl(null); setMsg({ ok: true, text: tl.removed }) }
      else setMsg({ ok: false, text: tl.errors[r.error] })
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
        <ImageSquare size={18} weight="bold" />
        {tl.title}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{tl.help}</p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <div className="flex h-20 w-40 items-center justify-center rounded-xl border border-dashed border-border bg-background">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- the shop's own file, any size
            <img src={url} alt={tl.title} className="max-h-16 max-w-36 object-contain" />
          ) : (
            <span className="text-xs text-muted">{tl.none}</span>
          )}
        </div>
        <label className="inline-flex cursor-pointer items-center rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-gold">
          {pending ? tl.saving : url ? tl.replace : tl.upload}
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            disabled={pending}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f) }}
          />
        </label>
        {url ? (
          <button type="button" disabled={pending} onClick={remove} className="text-sm font-semibold text-danger hover:underline disabled:opacity-50">
            {tl.remove}
          </button>
        ) : null}
      </div>
      {msg ? <p className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </section>
  )
}
