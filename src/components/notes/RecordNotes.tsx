import { loadRecordNotes, type RecordKind } from '@/lib/notes/server'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { RecordNotesPanel } from './RecordNotesPanel'

/**
 * Server wrapper for the Notes section (patches/0206). The page has already
 * checked the viewer can see the record; this loads its notes with the
 * service role (the table has no policy) and passes the viewer's powers.
 */
export async function RecordNotes({
  tenantId,
  kind,
  recordId,
  userId,
  can,
}: {
  tenantId: string
  kind: RecordKind
  recordId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
}) {
  const notes = await loadRecordNotes(tenantId, kind, recordId)
  return (
    <RecordNotesPanel
      kind={kind}
      recordId={recordId}
      notes={notes}
      userId={userId}
      canWrite={can('customers.record_notes')}
      canRemoveAny={can('customers.record_notes_remove')}
    />
  )
}
