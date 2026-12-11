'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { Bug, Camera } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { setPendingReport } from '@/lib/help/pending-report'
import { FOCUS, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'

const noop = () => () => {}
/** Can this browser take a picture of its own tab? (not most phones) */
function canCapture(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/**
 * Header button "Report a problem" (Eddy, 2026-12-10). It asks first; with a
 * yes the browser asks to share THIS tab and one picture of the page is
 * taken (getDisplayMedia — the browser's own screen capture, real pixels, no
 * library). Then it opens Help & updates > Report a problem with the picture
 * attached and the page recorded (lib/help/pending-report). Nothing is sent
 * until the person fills the form and presses Send.
 */
export function ReportProblemButton() {
  const { t } = useI18n()
  const c = t.help.capture
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const supported = useSyncExternalStore(noop, canCapture, () => false)

  function open() {
    setFailed(false)
    dialog.current?.showModal()
  }

  function goToForm(file: File | null) {
    setPendingReport({ file, pageUrl: window.location.pathname + window.location.search })
    // r: a fresh form even when already on the page.
    router.push(`/help?tab=report&r=${Date.now()}`)
  }

  async function takePicture() {
    setBusy(true)
    dialog.current?.close()
    // Let the dialog leave the screen before the picture.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser' },
        audio: false,
        // Chrome: offer this tab first ("Share this tab").
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      } as DisplayMediaStreamOptions)
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      // One more frame so the share prompt is gone from the picture.
      await new Promise((r) => setTimeout(r, 300))
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d')?.drawImage(video, 0, 0)
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9))
      if (!blob) throw new Error('no picture')
      const file = await fitPhotoForUpload(new File([blob], `screen-${Date.now()}.jpg`, { type: 'image/jpeg' }))
      goToForm(file)
    } catch (err) {
      // Said no to sharing, or the browser could not: ask again with the choice.
      console.error('[help] screen picture', err)
      setFailed(true)
      dialog.current?.showModal()
    } finally {
      stream?.getTracks().forEach((tr) => tr.stop())
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        title={c.button}
        aria-label={c.button}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 text-sm font-semibold text-text-secondary transition-colors hover:bg-background hover:text-foreground sm:px-3"
      >
        <Bug size={16} weight="bold" />
        <span className="hidden 2xl:inline">{c.button}</span>
      </button>

      {/* No display class on the dialog itself: closed must stay display:none. */}
      <dialog
        ref={dialog}
        aria-labelledby="report-problem-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-0 text-left text-foreground shadow-lg backdrop:bg-navy/40"
      >
        <div className="space-y-4 p-5">
          <h2 id="report-problem-title" className="flex items-center gap-2 text-base font-semibold">
            <Bug size={18} weight="bold" className="text-gold" />
            {c.title}
          </h2>
          <p className="text-sm text-text-secondary">{supported ? c.body : c.unsupported}</p>
          {supported ? <p className="text-xs text-muted">{c.howTo}</p> : null}
          {failed ? <p className="text-sm text-danger">{c.failed}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className={`${OUTLINE_BTN} ${FOCUS}`}>
              {c.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                dialog.current?.close()
                goToForm(null)
              }}
              className={OUTLINE_BTN}
            >
              {c.skip}
            </button>
            {supported ? (
              <button type="button" onClick={() => void takePicture()} disabled={busy} className={`${PRIMARY_BTN} h-11`}>
                <Camera size={16} weight="bold" />
                {busy ? c.taking : c.take}
              </button>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  )
}
