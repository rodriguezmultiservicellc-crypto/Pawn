'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { MenuEditor } from '@/components/admin/MenuEditor'
import type { MenuLayout } from '@/lib/nav/menu-layout'
import { SettingsCardsEditor } from '@/components/admin/SettingsCardsEditor'
import { saveStoreTypeMenuAction, saveStoreTypeSettingsCardsAction } from '../actions'

// A type is not one store: preview it with every module on (a store of the
// type still only sees the modules it has).
const ALL_MODULES = { has_pawn: true, has_repair: true, has_retail: true, has_firearms: true }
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
}: {
  typeId: string
  typeName: string
  description: string | null
  stores: string[]
  hidden: string[]
  layout: MenuLayout
  hiddenCards: string[]
}) {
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
      />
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
