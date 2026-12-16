'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ShoppingBag } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { CHANNEL_LABEL, channelUsable, type ChannelSummary } from '@/lib/channels/types'
import { publishToChannelAction, removeFromChannelAction } from '@/app/(staff)/inventory/channel-actions'

/**
 * Inventory list → selection bar: "Publish to…" / "Remove from…" a sales
 * channel (patches/0275). Shown with 'integrations.channels'. With no
 * channel connected the buttons explain instead of acting.
 */
export function ChannelBulkMenu({
  channels,
  itemIds,
  onDone,
}: {
  channels: ChannelSummary[]
  itemIds: string[]
  onDone?: () => void
}) {
  const { t } = useI18n()
  const c = t.salesChannels
  const router = useRouter()
  const [open, setOpen] = useState<'publish' | 'remove' | null>(null)
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const usable = channels.filter(channelUsable)

  const run = (mode: 'publish' | 'remove', ch: ChannelSummary) => {
    if (!ch.id) return
    const channelId = ch.id
    setOpen(null)
    setMsg(null)
    start(async () => {
      const name = CHANNEL_LABEL[ch.kind]
      if (mode === 'publish') {
        const r = await publishToChannelAction(channelId, itemIds)
        if (!r.ok) {
          setMsg({ ok: false, text: c.errors[r.error] })
          return
        }
        const parts = [c.published.replace('{n}', String(r.published)).replace('{channel}', name)]
        if (r.already > 0) parts.push(c.publishedAlready.replace('{n}', String(r.already)))
        if (r.skipped > 0) parts.push(c.publishedSkipped.replace('{n}', String(r.skipped)))
        setMsg({ ok: true, text: parts.join(' ') })
      } else {
        const r = await removeFromChannelAction(channelId, itemIds)
        if (!r.ok) {
          setMsg({ ok: false, text: c.errors[r.error] })
          return
        }
        setMsg({ ok: true, text: c.removed.replace('{n}', String(r.removed)).replace('{channel}', name) })
      }
      onDone?.()
      router.refresh()
    })
  }

  const button =
    'inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:border-blue disabled:opacity-50'

  return (
    <span className="relative inline-flex flex-wrap items-center gap-2">
      {(['publish', 'remove'] as const).map((mode) => (
        <span key={mode} className="relative">
          <button
            type="button"
            className={button}
            disabled={pending}
            aria-expanded={open === mode}
            onClick={() => {
              setMsg(null)
              if (usable.length === 0) {
                setMsg({ ok: false, text: c.noneConnected })
                return
              }
              setOpen(open === mode ? null : mode)
            }}
          >
            <ShoppingBag size={16} /> {mode === 'publish' ? c.publishTo : c.removeFrom}
          </button>
          {open === mode ? (
            <span className="absolute left-0 top-full z-20 mt-1 flex min-w-44 flex-col rounded-xl border border-border bg-card p-1 shadow-lg">
              {usable.map((ch) => (
                <button
                  key={ch.kind}
                  type="button"
                  className="rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-background"
                  onClick={() => run(mode, ch)}
                >
                  {CHANNEL_LABEL[ch.kind]}
                </button>
              ))}
            </span>
          ) : null}
        </span>
      ))}
      {msg ? (
        <span role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </span>
      ) : null}
    </span>
  )
}
