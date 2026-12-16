/**
 * Read what a scanner typed. Pure.
 *
 * A keyboard-style barcode scanner "types" the barcode and presses Enter,
 * so every scan field funnels its text through parseScan(). It recognises
 * the payloads our tags print (lib/labels/tag-content.ts):
 *
 *   INV-000123     inventory, by SKU            ('code' payload)
 *   000123 / 123   inventory, by sku_number     ('number' payload)
 *   PT-000123-2    pawn collateral: ticket + item position (1-based)
 *   PT-000123      pawn ticket (its envelope label; an imported ticket
 *                  prints PT-<its number>, e.g. PT-15664)
 *   RT-000003      repair ticket
 *   WO-000123      online order, by its number
 *   https://<app>/pos/online-orders/<order id>
 *                  online order: the pickup QR code of the ready-for-pickup
 *                  email (src/lib/store/pickup-code.ts), typed by a scanner.
 *                  Any host: the order is looked up in the active shop only.
 *   E28011…        an RFID / NFC tag ID: 8–64 hex characters (patches/0261).
 *                  A digits-only code of 12 or fewer stays an inventory
 *                  number here; the resolver asks the tag table FIRST for
 *                  every hex code (tagIdOf), so a linked tag still wins.
 *
 * Anything else is returned as a free 'sku' lookup, because imported
 * items keep their legacy SKU text and a tag printed for one carries it.
 */

export type ScanResult =
  | { kind: 'inventory'; sku: string; skuNumber: number | null }
  | { kind: 'collateral'; ticketNumber: string; position: number }
  | { kind: 'repair'; ticketNumber: string }
  | { kind: 'pawn'; ticketNumber: string }
  | { kind: 'rfid'; epc: string }
  /** One of the two is set: the QR's order id, or a typed / scanned WO- number. */
  | { kind: 'online_order'; orderId: string | null; orderNumber: string | null }
  | { kind: 'empty' }

/** A tag ID as the database keeps it: upper-case hex, 8–64 (rfid_tags.epc). */
export const TAG_ID_RE = /^[0-9A-F]{8,64}$/

/**
 * The tag ID a scan could be, or null. Every hex code of 8–64 characters is a
 * candidate — digits-only ones included — because the tag table is asked
 * first (Eddy, 2026-12-16: an NFC UID can be all digits).
 */
export function tagIdOf(raw: string): string | null {
  const t = raw.replace(/[\r\n\t ]/g, '').toUpperCase()
  return TAG_ID_RE.test(t) ? t : null
}

/**
 * The pickup QR's address (pickupQrUrl): any host, or the path alone; a
 * trailing slash, query or fragment is ignored.
 */
const PICKUP_URL_RE =
  /^(?:https?:\/\/[^/\s]+)?\/pos\/online-orders\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?(?:[?#]\S*)?$/i

/** sku_number padding used by the SKU trigger (patches/0003). */
export const SKU_NUMBER_DIGITS = 6

export function parseScan(raw: string): ScanResult {
  // Scanners may append CR/LF or a tab; some prefix a symbology ID.
  const text = raw.replace(/[\r\n\t]/g, '').trim()
  if (!text) return { kind: 'empty' }
  const upper = text.toUpperCase()

  const collateral = /^(PT-\d+)-(\d{1,3})$/.exec(upper)
  if (collateral) {
    return {
      kind: 'collateral',
      ticketNumber: collateral[1],
      position: Number(collateral[2]),
    }
  }

  const pickup = PICKUP_URL_RE.exec(text)
  if (pickup) return { kind: 'online_order', orderId: pickup[1].toLowerCase(), orderNumber: null }
  if (/^WO-\d+$/.test(upper)) return { kind: 'online_order', orderId: null, orderNumber: upper }

  if (/^RT-\d+$/.test(upper)) return { kind: 'repair', ticketNumber: upper }
  if (/^PT-\d+$/.test(upper)) return { kind: 'pawn', ticketNumber: upper }

  const invPrefixed = /^INV-(\d+)$/.exec(upper)
  if (invPrefixed) {
    return { kind: 'inventory', sku: upper, skuNumber: Number(invPrefixed[1]) }
  }

  if (/^\d{1,12}$/.test(upper)) {
    const n = Number(upper)
    return {
      kind: 'inventory',
      sku: `INV-${String(n).padStart(SKU_NUMBER_DIGITS, '0')}`,
      skuNumber: n > 0 ? n : null,
    }
  }

  // A tag ID (letters in it, or more than 12 digits). An all-digit code of 12
  // or fewer was taken above as an inventory number.
  if (TAG_ID_RE.test(upper)) return { kind: 'rfid', epc: upper }

  // Legacy / imported SKU text — exact match, case-insensitive, at lookup.
  return { kind: 'inventory', sku: text, skuNumber: null }
}

/** The barcode text for a pawn collateral item (position is 0-based in the DB). */
/**
 * The barcode of a pawn ticket envelope: the ticket number itself (PT-015665),
 * or PT-<number> for a ticket imported with digits only (15664), so the scan
 * reads as a pawn ticket, never as an inventory number.
 */
export function pawnTicketCode(ticketNumber: string): string {
  const t = ticketNumber.trim().toUpperCase()
  return t.startsWith('PT-') ? t : `PT-${t}`
}

export function collateralCode(ticketNumber: string, dbPosition: number): string {
  return `${ticketNumber}-${dbPosition + 1}`
}
