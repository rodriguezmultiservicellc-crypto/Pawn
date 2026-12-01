// src/lib/deletes/messages.ts
// The delete / restore actions answer codes; this turns them into the
// clerk's language. Codes: reason_required, note_required, not_found,
// blocked:<InventoryDeleteBlock | firearm>, restore_blocked:<firearm | merged>,
// delete_blocked:<customer reasons>:<until> (canDeleteCustomer).
import type { Dictionary } from '@/lib/i18n/en'

export function deleteErrorText(t: Dictionary, code: string): string {
  const d = t.deletes
  if (code === 'reason_required') return d.errReasonRequired
  if (code === 'note_required') return d.errNoteRequired
  if (code === 'not_found') return d.errNotFound
  if (code.startsWith('blocked:')) {
    const key = code.slice('blocked:'.length) as keyof typeof d.blocked
    return d.blocked[key] ?? d.errGeneric.replace('{error}', code)
  }
  if (code.startsWith('restore_blocked:')) {
    const key = code.slice('restore_blocked:'.length) as keyof typeof d.restoreBlocked
    return d.restoreBlocked[key] ?? d.errGeneric.replace('{error}', code)
  }
  return d.errGeneric.replace('{error}', code)
}
