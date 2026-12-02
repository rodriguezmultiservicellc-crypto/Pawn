import { FIELDS, type FieldName } from './config'

/** One company out of a Sunbiz daily corporate file. Pure — parser.test.ts. */
export type SunbizRecord = {
  docNumber: string
  name: string
  statusCode: string
  filingType: string
  principalAddress: string
  principalCity: string
  principalState: string
  principalZip: string
  mailingAddress: string
  mailingCity: string
  /** YYYY-MM-DD, or null when the MMDDYYYY field is blank or malformed. */
  fileDate: string | null
}

function field(line: string, name: FieldName): string {
  const { start, len } = FIELDS[name]
  return line.substring(start - 1, start - 1 + len).trim()
}

/** Accents off, lowercase, single spaces: "Joyería  Oro" → "joyeria oro". */
export function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** MMDDYYYY → YYYY-MM-DD, or null. */
export function parseFileDate(raw: string): string | null {
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(raw)
  if (!m) return null
  const [, mm, dd, yyyy] = m
  const month = Number(mm)
  const day = Number(dd)
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${yyyy}-${mm}-${dd}`
}

export function parseRecord(line: string): SunbizRecord | null {
  if (line.trim().length < 13) return null
  const docNumber = field(line, 'number')
  const name = field(line, 'name')
  if (!docNumber || !name) return null
  return {
    docNumber,
    name,
    statusCode: field(line, 'status'),
    filingType: field(line, 'filingType'),
    principalAddress: [field(line, 'princAddr1'), field(line, 'princAddr2')].filter(Boolean).join(' '),
    principalCity: field(line, 'princCity'),
    principalState: field(line, 'princState'),
    principalZip: field(line, 'princZip'),
    mailingAddress: field(line, 'mailAddr1'),
    mailingCity: field(line, 'mailCity'),
    fileDate: parseFileDate(field(line, 'fileDate')),
  }
}

/** A whole daily file (decoded latin1) → its records, one per line. */
export function parseSunbizFile(body: string): SunbizRecord[] {
  const out: SunbizRecord[] = []
  for (const raw of body.split(/\r?\n/)) {
    const rec = parseRecord(raw)
    if (rec) out.push(rec)
  }
  return out
}
