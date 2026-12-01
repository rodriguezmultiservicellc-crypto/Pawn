import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { newPawnToken } from './public-link'

/**
 * The customer page links: a pawn ticket (/p/<token>, loan_public_links,
 * patches/0127) and a layaway (/l/<token>, layaway_public_links,
 * patches/0166) — read, make, revoke. Same rules for both, so ONE set of
 * functions that take which kind of link (never copy them per kind).
 *
 * Neither table has a staff policy — the caller passes the service-role
 * client AFTER its role check (or a cron). `userId` is null when a reminder
 * made the link.
 */

type Admin = SupabaseClient<Database>

export type PublicLinkKind = 'loan' | 'layaway'

const TARGET = {
  loan: { table: 'loan_public_links', column: 'loan_id', audit: 'pawn_link' },
  layaway: { table: 'layaway_public_links', column: 'layaway_id', audit: 'layaway_link' },
} as const

// Both tables have the same shape; the typed client is pointed at one of them.
const linkTable = (admin: Admin, kind: PublicLinkKind) => admin.from(TARGET[kind].table as 'loan_public_links')
const ownerColumn = (kind: PublicLinkKind) => TARGET[kind].column as 'loan_id'

export async function livePublicToken(admin: Admin, kind: PublicLinkKind, tenantId: string, ownerId: string): Promise<string | null> {
  const { data } = await linkTable(admin, kind)
    .select('token')
    .eq('tenant_id', tenantId)
    .eq(ownerColumn(kind), ownerId)
    .is('revoked_at', null)
    .maybeSingle()
  return data?.token ?? null
}

export async function createPublicToken(
  admin: Admin,
  kind: PublicLinkKind,
  tenantId: string,
  ownerId: string,
  userId: string | null,
): Promise<string | null> {
  const token = newPawnToken()
  const { error } = await linkTable(admin, kind).insert({
    tenant_id: tenantId,
    [ownerColumn(kind)]: ownerId,
    token,
    created_by: userId,
  } as { tenant_id: string; loan_id: string; token: string; created_by: string | null })
  if (error) {
    // Two at once: the other one made it.
    if (error.code === '23505') return livePublicToken(admin, kind, tenantId, ownerId)
    console.error(`[${TARGET[kind].audit}] insert failed`, error.message)
    return null
  }
  await logAudit({ tenantId, userId, action: `${TARGET[kind].audit}_create`, tableName: TARGET[kind].table, recordId: ownerId })
  return token
}

/** The live link, made now if there is none. */
export async function ensurePublicToken(
  admin: Admin,
  kind: PublicLinkKind,
  tenantId: string,
  ownerId: string,
  userId: string | null,
): Promise<string | null> {
  return (
    (await livePublicToken(admin, kind, tenantId, ownerId)) ??
    (await createPublicToken(admin, kind, tenantId, ownerId, userId))
  )
}

export async function revokePublicTokens(
  admin: Admin,
  kind: PublicLinkKind,
  tenantId: string,
  ownerId: string,
  userId: string,
): Promise<void> {
  await linkTable(admin, kind)
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq('tenant_id', tenantId)
    .eq(ownerColumn(kind), ownerId)
    .is('revoked_at', null)
}

// The pawn ticket's names, kept for its callers.
export const livePawnToken = (admin: Admin, tenantId: string, loanId: string) =>
  livePublicToken(admin, 'loan', tenantId, loanId)
export const createPawnToken = (admin: Admin, tenantId: string, loanId: string, userId: string | null) =>
  createPublicToken(admin, 'loan', tenantId, loanId, userId)
export const ensurePawnToken = (admin: Admin, tenantId: string, loanId: string, userId: string | null) =>
  ensurePublicToken(admin, 'loan', tenantId, loanId, userId)
export const revokePawnTokens = (admin: Admin, tenantId: string, loanId: string, userId: string) =>
  revokePublicTokens(admin, 'loan', tenantId, loanId, userId)
