'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Broadcast, DownloadSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setRfidEnabledAction, testTagReadAction, type TestReadResult } from '@/app/(staff)/rfid-actions'
import { tagIdForDisplay } from '@/lib/rfid/tags'

/**
 * Settings → Tags & labels → RFID (patches/0261): the store's switch (owner /
 * chain_admin) and Test read — what the reader typed and whether it is a
 * known tag ('inventory.rfid_tags').
 */
export default function RfidSettingsCard({
  enabled,
  canSwitch,
  canTest,
}: {
  enabled: boolean
  canSwitch: boolean
  canTest: boolean
}) {
  const { t } = useI18n()
  const tr = t.tags.rfid
  const ts = tr.settings
  const router = useRouter()
  const [on, setOn] = useState(enabled)
  const [err, setErr] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<Extract<TestReadResult, { ok: true }> | null>(null)
  const [pending, start] = useTransition()

  function toggle(next: boolean) {
    setErr(null)
    start(async () => {
      const r = await setRfidEnabledAction(next)
      if (r.ok) {
        setOn(next)
        router.refresh()
      } else setErr(ts.saveFailed)
    })
  }

  function test(e: React.FormEvent) {
    e.preventDefault()
    const raw = typed
    if (!raw.trim()) return
    setTyped('')
    start(async () => {
      const r = await testTagReadAction(raw)
      setResult(r.ok ? r : null)
    })
  }

  function verdict(r: Extract<TestReadResult, { ok: true }>): { ok: boolean; text: string; href?: string } {
    if (!r.tagId) return { ok: false, text: ts.testNotTag }
    if (r.status === 'active' && r.hit) {
      const code = r.hit.kind === 'inventory' ? r.hit.sku : r.hit.kind === 'collateral' ? `${r.hit.ticketNumber}-${r.hit.position}` : ''
      return { ok: true, text: ts.testKnown.replace('{code}', code), href: r.hit.kind !== 'none' ? r.hit.href : undefined }
    }
    if (r.status === 'retired' || r.status === 'lost') {
      return {
        ok: false,
        text: ts.testRetired.replace('{reason}', r.retireReason ? tr.retireReasons[r.retireReason] : tr.retireReasons.manual),
      }
    }
    return { ok: false, text: ts.testUnknown }
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <Broadcast size={20} className="text-foreground" />
        <h2 className="font-semibold text-foreground">{ts.title}</h2>
      </div>
      <p className="text-sm text-muted">{ts.help}</p>

      <label className="flex items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={on}
          disabled={!canSwitch || pending}
          onChange={(e) => toggle(e.target.checked)}
        />
        {ts.switchLabel}
      </label>
      {!canSwitch ? <p className="text-xs text-muted">{ts.ownerOnly}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}

      <div className="space-y-1 rounded-xl border border-border bg-background p-3 text-sm">
        <p className="font-semibold text-foreground">{ts.nfcTitle}</p>
        <a
          href="/downloads/sol-computer-setup.zip"
          download
          className="inline-flex items-center gap-1 text-blue hover:text-blue-2"
        >
          <DownloadSimple size={14} weight="bold" />
          {ts.nfcDownload}
        </a>
        <p className="text-muted">{ts.nfcSteps}</p>
        <p className="text-muted">{ts.uhfNote}</p>
      </div>

      {canTest && on ? (
        <form onSubmit={test} className="space-y-2">
          <p className="text-sm font-semibold text-foreground">{ts.testTitle}</p>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={ts.testHelp}
            autoComplete="off"
            spellCheck={false}
            className="w-full max-w-md rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm focus:border-blue focus:outline-none"
          />
          {result ? (
            <div className="space-y-1 text-sm">
              <p className="text-muted">
                {ts.testTyped.replace('{typed}', result.tagId ? tagIdForDisplay(result.tagId) : result.typed)}
              </p>
              {(() => {
                const v = verdict(result)
                return (
                  <p className={v.ok ? 'text-success' : 'text-foreground'}>
                    {v.text}
                    {v.href ? (
                      <>
                        {' '}
                        <Link href={v.href} className="text-blue hover:text-blue-2">{ts.open}</Link>
                      </>
                    ) : null}
                  </p>
                )
              })()}
            </div>
          ) : null}
        </form>
      ) : null}
    </section>
  )
}
