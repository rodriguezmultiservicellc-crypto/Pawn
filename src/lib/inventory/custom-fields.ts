/**
 * A piece's own label / value boxes (patches/0285, Eddy 2026-12-17:
 * "custom textboxes that are added by the user"). Stored in
 * `inventory_items.custom_fields` as [{ label, value }]. Staff only — never
 * on the online store, a channel or a tag.
 *
 * The database CHECKs the array and its length (20); the rest is here —
 * change both.
 */

export type CustomField = { label: string; value: string }

export const CUSTOM_FIELDS_MAX = 20
export const CUSTOM_FIELD_LABEL_MAX = 40
export const CUSTOM_FIELD_VALUE_MAX = 500

export type CustomFieldsError =
  | 'bad'
  | 'too_many'
  | 'label_missing'
  | 'label_too_long'
  | 'value_too_long'
  | 'duplicate_label'

export type CustomFieldsResult =
  | { ok: true; fields: CustomField[] }
  | { ok: false; error: CustomFieldsError }

/** Spaces trimmed and runs of whitespace in a label made one space. */
function cleanLabel(s: string): string {
  return s.trim().replace(/\s+/g, ' ')
}

/**
 * Reads the form's JSON (the hidden `custom_fields` input). A row with
 * neither a label nor a value is dropped; a value without a label is
 * refused; the same label twice (case ignored) is refused. Empty / missing
 * input = no fields.
 */
export function parseCustomFields(raw: unknown): CustomFieldsResult {
  if (raw == null || raw === '') return { ok: true, fields: [] }
  let data: unknown = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'bad' }
    }
  }
  if (!Array.isArray(data)) return { ok: false, error: 'bad' }

  const fields: CustomField[] = []
  const seen = new Set<string>()
  for (const row of data) {
    if (row == null || typeof row !== 'object') return { ok: false, error: 'bad' }
    const r = row as Record<string, unknown>
    if (
      (r.label != null && typeof r.label !== 'string') ||
      (r.value != null && typeof r.value !== 'string')
    ) {
      return { ok: false, error: 'bad' }
    }
    const label = cleanLabel((r.label as string | undefined) ?? '')
    const value = ((r.value as string | undefined) ?? '').trim()
    if (label === '' && value === '') continue
    if (label === '') return { ok: false, error: 'label_missing' }
    if (label.length > CUSTOM_FIELD_LABEL_MAX) return { ok: false, error: 'label_too_long' }
    if (value.length > CUSTOM_FIELD_VALUE_MAX) return { ok: false, error: 'value_too_long' }
    const key = label.toLowerCase()
    if (seen.has(key)) return { ok: false, error: 'duplicate_label' }
    seen.add(key)
    fields.push({ label, value })
  }
  if (fields.length > CUSTOM_FIELDS_MAX) return { ok: false, error: 'too_many' }
  return { ok: true, fields }
}

/** What the database holds, read leniently for display (never throws). */
export function customFieldsFromDb(json: unknown): CustomField[] {
  if (!Array.isArray(json)) return []
  const out: CustomField[] = []
  for (const row of json) {
    if (row == null || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const label = typeof r.label === 'string' ? r.label : ''
    const value = typeof r.value === 'string' ? r.value : ''
    if (label === '' && value === '') continue
    out.push({ label, value })
  }
  return out
}

/** The form's echo after a refused save: the raw JSON back as rows, or none. */
export function customFieldsFromEcho(raw: string | undefined): CustomField[] | null {
  if (raw == null || raw === '') return null
  try {
    return customFieldsFromDb(JSON.parse(raw))
  } catch {
    return null
  }
}
