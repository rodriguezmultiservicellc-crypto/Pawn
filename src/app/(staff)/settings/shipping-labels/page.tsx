import { redirect } from 'next/navigation'
import { loadLabelSettings, shippingContext } from '@/lib/shipping/labels-server'
import ShippingLabelSettings from './content'

/** /settings/shipping-labels — markup, label format, boxes, ship-from (patches/0339), 'pos.shipping_labels_markup'. */
export default async function ShippingLabelSettingsPage() {
  const g = await shippingContext('pos.shipping_labels_markup')
  if (!g.ok) redirect('/settings')
  const s = await loadLabelSettings(g.c.admin, g.c.tenantId)
  return (
    <ShippingLabelSettings
      defaultMarkup={(s.defaultMarkupCents / 100).toFixed(2)}
      labelFormat={s.labelFormat}
      boxes={s.boxPresets}
      fromSaved={s.fromSaved}
      from={s.from}
    />
  )
}
