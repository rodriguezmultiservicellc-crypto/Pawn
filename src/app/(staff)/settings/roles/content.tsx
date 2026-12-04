'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Plus, UsersThree } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { BASE_ROLES, PERMISSION_KEYS, defaultPermissions, grantable, isBaseRole, type BaseRole, type PermissionKey } from '@/lib/permissions/catalog'
import type { ShopRoleView } from '@/lib/permissions/roles-server'
import { PermissionTree } from '@/components/permissions/PermissionTree'
import { RoleMenuTree } from '@/components/permissions/RoleMenuTree'
import type { RoleMenuBlock } from '@/lib/nav/role-menu'
import type { MenuLabelOverride } from '@/lib/nav/menu-layout'
import { deleteRoleAction, saveRoleAction, type RoleActionResult } from './actions'

const INPUT =
  'block w-full rounded-xl border-2 border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-blue disabled:opacity-60'

/** Settings > Roles (patches/0191): the list on the left, the role tree on the right. */
export default function RolesContent({
  roles,
  menuBlocks,
  menuLabels,
}: {
  roles: ShopRoleView[]
  /** The store's side menu, to tick per role (patches/0203). */
  menuBlocks: RoleMenuBlock[]
  menuLabels: Record<string, MenuLabelOverride>
}) {
  const { t } = useI18n()
  const tp = t.permissions
  const [selected, setSelected] = useState<string>(roles.find((r) => r.base === 'pawn_clerk')?.choice ?? roles[0]?.choice ?? 'new')

  const roleName = (r: ShopRoleView) => r.name ?? tp.baseRoles[r.base]
  const people = (n: number) => (n === 0 ? tp.nobody : n === 1 ? tp.peopleOne : tp.people.replace('{n}', String(n)))
  const current = selected === 'new' ? null : (roles.find((r) => r.choice === selected) ?? null)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-blue hover:underline">
        <ArrowLeft size={14} />
        {t.settingsHub.title}
      </Link>
      <header>
        <h1 className="font-display text-2xl font-bold">{tp.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{tp.intro}</p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <nav aria-label={tp.title} className="space-y-1">
          {roles.map((r) => (
            <button
              key={r.choice}
              type="button"
              onClick={() => setSelected(r.choice)}
              aria-current={selected === r.choice ? 'true' : undefined}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm ${
                selected === r.choice ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">{roleName(r)}</span>
                <span className={`block text-xs ${selected === r.choice ? 'text-white/70' : 'text-muted'}`}>
                  {r.standard ? tp.standard : tp.builtOn.replace('{base}', tp.baseRoles[r.base])}
                </span>
              </span>
              <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${selected === r.choice ? 'text-white/80' : 'text-muted'}`}>
                <UsersThree size={12} />
                {r.memberCount}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelected('new')}
            className={`flex w-full items-center gap-1 rounded-xl border border-dashed px-3 py-2 text-sm font-semibold ${
              selected === 'new' ? 'border-navy text-navy' : 'border-border text-blue hover:border-blue'
            }`}
          >
            <Plus size={14} weight="bold" />
            {tp.newRole}
          </button>
          <p className="pt-3 text-xs text-muted">{tp.ownerOnlyNote}</p>
        </nav>

        <RoleEditor
          key={selected}
          role={current}
          people={people}
          onSaved={setSelected}
          menuBlocks={menuBlocks}
          menuLabels={menuLabels}
        />
      </div>
    </div>
  )
}

function RoleEditor({
  role,
  people,
  onSaved,
  menuBlocks,
  menuLabels,
}: {
  role: ShopRoleView | null
  people: (n: number) => string
  onSaved: (choice: string) => void
  menuBlocks: RoleMenuBlock[]
  menuLabels: Record<string, MenuLabelOverride>
}) {
  const { t } = useI18n()
  const tp = t.permissions
  const router = useRouter()
  const isNew = role == null
  const [base, setBase] = useState<BaseRole>(role?.base ?? 'pawn_clerk')
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [keys, setKeys] = useState<Set<PermissionKey>>(new Set(role?.permissions ?? defaultPermissions('pawn_clerk')))
  const [menuHidden, setMenuHidden] = useState<Set<string>>(new Set(role?.menuHidden ?? []))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const errorText = (r: RoleActionResult) => (r.ok ? '' : (tp.errors as Record<string, string>)[r.error] ?? tp.errors.generic)

  function save() {
    setMessage(null)
    start(async () => {
      const r = await saveRoleAction({
        choice: role?.choice ?? 'new',
        name,
        description,
        base: isNew ? base : undefined,
        permissions: [...keys],
        menuHidden: [...menuHidden],
      })
      if (r.ok) {
        setMessage({ ok: true, text: tp.saved })
        router.refresh()
        if (r.choice && r.choice !== role?.choice) onSaved(r.choice)
      } else setMessage({ ok: false, text: errorText(r) })
    })
  }

  function remove() {
    if (!role) return
    if (!role.standard && !window.confirm(tp.deleteConfirm.replace('{name}', role.name ?? ''))) return
    setMessage(null)
    start(async () => {
      const r = await deleteRoleAction(role.choice)
      if (r.ok) {
        router.refresh()
        if (!role.standard && r.choice) onSaved(r.choice)
        else {
          setKeys(new Set(defaultPermissions(role.base)))
          setMenuHidden(new Set())
        }
      } else setMessage({ ok: false, text: errorText(r) })
    })
  }

  return (
    <section className="space-y-4">
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-foreground">
            {isNew ? tp.newRole : role.standard ? tp.baseRoles[role.base] : role.name}
          </h2>
          {role ? <span className="text-sm text-muted">{people(role.memberCount)}</span> : null}
        </div>

        {isNew || !role.standard ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-semibold">{tp.name}</span>
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-semibold">{tp.descriptionLabel}</span>
              <input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} className={INPUT} />
            </label>
          </div>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-semibold">{tp.builtOnLabel}</span>
          <select
            value={base}
            disabled={!isNew}
            onChange={(e) => {
              const b = e.target.value
              if (!isBaseRole(b)) return
              setBase(b)
              // Start from that role's standard powers; drop what it may not hold.
              setKeys(new Set(defaultPermissions(b)))
            }}
            className={`${INPUT} sm:w-64`}
          >
            {BASE_ROLES.map((b) => (
              <option key={b} value={b}>
                {tp.baseRoles[b]}
              </option>
            ))}
          </select>
          <span className="block text-xs text-muted">{tp.builtOnHelp}</span>
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setKeys(new Set(PERMISSION_KEYS.filter((k) => grantable(k, base))))}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background"
          >
            {tp.selectAll}
          </button>
          <button type="button" onClick={() => setKeys(new Set())} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background">
            {tp.selectNone}
          </button>
        </div>
      </div>

      <PermissionTree base={base} value={keys} onChange={setKeys} disabled={pending} />

      <RoleMenuTree blocks={menuBlocks} labels={menuLabels} hidden={menuHidden} onChange={setMenuHidden} disabled={pending} />

      {message ? (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-success' : 'text-danger'}`}>
          {message.text}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="inline-flex h-11 items-center rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {tp.save}
        </button>
        {role?.standard && role.edited ? (
          <button type="button" onClick={remove} disabled={pending} className="h-11 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-background">
            {tp.resetDefaults}
          </button>
        ) : null}
        {role && !role.standard ? (
          <button
            type="button"
            onClick={remove}
            disabled={pending || role.memberCount > 0}
            title={role.memberCount > 0 ? tp.errors.inUse : undefined}
            className="h-11 rounded-xl border border-danger/40 px-4 text-sm font-semibold text-danger hover:bg-danger/5 disabled:opacity-50"
          >
            {tp.delete}
          </button>
        ) : null}
      </div>
    </section>
  )
}
