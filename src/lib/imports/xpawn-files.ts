/**
 * The three xPawn exports the pawn-ticket import reads (Tickets, Items,
 * PawnPayments .xls) — which file is which, and the columns the mapping
 * (`xpawn-loans.ts`) uses. Client-safe, no dependencies: the browser reads
 * each file (they are 20-40 MB) and sends only these columns.
 */

export type XpawnFileKind = 'tickets' | 'payments' | 'items'

/** A sheet as the reader keeps it: the header row and the rows under it. */
export type XpawnSheet = { header: string[]; rows: unknown[][] }

/** Every column of Tickets.xls that `mapLoan` reads. */
export const XPAWN_TICKET_COLUMNS = [
  'Ticket Key',
  'Ticket No',
  'Ticket Type',
  'Customer Key',
  'Pickup Customer Key',
  'Status',
  'Active',
  'Amount',
  'Standard RE',
  'Issue Date',
  'Due Date',
  'Creation Timestamp',
  'Update Timestamp',
  'TicketStatusDate',
  'Date Closed',
  'How closed',
  'Notes',
  'Codes',
  'OperatorInitials',
] as const

/** Every column of PawnPayments.xls that `mapLoan` reads. */
export const XPAWN_PAYMENT_COLUMNS = [
  'Key',
  'TicketKey',
  'Payment Type',
  'PaymentStatus',
  'Payment Date',
  'CreationTimestamp',
  'Interest Charge Paid',
  'Accumulated Charges Paid',
  'Principal paid',
  'Lost Ticket fee paid',
  'Net Payment',
  'Credits',
  'Cred.Card',
  'Deb.Card',
  'Old Due Date',
  'New Due Date',
  'OperatorInitials',
  'Note',
] as const

/**
 * Every column of Items.xls that `makeItemMapper` reads. Items.xls repeats
 * names (each stone has its own Qty / Type / Color / Cut): EVERY column with
 * one of these names is kept, in file order, so the mapper still finds the
 * second and third "Color".
 */
export const XPAWN_ITEM_COLUMNS = [
  'Item Key',
  'Ticket Key',
  'Item No.',
  'Category Code',
  'Public Description',
  'Private Description',
  'Quantity',
  'Serial No',
  'Mfg',
  'Model',
  'Cost',
  'Size',
  'Weight',
  'Units of weight',
  'Karat',
  'Finish',
  'Caliber',
  'Action',
  'Marks',
  'Misc 1',
  'Qty',
  'Type',
  'Color',
  'Cut',
  'OtherStones',
  'CreationTimestamp',
] as const

const COLUMNS: Record<XpawnFileKind, readonly string[]> = {
  tickets: XPAWN_TICKET_COLUMNS,
  payments: XPAWN_PAYMENT_COLUMNS,
  items: XPAWN_ITEM_COLUMNS,
}

/** The column that ties a row to its ticket. */
export const XPAWN_TICKET_KEY_COLUMN: Record<XpawnFileKind, string> = {
  tickets: 'Ticket Key',
  payments: 'TicketKey',
  items: 'Ticket Key',
}

/**
 * Columns that hold a date. xPawn writes some as text ("11/17/2026") and
 * some as spreadsheet date numbers; a number is turned into the shop's wall
 * clock by the server (`normalizeXpawnDates`), never by the browser's clock.
 */
export const XPAWN_DATE_COLUMNS: Record<XpawnFileKind, readonly string[]> = {
  tickets: ['Issue Date', 'Due Date', 'Creation Timestamp', 'Update Timestamp', 'TicketStatusDate', 'Date Closed'],
  payments: ['Payment Date', 'CreationTimestamp', 'Old Due Date', 'New Due Date'],
  items: ['CreationTimestamp'],
}

const norm = (h: unknown): string => String(h ?? '').trim()

/** Which export a header row belongs to, or null when it is none of the three. */
export function detectXpawnFile(header: ReadonlyArray<unknown>): XpawnFileKind | null {
  const names = new Set(header.map(norm))
  if (names.has('Item Key') && names.has('Category Code')) return 'items'
  if (names.has('TicketKey') && names.has('Net Payment')) return 'payments'
  if (names.has('Ticket Key') && names.has('Ticket No') && names.has('Ticket Type')) return 'tickets'
  return null
}

/** The columns this kind needs that the header does not have. */
export function missingXpawnColumns(kind: XpawnFileKind, header: ReadonlyArray<unknown>): string[] {
  const names = new Set(header.map(norm))
  return COLUMNS[kind].filter((c) => !names.has(c))
}

/** Only the columns the mapping reads (all repeats kept, file order kept). */
export function pickXpawnColumns(kind: XpawnFileKind, header: ReadonlyArray<unknown>, rows: ReadonlyArray<ReadonlyArray<unknown>>): XpawnSheet {
  const wanted = new Set(COLUMNS[kind])
  const keep: number[] = []
  header.forEach((h, i) => {
    if (wanted.has(norm(h))) keep.push(i)
  })
  return {
    header: keep.map((i) => norm(header[i])),
    rows: rows
      .filter((r) => r.some((v) => v != null && v !== ''))
      .map((r) => keep.map((i) => r[i] ?? null)),
  }
}
