import type { TenantRole } from '@/types/database-aliases'
import type { HoldKind } from './holds-kind'

/**
 * Who may stop / resume automatic messages on a transaction, and who may
 * record a customer's answer about texts (patches/0142). Appraisers and
 * portal clients only read.
 */
export const HOLD_ROLES: Record<HoldKind, ReadonlyArray<TenantRole>> = {
  loan: ['owner', 'chain_admin', 'manager', 'pawn_clerk'],
  repair: ['owner', 'chain_admin', 'manager', 'pawn_clerk', 'repair_tech'],
  layaway: ['owner', 'chain_admin', 'manager', 'pawn_clerk'],
}

export const TEXT_CONSENT_ROLES: ReadonlyArray<TenantRole> = [
  'owner',
  'chain_admin',
  'manager',
  'pawn_clerk',
  'repair_tech',
]

/** How the clerk got the answer. stop_reply / phone_changed are system-only. */
export const CONSENT_SOURCES = ['signed', 'verbal', 'online'] as const
export type ConsentSource = (typeof CONSENT_SOURCES)[number]
