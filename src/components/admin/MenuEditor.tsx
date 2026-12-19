'use client'

import { useMemo, useState, useTransition, type DragEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowUp,
  DotsSixVertical,
  PencilSimple,
  Plus,
  X,
} from '@phosphor-icons/react'
import { I18nProvider, useI18n } from '@/lib/i18n/context'
import { getDictionary, type Language } from '@/lib/i18n/config'
import { Sidebar } from '@/components/layout/Sidebar'
import type { TenantRole, TenantType } from '@/types/database-aliases'
import { effectivePermissions } from '@/lib/permissions/effective'
import {
  MENU_LINKS,
  menuLinkModuleOn,
  type MenuLink,
} from '@/lib/nav/menu-links'
import {
  addMenuDivider,
  defaultMenuLayout,
  MENU_DIVIDER,
  MENU_LABEL_MAX,
  moveMenuItem,
  moveMenuItemToGroup,
  nudgeMenuItem,
  removeMenuDivider,
  type MenuBlock,
  type MenuLabelOverride,
  type MenuLayout,
  type MenuPos,
} from '@/lib/nav/menu-layout'

type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean; has_voice_answering?: boolean; has_phone_system?: boolean; has_shipping_labels?: boolean }

export type MenuSaveResult =
  | { ok: true; hidden: string[]; layout: MenuLayout | null }
  | { ok: false; error: 'invalid' | 'not_found' | 'failed' }

const PREVIEW_ROLES: TenantRole[] = ['owner', 'chain_admin', 'manager', 'pawn_clerk', 'repair_tech', 'appraiser']

const LINK = new Map<string, MenuLink>(MENU_LINKS.map((l) => [l.key, l]))
const EN_NAV = getDictionary('en').nav
const ES_NAV = getDictionary('es').nav

function snapshot(hidden: Set<string>, blocks: MenuBlock[], labels: Record<string, MenuLabelOverride>): string {
  const cleanLabels = Object.entries(labels)
    .map(([k, v]) => [k, (v.en ?? '').trim(), (v.es ?? '').trim()])
    .filter(([, en, es]) => en || es)
    .sort()
  return JSON.stringify([[...hidden].sort(), blocks, cleanLabels])
}

/**
 * The WYSIWYG side-menu editor (Admin > Tenants > Menu and Admin > Store
 * types > Menu; patches/0178-0180). Left: the menu as rows — drag or arrow
 * to move (into / out of groups too), tick to show, pencil to rename EN +
 * ES, dividers. Right: the REAL staff Sidebar drawn from the layout being
 * edited, as a chosen role and language. Saves through `onSave` (a bound
 * server action), which cleans everything again.
 */
