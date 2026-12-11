'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { Camera, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { ATTACH_MAX } from '@/lib/help/tickets'
import { FOCUS } from '@/lib/ui/ledger'

/**
 * Pictures for a problem report (patches/0229): picked, shrunk in the browser
 * (fitPhotoForUpload — HEIC → JPEG, at most 2000 px), kept here until the
 * report or reply is sent; the parent uploads them one by one after.
 */
export function ScreenshotPicker({
  files,
  onChange,
  disabled,
}: {
  files: File[]
  onChange: (files: File[]) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  const r = t.help.report
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(0)
  // One preview link per picture, let go when the list changes.
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])

  async function add(picked: File[]) {
    const room = ATTACH_MAX - files.length
    const take = picked.slice(0, Math.max(0, room))
    if (take.length === 0) return
    setBusy(take.length)
    const fitted: File[] = []
    for (const f of take) {
      try {
        fitted.push(await fitPhotoForUpload(f))
      } catch (err) {
        console.error('[help] picture', err)
      }
    }
    setBusy(0)
    onChange([...files, ...fitted])
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <div key={`${f.name}-${i}`} className="relative h-20 w-20 overflow-hidden rounded-lg border border-border bg-background">
            {urls[i] ? <Image src={urls[i]} alt="" fill sizes="80px" unoptimized className="object-cover" /> : null}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(files.filter((_, j) => j !== i))}
              aria-label={r.removeScreenshot}
              title={r.removeScreenshot}
              className={`absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded bg-white/90 text-danger ${FOCUS}`}
            >
              <X size={12} weight="bold" />
            </button>
          </div>
        ))}
        {busy > 0 ? (
          <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-border text-[11px] text-muted">
            {r.preparing}
          </div>
        ) : null}
        {files.length < ATTACH_MAX ? (
          <button
            type="button"
            disabled={disabled || busy > 0}
            onClick={() => input.current?.click()}
            className={`flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-muted hover:text-foreground ${FOCUS}`}
          >
            <Camera size={18} />
            <span className="px-1 text-center text-[10px] leading-tight">{r.addScreenshot}</span>
          </button>
        ) : null}
      </div>
      <p className="text-xs text-muted">{r.screenshotsHelp.replace('{n}', String(ATTACH_MAX))}</p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const picked = e.currentTarget.files ? Array.from(e.currentTarget.files) : []
          e.currentTarget.value = ''
          void add(picked)
        }}
      />
    </div>
  )
}

/** Upload pictures one by one through `send` (a server action taking FormData). */
export async function uploadScreenshots(
  files: File[],
  send: (form: FormData) => Promise<{ ok: true } | { ok: false; error: string }>,
): Promise<string | null> {
  let failed: string | null = null
  for (const file of files) {
    const fd = new FormData()
    fd.append('file', file)
    const res = await send(fd)
    if (!res.ok) failed = res.error
  }
  return failed
}
