import { listLabels, shippingContext } from '@/lib/shipping/labels-server'
import { isLabelStatus, keyMode } from '@/lib/shipping/labels'
import { easyPostKey } from '@/lib/shipping/webhook-server'
import { LabelsOff } from './labels-off'
import LabelsList from './content'

/** /pos/labels — the store's shipping labels (patches/0339), 'pos.shipping_labels'. */
export default async function LabelsPage(props: { searchParams: Promise<{ status?: string }> }) {
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return <LabelsOff />
  const { c } = g
  const params = await props.searchParams
  const status = isLabelStatus(params.status) ? params.status : null
  let rows: Awaited<ReturnType<typeof listLabels>> | null = null
  try {
    rows = await listLabels(c.admin, c.tenantId, { status })
  } catch (e) {
    console.error('[shipping] list', e instanceof Error ? e.message : e)
  }
  const key = easyPostKey()
  return (
    <LabelsList
      rows={rows}
      status={status}
      configured={!!key}
      testMode={key ? keyMode(key) === 'test' : false}
      canVoid={c.can('pos.shipping_labels_void')}
      canRingUp={c.can('pos.sell')}
      canSettings={c.can('pos.shipping_labels_markup')}
    />
  )
}
