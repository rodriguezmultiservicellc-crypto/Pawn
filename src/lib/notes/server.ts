import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Staff notes on a layaway, a pawn ticket or a sale (patches/0206). The
 * table has RLS on with NO policy: every read and write here is the service
 * role, AFTER the caller checked the permission and the shop.
 */

export type RecordKind = 'layaway' | 'loan' | 'sale' | 'repair' | 'customer'
export const RECORD_KINDS: ReadonlyArray<RecordKind> = ['layaway', 'loan', 'sale', 'repair', 'customer']

const TABLE: Record<RecordKind, 'layaways' | 'loans' | 'sales' | 'repair_tickets' | 'customers'> = {
  layaway: 'layaways',
  loan: 'loans',
  sale: 'sales',
  repair: 'repair_tickets',
  customer: 'customers',
}

export type RecordNote = {
  id: string
  body: string
  created_at: string
  created_by: string | null
  author: string | null
}

/** The record's notes, newest first, without removed ones. */
export async function loadRecordNotes(
  tenantId: string,
  kind: RecordKind,
  recordId: string,
  /** Other records whose notes belong on this page too (customers merged into this one). */
  alsoRecordIds: ReadonlyArray<string> = [],
): Promise<RecordNote[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('record_notes')
    .select('id, body, created_at, created_by')
    .eq('tenant_id', tenantId)
    .eq('record_kind', kind)
    .in('record_id', [recordId, ...alsoRecordIds])
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) {
    console.error('[record-notes] load', error.message)
    return []
  }
  const ids = [...new Set((data ?? []).map((n) => n.created_by).filter((x): x is string => !!x))]
  const { data: people } = ids.length
    ? await admin.from('profiles').select('id, full_name, username, email').in('id', ids)
    : { data: [] }
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name || p.username || p.email || null]))
  return (data ?? []).map((n) => ({ ...n, author: n.created_by ? name.get(n.created_by) ?? null : null }))
}

/** The record exists, in this shop, and is not deleted. */
export async function recordInShop(tenantId: string, kind: RecordKind, recordId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from(TABLE[kind])
    .select('id')
    .eq('id', recordId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`record_lookup_failed: ${error.message}`)
  return !!data
}

/** Where the record's page lives (revalidated after a change). */
export function recordPath(kind: RecordKind, recordId: string): string {
  const path: Record<RecordKind, string> = {
    layaway: `/pos/layaways/${recordId}`,
    loan: `/pawn/${recordId}`,
    sale: `/pos/sales/${recordId}`,
    repair: `/repair/${recordId}`,
    // A customer's notes are on its Sales CRM page (rule 68).
    customer: `/customers/${recordId}/sales-crm`,
  }
  return path[kind]
}
