'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { MenuEditor } from '@/components/admin/MenuEditor'
import { Sidebar } from '@/components/layout/Sidebar'
import { PERMISSION_KEYS } from '@/lib/permissions/catalog'
import type { MenuLayout } from '@/lib/nav/menu-layout'
import { SettingsCardsEditor } from '@/components/admin/SettingsCardsEditor'
import { MenuStyleEditor } from '@/components/admin/MenuStyleEditor'
import type { MenuStyle } from '@/lib/nav/menu-style'
import { saveStoreTypeMenuAction, saveStoreTypeMenuStyleAction, saveStoreTypeSettingsCardsAction } from '../actions'

// A type is not one store: preview it with every module on (a store of the
// type still only sees the modules it has).
const ALL_MODULES = { has_pawn: true, has_repair: true, has_retail: true, has_firearms: true, has_clienteling: true }
const PREVIEW_BRANCH = { tenant_type: 'shop' as const, parent_tenant_id: 'preview' }

/** Admin > Store types > Menu (patches/0180). */
export default function StoreTypeMenuContent({
  typeId,
  typeName,
  description,
  stores,
  hidden,
  layout,
  hiddenCards,
  menuStyle,
}: {
  typeId: string
  typeName: string
  description: string | null
  stores: string[]
  hidden: string[]
  layout: MenuLayout
  hiddenCards: string[]
  menuStyle: MenuStyle
}) {
  const [style, setStyle] = useState<MenuStyle>(menuStyle)
  const { t } = useI18n()
  const ts = t.admin.storeTypes
  const tm = t.admin.tenants.menuPage

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <Link href="/admin/store-types" className="text-sm text-blue hover:underline">
          ← {ts.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold">{ts.menuTitle.replace('{type}', typeName)}</h1>
        {description ? <p className="mt-1 text-sm text-foreground">{description}</p> : null}
        <p className="mt-1 text-sm font-semibold text-foreground">
          {stores.length ? ts.menuStores.replace('{stores}', stores.join(', ')) : ts.menuNoStores}
        </p>
        <p className="mt-1 text-sm text-text-secondary">{tm.intro}</p>
        <p className="mt-1 text-sm text-text-secondary">{tm.notPermission}</p>
      </div>
      <MenuEditor
        initialHidden={hidden}
        initialLayout={layout}
        modules={ALL_MODULES}
        previewTenant={PREVIEW_BRANCH}
        consignmentEnabled
        showModuleBadges={false}
        onSave={(h, l) => saveStoreTypeMenuAction(typeId, h, l)}
        previewStyle={style}
      />
      <div className="border-t border-border pt-6">
        <MenuStyleEditor
          value={style}
          onChange={setStyle}
          onSave={(s) => saveStoreTypeMenuStyleAction(typeId, s)}
          preview={
            <Sidebar
              preview
              modules={ALL_MODULES}
              tenantRole="owner"
              permissions={PERMISSION_KEYS}
              tenant={PREVIEW_BRANCH}
              consignmentEnabled
              hiddenLinks={hidden}
              menuLayout={layout}
              menuStyle={style}
            />
          }
        />
      </div>
      <div className="border-t border-border pt-6">
        <SettingsCardsEditor
          initialHidden={hiddenCards}
          intro={tm.cards.introType}
          onSave={(h) => saveStoreTypeSettingsCardsAction(typeId, h)}
        />
      </div>
    </div>
  )
}
