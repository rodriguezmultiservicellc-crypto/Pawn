'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { RECORD_KINDS, recordInShop, recordPath, type RecordKind } from '@/lib/notes/server'

/**
 * Staff notes on a layaway / pawn ticket / sale (patches/0206).
 * Write: 'customers.record_notes' (manager + clerk by default).
 * Remove: your own note, or anyone's with 'customers.record_notes_remove'
 * (manager by default). Guard first, service role second (rule 10).
 */

export type RecordNoteError = 'validation_failed' | 'not_found' | 'not_allowed' | 'generic'

const UUID = /^[0-9a-f-]{36}$/i

async function shopCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  return { ctx, tenantId: ctx.tenantId }
}

/** A pawn ticket's notes need the pawn module, a repair ticket's the repair one (rule 16). */
async function moduleOn(tenantId: string, kind: RecordKind): Promise<boolean> {
  if (kind !== 'loan' && kind !== 'repair' && kind !== 'customer') return true
  const { data } = await createAdminClient()
    .from('tenants')
    .select('has_pawn, has_repair, has_clienteling')
    .eq('id', tenantId)
    .maybeSingle()
  if (kind === 'customer') return data?.has_clienteling === true
  return kind === 'loan' ? data?.has_pawn === true : data?.has_repair === true
}

export async function addRecordNoteAction(input: {
  kind: RecordKind
  recordId: string
  body: string
}): Promise<{ ok: true } | { ok: false; error: RecordNoteError }> {
  const body = String(input.body ?? '').trim()
  if (!RECORD_KINDS.includes(input.kind) || !UUID.test(String(input.recordId)) || body.length < 1 || body.length > 2000) {
    return { ok: false, error: 'validation_failed' }
  }
  const { tenantId } = await shopCtx()
  const { userId, permissions } = await requirePermission(tenantId, 'customers.record_notes')
  // A note on a customer lives on the Sales CRM page (rule 68): it also needs
  // that page's permission, and the store's switch (moduleOn).
  if (input.kind === 'customer' && !permissions.has('clienteling.use')) return { ok: false, error: 'not_allowed' }
  if (!(await moduleOn(tenantId, input.kind)) || !(await recordInShop(tenantId, input.kind, input.recordId))) {
    return { ok: false, error: 'not_found' }
  }

  const { data, error } = await createAdminClient()
    .from('record_notes')
    .insert({ tenant_id: tenantId, record_kind: input.kind, record_id: input.recordId, body, created_by: userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[record-notes] add', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'add_note',
    tableName: 'record_notes',
    recordId: data.id,
    changes: { record_kind: input.kind, record_id: input.recordId, body },
  })
  revalidatePath(recordPath(input.kind, input.recordId))
  return { ok: true }
}

export async function removeRecordNoteAction(input: {
  noteId: string
}): Promise<{ ok: true } | { ok: false; error: RecordNoteError }> {
  if (!UUID.test(String(input.noteId))) return { ok: false, error: 'validation_failed' }
  const { ctx, tenantId } = await shopCtx()
  const { userId, permissions } = await requirePermission(tenantId, 'customers.record_notes')

  const admin = createAdminClient()
  const { data: note } = await admin
    .from('record_notes')
    .select('id, record_kind, record_id, body, created_by')
    .eq('id', input.noteId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!note) return { ok: false, error: 'not_found' }
  if (note.created_by !== userId && !permissions.has('customers.record_notes_remove')) {
    return { ok: false, error: 'not_allowed' }
  }

  const { error } = await admin
    .from('record_notes')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', note.id)
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[record-notes] remove', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'remove_note',
    tableName: 'record_notes',
    recordId: note.id,
    changes: { record_kind: note.record_kind, record_id: note.record_id, body: note.body, written_by: note.created_by },
  })
  revalidatePath(recordPath(note.record_kind as RecordKind, note.record_id))
  return { ok: true }
}
