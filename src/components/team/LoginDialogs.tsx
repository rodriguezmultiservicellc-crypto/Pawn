'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Key, UserSwitch } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { Footer, Modal } from '@/components/pos/Modal'
import {
  setCounterPinEnabledAction,
  setMemberPasswordAction,
  setMemberPinAction,
  setMemberUsernameAction,
} from '@/app/(staff)/team/login-actions'
import { setMyPinAction, setMyUsernameAction, switchClerkAction } from '@/app/(staff)/login-actions'
import { MyDevices } from './SignInDevices'

/**
 * Sign-in by username and the counter's PIN switch (patches/0195):
 *   CounterPinSwitch   Team, owner — the shop's switch (ShopLoginSwitch)
 *   MemberLoginForm    employee page (/team/[userId]), owner — a member's username, PIN, password
 *   MyLoginDialog      top bar — your own username and PIN
 *   SwitchClerkDialog  top bar — type a PIN, become that person
 */

const input =
  'block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const btn =
  'inline-flex items-center justify-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50'
const gold =
  'inline-flex items-center justify-center gap-1 rounded-md bg-gold px-3 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50'

function useErr() {
  const { t } = useI18n()
  return (code: string | undefined) =>
    code ? ((t.logins.errors as Record<string, string>)[code] ?? t.logins.errors.generic) : null
}

function Note({ ok, text }: { ok: boolean; text: string | null }) {
  if (!text) return null
  return <p className={`text-xs ${ok ? 'text-success' : 'text-danger'}`}>{text}</p>
}

/** A PIN box: digits only, never shown. */
function PinField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input
      type="password"
      inputMode="numeric"
      autoComplete="off"
      autoFocus={autoFocus}
      maxLength={8}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 8))}
      className={`${input} font-mono tracking-[0.4em]`}
    />
  )
}

export function CounterPinSwitch({ enabled }: { enabled: boolean }) {
  const { t } = useI18n()
  return (
    <ShopLoginSwitch
      icon={<UserSwitch size={16} weight="bold" />}
      title={t.logins.counterTitle}
      help={t.logins.counterHelp}
      enabled={enabled}
      save={setCounterPinEnabledAction}
    />
  )
}

/** One of the shop's sign-in switches on Team (owner). */
export function ShopLoginSwitch({
  icon,
  title,
  help,
  enabled,
  save,
}: {
  icon: React.ReactNode
  title: string
  help: string
  enabled: boolean
  save: (enabled: boolean) => Promise<{ ok: true } | { error: string }>
}) {
  const { t } = useI18n()
  const tl = t.logins
  const router = useRouter()
  const [pending, start] = useTransition()
  const [err, setErr] = useState<string | null>(null)
  const errText = useErr()
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {icon}
            {title}
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-muted">{help}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setErr(null)
              const r = await save(!enabled)
              if ('error' in r) setErr(errText(r.error))
              else router.refresh()
            })
          }
          className={`inline-flex h-9 items-center rounded-full border px-4 text-sm font-semibold ${
            enabled ? 'border-success bg-success/10 text-success' : 'border-border bg-background text-muted'
          }`}
        >
          {enabled ? tl.on : tl.off}
        </button>
      </div>
      <Note ok={false} text={err} />
    </section>
  )
}

export type LoginMember = {
  userId: string
  name: string
  username: string | null
  hasPin: boolean
  usernameOnly: boolean
  otherShops: boolean
  isYou: boolean
}

/** A person's username / PIN / password, on their employee page (/team/[userId]). */
export function MemberLoginForm({ member }: { member: LoginMember }) {
  const { t } = useI18n()
  const tl = t.logins
  const router = useRouter()
  const errText = useErr()
  const [pending, start] = useTransition()
  const [username, setUsernameValue] = useState(member.username ?? '')
  const [pin, setPinValue] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string | null }>({ ok: true, text: null })
  const canEditLogin = member.isYou || !member.otherShops

  const run = (fn: () => Promise<{ ok: true } | { error: string }>, after?: () => void) =>
    start(async () => {
      setMsg({ ok: true, text: null })
      const r = await fn()
      if ('error' in r) setMsg({ ok: false, text: errText(r.error) })
      else {
        setMsg({ ok: true, text: tl.saved })
        after?.()
        router.refresh()
      }
    })

  return (
      <div className="space-y-5">
        <section className="space-y-1">
          <span className="text-sm font-semibold text-foreground">{tl.username}</span>
          {canEditLogin ? (
            <div className="flex gap-2">
              <input
                value={username}
                onChange={(e) => setUsernameValue(e.target.value)}
                autoCapitalize="none"
                spellCheck={false}
                maxLength={30}
                className={`${input} font-mono`}
              />
              <button
                type="button"
                disabled={pending}
                className={btn}
                onClick={() => run(() => setMemberUsernameAction(member.userId, username.trim() || null))}
              >
                {tl.save}
              </button>
            </div>
          ) : (
            <p className="font-mono text-sm text-foreground">{member.username ?? tl.noUsername}</p>
          )}
          <p className="text-xs text-muted">{canEditLogin ? tl.usernameHelp : tl.otherShopsNote}</p>
        </section>

        <section className="space-y-1">
          <span className="text-sm font-semibold text-foreground">
            {tl.pin} · <span className="font-normal text-muted">{member.hasPin ? tl.hasPin : tl.noPin}</span>
          </span>
          <div className="flex gap-2">
            <PinField value={pin} onChange={setPinValue} />
            <button
              type="button"
              disabled={pending || pin.length < 4}
              className={btn}
              onClick={() => run(() => setMemberPinAction(member.userId, pin), () => setPinValue(''))}
            >
              {tl.setPin}
            </button>
            {member.hasPin ? (
              <button
                type="button"
                disabled={pending}
                className={`${btn} text-danger`}
                onClick={() => run(() => setMemberPinAction(member.userId, null))}
              >
                {tl.removePin}
              </button>
            ) : null}
          </div>
          <p className="text-xs text-muted">{tl.pinHelp}</p>
        </section>

        <section className="space-y-1">
          <span className="text-sm font-semibold text-foreground">{tl.newPassword}</span>
          {member.usernameOnly && !member.otherShops ? (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  maxLength={72}
                  className={`${input} font-mono`}
                />
                <button
                  type="button"
                  disabled={pending || password.length < 8}
                  className={btn}
                  onClick={() => run(() => setMemberPasswordAction(member.userId, password), () => setPassword(''))}
                >
                  {tl.setPassword}
                </button>
              </div>
              <p className="text-xs text-muted">{tl.newPasswordHelp}</p>
            </>
          ) : (
            <p className="text-xs text-muted">{member.otherShops ? tl.otherShopsNote : tl.hasEmailNote}</p>
          )}
        </section>

        <Note ok={msg.ok} text={msg.text} />
      </div>
  )
}

