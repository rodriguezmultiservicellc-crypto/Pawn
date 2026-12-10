'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDate } from '@/lib/format/money'
import type { TeamMemberRow } from '@/lib/team/members'
import type { ShopRoleView } from '@/lib/permissions/roles-server'
import { MemberLoginForm } from '@/components/team/LoginDialogs'
import { MemberDevices } from '@/components/team/SignInDevices'
import type { SignInDevice } from '@/lib/auth/sign-in-devices'
import { MemberAccessDialog, RoleSelector, ToggleActiveButton } from '../content'

/** One employee: sign-in + PIN, role + what they can do, active. */
export default function EmployeeContent({
  member,
  roles,
  canManage,
  counterPinEnabled,
  oneDeviceEnabled,
  devices,
}: {
  member: TeamMemberRow
  roles: ShopRoleView[]
  canManage: boolean
  counterPinEnabled: boolean
  oneDeviceEnabled: boolean
  /** Their open sign-ins; null = not yours to see. */
  devices: SignInDevice[] | null
}) {
  const { t } = useI18n()
  const tl = t.logins
  const tp = t.permissions
  const timeZone = useShopTimeZone()
  const [accessOpen, setAccessOpen] = useState(false)
  const name = member.fullName ?? member.username ?? member.email ?? '—'
  const shopRole = roles.find((r) => r.choice === member.roleChoice) ?? null
  const roleLabel = shopRole ? (shopRole.name ?? tp.baseRoles[shopRole.base]) : member.role
  const card = 'rounded-xl border border-border bg-card p-5'

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/team" className="inline-flex items-center gap-1 text-sm font-semibold text-blue hover:underline">
          <ArrowLeft size={14} weight="bold" />
          {tl.employeeBack}
        </Link>
        <h1 className="mt-2 font-display text-3xl font-bold text-navy">{name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
          <span className="font-mono">{member.usernameOnly ? tl.usernameOnly : (member.email ?? '—')}</span>
          {member.username ? <span className="font-mono text-foreground">@{member.username}</span> : null}
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              member.isActive ? 'bg-success/10 text-success' : 'bg-background text-muted'
            }`}
          >
            {member.isActive ? tl.employeeActive : tl.employeeInactive}
          </span>
        </div>
      </div>

      <section className={card}>
        <h2 className="mb-1 text-sm font-semibold text-foreground">{tl.employeeSignIn}</h2>
        {!counterPinEnabled ? <p className="mb-3 text-xs text-warning">{tl.employeePinOff}</p> : null}
        {canManage && member.isActive ? (
          <div className="mt-3">
            <MemberLoginForm
              member={{
                userId: member.userId,
                name,
                username: member.username,
                hasPin: member.hasPin,
                usernameOnly: member.usernameOnly,
                otherShops: member.otherShops,
                isYou: member.isYou,
              }}
            />
          </div>
        ) : (
          <div className="mt-2 space-y-1 text-sm">
            <p>
              {tl.username}: <span className="font-mono">{member.username ?? tl.noUsername}</span>
            </p>
            <p>
              {tl.pin}: {member.hasPin ? tl.hasPin : tl.noPin}
            </p>
            <p className="text-xs text-muted">{tl.employeeViewOnly}</p>
          </div>
        )}
      </section>

      {devices ? (
        <section className={card}>
          <h2 className="mb-2 text-sm font-semibold text-foreground">{tl.devicesTitle}</h2>
          <MemberDevices
            userId={member.userId}
            name={name}
            devices={devices}
            isYou={member.isYou}
            otherShops={member.otherShops}
            canManage={canManage}
            oneDeviceEnabled={oneDeviceEnabled}
            severalDevices={member.severalDevices}
            quickIntakeOnly={member.quickIntakeOnly}
            lockable={!member.isYou && member.role !== 'owner' && member.role !== 'chain_admin'}
          />
        </section>
      ) : null}

      <section className={card}>
        <h2 className="mb-3 text-sm font-semibold text-foreground">{tl.employeeRole}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {canManage && member.isActive ? (
            <RoleSelector member={member} roles={roles} />
          ) : (
            <span className="rounded-full bg-background px-2 py-0.5 text-sm font-medium text-foreground">{roleLabel}</span>
          )}
          {member.extras.length > 0 ? (
            <span className="rounded-full bg-info/10 px-2 py-0.5 text-xs font-semibold text-info">
              {tp.extrasCount.replace('{n}', String(member.extras.length))}
            </span>
          ) : null}
          {canManage && member.isActive && shopRole ? (
            <button type="button" onClick={() => setAccessOpen(true)} className="text-sm font-semibold text-blue hover:underline">
              {tp.editAccess}
            </button>
          ) : null}
        </div>
        {accessOpen && shopRole ? (
          <MemberAccessDialog member={member} role={shopRole} onClose={() => setAccessOpen(false)} />
        ) : null}
      </section>

      <section className={card}>
        <h2 className="mb-3 text-sm font-semibold text-foreground">{tl.employeeStatus}</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted">{tl.employeeLastSignIn}</dt>
          <dd>{member.lastSignInAt ? shortDate(member.lastSignInAt, timeZone) : tl.employeeNever}</dd>
          <dt className="text-muted">{tl.employeeJoined}</dt>
          <dd>{shortDate(member.memberSince, timeZone)}</dd>
        </dl>
        {canManage ? (
          <div className="mt-4">
            <ToggleActiveButton member={member} />
          </div>
        ) : null}
      </section>
    </div>
  )
}
