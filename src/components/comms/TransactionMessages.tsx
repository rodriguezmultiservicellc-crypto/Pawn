import { loadMessagesPanel } from '@/lib/comms/messages-panel'
import { HOLD_ROLES, TEXT_CONSENT_ROLES } from '@/lib/comms/message-roles'
import type { HoldTarget } from '@/lib/comms/holds-kind'
import type { TenantRole } from '@/types/database-aliases'
import { MessagesPanel } from './MessagesPanel'

/**
 * Server wrapper for the Messages panel on a pawn ticket, repair ticket or
 * layaway (patches/0142). The page has already checked the viewer can see
 * the transaction; the buttons follow HOLD_ROLES / TEXT_CONSENT_ROLES (the
 * actions check again).
 */
export async function TransactionMessages({
  tenantId,
  target,
  customerId,
  role,
}: {
  tenantId: string
  target: HoldTarget
  customerId: string
  role: TenantRole | null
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
      canStop={!!role && HOLD_ROLES[target.kind].includes(role)}
      canRecordConsent={!!role && TEXT_CONSENT_ROLES.includes(role)}
    />
  )
}
