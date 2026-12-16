import 'server-only'

/**
 * The pickup QR code as an inline email attachment (see pickup-code.ts).
 * Made on the server with `qrcode` (already a dependency): a PNG, error
 * correction M, a quiet zone of 2 modules. A failure gives null: the email
 * still goes, with the order number and the ID reminder in words.
 */

import QRCode from 'qrcode'
import type { EmailAttachment } from '@/lib/email/resend-payload'
import { PICKUP_QR_CID, PICKUP_QR_SIZE } from './pickup-code'

export async function pickupQrAttachment(url: string): Promise<EmailAttachment | null> {
  try {
    const png = await QRCode.toBuffer(url, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: PICKUP_QR_SIZE * 2, // drawn at half size in the email: sharp on high-density screens
      color: { dark: '#000000', light: '#ffffff' },
    })
    return {
      filename: 'pickup-code.png',
      content: png.toString('base64'),
      contentType: 'image/png',
      contentId: PICKUP_QR_CID,
    }
  } catch (err) {
    console.error('[store.pickup-qr] not made', err)
    return null
  }
}
