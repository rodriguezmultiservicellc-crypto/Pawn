'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { ImageSquare } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { prepareReaderScreens } from '@/lib/pos/reader-screen-image'
import { clearReaderScreenAction, loadReaderScreenAction, setReaderScreenAction } from './actions'

type Current = { state: 'loading' } | { state: 'none' } | { state: 'image'; url: string | null } | { state: 'error'; text: string }

/**
 * Settings → Card reader → Reader screen (Eddy, 2026-12-07): the picture the
 * reader shows while idle instead of Stripe's screen. The browser fits the
 * picture to the reader (never cropped); the server sends it to the shop's
 * Stripe and puts it on the reader configuration it shares with Tips.
 * Owners only (the actions check again).
 */
export function ReaderScreenCard({ canEdit, hasReader }: { canEdit: boolean; hasReader: boolean }) {
  const { t } = useI18n()
  const c = t.cardReader
  const s = c.screen
  const fileRef = useRef<HTMLInputElement>(null)
  const [current, setCurrent] = useState<Current>({ state: hasReader && canEdit ? 'loading' : 'none' })
  const [draft, setDraft] = useState<{ file: File; url: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (!hasReader || !canEdit) return
    let live = true
    void loadReaderScreenAction().then(
      (r) => {
        if (!live) return
        if (!r.ok) setCurrent({ state: 'error', text: c.errors[r.error].replace('{detail}', '') })
        else setCurrent(r.image ? { state: 'image', url: r.image.url } : { state: 'none' })
      },
      () => live && setCurrent({ state: 'error', text: c.errors.screenFailed.replace('{detail}', '') }),
    )
    return () => {
      live = false
    }
  }, [hasReader, canEdit, c])

  function choose(f: File | undefined) {
    setMsg(null)
    if (!f) return
    if (!/^image\/(jpeg|png)$/.test(f.type)) {
      setMsg({ ok: false, text: c.errors.screenInvalid })
      return
    }
    // Free the previous preview (never the picture already sent, still shown).
    if (draft) URL.revokeObjectURL(draft.url)
    setDraft({ file: f, url: URL.createObjectURL(f) })
  }

  function send() {
    if (!draft) return
    setMsg(null)
    start(async () => {
      let parts
      try {
        parts = await prepareReaderScreens(draft.file)
      } catch {
        setMsg({ ok: false, text: c.errors.screenInvalid })
        return
      }
      const fd = new FormData()
      for (const p of parts) fd.set(p.device, new File([p.blob], `${p.device}.jpg`, { type: 'image/jpeg' }))
      const r = await setReaderScreenAction(fd)
      if (!r.ok) {
        setMsg({ ok: false, text: c.errors[r.error].replace('{detail}', r.detail ?? '') })
        return
      }
      setCurrent({ state: 'image', url: draft.url })
      setDraft(null)
      if (fileRef.current) fileRef.current.value = ''
      setMsg({ ok: true, text: s.sent })
    })
  }

  function clear() {
    if (!window.confirm(s.clearConfirm)) return
    setMsg(null)
    start(async () => {
      const r = await clearReaderScreenAction()
      if (!r.ok) {
        setMsg({ ok: false, text: c.errors[r.error].replace('{detail}', r.detail ?? '') })
        return
      }
      setCurrent({ state: 'none' })
      setMsg({ ok: true, text: s.cleared })
    })
  }

  const shown = draft?.url ?? (current.state === 'image' ? current.url : null)
  const disabled = !canEdit || !hasReader || pending

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2">
        <ImageSquare size={20} className="text-gold" />
        <h2 className="text-base font-semibold text-foreground">{s.title}</h2>
      </div>
      <p className="text-sm text-muted">{s.help}</p>

      <div className="flex flex-wrap items-start gap-5">
        {/* Portrait, the reader's shape (9:16). */}
        <div className="flex aspect-[9/16] w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-border bg-background text-center text-xs text-muted">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview / Stripe file link, not a site asset
            <img src={shown} alt={s.previewAlt} className="h-full w-full object-contain" />
          ) : current.state === 'loading' ? (
            t.common.loading
          ) : current.state === 'image' ? (
            s.setInStripe
          ) : (
            s.stripeScreen
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-xs text-muted">{s.sizes}</p>
          {current.state === 'error' ? <p className="text-sm text-danger">{current.text}</p> : null}
          {!hasReader ? <p className="text-sm text-warning">{s.needReader}</p> : null}

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png"
            disabled={disabled}
            onChange={(e) => choose(e.target.files?.[0])}
            className="block text-sm text-foreground file:mr-3 file:h-10 file:rounded-xl file:border file:border-border file:bg-card file:px-4 file:text-sm file:font-semibold file:text-foreground disabled:opacity-50"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={send}
              disabled={disabled || !draft}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-45"
            >
              {pending ? t.common.saving : s.send}
            </button>
            {current.state === 'image' && !draft ? (
              <button
                type="button"
                onClick={clear}
                disabled={disabled}
                className="inline-flex h-11 items-center rounded-xl border border-danger/40 px-4 text-sm font-semibold text-danger hover:bg-danger/5 disabled:opacity-50"
              >
                {s.clear}
              </button>
            ) : null}
            {msg ? (
              <span role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
                {msg.text}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted">{s.when}</p>
        </div>
      </div>
    </section>
  )
}
