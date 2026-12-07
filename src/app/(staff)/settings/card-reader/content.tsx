'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, CreditCard, Trash, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  pairReaderAction,
  removeReaderAction,
  setChargeModeAction,
  setupOnlinePaymentsAction,
  adoptReaderAction,
  type ReaderActionResult,
} from './actions'
import type { StripeChargeMode } from '@/lib/stripe/terminal'
import { TipsCard, type ReaderTipsView } from './TipsCard'
import { ReaderScreenCard } from './ReaderScreenCard'

export type CardReaderView = {
  canEdit: boolean
  isSuperadmin: boolean
  /** STRIPE_SECRET_KEY (the RMS platform key) is set. */
  platformKeySet: boolean
  /** settings.stripe_charge_mode (patches/0087). */
  mode: StripeChargeMode
  ownKeySaved: boolean
  /** Online payments can be taken on the chosen account (patches/0183). */
  onlineReady: boolean
  /** The chosen account is set up — card charges can run. */
  ready: boolean
  testMode: boolean
  account: { id: string; name: string | null; live: boolean } | null
  reader: { id: string; label: string | null } | null
  live: { status: 'online' | 'offline' | null; deviceType: string | null; serial: string | null } | null
  /** Other readers already registered on this Stripe account. */
  existing: { id: string; label: string | null; deviceType: string | null; status: 'online' | 'offline' | null }[]
  /** Tips on the reader (patches/0096). */
  tips: ReaderTipsView
}

const INPUT =
  'block h-11 w-full rounded-xl border-2 border-border bg-background px-4 text-sm text-foreground outline-none transition-colors focus:border-blue focus-visible:outline-3 focus-visible:outline-blue'
const GOLD =
  'inline-flex h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-45'

