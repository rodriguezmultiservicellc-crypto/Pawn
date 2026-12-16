/**
 * RFID tags — the pure rules (patches/0261; CLAUDE.md rule 71).
 *
 * A tag is an alias for a code the app already understands: rfid_tags maps a
 * tag ID (a UHF EPC or an NFC UID, upper-case hex, 8–64) to ONE piece or ONE
 * pledged item. Every reader in R1 "types" the tag ID + Enter into a normal
 * text field, so linking collects what arrives for a short moment and saves
 * only when exactly ONE tag was read.
 */

import { tagIdOf } from '@/lib/labels/scan'

/** The database's error tokens (rfid_link_tag / rfid_retire_tag). */
export const RFID_ERRORS = [
  'rfid_off',
  'rfid_bad_epc',
  'rfid_tag_is_a_code',
  'rfid_bad_target',
  'rfid_item_not_found',
  'rfid_item_not_in_stock',
  'rfid_loan_closed',
  'rfid_tag_in_use',
  'rfid_tag_not_active',
  'rfid_bad_reason',
] as const
export type RfidError = (typeof RFID_ERRORS)[number] | 'rfid_failed'

/**
 * The token in a database error, and the code it names
 * (`rfid_tag_in_use:INV-000123` → the piece the tag is on).
 */
export function rfidErrorOf(message: string | null | undefined): { error: RfidError; code?: string } {
  const m = message ?? ''
  const inUse = /rfid_tag_in_use:([^\s"]+)/.exec(m)
  if (inUse) return { error: 'rfid_tag_in_use', code: inUse[1] }
  // Longest first, so rfid_tag_in_use never matches as rfid_tag_…
  const hit = [...RFID_ERRORS].sort((a, b) => b.length - a.length).find((tok) => m.includes(tok))
  return { error: hit ?? 'rfid_failed' }
}

/** How long a link waits for a second tag after the first read (ms). */
export const LINK_SETTLE_MS = 700

export type SingleTag =
  | { ok: true; epc: string }
  | { ok: false; reason: 'none' | 'several' | 'not_a_tag' }

/**
 * What a link saves from the reads that arrived: exactly one tag ID, else
 * nothing. Repeats of the same tag are one tag (a reader repeats itself).
 */
export function pickSingleTag(reads: ReadonlyArray<string>): SingleTag {
  const typed = reads.map((r) => r.trim()).filter((r) => r !== '')
  if (typed.length === 0) return { ok: false, reason: 'none' }
  const ids = new Set<string>()
  for (const r of typed) {
    const id = tagIdOf(r)
    if (!id) return { ok: false, reason: 'not_a_tag' }
    ids.add(id)
  }
  if (ids.size > 1) return { ok: false, reason: 'several' }
  return { ok: true, epc: [...ids][0] }
}

/** Why a tag stopped naming its piece (rfid_tags.retire_reason). */
export const RETIRE_REASONS = ['sold', 'scrapped', 'redeemed', 'voided', 'deleted', 'replaced', 'manual'] as const
export type RetireReason = (typeof RETIRE_REASONS)[number]

/** A tag ID shown to people: groups of four, so it can be read aloud. */
export function tagIdForDisplay(epc: string): string {
  return epc.replace(/(.{4})(?=.)/g, '$1 ')
}

/** A piece's tag as the screens show it. */
export type ItemTag = {
  id: string
  epc: string
  status: 'active' | 'retired' | 'lost'
  retireReason: RetireReason | null
  linkedAt: string
  retiredAt: string | null
}
