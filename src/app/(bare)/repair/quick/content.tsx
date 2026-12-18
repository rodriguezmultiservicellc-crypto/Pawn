'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ArrowRight, Backspace, SignOut, CheckCircle, Envelope, Plus, Sparkle, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useCan } from '@/lib/permissions/context'
import { PhotoStrip, type StripPhoto } from '@/components/uploads/PhotoStrip'
import { FOCUS, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { nextEnvelopeNumberAction } from '@/lib/envelope/actions'
import { saveQuickIntakeAction } from './actions'

type Step = 'envelope' | 'photos' | 'saved'

/** envelopeNumberSchema's limit. */
const ENVELOPE_MAX = 40

/** A number-pad key: big enough for a thumb. */
const KEY = `h-16 rounded-xl border border-border bg-background text-foreground active:bg-border/60 ${FOCUS}`
/** A digit key. */
const DIGIT = `${KEY} font-mono text-3xl font-bold`

/**
 * Repair quick intake on a phone: 1) the envelope number (typed, or the
 * shop's next one), 2) the photos, one group per item, 3) saved. The rest
 * of the ticket — customer, item details, work, price — is done on the
 * computer from Repair > Drafts.
 */
export default function QuickIntakeContent({ tenantId }: { tenantId: string }) {
  const { t } = useI18n()
  const q = t.repair.quick
  // A phone signed in for quick intake only ('repair.quick_intake') has no
  // Drafts or Repair page to go to: those links show only with the rest of repair.
  const fullRepair = useCan()('repair.tickets')
  const router = useRouter()

  // A browser signed in as a person locked to quick intake can open nothing
  // else, so this page is its only way to sign out (this device only).
  async function onLogOut() {
    await createClient().auth.signOut({ scope: 'local' })
    router.push('/login')
    router.refresh()
  }
  const [step, setStep] = useState<Step>('envelope')
  const [envelope, setEnvelope] = useState('')
  const [items, setItems] = useState<StripPhoto[][]>([[]])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedPhotos, setSavedPhotos] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)

  const photoCount = items.reduce((n, g) => n + g.length, 0)

  /** A digit from the number pad, on the end of the envelope number. */
  function press(d: string) {
    setError(null)
    setEnvelope((v) => (v.length < ENVELOPE_MAX ? v + d : v))
  }

  async function generate() {
    setBusy(true)
    setError(null)
    const r = await nextEnvelopeNumberAction()
    setBusy(false)
    if (r.ok) setEnvelope(r.number)
    else setError(r.error === 'exhausted' ? q.errors.exhausted : q.errors.generic)
  }

  function toPhotos(e: React.FormEvent) {
    e.preventDefault()
    if (!envelope.trim()) {
      setError(q.errors.envelope_required)
      return
    }
    setError(null)
    setStep('photos')
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    // A photo still uploading keeps the form invalid (PhotoStrip).
    if (!formRef.current?.reportValidity()) return
    if (photoCount === 0) {
      setError(q.errors.photos_required)
      return
    }
    setBusy(true)
    setError(null)
    const r = await saveQuickIntakeAction({
      trackingNumber: envelope,
      items: items.filter((g) => g.length > 0).map((g) => g.map((p) => p.path)),
    })
    setBusy(false)
    if (!r.ok) {
      setError(q.errors[r.error])
      return
    }
    setSavedPhotos(photoCount)
    setStep('saved')
  }

  function startOver() {
    setEnvelope('')
    setItems([[]])
    setError(null)
    setStep('envelope')
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <div>
        {/* The sign-out button shares the title's row only; the subtitle
            runs the full width under both (beside the button it was
            squeezed into a narrow column on a phone — IMG_4182). */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 font-display text-2xl font-bold">{q.title}</h1>
          <button type="button" onClick={onLogOut} className={`shrink-0 ${OUTLINE_BTN}`}>
            <SignOut size={16} />
            {t.nav.logOut}
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">{q.subtitle}</p>
      </div>

      {step === 'envelope' ? (
        <form onSubmit={toPhotos} className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="text-sm font-semibold text-text-secondary">{q.step1}</div>
          <label className="block space-y-1.5">
            <span className={LABEL}>{q.envelopeLabel}</span>
            <input
              value={envelope}
              onChange={(e) => setEnvelope(e.target.value)}
              maxLength={ENVELOPE_MAX}
              // The number pad below types it (Eddy, 2026-12-10): the phone's
              // own keyboard stays closed so it never covers the pad. A
              // computer's keyboard still types into it.
              inputMode="none"
              autoComplete="off"
              // Its own size, not INPUT's: INPUT's text-sm won over text-2xl.
              // Envelope numbers run to 8 digits; 48px mono fits them on a phone.
              className={`block h-20 w-full rounded-xl border-2 border-border bg-card px-3 text-center font-mono text-5xl font-bold tracking-wider text-foreground outline-none focus:border-blue ${FOCUS}`}
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" onClick={() => press(d)} className={DIGIT}>
                {d}
              </button>
            ))}
            <button type="button" onClick={() => setEnvelope('')} className={`${KEY} text-base font-semibold`}>
              {q.keypadClear}
            </button>
            <button type="button" onClick={() => press('0')} className={DIGIT}>
              0
            </button>
            <button
              type="button"
              aria-label={q.keypadBackspace}
              onClick={() => setEnvelope((v) => v.slice(0, -1))}
              className={KEY}
            >
              <Backspace size={28} weight="bold" className="mx-auto" />
            </button>
          </div>
          <button type="button" onClick={generate} disabled={busy} className={`${OUTLINE_BTN} w-full`}>
            <Sparkle size={16} weight="bold" />
            {q.generate}
          </button>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <button type="submit" disabled={busy || !envelope.trim()} className={`${PRIMARY_BTN} h-12 w-full text-base`}>
            {q.next}
            <ArrowRight size={16} weight="bold" />
          </button>
        </form>
      ) : null}

      {step === 'photos' ? (
        <form ref={formRef} onSubmit={save} className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-text-secondary">{q.step2}</div>
            <button
              type="button"
              onClick={() => setStep('envelope')}
              className="inline-flex items-center gap-1 rounded-md bg-background px-2 py-1 font-mono text-sm font-bold text-foreground"
            >
              <Envelope size={14} weight="bold" />
              {envelope}
            </button>
          </div>

          {items.map((photos, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <span className={LABEL}>{q.itemN.replace('{n}', String(i + 1))}</span>
                {items.length > 1 ? (
                  <button
                    type="button"
                    aria-label={q.removeItem}
                    onClick={() => setItems((all) => all.filter((_, j) => j !== i))}
                    className="rounded-md p-1 text-muted hover:text-danger"
                  >
                    <Trash size={16} />
                  </button>
                ) : null}
              </div>
              <PhotoStrip
                tenantId={tenantId}
                bucket="repair-photos"
                photos={photos}
                onChange={(next) => setItems((all) => all.map((g, j) => (j === i ? next : g)))}
                label={q.photosLabel}
                large
              />
            </div>
          ))}

          <button type="button" onClick={() => setItems((all) => [...all, []])} className={`${OUTLINE_BTN} w-full`}>
            <Plus size={16} weight="bold" />
            {q.addItem}
          </button>

          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <button type="submit" disabled={busy || photoCount === 0} className={`${PRIMARY_BTN} h-12 w-full text-base`}>
            {busy ? q.saving : q.save}
          </button>
        </form>
      ) : null}

      {step === 'saved' ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 text-center">
          <CheckCircle size={40} weight="fill" className="mx-auto text-success" />
          <p className="text-lg font-bold">
            {q.savedTitle.replace('{envelope}', envelope)}
          </p>
          <p className="text-sm text-muted">{q.savedBody.replace('{n}', String(savedPhotos))}</p>
          <button type="button" onClick={startOver} className={`${PRIMARY_BTN} h-12 w-full text-base`}>
            <Plus size={16} weight="bold" />
            {q.another}
          </button>
          {fullRepair ? (
            <Link href="/repair/drafts" className={`${OUTLINE_BTN} w-full`}>
              {q.openDrafts}
            </Link>
          ) : null}
        </div>
      ) : null}

      {/* The page has no menu (a phone task): one quiet way back. */}
      {fullRepair ? (
        <div className="text-center">
          <Link href="/repair" className="text-sm font-semibold text-blue hover:underline">
            {q.exit}
          </Link>
        </div>
      ) : null}
    </div>
  )
}
