'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import {
  MENU_GROUP_KEY,
  MENU_LINKS,
  menuLinkModuleOn,
  type MenuGroupId,
  type MenuLink,
} from '@/lib/nav/menu-links'
import { saveTenantMenuAction } from './actions'

type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean }

/** The menu as blocks: a lone link, or a group row with its links under it. */
type Block = { top: MenuLink; children: MenuLink[] }

const BLOCKS: Block[] = (() => {
  const out: Block[] = []
  const byGroup = new Map<MenuGroupId, Block>()
  for (const link of MENU_LINKS) {
    if (!link.group) {
      out.push({ top: link, children: [] })
    } else if (link.isGroup) {
      const block = { top: link, children: [] }
      byGroup.set(link.group, block)
      out.push(block)
    } else {
      byGroup.get(link.group)?.children.push(link)
    }
  }
  return out
})()

/**
 * Admin > Tenants > Menu: tick the links this store's side menu shows
 * (patches/0178). Saved as the UNTICKED ones (tenants.menu_hidden_links).
 */
export default function TenantMenuContent({
  tenantId,
  tenantName,
  modules,
  initialHidden,
}: {
  tenantId: string
  tenantName: string
  modules: Modules
  initialHidden: string[]
}) {
  const { t } = useI18n()
  const tm = t.admin.tenants.menuPage
  const router = useRouter()
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden))
  const [saved, setSaved] = useState<Set<string>>(() => new Set(initialHidden))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const dirty = hidden.size !== saved.size || [...hidden].some((k) => !saved.has(k))
  const shownCount = MENU_LINKS.filter(
    (l) => !hidden.has(l.key) && !(l.group && hidden.has(MENU_GROUP_KEY[l.group])),
  ).length

  const toggle = (key: string, show: boolean) => {
    setMsg(null)
    setHidden((prev) => {
      const next = new Set(prev)
      if (show) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const save = () => {
    setMsg(null)
    start(async () => {
      const r = await saveTenantMenuAction(tenantId, [...hidden])
      if (!r.ok) {
        setMsg({ ok: false, text: tm.errors[r.error] })
        return
      }
      setHidden(new Set(r.hidden))
      setSaved(new Set(r.hidden))
      setMsg({ ok: true, text: tm.saved })
      router.refresh()
    })
  }

  const row = (link: MenuLink, opts: { child?: boolean; groupOff?: boolean }) => {
    const moduleOn = menuLinkModuleOn(link, modules)
    const checked = !hidden.has(link.key)
    return (
      <label
        key={link.key}
        className={`flex items-center gap-3 py-1.5 text-sm ${opts.child ? 'pl-7' : ''} ${
          opts.groupOff ? 'text-muted' : 'text-foreground'
        }`}
      >
        <input
          type="checkbox"
          className="h-4 w-4 accent-gold"
          checked={checked}
          disabled={pending}
          onChange={(e) => toggle(link.key, e.target.checked)}
        />
        <span className={link.isGroup || !link.group ? 'font-semibold' : ''}>{t.nav[link.label]}</span>
        {link.key.startsWith('/') ? <span className="font-mono text-xs text-muted">{link.key}</span> : null}
        {!moduleOn ? (
          <span className="rounded-md bg-background px-2 py-0.5 text-xs text-muted">{tm.moduleOff}</span>
        ) : null}
        {opts.groupOff && checked ? <span className="text-xs text-muted">{tm.hiddenWithGroup}</span> : null}
      </label>
    )
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/admin/tenants" className="text-sm text-blue hover:underline">
          ← {tm.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold">{tm.title.replace('{store}', tenantName)}</h1>
        <p className="mt-1 text-sm text-text-secondary">{tm.intro}</p>
        <p className="mt-1 text-sm text-text-secondary">{tm.notPermission}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending || !dirty}
          className="rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {pending ? tm.saving : tm.save}
        </button>
        <button
          type="button"
          onClick={() => {
            setMsg(null)
            setHidden(new Set())
          }}
          disabled={pending || hidden.size === 0}
          className="rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
        >
          {tm.showAll}
        </button>
        <span className="text-sm text-muted">
          {tm.count.replace('{shown}', String(shownCount)).replace('{total}', String(MENU_LINKS.length))}
        </span>
        {dirty ? <span className="text-sm text-warning">{tm.unsaved}</span> : null}
      </div>

      {msg ? (
        <p
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${
            msg.ok ? 'border-success/40 bg-success/10 text-foreground' : 'border-danger/40 bg-danger/10 text-danger'
          }`}
        >
          {msg.text}
        </p>
      ) : null}

      <div className="rounded-xl border border-border bg-card p-4">
        {BLOCKS.map((b) => {
          const groupOff = !!b.top.isGroup && hidden.has(b.top.key)
          return (
            <div key={b.top.key} className="border-b border-border py-2 last:border-0">
              {row(b.top, {})}
              {b.children.map((c) => row(c, { child: true, groupOff }))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
