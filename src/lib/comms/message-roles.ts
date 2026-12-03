import type { PermissionKey } from '@/lib/permissions/catalog'
import type { HoldKind } from './holds-kind'

/**
 * Who may stop / resume automatic messages on a transaction, and who may
 * record a customer's answer about texts (patches/0142): the permission of
 * the transaction's own module (patches/0191). Appraisers and portal clients
 * only read.
 */
export const HOLD_PERMISSION: Record<HoldKind, PermissionKey> = {
  loan: 'pawn.tickets',
  repair: 'repair.tickets',
  layaway: 'pos.sell',
}

export const TEXT_CONSENT_PERMISSION: PermissionKey = 'customers.text_consent'

/** How the clerk got the answer. stop_reply / phone_changed are system-only. */
export const CONSENT_SOURCES = ['signed', 'verbal', 'online'] as const
export type ConsentSource = (typeof CONSENT_SOURCES)[number]
