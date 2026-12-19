import { loadLabelSettings, shippingContext } from '@/lib/shipping/labels-server'
import { keyMode } from '@/lib/shipping/labels'
import { easyPostKey } from '@/lib/shipping/webhook-server'
import { LabelsOff } from '../labels-off'
import NewLabelForm from './form'

/** /pos/labels/new — buy and print one label (patches/0339), 'pos.shipping_labels'. */
export default async function NewLabelPage() {
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return <LabelsOff />
  const { c } = g
  const settings = await loadLabelSettings(c.admin, c.tenantId)
  const key = easyPostKey()
  return (
    <NewLabelForm
      from={settings.from}
      boxes={settings.boxPresets}
      defaultMarkupCents={settings.defaultMarkupCents}
      canGoBelow={c.can('pos.shipping_labels_markup')}
      canRingUp={c.can('pos.sell')}
      configured={!!key}
      testMode={key ? keyMode(key) === 'test' : false}
    />
  )
}