export default function CardReaderContent({ view }: { view: CardReaderView }) {
  const { t } = useI18n()
  const c = t.cardReader
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [code, setCode] = useState('')
  const [label, setLabel] = useState('')

  const canPair = view.canEdit && view.ready
  const [mode, setMode] = useState<StripeChargeMode>(view.mode)
  const [key, setKey] = useState('')
  const modes: StripeChargeMode[] = view.isSuperadmin ? ['connect', 'own_key', 'platform'] : view.mode === 'platform' ? ['connect', 'own_key', 'platform'] : ['connect', 'own_key']
  const modeLabel = { connect: c.modeConnect, own_key: c.modeOwnKey, platform: c.modePlatform }
  const modeHelp = { connect: c.modeConnectHelp, own_key: c.modeOwnKeyHelp, platform: c.modePlatformHelp }

  const show = (r: ReaderActionResult) => {
    if (r.ok) {
      setMsg(
        r.online && !r.online.ok
          ? { ok: false, text: c.onlineSavedButFailed.replace('{reason}', c.onlineErrors[r.online.error].replace('{detail}', r.online.detail ?? '')) }
          : { ok: true, text: r.online?.ok ? c.onlineSetupDone : c.saved },
      )
      setCode('')
      setLabel('')
      setKey('')
    } else {
      setMsg({ ok: false, text: c.errors[r.error].replace('{detail}', r.detail ?? '') })
    }
  }

  const status = view.live?.status
  const statusText = status === 'online' ? c.statusOnline : status === 'offline' ? c.statusOffline : c.statusUnknown
  const statusCls = status === 'online' ? 'text-success' : status === 'offline' ? 'text-danger' : 'text-muted'

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <CreditCard size={28} className="text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{c.title}</h1>
          <p className="text-sm text-muted">{c.subtitle}</p>
        </div>
        <Link href="/settings" className="ml-auto inline-flex items-center gap-1 text-sm text-blue hover:text-blue-2">
          <ArrowLeft size={14} /> {t.nav.settings}
        </Link>
      </div>

      {!view.platformKeySet && view.mode !== 'own_key' ? (
        <Notice text={c.stripeMissing} />
      ) : !view.ready ? (
        <Notice
          text={c.notConnected}
          link={
            view.mode === 'connect' ? (
              <Link href="/settings/integrations" className="font-semibold text-blue hover:text-blue-2">
                {c.connectLink}
              </Link>
            ) : undefined
          }
        />
      ) : null}

      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{c.accountTitle}</h2>
          <p className="mt-1 text-sm text-muted">{c.accountHelp}</p>
          <p className="mt-2 text-sm text-foreground">
            {view.account
              ? c.accountCurrent.replace('{name}', view.account.name ?? '—').replace('{id}', view.account.id)
              : c.accountUnknown}
            {view.account ? (
              <span
                className={`ml-2 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                  view.account.live ? 'bg-danger/10 text-danger' : 'bg-info/10 text-info'
                }`}
              >
                {view.account.live ? c.live : c.test}
              </span>
            ) : null}
          </p>
        </div>
        <fieldset disabled={!view.canEdit || pending} className="space-y-2">
          <legend className="sr-only">{c.accountTitle}</legend>
          {modes.map((m) => (
            <label key={m} className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-4 py-3 has-[:checked]:border-blue">
              <input
                type="radio"
                name="stripe_mode"
                value={m}
                checked={mode === m}
                disabled={m === 'platform' && !view.isSuperadmin}
                onChange={() => setMode(m)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-semibold text-foreground">{modeLabel[m]}</span>
                <span className="block text-xs text-muted">{modeHelp[m]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === 'own_key' && view.canEdit ? (
          <label className="block space-y-1">
            <span className="block text-sm font-semibold text-foreground">{c.ownKey}</span>
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={c.ownKeyPlaceholder}
              className={`${INPUT} font-mono`}
            />
            {view.ownKeySaved ? <span className="block text-xs text-muted">{c.ownKeyStored}</span> : null}
          </label>
        ) : null}
        {view.canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={
                pending ||
                (mode === view.mode && (mode !== 'own_key' || !key.trim())) ||
                (mode === 'own_key' && !key.trim() && !view.ownKeySaved)
              }
              onClick={() => {
                // Another account unlinks the reader (it belongs to one account) — ask first.
                if (view.reader && mode !== view.mode && !confirm(c.accountChangeConfirm.replace('{label}', view.reader.label ?? view.reader.id))) return
                setMsg(null)
                start(async () => show(await setChargeModeAction({ mode, key })))
              }}
              className={GOLD}
            >
              {c.saveAccount}
            </button>
            {view.reader ? <span className="text-xs text-muted">{c.accountChangeNote}</span> : null}
          </div>
        ) : null}
        {view.mode === 'own_key' && view.ownKeySaved ? (
          <div className="rounded-xl border border-border bg-background px-4 py-3">
            <div className="text-sm font-semibold text-foreground">{c.onlineTitle}</div>
            <p className={`mt-1 text-sm ${view.onlineReady ? 'text-success' : 'text-warning'}`}>
              {view.onlineReady ? c.onlineReady : c.onlineOff}
            </p>
            {/* Also when ready: replaces the endpoint, e.g. after
                STRIPE_API_VERSION changes (the endpoint keeps the version it
                was created with). */}
            {view.canEdit ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setMsg(null)
                  start(async () => show(await setupOnlinePaymentsAction()))
                }}
                className={view.onlineReady
                  ? 'mt-3 inline-flex h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-45'
                  : `${GOLD} mt-3`}
              >
                {view.onlineReady ? c.onlineSetupAgain : c.onlineSetup}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {view.reader ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{c.paired}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="text-lg font-semibold text-foreground">{view.reader.label ?? view.reader.id}</div>
            <div className={`text-sm font-semibold ${statusCls}`}>{statusText}</div>
            {view.live?.deviceType ? (
              <div className="text-sm text-muted">
                {c.device}: <span className="font-mono text-foreground">{view.live.deviceType}</span>
              </div>
            ) : null}
            <div className="text-sm text-muted">
              {c.readerId}: <span className="font-mono text-foreground">{view.reader.id}</span>
            </div>
            {view.canEdit ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!confirm(c.removeConfirm.replace('{label}', view.reader?.label ?? view.reader?.id ?? ''))) return
                  setMsg(null)
                  start(async () => show(await removeReaderAction()))
                }}
                className="ml-auto inline-flex h-11 items-center gap-2 rounded-md border border-border px-4 text-sm font-semibold text-danger hover:bg-background disabled:opacity-45"
              >
                <Trash size={16} /> {c.remove}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {view.canEdit && view.existing.length > 0 ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{c.existingTitle}</h2>
            <p className="mt-1 text-sm text-muted">{c.existingHelp}</p>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {view.existing.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span className="font-semibold text-foreground">{r.label ?? r.id}</span>
                {r.deviceType ? <span className="font-mono text-xs text-muted">{r.deviceType}</span> : null}
                <span
                  className={`text-xs font-semibold ${
                    r.status === 'online' ? 'text-success' : r.status === 'offline' ? 'text-danger' : 'text-muted'
                  }`}
                >
                  {r.status === 'online' ? c.statusOnline : r.status === 'offline' ? c.statusOffline : c.statusUnknown}
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setMsg(null)
                    start(async () => show(await adoptReaderAction(r.id)))
                  }}
                  className="ml-auto inline-flex h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-45"
                >
                  {c.useReader}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view.canEdit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!canPair) return
            setMsg(null)
            start(async () => show(await pairReaderAction({ registration_code: code, label })))
          }}
          className="space-y-4 rounded-xl border border-border bg-card p-5"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            {view.reader ? c.replaceTitle : c.pairTitle}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="block text-sm font-semibold text-foreground">{c.code}</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                disabled={!canPair}
                className={`${INPUT} font-mono`}
              />
              <span className="block text-xs text-muted">{c.codeHelp}</span>
              {view.testMode ? <span className="block text-xs text-info">{c.testHint}</span> : null}
            </label>
            <label className="block space-y-1">
              <span className="block text-sm font-semibold text-foreground">{c.label}</span>
              <input
                value={label}
                maxLength={60}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={c.labelPlaceholder}
                disabled={!canPair}
                className={INPUT}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={!canPair || pending || !code.trim() || !label.trim()} className={GOLD}>
              <CreditCard size={16} weight="bold" />
              {pending ? c.pairing : c.pair}
            </button>
            {msg ? (
              <span role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
                {msg.text}
              </span>
            ) : null}
          </div>
        </form>
      ) : null}

      <TipsCard tips={view.tips} canEdit={view.canEdit} hasReader={!!view.reader} />
      <ReaderScreenCard canEdit={view.canEdit} hasReader={!!view.reader} />
    </div>
  )
}

function Notice({ text, link }: { text: string; link?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-2 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm text-foreground">
      <WarningCircle size={18} className="mt-0.5 shrink-0 text-warning" />
      <span className="flex-1">{text}</span>
      {link}
    </div>
  )
}