export function MenuEditor({
  initialHidden,
  initialLayout,
  modules,
  previewTenant,
  consignmentEnabled,
  showModuleBadges,
  onSave,
  previewStyle,
}: {
  initialHidden: string[]
  initialLayout: MenuLayout
  modules: Modules
  previewTenant?: { tenant_type: TenantType | null; parent_tenant_id: string | null }
  consignmentEnabled: boolean
  /** A store shows "module off" on links its modules hide; a store type does not. */
  showModuleBadges: boolean
  onSave: (hidden: string[], layout: MenuLayout) => Promise<MenuSaveResult>
  /** The menu colors + font being edited next to it (patches/0231): the
   *  preview draws with them. */
  previewStyle?: unknown
}) {
  const { t, lang } = useI18n()
  const te = t.admin.menuEditor
  const router = useRouter()
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden))
  const [blocks, setBlocks] = useState<MenuBlock[]>(initialLayout.blocks)
  const [labels, setLabels] = useState<Record<string, MenuLabelOverride>>(initialLayout.labels)
  const [saved, setSaved] = useState(() => snapshot(new Set(initialHidden), initialLayout.blocks, initialLayout.labels))
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dragFrom, setDragFrom] = useState<MenuPos | null>(null)
  const [dropAt, setDropAt] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const [previewRole, setPreviewRole] = useState<TenantRole>('owner')
  const [previewLang, setPreviewLang] = useState<Language>(lang)
  // The menu "as" a role shows what that STANDARD role may do (patches/0191):
  // its default permissions; owner / chain_admin = everything.
  const previewPermissions = useMemo(
    () => [...effectivePermissions({ role: previewRole, stored: null, extras: [] })],
    [previewRole],
  )

  const layout: MenuLayout = useMemo(() => ({ v: 1, blocks, labels }), [blocks, labels])
  const dirty = snapshot(hidden, blocks, labels) !== saved

  const nameOf = (key: string, l: Language = lang) => {
    const link = LINK.get(key)
    if (!link) return key
    const own = labels[key]?.[l]?.trim()
    return own || (l === 'es' ? ES_NAV : EN_NAV)[link.label]
  }

  const groupBlocks = blocks
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => !!b.children)

  const groupHidden = (b: MenuBlock) => hidden.has(b.key)
  const shownCount = blocks.reduce((n, b) => {
    if (b.key === MENU_DIVIDER) return n
    const self = hidden.has(b.key) ? 0 : 1
    const kids = (b.children ?? []).filter((c) => !hidden.has(c) && !groupHidden(b)).length
    return n + self + kids
  }, 0)

  const edit = (fn: () => void) => {
    setMsg(null)
    fn()
  }

  const toggleShown = (key: string, show: boolean) =>
    edit(() =>
      setHidden((prev) => {
        const next = new Set(prev)
        if (show) next.delete(key)
        else next.add(key)
        return next
      }),
    )

  const setLabel = (key: string, l: Language, value: string) =>
    edit(() =>
      setLabels((prev) => {
        const cur = { ...(prev[key] ?? {}) }
        if (value) cur[l] = value.slice(0, MENU_LABEL_MAX)
        else delete cur[l]
        const next = { ...prev }
        if (cur.en || cur.es) next[key] = cur
        else delete next[key]
        return next
      }),
    )

  const save = () => {
    setMsg(null)
    start(async () => {
      const r = await onSave([...hidden], layout)
      if (!r.ok) {
        setMsg({ ok: false, text: t.admin.tenants.menuPage.errors[r.error] })
        return
      }
      const nextLayout = r.layout ?? defaultMenuLayout()
      const nextHidden = new Set(r.hidden)
      setHidden(nextHidden)
      setBlocks(nextLayout.blocks)
      setLabels(nextLayout.labels)
      setSaved(snapshot(nextHidden, nextLayout.blocks, nextLayout.labels))
      setMsg({ ok: true, text: te.saved })
      router.refresh()
    })
  }

  // ── drag and drop ──
  const posId = (p: MenuPos) => (p.child === undefined ? `${p.block}` : `${p.block}.${p.child}`)
  const canDrop = (to: MenuPos) => !!dragFrom && moveMenuItem(blocks, dragFrom, to) !== blocks
  const dropProps = (to: MenuPos) => ({
    onDragOver: (e: DragEvent) => {
      if (!canDrop(to)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (dropAt !== posId(to)) setDropAt(posId(to))
    },
    onDragLeave: () => setDropAt((cur) => (cur === posId(to) ? null : cur)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      if (dragFrom) edit(() => setBlocks(moveMenuItem(blocks, dragFrom, to)))
      setDragFrom(null)
      setDropAt(null)
    },
  })
  const dragProps = (from: MenuPos) => ({
    draggable: !pending,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', posId(from))
      setDragFrom(from)
    },
    onDragEnd: () => {
      setDragFrom(null)
      setDropAt(null)
    },
  })
  const dropLine = (to: MenuPos) =>
    dropAt === posId(to) ? 'border-t-2 border-t-blue' : 'border-t-2 border-t-transparent'

  const iconBtn =
    'flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-background hover:text-foreground disabled:opacity-30'

  const arrows = (pos: MenuPos, count: number) => {
    const i = pos.child ?? pos.block
    return (
      <>
        <button type="button" className={iconBtn} title={te.moveUp} aria-label={te.moveUp} disabled={pending || i === 0} onClick={() => edit(() => setBlocks(nudgeMenuItem(blocks, pos, -1)))}>
          <ArrowUp size={14} />
        </button>
        <button type="button" className={iconBtn} title={te.moveDown} aria-label={te.moveDown} disabled={pending || i >= count - 1} onClick={() => edit(() => setBlocks(nudgeMenuItem(blocks, pos, 1)))}>
          <ArrowDown size={14} />
        </button>
      </>
    )
  }

  const linkRow = (key: string, pos: MenuPos, opts: { count: number; parent?: MenuBlock }) => {
    const link = LINK.get(key)
    if (!link) return null
    const isGroup = !!link.isGroup
    const shown = !hidden.has(key)
    const underHiddenGroup = !!opts.parent && groupHidden(opts.parent)
    const renamed = !!labels[key]?.en?.trim() || !!labels[key]?.es?.trim()
    const moduleOff = showModuleBadges && !menuLinkModuleOn(link, modules)
    const currentGroup = opts.parent?.key ?? ''
    return (
      <div key={key} {...dropProps(pos)} className={dropLine(pos)}>
        <div
          {...dragProps(pos)}
          className={`flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 ${opts.parent ? 'ml-7' : ''} ${
            dragFrom && posId(dragFrom) === posId(pos) ? 'opacity-40' : ''
          } hover:bg-background`}
        >
          <span className="cursor-grab text-muted" title={te.drag} aria-hidden>
            <DotsSixVertical size={16} weight="bold" />
          </span>
          <input
            type="checkbox"
            className="h-4 w-4 accent-gold"
            checked={shown}
            disabled={pending}
            aria-label={te.show.replace('{name}', nameOf(key))}
            onChange={(e) => toggleShown(key, e.target.checked)}
          />
          <span className={`${isGroup || !opts.parent ? 'font-semibold' : ''} ${!shown || underHiddenGroup ? 'text-muted line-through' : 'text-foreground'}`}>
            {nameOf(key)}
          </span>
          {renamed ? <span className="rounded-md bg-gold/15 px-1.5 py-0.5 text-xs text-foreground">{te.renamed}</span> : null}
          {key.startsWith('/') ? <span className="font-mono text-xs text-muted">{key}</span> : null}
          {moduleOff ? <span className="rounded-md bg-background px-2 py-0.5 text-xs text-muted">{te.moduleOff}</span> : null}
          {underHiddenGroup && shown ? <span className="text-xs text-muted">{te.hiddenWithGroup}</span> : null}
          <span className="ml-auto flex items-center gap-1">
            {!isGroup ? (
              <select
                aria-label={te.moveTo}
                title={te.moveTo}
                className="h-7 rounded-lg border border-border bg-card px-1 text-xs"
                value={currentGroup}
                disabled={pending}
                onChange={(e) => edit(() => setBlocks(moveMenuItemToGroup(blocks, pos, e.target.value || null)))}
              >
                <option value="">{te.topLevel}</option>
                {groupBlocks.map(({ b }) => (
                  <option key={b.key} value={b.key}>
                    {nameOf(b.key)}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              className={`${iconBtn} ${renaming === key ? 'bg-background text-foreground' : ''}`}
              title={te.rename}
              aria-label={te.rename}
              aria-expanded={renaming === key}
              onClick={() => setRenaming(renaming === key ? null : key)}
            >
              <PencilSimple size={14} />
            </button>
            {arrows(pos, opts.count)}
          </span>
        </div>
        {renaming === key ? (
          <div className={`mb-2 mt-1 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-background p-3 ${opts.parent ? 'ml-7' : ''}`}>
            {(['en', 'es'] as const).map((l) => (
              <label key={l} className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
                {l === 'en' ? te.nameEn : te.nameEs}
                <input
                  type="text"
                  maxLength={MENU_LABEL_MAX}
                  className="h-9 w-56 rounded-xl border border-border bg-card px-3 text-sm font-normal text-foreground"
                  placeholder={(l === 'es' ? ES_NAV : EN_NAV)[link.label]}
                  value={labels[key]?.[l] ?? ''}
                  disabled={pending}
                  onChange={(e) => setLabel(key, l, e.target.value)}
                />
              </label>
            ))}
            {renamed ? (
              <button
                type="button"
                className="h-9 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-background"
                onClick={() =>
                  edit(() =>
                    setLabels((prev) => {
                      const next = { ...prev }
                      delete next[key]
                      return next
                    }),
                  )
                }
              >
                {te.resetName}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty}
            className="rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
          >
            {pending ? te.saving : te.save}
          </button>
          <button
            type="button"
            onClick={() => edit(() => setHidden(new Set()))}
            disabled={pending || hidden.size === 0}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
          >
            {te.showAll}
          </button>
          <button
            type="button"
            onClick={() =>
              edit(() => {
                const d = defaultMenuLayout()
                setBlocks(d.blocks)
                setLabels({})
              })
            }
            disabled={pending}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
          >
            {te.resetLayout}
          </button>
          <span className="text-sm text-muted">
            {te.count.replace('{shown}', String(shownCount)).replace('{total}', String(MENU_LINKS.length))}
          </span>
          {dirty ? <span className="text-sm text-warning">{te.unsaved}</span> : null}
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

        <div className="rounded-xl border border-border bg-card p-3">
          {blocks.map((b, i) => {
            const pos: MenuPos = { block: i }
            if (b.key === MENU_DIVIDER) {
              return (
                <div key={`div-${i}`} {...dropProps(pos)} className={dropLine(pos)}>
                  <div {...dragProps(pos)} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-background">
                    <span className="cursor-grab text-muted" title={te.drag} aria-hidden>
                      <DotsSixVertical size={16} weight="bold" />
                    </span>
                    <span className="h-px flex-1 bg-border" aria-hidden />
                    <span className="text-xs uppercase tracking-wide text-muted">{te.divider}</span>
                    <span className="h-px flex-1 bg-border" aria-hidden />
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        className={iconBtn}
                        title={te.removeDivider}
                        aria-label={te.removeDivider}
                        disabled={pending}
                        onClick={() => edit(() => setBlocks(removeMenuDivider(blocks, i)))}
                      >
                        <X size={14} />
                      </button>
                      {arrows(pos, blocks.length)}
                    </span>
                  </div>
                </div>
              )
            }
            const children = b.children
            return (
              <div key={b.key} className="py-0.5">
                {linkRow(b.key, pos, { count: blocks.length })}
                {children
                  ? children.map((c, ci) => linkRow(c, { block: i, child: ci }, { count: children.length, parent: b }))
                  : null}
                {children && dragFrom && canDrop({ block: i, child: children.length }) ? (
                  <div
                    {...dropProps({ block: i, child: children.length })}
                    className={`ml-7 rounded-lg border border-dashed px-3 py-1.5 text-xs text-muted ${
                      dropAt === posId({ block: i, child: children.length }) ? 'border-blue bg-blue/5' : 'border-border'
                    }`}
                  >
                    {te.dropInGroup.replace('{group}', nameOf(b.key))}
                  </div>
                ) : null}
              </div>
            )
          })}
          {dragFrom && canDrop({ block: blocks.length }) ? (
            <div
              {...dropProps({ block: blocks.length })}
              className={`mt-1 rounded-lg border border-dashed px-3 py-1.5 text-xs text-muted ${
                dropAt === posId({ block: blocks.length }) ? 'border-blue bg-blue/5' : 'border-border'
              }`}
            >
              {te.dropAtEnd}
            </div>
          ) : null}
          <button
            type="button"
            className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-blue hover:underline disabled:opacity-50"
            disabled={pending || blocks.at(-1)?.key === MENU_DIVIDER}
            onClick={() => edit(() => setBlocks(addMenuDivider(blocks)))}
          >
            <Plus size={14} /> {te.addDivider}
          </button>
        </div>
      </div>

      {/* The real menu, from the layout being edited. */}
      <aside className="space-y-3 lg:sticky lg:top-4">
        <h2 className="text-base font-bold text-foreground">{te.preview}</h2>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {te.previewAs}
            <select
              className="h-9 rounded-xl border border-border bg-card px-2 text-sm font-normal text-foreground"
              value={previewRole}
              onChange={(e) => setPreviewRole(e.target.value as TenantRole)}
            >
              {PREVIEW_ROLES.map((r) => (
                <option key={r} value={r}>
                  {te.roles[r as keyof typeof te.roles]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {te.previewLang}
            <select
              className="h-9 rounded-xl border border-border bg-card px-2 text-sm font-normal text-foreground"
              value={previewLang}
              onChange={(e) => setPreviewLang(e.target.value as Language)}
            >
              <option value="en">{te.langs.en}</option>
              <option value="es">{te.langs.es}</option>
            </select>
          </label>
        </div>
        <p className="max-w-56 text-xs text-muted">
          {te.previewNote} {showModuleBadges ? null : te.allModulesNote}
        </p>
        <I18nProvider key={previewLang} initialLang={previewLang} persistRemote={false}>
          <Sidebar
            preview
            modules={modules}
            tenantRole={previewRole}
            permissions={previewPermissions}
            tenant={previewTenant}
            consignmentEnabled={consignmentEnabled}
            hiddenLinks={[...hidden]}
            menuLayout={layout}
            menuStyle={previewStyle}
          />
        </I18nProvider>
      </aside>
    </div>
  )
}
