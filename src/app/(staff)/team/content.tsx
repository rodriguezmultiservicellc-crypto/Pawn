'use client'

import { useActionState, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CheckCircle,
  Link as LinkIcon,
  PaperPlaneTilt,
  UserPlus,
  Warning,
} from '@phosphor-icons/react'
import {
  inviteTeamMemberAction,
  changeMemberRoleAction,
  setMemberActiveAction,
  setMemberExtrasAction,
  type InviteState,
  type ChangeRoleState,
  type StaffRole,
} from './actions'
import { useI18n } from '@/lib/i18n/context'
import type { TenantRole } from '@/types/database-aliases'
import type { PermissionKey } from '@/lib/permissions/catalog'
import type { ShopRoleView } from '@/lib/permissions/roles-server'
import { PermissionTree } from '@/components/permissions/PermissionTree'
import { Footer, Modal } from '@/components/pos/Modal'
import { CounterPinSwitch, MemberLoginDialog } from '@/components/team/LoginDialogs'
import { shortDate } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type TeamMemberRow = {
  id: string
  userId: string
  email: string | null
  fullName: string | null
  role: TenantRole
  /** owner / chain_admin, base:<role> or shop:<uuid> (patches/0191). */
  roleChoice: string
  /** Powers given to this person on top of their role. */
  extras: PermissionKey[]
  isActive: boolean
  lastSignInAt: string | null
  memberSince: string
  isYou: boolean
  /** Sign-in (patches/0195). */
  username: string | null
  /** No real email: signs in with the username only. */
  usernameOnly: boolean
  /** Also a member of another shop: the owner never edits their username / password. */
  otherShops: boolean
  hasPin: boolean
}

const STAFF_ROLES: StaffRole[] = [
  'owner',
  'chain_admin',
  'manager',
  'pawn_clerk',
  'repair_tech',
  'appraiser',
]

const ROLE_LABELS: Record<TenantRole, string> = {
  owner: 'Owner',
  chain_admin: 'Chain admin',
  manager: 'Manager',
  pawn_clerk: 'Pawn clerk',
  repair_tech: 'Repair tech',
  appraiser: 'Appraiser',
  client: 'Customer (portal)',
}

const ROLE_HELP: Record<StaffRole, string> = {
  owner: 'Full access. Manages team, billing, settings, deletes.',
  chain_admin: 'Cross-shop access at chain HQ. Same powers as owner across child shops.',
  manager: 'Operations + reports. No team management or billing.',
  pawn_clerk: 'Pawn intake/redeem/extend, sales, customer mgmt. No reports beyond daily register.',
  repair_tech: 'Repair workflow only.',
  appraiser: 'Read-only on pawn intake. Can quote / counter. No write to ledger.',
}

export default function TeamContent({
  roles,
  tenantId,
  members,
  canManage,
  currentUserId,
  counterPinEnabled,
}: {
  roles: ShopRoleView[]
  tenantId: string
  members: TeamMemberRow[]
  canManage: boolean
  currentUserId: string
  counterPinEnabled: boolean
}) {
  // tenantId / currentUserId currently informational only — server
  // actions re-resolve the active tenant from getCtx() so we can't be
  // tricked by a stale cookie. Touch them so the props don't get
  // dropped by ESLint.
  void tenantId
  void currentUserId

  const active = members.filter((m) => m.isActive)
  const inactive = members.filter((m) => !m.isActive)

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">Team</h1>
        <p className="mt-1 text-sm text-muted">
          {active.length} active member{active.length === 1 ? '' : 's'}
          {inactive.length > 0
            ? ` · ${inactive.length} deactivated`
            : ''}
          .{' '}
          {canManage
            ? 'You can invite new members, change roles, and deactivate accounts.'
            : 'You can view the team but not change membership. Ask an owner.'}
        </p>
      </header>

      {canManage ? <CounterPinSwitch enabled={counterPinEnabled} /> : null}

      {canManage ? <InvitePanel roles={roles} /> : null}

      <MemberTable
        title="Active"
        members={active}
        roles={roles}
        canManage={canManage}
      />

      {inactive.length > 0 ? (
        <MemberTable
          title="Deactivated"
          members={inactive}
          roles={roles}
          canManage={canManage}
        />
      ) : null}
    </div>
  )
}

