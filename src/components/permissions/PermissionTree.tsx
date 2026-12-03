'use client'

import { useEffect, useRef } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { PERMISSION_GROUPS, grantable, groupKeys, type BaseRole, type PermissionKey, type PermissionGroup } from '@/lib/permissions/catalog'

/**
 * The role tree (patches/0191): a group per section, a checkbox per thing
 * staff can do. Ticking a group ticks every key in it the role may hold.
 *
 * `locked` = keys shown ticked and greyed (what a person already gets from
 * their role, in the per-person extras view). A key the base role may never
 * hold (settings for a role not built on Manager) is greyed with a note.
 */
export function PermissionTree({
  base,
  value,
  onChange,
  locked,
  disabled,
}: {
  base: BaseRole
  value: ReadonlySet<PermissionKey>
  onChange: (next: Set<PermissionKey>) => void
  locked?: ReadonlySet<PermissionKey>
  disabled?: boolean
}) {
  const { t } = useI18n()
  const tp = t.permissions

  const editable = (k: PermissionKey) => !disabled && grantable(k, base) && !locked?.has(k)
  const on = (k: PermissionKey) => value.has(k) || !!locked?.has(k)

  function setKeys(keys: PermissionKey[], next: boolean) {
    const out = new Set(value)
    for (const k of keys) {
      if (!editable(k)) continue
      if (next) out.add(k)
      else out.delete(k)
    }
    onChange(out)
  }

  return (
    <div className="space-y-3">
      {PERMISSION_GROUPS.map((g) => (
        <Group key={g} group={g} label={tp.groups[g]}>
          {(keys) => {
            const changeable = keys.filter(editable)
            const count = keys.filter(on).length
            return {
              all: count === keys.length,
              some: count > 0 && count < keys.length,
              canToggle: changeable.length > 0,
              toggle: (next: boolean) => setKeys(changeable, next),
              rows: keys.map((k) => (
                <label
                  key={k}
                  className={`flex min-h-9 items-start gap-2 rounded-md px-2 py-1 text-sm ${editable(k) ? 'cursor-pointer hover:bg-background' : 'text-muted'}`}
                >
                  <input
                    type="checkbox"
                    checked={on(k)}
                    disabled={!editable(k)}
                    onChange={(e) => setKeys([k], e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-gold"
                  />
                  <span>
                    {(tp.keys as Record<string, string>)[k] ?? k}
                    {!grantable(k, base) ? <span className="ml-2 text-xs text-muted">· {tp.managerOnly}</span> : null}
                    {locked?.has(k) ? <span className="ml-2 text-xs text-muted">· {tp.fromRole}</span> : null}
                  </span>
                </label>
              )),
            }
          }}
        </Group>
      ))}
    </div>
  )
}

function Group({
  group,
  label,
  children,
}: {
  group: PermissionGroup
  label: string
  children: (keys: PermissionKey[]) => {
    all: boolean
    some: boolean
    canToggle: boolean
    toggle: (next: boolean) => void
    rows: React.ReactNode
  }
}) {
  const keys = groupKeys(group)
  const g = children(keys)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = g.some
  }, [g.some])
  if (keys.length === 0) return null
  return (
    <fieldset className="rounded-xl border border-border bg-card p-3">
      <legend className="px-1">
        <label className={`flex items-center gap-2 text-sm font-bold text-foreground ${g.canToggle ? 'cursor-pointer' : ''}`}>
          <input
            ref={ref}
            type="checkbox"
            checked={g.all}
            disabled={!g.canToggle}
            onChange={(e) => g.toggle(e.target.checked)}
            className="h-4 w-4 accent-gold"
          />
          {label}
        </label>
      </legend>
      <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">{g.rows}</div>
    </fieldset>
  )
}
