/**
 * A Sol piece as a channel product — the SAME mapping as the shop's product
 * feed (src/lib/store/feed.ts: title, description, image URLs), from the
 * public view only (patches/0072): no cost, no consignor, no customer, and a
 * piece the public view does not show is never published. Photos are the
 * stable public image route (/s/<slug>/img/<photo>) — storage stays private.
 */

import { createHash } from 'node:crypto'
import { feedDescription, feedTitle, imageUrl, type FeedItem } from '@/lib/store/feed'
import type { ChannelProduct } from './types'

/** Shopify takes up to 250 images; a piece rarely has more than a few. */
export const CHANNEL_IMAGES_MAX = 10

export function channelProduct(item: FeedItem, baseUrl: string): ChannelProduct {
  const tags = [item.metal, item.karat, item.weight_grams != null ? `${item.weight_grams}g` : null, item.brand]
    .filter((x): x is string => !!x && x.trim() !== '')
    .map((x) => x.trim())
  return {
    sku: item.sku,
    title: feedTitle(item),
    description: feedDescription(item),
    price: Number(item.list_price).toFixed(2),
    productType: item.category,
    tags,
    condition: item.condition,
    imageUrls: item.photoIds.slice(0, CHANNEL_IMAGES_MAX).map((id) => imageUrl(baseUrl, id)),
  }
}

/** What was pushed: an unchanged piece at an unchanged quantity is not pushed again. */
export function productHash(p: ChannelProduct, quantity: number): string {
  return createHash('sha256').update(JSON.stringify({ p, quantity })).digest('hex')
}

/** Which photos a product carries: the stable URLs, hashed (kept on the channel's product). */
export function imagesKey(urls: readonly string[]): string {
  return createHash('sha256').update(urls.join('\n')).digest('hex').slice(0, 32)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The plain description as channel HTML: paragraphs, line breaks, everything escaped. */
export function descriptionHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}
