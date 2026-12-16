'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ShoppingBag } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { CHANNEL_LABEL, channelUsable, type ChannelSummary } from '@/lib/channels/types'
import type { ItemListing } from '@/lib/channels/channels-server'
import { publishToChannelAction, removeFromChannelAction } from '@/app/(staff)/inventory/channel-actions'

const TONE: Record<string, string> = {
  pending: 'border-info/30 bg-info/10 text-info',
  live: 'border-success/30 bg-success/10 text-success',
  ended: 'border-border bg-background text-muted',
  error: 'border-danger/30 bg-danger/10 text-danger',
}

/**
 * Item page → Sales channels (patches/0275): the piece's listing on each
 * channel (state, quantity sent, last error), and Publish / Remove with
 * 'integrations.channels'. Shown only where the shop has a channel or the
 * piece has a listing.
 */
export function ItemChannelListings({
  itemId,
  channels,
  listings,
  canPublish,
}: {
  itemId: string
  channels: ChannelSummary[]
  listings: ItemListing[]
  canPublish: boolean
}) {
  const { t } = useI18n()
  const c = t.salesChannels
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const rows = channels.filter((ch) => channelUsable(ch) || listings.some((l) => l.kind === ch.kind))

  const act = (ch: ChannelSummary, mode: 'publish' | 'remove') => {
    if (!ch.id) return
    const id = ch.id
    setMsg(null)
    start(async () => {
      if (mode === 'publish') {
        const r = await publishToChannelAction(id, [itemId])
        if (!r.ok) setMsg({ ok: false, text: c.errors[r.error] })
        else if (r.skipped > 0) setMsg({ ok: false, text: c.publishedSkipped.replace('{n}', '1') })
        else setMsg({ ok: true, text: c.published.replace('{n}', '1').replace('{channel}', CHANNEL_LABEL[ch.kind]) })
      } else {
        const r = await removeFromChannelAction(id, [itemId])
        if (!r.ok) setMsg({ ok: false, text: c.errors[r.error] })
        else setMsg({ ok: true, text: c.removed.replace('{n}', String(r.removed)).replace('{channel}', CHANNEL_LABEL[ch.kind]) })
      }
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="item-channels-h">
      <h2 id="item-channels-h" className="flex items-center gap-2 text-base font-semibold text-foreground">
        <ShoppingBag size={18} /> {c.itemTitle}
      </h2>
      <p className="mt-1 text-xs text-muted">{c.itemOverwrite}</p>
      <ul className="mt-3 divide-y divide-border">
        {rows.map((ch) => {
          const l = listings.find((x) => x.kind === ch.kind)
          const on = !!l?.enabled
          return (
            <li key={ch.kind} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div className="min-w-0">
                <div className="font-semibold text-foreground">{CHANNEL_LABEL[ch.kind]}</div>
                {l ? (
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 font-medium ${TONE[l.status] ?? ''}`}>
                      {l.enabled ? c.listingStatus[l.status] : c.removedByStaff}
                    </span>
                    {l.pushedQuantity != null ? <span>{c.quantitySent.replace('{n}', String(l.pushedQuantity))}</span> : null}
                    {l.lastPushedAt ? <span>{absoluteTimestamp(l.lastPushedAt, timeZone)}</span> : null}
                    {l.lastError ? (
                      <span className="text-danger">
                        {c.lastError}: {l.lastError}
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-xs text-muted">{c.itemNone}</div>
                )}
              </div>
              {canPublish && channelUsable(ch) ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => act(ch, on ? 'remove' : 'publish')}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                    on ? 'border-border text-danger hover:border-danger' : 'border-border text-foreground hover:border-blue'
                  }`}
                >
                  {on ? c.remove : c.publish}
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
      {msg ? (
        <p role="status" className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
  )
}
