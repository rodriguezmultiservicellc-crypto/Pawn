import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { CUSTOMER_DOCUMENTS_BUCKET } from '@/lib/supabase/storage'
import { loadPortfolioScope } from '@/lib/portfolio/server'
import { logAudit } from '@/lib/audit'
import { idTail, sisterCopyRow, sisterFilePath, SISTER_COPY_FIELDS, type SisterCopyField } from './sister-store'

/**
 * Sister-store customers (rule 51, patches/0174). Every function here uses
 * the service role, so callers MUST have checked the person is staff at
 * `tenantId` (requireStaff) first. The sister set is worked out again on
 * every call from the owner graph — never taken from the browser — so a
 * forged store id can never reach an unrelated store's customers.
 */

export type SisterStore = { id: string; name: string }

export type SameOwnerStore = SisterStore & { sharing: boolean }

/**
 * Every OTHER store with the same owner as `tenantId` — owner membership at
 * both, or chain_admin at their HQ — with whether its sharing switch is on,
 * plus this store's own switch.
 */
export async function sameOwnerStores(tenantId: string): Promise<{ sharingHere: boolean; stores: SameOwnerStore[] }> {
  const admin = createAdminClient()
  const [{ data: here }, { data: tenant }] = await Promise.all([
    admin.from('settings').select('sister_customer_sharing').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('parent_tenant_id').eq('id', tenantId).maybeSingle(),
  ])
  const sharingHere = here?.sister_customer_sharing === true

  // The people who own this store: owners here + chain admins of its HQ.
  const ownerRows = await Promise.all([
    admin.from('user_tenants').select('user_id').eq('tenant_id', tenantId).eq('role', 'owner').eq('is_active', true),
    tenant?.parent_tenant_id
      ? admin
          .from('user_tenants')
          .select('user_id')
          .eq('tenant_id', tenant.parent_tenant_id)
          .eq('role', 'chain_admin')
          .eq('is_active', true)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
  ])
  const owners = [...new Set(ownerRows.flatMap((r) => (r.data ?? []).map((x) => x.user_id)))]
  const names = new Map<string, string>()
  for (const scope of await Promise.all(owners.map((u) => loadPortfolioScope(u)))) {
    for (const st of scope) if (st.access === 'owner' && st.id !== tenantId) names.set(st.id, st.name)
  }
  if (!names.size) return { sharingHere, stores: [] }

  const { data: flags } = await admin
    .from('settings')
    .select('tenant_id, sister_customer_sharing')
    .in('tenant_id', [...names.keys()])
  const on = new Set((flags ?? []).filter((f) => f.sister_customer_sharing).map((f) => f.tenant_id))
  const stores = [...names.entries()]
    .map(([id, name]) => ({ id, name, sharing: on.has(id) }))
    .sort((x, y) => x.name.localeCompare(y.name))
  return { sharingHere, stores }
}

/** Sister stores customers can come from: same owner, sharing on at BOTH stores. Empty when this store's switch is off. */
export async function sisterStores(tenantId: string): Promise<SisterStore[]> {
  const { sharingHere, stores } = await sameOwnerStores(tenantId)
  if (!sharingHere) return []
  return stores.filter((st) => st.sharing).map(({ id, name }) => ({ id, name }))
}

export type SisterMatch = {
  customerId: string
  storeId: string
  storeName: string
  name: string
  dateOfBirth: string | null
  idTail: string
  idState: string | null
  phone: string | null
  banned: boolean
  bannedReason: string | null
}

export type SisterLookup = {
  idNumber?: string | null
  firstName?: string | null
  lastName?: string | null
  /** YYYY-MM-DD */
  dob?: string | null
}

/** The same person at a sister store: by ID number, else exact first + last name + birth date. */
export async function findSisterMatches(tenantId: string, q: SisterLookup): Promise<SisterMatch[]> {
  const idNumber = q.idNumber?.trim() ?? ''
  const first = q.firstName?.trim() ?? ''
  const last = q.lastName?.trim() ?? ''
  const dob = q.dob && /^\d{4}-\d{2}-\d{2}$/.test(q.dob) ? q.dob : ''
  if (!idNumber && !(first && last && dob)) return []

  const sisters = await sisterStores(tenantId)
  if (!sisters.length) return []
  const name = new Map(sisters.map((s) => [s.id, s.name]))
  const admin = createAdminClient()
  const cols = 'id, tenant_id, first_name, last_name, date_of_birth, id_number, id_state, phone, is_banned, banned_reason'
  const base = () =>
    admin
      .from('customers')
      .select(cols)
      .in('tenant_id', sisters.map((s) => s.id))
      .is('deleted_at', null)
      .is('merged_into_id', null)
      .limit(10)

  const exact = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m)
  const [byId, byName] = await Promise.all([
    idNumber ? base().eq('id_number', idNumber) : Promise.resolve({ data: [] }),
    first && last && dob
      ? base().eq('date_of_birth', dob).ilike('first_name', exact(first)).ilike('last_name', exact(last))
      : Promise.resolve({ data: [] }),
  ])
  const seen = new Set<string>()
  const out: SisterMatch[] = []
  for (const c of [...(byId.data ?? []), ...(byName.data ?? [])]) {
    if (seen.has(c.id)) continue
    seen.add(c.id)
    out.push({
      customerId: c.id,
      storeId: c.tenant_id,
      storeName: name.get(c.tenant_id) ?? '',
      name: `${c.first_name} ${c.last_name}`.trim(),
      dateOfBirth: c.date_of_birth,
      idTail: idTail(c.id_number),
      idState: c.id_state,
      phone: c.phone,
      banned: c.is_banned,
      bannedReason: c.banned_reason,
    })
  }
  return out
}

