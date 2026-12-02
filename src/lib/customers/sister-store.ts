/**
 * Bringing a customer over from a sister store (rule 51, patches/0174). Pure:
 * WHAT is copied, so it is tested. The server side (who may, which stores,
 * the files) is sister-store-server.ts.
 *
 * Copied: who the person is and their ID — what a clerk would otherwise
 * type again or scan. NOT copied, on purpose:
 *   - history, notes, tags: the other store's business;
 *   - store credit, loyalty points, referral: that store's money / program;
 *   - text consent (starts not_asked) and marketing opt-in: a yes was given
 *     to the other store (rule 39);
 *   - portal login, the banned flag, merge links, legacy refs.
 * The banned flag is SHOWN when the match is offered, never copied.
 */

export const SISTER_COPY_FIELDS = [
  'first_name',
  'middle_name',
  'last_name',
  'date_of_birth',
  'phone',
  'phone_alt',
  'email',
  'address1',
  'address2',
  'city',
  'state',
  'zip',
  'country',
  'id_type',
  'id_number',
  'id_state',
  'id_country',
  'id_expiry',
  'dl_raw_payload',
  'sex',
  'race',
  'height_inches',
  'weight_lbs',
  'hair_color',
  'eye_color',
  'identifying_marks',
  'place_of_employment',
  'language',
  'comm_preference',
] as const

export type SisterCopyField = (typeof SISTER_COPY_FIELDS)[number]

/** The new customer's columns: the copied fields, nothing else. */
export function sisterCopyRow<T extends Partial<Record<SisterCopyField, unknown>>>(
  source: T,
): Pick<T, Extract<keyof T, SisterCopyField>> {
  const out: Record<string, unknown> = {}
  for (const f of SISTER_COPY_FIELDS) if (f in source) out[f] = source[f as keyof T]
  return out as Pick<T, Extract<keyof T, SisterCopyField>>
}

/** Last four of an ID number, for showing a match without the whole number. */
export function idTail(idNumber: string | null | undefined): string {
  const s = (idNumber ?? '').replace(/\s+/g, '')
  return s.length > 4 ? `…${s.slice(-4)}` : s
}

/**
 * A file under the old store's customer folder, moved to the new one:
 * `<oldTenant>/<oldCustomer>/<rest>` → `<newTenant>/<newCustomer>/<rest>`.
 * Null for a path that is not that customer's (never copy anything else).
 */
export function sisterFilePath(
  path: string,
  from: { tenantId: string; customerId: string },
  to: { tenantId: string; customerId: string },
): string | null {
  const prefix = `${from.tenantId}/${from.customerId}/`
  if (!path.startsWith(prefix)) return null
  const rest = path.slice(prefix.length)
  if (!rest || rest.includes('..')) return null
  return `${to.tenantId}/${to.customerId}/${rest}`
}
