/**
 * The pickup QR code on the "ready for pickup" email of an online order
 * (Eddy, 2026-12-16: "when the customer gets to the store they just show it
 * to the clerk, the clerk scans and it pulls the order"). Pure.
 *
 * The code is a STAFF address, `<app URL>/pos/online-orders/<order id>`: a
 * phone camera opens the order (after the clerk signs in), and a counter
 * scanner types it into a Sol scan box (parseScan → 'online_order'). It
 * carries no customer data and opens nothing for anyone who is not staff of
 * that shop (the page needs a sign-in and `pos.sell`, and reads the order
 * through the shop's own RLS). It only FINDS the order: the clerk still
 * checks the ID and takes the signature at handover.
 *
 * The image is a PNG attached to the email INLINE (Content-ID), never a
 * data: URI (Gmail drops those) and never a public image address.
 */

import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { escapeHtml } from '@/lib/comms/render'

/** The Content-ID of the QR image inside the email (`<img src="cid:…">`). */
export const PICKUP_QR_CID = 'pickup-qr'
/** Pixels: big enough for a phone camera across the counter. */
export const PICKUP_QR_SIZE = 240

/** What the QR code says: the staff page of the order. */
export function pickupQrUrl(appBase: string, orderId: string): string {
  return `${appBase.replace(/\/+$/, '')}/pos/online-orders/${orderId}`
}

/**
 * The block added under the ready-for-pickup email: the QR image (when it
 * could be made), "Show this code at the counter", the order number in text
 * (a clerk can type it), and the photo ID reminder. `withImage` false = the
 * same words without the image.
 */
export function pickupEmailBlock(args: {
  language: 'en' | 'es'
  orderNumber: string
  withImage: boolean
}): { html: string; text: string } {
  const w = (args.language === 'es' ? es : en).onlineOrders.pickupCode
  const order = w.order.replace('{number}', args.orderNumber)
  const alt = w.alt.replace('{number}', args.orderNumber)
  const img = args.withImage
    ? `<img src="cid:${PICKUP_QR_CID}" width="${PICKUP_QR_SIZE}" height="${PICKUP_QR_SIZE}" alt="${escapeHtml(alt)}" style="display:block;margin:0 auto 12px auto;border:0;width:${PICKUP_QR_SIZE}px;height:${PICKUP_QR_SIZE}px;" />`
    : ''
  const html =
    `<div style="margin:24px 0 8px 0;padding:20px 16px;border:1px solid #e5e7eb;border-radius:12px;text-align:center;">` +
    img +
    `<p style="margin:0 0 4px 0;font-size:16px;font-weight:700;">${escapeHtml(w.show)}</p>` +
    `<p style="margin:0 0 12px 0;font-family:'Courier New',monospace;font-size:20px;font-weight:700;letter-spacing:1px;">${escapeHtml(order)}</p>` +
    `<p style="margin:0;font-size:14px;">${escapeHtml(w.photoId)}</p>` +
    `</div>`
  const text = `${w.show}: ${order}\n${w.photoId}`
  return { html, text }
}
