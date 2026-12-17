'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DeviceMobile, Devices, Monitor, SignOut } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { usePlanUserError } from './PlanUsersCard'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDateTime } from '@/lib/format/money'
import { createClient } from '@/lib/supabase/client'
import type { SignInDevice } from '@/lib/auth/sign-in-devices'
import { mySignInsAction, signOutEverywhereAction } from '@/app/(staff)/login-actions'
import {
  setMemberSeveralDevicesAction,
  setMemberQuickIntakeOnlyAction,
  setOneDeviceAction,
  signOutMemberEverywhereAction,
} from '@/app/(staff)/team/login-actions'
import { ShopLoginSwitch } from './LoginDialogs'

/**
 * Sign-ins on devices (patches/0225):
 *   OneDeviceSwitch   Team, owner — the shop's "one device per person"
 *   MemberDevices     employee page — where they are signed in, the
 *                     exception, Sign out everywhere (owner, or yourself)
 *   MyDevices         top bar → My sign-in — yours, Sign out everywhere
 */

const btn =
  'inline-flex items-center justify-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50'

function useErr() {
  const { t } = useI18n()
  const planUserError = usePlanUserError()
  return (code: string) =>
    (t.logins.errors as Record<string, string>)[code] ?? planUserError(code) ?? t.logins.errors.generic
}

export function OneDeviceSwitch({ enabled }: { enabled: boolean }) {
  const { t } = useI18n()
  return (
    <ShopLoginSwitch
      icon={<Devices size={16} weight="bold" />}
      title={t.logins.oneDeviceTitle}
      help={t.logins.oneDeviceHelp}
      enabled={enabled}
      save={setOneDeviceAction}
    />
  )
}

