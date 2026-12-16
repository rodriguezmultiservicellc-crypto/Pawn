/**
 * Which pieces a website shows (patches/0259; Eddy, 2026-12-16: "the pieces
 * with photos should be chosen in Sol"). Chosen per website on Settings →
 * Online store → Websites; the database applies it on every read and sell
 * path of the Storefront API (storefront_site_has_piece). This file is the
 * app's mirror of that one rule, for display and for Sol's own links.
 *
 * The list is also the CHECK storefront_sites_pieces in 0259 — change both.
 * A hand-picked set may come later: a new value goes in both places, in
 * storefront_site_has_piece, and in `siteShowsPiece` below.
 */

export const SITE_PIECES = ['all', 'with_photos'] as const
export type SitePieces = (typeof SITE_PIECES)[number]

/** What a website shows until the owner picks: every public piece (what it showed before 0259). */
export const DEFAULT_SITE_PIECES: SitePieces = 'all'

export function isSitePieces(v: unknown): v is SitePieces {
  return typeof v === 'string' && (SITE_PIECES as readonly string[]).includes(v)
}

/** A storefront_sites row's choice, for display (the column is NOT NULL + CHECK, so this is its value). */
export function sitePiecesOf(raw: unknown): SitePieces {
  return isSitePieces(raw) ? raw : DEFAULT_SITE_PIECES
}

/**
 * Whether a PUBLIC piece is in the website's set — storefront_site_has_piece
 * in 0259. `hasPhoto` = the piece has a photo that is not deleted (as
 * public_catalog_photos shows it). An unknown value shows nothing (fails
 * closed, like the database).
 */
export function siteShowsPiece(pieces: unknown, piece: { hasPhoto: boolean }): boolean {
  if (pieces === 'all') return true
  if (pieces === 'with_photos') return piece.hasPhoto
  return false
}
