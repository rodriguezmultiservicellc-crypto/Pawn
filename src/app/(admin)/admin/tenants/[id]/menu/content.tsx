'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { Sidebar } from '@/components/layout/Sidebar'
import { MenuEditor } from '@/components/admin/MenuEditor'
import type { MenuLayout } from '@/lib/nav/menu-layout'
import { PERMISSION_KEYS } from '@/lib/permissions/catalog'
import type { TenantType } from '@/types/database-aliases'
import { SettingsCardsEditor } from '@/components/admin/SettingsCardsEditor'
import { MenuStyleEditor } from '@/components/admin/MenuStyleEditor'
import type { MenuStyle } from '@/lib/nav/menu-style'
import {
  saveTenantMenuAction,
  saveTenantMenuStyleAction,
  saveTenantSettingsCardsAction,
  setTenantStoreTypeAction,
} from './actions'

type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean; has_voice_answering?: boolean; has_phone_system?: boolean; has_shipping_labels?: boolean }

/**
 * Admin > Tenants > Menu (patches/0178-0180). The store's type at the top.
 * With a type: the type's menu, shown as the real sidebar, and a link to
 * edit the type. Without: the WYSIWYG editor for the store's own menu.
 */
export default function TenantMenuContent({
  tenantId,
  tenantName,
  modules,
  previewTenant,
  consignmentEnabled,
  storeTypes,
  storeType,
  hidden,
  layout,
  hiddenCards,
  menuStyle,
}: {
  tenantId: string
  tenantName: string
  modules: Modules
  previewTenant: { tenant_type: TenantType | null; parent_tenant_id: string | null }
  consignmentEnabled: boolean
  storeTypes: Array<{ id: string; name: string }>
  storeType: { id: string; name: string } | null
  hidden: string[]
  layout: MenuLayout
  /** The Settings page cards it shows today: its type's, or its own (0230). */
  hiddenCards: string[]
  /** The menu colors + font it shows today: its type's, or its own (0231). */
  menuStyle: MenuStyle
}) {
  const { t } = useI18n()
  const tm = t.admin.tenants.menuPage
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // The style being edited: the preview draws it live.
  const [style, setStyle] = useState<MenuStyle>(menuStyle)

  const changeType = (value: string) => {
    setMsg(null)
    start(async () => {
      const r = await setTenantStoreTypeAction(tenantId, value || null)
      if (!r.ok) {
        setMsg({ ok: false, text: tm.errors[r.error] })
        return
      }
      setMsg({ ok: true, text: r.leftType ? tm.typeLeftCopy.replace('{type}', r.leftType) : tm.typeSaved })
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <Link href="/admin/tenants" className="text-sm text-blue hover:underline">
          ← {tm.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold">{tm.title.replace('{store}', tenantName)}</h1>
        <p className="mt-1 text-sm text-text-secondary">{tm.intro}</p>
        <p className="mt-1 text-sm text-text-secondary">{tm.notPermission}</p>
      </div>

      <section className="max-w-3xl rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
            {tm.storeType}
            <select
              className="h-10 min-w-72 rounded-xl border border-border bg-card px-3 text-sm font-normal"
              value={storeType?.id ?? ''}
              disabled={pending}
              onChange={(e) => changeType(e.target.value)}
            >
              <option value="">{tm.storeTypeNone}</option>
              {storeTypes.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </label>
          <Link href="/admin/store-types" className="pb-2 text-sm text-blue hover:underline">
            {tm.manageTypes}
          </Link>
        </div>
        <p className="mt-2 text-xs text-muted">{tm.storeTypeHint}</p>
        {msg ? (
          <p
            role="status"
            className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
              msg.ok ? 'border-success/40 bg-success/10 text-foreground' : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            {msg.text}
          </p>
        ) : null}
      </section>

      {storeType ? (
        <section className="space-y-3">
          <p className="text-sm text-foreground">
            {tm.storeTypeFollows.replace('{type}', storeType.name)}{' '}
            <Link href={`/admin/store-types/${storeType.id}`} className="font-semibold text-blue hover:underline">
              {tm.editType.replace('{type}', storeType.name)}
            </Link>
          </p>
          <Sidebar
            preview
            modules={modules}
            tenantRole="owner"
            permissions={PERMISSION_KEYS}
            tenant={previewTenant}
            consignmentEnabled={consignmentEnabled}
            hiddenLinks={hidden}
            menuLayout={layout}
            menuStyle={style}
          />
        </section>
      ) : (
        <MenuEditor
          key={`${tenantId}-own`}
          initialHidden={hidden}
          initialLayout={layout}
          modules={modules}
          previewTenant={previewTenant}
          consignmentEnabled={consignmentEnabled}
          showModuleBadges
          onSave={(h, l) => saveTenantMenuAction(tenantId, h, l)}
          previewStyle={style}
        />
      )}

      {/* The menu's colors + font (patches/0231). */}
      <div className="border-t border-border pt-6">
        <MenuStyleEditor
          key={storeType ? `${tenantId}-type-${storeType.id}` : `${tenantId}-own`}
          value={style}
          onChange={setStyle}
          onSave={storeType ? undefined : (s) => saveTenantMenuStyleAction(tenantId, s)}
          preview={
            <Sidebar
              preview
              modules={modules}
              tenantRole="owner"
              permissions={PERMISSION_KEYS}
              tenant={previewTenant}
              consignmentEnabled={consignmentEnabled}
              hiddenLinks={hidden}
              menuLayout={layout}
              menuStyle={style}
            />
          }
        />
      </div>

      {/* Which cards the store's Settings page shows (patches/0230). */}
      <div className="border-t border-border pt-6">
        {storeType ? (
          <SettingsCardsEditor
            key={`${tenantId}-type-${storeType.id}`}
            initialHidden={hiddenCards}
            intro={tm.cards.typeFollows.replace('{type}', storeType.name)}
          />
        ) : (
          <SettingsCardsEditor
            key={`${tenantId}-own`}
            initialHidden={hiddenCards}
            intro={tm.cards.intro}
            onSave={(h) => saveTenantSettingsCardsAction(tenantId, h)}
          />
        )}
      </div>
    </div>
  )
}
