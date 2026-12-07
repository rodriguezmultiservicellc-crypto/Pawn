import { loadMessagesPanel } from '@/lib/comms/messages-panel'
import { HOLD_PERMISSION, TEXT_CONSENT_PERMISSION } from '@/lib/comms/message-roles'
import type { HoldTarget } from '@/lib/comms/holds-kind'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { MessagesPanel } from './MessagesPanel'

/**
 * Server wrapper for the Messages panel on a pawn ticket, repair ticket or
 * layaway (patches/0142). The page has already checked the viewer can see
 * the transaction; the buttons follow HOLD_PERMISSION / TEXT_CONSENT_PERMISSION (the
 * actions check again).
 */
export async function TransactionMessages({
  tenantId,
  target,
  customerId,
  can,
  bare = false,
}: {
  tenantId: string
  target: HoldTarget
  customerId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  /** Inside a collapsed row: no card, no title. */
  bare?: boolean
}) {
  const data = await loadMessagesPanel(tenantId, target, customerId)
  return (
    <MessagesPanel
      target={data.target}
      customerId={data.customerId}
      messages={data.messages}
      hold={data.hold}
      importHold={data.importHold}
      consent={data.consent}
      canStop={can(HOLD_PERMISSION[target.kind])}
      canRecordConsent={can(TEXT_CONSENT_PERMISSION)}
      bare={bare}
    />
  )
}
