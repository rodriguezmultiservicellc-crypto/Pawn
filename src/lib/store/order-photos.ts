/**
 * The photos of the pieces ON an online order (Eddy, 2026-12-16: the order
 * page of his website showed no photo once the piece was sold). Pure.
 *
 * The public photo route (/s/<slug>/img/<photo>) shows only pieces still in
 * the catalog, by design. An order's own pieces are shown to whoever holds
 * that order's token — the same key that opens the order page — at
 * /s/<slug>/order/<token>/img/<photo>, also after the sale.
 */

export type OrderPhotoRow = { id: string; item_id: string; position: number; is_primary: boolean }

/** Each piece's main photo: the primary one, else the lowest position (as the catalog orders them). */
export function mainPhotoByItem(photos: readonly OrderPhotoRow[]): Map<string, string> {
  const best = new Map<string, OrderPhotoRow>()
  for (const p of photos) {
    const cur = best.get(p.item_id)
    if (
      !cur ||
      (p.is_primary && !cur.is_primary) ||
      (p.is_primary === cur.is_primary && p.position < cur.position)
    ) {
      best.set(p.item_id, p)
    }
  }
  return new Map([...best].map(([item, p]) => [item, p.id]))
}

/** The shopper's order page on Sol (orders.ts orderStatusPath is this). */
export function orderPagePath(slug: string, token: string): string {
  return `/s/${slug}/order/${token}`
}

/** The path of one order photo under an order page path (`/s/<slug>/order/<token>`). */
export function orderPhotoPath(orderPath: string, photoId: string): string {
  return `${orderPath}/img/${encodeURIComponent(photoId)}`
}
