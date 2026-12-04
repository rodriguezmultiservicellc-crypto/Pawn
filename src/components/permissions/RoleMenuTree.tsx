'use client'

import { useEffect, useRef } from 'react'
import { useI18n } from '@/lib/i18n/context'
import type { MenuLabelOverride } from '@/lib/nav/menu-layout'
import type { MenuLink } from '@/lib/nav/menu-links'
import type { RoleMenuBlock } from '@/lib/nav/role-menu'

/**
 * Settings > Roles → "Side menu" (patches/0203): a checkbox per link of the
 * store's menu, ticked = the role sees it. `hidden` holds the UNTICKED keys
 * (a group's own key hides the whole group), the same shape the store's menu
 * uses. Display only — permissions stay the gate.
 */
export function RoleMenuTree({
  blocks,
  labels,
  hidden,
  onChange,
  disabled,
}: {
  blocks: RoleMenuBlock[]
  labels: Record<string, MenuLabelOverride>
  hidden: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  disabled?: boolean
}) {
  const { t, lang } = useI18n()
  const tp = t.permissions
  // The store's own name for a link (Admin > Menu), else the program's.
  const name = (l: MenuLink) => labels[l.key]?.[lang] ?? t.nav[l.label]

  function setLink(key: string, show: boolean) {
    const next = new Set(hidden)
    if (show) next.delete(key)
    else next.add(key)
    onChange(next)
  }

  /** A link inside a group: showing it while the whole group is hidden shows
   *  the group with only that link. */
  function setChild(group: RoleMenuBlock, key: string, show: boolean) {
    const next = new Set(hidden)
    if (show && next.has(group.link.key)) {
      next.delete(group.link.key)
      for (const c of group.children ?? []) if (c.key !== key) next.add(c.key)
    }
    if (show) next.delete(key)
    else next.add(key)
    onChange(next)
  }

  function setGroup(group: RoleMenuBlock, show: boolean) {
    const next = new Set(hidden)
    if (show) {
      next.delete(group.link.key)
      for (const c of group.children ?? []) next.delete(c.key)
    } else next.add(group.link.key)
    onChange(next)
  }

  const lone = blocks.filter((b) => !b.children)
  const groups = blocks.filter((b) => b.children)

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-base font-bold text-foreground">{tp.menuTitle}</h3>
        <p className="text-sm text-muted">{tp.menuIntro}</p>
      </div>
      <fieldset className="rounded-xl border border-border bg-card p-3">
        <legend className="px-1 text-sm font-bold text-foreground">{tp.menuMain}</legend>
        <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
          {lone.map((b) => (
            <Row key={b.link.key} label={name(b.link)} checked={!hidden.has(b.link.key)} disabled={disabled} onChange={(v) => setLink(b.link.key, v)} />
          ))}
        </div>
      </fieldset>
      {groups.map((g) => {
        const groupOff = hidden.has(g.link.key)
        const kids = g.children ?? []
        const shown = groupOff ? 0 : kids.filter((c) => !hidden.has(c.key)).length
        return (
          <GroupBox
            key={g.link.key}
            label={name(g.link)}
            all={!groupOff && shown === kids.length}
            some={!groupOff && shown < kids.length}
            disabled={disabled}
            onChange={(v) => setGroup(g, v)}
          >
            {kids.map((c) => (
              <Row
                key={c.key}
                label={name(c)}
                checked={!groupOff && !hidden.has(c.key)}
                disabled={disabled}
                onChange={(v) => setChild(g, c.key, v)}
              />
            ))}
          </GroupBox>
        )
      })}
      <p className="text-xs text-muted">{tp.menuNote}</p>
    </section>
  )
}

function Row({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`flex min-h-9 items-start gap-2 rounded-md px-2 py-1 text-sm ${disabled ? 'text-muted' : 'cursor-pointer hover:bg-background'}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-gold"
      />
      <span>{label}</span>
    </label>
  )
}

function GroupBox({
  label,
  all,
  some,
  disabled,
  onChange,
  children,
}: {
  label: string
  all: boolean
  some: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some
  }, [some])
  return (
    <fieldset className="rounded-xl border border-border bg-card p-3">
      <legend className="px-1">
        <label className={`flex items-center gap-2 text-sm font-bold text-foreground ${disabled ? '' : 'cursor-pointer'}`}>
          <input
            ref={ref}
            type="checkbox"
            checked={all}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 accent-gold"
          />
          {label}
        </label>
      </legend>
      <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}