function DeviceList({ devices }: { devices: SignInDevice[] }) {
  const { t } = useI18n()
  const tl = t.logins
  const timeZone = useShopTimeZone()
  if (devices.length === 0) return <p className="text-sm text-muted">{tl.devicesNone}</p>
  return (
    <ul className="divide-y divide-border rounded-xl border border-border">
      {devices.map((d) => {
        const phone = d.os === 'iPhone' || d.os === 'Android'
        const name =
          d.browser && d.os
            ? tl.deviceOn.replace('{browser}', d.browser).replace('{os}', d.os)
            : (d.browser ?? d.os ?? tl.deviceUnknown)
        return (
          <li key={d.id} className="flex items-start gap-3 px-3 py-2 text-sm">
            {phone ? (
              <DeviceMobile size={18} className="mt-0.5 shrink-0 text-muted" />
            ) : (
              <Monitor size={18} className="mt-0.5 shrink-0 text-muted" />
            )}
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                {name}
                {d.current ? (
                  <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
                    {tl.thisDevice}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted">
                {tl.deviceSignedIn.replace('{date}', shortDateTime(d.signedInAt, timeZone))}
                {d.lastActiveAt ? ` · ${tl.deviceLastActive.replace('{date}', shortDateTime(d.lastActiveAt, timeZone))}` : ''}
                {d.ip ? <span className="font-mono"> · {d.ip}</span> : null}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** After signing yourself out everywhere: this device too. */
async function leaveThisDevice() {
  await createClient().auth.signOut({ scope: 'local' })
  window.location.assign('/login?ended=everywhere')
}

/** The employee page's devices card body. */
export function MemberDevices({
  userId,
  name,
  devices,
  isYou,
  otherShops,
  canManage,
  oneDeviceEnabled,
  severalDevices,
  quickIntakeOnly,
  lockable,
}: {
  userId: string
  name: string
  devices: SignInDevice[]
  isYou: boolean
  otherShops: boolean
  canManage: boolean
  oneDeviceEnabled: boolean
  severalDevices: boolean
  /** Locked to Repair quick intake here (patches/0226). */
  quickIntakeOnly: boolean
  /** Not you, not an owner / chain admin. */
  lockable: boolean
}) {
  const { t } = useI18n()
  const tl = t.logins
  const router = useRouter()
  const errText = useErr()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const canSignOut = isYou || (canManage && !otherShops)

  const signOutAll = () => {
    if (!window.confirm(isYou ? tl.signOutEverywhereConfirm : tl.signOutMemberConfirm.replace('{name}', name))) return
    start(async () => {
      setMsg(null)
      const r = isYou ? await signOutEverywhereAction() : await signOutMemberEverywhereAction(userId)
      if ('error' in r) return setMsg({ ok: false, text: errText(r.error) })
      if (isYou) return leaveThisDevice()
      setMsg({ ok: true, text: tl.signOutEverywhereDone })
      router.refresh()
    })
  }

  const toggleSeveral = () =>
    start(async () => {
      setMsg(null)
      const r = await setMemberSeveralDevicesAction(userId, !severalDevices)
      if ('error' in r) setMsg({ ok: false, text: errText(r.error) })
      else router.refresh()
    })

  const toggleQuickIntake = () =>
    start(async () => {
      setMsg(null)
      const r = await setMemberQuickIntakeOnlyAction(userId, !quickIntakeOnly)
      if ('error' in r) setMsg({ ok: false, text: errText(r.error) })
      else router.refresh()
    })

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{tl.devicesHelp}</p>
      <DeviceList devices={devices} />
      {canSignOut ? (
        <button type="button" disabled={pending || devices.length === 0} onClick={signOutAll} className={`${btn} text-danger`}>
          <SignOut size={14} weight="bold" />
          {tl.signOutEverywhere}
        </button>
      ) : canManage ? (
        <p className="text-xs text-muted">{tl.signOutOtherShops}</p>
      ) : null}
      {canManage ? (
        oneDeviceEnabled ? (
          <label className="flex items-start gap-2 pt-1 text-sm">
            <input type="checkbox" checked={severalDevices} disabled={pending} onChange={toggleSeveral} className="mt-1" />
            <span>
              <span className="font-medium text-foreground">{tl.severalDevices}</span>
              <span className="block text-xs text-muted">{tl.severalDevicesHelp}</span>
            </span>
          </label>
        ) : (
          <p className="text-xs text-muted">{tl.oneDeviceOff}</p>
        )
      ) : null}
      {canManage && (lockable || quickIntakeOnly) ? (
        <label className="flex items-start gap-2 pt-1 text-sm">
          <input type="checkbox" checked={quickIntakeOnly} disabled={pending} onChange={toggleQuickIntake} className="mt-1" />
          <span>
            <span className="font-medium text-foreground">{tl.quickIntakeOnly}</span>
            <span className="block text-xs text-muted">{tl.quickIntakeOnlyHelp}</span>
          </span>
        </label>
      ) : null}
      {msg ? <p className={`text-xs ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </div>
  )
}

/** Your own devices, inside My sign-in. */
export function MyDevices() {
  const { t } = useI18n()
  const tl = t.logins
  const errText = useErr()
  const [devices, setDevices] = useState<SignInDevice[] | null>(null)
  const [pending, start] = useTransition()
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void mySignInsAction().then((r) => {
      if (!live) return
      if ('error' in r) setErr(errText(r.error))
      else setDevices(r.devices)
    })
    return () => {
      live = false
    }
    // errText is rebuilt every render; reading once on open is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <section className="space-y-2">
      <span className="text-sm font-semibold text-foreground">{tl.devicesTitle}</span>
      <p className="text-xs text-muted">{tl.myDevicesHelp}</p>
      {devices ? <DeviceList devices={devices} /> : null}
      <button
        type="button"
        disabled={pending}
        className={`${btn} text-danger`}
        onClick={() => {
          if (!window.confirm(tl.signOutEverywhereConfirm)) return
          start(async () => {
            setErr(null)
            const r = await signOutEverywhereAction()
            if ('error' in r) setErr(errText(r.error))
            else await leaveThisDevice()
          })
        }}
      >
        <SignOut size={14} weight="bold" />
        {tl.signOutEverywhere}
      </button>
      {err ? <p className="text-xs text-danger">{err}</p> : null}
    </section>
  )
}