export function MyLoginDialog({
  username: initial,
  hasPin,
  onClose,
}: {
  username: string | null
  hasPin: boolean
  onClose: () => void
}) {
  const { t } = useI18n()
  const tl = t.logins
  const router = useRouter()
  const errText = useErr()
  const [pending, start] = useTransition()
  const [username, setUsernameValue] = useState(initial ?? '')
  const [pin, setPinValue] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string | null }>({ ok: true, text: null })
  const run = (fn: () => Promise<{ ok: true } | { error: string }>, after?: () => void) =>
    start(async () => {
      setMsg({ ok: true, text: null })
      const r = await fn()
      if ('error' in r) setMsg({ ok: false, text: errText(r.error) })
      else {
        setMsg({ ok: true, text: tl.saved })
        after?.()
        router.refresh()
      }
    })
  return (
    <Modal title={tl.mySignIn} onClose={onClose}>
      <div className="space-y-5">
        <p className="text-xs text-muted">{tl.myHelp}</p>
        <section className="space-y-1">
          <span className="text-sm font-semibold text-foreground">{tl.username}</span>
          <div className="flex gap-2">
            <input
              value={username}
              onChange={(e) => setUsernameValue(e.target.value)}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              className={`${input} font-mono`}
            />
            <button
              type="button"
              disabled={pending}
              className={btn}
              onClick={() => run(() => setMyUsernameAction(username.trim() || null))}
            >
              {tl.save}
            </button>
          </div>
          <p className="text-xs text-muted">{tl.usernameHelp}</p>
        </section>
        <section className="space-y-1">
          <span className="text-sm font-semibold text-foreground">
            {tl.pin} · <span className="font-normal text-muted">{hasPin ? tl.hasPin : tl.noPin}</span>
          </span>
          <div className="flex gap-2">
            <PinField value={pin} onChange={setPinValue} />
            <button
              type="button"
              disabled={pending || pin.length < 4}
              className={btn}
              onClick={() => run(() => setMyPinAction(pin), () => setPinValue(''))}
            >
              {tl.setPin}
            </button>
            {hasPin ? (
              <button
                type="button"
                disabled={pending}
                className={`${btn} text-danger`}
                onClick={() => run(() => setMyPinAction(null))}
              >
                {tl.removePin}
              </button>
            ) : null}
          </div>
          <p className="text-xs text-muted">{tl.pinHelp}</p>
        </section>
        <Note ok={msg.ok} text={msg.text} />
        <MyDevices />
      </div>
      <Footer>
        <button type="button" onClick={onClose} className={btn}>
          {tl.close}
        </button>
      </Footer>
    </Modal>
  )
}

export function SwitchClerkDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const tl = t.logins
  const errText = useErr()
  const [pending, start] = useTransition()
  const [pin, setPinValue] = useState('')
  const [err, setErr] = useState<string | null>(null)
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pin.length < 4) return
    start(async () => {
      setErr(null)
      const r = await switchClerkAction(pin)
      if ('error' in r) {
        setErr(errText(r.error))
        setPinValue('')
        return
      }
      if (r.same) {
        onClose()
        return
      }
      // A full reload: every screen, menu and permission is the new person's.
      window.location.reload()
    })
  }
  return (
    <Modal title={tl.switchTitle} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1">
          <span className="flex items-center gap-1 text-sm font-semibold text-foreground">
            <Key size={14} weight="bold" />
            {tl.switchHelp}
          </span>
          <PinField value={pin} onChange={setPinValue} autoFocus />
        </label>
        <Note ok={false} text={err} />
        <Footer>
          <button type="button" onClick={onClose} className={btn}>
            {tl.close}
          </button>
          <button type="submit" disabled={pending || pin.length < 4} className={gold}>
            {pending ? tl.switching : tl.switchClerk}
          </button>
        </Footer>
      </form>
    </Modal>
  )
}