function InvitePanel({ roles }: { roles: ShopRoleView[] }) {
  const { t } = useI18n()
  const [state, formAction, pending] = useActionState<InviteState, FormData>(
    inviteTeamMemberAction,
    {},
  )
  const [copied, setCopied] = useState(false)
  // Send an invite link, or set the first password now (no link).
  const [how, setHow] = useState<'link' | 'password' | 'username'>('link')
  const [showPw, setShowPw] = useState(false)
  const tt = t.team
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])

  const onCopy = (link: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    navigator.clipboard.writeText(link).then(
      () => setCopied(true),
      () => undefined,
    )
  }

  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="flex items-center gap-1 px-1 text-sm font-semibold text-foreground">
        <UserPlus size={14} weight="bold" />
        <span>Invite a team member</span>
      </legend>

      <form action={formAction} className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-12">
        <fieldset className="md:col-span-12 flex flex-wrap items-center gap-2">
          <legend className="sr-only">{tt.howLabel}</legend>
          <span className="mr-1 text-sm font-medium text-foreground">{tt.howLabel}</span>
          {([['link', tt.howLink], ['password', tt.howPassword], ['username', tt.howUsername]] as const).map(([v, label]) => (
            <label
              key={v}
              className={`inline-flex h-9 cursor-pointer items-center rounded-full border px-3 text-sm font-semibold ${
                how === v ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
              }`}
            >
              <input type="radio" name="how" value={v} checked={how === v} onChange={() => setHow(v)} className="sr-only" />
              {label}
            </label>
          ))}
        </fieldset>

        {how === 'username' ? null : (
        <label className="md:col-span-4 block space-y-1">
          <span className="text-sm font-medium text-foreground">Email *</span>
          <input
            type="email"
            name="email"
            required
            placeholder="staff@yourshop.com"
            className="block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
            autoComplete="off"
          />
          {state.fieldErrors?.email ? (
            <span className="block text-xs text-danger">
              {(t.logins.errors as Record<string, string>)[state.fieldErrors.email] ?? state.fieldErrors.email}
            </span>
          ) : null}
        </label>
        )}

        {how === 'link' ? null : (
          <label className="md:col-span-4 block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.logins.username}
              {how === 'username' ? ' *' : ` (${t.logins.optional})`}
            </span>
            <input
              type="text"
              name="username"
              required={how === 'username'}
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="off"
              className="block w-full rounded-md border border-border bg-card px-3 py-2 font-mono text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
            />
            {state.fieldErrors?.username ? (
              <span className="block text-xs text-danger">
                {(t.logins.errors as Record<string, string>)[state.fieldErrors.username] ?? state.fieldErrors.username}
              </span>
            ) : (
              <span className="block text-xs text-muted">{t.logins.usernameHelp}</span>
            )}
          </label>
        )}

        <label className="md:col-span-3 block space-y-1">
          <span className="text-sm font-medium text-foreground">Full name</span>
          <input
            type="text"
            name="full_name"
            placeholder="optional"
            className="block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
          />
        </label>

        <label className="md:col-span-3 block space-y-1">
          <span className="text-sm font-medium text-foreground">Role *</span>
          <select
            name="role"
            required
            defaultValue="base:pawn_clerk"
            className="block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
          >
            <RoleOptions roles={roles} />
          </select>
          {state.fieldErrors?.role ? (
            <span className="block text-xs text-danger">
              {state.fieldErrors.role}
            </span>
          ) : null}
        </label>

        {how !== 'link' ? (
          <label className="md:col-span-10 block space-y-1">
            <span className="text-sm font-medium text-foreground">{tt.password} *</span>
            <span className="flex gap-2">
              <input
                type={showPw ? 'text' : 'password'}
                name="password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                className="block w-full rounded-md border border-border bg-card px-3 py-2 font-mono text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
              />
              <button
                type="button"
                onClick={() => setShowPw((x) => !x)}
                aria-pressed={showPw}
                className="shrink-0 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-background"
              >
                {tt.showPassword}
              </button>
            </span>
            {state.fieldErrors?.password ? (
              <span className="block text-xs text-danger">
                {(tt.errors as Record<string, string>)[state.fieldErrors.password] ?? state.fieldErrors.password}
              </span>
            ) : (
              <span className="block text-xs text-muted">{tt.passwordHelp}</span>
            )}
          </label>
        ) : null}

        <div className="md:col-span-2 flex items-end">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            <PaperPlaneTilt size={14} weight="bold" />
            {how !== 'link' ? (pending ? tt.adding : tt.addNow) : pending ? 'Inviting…' : 'Send invite'}
          </button>
        </div>
      </form>

      {state.error ? (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          <Warning size={14} weight="bold" />
          <span>{(tt.errors as Record<string, string>)[state.error] ?? translateInviteError(state.error)}</span>
        </div>
      ) : null}

      {state.ok && state.manualLink ? (
        <div className="mt-3 rounded-md border border-success/30 bg-success/5 p-3">
          <div className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle size={14} weight="bold" />
            <span>Invite created. Send this link to the new team member:</span>
          </div>
          <div className="mt-2 flex items-stretch gap-2">
            <input
              type="text"
              readOnly
              value={state.manualLink}
              onFocus={(e) => e.currentTarget.select()}
              className="block w-full min-w-0 rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground"
            />
            <button
              type="button"
              onClick={() => onCopy(state.manualLink!)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1.5 text-xs font-medium text-foreground hover:bg-background hover:text-foreground"
            >
              <LinkIcon size={12} weight="bold" />
              {copied ? 'Copied!' : 'Copy link'}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted">{t.team.inviteNewHelp}</p>
        </div>
      ) : null}

      {state.ok && state.delivered === 'username' ? (
        <div className="mt-3 rounded-md border border-success/30 bg-success/5 p-3" role="status">
          <div className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle size={14} weight="bold" />
            <span>{tt.passwordAddedTitle}</span>
          </div>
          <p className="mt-1 text-xs text-foreground">{t.logins.usernameAddedBody}</p>
        </div>
      ) : null}

      {state.ok && state.delivered === 'password' ? (
        <div className="mt-3 rounded-md border border-success/30 bg-success/5 p-3" role="status">
          <div className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle size={14} weight="bold" />
            <span>{tt.passwordAddedTitle}</span>
          </div>
          <p className="mt-1 text-xs text-foreground">{tt.passwordAddedBody}</p>
        </div>
      ) : null}

      {state.ok && state.delivered === 'existing' ? (
        <div
          className="mt-3 rounded-md border border-success/30 bg-success/5 p-3"
          role="status"
        >
          <div className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle size={14} weight="bold" />
            <span>{t.team.inviteExistingTitle}</span>
          </div>
          <p className="mt-1 text-xs text-foreground">
            {t.team.inviteExistingBody}
          </p>
          {how === 'password' ? <p className="mt-1 text-xs font-semibold text-foreground">{tt.passwordExistingNote}</p> : null}
        </div>
      ) : null}

      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer hover:text-foreground">
          Role descriptions
        </summary>
        <dl className="mt-2 space-y-1">
          {STAFF_ROLES.map((r) => (
            <div key={r}>
              <dt className="inline font-semibold text-foreground">
                {ROLE_LABELS[r]}:
              </dt>{' '}
              <dd className="inline">{ROLE_HELP[r]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </fieldset>
  )
}

function MemberTable({
  title,
  members,
  roles,
  canManage,
}: {
  title: string
  members: TeamMemberRow[]
  roles: ShopRoleView[]
  canManage: boolean
}) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-foreground">{title}</h2>
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-background text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Member</th>
              <th className="px-3 py-2 text-left font-medium">Role</th>
              <th className="px-3 py-2 text-left font-medium">Last sign-in</th>
              <th className="px-3 py-2 text-left font-medium">Joined</th>
              {canManage ? (
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {members.map((m) => (
              <MemberRow key={m.id} member={m} roles={roles} canManage={canManage} />
            ))}
            {members.length === 0 ? (
              <tr>
                <td
                  colSpan={canManage ? 5 : 4}
                  className="px-3 py-6 text-center text-sm text-muted"
                >
                  No members.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function MemberRow({
  member,
  roles,
  canManage,
}: {
  member: TeamMemberRow
  roles: ShopRoleView[]
  canManage: boolean
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const tp = t.permissions
  const [accessOpen, setAccessOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const tl = t.logins
  const shopRole = roles.find((r) => r.choice === member.roleChoice) ?? null
  const roleLabel = shopRole ? (shopRole.name ?? tp.baseRoles[shopRole.base]) : ROLE_LABELS[member.role]
  return (
    <tr className={member.isActive ? '' : 'bg-background/30 text-muted'}>
      <td className="px-3 py-2">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">
            {member.fullName ?? '—'}
            {member.isYou ? (
              <span className="ml-2 rounded-full bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted">
                you
              </span>
            ) : null}
          </span>
          <span className="font-mono text-[11px] text-muted">
            {member.usernameOnly ? tl.usernameOnly : (member.email ?? '(no email)')}
          </span>
          <span className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            {member.username ? <span className="font-mono text-foreground">@{member.username}</span> : null}
            {member.hasPin ? <span className="rounded-full bg-background px-1.5 py-0.5 font-semibold">{tl.hasPin}</span> : null}
            {canManage && member.isActive ? (
              <button type="button" onClick={() => setLoginOpen(true)} className="font-semibold text-blue hover:underline">
                {tl.signIn}
              </button>
            ) : null}
          </span>
          {loginOpen ? (
            <MemberLoginDialog
              member={{
                userId: member.userId,
                name: member.fullName ?? member.username ?? member.email ?? '—',
                username: member.username,
                hasPin: member.hasPin,
                usernameOnly: member.usernameOnly,
                otherShops: member.otherShops,
                isYou: member.isYou,
              }}
              onClose={() => setLoginOpen(false)}
            />
          ) : null}
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {canManage && member.isActive ? (
            <RoleSelector member={member} roles={roles} />
          ) : (
            <span className="inline-flex items-center rounded-full bg-background px-2 py-0.5 text-xs font-medium text-foreground">
              {roleLabel}
            </span>
          )}
          {member.extras.length > 0 ? (
            <span className="rounded-full bg-info/10 px-2 py-0.5 text-[11px] font-semibold text-info">
              {tp.extrasCount.replace("{n}", String(member.extras.length))}
            </span>
          ) : null}
          {canManage && member.isActive && shopRole ? (
            <button
              type="button"
              onClick={() => setAccessOpen(true)}
              className="text-xs font-semibold text-blue hover:underline"
            >
              {tp.editAccess}
            </button>
          ) : null}
        </div>
        {accessOpen && shopRole ? (
          <MemberAccessDialog member={member} role={shopRole} onClose={() => setAccessOpen(false)} />
        ) : null}
      </td>
      <td className="px-3 py-2 text-xs text-muted">
        {member.lastSignInAt
          ? shortDate(member.lastSignInAt, timeZone)
          : 'never'}
      </td>
      <td className="px-3 py-2 text-xs text-muted">
        {shortDate(member.memberSince, timeZone)}
      </td>
      {canManage ? (
        <td className="px-3 py-2 text-right">
          <ToggleActiveButton member={member} />
        </td>
      ) : null}
    </tr>
  )
}

function RoleSelector({ member, roles }: { member: TeamMemberRow; roles: ShopRoleView[] }) {
  const [state, formAction, pending] = useActionState<
    ChangeRoleState,
    FormData
  >(changeMemberRoleAction, {})

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="user_id" value={member.userId} />
      <select
        name="role"
        defaultValue={member.roleChoice}
        disabled={pending}
        className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10 disabled:opacity-50"
        onChange={(e) => {
          // Auto-submit on change for snappy UX.
          ;(e.currentTarget.form as HTMLFormElement | null)?.requestSubmit()
        }}
      >
        <RoleOptions roles={roles} />
      </select>
      {state.error ? (
        <span className="text-[10px] text-danger">
          {state.error === 'last_owner'
            ? 'last owner'
            : state.error}
        </span>
      ) : null}
    </form>
  )
}

function ToggleActiveButton({ member }: { member: TeamMemberRow }) {
  const [state, formAction, pending] = useActionState<
    { ok?: boolean; error?: string },
    FormData
  >(setMemberActiveAction, {})

  return (
    <form action={formAction} className="inline-flex items-center gap-2">
      <input type="hidden" name="user_id" value={member.userId} />
      <input
        type="hidden"
        name="is_active"
        value={member.isActive ? '' : 'on'}
      />
      <button
        type="submit"
        disabled={pending || member.isYou}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-50 ${
          member.isActive
            ? 'border-danger/30 bg-danger/5 text-danger hover:bg-danger/10'
            : 'border-success/30 bg-success/5 text-success hover:bg-success/10'
        }`}
        title={member.isYou ? 'You cannot deactivate yourself.' : undefined}
      >
        {pending
          ? '…'
          : member.isActive
            ? 'Deactivate'
            : 'Reactivate'}
      </button>
      {state.error ? (
        <span className="text-[10px] text-danger">
          {state.error === 'last_owner' ? 'last owner' : state.error}
        </span>
      ) : null}
    </form>
  )
}

function translateInviteError(reason: string): string {
  const map: Record<string, string> = {
    auth_invite_failed: 'Could not generate the invite link. Try again.',
    auth_lookup_failed: 'Could not find the new user account after invite.',
    membership_failed: 'Could not save the team-membership row.',
    app_url_not_configured:
      'The platform is misconfigured (NEXT_PUBLIC_APP_URL missing).',
  }
  return map[reason] ?? reason
}

/**
 * The role choices (patches/0191): owner and chain admin, the four standard
 * roles, then the roles the shop made (each says what it is built on).
 */
function RoleOptions({ roles }: { roles: ShopRoleView[] }) {
  const { t } = useI18n()
  const tp = t.permissions
  const custom = roles.filter((r) => !r.standard)
  return (
    <>
      <option value="owner">{ROLE_LABELS.owner}</option>
      <option value="chain_admin">{ROLE_LABELS.chain_admin}</option>
      {roles
        .filter((r) => r.standard)
        .map((r) => (
          <option key={r.choice} value={r.choice}>
            {tp.baseRoles[r.base]}
          </option>
        ))}
      {custom.length > 0 ? (
        <optgroup label={tp.custom}>
          {custom.map((r) => (
            <option key={r.choice} value={r.choice}>
              {r.name} ({tp.builtOn.replace('{base}', tp.baseRoles[r.base])})
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  )
}

/**
 * "What they can do": their role's powers (ticked, greyed) and the extras
 * given to this one person (patches/0191).
 */
function MemberAccessDialog({ member, role, onClose }: { member: TeamMemberRow; role: ShopRoleView; onClose: () => void }) {
  const { t } = useI18n()
  const tp = t.permissions
  const router = useRouter()
  const [extras, setExtras] = useState<Set<PermissionKey>>(new Set(member.extras))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const fromRole = new Set(role.permissions)

  function save() {
    setError(null)
    start(async () => {
      const r = await setMemberExtrasAction(member.userId, [...extras].filter((k) => !fromRole.has(k)))
      if (r.ok) {
        router.refresh()
        onClose()
      } else setError(tp.errors.generic)
    })
  }

  return (
    <Modal title={tp.accessTitle.replace('{name}', member.fullName ?? member.email ?? '')} onClose={onClose} size="xl">
      <p className="mb-3 text-sm text-muted">
        {tp.role}: <span className="font-semibold text-foreground">{role.name ?? tp.baseRoles[role.base]}</span>
        {' · '}
        {tp.extrasHelp}
      </p>
      <div className="max-h-[60vh] overflow-y-auto pr-1">
        <PermissionTree base={role.base} value={extras} onChange={setExtras} locked={fromRole} disabled={pending} />
      </div>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      <Footer>
        <button type="button" onClick={onClose} className="h-10 rounded-md border border-border px-4 text-sm font-semibold hover:bg-background">
          {t.common.cancel}
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-10 rounded-md bg-gold px-5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {t.common.save}
        </button>
      </Footer>
    </Modal>
  )
}
