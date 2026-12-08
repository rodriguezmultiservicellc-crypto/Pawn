/**
 * The product name in the staff header follows the shop's modules (Eddy,
 * 2026-12-08): pawn only = "Sol Pawn", repair only = "Sol Jewelry Repair",
 * every module = "Sol Jewelry Suite", any other mix (two modules, retail
 * only) = "Sol Jewelry".
 * A product name, the same in English and Spanish.
 */
export type ShopModules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean }

export function productNameFor(m: ShopModules): string {
  const { has_pawn: p, has_repair: r, has_retail: s } = m
  if (p && r && s) return 'Sol Jewelry Suite'
  if (p && !r && !s) return 'Sol Pawn'
  if (r && !p && !s) return 'Sol Jewelry Repair'
  return 'Sol Jewelry'
}
