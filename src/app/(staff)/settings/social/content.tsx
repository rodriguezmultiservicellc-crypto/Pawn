'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { InstagramLogo } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import type { SocialError } from '@/lib/social/channels'
import type { SocialView } from '@/lib/social/channels-server'
import { disconnectSocialChannelAction, pickInstagramAccountAction } from './actions'

export default function SocialSettingsContent({
  tenantId,
  view,
  error,
  connected,
}: {
  tenantId: string
  view: SocialView
  error: SocialError | null
  connected: 'connected' | 'reconnected' | 'pick' | null
}) {
  const { t } = useI18n()
  const x = t.social
  const router = useRouter()
  const [pending, start] = useTransition()
  const [actionError, setActionError] = useState<SocialError | null>(null)
  const [confirming, setConfirming] = useState(false)
  const ig = view.instagram
  const startHref = `/api/social/instagram/start?store=${tenantId}`
  const shownError = actionError ?? error

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: SocialError }>) {
    setActionError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) return setActionError(r.error)
      setConfirming(false)
      router.replace('/settings/social')
      router.refresh()
    })
  }

  return (
    <div className="max-w-3xl space-y-5">
      <header>
        <Link href="/settings" className="text-sm font-semibold text-blue hover:underline">
          {t.settingsHub.title}
        </Link>
        <h1 className="mt-1 flex items-center gap-2 font-display text-2xl font-bold text-foreground">
          <InstagramLogo size={24} weight="bold" />
          {x.title}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">{x.subtitle}</p>
      </header>

      {shownError ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {x.errors[shownError]}
        </p>
      ) : null}
      {!shownError && connected && connected !== 'pick' ? (
        <p role="status" className="rounded-xl border border-success/40 bg-success/5 px-4 py-3 text-sm font-semibold text-success">
          {connected === 'reconnected' ? x.reconnectedOk : x.connectedOk}
        </p>
      ) : null}

      <section className="rounded-xl border border-border bg-card p-5">
        {!view.configured ? (
          <p className="text-sm text-text-secondary">{x.notSetUp}</p>
        ) : !ig ? (
          <div className="space-y-3">
            <h2 className="font-semibold text-foreground">{x.connectTitle}</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
              <li>{x.needProfessional}</li>
              <li>{x.needBrowser}</li>
              <li>{x.whatSolDoes}</li>
            </ul>
            {/* A plain link: the sign-in leaves Sol and comes back to the callback. */}
            <a href={startHref} className={`${PRIMARY_BTN} inline-flex items-center gap-2`}>
              <InstagramLogo size={18} weight="bold" />
              {x.connectBtn}
            </a>
          </div>
        ) : ig.status === 'pending' ? (
          <div className="space-y-3">
            <h2 className="font-semibold text-foreground">{x.pickTitle}</h2>
            <p className="text-sm text-text-secondary">{x.pickHelp}</p>
            <ul className="divide-y divide-border">
              {ig.pending.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span className="font-semibold text-foreground">@{a.username}</span>
                  <button type="button" disabled={pending} onClick={() => run(() => pickInstagramAccountAction(ig.id, a.id))} className={`${PRIMARY_BTN} h-9 px-3`}>
                    {pending ? x.saving : x.pickBtn}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" disabled={pending} onClick={() => run(() => disconnectSocialChannelAction(ig.id))} className={OUTLINE_BTN}>
              {x.cancelPick}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              {ig.pictureUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- the account's own picture on Meta's CDN
                <img src={ig.pictureUrl} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full border border-border object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background">
                  <InstagramLogo size={22} />
                </span>
              )}
              <div>
                <div className="font-semibold text-foreground">@{ig.username}</div>
                <div className="text-sm text-text-secondary">{ig.connectedAt ? x.connectedOn.replace('{d}', ig.connectedAt.slice(0, 10)) : null}</div>
              </div>
              <span
                className={`ml-auto rounded-md px-2 py-0.5 text-xs font-semibold ${ig.status === 'connected' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}
              >
                {ig.status === 'connected' ? x.statusConnected : x.statusNeedsReconnect}
              </span>
            </div>
            {ig.status === 'needs_reconnect' ? (
              <div className="rounded-md border border-danger/30 bg-danger/5 p-3 text-sm">
                <p className="text-danger">{x.needsReconnectHelp}</p>
                <a href={startHref} className={`${PRIMARY_BTN} mt-2 inline-flex items-center gap-2`}>
                  {x.reconnectBtn}
                </a>
              </div>
            ) : null}
            {ig.tokenExpiresAt ? <p className="text-sm text-warning">{x.expiresOn.replace('{d}', ig.tokenExpiresAt.slice(0, 10))}</p> : null}
            {ig.status === 'connected' ? <p className="text-sm text-text-secondary">{x.postingSoon}</p> : null}
            {!confirming ? (
              <button type="button" onClick={() => setConfirming(true)} className={OUTLINE_BTN}>
                {x.disconnectBtn}
              </button>
            ) : (
              <div className="rounded-md border border-border bg-background p-3 text-sm">
                <p className="text-foreground">{x.disconnectConfirm.replace('{name}', ig.username ?? '')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={pending} onClick={() => run(() => disconnectSocialChannelAction(ig.id))} className={PRIMARY_BTN}>
                    {pending ? x.saving : x.disconnectBtn}
                  </button>
                  <button type="button" disabled={pending} onClick={() => setConfirming(false)} className={OUTLINE_BTN}>
                    {x.keep}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
