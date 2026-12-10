import type { TenantRole } from '@/types/database-aliases'
import type { PermissionKey } from '@/lib/permissions/catalog'

/** One person on a shop's team: the Team list and the employee page. */
export type TeamMemberRow = {
  id: string
  userId: string
  email: string | null
  fullName: string | null
  role: TenantRole
  /** owner / chain_admin, base:<role> or shop:<uuid> (patches/0191). */
  roleChoice: string
  /** Powers given to this person on top of their role. */
  extras: PermissionKey[]
  isActive: boolean
  lastSignInAt: string | null
  memberSince: string
  isYou: boolean
  /** Sign-in (patches/0195). */
  username: string | null
  /** No real email: signs in with the username only. */
  usernameOnly: boolean
  /** Also a member of another shop: the owner never edits their username / password. */
  otherShops: boolean
  hasPin: boolean
  /** May stay signed in on several devices while the shop allows one (patches/0225). */
  severalDevices: boolean
  /** Opens nothing but Repair quick intake here (patches/0226). */
  quickIntakeOnly: boolean
}