export type CopyResult =
  | { ok: true; customerId: string; filesCopied: number }
  | { ok: false; error: 'not_sister' | 'not_found' | 'save_failed'; existingId?: string }
  | { ok: false; error: 'duplicate'; existingId: string }

/**
 * Copy a sister store's customer into `tenantId` (identity + ID + ID scan
 * images; see sister-store.ts for what is left behind). Refuses a store
 * that is not a sister with sharing on. When this store already has the
 * person (same ID number, or same name + birth date) it answers
 * `duplicate` unless `force`.
 */
export async function copyCustomerFromSister(args: {
  tenantId: string
  userId: string
  sourceTenantId: string
  sourceCustomerId: string
  via: 'scan' | 'lookup'
  force?: boolean
}): Promise<CopyResult> {
  const { tenantId, userId, sourceTenantId, sourceCustomerId } = args
  const sisters = await sisterStores(tenantId)
  if (!sisters.some((s) => s.id === sourceTenantId)) return { ok: false, error: 'not_sister' }

  const admin = createAdminClient()
  const { data: src } = await admin
    .from('customers')
    .select(['id', 'tenant_id', 'deleted_at', 'merged_into_id', ...SISTER_COPY_FIELDS].join(', '))
    .eq('id', sourceCustomerId)
    .eq('tenant_id', sourceTenantId)
    .maybeSingle<Record<string, unknown> & { id: string; deleted_at: string | null; merged_into_id: string | null }>()
  if (!src || src.deleted_at || src.merged_into_id) return { ok: false, error: 'not_found' }

  if (!args.force) {
    const idNumber = typeof src.id_number === 'string' ? src.id_number.trim() : ''
    const dup = async () => {
      if (idNumber) {
        const { data } = await admin
          .from('customers')
          .select('id')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .eq('id_number', idNumber)
          .limit(1)
          .maybeSingle()
        if (data) return data.id
      }
      if (src.date_of_birth) {
        const exact = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m)
        const { data } = await admin
          .from('customers')
          .select('id')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .eq('date_of_birth', String(src.date_of_birth))
          .ilike('first_name', exact(String(src.first_name ?? '')))
          .ilike('last_name', exact(String(src.last_name ?? '')))
          .limit(1)
          .maybeSingle()
        if (data) return data.id
      }
      return null
    }
    const existing = await dup()
    if (existing) return { ok: false, error: 'duplicate', existingId: existing }
  }

  const { data: created, error } = await admin
    .from('customers')
    .insert({
      ...(sisterCopyRow(src as Partial<Record<SisterCopyField, unknown>>) as Record<string, unknown>),
      first_name: String(src.first_name ?? ''),
      last_name: String(src.last_name ?? ''),
      tenant_id: tenantId,
      import_source: 'sister_store',
      created_by: userId,
      updated_by: userId,
    } as never)
    .select('id')
    .single()
  if (error || !created) return { ok: false, error: 'save_failed' }
  const newId = (created as { id: string }).id

  // ID scan images (not signatures — a signature was given to the other store).
  const { data: docs } = await admin
    .from('customer_documents')
    .select('kind, storage_path, mime_type, byte_size, id_type, id_number, id_state, id_expiry, notes')
    .eq('customer_id', sourceCustomerId)
    .eq('tenant_id', sourceTenantId)
    .eq('kind', 'id_scan')
    .is('deleted_at', null)
    .is('purged_at', null)
  let filesCopied = 0
  const bucket = admin.storage.from(CUSTOMER_DOCUMENTS_BUCKET)
  for (const d of docs ?? []) {
    const to = sisterFilePath(
      d.storage_path,
      { tenantId: sourceTenantId, customerId: sourceCustomerId },
      { tenantId, customerId: newId },
    )
    if (!to) continue
    const { error: copyErr } = await bucket.copy(d.storage_path, to)
    if (copyErr) continue
    const { error: rowErr } = await admin.from('customer_documents').insert({
      tenant_id: tenantId,
      customer_id: newId,
      kind: d.kind,
      storage_path: to,
      mime_type: d.mime_type,
      byte_size: d.byte_size,
      id_type: d.id_type,
      id_number: d.id_number,
      id_state: d.id_state,
      id_expiry: d.id_expiry,
      notes: d.notes,
      created_by: userId,
    })
    if (rowErr) {
      await bucket.remove([to])
      continue
    }
    filesCopied++
  }

  await admin.from('customer_store_copies').insert({
    from_tenant_id: sourceTenantId,
    from_customer_id: sourceCustomerId,
    to_tenant_id: tenantId,
    to_customer_id: newId,
    via: args.via,
    files_copied: filesCopied,
    created_by: userId,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'customers',
    recordId: newId,
    changes: { source: 'sister_store', from_tenant_id: sourceTenantId, from_customer_id: sourceCustomerId, via: args.via, files_copied: filesCopied },
  })
  return { ok: true, customerId: newId, filesCopied }
}
